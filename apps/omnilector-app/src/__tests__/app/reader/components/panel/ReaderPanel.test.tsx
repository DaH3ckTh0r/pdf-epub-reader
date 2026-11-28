// @vitest-environment happy-dom
import { bookDataStoreHooks } from '@/__tests__/helpers/book-data-store-mock';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  resize: null as null | ((height: string) => void),
  book: { hash: 'h1', title: 'Enterprise AI', metadata: { title: 'Enterprise AI' } },
  progress: undefined as [number, number] | undefined,
  settings: { globalReadSettings: { panelHeight: '30%', isPanelVisible: false } },
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: h.settings }),
}));
vi.mock('@/store/bookDataStore', () => {
  const stubs = () => ({
    getBookData: () => ({ book: h.book, bookDoc: { metadata: { language: 'en' } } }),
    getConfig: () => ({ progress: h.progress }),
  });
  return { ...bookDataStoreHooks(Object.assign(stubs, { getState: stubs })) };
});
vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({ getViewSettings: () => ({ rtl: false, isEink: false }) }),
}));
vi.mock('@/store/sidebarStore', () => ({
  useSidebarStore: () => ({ sideBarBookKey: 'book-1' }),
}));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    envConfig: {},
    appService: { getBookFileSize: vi.fn(async () => 1234) },
  }),
}));
vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (value: string) => value,
}));
vi.mock('@/hooks/usePanelResize', () => ({
  usePanelResize: ({ onResize }: { onResize: (height: string) => void }) => {
    h.resize = onResize;
    return { handleResizeStart: vi.fn(), handleResizeKeyDown: vi.fn() };
  },
}));
vi.mock('@/helpers/settings', () => ({ saveSysSettings: vi.fn() }));
vi.mock('@/utils/event', () => ({
  eventDispatcher: { dispatchSync: vi.fn(() => true), on: vi.fn(), off: vi.fn() },
}));
vi.mock('@/components/metadata/BookDetailView', () => ({
  default: ({ book, onEdit }: { book: { title: string }; onEdit?: () => void }) => (
    <div>
      <span>{book.title}</span>
      {onEdit && (
        <button type='button' onClick={onEdit}>
          Edit
        </button>
      )}
    </div>
  ),
}));

import ReaderPanel from '@/app/reader/components/panel/ReaderPanel';
import { usePanelStore } from '@/store/panelStore';
import { eventDispatcher } from '@/utils/event';
import { saveSysSettings } from '@/helpers/settings';

const { innerWidth } = window;
const setWidth = (width: number) =>
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });

const panel = () => screen.queryByRole('group', { name: 'Panel' });

describe('ReaderPanel', () => {
  beforeEach(() => {
    setWidth(1280);
    h.resize = null;
    h.settings.globalReadSettings = { panelHeight: '30%', isPanelVisible: false };
    usePanelStore.setState({ panelHeight: '30%', isPanelVisible: false });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    setWidth(innerWidth);
  });

  test('stays hidden until it is toggled', () => {
    render(<ReaderPanel />);
    expect(panel()).toBeNull();

    act(() => usePanelStore.getState().togglePanel());

    expect(panel()).toBeTruthy();
  });

  test('shows the open book in the Book Details tab', () => {
    h.settings.globalReadSettings.isPanelVisible = true;
    render(<ReaderPanel />);

    expect(screen.getByRole('tab', { name: 'Book Details', selected: true })).toBeTruthy();
    expect(screen.getByText('Enterprise AI')).toBeTruthy();
  });

  // The book is the snapshot taken when the reader opened it; the page count
  // comes from the live layout, as the sidebar's details button did (#5516).
  test('gives the dialog the page count of the layout on screen', () => {
    h.progress = [42, 317];
    h.settings.globalReadSettings.isPanelVisible = true;
    render(<ReaderPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(eventDispatcher.dispatchSync).toHaveBeenCalledWith(
      'show-book-details',
      expect.objectContaining({ hash: 'h1', progress: [42, 317] }),
    );
    h.progress = undefined;
  });

  test('opens the book details dialog to edit', () => {
    h.settings.globalReadSettings.isPanelVisible = true;
    render(<ReaderPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(eventDispatcher.dispatchSync).toHaveBeenCalledWith('show-book-details', h.book);
  });

  test('hides when Close is pressed and remembers that', () => {
    h.settings.globalReadSettings.isPanelVisible = true;
    render(<ReaderPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Close Panel' }));

    expect(panel()).toBeNull();
    expect(saveSysSettings).toHaveBeenCalledWith(
      {},
      'globalReadSettings',
      expect.objectContaining({ isPanelVisible: false }),
    );
  });

  test('takes the height it is resized to', () => {
    h.settings.globalReadSettings.isPanelVisible = true;
    render(<ReaderPanel />);

    act(() => h.resize?.('42%'));

    expect(usePanelStore.getState().panelHeight).toBe('42%');
    expect(panel()!.style.height).toBe('42%');
    expect(h.settings.globalReadSettings.panelHeight).toBe('42%');
  });

  test('is not shown on a phone-width window', () => {
    setWidth(390);
    h.settings.globalReadSettings.isPanelVisible = true;
    render(<ReaderPanel />);

    expect(panel()).toBeNull();
  });
});
