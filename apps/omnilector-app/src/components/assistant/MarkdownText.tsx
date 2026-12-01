'use client';

import '@assistant-ui/react-markdown/styles/dot.css';

import {
  type CodeHeaderProps,
  MarkdownTextPrimitive,
  unstable_memoizeMarkdownComponents as memoizeMarkdownComponents,
  useIsMarkdownCodeBlock,
} from '@assistant-ui/react-markdown';
import remarkGfm from 'remark-gfm';
import { type FC, memo } from 'react';

import { MermaidSyntaxHighlighter } from './MermaidDiagram';
import { CodeSnippetHeader, CodeSyntaxHighlighter } from './CodeSnippet';
import { AnswerImage, answerUrlTransform } from './AnswerImage';
import { cn } from '@/utils/tailwind';

const MarkdownTextImpl = () => {
  return (
    <MarkdownTextPrimitive
      remarkPlugins={[remarkGfm]}
      urlTransform={answerUrlTransform}
      className='aui-md'
      components={defaultComponents}
      componentsByLanguage={MERMAID}
    />
  );
};

export const MarkdownText = memo(MarkdownTextImpl);

// ```mermaid blocks are drawn as diagrams.
const MERMAID = { mermaid: { SyntaxHighlighter: MermaidSyntaxHighlighter } };

// A snippet's header: its language and a copy button.
const CodeHeader: FC<CodeHeaderProps> = ({ language, code }) => (
  <CodeSnippetHeader language={language} code={code.replace(/\n$/, '')} />
);

const defaultComponents = memoizeMarkdownComponents({
  h1: ({ className, ...props }) => (
    // eslint-disable-next-line jsx-a11y/heading-has-content
    <h1
      className={cn('mb-4 scroll-m-20 text-2xl font-bold tracking-tight last:mb-0', className)}
      {...props}
    />
  ),
  h2: ({ className, ...props }) => (
    // eslint-disable-next-line jsx-a11y/heading-has-content
    <h2
      className={cn(
        'mb-3 mt-6 scroll-m-20 text-xl font-semibold tracking-tight first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h3: ({ className, ...props }) => (
    // eslint-disable-next-line jsx-a11y/heading-has-content
    <h3
      className={cn(
        'mb-2 mt-4 scroll-m-20 text-lg font-semibold tracking-tight first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  p: ({ className, ...props }) => (
    <p className={cn('mb-3 leading-7 first:mt-0 last:mb-0', className)} {...props} />
  ),
  a: ({ className, ...props }) => (
    // eslint-disable-next-line jsx-a11y/anchor-has-content
    <a
      className={cn('text-primary font-medium underline underline-offset-4', className)}
      {...props}
    />
  ),
  blockquote: ({ className, ...props }) => (
    <blockquote className={cn('border-l-2 pl-4 italic', className)} {...props} />
  ),
  ul: ({ className, ...props }) => (
    <ul className={cn('my-3 ml-6 list-disc [&>li]:mt-1', className)} {...props} />
  ),
  ol: ({ className, ...props }) => (
    <ol className={cn('my-3 ml-6 list-decimal [&>li]:mt-1', className)} {...props} />
  ),
  hr: ({ className, ...props }) => <hr className={cn('my-4 border-b', className)} {...props} />,
  pre: ({ className, ...props }) => (
    <pre
      className={cn(
        'overflow-x-auto rounded-b-lg rounded-t-none bg-zinc-900 p-4 text-sm text-zinc-100',
        className,
      )}
      {...props}
    />
  ),
  code: function Code({ className, ...props }) {
    const isCodeBlock = useIsMarkdownCodeBlock();
    return (
      <code
        className={cn(
          !isCodeBlock && 'bg-muted rounded-sm border px-1 py-0.5 font-mono text-sm',
          className,
        )}
        {...props}
      />
    );
  },
  img: AnswerImage,
  CodeHeader,
  SyntaxHighlighter: CodeSyntaxHighlighter,
});
