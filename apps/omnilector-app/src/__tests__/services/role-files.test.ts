// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
import type { AppService } from '@/types/system';
import { ASSISTANT_ROLES, getAssistantRole, useAssistantRoles } from '@/services/ai/roles';
import { buildSystemPrompt } from '@/services/ai/prompts';
import { loadAssistantRoles, parseRoleFile, revealRolesFolder } from '@/services/ai/roleFiles';

// An in-memory Settings folder.
const fakeAppService = (files: Record<string, string> = {}, dirs: string[] = []) => {
  const state = { files: { ...files }, dirs: new Set(dirs) };
  const service = {
    exists: async (path: string) => state.dirs.has(path) || path in state.files,
    createDir: async (path: string) => void state.dirs.add(path),
    writeFile: async (path: string, _base: string, content: string) => {
      state.files[path] = content;
    },
    readFile: async (path: string) => state.files[path]!,
    readDirectory: async (dir: string) =>
      Object.keys(state.files)
        .filter((p) => p.startsWith(`${dir}/`))
        .map((p) => ({ path: p.slice(dir.length + 1), size: 0 })),
  } as unknown as AppService;
  return { service, state };
};

const role = (name: string, description: string, body: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

beforeEach(() => useAssistantRoles.setState({ roles: ASSISTANT_ROLES }));

// Roles are Markdown files in the roles folder, like skills: the front
// matter names and describes the role, the body is its instructions.
describe('roles folder', () => {
  it('fills a new roles folder with the built-in roles, then loads them', async () => {
    const { service, state } = fakeAppService();

    const roles = await loadAssistantRoles(service);

    expect(Object.keys(state.files).sort()).toEqual(
      ASSISTANT_ROLES.map((r) => `roles/${r.id}.md`).sort(),
    );
    expect(roles).toEqual(ASSISTANT_ROLES);
    expect(state.files['roles/teacher.md']).toContain('name: Teacher');
  });

  it('adds a role defined in a new file, after the built-in ones', async () => {
    const { service } = fakeAppService();
    await loadAssistantRoles(service);
    await service.writeFile(
      'roles/historian.md',
      'Settings',
      role('Historian', 'Places the book in its time', 'You are a historian.\n- Give dates'),
    );

    const roles = await loadAssistantRoles(service);

    expect(roles.map((r) => r.id)).toEqual([...ASSISTANT_ROLES.map((r) => r.id), 'historian']);
    expect(getAssistantRole('historian')).toEqual({
      id: 'historian',
      label: 'Historian',
      description: 'Places the book in its time',
      instructions: 'You are a historian.\n- Give dates',
    });
  });

  it('answers in a role as its file was edited', async () => {
    const { service } = fakeAppService();
    await loadAssistantRoles(service);
    await service.writeFile(
      'roles/teacher.md',
      'Settings',
      role('Teacher', 'Strict', 'You are a strict teacher.'),
    );

    await loadAssistantRoles(service);

    expect(buildSystemPrompt('Emma', 'Jane Austen', [], 0, 'teacher')).toMatch(
      /^<SYSTEM>\nYou are a strict teacher.\n/,
    );
  });

  it('does not bring back a built-in role whose file was deleted', async () => {
    const { service, state } = fakeAppService();
    await loadAssistantRoles(service);
    delete state.files['roles/coach.md'];

    const roles = await loadAssistantRoles(service);

    expect(roles.map((r) => r.id)).not.toContain('coach');
    // a session saved with that role falls back to the default
    expect(getAssistantRole('coach').id).toBe('companion');
  });

  it('keeps the built-in roles when the folder has no usable role', async () => {
    const { service } = fakeAppService({ 'roles/empty.md': '---\nname: Empty\n---\n' }, ['roles']);

    expect(await loadAssistantRoles(service)).toEqual(ASSISTANT_ROLES);
  });

  it('keeps the current roles when the folder cannot be read', async () => {
    const service = {
      exists: async () => {
        throw new Error('no fs');
      },
    } as unknown as AppService;

    expect(await loadAssistantRoles(service)).toEqual(ASSISTANT_ROLES);
  });
});

describe('parseRoleFile', () => {
  it('reads Windows line endings and quoted values', () => {
    expect(
      parseRoleFile(
        'poet.md',
        '---\r\nname: "Poet"\r\ndescription: \'Rhymes\'\r\n---\r\nYou rhyme.\r\n',
      ),
    ).toEqual({ id: 'poet', label: 'Poet', description: 'Rhymes', instructions: 'You rhyme.' });
  });

  it('names a role after its file when the front matter has no name', () => {
    expect(parseRoleFile('Plain Guide.md', 'Just be helpful.')).toEqual({
      id: 'Plain Guide',
      label: 'Plain Guide',
      description: '',
      instructions: 'Just be helpful.',
    });
  });

  it('skips a file with no instructions', () => {
    expect(parseRoleFile('empty.md', '---\nname: Empty\n---\n  \n')).toBeNull();
  });
});

// The opener plugin's reveal crashes on Linux; the app's own command doesn't.
describe('revealRolesFolder', () => {
  it("shows the roles folder through the app's reveal command", async () => {
    const service = {
      resolveFilePath: async (path: string) => `/home/u/.config/app/${path}`,
    } as unknown as AppService;

    await revealRolesFolder(service);

    expect(invoke).toHaveBeenCalledWith('reveal_item_in_dir', {
      path: '/home/u/.config/app/roles',
    });
  });
});
