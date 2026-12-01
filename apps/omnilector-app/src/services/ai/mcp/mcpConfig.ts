import type { AppService } from '@/types/system';
import { aiLogger } from '../logger';

/**
 * MCP servers the AI assistant can use, listed in `mcp.json` in the settings
 * folder in the "mcpServers" format other MCP clients share:
 *
 *   { "mcpServers": { "huggingface": { "type": "http", "url": "...",
 *       "headers": { "Authorization": "Bearer hf_..." } } } }
 *
 * Remote servers (http, sse) work everywhere; servers started by a
 * "command" run on desktop, through the stdio bridge (mcp_stdio.rs).
 */
export const MCP_CONFIG_FILE = 'mcp.json';

export type McpServerConfig =
  | { name: string; type: 'http' | 'sse'; url: string; headers: Record<string, string> }
  /** Started by the desktop app, which reads its command from mcp.json. */
  | { name: string; type: 'stdio' };

// Written the first time, turned off: Hugging Face works without a token
// (with rate limits; add "headers": {"Authorization": "Bearer hf_..."} for
// more), Comfy Cloud needs an API key from platform.comfy.org.
const TEMPLATE = {
  mcpServers: {
    huggingface: { type: 'http', url: 'https://huggingface.co/mcp', disabled: true },
    'comfy-cloud': {
      type: 'http',
      url: 'https://cloud.comfy.org/mcp',
      headers: { 'X-API-Key': 'comfyui-...' },
      disabled: true,
    },
  },
};

interface RawServer {
  type?: string;
  url?: unknown;
  headers?: Record<string, unknown>;
  disabled?: boolean;
  command?: unknown;
}

export function parseMcpConfig(text: string): McpServerConfig[] {
  let raw: { mcpServers?: Record<string, RawServer> };
  try {
    raw = JSON.parse(text);
  } catch {
    aiLogger.chat.error(`${MCP_CONFIG_FILE} is not valid JSON`);
    return [];
  }
  return Object.entries(raw?.mcpServers ?? {}).flatMap<McpServerConfig>(([name, server]) => {
    if (!server || server.disabled) return [];
    if (typeof server.command === 'string') return [{ name, type: 'stdio' as const }];
    if (typeof server.url !== 'string') return [];
    const headers = Object.fromEntries(
      Object.entries(server.headers ?? {}).filter(([, v]) => typeof v === 'string'),
    ) as Record<string, string>;
    return [
      {
        name,
        type: server.type === 'sse' ? ('sse' as const) : ('http' as const),
        url: server.url,
        headers,
      },
    ];
  });
}

/** The text of mcp.json, written from the template the first time. */
export async function readMcpConfig(appService: AppService): Promise<string> {
  if (!(await appService.exists(MCP_CONFIG_FILE, 'Settings'))) {
    await appService.writeFile(
      MCP_CONFIG_FILE,
      'Settings',
      `${JSON.stringify(TEMPLATE, null, 2)}\n`,
    );
  }
  return (await appService.readFile(MCP_CONFIG_FILE, 'Settings', 'text')) as string;
}

/** Why a text can't be saved as mcp.json, or null when it can. */
export function mcpConfigError(text: string): string | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return `Not valid JSON: ${(e as Error).message}`;
  }
  const servers = (raw as { mcpServers?: unknown } | null)?.mcpServers;
  return servers && typeof servers === 'object' && !Array.isArray(servers)
    ? null
    : `${MCP_CONFIG_FILE} needs an "mcpServers" object.`;
}

export async function saveMcpConfig(appService: AppService, text: string): Promise<void> {
  await appService.writeFile(MCP_CONFIG_FILE, 'Settings', text);
}

export async function loadMcpServers(appService: AppService): Promise<McpServerConfig[]> {
  try {
    return parseMcpConfig(await readMcpConfig(appService));
  } catch (e) {
    aiLogger.chat.error(`Couldn't read ${MCP_CONFIG_FILE}: ${(e as Error).message}`);
    return [];
  }
}
