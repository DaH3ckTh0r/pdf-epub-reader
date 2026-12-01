// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
} from '@assistant-ui/react';
import { Thread } from '@/components/assistant/Thread';
import type React from 'react';

const sent: string[] = [];
const adapter: ChatModelAdapter = {
  async *run({ messages }) {
    const last = messages.at(-1)!;
    sent.push(last.content.map((c) => (c.type === 'text' ? c.text : '')).join(''));
    yield { content: [{ type: 'text', text: 'ok' }] };
  },
};

const Chat = ({
  quote,
  onClearQuote,
  quoteReference,
  quoteControls,
}: {
  quote?: string;
  onClearQuote?: () => void;
  quoteReference?: string;
  quoteControls?: React.ReactNode;
}) => {
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread
        quote={quote}
        onClearQuote={onClearQuote}
        quoteReference={quoteReference}
        quoteControls={quoteControls}
      />
    </AssistantRuntimeProvider>
  );
};

const quote = 'It was the best of times,\nit was the worst of times.';

describe('Thread composer with a quoted selection', () => {
  afterEach(() => {
    cleanup();
    sent.length = 0;
  });

  it('shows the selection in a read-only box above the question', async () => {
    await act(async () => {
      render(<Chat quote={quote} onClearQuote={vi.fn()} />);
    });
    const box = screen.getByTestId('composer-quote');
    expect(box.textContent).toContain('It was the best of times,');
    // only the question is editable
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
  });

  it('sends the selection as a quote ahead of the question, then clears it', async () => {
    const onClearQuote = vi.fn();
    await act(async () => {
      render(<Chat quote={quote} onClearQuote={onClearQuote} />);
    });
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'What does this contrast mean?' },
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    });

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toBe(
      '> It was the best of times,\n> it was the worst of times.\n\nWhat does this contrast mean?',
    );
    expect(onClearQuote).toHaveBeenCalled();
  });

  it('removes the selection without sending', async () => {
    const onClearQuote = vi.fn();
    await act(async () => {
      render(<Chat quote={quote} onClearQuote={onClearQuote} />);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove quoted text' }));
    expect(onClearQuote).toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('sends a plain question unchanged when nothing is quoted', async () => {
    await act(async () => {
      render(<Chat />);
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Who is the narrator?' } });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    });
    await waitFor(() => expect(sent).toEqual(['Who is the narrator?']));
  });

  const send = async (text: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    });
    await waitFor(() => expect(sent).toHaveLength(1));
  };

  it('shows the reference to the page under the selection, with the host controls', async () => {
    await act(async () => {
      render(
        <Chat
          quote={quote}
          quoteReference='Dickens, C. (1859). *A Tale of Two Cities* (p. 1). Chapman & Hall.'
          quoteControls={<select aria-label='Reference Style' />}
        />,
      );
    });
    const box = screen.getByTestId('composer-quote');
    expect(box.textContent).toContain(
      'Dickens, C. (1859). A Tale of Two Cities (p. 1). Chapman & Hall.',
    );
    expect(screen.getByLabelText('Reference Style')).toBeTruthy();
  });

  it('sends the reference inside the quote', async () => {
    await act(async () => {
      render(
        <Chat
          quote={quote}
          quoteReference='Dickens, C. (1859). *A Tale of Two Cities* (p. 1). Chapman & Hall.'
        />,
      );
    });
    await send('Why?');
    expect(sent[0]).toBe(
      '> It was the best of times,\n> it was the worst of times.\n>\n> — Dickens, C. (1859). *A Tale of Two Cities* (p. 1). Chapman & Hall.\n\nWhy?',
    );
  });

  it('sends a multi-line reference (BibTeX) as a code block inside the quote', async () => {
    await act(async () => {
      render(
        <Chat
          quote='Call me Ishmael.'
          quoteReference={'@book{melville1851moby,\n  year = {1851}\n}'}
        />,
      );
    });
    await send('Who?');
    expect(sent[0]).toBe(
      '> Call me Ishmael.\n>\n> ```bibtex\n> @book{melville1851moby,\n>   year = {1851}\n> }\n> ```\n\nWho?',
    );
  });
});
