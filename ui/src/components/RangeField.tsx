import { useGrabSlider } from '../grabSlider';

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}

/** Labeled slider: grab the thumb (generous hit area) and drag; the track itself ignores touches. */
export function RangeField({ label, value, min, max, step = 1, format = String, onChange }: Props) {
  const { ref, grabbed, handlers } = useGrabSlider({ value, min, max, step, onChange });
  const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return (
    <div className="field">
      <span className="field-head">
        {label}
        <b>{format(value)}</b>
      </span>
      <div
        ref={ref}
        className={`grab-range${grabbed ? ' grabbed' : ''}`}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        tabIndex={0}
        {...handlers}
      >
        <div className="grab-fill" style={{ '--p': ratio } as React.CSSProperties} />
        <div className="grab-thumb" style={{ '--p': ratio } as React.CSSProperties} />
      </div>
    </div>
  );
}
