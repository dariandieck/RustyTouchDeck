import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { VOLUME_HOLD_MS, useGrabSlider } from '../grabSlider';
import { volumeSvg } from '../icon';
import { svgMarkup } from '../svgIcons';
import type { Action, AudioDevice, MixerState } from '../types';
import { SvgIcon } from './TileIcon';

/** Apps start and stop playing; a slow poll is enough, and only while the page is shown. */
const REFRESH_MS = 2000;
const SEND_INTERVAL_MS = 80;
/** After a drag the local value wins until the server reports the new one. */
const HOLD_LOCAL_MS = 1500;

interface Props {
  active: boolean;
  editing: boolean;
  onRun: (action: Action, silent?: boolean) => Promise<boolean>;
}

/** Like the Windows volume mixer: device volume and output, then one slider per playing app. */
export function MixerPage({ active, editing, onRun }: Props) {
  const [mixer, setMixer] = useState<MixerState | null>(null);
  const [error, setError] = useState(false);
  const [devices, setDevices] = useState<AudioDevice[] | null>(null);

  const refresh = useCallback(() => {
    if (document.hidden) return;
    api
      .mixer()
      .then((m) => {
        setMixer(m);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    if (!active) return;
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active, refresh]);

  async function run(action: Action) {
    if (await onRun(action)) refresh();
  }

  function toggleDevices() {
    if (devices) return setDevices(null);
    api
      .catalog()
      .then((c) => setDevices(c.outputs))
      .catch(() => {});
  }

  async function pickDevice(d: AudioDevice) {
    setDevices(null);
    if (!d.default) await run({ type: 'audio.output_set', device: d.id });
  }

  if (!mixer) return <div className="mixer">{error && <p className="muted">Mixer not available</p>}</div>;
  const { device, apps } = mixer;

  return (
    <div className="mixer">
      <button className="mixer-device" onClick={toggleDevices} aria-expanded={!!devices} disabled={editing}>
        <span>{device.output ?? 'Output'}</span>
        <span className="mixer-caret">{devices ? '▴' : '▾'}</span>
      </button>
      {devices && (
        <div className="mixer-devices">
          {devices.map((d) => (
            <button key={d.id} className={d.default ? 'on' : ''} onClick={() => pickDevice(d)}>
              {d.name}
            </button>
          ))}
        </div>
      )}
      <MixerRow
        name="Master"
        icon={<SvgIcon markup={svgMarkup(volumeSvg(device.volume, device.muted)) ?? ''} />}
        volume={device.volume}
        muted={device.muted}
        editing={editing}
        onVolume={(v) => onRun({ type: 'audio.volume_set', value: v }, true)}
        onMute={() => run({ type: 'audio.mute_toggle' })}
      />

      <div className="mixer-apps">
        {apps.map((app) => (
          <MixerRow
            key={app.id}
            name={app.name}
            icon={<AppIcon id={app.id} name={app.name} />}
            volume={app.volume}
            muted={app.muted}
            editing={editing}
            onVolume={(v) => onRun({ type: 'audio.app_volume', app: app.id, value: v }, true)}
            onMute={() => run({ type: 'audio.app_mute_toggle', app: app.id })}
          />
        ))}
      </div>
    </div>
  );
}

/** Exe icon from the PC; system sounds and apps without an icon get a symbol or initials. */
function AppIcon({ id, name }: { id: string; name: string }) {
  const [broken, setBroken] = useState(false);
  if (id === 'system') return <SvgIcon markup={svgMarkup('bell') ?? ''} />;
  if (broken) return <span className="mixer-initial">{name.slice(0, 1).toUpperCase()}</span>;
  return <img src={api.mixerIcon(id)} alt="" draggable={false} onError={() => setBroken(true)} />;
}

interface RowProps {
  name: string;
  icon: React.ReactNode;
  volume: number;
  muted: boolean;
  editing: boolean;
  onVolume: (v: number) => void;
  onMute: () => void;
}

/** Icon button (mute) and a track like the slider tile: rest the finger, then move sideways. */
function MixerRow({ name, icon, volume, muted, editing, onVolume, onMute }: RowProps) {
  const [local, setLocal] = useState<number | null>(null);
  const lastSent = useRef(0);
  const trailing = useRef<number | undefined>(undefined);
  const release = useRef<number | undefined>(undefined);
  const value = local ?? volume;

  useEffect(
    () => () => {
      window.clearTimeout(trailing.current);
      window.clearTimeout(release.current);
    },
    [],
  );

  function change(v: number) {
    window.clearTimeout(release.current);
    window.clearTimeout(trailing.current);
    setLocal(v);
    const fire = () => {
      lastSent.current = Date.now();
      onVolume(v);
    };
    const wait = SEND_INTERVAL_MS - (Date.now() - lastSent.current);
    if (wait <= 0) fire();
    else trailing.current = window.setTimeout(fire, wait);
    release.current = window.setTimeout(() => setLocal(null), HOLD_LOCAL_MS);
  }

  const { ref, grabbed, handlers } = useGrabSlider({ value, min: 0, max: 100, disabled: editing, mode: 'hold', holdMs: VOLUME_HOLD_MS, onChange: change });
  // Moving a muted app's slider unmutes it on the PC, so the drag shows it unmuted.
  const shownMuted = muted && local === null;

  return (
    <div className={`mixer-row${shownMuted ? ' muted' : ''}`}>
      <button className="mixer-icon" onClick={onMute} disabled={editing} aria-label={`${shownMuted ? 'Unmute' : 'Mute'} ${name}`} aria-pressed={shownMuted}>
        {icon}
        {shownMuted && (
          <span className="mixer-mute-badge">
            <SvgIcon markup={svgMarkup('volume-mute') ?? ''} />
          </span>
        )}
      </button>
      <div
        ref={ref}
        className={`mixer-track${grabbed ? ' grabbed' : ''}`}
        role="slider"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        tabIndex={editing ? -1 : 0}
        {...handlers}
      >
        <div className="mixer-fill" style={{ width: `${value}%` }} />
        <span className="mixer-name">{name}</span>
        <span className="mixer-value">{Math.round(value)}</span>
      </div>
    </div>
  );
}
