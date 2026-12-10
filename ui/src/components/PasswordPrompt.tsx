import { useEffect, useRef, useState } from 'react';
import { api, setElevateHandler } from '../api';
import { Approval } from './Approval';
import { Sheet } from './Sheet';

/**
 * Asks for the password again when the server wants it (editing, uploads, actions that are no
 * button of a saved layout), so a signed-in device alone can't do more than press its buttons.
 */
export function PasswordPrompt() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState('');
  const resolve = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    setElevateHandler(
      () =>
        new Promise<boolean>((done) => {
          resolve.current = done;
          setPassword('');
          setError('');
          setOpen(true);
        }),
    );
  }, []);

  function finish(ok: boolean) {
    setApproval('');
    setOpen(false);
    resolve.current?.(ok);
    resolve.current = null;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api.elevate(password);
      if (result.approval) setApproval(result.approval);
      else finish(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  if (approval)
    return (
      <Sheet
        title="Approval"
        onClose={() => {
          api.cancelApproval(approval).catch(() => {});
          finish(false);
        }}
      >
        <Approval
          id={approval}
          onDone={() => finish(true)}
          onEnd={(message) => {
            if (!message) return finish(false);
            setApproval('');
            setError(message);
          }}
        />
      </Sheet>
    );
  return (
    <Sheet
      title="Password"
      onClose={() => finish(false)}
      footer={
        <>
          <button className="btn ghost" onClick={() => finish(false)}>
            Cancel
          </button>
          <button className="btn primary" form="password-prompt" disabled={busy || !password}>
            {busy ? 'Checking …' : 'Unlock'}
          </button>
        </>
      }
    >
      <form id="password-prompt" className="field" onSubmit={submit}>
        <input
          className="input"
          type="password"
          placeholder="Password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="error">{error}</p>}
      </form>
    </Sheet>
  );
}
