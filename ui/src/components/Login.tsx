import { useState } from 'react';
import { api } from '../api';
import { SecretInput, keepFocus, useApproval } from './Approval';

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [approvalId, setApprovalId] = useState('');
  const approval = useApproval(approvalId, onSuccess, (message = '') => {
    setApprovalId('');
    setError(message);
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (approval.active) return approval.submit();
    setBusy(true);
    setError('');
    try {
      const result = await api.login(password);
      if (result.approval) setApprovalId(result.approval);
      else onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  const shownError = approval.error || error;
  return (
    <div className="center">
      <form className={approval.active ? 'card login approval' : 'card login'} onSubmit={submit}>
        <img src="/icon.svg" alt="" className="login-logo" />
        <h1>RustyTouchDeck</h1>
        {approval.active && approval.phase === 'asking' && <p className="muted">Waiting for approval on the PC …</p>}
        <SecretInput approval={approval} password={password} onPassword={setPassword} />
        {shownError && <p className="error">{shownError}</p>}
        {approval.active ? (
          <>
            {approval.phase === 'code' && (
              <button className="btn primary" disabled={approval.busy || !approval.complete} onMouseDown={keepFocus}>
                {approval.busy ? 'Checking …' : 'Confirm'}
              </button>
            )}
            <button type="button" className="btn ghost" onClick={approval.cancel}>
              Cancel
            </button>
          </>
        ) : (
          <button className="btn primary" disabled={busy || !password} onMouseDown={keepFocus}>
            {busy ? 'Checking …' : 'Connect'}
          </button>
        )}
      </form>
    </div>
  );
}
