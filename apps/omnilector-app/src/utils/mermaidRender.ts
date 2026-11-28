type Mermaid = typeof import('mermaid')['default'];

// Loaded on first use: mermaid is large and most content has no diagram.
let mermaidPromise: Promise<Mermaid> | null = null;
const loadMermaid = () => (mermaidPromise ??= import('mermaid').then((m) => m.default));

let renderCount = 0;

/**
 * Draws Mermaid code as SVG, or returns null when it doesn't parse. `strict`
 * security escapes labels and drops click handlers.
 */
export const renderMermaid = async (code: string, dark = false): Promise<string | null> => {
  try {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      theme: dark ? 'dark' : 'default',
    });
    const { svg } = await mermaid.render(`mermaid-svg-${++renderCount}`, code);
    return svg;
  } catch {
    return null;
  }
};

/** The code of every ```mermaid block in a Markdown text, in order. */
export const mermaidBlocks = (markdown: string): string[] =>
  [...markdown.matchAll(/^```mermaid[^\n]*\n([\s\S]*?)^```/gm)].map((m) => m[1]!.trimEnd());
