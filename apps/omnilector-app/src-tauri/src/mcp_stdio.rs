//! Local MCP servers: the ones mcp.json starts with a "command" (comfy-mcp,
//! `npx mcp-remote ...`). Each runs as a child of the app, and its JSON-RPC
//! messages travel one per line over stdin and stdout.
//!
//! The webview names a server and the path of mcp.json; the command, its
//! arguments and its environment are read here from that file, never taken
//! from the webview. Servers stop when the chat turn closes them, and all of
//! them stop when the app quits.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{ipc::Channel, State};

const CONFIG_FILE: &str = "mcp.json";

#[derive(Deserialize)]
struct ServerEntry {
    command: Option<String>,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    env: HashMap<String, String>,
    #[serde(default)]
    disabled: bool,
}

#[derive(Deserialize)]
struct McpConfig {
    #[serde(rename = "mcpServers", default)]
    mcp_servers: HashMap<String, ServerEntry>,
}

#[derive(Debug, PartialEq)]
struct LaunchSpec {
    program: PathBuf,
    args: Vec<String>,
    env: HashMap<String, String>,
}

/// How to start the server named `name` in the mcp.json at `config_path`.
fn launch_spec(config_path: &Path, name: &str, dirs: &[PathBuf]) -> Result<LaunchSpec, String> {
    if config_path.file_name().and_then(|n| n.to_str()) != Some(CONFIG_FILE) {
        return Err(format!("not {CONFIG_FILE}: {}", config_path.display()));
    }
    let text = std::fs::read_to_string(config_path).map_err(|e| e.to_string())?;
    let config: McpConfig = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let server = config
        .mcp_servers
        .get(name)
        .filter(|s| !s.disabled)
        .ok_or_else(|| format!("no MCP server named \"{name}\" is on"))?;
    let command = server
        .command
        .as_deref()
        .ok_or_else(|| format!("MCP server \"{name}\" has no command"))?;
    let program = resolve_program(command, dirs)
        .ok_or_else(|| format!("\"{command}\" was not found (MCP server \"{name}\")"))?;
    Ok(LaunchSpec {
        program,
        args: server.args.clone(),
        env: server.env.clone(),
    })
}

/// A command as written in mcp.json: a path, or a name looked up in `dirs`.
/// On Windows a bare name also matches name.exe, name.cmd (npx) and name.bat.
fn resolve_program(command: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    let path = Path::new(command);
    if path.is_absolute() || path.components().count() > 1 {
        return path.is_file().then(|| path.to_path_buf());
    }
    let names: Vec<String> = if cfg!(windows) && path.extension().is_none() {
        ["exe", "cmd", "bat"]
            .iter()
            .map(|ext| format!("{command}.{ext}"))
            .collect()
    } else {
        vec![command.to_string()]
    };
    dirs.iter()
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|candidate| candidate.is_file())
}

// PATH, then where tools like npx, uvx and pip-installed scripts usually
// live: apps started from a desktop launcher don't get the shell's PATH.
fn search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
        let home = PathBuf::from(home);
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join(".cargo").join("bin"));
    }
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA") {
        dirs.push(PathBuf::from(appdata).join("npm"));
    }
    #[cfg(target_os = "macos")]
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    #[cfg(target_os = "linux")]
    dirs.extend(["/usr/local/bin", "/usr/bin"].map(PathBuf::from));
    dirs
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum McpStdioEvent {
    /// One JSON-RPC message from the server.
    Message { line: String },
    /// A line the server logged.
    Stderr { line: String },
    /// The server's output ended: it exited or was stopped.
    Closed,
}

struct Running {
    child: Child,
    stdin: ChildStdin,
}

impl Running {
    fn send(&mut self, message: &str) -> std::io::Result<()> {
        writeln!(self.stdin, "{message}")?;
        self.stdin.flush()
    }

