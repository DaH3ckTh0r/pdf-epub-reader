// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  move: null as null | ((data: { clientX: number; clientY: number }) => void),
  key: null as null | ((data: { key: string; step: number }) => void),
}));

vi.mock('@/hooks/useDrag', () => ({
  useDrag: (
    onMove: (data: { clientX: number; clientY: number }) => void,
    onKey: (data: { key: string; step: number }) => void,
  ) => {
    h.move = onMove;
    h.key = onKey;
    return { handleDragStart: vi.fn(), handleDragKeyDown: vi.fn() };
  },
}));

import { usePanelResize } from '@/hooks/usePanelResize';

const { innerHeight } = window;

// The bottom panel resizes on the vertical axis: its height is the share of the
// window below the pointer, the way VS Code's panel follows its top edge.
describe('usePanelResize on the bottom edge', () => {
  afterEach(() => {
    Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true });
  });

  const setup = (height = '30%') => {
    Object.defineProperty(window, 'innerHeight', { value: 1000, configurable: true });
    const onResize = vi.fn();
    renderHook(() =>
      usePanelResize({
        side: 'bottom',
        minWidth: 0.1,
        maxWidth: 0.6,
        getWidth: () => height,
        onResize,
      }),
    );
    return onResize;
  };

  test('sizes the panel to the space below the pointer', () => {
    const onResize = setup();
    h.move?.({ clientX: 10, clientY: 600 });
    expect(onResize).toHaveBeenLastCalledWith('40%');
  });

  test('keeps the height within its limits', () => {
    const onResize = setup();
    h.move?.({ clientX: 10, clientY: 50 });
    expect(onResize).toHaveBeenLastCalledWith('60%');
    h.move?.({ clientX: 10, clientY: 990 });
    expect(onResize).toHaveBeenLastCalledWith('10%');
  });

  test('grows with ArrowUp and shrinks with ArrowDown', () => {
    const onResize = setup('30%');
    h.key?.({ key: 'ArrowUp', step: 0.05 });
    expect(onResize).toHaveBeenLastCalledWith('35%');
    h.key?.({ key: 'ArrowDown', step: 0.05 });
    expect(onResize).toHaveBeenLastCalledWith('25%');
  });
});
