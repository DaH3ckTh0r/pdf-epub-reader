import { parseNoteMarkdown } from '@/app/reader/utils/noteMarkdown';
import { mermaidBlocks, renderMermaid } from '@/utils/mermaidRender';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PRINT_CSS = `
  body { font: 11pt/1.5 Georgia, 'Times New Roman', serif; color: #111; margin: 0; }
  h1, h2, h3 { font-family: system-ui, sans-serif; line-height: 1.25; }
  h1 { font-size: 20pt; margin: 0 0 12pt; }
  h2 { font-size: 14pt; margin: 18pt 0 6pt; }
  blockquote { margin: 8pt 0; padding-left: 10pt; border-left: 2pt solid #999; color: #333; }
  code, pre { font-family: ui-monospace, monospace; font-size: 9.5pt; }
  .diagram { margin: 10pt 0; text-align: center; break-inside: avoid; }
  .diagram svg { max-width: 100%; height: auto; }
  @page { margin: 2cm; }
`;

const MERMAID_BLOCK = /^```mermaid[^\n]*\n[\s\S]*?^```/gm;
const placeholder = (i: number) => `MERMAIDDIAGRAM${i}PLACEHOLDER`;

/**
 * A standalone, sanitized HTML page for a Markdown document. `diagrams` are
 * the SVGs of its ```mermaid blocks, in order (null keeps that block as
 * code); they come from mermaid's strict mode and go in after sanitizing,
 * which would strip SVG.
 */
export const printableHtml = (
  markdown: string,
  title: string,
  diagrams: (string | null)[] = [],
): string => {
  let i = 0;
  const withSlots = markdown.replace(MERMAID_BLOCK, (block) => {
    const n = i++;
    return diagrams[n] ? placeholder(n) : block;
  });
  const body = parseNoteMarkdown(withSlots).replace(
    /(?:<p>)?MERMAIDDIAGRAM(\d+)PLACEHOLDER(?:<\/p>)?/g,
    (_m, n: string) => `<div class="diagram">${diagrams[Number(n)]}</div>`,
  );
  return (
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
    `<style>${PRINT_CSS}</style></head><body>${body}</body></html>`
  );
};

/**
 * Opens the print dialog for a Markdown document, where it can be saved as a
 * PDF ("Save as PDF"), with its Mermaid diagrams drawn. The title is the
 * suggested file name.
 */
export const printMarkdown = async (markdown: string, title: string): Promise<void> => {
  const diagrams = await Promise.all(mermaidBlocks(markdown).map((code) => renderMermaid(code)));
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return frame.remove();
    win.addEventListener('afterprint', () => frame.remove());
    // Chromium ignores print() from inside the load handler (and fires
    // afterprint at once); calling it on the next task opens the preview.
    setTimeout(() => {
      win.focus();
      win.print();
    }, 0);
  };
  frame.srcdoc = printableHtml(markdown, title, diagrams);
  document.body.appendChild(frame);
};
