import { isRecord } from '@domain/types.ts';

type NavigationKind = 'PUSH' | 'REPLACE' | 'POP';

interface Arrival {
  navigationType: NavigationKind;
  resumesScreen: boolean;
  savedForEntry: number | undefined;
  savedForScreen: number | undefined;
}

export const RESUME_SCREEN = { resumesScreen: true } as const;

export function resumesScreen(locationState: unknown): boolean {
  return isRecord(locationState) && locationState.resumesScreen === true;
}

export function scrollOnArrival(arrival: Arrival): number | null {
  if (arrival.navigationType === 'POP') return arrival.savedForEntry ?? null;
  return arrival.resumesScreen ? (arrival.savedForScreen ?? 0) : 0;
}
