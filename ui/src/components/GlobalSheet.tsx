import { MIN_BRIGHTNESS } from '../layout';
import { wakeLockSupported } from '../wakeLock';
import { RangeField } from './RangeField';
import { Sheet } from './Sheet';

interface Props {
  edge: number;
  spacing: number;
  center: boolean;
  brightness: number;
  keepAwake: boolean;
  onKeepAwake: (on: boolean) => void;
  onChange: (patch: { edge?: number; spacing?: number; center?: boolean }) => void;
  onBrightness: (v: number) => void;
  onClose: () => void;
}

/** Settings for all pages; changes apply immediately. */
export function GlobalSheet({ edge, spacing, center, brightness, keepAwake, onKeepAwake, onChange, onBrightness, onClose }: Props) {
  return (
    <Sheet title="Global UI" onClose={onClose}>
      <RangeField label="Edge spacing" min={4} max={75} value={edge} format={(v) => `${v} px`} onChange={(v) => onChange({ edge: v })} />
      <RangeField
        label="Space between buttons"
        min={0}
        max={60}
        value={spacing}
        format={(v) => `${v} %`}
        onChange={(v) => onChange({ spacing: v })}
      />
      <label className="check">
        <input type="checkbox" checked={center} onChange={(e) => onChange({ center: e.target.checked })} />
        Center vertically
      </label>
      <div className="field-group">
        <RangeField label="Brightness" min={MIN_BRIGHTNESS} max={100} value={brightness} format={(v) => `${v} %`} onChange={onBrightness} />
        <label className="check">
          <input type="checkbox" checked={keepAwake} disabled={!wakeLockSupported()} onChange={(e) => onKeepAwake(e.target.checked)} />
          Keep screen on
        </label>
      </div>
    </Sheet>
  );
}
