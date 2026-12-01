// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const h = vi.hoisted(() => ({
  settings: { aiSettings: {} as Record<string, unknown> },
  setSettings: vi.fn(),
  saveSettings: vi.fn(async () => {}),
  appService: { isDesktopApp: true } as Record<string, unknown>,
  loadAssistantRoles: vi.fn(async () => []),
  revealRolesFolder: vi.fn(async () => {}),
}));

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: h.appService }),
}));
vi.mock('@/services/ai/roleFiles', () => ({
  loadAssistantRoles: h.loadAssistantRoles,
  revealRolesFolder: h.revealRolesFolder,
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({
    settings: h.settings,
    setSettings: h.setSettings,
    saveSettings: h.saveSettings,
  }),
}));

import RolePicker from '@/app/reader/components/notebook/RolePicker';
import { ASSISTANT_ROLES, useAssistantRoles } from '@/services/ai/roles';

const picker = () => screen.getByLabelText('Assistant Role') as HTMLSelectElement;

// The AI tab picks who the assistant is; the choice is saved, so the next
// question is answered in that role.
describe('RolePicker', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useAssistantRoles.setState({ roles: ASSISTANT_ROLES });
  });

  it('offers the five roles with Reading Companion selected by default', () => {
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS, assistantRole: undefined };
    render(<RolePicker />);

    expect([...picker().options].map((o) => o.textContent)).toEqual([
      'Reading Companion',
      'Teacher',
      'Socratic Guide',
      'Literature Professor',
      'Reflection Coach',
    ]);
    expect(picker().value).toBe('companion');
  });

  it('saves the role picked', async () => {
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS };
    render(<RolePicker />);

    fireEvent.change(picker(), { target: { value: 'socratic' } });

    await waitFor(() =>
      expect(h.saveSettings).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          aiSettings: expect.objectContaining({ assistantRole: 'socratic' }),
        }),
      ),
    );
  });

  // Roles come from Markdown files in the roles folder.
  it('loads the roles folder, again each time the picker is opened', async () => {
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS };
    render(<RolePicker />);
    await waitFor(() => expect(h.loadAssistantRoles).toHaveBeenCalledWith(h.appService));

    fireEvent.focus(picker());

    expect(h.loadAssistantRoles).toHaveBeenCalledTimes(2);
  });

  it('offers the roles defined in the folder', () => {
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS, assistantRole: 'historian' };
    render(<RolePicker />);

    act(() =>
      useAssistantRoles.setState({
        roles: [
          ...ASSISTANT_ROLES,
          { id: 'historian', label: 'Historian', description: 'Dates', instructions: 'x' },
        ],
      }),
    );

    expect([...picker().options].map((o) => o.textContent)).toContain('Historian');
    expect(picker().value).toBe('historian');
  });

  it('opens the roles folder on desktop', () => {
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS };
    render(<RolePicker />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Roles' }));

    expect(h.revealRolesFolder).toHaveBeenCalledWith(h.appService);
  });

  it('has no folder button where there is no file manager', () => {
    h.appService = { isDesktopApp: false };
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS };
    render(<RolePicker />);

    expect(screen.queryByRole('button', { name: 'Edit Roles' })).toBeNull();
    h.appService = { isDesktopApp: true };
  });
});
