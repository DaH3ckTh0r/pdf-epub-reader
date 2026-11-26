import React, { useEffect, useState } from 'react';
import { LuShrink } from 'react-icons/lu';

import { useTranslation } from '@/hooks/useTranslation';
import { useAIChatStore } from '@/store/aiChatStore';
import { useSettingsStore } from '@/store/settingsStore';
import { getAIProvider } from '@/services/ai/providers';
import { sessionUsage, summarizeConversation } from '@/services/ai/sessions';
import { eventDispatcher } from '@/utils/event';

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

// AI tab session controls: resume a saved session or start a new one, see the
// tokens the session used, and compact it so the model gets a summary of the
// earlier turns instead of the whole transcript.
const SessionBar: React.FC<{ bookHash: string }> = ({ bookHash }) => {
  const _ = useTranslation();
  const { settings } = useSettingsStore();
  const {
    conversations,
    activeConversationId,
    messages,
    loadConversations,
    setActiveConversation,
    setConversationSummary,
  } = useAIChatStore();
  const [isCompacting, setIsCompacting] = useState(false);

  useEffect(() => {
    void loadConversations(bookHash);
  }, [bookHash, loadConversations]);

  const active = conversations.find((c) => c.id === activeConversationId);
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
        {conversations.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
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
    </div>
  );
};

export default SessionBar;
