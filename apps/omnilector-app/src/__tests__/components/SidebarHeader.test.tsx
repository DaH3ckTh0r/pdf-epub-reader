// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/hooks/useTrafficLight', () => ({
  useTrafficLight: () => ({ isTrafficLightVisible: false }),
}));
vi.mock('@/hooks/useResponsiveSize', () => ({ useResponsiveSize: (n: number) => n }));
vi.mock('@/components/Dropdown', () => ({ default: () => null }));
vi.mock('@/app/reader/components/sidebar/BookMenu', () => ({ default: () => null }));
vi.mock('@/app/reader/components/SidebarToggler', () => ({
  default: () => <button type='button'>sidebar-toggler</button>,
}));

import SidebarHeader from '@/app/reader/components/sidebar/Header';

// The sidebar is toggled from the reader header's layout group (sidebar, panel,
// Notebook), so its own header no longer carries a second toggle.
describe('SidebarHeader', () => {
  afterEach(() => cleanup());

  const renderHeader = () =>
    render(
      <SidebarHeader
        isPinned={false}
        isSearchBarVisible={false}
        onClose={vi.fn()}
        onTogglePin={vi.fn()}
        onToggleSearchBar={vi.fn()}
      />,
    );

  it('has no sidebar toggle of its own', () => {
    renderHeader();
    expect(screen.queryByText('sidebar-toggler')).toBeNull();
  });

  it('keeps Close, search and pin', () => {
    renderHeader();
    expect(screen.getByTitle('Close')).toBeTruthy();
    expect(screen.getByTitle('Show Search Bar')).toBeTruthy();
    expect(screen.getByTitle('Pin Sidebar')).toBeTruthy();
  });
});
