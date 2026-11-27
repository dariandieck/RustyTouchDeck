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
      <RangeField label="Edge spacing" min={4} max={75} value={edge} format={(v) => `${v} px`} onChange={(v) => onChange({ edge: v })} />
      <RangeField
        label="Space between buttons"
        min={0}
        max={60}
        value={spacing}
        format={(v) => `${v} %`}
        onChange={(v) => onChange({ spacing: v })}
      />
      <div className="field-group">
        <RangeField label="Brightness" min={MIN_BRIGHTNESS} max={100} value={brightness} format={(v) => `${v} %`} onChange={onBrightness} />
      </div>
    </Sheet>
  );
}
