import React, { useEffect } from 'react';
import { LuFolderOpen } from 'react-icons/lu';

import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { DEFAULT_AI_SETTINGS } from '@/services/ai/constants';
import { getAssistantRole, useAssistantRoles, type AssistantRoleId } from '@/services/ai/roles';
import { loadAssistantRoles, revealRolesFolder } from '@/services/ai/roleFiles';

// Who the assistant is in the AI tab. Saved to the AI settings; the chat
// adapter reads them on every turn, so the next question gets the new role.
// The roles are Markdown files in the roles folder, read again each time the
// picker is opened so a role added or edited there shows up.
const RolePicker: React.FC = () => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings, setSettings, saveSettings } = useSettingsStore();
  const roles = useAssistantRoles((s) => s.roles);
  const ai = settings?.aiSettings ?? DEFAULT_AI_SETTINGS;
  const current =
    roles.find((r) => r.id === ai.assistantRole) ?? getAssistantRole(ai.assistantRole);

  const reload = () => {
    if (appService) void loadAssistantRoles(appService);
  };
  useEffect(reload, [appService]);

  const handleChange = async (role: AssistantRoleId) => {
    if (!settings) return;
    const next = { ...settings, aiSettings: { ...ai, assistantRole: role } };
    setSettings(next);
    await saveSettings(envConfig, next);
  };

  return (
    <div className='flex w-full min-w-0 items-center justify-start gap-0.5 px-1 pt-1.5'>
      <select
        className='select select-ghost select-xs text-base-content/70 eink-bordered h-6 min-h-6 w-auto max-w-full text-xs'
        aria-label={_('Assistant Role')}
        title={_(current.description)}
        value={current.id}
        onFocus={reload}
        onChange={(e) => void handleChange(e.target.value)}
      >
        {roles.map((role) => (
          <option key={role.id} value={role.id} title={_(role.description)}>
            {_(role.label)}
          </option>
        ))}
      </select>
      {appService?.isDesktopApp && (
        <button
          type='button'
          className='btn btn-ghost btn-xs text-base-content/60 h-6 min-h-6 px-1'
          aria-label={_('Edit Roles')}
          title={_('Open the folder where roles are defined as Markdown files')}
          onClick={() => void revealRolesFolder(appService)}
        >
          <LuFolderOpen className='size-3.5' />
        </button>
      )}
    </div>
  );
};

export default RolePicker;
