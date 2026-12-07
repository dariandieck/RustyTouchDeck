import { useEffect, useState } from 'react';
import { api, setUnauthorizedHandler } from './api';
import { Deck } from './components/Deck';
import { Login } from './components/Login';
import { PasswordPrompt } from './components/PasswordPrompt';

type AuthState = 'loading' | 'login' | 'ok' | 'offline';

export function App() {
  const [auth, setAuth] = useState<AuthState>('loading');

  useEffect(() => {
    setUnauthorizedHandler(() => setAuth('login'));
    api
      .session()
      .then((s) => setAuth(s.authenticated ? 'ok' : 'login'))
      .catch(() => setAuth('offline'));
  }, []);

  if (auth === 'loading') return <div className="center muted">Connecting …</div>;
  if (auth === 'offline')
    return (
      <div className="center">
        <div className="card">
          <h1>Server not reachable</h1>
          <p className="muted">Is RustyTouchDeck running on the PC and are both devices on the same Wi-Fi?</p>
          <button className="btn primary" onClick={() => location.reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  if (auth === 'login') return <Login onSuccess={() => setAuth('ok')} />;
  return (
    <>
      <Deck onLogout={() => setAuth('login')} />
      <PasswordPrompt />
    </>
  );
}
