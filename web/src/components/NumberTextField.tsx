import { type ReactNode, useId, useRef, useState } from 'react';
import {
  enterKeyHintFor,
  fieldAfter,
  shownNumberText,
  stepDirectionForKey,
  steppedFieldValue,
  typedNumberChange,
  type TypedNumberText,
} from '../lib/ui/number-field-rules.ts';
import { useReplaceUntilTyped } from '../lib/ui/use-replace-until-typed.ts';

interface NumberTextFieldProps {
  label: ReactNode;
  accessibleName?: string;
  value: number;
  lowest: number;
  highest: number;
  wholeNumber?: boolean;
  step?: number;
  lastInGroup?: boolean;
  describedBy?: string;
  onCommit: (value: number) => void;
  onDone?: () => void;
}

function focusFieldAfter(input: HTMLInputElement) {
  const fields = Array.from(document.querySelectorAll<HTMLInputElement>('input[role="spinbutton"]'));
  const next = fieldAfter(fields, input);
  if (next === null) input.blur();
  else next.focus();
}

export function NumberTextField({
  label,
  accessibleName,
  value,
  lowest,
  highest,
  wholeNumber = false,
  step = 1,
  lastInGroup = false,
  describedBy,
  onCommit,
  onDone,
}: NumberTextFieldProps) {
  const [typed, setTyped] = useState<TypedNumberText | null>(null);
  const keepSelectionOnMouseUp = useRef(false);
  const savedAsId = useId();
  const range = { lowest, highest, wholeNumber };
  const shown = shownNumberText(typed, value);
  const { input, startReplacing, stopReplacing, stopReplacingOnCaretKey } = useReplaceUntilTyped(shown.text);
  const enterKeyHint = enterKeyHintFor(lastInGroup);
  return (
    <>
      <label className="compact-field">
        <span className="field-caption">{label}</span>
        <input
          ref={input}
          type="text"
          role="spinbutton"
          aria-label={accessibleName}
          inputMode={wholeNumber ? 'numeric' : 'decimal'}
          enterKeyHint={enterKeyHint}
          autoComplete="off"
          aria-valuemin={lowest}
          aria-valuemax={highest}
          aria-valuenow={value}
          aria-invalid={shown.matchesValue ? undefined : true}
          aria-describedby={
            [describedBy, shown.matchesValue ? undefined : savedAsId].filter(Boolean).join(' ') || undefined
          }
          value={shown.text}
          onFocus={(event) => {
            keepSelectionOnMouseUp.current = true;
            startReplacing();
            event.currentTarget.select();
          }}
          onMouseUp={(event) => {
            if (!keepSelectionOnMouseUp.current) {
              stopReplacing();
              return;
            }
            keepSelectionOnMouseUp.current = false;
            event.preventDefault();
            event.currentTarget.select();
          }}
          onChange={(event) => {
            stopReplacing();
            const change = typedNumberChange(event.target.value, value, range);
            if (change.commit !== null) onCommit(change.commit);
            setTyped(change.typed);
          }}
          onKeyDown={(event) => {
            keepSelectionOnMouseUp.current = false;
            stopReplacingOnCaretKey(event);
            if (event.key === 'Enter') {
              event.preventDefault();
              if (enterKeyHint === 'next') focusFieldAfter(event.currentTarget);
              else {
                setTyped(null);
                if (shown.matchesValue) onDone?.();
              }
              return;
            }
            const direction = stepDirectionForKey(event.key);
            if (direction === null) return;
            event.preventDefault();
            const next = steppedFieldValue(value, direction, step, range);
            if (next !== value) onCommit(next);
            setTyped(null);
          }}
          onBlur={() => {
            keepSelectionOnMouseUp.current = false;
            stopReplacing();
            setTyped(null);
          }}
        />
        {shown.matchesValue ? null : (
          <span className="problem" aria-hidden="true">
            Saved as {value}
          </span>
        )}
      </label>
      <span id={savedAsId} role="status" className="visually-hidden">
        {shown.matchesValue ? '' : `Saved as ${value}`}
      </span>
    </>
  );
}
