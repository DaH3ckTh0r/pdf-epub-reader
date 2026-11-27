'use client';

import { useEffect, useId, useState, type FC } from 'react';
import type { SyntaxHighlighterProps } from '@assistant-ui/react-markdown';
import { useThemeStore } from '@/store/themeStore';

type Mermaid = typeof import('mermaid')['default'];

// Loaded on first use: mermaid is large and most replies have no diagram.
let mermaidPromise: Promise<Mermaid> | null = null;
const loadMermaid = () => (mermaidPromise ??= import('mermaid').then((m) => m.default));

/**
 * A ```mermaid block from the assistant, drawn as a diagram. Until the code
 * parses (while the reply streams, or if the model got the syntax wrong) the
 * code is shown instead. `strict` security escapes labels and drops clicks.
 */
export const MermaidDiagram: FC<{ code: string }> = ({ code }) => {
  const isDarkMode = useThemeStore((s) => s.isDarkMode);
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Wait for the stream to settle before parsing.
    const timer = setTimeout(async () => {
      try {
        const mermaid = await loadMermaid();
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: isDarkMode ? 'dark' : 'default',
        });
        const result = await mermaid.render(id, code);
        if (!cancelled) setSvg(result.svg);
      } catch {
        if (!cancelled) setSvg(null);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, id, isDarkMode]);

  if (!svg) {
    return (
      <pre className='bg-base-300/40 my-2 overflow-auto rounded-md px-3 py-2 font-mono text-xs'>
        <code>{code}</code>
      </pre>
    );
  }
  return (
    <div
      role='img'
      aria-label='Diagram'
      className='my-2 flex justify-center overflow-x-auto [&_svg]:h-auto [&_svg]:max-w-full'
      // eslint-disable-next-line react/no-danger -- mermaid's strict mode sanitizes the SVG
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};

/** For MarkdownText's componentsByLanguage: draws ```mermaid code blocks. */
export const MermaidSyntaxHighlighter: FC<SyntaxHighlighterProps> = ({ code }) => (
  <MermaidDiagram code={code} />
);
