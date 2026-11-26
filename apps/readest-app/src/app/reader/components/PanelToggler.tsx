import React from 'react';
import { TbLayoutBottombar, TbLayoutBottombarFilled } from 'react-icons/tb';

import { useSidebarStore } from '@/store/sidebarStore';
import { usePanelStore } from '@/store/panelStore';
import { useTranslation } from '@/hooks/useTranslation';
import Button from '@/components/Button';

interface PanelTogglerProps {
  bookKey: string;
}

// The panel shows the book the sidebar follows; in a multi-book view the header
// that toggles it brings its book there, as the sidebar toggle does.
const PanelToggler: React.FC<PanelTogglerProps> = ({ bookKey }) => {
  const _ = useTranslation();
  const { sideBarBookKey, setSideBarBookKey } = useSidebarStore();
  const { isPanelVisible, togglePanel, setPanelVisible } = usePanelStore();
  const isShown = isPanelVisible && sideBarBookKey === bookKey;
  const handleTogglePanel = () => {
    if (sideBarBookKey === bookKey) {
      togglePanel();
    } else {
      setSideBarBookKey(bookKey);
      setPanelVisible(true);
    }
  };
  return (
    <Button
      icon={
        isShown ? (
          <TbLayoutBottombarFilled className='text-base-content' />
        ) : (
          <TbLayoutBottombar className='text-base-content' />
        )
      }
      onClick={handleTogglePanel}
      label={_('Toggle Panel')}
    />
  );
};

export default PanelToggler;
