import { RangeField } from './RangeField';
import { Sheet } from './Sheet';

interface Props {
  edge: number;
  gap: number;
  onChange: (patch: { edge?: number; gap?: number }) => void;
  onClose: () => void;
}

/** Settings for all pages; changes apply immediately. */
export function GlobalSheet({ edge, gap, onChange, onClose }: Props) {
  return (
    <Sheet title="Global UI" onClose={onClose}>
      <RangeField label="Edge spacing" min={4} max={64} value={edge} format={(v) => `${v} px`} onChange={(v) => onChange({ edge: v })} />
      <RangeField label="Space between buttons" min={0} max={40} value={gap} format={(v) => `${v} px`} onChange={(v) => onChange({ gap: v })} />
    </Sheet>
  );
}
