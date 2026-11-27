import { MIN_BRIGHTNESS } from '../layout';
import { RangeField } from './RangeField';
import { Sheet } from './Sheet';

interface Props {
  edge: number;
  spacing: number;
  brightness: number;
  onChange: (patch: { edge?: number; spacing?: number }) => void;
  onBrightness: (v: number) => void;
  onClose: () => void;
}

/** Settings for all pages; changes apply immediately. */
export function GlobalSheet({ edge, spacing, brightness, onChange, onBrightness, onClose }: Props) {
  return (
    <Sheet title="Global UI" onClose={onClose}>
      <RangeField label="Edge spacing" min={4} max={64} value={edge} format={(v) => `${v} px`} onChange={(v) => onChange({ edge: v })} />
      <RangeField
        label="Space between buttons"
        min={0}
        max={40}
        value={spacing}
        format={(v) => `${v} % of button size`}
        onChange={(v) => onChange({ spacing: v })}
      />
      <div className="field-group">
        <RangeField label="Brightness" min={MIN_BRIGHTNESS} max={100} value={brightness} format={(v) => `${v} %`} onChange={onBrightness} />
        <small className="muted">
          Dims only this page, on this device. Browsers can't change the screen brightness itself.
        </small>
      </div>
    </Sheet>
  );
}
