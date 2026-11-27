import React, { useEffect, useState } from 'react';
import { LuDownload, LuShrink, LuTrash2 } from 'react-icons/lu';

import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useAIChatStore } from '@/store/aiChatStore';
import { useSettingsStore } from '@/store/settingsStore';
import { getAIProvider } from '@/services/ai/providers';
import { sessionUsage, summarizeConversation } from '@/services/ai/sessions';
import { normalizeFolder } from '@/services/ai/sessionFolders';
import { eventDispatcher } from '@/utils/event';
import type { AIConversation } from '@/services/ai/types';
import ExportStudyDialog from './ExportStudyDialog';

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

// The book's sessions grouped by folder path, top-level sessions first.
const groupByFolder = (sessions: AIConversation[]) => {
  const groups = new Map<string, AIConversation[]>();
  for (const s of sessions) {
    const folder = normalizeFolder(s.folder ?? '');
    groups.set(folder, [...(groups.get(folder) ?? []), s]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a && b ? a.localeCompare(b) : a ? 1 : -1));
};

// AI tab session controls for the book's sessions: resume one or start a new
// one, see the tokens it used, compact it (the model gets a summary of the
// earlier turns), export sessions as a study document, delete it.
const SessionBar: React.FC<{ bookHash: string }> = ({ bookHash }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();
  const {
    conversations,
    activeConversationId,
    messages,
    loadConversations,
    setActiveConversation,
    setConversationSummary,
    deleteConversation,
  } = useAIChatStore();
  const [isCompacting, setIsCompacting] = useState(false);
  const [showExport, setShowExport] = useState(false);

  useEffect(() => {
    void loadConversations(bookHash);
  }, [bookHash, loadConversations]);

  // Sessions belong to their book.
  const bookSessions = conversations.filter((c) => c.bookHash === bookHash);
  const active = bookSessions.find((c) => c.id === activeConversationId);
  const compactedCount = active?.summary ? (active.summaryMessageCount ?? 0) : 0;
  const usage = sessionUsage(messages);
  const total = usage.inputTokens + usage.outputTokens;

  const handleCompact = async () => {
    if (!active || !settings?.aiSettings) return;
    setIsCompacting(true);
    try {
      const summary = await summarizeConversation(
        getAIProvider(settings.aiSettings).getModel(),
        messages.slice(compactedCount),
        active.summary,
      );
      await setConversationSummary(active.id, summary, messages.length);
      eventDispatcher.dispatch('toast', { message: _('Conversation compacted'), type: 'info' });
    } catch (e) {
      eventDispatcher.dispatch('toast', {
        message: `${_('Could not compact the conversation')}: ${(e as Error).message}`,
        type: 'error',
      });
    } finally {
      setIsCompacting(false);
    }
  };

  const handleDelete = async () => {
    if (!active || !appService) return;
    if (await appService.ask(_('Delete this conversation?'))) await deleteConversation(active.id);
  };

  return (
    <div className='flex w-full items-center gap-1 px-1 pt-1.5'>
      <select
        className='select select-ghost select-xs text-base-content/70 eink-bordered h-6 min-h-6 min-w-0 flex-1 text-xs'
        aria-label={_('Session')}
        title={_('Session')}
        value={activeConversationId ?? ''}
        onChange={(e) => void setActiveConversation(e.target.value || null)}
      >
        <option value=''>{_('New chat')}</option>
        {groupByFolder(bookSessions).map(([folder, sessions]) => {
          const options = sessions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ));
          return folder ? (
            <optgroup key={folder} label={folder.split('/').join(' / ')}>
              {options}
            </optgroup>
          ) : (
            options
          );
        })}
      </select>
      {total > 0 && (
        <span
          data-testid='session-usage'
          className='text-base-content/60 shrink-0 text-xs tabular-nums'
          title={_('Input {{input}} · Output {{output}} · Context {{context}}', {
            input: compact.format(usage.inputTokens),
            output: compact.format(usage.outputTokens),
            context: compact.format(usage.contextTokens),
          })}
        >
          {_('{{count}} tokens', { count: compact.format(total) })}
        </span>
      )}
      <button
        type='button'
        className='btn btn-ghost btn-xs h-6 min-h-6 shrink-0 px-1.5'
        aria-label={_('Compact')}
        title={_('Compact: summarize the conversation so far to free up context')}
        disabled={!active || messages.length <= compactedCount || isCompacting}
        onClick={() => void handleCompact()}
      >
        {isCompacting ? (
          <span className='loading loading-spinner loading-xs' />
        ) : (
          <LuShrink size={14} />
        )}
      </button>
      <button
        type='button'
        className='btn btn-ghost btn-xs h-6 min-h-6 shrink-0 px-1.5'
        aria-label={_('Export session')}
        title={_('Export a study document')}
        disabled={bookSessions.length === 0}
        onClick={() => setShowExport(true)}
      >
        <LuDownload size={14} />
      </button>
      <button
        type='button'
        className='btn btn-ghost btn-xs h-6 min-h-6 shrink-0 px-1.5'
        aria-label={_('Delete session')}
        title={_('Delete session')}
        disabled={!active}
        onClick={() => void handleDelete()}
      >
        <LuTrash2 size={14} />
      </button>
      {showExport && (
        <ExportStudyDialog bookHash={bookHash} isOpen onClose={() => setShowExport(false)} />
      )}
    </div>
  );
};

export default SessionBar;
