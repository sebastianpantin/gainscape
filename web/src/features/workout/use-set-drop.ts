import { useEffect, useRef, useState } from 'react';
import { dropShownMs, type SetDrop, type ShownSetDrop } from './set-feedback-rules.ts';

export function useSetDrop() {
  const [latestDrop, setLatestDrop] = useState<ShownSetDrop | null>(null);
  const [settledKey, setSettledKey] = useState<number | null>(null);
  const dropCount = useRef(0);
  const drop = latestDrop !== null && latestDrop.key !== settledKey ? latestDrop : null;

  useEffect(() => {
    if (drop === null) return;
    const timer = setTimeout(() => setSettledKey(drop.key), dropShownMs(drop));
    return () => clearTimeout(timer);
  }, [drop]);

  const showDrop = (shown: SetDrop, setId: string) => {
    dropCount.current += 1;
    setLatestDrop({ ...shown, setId, key: dropCount.current });
  };
  const dropOn = (setId: string) => (drop?.setId === setId ? drop : null);

  return { drop, latestDrop, showDrop, dropOn };
}
