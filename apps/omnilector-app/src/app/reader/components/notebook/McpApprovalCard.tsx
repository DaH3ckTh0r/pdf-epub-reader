import React from 'react';
import { LuWrench } from 'react-icons/lu';

import { useTranslation } from '@/hooks/useTranslation';
import { useMcpApprovalStore } from '@/store/mcpApprovalStore';

// An MCP tool call waiting for the reader: which server and tool, what it
// will be sent, and Allow / Deny. Read-only tools don't ask.
const McpApprovalCard: React.FC = () => {
  const _ = useTranslation();
  const pending = useMcpApprovalStore((s) => s.pending);
  if (!pending.length) return null;

  return (
    <div className='flex w-full flex-col gap-1.5 px-1 pb-1.5'>
      {pending.map((call) => (
        <div
          key={call.id}
          role='alertdialog'
          aria-label={_('Tool request')}
          className='bg-base-100 border-base-content/15 eink-bordered rounded-xl border p-2 text-xs'
        >
          <p className='text-base-content flex items-center gap-1.5 font-medium'>
            <LuWrench className='size-3.5 shrink-0' aria-hidden />
            {_('{{server}} wants to run {{tool}}', { server: call.server, tool: call.tool })}
          </p>
          <pre className='bg-base-200 text-base-content/80 mt-1.5 max-h-32 overflow-auto rounded-md px-2 py-1 font-mono text-[11px] whitespace-pre-wrap break-words'>
            {JSON.stringify(call.input, null, 2)}
          </pre>
          <div className='mt-1.5 flex justify-end gap-1.5'>
            <button
              type='button'
              className='btn btn-ghost btn-xs eink-bordered'
              onClick={() => call.answer(false)}
            >
              {_('Deny')}
            </button>
            <button
              type='button'
              className='btn btn-contrast btn-xs'
              onClick={() => call.answer(true)}
            >
              {_('Allow')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};

export default McpApprovalCard;
