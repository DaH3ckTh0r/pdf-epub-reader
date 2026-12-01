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

import CitationStylePicker from '@/app/reader/components/notebook/CitationStylePicker';

const picker = () => screen.getByLabelText('Reference Style') as HTMLSelectElement;

// The reader picks how a shared passage's page is referenced; the choice is saved.
describe('CitationStylePicker', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('offers the seven styles, APA by default', () => {
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS };
    render(<CitationStylePicker />);

    expect([...picker().options].map((o) => o.value)).toEqual([
      'APA',
      'AMA',
      'Chicago',
      'Harvard',
      'IEEE',
      'Vancouver',
      'BibTeX',
    ]);
    expect(picker().value).toBe('APA');
  });

  it('saves the style picked', async () => {
    h.settings.aiSettings = { ...DEFAULT_AI_SETTINGS };
    render(<CitationStylePicker />);

    fireEvent.change(picker(), { target: { value: 'Vancouver' } });

    await waitFor(() =>
      expect(h.saveSettings).toHaveBeenCalledWith(
        {},
        expect.objectContaining({
          aiSettings: expect.objectContaining({ citationStyle: 'Vancouver' }),
        }),
      ),
    );
  });
});
