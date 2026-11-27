import { useState } from 'react';
import { canFullscreen, hardReload, toggleFullscreen } from '../device';
import { FullscreenIcon, MenuIcon, ReloadIcon, SettingsIcon } from './Icons';

interface Props {
  onSettings: () => void;
  notify: (text: string, kind?: 'error' | 'info') => void;
}

/** Burger menu at the top right. */
export function TopMenu({ onSettings, notify }: Props) {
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
            <button role="menuitem" onClick={() => pick(() => void hardReload())}>
              <ReloadIcon /> Reload UI
            </button>
            {canFullscreen() && (
              <button
                role="menuitem"
                onClick={() => pick(() => toggleFullscreen().catch(() => notify('Fullscreen not available', 'error')))}
              >
                <FullscreenIcon /> Fullscreen
              </button>
            )}
            <button role="menuitem" onClick={() => pick(onSettings)}>
              <SettingsIcon /> Settings
            </button>
          </div>
        </>
      )}
    </div>
  );
}
