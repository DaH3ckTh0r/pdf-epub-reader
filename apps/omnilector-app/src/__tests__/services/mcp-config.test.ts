// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { AppService } from '@/types/system';
import {
  MCP_CONFIG_FILE,
  loadMcpServers,
  mcpConfigError,
  parseMcpConfig,
} from '@/services/ai/mcp/mcpConfig';

const fakeAppService = (files: Record<string, string> = {}) => {
  const state = { files: { ...files } };
  const service = {
    exists: async (path: string) => path in state.files,
    writeFile: async (path: string, _base: string, content: string) => {
      state.files[path] = content;
    },
    readFile: async (path: string) => state.files[path]!,
  } as unknown as AppService;
  return { service, state };
};

// MCP servers are listed in mcp.json in the settings folder, in the
// "mcpServers" format other MCP clients use.
describe('MCP config', () => {
  it('reads remote servers with their headers, leaving out disabled ones', () => {
    const servers = parseMcpConfig(
      JSON.stringify({
        mcpServers: {
          huggingface: {
            type: 'http',
            url: 'https://huggingface.co/mcp',
            headers: { Authorization: 'Bearer hf_x' },
          },
          'comfy-cloud': { url: 'https://cloud.comfy.org/mcp', disabled: true },
          legacy: { type: 'sse', url: 'http://localhost:9000/sse' },
        },
      }),
    );

    expect(servers).toEqual([
      {
        name: 'huggingface',
        type: 'http',
        url: 'https://huggingface.co/mcp',
        headers: { Authorization: 'Bearer hf_x' },
      },
      { name: 'legacy', type: 'sse', url: 'http://localhost:9000/sse', headers: {} },
    ]);
  });

  // Local servers are started by the desktop app, which reads their command
  // from mcp.json itself; the chat only needs their name.
  it('reads servers started by a command as local servers', () => {
    expect(
      parseMcpConfig(
        JSON.stringify({
          mcpServers: {
            comfy: { command: 'comfy-mcp', env: { COMFY_BIN: '/x' } },
            off: { command: 'npx', disabled: true },
          },
        }),
      ),
    ).toEqual([{ name: 'comfy', type: 'stdio' }]);
  });

  it('reads nothing from a file that is not valid JSON', () => {
    expect(parseMcpConfig('{ nope')).toEqual([]);
  });

  it('creates mcp.json the first time, with Hugging Face and Comfy Cloud ready to turn on', async () => {
    const { service, state } = fakeAppService();

    const servers = await loadMcpServers(service);

    const written = JSON.parse(state.files[MCP_CONFIG_FILE]!);
    expect(written.mcpServers.huggingface).toMatchObject({
      type: 'http',
      url: 'https://huggingface.co/mcp',
      disabled: true,
    });
    expect(written.mcpServers['comfy-cloud']).toMatchObject({
      type: 'http',
      url: 'https://cloud.comfy.org/mcp',
      disabled: true,
    });
    expect(servers).toEqual([]);
  });

  it('loads the servers in an existing mcp.json without changing it', async () => {
    const text = JSON.stringify({ mcpServers: { hf: { url: 'https://huggingface.co/mcp' } } });
    const { service, state } = fakeAppService({ [MCP_CONFIG_FILE]: text });

    expect((await loadMcpServers(service)).map((s) => s.name)).toEqual(['hf']);
    expect(state.files[MCP_CONFIG_FILE]).toBe(text);
  });
});

describe('mcpConfigError', () => {
  it('accepts a file with an mcpServers object', () => {
    expect(mcpConfigError('{ "mcpServers": {} }')).toBeNull();
  });

  it('says what is wrong otherwise', () => {
    expect(mcpConfigError('{ "mcp')).toMatch(/^Not valid JSON/);
    expect(mcpConfigError('[]')).toBe('mcp.json needs an "mcpServers" object.');
    expect(mcpConfigError('{ "mcpServers": [] }')).toBe('mcp.json needs an "mcpServers" object.');
  });
});
