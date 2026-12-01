// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, vars?: Record<string, string>) =>
    key.replace(/\{\{(\w+)\}\}/g, (_, k) => vars?.[k] ?? ''),
}));

import McpApprovalCard from '@/app/reader/components/notebook/McpApprovalCard';
import { useMcpApprovalStore } from '@/store/mcpApprovalStore';

afterEach(() => {
  cleanup();
  useMcpApprovalStore.setState({ pending: [] });
});

const ask = (input: unknown = { template: 'flux', prompt: 'a castle' }, signal?: AbortSignal) =>
  useMcpApprovalStore
    .getState()
    .request({ server: 'comfy-cloud', tool: 'run_template', input }, signal);

// A tool call that isn't read-only waits for the reader in the AI tab.
describe('MCP tool approval', () => {
  it('shows nothing when no tool is waiting', () => {
    const { container } = render(<McpApprovalCard />);
    expect(container.textContent).toBe('');
  });

  it('shows the tool and what it will be sent, and runs it when allowed', async () => {
    render(<McpApprovalCard />);
    let answer!: Promise<boolean>;
    act(() => {
      answer = ask();
    });

    expect(screen.getByText('comfy-cloud wants to run run_template')).toBeTruthy();
    expect(screen.getByText(/"prompt": "a castle"/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));

    expect(await answer).toBe(true);
    expect(screen.queryByText(/wants to run/)).toBeNull();
  });

  it('declines when denied', async () => {
    render(<McpApprovalCard />);
    let answer!: Promise<boolean>;
    act(() => {
      answer = ask();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(await answer).toBe(false);
  });

  it('declines when the answer is stopped while waiting', async () => {
    render(<McpApprovalCard />);
    const controller = new AbortController();
    let answer!: Promise<boolean>;
    act(() => {
      answer = ask({}, controller.signal);
    });
    act(() => controller.abort());

    expect(await answer).toBe(false);
    expect(screen.queryByText(/wants to run/)).toBeNull();
  });
});
