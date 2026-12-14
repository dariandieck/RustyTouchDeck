import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';

const POLL_MS = 1000;
const CODE_LENGTH = 6;

export type Approval = ReturnType<typeof useApproval>;

/**
 * After the right password on a device the PC doesn't know: waits for Allow on the PC, then
 * checks the code shown there. `id` empty = no request. The caller keeps the field the password
 * was typed into and uses it for the code (`SecretInput`): iOS opens the keyboard only for
 * focus from a tap and closes it when the focused field goes away, and the code comes seconds
 * later.
 */
export function useApproval(id: string, onDone: () => void, onEnd: (error?: string) => void) {
  const [phase, setPhase] = useState<'asking' | 'code'>('asking');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(onEnd);
  end.current = onEnd;
  // While a code is checked, the request may already be over on the server.
  const checking = useRef(false);

  useEffect(() => {
    setPhase('asking');
    setCode('');
    setError('');
    setBusy(false);
    checking.current = false;
    if (!id) return;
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

  const complete = phase === 'code' && code.length === CODE_LENGTH;

  async function submit() {
    if (!complete || checking.current) return;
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

  return {
    active: !!id,
    phase,
    code,
    setCode: (value: string) => setCode(value.replace(/\D/g, '').slice(0, CODE_LENGTH)),
    complete,
    error,
    busy,
    submit,
    cancel,
  };
}

interface InputProps {
  approval: Approval;
  password: string;
  onPassword: (value: string) => void;
}

/** One field for the password and then the code, so it keeps the focus (see useApproval). */
export function SecretInput({ approval, password, onPassword }: InputProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (approval.phase === 'code') input.current?.focus();
  }, [approval.phase]);

  const props = approval.active
    ? {
        type: 'text',
        inputMode: 'numeric' as const,
        autoComplete: 'one-time-code',
        placeholder: 'Code on the PC',
        value: approval.code,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => approval.setCode(e.target.value),
      }
    : {
        type: 'password',
        autoComplete: 'current-password',
        placeholder: 'Password',
        value: password,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => onPassword(e.target.value),
      };
  return (
    <input
      ref={input}
      className={approval.active ? 'input approval-code' : 'input'}
      autoFocus
      // The prompt mostly opens right after the long press into edit mode, and iOS then delays
      // or drops the click that would focus the field for a moment. Focusing on release works
      // at once (and still opens the keyboard, it's a touch).
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse' && document.activeElement !== e.currentTarget) e.currentTarget.focus();
      }}
      {...props}
    />
  );
}

/** Pressing a button would move the focus away from the field and close the phone keyboard. */
export function keepFocus(e: React.MouseEvent) {
  e.preventDefault();
}