    /// Ends the server and every process it started: launchers like npx
    /// and uvx run the real server as their own child.
    fn stop(mut self) {
        let pid = self.child.id().to_string();
        #[cfg(unix)]
        let _ = Command::new("kill")
            .args(["-KILL", "--", &format!("-{pid}")])
            .stderr(Stdio::null())
            .status();
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let _ = Command::new("taskkill")
                .args(["/T", "/F", "/PID", &pid])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .status();
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn spawn(
    spec: &LaunchSpec,
    on_event: impl Fn(McpStdioEvent) + Send + Sync + Clone + 'static,
) -> Result<Running, String> {
    let mut command = Command::new(&spec.program);
    command
        .args(&spec.args)
        .envs(&spec.env)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Its own process group, so stopping it reaches its children too.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("{}: {e}", spec.program.display()))?;
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;

    let emit = on_event.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            if !line.trim().is_empty() {
                emit(McpStdioEvent::Message { line });
            }
        }
        emit(McpStdioEvent::Closed);
    });
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            on_event(McpStdioEvent::Stderr { line });
        }
    });
    Ok(Running { child, stdin })
}

#[derive(Default)]
pub struct McpStdioState {
    next_id: AtomicU32,
    running: Mutex<HashMap<u32, Running>>,
}

impl McpStdioState {
    pub fn stop_all(&self) {
        let running: Vec<Running> = self
            .running
            .lock()
            .unwrap()
            .drain()
            .map(|(_, r)| r)
            .collect();
        running.into_iter().for_each(Running::stop);
    }
}

/// Starts the server named `name` in mcp.json; returns the id to send to it.
#[tauri::command]
pub fn mcp_stdio_start(
    state: State<'_, McpStdioState>,
    config_path: PathBuf,
    name: String,
    on_event: Channel<McpStdioEvent>,
) -> Result<u32, String> {
    let spec = launch_spec(&config_path, &name, &search_dirs())?;
    let running = spawn(&spec, move |event| {
        let _ = on_event.send(event);
    })?;
    let id = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    state.running.lock().unwrap().insert(id, running);
    Ok(id)
}

