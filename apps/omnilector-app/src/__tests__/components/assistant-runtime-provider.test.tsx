// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
} from '@assistant-ui/react';

// @assistant-ui/react 0.11.58 called the thread core's
// __internal_setGetInitializePromise detached, so mounting a local runtime threw
// "Cannot set properties of undefined (setting '_getInitializePromise')" and
// the AI assistant tab crashed. patches/@assistant-ui__react@0.11.58.patch
// calls it on the core; this mounts the runtime the way AIAssistant does.
const adapter: ChatModelAdapter = {
  async *run() {
    yield { content: [{ type: 'text', text: 'ok' }] };
  },
};

const Chat = () => {
  const runtime = useLocalRuntime(adapter);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <p>assistant mounted</p>
    </AssistantRuntimeProvider>
  );
};

describe('AssistantRuntimeProvider with a local runtime', () => {
  afterEach(() => cleanup());

  it('mounts without the detached-method TypeError', async () => {
    await act(async () => {
      render(<Chat />);
    });
    expect(screen.getByText('assistant mounted')).toBeTruthy();
  });
});
