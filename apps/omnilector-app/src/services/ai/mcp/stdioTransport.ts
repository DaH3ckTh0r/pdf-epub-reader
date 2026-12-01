import { Channel, invoke } from '@tauri-apps/api/core';

type StdioEvent =
  | { type: 'message'; line: string }
  | { type: 'stderr'; line: string }
  | { type: 'closed' };
type JSONRPCMessage = Record<string, unknown>;

/**
 * An MCP transport to a local server through the desktop app's stdio bridge
 * (src-tauri/src/mcp_stdio.rs). The bridge reads the server's command from
 * mcp.json; this only names the server.
 */
export class TauriStdioTransport {
  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;
  private id?: number;

  constructor(
    private readonly configPath: string,
    private readonly name: string,
  ) {}

  async start(): Promise<void> {
    const onEvent = new Channel<StdioEvent>();
    onEvent.onmessage = (event) => {
      if (event.type === 'stderr') return console.debug(`[MCP ${this.name}] ${event.line}`);
      if (event.type === 'closed') return this.closed();
      try {
        this.onmessage?.(JSON.parse(event.line));
      } catch {
        // Some servers print to stdout besides their messages.
      }
    };
    this.id = await invoke<number>('mcp_stdio_start', {
      configPath: this.configPath,
      name: this.name,
      onEvent,
    });
  }

  async send(message: JSONRPCMessage): Promise<void> {
    if (this.id === undefined) throw new Error(`MCP server ${this.name} is not running`);
    await invoke('mcp_stdio_send', { id: this.id, message: JSON.stringify(message) });
  }

  async close(): Promise<void> {
    const id = this.id;
    if (id === undefined) return;
    this.id = undefined;
    await invoke('mcp_stdio_stop', { id });
    this.onclose?.();
  }

  private closed() {
    if (this.id === undefined) return;
    this.id = undefined;
    this.onclose?.();
  }
}
