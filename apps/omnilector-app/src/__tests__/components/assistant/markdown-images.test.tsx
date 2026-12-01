// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
} from '@assistant-ui/react';

vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render: vi.fn() } }));

import { Thread } from '@/components/assistant/Thread';
import { AssistantTextPart } from '@/services/reedy/ui/parts/TextPart';

afterEach(cleanup);

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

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

describe.each(Object.entries(renderers))('images in answers (%s)', (_name, renderAnswer) => {
  it('renders a linked image, sized to the panel', async () => {
    await renderAnswer('![A map](https://example.com/map.png)');

    const img = (await screen.findByRole('img', { name: 'A map' })) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('https://example.com/map.png');
    expect(img.className).toContain('max-w-full');
  });

  it('keeps inline data images, which the default URL filter drops', async () => {
    await renderAnswer(`![Generated image](${PNG})`);

    expect((await screen.findByRole('img', { name: 'Generated image' })).getAttribute('src')).toBe(
      PNG,
    );
  });

  it('still drops script URLs', async () => {
    await renderAnswer('![Click me](javascript:alert(1))');

    expect(await screen.findByText('Click me')).toBeTruthy();
    expect(document.querySelector('img[src*="javascript"]')).toBeNull();
  });

  it('shows the alt text when the image fails to load', async () => {
    await renderAnswer('![The castle](https://example.com/missing.png)');

    fireEvent.error(await screen.findByRole('img', { name: 'The castle' }));

    expect(screen.queryByRole('img', { name: 'The castle' })).toBeNull();
    expect(screen.getByText('The castle')).toBeTruthy();
  });
});
