import type { Ref } from 'react';
import { Icon } from '../../components/Icon.tsx';
import type { ShownSetDrop } from './set-feedback-rules.ts';
import { XP_DROP_ORIGIN_ID } from './XpFlight.tsx';

interface DoneToggleProps {
  done: boolean;
  label: string;
  drop: ShownSetDrop | null;
  onToggle: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

export function DoneToggle({ done, label, drop, onToggle, buttonRef }: DoneToggleProps) {
  return (
    <>
      <button
        ref={buttonRef}
        id={drop?.xpText ? XP_DROP_ORIGIN_ID : undefined}
        type="button"
        className={drop && done ? 'button toggle done-toggle confirming' : 'button toggle done-toggle'}
        aria-pressed={done}
        aria-label={label}
        onClick={onToggle}
      >
        <Icon key={drop?.key} name="check" size={20} strokeWidth={3} />
      </button>
      {drop?.recordGain && (
        <span key={`record-${drop.key}`} className="record-drop" aria-hidden="true">
          {drop.recordGain}
        </span>
      )}
    </>
  );
}
