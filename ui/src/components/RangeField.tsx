interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}

/** Labeled slider with the current value next to the label. */
export function RangeField({ label, value, min, max, step = 1, format = String, onChange }: Props) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="field">
      <span className="field-head">
        {label}
        <b>{format(value)}</b>
      </span>
      <input
        type="range"
        className="range thin"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
