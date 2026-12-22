import { useEffect, useState } from 'react';
import { restOverWindow, type RestTimer, restView } from '../../lib/workout/rest-timer-rules.ts';

export function useRestOver(timer: RestTimer | null, changedAt: number): boolean {
  const [checkedAt, setCheckedAt] = useState(() => Date.now());

  useEffect(() => {
    if (timer === null) return;
    const checks = restOverWindow(timer)
      .filter((at) => at > Date.now())
      .map((at) => setTimeout(() => setCheckedAt(Math.max(at, Date.now())), at - Date.now()));
    return () => checks.forEach((check) => clearTimeout(check));
  }, [timer]);

  return restView(timer, Math.max(checkedAt, changedAt)).kind === 'over';
}
