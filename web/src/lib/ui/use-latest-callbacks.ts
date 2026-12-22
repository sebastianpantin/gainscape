import { useLayoutEffect, useState } from 'react';
import { latestCallbacks } from './latest-callbacks-rules.ts';

export function useLatestCallbacks<Named extends { [Name in keyof Named]: (...args: never[]) => unknown }>(
  callbacks: Named,
): Named {
  const [holder] = useState(() => latestCallbacks(callbacks));
  useLayoutEffect(() => {
    holder.replace(callbacks);
  });
  return holder.stable;
}
