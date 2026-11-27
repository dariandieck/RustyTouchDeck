import { useEffect, type ReactNode } from 'react';
import { CloseIcon } from './Icons';

let openSheets = 0;

/** Modal panel that slides in from the bottom. The page behind it can't scroll while open. */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    openSheets++;
    document.documentElement.classList.add('modal-open');
    return () => {
      if (--openSheets === 0) document.documentElement.classList.remove('modal-open');
    };
  }, []);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
            <CloseIcon size={26} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </div>
  );
}
