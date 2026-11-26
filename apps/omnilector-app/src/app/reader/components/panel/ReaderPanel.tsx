import clsx from 'clsx';
import React, { useEffect, useMemo, useState } from 'react';
import { MdClose } from 'react-icons/md';

import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useBookData, useBookDataStore } from '@/store/bookDataStore';
import { useReaderStore } from '@/store/readerStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { usePanelStore } from '@/store/panelStore';
import { useTranslation } from '@/hooks/useTranslation';
import { usePanelResize } from '@/hooks/usePanelResize';
import { saveSysSettings } from '@/helpers/settings';
import { eventDispatcher } from '@/utils/event';
import BookDetailView from '@/components/metadata/BookDetailView';

const MIN_PANEL_HEIGHT = 0.1;
const MAX_PANEL_HEIGHT = 0.6;
const DEFAULT_PANEL_HEIGHT = '30%';

// VS Code's "Panel": a resizable strip under the book, between the sidebar and
// the Notebook. Desktop and tablet only; a phone has no room under the page.
const ReaderPanel: React.FC = () => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings } = useSettingsStore();
  const { sideBarBookKey } = useSidebarStore();
  const { getViewSettings } = useReaderStore();
  const { panelHeight, isPanelVisible, getPanelHeight, setPanelHeight, setPanelVisible } =
    usePanelStore();
  const bookData = useBookData(sideBarBookKey);
  // bookData.book is the snapshot taken when the reader opened the book; the
  // page count of the layout on screen is in the live config (#5516). Only the
  // total is selected, so a page turn does not re-render the panel.
  const pageTotal = useBookDataStore((s) => s.getConfig(sideBarBookKey)?.progress?.[1]);
  const snapshot = bookData?.book;
  const withLiveProgress = () => {
    const progress = useBookDataStore.getState().getConfig(sideBarBookKey)?.progress;
    return snapshot && progress ? { ...snapshot, progress } : snapshot;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const book = useMemo(withLiveProgress, [snapshot, pageTotal]);
  const [fileSize, setFileSize] = useState<number | null>(null);

  const isMobile = window.innerWidth < 640;

  useEffect(() => {
    setPanelHeight(settings.globalReadSettings.panelHeight || DEFAULT_PANEL_HEIGHT);
    setPanelVisible(!isMobile && !!settings.globalReadSettings.isPanelVisible);
    // The settings store only hydrates the panel store when the panel mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save the open state however it changed: the header toggle, Ctrl+J or Close.
  useEffect(
    () =>
      usePanelStore.subscribe((state, prev) => {
        if (state.isPanelVisible === prev.isPanelVisible) return;
        saveSysSettings(envConfig, 'globalReadSettings', {
          ...settings.globalReadSettings,
          isPanelVisible: state.isPanelVisible,
        });
      }),
    [envConfig, settings],
  );

  useEffect(() => {
    if (!book || !appService) return;
    let cancelled = false;
    appService
      .getBookFileSize(book)
      .then((size) => !cancelled && setFileSize(size))
      .catch(() => !cancelled && setFileSize(null));
    return () => {
      cancelled = true;
    };
  }, [book, appService]);

  const handleResize = (height: string) => {
    setPanelHeight(height);
    settings.globalReadSettings.panelHeight = height;
  };

  const { handleResizeStart, handleResizeKeyDown } = usePanelResize({
    side: 'bottom',
    minWidth: MIN_PANEL_HEIGHT,
    maxWidth: MAX_PANEL_HEIGHT,
    getWidth: getPanelHeight,
    onResize: handleResize,
  });

  if (isMobile || !isPanelVisible || !sideBarBookKey || !book) return null;
  const isEink = getViewSettings(sideBarBookKey)?.isEink;

  return (
    <div
      className={clsx(
        'reader-panel relative flex shrink-0 select-none flex-col font-sans text-sm',
        isEink
          ? 'bg-base-100 border-base-content border-t'
          : 'bg-base-200 border-base-300 border-t',
      )}
      role='group'
      aria-label={_('Panel')}
      style={{ height: panelHeight || DEFAULT_PANEL_HEIGHT }}
    >
      <div
        className='drag-bar absolute -top-2 left-0 z-10 h-0.5 w-full cursor-row-resize bg-transparent p-2'
        role='slider'
        tabIndex={0}
        aria-label={_('Resize Panel')}
        aria-orientation='vertical'
        aria-valuenow={parseFloat(panelHeight)}
        onMouseDown={handleResizeStart}
        onTouchStart={handleResizeStart}
        onKeyDown={handleResizeKeyDown}
      />
      <div className='flex h-9 shrink-0 items-center gap-x-2 px-3'>
        <div role='tablist' aria-label={_('Panel')} className='flex h-full items-center'>
          <button
            type='button'
            role='tab'
            aria-selected='true'
            className='border-base-content flex h-full items-center border-b-2 px-2 text-xs font-medium uppercase tracking-wide'
          >
            {_('Book Details')}
          </button>
        </div>
        <button
          type='button'
          title={_('Close Panel')}
          aria-label={_('Close Panel')}
          onClick={() => setPanelVisible(false)}
          className='btn btn-ghost btn-circle eink:bg-transparent ms-auto h-6 min-h-6 w-6'
        >
          <MdClose size={16} />
        </button>
      </div>
      <div role='tabpanel' className='min-h-0 flex-1 select-text overflow-y-auto px-4 pb-4'>
        <BookDetailView
          book={book}
          metadata={book.metadata ?? null}
          fileSize={fileSize}
          onEdit={() => eventDispatcher.dispatchSync('show-book-details', withLiveProgress())}
        />
      </div>
    </div>
  );
};

export default ReaderPanel;
