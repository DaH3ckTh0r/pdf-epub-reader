// @vitest-environment happy-dom
import { bookDataStoreHooks } from '@/__tests__/helpers/book-data-store-mock';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  isMobile: false,
  mounts: 0,
  unmounts: 0,
  resize: null as null | ((width: string) => void),
  settings: {
    globalReadSettings: {
      notebookWidth: '30%',
      isNotebookPinned: false,
      notebookActiveTab: 'notes' as const,
    },
  },
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: h.settings }),
}));

vi.mock('@/store/bookDataStore', () => ({
  ...bookDataStoreHooks(() => ({
    getBookData: () => ({ bookDoc: { metadata: { language: 'en' } } }),
    getConfig: () => ({ booknotes: [] }),
    setConfig: vi.fn(),
    updateBooknotes: vi.fn(),
    saveConfig: vi.fn(),
  })),
}));

vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({ getViewSettings: () => ({ rtl: false, isEink: false }) }),
}));

vi.mock('@/store/sidebarStore', () => ({
  useSidebarStore: () => ({
    sideBarBookKey: 'book-1',
    setSideBarVisible: vi.fn(),
    setSearchBarVisible: vi.fn(),
    clearBooknotesNav: vi.fn(),
  }),
}));

vi.mock('@/store/aiChatStore', async () => {
  const { create } = await import('zustand');
  return { useAIChatStore: create(() => ({ activeConversationId: null as string | null })) };
});

vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({
    updateAppTheme: vi.fn(),
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    systemUIVisible: false,
    statusBarHeight: 0,
  }),
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: { isMobile: h.isMobile } }),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (value: string) => value,
}));

vi.mock('@/hooks/useSwipeToDismiss', () => ({
  useSwipeToDismiss: () => ({
    panelRef: { current: null },
    overlayRef: { current: null },
    panelHeight: { current: 0 },
    handleVerticalDragStart: vi.fn(),
  }),
}));

vi.mock('@/hooks/usePanelResize', () => ({
  usePanelResize: ({ onResize }: { onResize: (width: string) => void }) => {
    h.resize = onResize;
    return { handleResizeStart: vi.fn(), handleResizeKeyDown: vi.fn() };
  },
}));

vi.mock('@/hooks/useShortcuts', () => ({ default: vi.fn() }));
vi.mock('@/helpers/settings', () => ({ saveSysSettings: vi.fn() }));
vi.mock('@/utils/event', () => ({
  eventDispatcher: { on: vi.fn(), off: vi.fn() },
}));
vi.mock('@/app/reader/hooks/useNotebookDocumentCoordinator', () => ({
  flushNotebookDocument: vi.fn(),
  useNotebookDocumentCoordinator: vi.fn(),
}));
vi.mock('@/components/Overlay', () => ({ Overlay: () => null }));
vi.mock('@/hooks/useResponsiveSize', () => ({ useResponsiveSize: (size: number) => size }));
vi.mock('@/app/reader/components/notebook/NotebookEditor', () => ({
  default: () => <div data-testid='notes-editor' />,
}));
vi.mock('@/app/reader/components/notebook/NotebookTabNavigation', () => ({
  default: () => null,
}));
vi.mock('@/app/reader/components/notebook/AIAssistant', async () => {
  const { useEffect } = await import('react');
  return {
    default: function AIAssistantMock() {
      useEffect(() => {
        h.mounts += 1;
        return () => {
          h.unmounts += 1;
        };
      }, []);
      return <div data-testid='ai-assistant' />;
    },
  };
});

import Notebook from '@/app/reader/components/notebook/Notebook';
import { useNotebookStore } from '@/store/notebookStore';
import { useAIChatStore } from '@/store/aiChatStore';
import { act } from '@testing-library/react';

// Saving a new chat makes it the active session. Remounting the AI tab then
// threw the chat away mid-reply; the tab swaps threads itself (threadKey).
describe('Study Panel AI tab', () => {
  beforeEach(() => {
    h.mounts = 0;
    h.unmounts = 0;
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  test('keeps the assistant mounted when the active session changes', () => {
    render(<Notebook />);
    act(() => {
      useNotebookStore.getState().setNotebookVisible(true);
      useNotebookStore.getState().setNotebookActiveTab('ai');
    });
    expect(h.mounts).toBe(1);

    act(() => useAIChatStore.setState({ activeConversationId: 'saved-session' }));

    expect(h.mounts).toBe(1);
  });

  const openAiTab = () => {
    render(<Notebook />);
    act(() => {
      useNotebookStore.getState().setNotebookVisible(true);
      useNotebookStore.getState().setNotebookActiveTab('ai');
    });
  };
  const visible = (el: HTMLElement) => !el.closest('[hidden]');

  // Switching tabs or closing the panel while waiting for a reply used to
  // unmount the chat, which cancelled the request and lost the reply.
  test('keeps the chat running while another tab is shown', () => {
    openAiTab();

    act(() => useNotebookStore.getState().setNotebookActiveTab('notes'));

    expect(h.unmounts).toBe(0);
    expect(visible(screen.getByTestId('ai-assistant'))).toBe(false);
    expect(visible(screen.getByTestId('notes-editor'))).toBe(true);

    act(() => useNotebookStore.getState().setNotebookActiveTab('ai'));
    expect(h.mounts).toBe(1);
    expect(visible(screen.getByTestId('ai-assistant'))).toBe(true);
    expect(screen.queryByTestId('notes-editor')).toBeNull();
  });

  test('keeps the chat running while the panel is closed', () => {
    openAiTab();

    act(() => useNotebookStore.getState().setNotebookVisible(false));

    expect(h.unmounts).toBe(0);
    expect(visible(screen.getByTestId('ai-assistant'))).toBe(false);

    act(() => useNotebookStore.getState().setNotebookVisible(true));
    expect(h.mounts).toBe(1);
    expect(visible(screen.getByTestId('ai-assistant'))).toBe(true);
  });

  test('does not keep the notes editor while the panel is closed', () => {
    render(<Notebook />);
    act(() => {
      useNotebookStore.getState().setNotebookVisible(true);
      useNotebookStore.getState().setNotebookActiveTab('notes');
    });
    expect(screen.getByTestId('notes-editor')).toBeTruthy();

    act(() => useNotebookStore.getState().setNotebookVisible(false));

    expect(screen.queryByTestId('notes-editor')).toBeNull();
  });
});
