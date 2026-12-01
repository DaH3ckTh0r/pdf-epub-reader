import type { AppService } from '@/types/system';
import { aiLogger } from './logger';
import { ASSISTANT_ROLES, type AssistantRole, useAssistantRoles } from './roles';

/**
 * Roles are Markdown files in the `roles` folder of the settings directory,
 * like skills: `<id>.md`, with front matter naming and describing the role,
 * and its instructions as the body.
 *
 *   ---
 *   name: Teacher
 *   description: Explains clearly and checks your understanding
 *   ---
 *   You are a patient teacher...
 */
export const ROLES_DIR = 'roles';

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2');

export function parseRoleFile(fileName: string, text: string): AssistantRole | null {
  const id = fileName.replace(/\.md$/i, '');
  const match = text.match(FRONT_MATTER);
  const fields: Record<string, string> = {};
  for (const line of match?.[1]?.split(/\r?\n/) ?? []) {
    const colon = line.indexOf(':');
    if (colon > 0) fields[line.slice(0, colon).trim()] = unquote(line.slice(colon + 1));
  }
  const instructions = text
    .slice(match?.[0].length ?? 0)
    .replace(/\r\n/g, '\n')
    .trim();
  if (!instructions) return null;
  return {
    id,
    label: fields['name'] || id,
    description: fields['description'] ?? '',
    instructions,
  };
}

const roleToMarkdown = (role: AssistantRole) =>
  `---\nname: ${role.label}\ndescription: ${role.description}\n---\n\n${role.instructions}\n`;

const BUILTIN_ORDER = ASSISTANT_ROLES.map((r) => r.id);
const rank = (role: AssistantRole) => {
  const i = BUILTIN_ORDER.indexOf(role.id);
  return i === -1 ? BUILTIN_ORDER.length : i;
};

/**
 * Loads the roles folder into `useAssistantRoles`, creating it with the
 * built-in roles the first time. A folder with no usable role, or one that
 * can't be read, leaves the roles as they were.
 */
export async function loadAssistantRoles(appService: AppService): Promise<AssistantRole[]> {
  try {
    if (!(await appService.exists(ROLES_DIR, 'Settings'))) {
      await appService.createDir(ROLES_DIR, 'Settings');
      for (const role of ASSISTANT_ROLES) {
        await appService.writeFile(`${ROLES_DIR}/${role.id}.md`, 'Settings', roleToMarkdown(role));
      }
    }
    const files = await appService.readDirectory(ROLES_DIR, 'Settings', ['md']);
    const roles: AssistantRole[] = [];
    for (const { path } of files) {
      if (!path.toLowerCase().endsWith('.md') || path.includes('/')) continue;
      const text = (await appService.readFile(
        `${ROLES_DIR}/${path}`,
        'Settings',
        'text',
      )) as string;
      const role = parseRoleFile(path, text);
      if (role) roles.push(role);
    }
    roles.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
    if (roles.length) useAssistantRoles.setState({ roles });
  } catch (e) {
    aiLogger.chat.error(`Couldn't load the roles folder: ${(e as Error).message}`);
  }
  return useAssistantRoles.getState().roles;
}

/**
 * Shows the roles folder in the system file manager, through the app's own
 * reveal command: the opener plugin's crashes on Linux (file_reveal.rs).
 */
export async function revealRolesFolder(appService: AppService): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('reveal_item_in_dir', {
    path: await appService.resolveFilePath(ROLES_DIR, 'Settings'),
  });
}
