// jsdom, not happy-dom: DOMPurify under happy-dom neither sanitizes nor keeps
// headings, so the preview can only be checked here (as in a browser).
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NotebookEditor from '@/app/reader/components/notebook/NotebookEditor';
import { useNotebookDocumentStore } from '@/store/notebookDocumentStore';
import { BookNote } from '@/types/book';

const flushNotebookDocument = vi.fn(async (_bookKey: string) => 'saved');
const defaultProps = {
  bookKey: 'book-view',
  handleOpenAnnotations: vi.fn(),
  excerpts: [] as BookNote[],
  onDeleteExcerpt: vi.fn(),
};
vi.mock('@/app/reader/hooks/useNotebookDocumentCoordinator', () => ({
  flushNotebookDocument: (bookKey: string) => flushNotebookDocument(bookKey),
}));
const printMarkdown = vi.hoisted(() => vi.fn(async (_markdown: string, _title: string) => {}));
vi.mock('@/utils/printDocument', () => ({ printMarkdown }));
vi.mock('@/store/bookDataStore', () => ({
  useBookDataStore: <T,>(select: (s: unknown) => T) =>
    select({ getBookData: () => ({ book: { title: 'Pride and Prejudice' } }) }),
}));

describe('NotebookEditor preview and PDF', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotebookDocumentStore.getState().reset();
    useNotebookDocumentStore.getState().hydrate('book', '', null);
  });

  afterEach(cleanup);

  // The notes are Markdown with LaTeX math; Preview typesets them with KaTeX.
  describe('preview', () => {
    const write = (text: string) =>
      fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: text } });

    it('renders Markdown and math, and goes back to editing', () => {
      render(<NotebookEditor {...defaultProps} />);
      write('# Physics\n\nEnergy: $E = mc^2$\n\n$$\\int_0^1 x\\,dx$$');

      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

      expect(screen.queryByRole('textbox', { name: 'Notes' })).toBeNull();
      const preview = screen.getByTestId('notebook-preview');
      expect(preview.querySelector('h1')?.textContent).toBe('Physics');
      expect(preview.querySelectorAll('math')).toHaveLength(2);
      expect(preview.querySelector('math mrow')?.textContent).toBe('E=mc2');
      expect(preview.querySelector('math msup')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      expect(
        (screen.getByRole('textbox', { name: 'Notes' }) as HTMLTextAreaElement).value,
      ).toContain('$E = mc^2$');
    });

    it('keeps script out of the preview', () => {
      render(<NotebookEditor {...defaultProps} />);
      write('Hi <img src=x onerror="window.hacked=1"><script>window.hacked=1</script>');

      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

      const preview = screen.getByTestId('notebook-preview');
      expect(preview.querySelector('script')).toBeNull();
      expect(preview.querySelector('[onerror]')).toBeNull();
    });

    it('says when there is nothing to preview', () => {
      render(<NotebookEditor {...defaultProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

      expect(screen.getByTestId('notebook-preview').textContent).toBe('Nothing to preview yet.');
    });
  });

  describe('compile to PDF', () => {
    it('saves the notes, then lays them out as a PDF named after the book', async () => {
      render(<NotebookEditor {...defaultProps} />);
      fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), {
        target: { value: 'Energy: $E = mc^2$' },
      });

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Compile to PDF' }));
      });

      expect(flushNotebookDocument).toHaveBeenCalledWith('book-view');
      expect(printMarkdown).toHaveBeenCalledWith(
        'Energy: $E = mc^2$',
        'Pride and Prejudice - Notes',
      );
      expect(flushNotebookDocument.mock.invocationCallOrder[0]).toBeLessThan(
        printMarkdown.mock.invocationCallOrder[0]!,
      );
    });

    it('is off while there are no notes', () => {
      render(<NotebookEditor {...defaultProps} />);

      expect(
        (screen.getByRole('button', { name: 'Compile to PDF' }) as HTMLButtonElement).disabled,
      ).toBe(true);
    });
  });
});
