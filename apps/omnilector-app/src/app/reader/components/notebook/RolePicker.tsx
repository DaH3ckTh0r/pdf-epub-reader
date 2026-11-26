import React from 'react';

import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import { ASSISTANT_ROLES, getAssistantRole, type AssistantRoleId } from '@/services/ai/roles';

// Who the assistant is in the AI tab. Saved to the AI settings; the chat
// adapter reads them on every turn, so the next question gets the new role.
const RolePicker: React.FC = () => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const { settings, setSettings, saveSettings } = useSettingsStore();
  const ai = settings?.aiSettings ?? DEFAULT_AI_SETTINGS;
  const current = getAssistantRole(ai.assistantRole);

  const handleChange = async (role: AssistantRoleId) => {
    if (!settings) return;
    const next = { ...settings, aiSettings: { ...ai, assistantRole: role } };
    setSettings(next);
    await saveSettings(envConfig, next);
  };

  return (
    <div className='flex w-full min-w-0 items-center justify-start px-1 pt-1.5'>
      <select
        className='select select-ghost select-xs text-base-content/70 eink-bordered h-6 min-h-6 w-auto max-w-full text-xs'
        aria-label={_('Assistant Role')}
        title={_(current.description)}
        value={current.id}
        onChange={(e) => void handleChange(e.target.value as AssistantRoleId)}
      >
        {ASSISTANT_ROLES.map((role) => (
          <option key={role.id} value={role.id} title={_(role.description)}>
            {_(role.label)}
          </option>
        ))}
      </select>
    </div>
  );
};

export default RolePicker;
