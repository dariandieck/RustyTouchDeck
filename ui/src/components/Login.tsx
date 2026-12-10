import { useState } from 'react';
import { api } from '../api';
import { Approval } from './Approval';

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api.login(password);
      if (result.approval) setApproval(result.approval);
      else onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  if (approval)
    return (
      <div className="center">
        <div className="card login">
          <img src="/icon.svg" alt="" className="login-logo" />
          <h1>RustyTouchDeck</h1>
          <Approval
            id={approval}
            onDone={onSuccess}
            onEnd={(message = '') => {
              setApproval('');
              setError(message);
            }}
          />
        </div>
      </div>
    );

  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <img src="/icon.svg" alt="" className="login-logo" />
        <h1>RustyTouchDeck</h1>
        <input
          className="input"
          type="password"
          placeholder="Password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy || !password}>
          {busy ? 'Checking …' : 'Connect'}
        </button>
      </form>
    </div>
  );
}
