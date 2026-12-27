import { useEffect, useState } from 'react';
import { clamp } from '../sim/geometry';

interface Props {
  value: number;
  min: number;
  max: number;
  label: string;
  disabled?: boolean;
  onCommit(value: number): void;
}

/** Text field that commits a valid, clamped number on blur or Enter. */
export function NumberInput({ value, min, max, label, disabled, onCommit }: Props) {
  const shown = String(Number(value.toFixed(3)));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  const commit = () => {
    const n = Number(text);
    const valid = text.trim() !== '' && Number.isFinite(n);
    const next = valid ? clamp(n, min, max) : value;
    setText(String(Number(next.toFixed(3))));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      className="num"
      inputMode="decimal"
      aria-label={label}
      title={`${min} to ${max}`}
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}
