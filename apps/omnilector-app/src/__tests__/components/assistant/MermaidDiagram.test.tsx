// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async (_id: string, code: string) => {
    if (!code.startsWith('flowchart')) throw new Error('Parse error');
    return { svg: '<svg data-testid="diagram-svg"><text>A to B</text></svg>' };
  }),
}));
vi.mock('mermaid', () => ({ default: { initialize: h.initialize, render: h.render } }));

import { MermaidDiagram } from '@/components/assistant/MermaidDiagram';
import { AssistantTextPart } from '@/services/reedy/ui/parts/TextPart';
import { useThemeStore } from '@/store/themeStore';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// The AI tab shows ```mermaid blocks as diagrams; until a block parses (while
// it streams, or if the model got the syntax wrong) it shows as code.
describe('MermaidDiagram', () => {
  it('renders a valid diagram', async () => {
    render(<MermaidDiagram code={'flowchart TD\n  A --> B'} />);

    expect(await screen.findByTestId('diagram-svg')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Diagram' })).toBeTruthy();
    expect(h.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ securityLevel: 'strict', startOnLoad: false }),
    );
  });

  it('shows the code while it does not parse', async () => {
    render(<MermaidDiagram code={'flowch'} />);

    await waitFor(() => expect(h.render).toHaveBeenCalled());
    expect(screen.getByText('flowch')).toBeTruthy();
    expect(screen.queryByTestId('diagram-svg')).toBeNull();
  });

  it('uses the dark theme in dark mode', async () => {
    useThemeStore.setState({ isDarkMode: true });
    render(<MermaidDiagram code={'flowchart TD\n  A --> B'} />);

    await screen.findByTestId('diagram-svg');
    expect(h.initialize).toHaveBeenCalledWith(expect.objectContaining({ theme: 'dark' }));
    useThemeStore.setState({ isDarkMode: false });
  });

  it('renders mermaid blocks in agent replies', async () => {
    render(<AssistantTextPart text={'Here:\n\n```mermaid\nflowchart TD\n  A --> B\n```'} />);

    expect(await screen.findByTestId('diagram-svg')).toBeTruthy();
  });
});
