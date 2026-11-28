import { describe, expect, it } from 'vitest';
import { printableHtml } from '@/utils/printDocument';

// The PDF export prints a generated (model-written) Markdown document; the
// page must render it, and must not run anything it contains.
describe('printableHtml', () => {
  it('renders the Markdown with the document title', () => {
    const html = printableHtml(
      '# Vibe coding\n\n> "Rigor matters" (Merced, 2026)\n\n- one',
      'Dune — Notes',
    );

    expect(html).toContain('<title>Dune — Notes</title>');
    expect(html).toContain('<h1');
    expect(html).toContain('<blockquote>');
    expect(html).toContain('<li>one</li>');
  });

  it('drops scripts and escapes the title', () => {
    const html = printableHtml(
      '# T\n\n<script>alert(1)</script><img src=x onerror="alert(2)">',
      '</title><script>x()</script>',
    );

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('onerror');
    expect(html).toContain('&lt;/title&gt;');
  });

  // Diagrams print as drawings, not as Mermaid source.
  it('puts each rendered diagram in place of its mermaid block', () => {
    const md =
      'Before\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nBetween\n\n```mermaid\nbad\n```\n\nAfter';

    const html = printableHtml(md, 'T', ['<svg id="d0"><text>A to B</text></svg>', null]);

    expect(html).toContain('<svg id="d0"><text>A to B</text></svg>');
    expect(html).not.toContain('flowchart TD');
    expect(html).toContain('bad');
    expect(html.indexOf('Before')).toBeLessThan(html.indexOf('<svg id="d0">'));
    expect(html.indexOf('<svg id="d0">')).toBeLessThan(html.indexOf('Between'));
  });
});
