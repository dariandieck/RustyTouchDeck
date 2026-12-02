import { useEffect, useMemo, useState } from 'react';

interface Props {
  /** Loads the file names from the PC; called each time the list opens. */
  load: () => Promise<string[]>;
  value?: string | null;
  onPick: (name: string) => void;
  /** Image files show a thumbnail. */
  thumbnail?: (name: string) => string;
}

/** A search field appears only for lists longer than this. */
const SEARCH_FROM = 8;

/** Files stored on the PC (images or sounds), shown by file name. Collapsed until opened. */
export function FileLibrary({ load, value, onPick, thumbnail }: Props) {
  const [open, setOpen] = useState(false);
  const [names, setNames] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError('');
    load()
      .then((n) => alive && setNames(n))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Could not load the list'));
    return () => {
      alive = false;
    };
  }, [open, load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (names ?? []).filter((n) => !q || n.toLowerCase().includes(q));
  }, [names, query]);

  return (
    <>
      <button className={`btn${open ? ' on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Hide files on PC' : 'Files on PC'}
      </button>
      {open && (
        <div className="file-library">
          {(names?.length ?? 0) > SEARCH_FROM && (
            <input
              className="input"
              type="search"
              autoCorrect="off"
              autoCapitalize="off"
              placeholder={`Search ${names!.length} files`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {error && <p className="error">{error}</p>}
          {names && !names.length && <small className="muted">No files yet.</small>}
          {names && names.length > 0 && !shown.length && <small className="muted">No file matches.</small>}
          <div className={thumbnail ? 'file-grid' : 'file-list'}>
            {shown.map((n) => (
              <button
                key={n}
                className={value === n ? 'on' : ''}
                onClick={() => {
                  onPick(n);
                  setOpen(false);
                }}
                title={n}
              >
                {thumbnail && <img src={thumbnail(n)} alt="" loading="lazy" draggable={false} />}
                <span>{n}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
