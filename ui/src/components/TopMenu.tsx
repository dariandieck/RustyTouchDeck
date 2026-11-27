import { useState } from 'react';
import { canFullscreen, hardReload, toggleFullscreen } from '../device';
import { EditIcon, FullscreenIcon, LayoutIcon, LogoutIcon, MenuIcon, ReloadIcon } from './Icons';

interface Props {
  editing: boolean;
  onEdit: () => void;
  onLayout: () => void;
  onLogout: () => void;
  notify: (text: string, kind?: 'error' | 'info') => void;
}

/** Burger menu at the top right. */
export function TopMenu({ editing, onEdit, onLayout, onLogout, notify }: Props) {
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
            {!editing && (
              <button role="menuitem" onClick={() => pick(onEdit)}>
                <EditIcon /> Edit buttons
              </button>
            )}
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
