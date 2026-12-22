import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { PressScene } from '../../components/PixelArt.tsx';
import { characterLabel, characterLook } from '../../lib/collection/character-rules.ts';
import { type EquippedGear } from '../../lib/collection/gear-rules.ts';
import { prefersReducedMotion } from '../../lib/platform/device-effects.ts';
import { type BadgeColor, type UnitPref } from '../../lib/profile/profile-rules.ts';
import { type StandingState } from '../../lib/progress/standing.ts';
import { skillLevelsByKey } from '../../lib/progress/standing-rules.ts';
import { loadoutQuery, profileQuery } from '../../lib/query/queries.ts';
import { tallyShare, tallyStats, type WorkoutTally } from './saving-drumroll-rules.ts';

const FALLBACK_BADGE_COLOR: BadgeColor = 'gold';
const NO_GEAR: readonly EquippedGear[] = [];

interface TallyTiming {
  lifting: boolean;
  windowMs: number;
  elapsedAtStartMs: number;
}

function useTallyShare({ lifting, windowMs, elapsedAtStartMs }: TallyTiming): number {
  const [reducedMotion] = useState(prefersReducedMotion);
  const [share, setShare] = useState(() => tallyShare(elapsedAtStartMs / windowMs));
  const counting = lifting && !reducedMotion;

  useEffect(() => {
    if (!counting) return;
    const startedAt = performance.now() - elapsedAtStartMs;
    let frame = 0;
    const tick = (now: number) => {
      const next = tallyShare((now - startedAt) / windowMs);
      setShare(next);
      if (next < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [counting, windowMs, elapsedAtStartMs]);

  return counting ? share : 1;
}

function SavingTally({ tally, unit, ...timing }: TallyTiming & { tally: WorkoutTally; unit: UnitPref }) {
  const share = useTallyShare(timing);
  return (
    <dl className="saving-tally">
      {tallyStats(tally, share, unit).map(({ label, shown, final }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <span aria-hidden="true">{shown}</span>
            <span className="saving-tally-final">{final}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface SavingDrumrollFacts {
  userId: string;
  standing: StandingState;
  tally: WorkoutTally;
}

interface SavingDrumrollProps extends SavingDrumrollFacts, TallyTiming {
  unit: UnitPref;
  children: ReactNode;
}

export function SavingDrumroll({ userId, standing, tally, unit, children, ...timing }: SavingDrumrollProps) {
  const { lifting, windowMs, elapsedAtStartMs } = timing;
  const slots = useQuery(loadoutQuery(userId)).data?.slots ?? NO_GEAR;
  const badgeColor = useQuery(profileQuery(userId)).data?.loaded.badgeColor ?? FALLBACK_BADGE_COLOR;
  const skills = standing.status === 'ready' ? standing.standing.skills : null;
  const look = useMemo(
    () => characterLook(slots, badgeColor, skills && skillLevelsByKey(skills)),
    [slots, badgeColor, skills],
  );
  const clock = { animationDuration: `${windowMs}ms`, animationDelay: `${-elapsedAtStartMs}ms` };

  return (
    <div className="panel stack saving-drumroll">
      <PressScene look={look} lifting={lifting} clock={clock} label={characterLabel(slots, 'lifting')} />
      <SavingTally tally={tally} unit={unit} {...timing} />
      {lifting && (
        <div className="saving-bar" aria-hidden="true">
          <div className="saving-bar-fill" style={clock} />
        </div>
      )}
      {children}
    </div>
  );
}
