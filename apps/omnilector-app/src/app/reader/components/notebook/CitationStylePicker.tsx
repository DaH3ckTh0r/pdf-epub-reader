import React from 'react';

import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import { CITATION_STYLES, type CitationStyle } from '@/utils/citation';

// How a passage shared with the AI assistant references its page. Saved to
// the AI settings, so the next passage uses the same style.
const CitationStylePicker: React.FC = () => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const { settings, setSettings, saveSettings } = useSettingsStore();
  const ai = settings?.aiSettings ?? DEFAULT_AI_SETTINGS;

  const handleChange = async (style: CitationStyle) => {
    if (!settings) return;
    const next = { ...settings, aiSettings: { ...ai, citationStyle: style } };
    setSettings(next);
    await saveSettings(envConfig, next);
  };

  return (
    <select
      className='select select-ghost select-xs text-base-content/70 eink-bordered h-5 min-h-5 w-auto shrink-0 text-[11px]'
      aria-label={_('Reference Style')}
      title={_('Reference Style')}
      value={ai.citationStyle ?? 'APA'}
      onChange={(e) => void handleChange(e.target.value as CitationStyle)}
    >
      {CITATION_STYLES.map((style) => (
        <option key={style} value={style}>
          {style}
        </option>
      ))}
    </select>
  );
};

export default CitationStylePicker;
