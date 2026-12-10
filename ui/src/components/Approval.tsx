import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';

const POLL_MS = 1000;
const CODE_LENGTH = 6;

interface Props {
  /** Request ID from the server. */
  id: string;
  onDone: () => void;
  /** Denied, expired, too many wrong codes (with a message) or given up. */
  onEnd: (error?: string) => void;
}

/** After the right password on a device the PC doesn't know: waits for Allow on the PC, then asks for the code shown there. */
export function Approval({ id, onDone, onEnd }: Props) {
  const [phase, setPhase] = useState<'asking' | 'code'>('asking');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(onEnd);
  end.current = onEnd;
  // While a code is checked, the request may already be over on the server.
  const checking = useRef(false);

  useEffect(() => {
    let stopped = false;
    const timer = window.setInterval(async () => {
      const state = await api.approval(id).catch(() => null);
      if (stopped || checking.current || !state) return;
      if (state.phase === 'denied') end.current('Denied on the PC');
      else if (state.phase === 'over') end.current('Approval expired');
      else setPhase(state.phase);
    }, POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    checking.current = true;
    setBusy(true);
    setError('');
    try {
      await api.approvalCode(id, code);
      onDone();
      return;
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) return onEnd(err.message);
      setError(err instanceof Error ? err.message : 'Error');
      setCode('');
    }
    checking.current = false;
    setBusy(false);
  }

  function cancel() {
    api.cancelApproval(id).catch(() => {});
    onEnd();
  }

  return (
    <form className="approval" onSubmit={submit}>
      {phase === 'asking' ? (
        <p className="muted">Waiting for approval on the PC …</p>
      ) : (
        <input
          className="input approval-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="Code on the PC"
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        />
      )}
      {error && <p className="error">{error}</p>}
      {phase === 'code' && (
        <button className="btn primary" disabled={busy || code.length < CODE_LENGTH}>
          {busy ? 'Checking …' : 'Confirm'}
        </button>
      )}
      <button type="button" className="btn ghost" onClick={cancel}>
        Cancel
      </button>
    </form>
  );
}
