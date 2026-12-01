import type { AppService } from '@/types/system';
import { useMcpApprovalStore } from '@/store/mcpApprovalStore';
import { getAIFetch } from '../utils/httpFetch';
import { MCP_CONFIG_FILE, loadMcpServers } from './mcpConfig';
import { TauriStdioTransport } from './stdioTransport';
import { connectMcpTools, type McpClientLike, type McpToolBundle } from './mcpTools';

/**
 * The MCP tools for one chat turn: the servers in mcp.json, remote ones
 * reached through the app's HTTP client (no CORS), local ones through the
 * desktop app's stdio bridge, with the reader approving tool calls in the
 * AI tab. Null when no server is turned on.
 */
export async function connectConfiguredMcp(
  appService: AppService,
  onImage: (image: { mediaType: string; base64: string }) => void,
): Promise<McpToolBundle | null> {
  const servers = await loadMcpServers(appService);
  if (!servers.length) return null;
  const { createMCPClient } = await import('@ai-sdk/mcp');
  const configPath = await appService.resolveFilePath(MCP_CONFIG_FILE, 'Settings');
  return connectMcpTools(servers, {
    createClient: (config) =>
      createMCPClient(config as Parameters<typeof createMCPClient>[0]) as Promise<McpClientLike>,
    stdioTransport: appService.isDesktopApp
      ? (server) => new TauriStdioTransport(configPath, server.name)
      : undefined,
    fetch: getAIFetch(),
    requestApproval: (request, signal) => useMcpApprovalStore.getState().request(request, signal),
    onImage,
  });
}