#[tauri::command]
pub fn mcp_stdio_send(
    state: State<'_, McpStdioState>,
    id: u32,
    message: String,
) -> Result<(), String> {
    let mut running = state.running.lock().unwrap();
    let server = running
        .get_mut(&id)
        .ok_or("the MCP server is not running")?;
    server.send(&message).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn mcp_stdio_stop(state: State<'_, McpStdioState>, id: u32) {
    let server = state.running.lock().unwrap().remove(&id);
    if let Some(server) = server {
        server.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mcp-stdio-{tag}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_config(dir: &Path, json: &str) -> PathBuf {
        let path = dir.join(CONFIG_FILE);
        std::fs::write(&path, json).unwrap();
        path
    }

    #[test]
    fn reads_the_command_args_and_env_of_the_named_server() {
        let dir = temp_dir("spec");
        let bin = dir.join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        let program = if cfg!(windows) {
            "comfy-mcp.exe"
        } else {
            "comfy-mcp"
        };
        std::fs::write(bin.join(program), b"").unwrap();
        let config = write_config(
            &dir,
            r#"{ "mcpServers": {
                "comfy": { "command": "comfy-mcp", "args": ["--port", "8188"], "env": { "COMFY_BIN": "/x" } },
                "off": { "command": "comfy-mcp", "disabled": true },
                "remote": { "url": "https://huggingface.co/mcp" }
            } }"#,
        );

        let spec = launch_spec(&config, "comfy", &[dir.join("empty"), bin.clone()]);
        let off = launch_spec(&config, "off", std::slice::from_ref(&bin));
        let remote = launch_spec(&config, "remote", std::slice::from_ref(&bin));
        let unknown = launch_spec(&config, "nope", std::slice::from_ref(&bin));
        std::fs::remove_dir_all(&dir).unwrap();

        assert_eq!(
            spec,
            Ok(LaunchSpec {
                program: bin.join(program),
                args: vec!["--port".into(), "8188".into()],
                env: HashMap::from([("COMFY_BIN".into(), "/x".into())]),
            })
        );
        assert_eq!(off, Err("no MCP server named \"off\" is on".into()));
        assert_eq!(remote, Err("MCP server \"remote\" has no command".into()));
        assert_eq!(unknown, Err("no MCP server named \"nope\" is on".into()));
    }

    #[test]
    fn reads_only_a_file_named_mcp_json() {
        let dir = temp_dir("name");
        let other = dir.join("settings.json");
        std::fs::write(&other, r#"{ "mcpServers": { "x": { "command": "sh" } } }"#).unwrap();

        let result = launch_spec(&other, "x", &[]);
        std::fs::remove_dir_all(&dir).unwrap();

        assert!(result.unwrap_err().starts_with("not mcp.json"));
    }

    #[test]
    fn says_when_the_command_is_not_installed() {
        let dir = temp_dir("missing");
        let config = write_config(
            &dir,
            r#"{ "mcpServers": { "x": { "command": "no-such-mcp" } } }"#,
        );

        let result = launch_spec(&config, "x", std::slice::from_ref(&dir));
        std::fs::remove_dir_all(&dir).unwrap();

        assert_eq!(
            result,
            Err("\"no-such-mcp\" was not found (MCP server \"x\")".into())
        );
    }

    // Launchers like npx and uvx start the real server as their own child;
    // stopping must end it too, not leave it running.
    #[cfg(unix)]
    #[test]
    fn stopping_ends_the_processes_the_server_started() {
        let (tx, rx) = mpsc::channel();
        let spec = LaunchSpec {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), "sleep 30 & echo $!; wait".into()],
            env: HashMap::new(),
        };
        let server = spawn(&spec, move |event| {
            let _ = tx.send(event);
        })
        .unwrap();
        let grandchild = match rx.recv_timeout(Duration::from_secs(5)).unwrap() {
            McpStdioEvent::Message { line } => line,
            other => panic!("expected the child's pid, got {other:?}"),
        };
        let alive = |pid: &str| {
            Command::new("kill")
                .args(["-0", pid])
                .stderr(Stdio::null())
                .status()
                .unwrap()
                .success()
        };
        assert!(alive(&grandchild));

        server.stop();
        std::thread::sleep(Duration::from_millis(200));

        assert!(!alive(&grandchild), "pid {grandchild} survived the stop");
    }

    #[cfg(unix)]
    #[test]
    fn passes_messages_both_ways_and_reports_logs_and_exit() {
        let (tx, rx) = mpsc::channel();
        let spec = LaunchSpec {
            program: "/bin/sh".into(),
            args: vec![
                "-c".into(),
                "echo starting >&2; read line; echo \"$line\"".into(),
            ],
            env: HashMap::new(),
        };
        let mut server = spawn(&spec, move |event| {
            let _ = tx.send(event);
        })
        .unwrap();

        server.send(r#"{"jsonrpc":"2.0","id":1}"#).unwrap();
        let mut events: Vec<McpStdioEvent> = Vec::new();
        while let Ok(event) = rx.recv_timeout(Duration::from_secs(5)) {
            let done = event == McpStdioEvent::Closed;
            events.push(event);
            if done {
                break;
            }
        }
        server.stop();

        assert!(events.contains(&McpStdioEvent::Stderr {
            line: "starting".into()
        }));
        let messages: Vec<&McpStdioEvent> = events
            .iter()
            .filter(|e| !matches!(e, McpStdioEvent::Stderr { .. }))
            .collect();
        assert_eq!(
            messages,
            vec![
                &McpStdioEvent::Message {
                    line: r#"{"jsonrpc":"2.0","id":1}"#.into()
                },
                &McpStdioEvent::Closed
            ]
        );
    }
}
