// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const channels: Array<{ onmessage?: (e: unknown) => void }> = [];
  return {
    channels,
    invoke: vi.fn(async (cmd: string, _args?: Record<string, unknown>) =>
      cmd === 'mcp_stdio_start' ? 7 : undefined,
    ),
  };
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: h.invoke,
  Channel: class {
    onmessage?: (e: unknown) => void;
    constructor() {
      h.channels.push(this);
    }
  },
}));

import { TauriStdioTransport } from '@/services/ai/mcp/stdioTransport';

beforeEach(() => {
  h.invoke.mockClear();
  h.channels.length = 0;
});

const started = async () => {
  const transport = new TauriStdioTransport('/cfg/mcp.json', 'comfy');
  const onmessage = vi.fn();
  const onclose = vi.fn();
  transport.onmessage = onmessage;
  transport.onclose = onclose;
  await transport.start();
  return { transport, onmessage, onclose, channel: h.channels[0]! };
};

// A local MCP server, reached through the desktop app's stdio bridge: one
// JSON-RPC message per line each way.
describe('TauriStdioTransport', () => {
  it('starts the server by name and the path of mcp.json', async () => {
    await started();

    expect(h.invoke).toHaveBeenCalledWith('mcp_stdio_start', {
      configPath: '/cfg/mcp.json',
      name: 'comfy',
      onEvent: h.channels[0],
    });
  });

  it('sends each message as one line of JSON', async () => {
    const { transport } = await started();

    await transport.send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    expect(h.invoke).toHaveBeenCalledWith('mcp_stdio_send', {
      id: 7,
      message: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
    });
  });

  it("passes the server's messages on, and not its logs or stray output", async () => {
    const { onmessage, channel } = await started();

    channel.onmessage!({ type: 'message', line: '{"jsonrpc":"2.0","id":1,"result":{}}' });
    channel.onmessage!({ type: 'stderr', line: 'starting' });
    channel.onmessage!({ type: 'message', line: 'not json' });

    expect(onmessage.mock.calls).toEqual([[{ jsonrpc: '2.0', id: 1, result: {} }]]);
  });

  it('stops the server when closed', async () => {
    const { transport, onclose } = await started();

    await transport.close();

    expect(h.invoke).toHaveBeenCalledWith('mcp_stdio_stop', { id: 7 });
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('closes when the server exits on its own', async () => {
    const { transport, onclose, channel } = await started();

    channel.onmessage!({ type: 'closed' });
    await transport.close();

    expect(onclose).toHaveBeenCalledTimes(1);
    expect(h.invoke).not.toHaveBeenCalledWith('mcp_stdio_stop', expect.anything());
  });
});
