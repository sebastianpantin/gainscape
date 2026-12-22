import { type KeyboardEvent, useLayoutEffect, useRef } from 'react';
import { movesTheCaret } from './number-field-rules.ts';

export function useReplaceUntilTyped(text: string) {
  const input = useRef<HTMLInputElement>(null);
  const typingReplaces = useRef(false);
  useLayoutEffect(() => {
    if (typingReplaces.current && document.activeElement === input.current) input.current?.select();
  }, [text]);
  return {
    input,
    startReplacing: () => {
      typingReplaces.current = true;
    },
    stopReplacing: () => {
      typingReplaces.current = false;
    },
    stopReplacingOnCaretKey: (event: KeyboardEvent) => {
      if (movesTheCaret(event.key)) typingReplaces.current = false;
    },
  };
}
