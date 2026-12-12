import { useEffect, useRef, useState } from 'react';
import { api, setElevateHandler } from '../api';
import { SecretInput, keepFocus, useApproval } from './Approval';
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
  const [approvalId, setApprovalId] = useState('');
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
    setApprovalId('');
    setOpen(false);
    resolve.current?.(ok);
    resolve.current = null;
  }

  const approval = useApproval(
    approvalId,
    () => finish(true),
    (message) => {
      if (!message) return finish(false);
      setApprovalId('');
      setError(message);
    },
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (approval.active) return approval.submit();
    setBusy(true);
    setError('');
    try {
      const result = await api.elevate(password);
      if (result.approval) setApprovalId(result.approval);
      else finish(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  const shownError = approval.error || error;
  return (
    <Sheet
      title={approval.active ? 'Approval' : 'Password'}
      onClose={() => (approval.active ? approval.cancel() : finish(false))}
      footer={
        <>
          <button className="btn ghost" onClick={() => (approval.active ? approval.cancel() : finish(false))}>
            Cancel
          </button>
          {approval.active ? (
            <button className="btn primary" form="password-prompt" disabled={approval.busy || !approval.complete} onMouseDown={keepFocus}>
              {approval.busy ? 'Checking …' : 'Confirm'}
            </button>
          ) : (
            <button className="btn primary" form="password-prompt" disabled={busy || !password} onMouseDown={keepFocus}>
              {busy ? 'Checking …' : 'Unlock'}
            </button>
          )}
        </>
      }
    >
      <form id="password-prompt" className={approval.active ? 'field approval' : 'field'} onSubmit={submit}>
        {approval.active && approval.phase === 'asking' && <p className="muted">Waiting for approval on the PC …</p>}
        <SecretInput approval={approval} password={password} onPassword={setPassword} />
        {shownError && <p className="error">{shownError}</p>}
      </form>
    </Sheet>
  );
}
