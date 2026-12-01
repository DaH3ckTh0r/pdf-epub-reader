import type { ToolSet } from 'ai';
import { aiLogger } from '../logger';
import type { McpServerConfig } from './mcpConfig';

/** The part of an `@ai-sdk/mcp` client the chat uses. */
export interface McpClientLike {
  instructions?: string;
  tools(): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

export interface McpApprovalRequest {
  server: string;
  tool: string;
  input: unknown;
}

export interface McpToolBundle {
  tools: ToolSet;
  /** What each server says about how to use it, for the system prompt. */
  instructions: string[];
  /** Servers that couldn't be reached, with why. */
  errors: string[];
  close(): Promise<void>;
}

/** An MCP transport object, as `@ai-sdk/mcp` takes it. */
export interface McpTransportLike {
  start(): Promise<void>;
  send(message: Record<string, unknown>): Promise<void>;
  close(): Promise<void>;
}

type RemoteTransport = {
  type: 'http' | 'sse';
  url: string;
  headers: Record<string, string>;
  fetch?: typeof fetch;
};

interface ConnectOptions {
  createClient: (config: {
    transport: RemoteTransport | McpTransportLike;
    clientName: string;
  }) => Promise<McpClientLike>;
  /** Reaches a local server; only the desktop app has one. */
  stdioTransport?: (server: Extract<McpServerConfig, { type: 'stdio' }>) => McpTransportLike;
  fetch?: typeof fetch;
  /** Resolves true when the reader allows the call. */
  requestApproval: (request: McpApprovalRequest, signal?: AbortSignal) => Promise<boolean>;
  /** An image a tool returned, for the answer. */
  onImage: (image: { mediaType: string; base64: string }) => void;
}

type McpContent = { type: string; text?: string; data?: string; mimeType?: string };
type McpTool = {
  metadata?: { annotations?: { readOnlyHint?: boolean } };
  execute: (input: unknown, options: unknown) => Promise<unknown>;
};

// Tool names reach the model; providers allow [a-zA-Z0-9_-]{1,64}.
const toolName = (server: string, tool: string) =>
  `${server}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);

const DECLINED = {
  isError: true,
  content: [{ type: 'text', text: 'The reader declined to run this tool.' }],
};

/**
 * Connects the configured MCP servers for one chat turn. Tools that don't
 * say they are read-only ask the reader first. Images a tool returns go to
 * the reader; the model gets a placeholder instead of the image bytes.
 */
export async function connectMcpTools(
  servers: McpServerConfig[],
  { createClient, stdioTransport, fetch, requestApproval, onImage }: ConnectOptions,
): Promise<McpToolBundle> {
  const clients: McpClientLike[] = [];
  const tools: ToolSet = {};
  const instructions: string[] = [];
  const errors: string[] = [];

  for (const server of servers) {
    try {
      let transport: RemoteTransport | McpTransportLike;
      if (server.type === 'stdio') {
        if (!stdioTransport) throw new Error('Local MCP servers run only in the desktop app.');
        transport = stdioTransport(server);
      } else {
        transport = {
          type: server.type,
          url: server.url,
          headers: server.headers,
          ...(fetch ? { fetch } : {}),
        };
      }
      const client = await createClient({ transport, clientName: 'omnilector' });
      clients.push(client);
      if (client.instructions) instructions.push(`${server.name}: ${client.instructions}`);
      for (const [name, raw] of Object.entries(await client.tools())) {
        const tool = raw as McpTool;
        const readOnly = tool.metadata?.annotations?.readOnlyHint === true;
        tools[toolName(server.name, name)] = {
          ...(raw as object),
          execute: async (input: unknown, options: unknown) => {
            const signal = (options as { abortSignal?: AbortSignal } | undefined)?.abortSignal;
            const request = { server: server.name, tool: name, input };
            if (!readOnly && !(await requestApproval(request, signal))) {
              return DECLINED;
            }
            return withoutImages(await tool.execute(input, options), onImage);
          },
        } as ToolSet[string];
      }
    } catch (e) {
      errors.push(`${server.name}: ${(e as Error).message}`);
      aiLogger.chat.error(`MCP server ${server.name}: ${(e as Error).message}`);
    }
  }

  return {
    tools,
    instructions,
    errors,
    close: async () => {
      await Promise.allSettled(clients.map((c) => c.close()));
    },
  };
}

function withoutImages(result: unknown, onImage: ConnectOptions['onImage']): unknown {
  const content = (result as { content?: McpContent[] })?.content;
  if (!Array.isArray(content)) return result;
  return {
    ...(result as object),
    content: content.map((part) => {
      if (part.type !== 'image' || !part.data || !part.mimeType) return part;
      onImage({ mediaType: part.mimeType, base64: part.data });
      return { type: 'text', text: '[An image was shown to the reader below your answer.]' };
    }),
  };
}
