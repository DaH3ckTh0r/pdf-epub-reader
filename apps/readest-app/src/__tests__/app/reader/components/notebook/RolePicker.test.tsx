// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';

const h = vi.hoisted(() => ({
  settings: { aiSettings: {} as Record<string, unknown> },
  setSettings: vi.fn(),
  saveSettings: vi.fn(async () => {}),
}));

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ envConfig: {} }) }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({
    settings: h.settings,
    setSettings: h.setSettings,
    saveSettings: h.saveSettings,
  }),
}));

import RolePicker from '@/app/reader/components/notebook/RolePicker';

const picker = () => screen.getByLabelText('Assistant Role') as HTMLSelectElement;

// The AI tab picks who the assistant is; the choice is saved, so the next
// question is answered in that role.
describe('RolePicker', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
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
});
