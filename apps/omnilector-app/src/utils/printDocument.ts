import { parseNoteMarkdown } from '@/app/reader/utils/noteMarkdown';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PRINT_CSS = `
  body { font: 11pt/1.5 Georgia, 'Times New Roman', serif; color: #111; margin: 0; }
  h1, h2, h3 { font-family: system-ui, sans-serif; line-height: 1.25; }
  h1 { font-size: 20pt; margin: 0 0 12pt; }
  h2 { font-size: 14pt; margin: 18pt 0 6pt; }
  blockquote { margin: 8pt 0; padding-left: 10pt; border-left: 2pt solid #999; color: #333; }
  code, pre { font-family: ui-monospace, monospace; font-size: 9.5pt; }
  @page { margin: 2cm; }
`;

/** A standalone, sanitized HTML page for a Markdown document. */
export const printableHtml = (markdown: string, title: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
  `<style>${PRINT_CSS}</style></head><body>${parseNoteMarkdown(markdown)}</body></html>`;

/**
 * Opens the print dialog for a Markdown document, where it can be saved as a
 * PDF ("Save as PDF"). The title is the suggested file name.
 */
export const printMarkdown = (markdown: string, title: string): void => {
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
  frame.srcdoc = printableHtml(markdown, title);
  document.body.appendChild(frame);
};
