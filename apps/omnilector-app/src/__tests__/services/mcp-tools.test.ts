// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { connectMcpTools, type McpClientLike } from '@/services/ai/mcp/mcpTools';
import type { McpServerConfig } from '@/services/ai/mcp/mcpConfig';

const server = (name: string): McpServerConfig => ({
  name,
  type: 'http',
  url: `https://${name}.example/mcp`,
  headers: { Authorization: 'Bearer t' },
});

type FakeTool = {
  description: string;
  metadata?: { annotations?: { readOnlyHint?: boolean } };
  execute: ReturnType<typeof vi.fn>;
};

const fakeClient = (tools: Record<string, FakeTool>, instructions?: string) => {
  const client = {
    instructions,
    tools: vi.fn(async () => tools),
    close: vi.fn(async () => {}),
  };
  return client as unknown as McpClientLike & { close: ReturnType<typeof vi.fn> };
};

const text = (t: string) => ({ content: [{ type: 'text', text: t }] });
const run = (tool: unknown, input: unknown) =>
  (tool as { execute: (i: unknown, o: unknown) => Promise<unknown> }).execute(input, {
    toolCallId: 'c1',
    messages: [],
  });

// MCP tools reach the assistant through one bundle per turn: named after
// their server, asking the reader before anything that isn't read-only,
// showing returned images to the reader instead of feeding their bytes to
// the model.
describe('connectMcpTools', () => {
  it('names each tool after its server and passes the transport settings on', async () => {
    const search = { description: 'Search', execute: vi.fn(async () => text('ok')) };
    const createClient = vi.fn(async () => fakeClient({ 'space.search': search }, 'Use hf_fs'));
    const fetchFn = vi.fn() as unknown as typeof fetch;

    const bundle = await connectMcpTools([server('hugging face')], {
      createClient,
      fetch: fetchFn,
      requestApproval: vi.fn(),
      onImage: vi.fn(),
    });

    expect(Object.keys(bundle.tools)).toEqual(['hugging_face__space_search']);
    expect(bundle.instructions).toEqual(['hugging face: Use hf_fs']);
    expect(createClient).toHaveBeenCalledWith(
      expect.objectContaining({
        transport: {
          type: 'http',
          url: 'https://hugging face.example/mcp',
          headers: { Authorization: 'Bearer t' },
          fetch: fetchFn,
        },
      }),
    );
  });

  it('asks the reader before running a tool that is not read-only', async () => {
    const generate = { description: 'Generate', execute: vi.fn(async () => text('done')) };
    const requestApproval = vi.fn(async (..._args: unknown[]) => true);
    const bundle = await connectMcpTools([server('comfy')], {
      createClient: async () => fakeClient({ run_template: generate }),
      requestApproval,
      onImage: vi.fn(),
    });

    const result = await run(bundle.tools['comfy__run_template'], { template: 'flux' });

    expect(requestApproval.mock.calls[0]![0]).toEqual({
      server: 'comfy',
      tool: 'run_template',
      input: { template: 'flux' },
    });
    expect(generate.execute).toHaveBeenCalled();
    expect(result).toEqual(text('done'));
  });

  it('does not run a tool the reader declined, and tells the model so', async () => {
    const generate = { description: 'Generate', execute: vi.fn(async () => text('done')) };
    const bundle = await connectMcpTools([server('comfy')], {
      createClient: async () => fakeClient({ run_template: generate }),
      requestApproval: async () => false,
      onImage: vi.fn(),
    });

    const result = await run(bundle.tools['comfy__run_template'], {});

    expect(generate.execute).not.toHaveBeenCalled();
    expect(result).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'The reader declined to run this tool.' }],
    });
  });

  it('runs a read-only tool without asking', async () => {
    const search = {
      description: 'Search',
      metadata: { annotations: { readOnlyHint: true } },
      execute: vi.fn(async () => text('found')),
    };
    const requestApproval = vi.fn();
    const bundle = await connectMcpTools([server('hf')], {
      createClient: async () => fakeClient({ search }),
      requestApproval,
      onImage: vi.fn(),
    });

    expect(await run(bundle.tools['hf__search'], {})).toEqual(text('found'));
    expect(requestApproval).not.toHaveBeenCalled();
  });

  it('shows returned images to the reader and gives the model a placeholder', async () => {
    const preview = {
      description: 'Preview',
      metadata: { annotations: { readOnlyHint: true } },
      execute: vi.fn(async () => ({
        content: [
          { type: 'text', text: 'Here' },
          { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' },
        ],
      })),
    };
    const onImage = vi.fn();
    const bundle = await connectMcpTools([server('comfy')], {
      createClient: async () => fakeClient({ preview_media: preview }),
      requestApproval: vi.fn(),
      onImage,
    });

    const result = await run(bundle.tools['comfy__preview_media'], {});

    expect(onImage).toHaveBeenCalledWith({ mediaType: 'image/png', base64: 'iVBORw0KGgo=' });
    expect(result).toEqual({
      content: [
        { type: 'text', text: 'Here' },
        { type: 'text', text: '[An image was shown to the reader below your answer.]' },
      ],
    });
  });

  it('skips a server it cannot reach and keeps the others', async () => {
    const ok = fakeClient({ search: { description: 's', execute: vi.fn() } });
    const bundle = await connectMcpTools([server('down'), server('up')], {
      createClient: async ({ transport }) => {
        if ((transport as { url: string }).url.includes('down')) throw new Error('refused');
        return ok;
      },
      requestApproval: vi.fn(),
      onImage: vi.fn(),
    });

    expect(Object.keys(bundle.tools)).toEqual(['up__search']);
    expect(bundle.errors).toEqual(['down: refused']);
    await bundle.close();
    expect(ok.close).toHaveBeenCalled();
  });

  it('reaches a local server through the desktop bridge', async () => {
    const transport = { start: vi.fn(), send: vi.fn(), close: vi.fn() };
    const stdioTransport = vi.fn(() => transport);
    const createClient = vi.fn(async () =>
      fakeClient({ run: { description: 'r', execute: vi.fn() } }),
    );

    const bundle = await connectMcpTools([{ name: 'comfy', type: 'stdio' }], {
      createClient,
      stdioTransport,
      requestApproval: vi.fn(),
      onImage: vi.fn(),
    });

    expect(stdioTransport).toHaveBeenCalledWith({ name: 'comfy', type: 'stdio' });
    expect(createClient).toHaveBeenCalledWith(expect.objectContaining({ transport }));
    expect(Object.keys(bundle.tools)).toEqual(['comfy__run']);
  });

  it('says a local server needs the desktop app where there is no bridge', async () => {
    const bundle = await connectMcpTools([{ name: 'comfy', type: 'stdio' }], {
      createClient: vi.fn(),
      requestApproval: vi.fn(),
      onImage: vi.fn(),
    });

    expect(bundle.errors).toEqual(['comfy: Local MCP servers run only in the desktop app.']);
  });
});
