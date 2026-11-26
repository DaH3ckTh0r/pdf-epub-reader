//! Start and stop a local Ollama server (`ollama serve`) from the AI settings.
//!
//! Ollama itself is installed by the user; this finds its binary and runs the
//! server as a child of the app, so it stops when the app quits. A server the
//! user runs some other way (the Ollama app, a system service) is left alone.

use serde::Serialize;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::State;

#[derive(Default)]
pub struct OllamaServerState(Mutex<Option<Child>>);

impl OllamaServerState {
    /// Whether the server this app started is still running.
    fn is_running(&self) -> bool {
        let mut child = self.0.lock().unwrap();
        match child.as_mut().map(|c| c.try_wait()) {
            Some(Ok(None)) => true,
            Some(_) => {
                *child = None;
                false
            }
            None => false,
        }
    }

    pub fn stop(&self) {
        if let Some(mut child) = self.0.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaServerStatus {
    /// The Ollama binary found, if Ollama is installed.
    path: Option<String>,
    /// Whether the app started the server and it is still running.
    managed: bool,
}

const BINARY: &str = if cfg!(windows) {
    "ollama.exe"
} else {
    "ollama"
};

fn find_in_dirs(name: &str, dirs: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    dirs.into_iter()
        .map(|dir| dir.join(name))
        .find(|path| path.is_file())
}

// PATH, then where the installers put Ollama: apps started from a desktop
// launcher (macOS Finder especially) don't get the shell's PATH.
fn candidate_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    #[cfg(target_os = "windows")]
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local).join("Programs").join("Ollama"));
    }
    #[cfg(target_os = "macos")]
    dirs.extend(
        [
            "/Applications/Ollama.app/Contents/Resources",
            "/opt/homebrew/bin",
            "/usr/local/bin",
        ]
        .map(PathBuf::from),
    );
    #[cfg(target_os = "linux")]
    {
        dirs.extend(["/usr/local/bin", "/usr/bin"].map(PathBuf::from));
        if let Some(home) = std::env::var_os("HOME") {
            dirs.push(PathBuf::from(home).join(".local").join("bin"));
        }
    }
    dirs
}

fn find_ollama() -> Option<PathBuf> {
    find_in_dirs(BINARY, candidate_dirs())
}

#[tauri::command]
pub fn ollama_server_status(state: State<'_, OllamaServerState>) -> OllamaServerStatus {
    OllamaServerStatus {
        path: find_ollama().map(|p| p.to_string_lossy().into_owned()),
        managed: state.is_running(),
    }
}

#[tauri::command]
pub fn start_ollama_server(state: State<'_, OllamaServerState>) -> Result<(), String> {
    if state.is_running() {
        return Ok(());
    }
    let path = find_ollama().ok_or("Ollama is not installed")?;
    let mut command = Command::new(path);
    command
        .arg("serve")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let child = command.spawn().map_err(|e| e.to_string())?;
    *state.0.lock().unwrap() = Some(child);
    Ok(())
}

#[tauri::command]
pub fn stop_ollama_server(state: State<'_, OllamaServerState>) {
    state.stop();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_binary_in_the_first_dir_that_has_it() {
        let root = std::env::temp_dir().join(format!("ollama-find-{}", std::process::id()));
        let (empty, with_binary) = (root.join("empty"), root.join("bin"));
        std::fs::create_dir_all(&empty).unwrap();
        std::fs::create_dir_all(&with_binary).unwrap();
        std::fs::write(with_binary.join(BINARY), b"").unwrap();

        let found = find_in_dirs(BINARY, [empty.clone(), with_binary.clone()]);
        let missing = find_in_dirs(BINARY, [empty]);
        std::fs::remove_dir_all(&root).unwrap();

        assert_eq!(found, Some(with_binary.join(BINARY)));
        assert_eq!(missing, None);
    }
}
