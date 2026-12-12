// A month box shared by Profile and the resume editor (blind test r2).
import { useEffect, useState } from 'react';
import { Input } from 'antd';
import { parseMonthText } from '../lib/format.ts';

/**
 * A month box that keeps what the person types until it is a month (blind test r2: in the Mac app the month box is a
 * text box, and each key press wiped it). It takes "2023-05", "May 2023", "05/2023" and the date picker's value.
 */
export function MonthInput({ value, onChange, disabled, status, label, style }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean; status?: '' | 'error' | 'warning'; label: string; style?: React.CSSProperties }) {
  const shown = value && (value.length === 7 || value.length === 4) ? value : '';
  const [text, setText] = useState(shown);
  useEffect(() => { if (parseMonthText(text) !== (shown || null)) setText(shown); }, [shown]);
  const wrong = parseMonthText(text) === undefined;
  return (
    <>
      <Input type={/^\d{4}$/.test(text) ? 'text' : 'month'} aria-label={label} placeholder="2023-05 or May 2023" status={wrong ? 'error' : status} disabled={disabled} value={text} style={style}
        onChange={(x) => { const t = x.target.value; setText(t); const m = parseMonthText(t); if (m !== undefined) onChange(m); }} />
      {wrong && !disabled && <span className="jl-small" style={{ color: 'var(--jl-warn)' }} role="status">Type a month like 2023-05 or May 2023.</span>}
    </>
  );
}
