import { type InputHTMLAttributes } from 'react';
import { useReplaceUntilTyped } from '../lib/ui/use-replace-until-typed.ts';

type DecimalInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'role' | 'autoComplete' | 'min' | 'max' | 'onFocus' | 'onKeyDown'
> & {
  lowest?: number;
  highest?: number;
};

export function DecimalInput({
  lowest,
  highest,
  inputMode = 'decimal',
  onChange,
  onBlur,
  ...props
}: DecimalInputProps) {
  const { input, startReplacing, stopReplacing, stopReplacingOnCaretKey } = useReplaceUntilTyped(
    String(props.value ?? ''),
  );
  return (
    <input
      type="text"
      role="spinbutton"
      inputMode={inputMode}
      autoComplete="off"
      aria-valuemin={lowest}
      aria-valuemax={highest}
      {...props}
      ref={input}
      onFocus={startReplacing}
      onBlur={(event) => {
        stopReplacing();
        onBlur?.(event);
      }}
      onKeyDown={stopReplacingOnCaretKey}
      onChange={(event) => {
        stopReplacing();
        onChange?.(event);
      }}
    />
  );
}
