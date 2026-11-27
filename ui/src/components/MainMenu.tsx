import { useState } from 'react';
import { canFullscreen, hardReload, toggleFullscreen } from '../device';
import { FullscreenIcon, LayoutIcon, LogoutIcon, MenuIcon, PageIcon, ReloadIcon, SettingsIcon } from './Icons';

interface Props {
  onEditPage: () => void;
  onGlobal: () => void;
  onLayout: () => void;
  onLogout: () => void;
  notify: (text: string, kind?: 'error' | 'info') => void;
}

/** Burger menu in the bottom bar (edit mode only); opens upwards. */
export function MainMenu({ onEditPage, onGlobal, onLayout, onLogout, notify }: Props) {
  const [open, setOpen] = useState(false);

  function pick(fn: () => void) {
    setOpen(false);
    fn();
  }

  return (
    <div className="menu-wrap">
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>
        <MenuIcon />
      </button>
      {open && (
        <>
          <div className="menu-backdrop" onClick={() => setOpen(false)} />
          <div className="menu" role="menu">
            <button role="menuitem" onClick={() => pick(onEditPage)}>
              <PageIcon /> Current page
            </button>
            <button role="menuitem" onClick={() => pick(onGlobal)}>
              <SettingsIcon /> Global UI
            </button>
            <button role="menuitem" onClick={() => pick(() => void hardReload())}>
              <ReloadIcon /> Reload
            </button>
            {canFullscreen() && (
              <button
                role="menuitem"
                onClick={() => pick(() => toggleFullscreen().catch(() => notify('Fullscreen not available', 'error')))}
              >
                <FullscreenIcon /> Fullscreen
              </button>
            )}
            <button role="menuitem" onClick={() => pick(onLayout)}>
              <LayoutIcon /> Layout JSON
            </button>
            <button role="menuitem" className="danger" onClick={() => pick(onLogout)}>
              <LogoutIcon /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
