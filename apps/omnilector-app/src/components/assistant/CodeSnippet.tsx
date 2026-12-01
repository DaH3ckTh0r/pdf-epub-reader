'use client';

import hljs from 'highlight.js/lib/common';
import type { SyntaxHighlighterProps } from '@assistant-ui/react-markdown';
import { type FC, useState } from 'react';
import { CheckIcon, CopyIcon } from 'lucide-react';

import { TooltipIconButton } from './TooltipIconButton';
import { cn } from '@/utils/tailwind';

/**
 * Code in an AI answer, shown as a snippet: highlighted for its language
 * (highlight.js, the build the reader already uses for code in books), with
 * a header naming the language and a button that copies the code. Colors are
 * in globals.css under `.aui-code`.
 */

// highlight.js escapes the code, so its output is safe to set as HTML.
const highlight = (code: string, language: string | undefined) =>
  language && hljs.getLanguage(language)
    ? hljs.highlight(code, { language, ignoreIllegals: true }).value
    : null;

export const CodeSnippetHeader: FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);
  const onCopy = () => {
    if (!code || copied) return;
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    });
  };
  return (
    <div className='aui-code-header eink-bordered mt-4 flex items-center justify-between gap-4 rounded-t-lg bg-zinc-800 px-3 py-1.5 text-xs'>
      <span className='font-mono lowercase'>
        {language && language !== 'unknown' ? language : ''}
      </span>
      <TooltipIconButton tooltip='Copy code' onClick={onCopy} className='size-6'>
        {copied ? <CheckIcon className='size-3' /> : <CopyIcon className='size-3' />}
      </TooltipIconButton>
    </div>
  );
};

const CodeBody: FC<{ language?: string; code: string; className?: string }> = ({
  language,
  code,
  className,
}) => {
  const html = highlight(code, language);
  return (
    <pre
      className={cn(
        'aui-code eink-bordered overflow-x-auto rounded-b-lg bg-zinc-900 p-3 font-mono text-xs leading-5',
        className,
      )}
    >
      {html ? (
        <code className='hljs' dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <code>{code}</code>
      )}
    </pre>
  );
};

/** A whole snippet: header and highlighted code (the agent view). */
export const CodeSnippet: FC<{ language?: string; code: string }> = ({ language, code }) => (
  <div className='my-2'>
    <CodeSnippetHeader language={language} code={code} />
    <CodeBody language={language} code={code} />
  </div>
);

/** The code body for assistant-ui's Markdown, which draws the header itself. */
export const CodeSyntaxHighlighter: FC<SyntaxHighlighterProps> = ({ language, code }) => (
  <CodeBody language={language} code={code.replace(/\n$/, '')} className='mt-0' />
);
