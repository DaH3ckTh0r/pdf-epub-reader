// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
} from '@assistant-ui/react';

vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render: vi.fn() } }));

import { Thread } from '@/components/assistant/Thread';
import { AssistantTextPart } from '@/services/reedy/ui/parts/TextPart';

const writeText = vi.fn(async (_text: string) => {});
beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  cleanup();
  writeText.mockClear();
});

const ThreadAnswer = ({ text }: { text: string }) => {
  const adapter: ChatModelAdapter = {
    async *run() {
      yield { content: [{ type: 'text', text }] };
    },
  };
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread />
    </AssistantRuntimeProvider>
  );
};

// Both chat UIs: the AI tab's thread and the agent's reply renderer.
const renderers = {
  'AI tab': async (text: string) => {
    await act(async () => {
      render(<ThreadAnswer text={text} />);
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Show me' } });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    });
  },
  agent: async (text: string) => {
    render(<AssistantTextPart text={text} />);
  },
};

const PYTHON = 'def area(r):\n    return 3.14 * r * r';
const block = (lang: string, code: string) => `Here:\n\n\`\`\`${lang}\n${code}\n\`\`\``;

// Code in an answer shows as a snippet: highlighted for its language, with
// the language named and a button that copies the code.
describe.each(Object.entries(renderers))('code snippets in answers (%s)', (_name, renderAnswer) => {
  it('highlights the code for its language', async () => {
    await renderAnswer(block('python', PYTHON));

    await waitFor(() => expect(document.querySelector('.hljs-keyword')).toBeTruthy());
    const keywords = [...document.querySelectorAll('.hljs-keyword')].map((k) => k.textContent);
    expect(keywords).toEqual(expect.arrayContaining(['def', 'return']));
    expect(document.querySelector('pre')!.textContent).toContain('return 3.14 * r * r');
  });

  it('names the language and copies the code', async () => {
    await renderAnswer(block('python', PYTHON));

    expect(await screen.findByText('python')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(PYTHON));
  });

  it('shows code in a language it does not know as plain text', async () => {
    await renderAnswer(block('klingon', 'qaStaH nuq'));

    await waitFor(() => expect(document.querySelector('pre')?.textContent).toContain('qaStaH nuq'));
    expect(document.querySelector('[class*="hljs-"]')).toBeNull();
  });

  it('keeps markup in code as text', async () => {
    await renderAnswer(block('html', '<script>window.hacked = true</script>'));

    await waitFor(() =>
      expect(document.querySelector('pre')?.textContent).toContain('<script>window.hacked'),
    );
    expect(document.querySelector('pre script')).toBeNull();
  });
});
