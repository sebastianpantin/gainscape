import { type CharacterPose } from '../../components/character-sprites.ts';
import { type RestTimer } from '../../lib/workout/rest-timer-rules.ts';

export type LifterMoment = 'rep' | 'sitting' | 'ready';

export const LIFTER_REP_MS = 1500;
export const READY_AT_S = 10;

const MS_PER_SECOND = 1000;

export const LIFTER_POSES: Record<LifterMoment, CharacterPose> = {
  rep: 'lifting',
  sitting: 'resting',
  ready: 'idle',
};

export function lifterMoment({ startedAt, endsAt }: RestTimer, now: number): LifterMoment {
  if (endsAt - now <= READY_AT_S * MS_PER_SECOND) return 'ready';
  return startedAt !== null && now - startedAt < LIFTER_REP_MS ? 'rep' : 'sitting';
}
