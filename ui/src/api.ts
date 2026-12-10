import type { Action, AppInfo, AudioState, Catalog, Layout, MixerState } from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;

/** Called as soon as the server returns 401 (session expired, password changed). */
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

let onElevate: (() => Promise<boolean>) | null = null;
let elevating: Promise<boolean> | null = null;

/** Asks for the password when the server wants it again (editing, actions outside the
 * layouts); resolves true once it was confirmed. */
export function setElevateHandler(fn: () => Promise<boolean>) {
  onElevate = fn;
}

/** One prompt for several requests that need the password at the same time. */
export function askPassword(): Promise<boolean> {
  if (!onElevate) return Promise.resolve(false);
  elevating ??= onElevate().finally(() => (elevating = null));
  return elevating;
}

interface Options {
  /** Background work: fail instead of asking for the password. */
  quiet?: boolean;
}

/** Runs a request; when the server wants the password, asks once and repeats it. */
async function send(path: string, init: RequestInit, opts: Options = {}): Promise<Response> {
  for (let retried = false; ; retried = true) {
    const res = await fetch(path, { ...init, credentials: 'same-origin' });
    if (res.ok) return res;
    const data = await res.json().catch(() => null);
    // On the password routes, 401 means a wrong password, not an ended session.
    if (res.status === 401 && path !== '/api/login' && path !== '/api/elevate') onUnauthorized?.();
    if (res.status === 403 && data?.elevate && !opts.quiet && !retried && (await askPassword())) continue;
    throw new ApiError(data?.error ?? res.statusText, res.status);
  }
}

async function request<T>(method: string, path: string, body?: unknown, opts?: Options): Promise<T> {
  const res = await send(
    path,
    {
      method,
      // The server requires JSON for writing requests (CSRF protection).
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    opts,
  );
  return (await res.json().catch(() => null)) as T;
}

/** `approval`: the password was right, but the PC has to approve this device first (request ID). */
export interface PasswordResult {
  ok: true;
  approval?: string;
}

export const api = {
  session: () => request<{ authenticated: boolean; elevated: boolean }>('GET', '/api/session'),
  /** `touch`: lets the server tell an iPad (which reports a Mac) from a Mac in the device list. */
  login: (password: string) => request<PasswordResult>('POST', '/api/login', { password, touch: navigator.maxTouchPoints > 1 }),
  logout: () => request<{ ok: true }>('POST', '/api/logout', {}),
  /** Password again on a signed-in device. */
  elevate: (password: string) => request<PasswordResult>('POST', '/api/elevate', { password }),
  approval: (id: string) => request<{ phase: 'asking' | 'code' | 'denied' | 'over' }>('POST', '/api/approval', { id }),
  approvalCode: (id: string, code: string) => request<{ ok: true }>('POST', '/api/approval/code', { id, code }),
  cancelApproval: (id: string) => request<{ ok: true }>('POST', '/api/approval/cancel', { id }),

  /** Layout names = their file names on the PC. */
  layouts: () => request<string[]>('GET', '/api/layouts'),
  layout: (name: string) => request<Layout>('GET', `/api/layouts/${encodeURIComponent(name)}`),
  /** Fails when the name is taken. */
  createLayout: (name: string, layout: Layout) => request<{ ok: true }>('POST', '/api/layouts', { name, layout }),
  renameLayout: (from: string, to: string) => request<{ ok: true }>('POST', `/api/layouts/${encodeURIComponent(from)}`, { name: to }),
  /** Creates or overwrites. Deleting is only possible on the PC. */
  saveLayout: (name: string, layout: Layout, opts?: Options) => request<{ ok: true }>('PUT', `/api/layouts/${encodeURIComponent(name)}`, layout, opts),

  action: (action: Action) => request<{ ok: true; state: AudioState | null }>('POST', '/api/action', action),
  /** `live`: extra sources to include, e.g. ['rgb']. */
  state: (live: string[] = []) => request<AudioState>('GET', `/api/state${live.length ? `?${live.join('&')}` : ''}`),
  catalog: () => request<Catalog>('GET', '/api/catalog'),
  info: () => request<AppInfo>('GET', '/api/info'),

  mixer: () => request<MixerState>('GET', '/api/mixer'),
  mixerIcon: (app: string) => `/api/mixer-icon?app=${encodeURIComponent(app)}`,

  clipboard: () => request<string[]>('GET', '/api/clipboard'),
  clearClipboard: () => request<{ ok: true }>('DELETE', '/api/clipboard', {}),

  /** File names of the images stored on the PC. */
  images: () => request<string[]>('GET', '/api/images'),
  /** `name`: original file name, the stored name is derived from it. */
  uploadImage: (data: string, name?: string) => request<{ ok: true; url: string; name: string }>('POST', '/api/images', { data, name }),
  /** The server downloads web images for us (CORS prevents the browser from reading them). */
  fetchImage: async (url: string, opts?: Options): Promise<Blob> =>
    (await send(`/api/image-fetch?url=${encodeURIComponent(url)}`, {}, opts)).blob(),

  /** File names of the soundboard sounds stored on the PC. */
  sounds: () => request<string[]>('GET', '/api/sounds'),
  uploadSound: (data: string, name: string) => request<{ ok: true; name: string }>('POST', '/api/sounds', { data, name }),
  /** The PC downloads the sound and keeps it. */
  fetchSound: (url: string) => request<{ ok: true; name: string }>('POST', '/api/sound-fetch', { url }),
};
