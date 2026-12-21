import { formatCount } from '../../lib/format.ts';
import { type RestTimer } from '../../lib/workout/rest-timer-rules.ts';
import { type NextSet } from './next-set-rules.ts';
import { type ShownSetDrop } from './set-feedback-rules.ts';
import { useRestOver } from './use-rest-over.ts';
import { WorkoutClock } from './WorkoutClock.tsx';
import { XpFlight } from './XpFlight.tsx';
import { type TrackedSkill } from './xp-tracker-rules.ts';
import { XpTracker } from './XpTracker.tsx';

interface FinishStatusProps {
  startedAt: string;
  doneSets: number;
  tracked: TrackedSkill | null;
  next: NextSet | null;
  drop: ShownSetDrop | null;
  restTimer: RestTimer | null;
  restChangedAt: number;
}

export function FinishStatus({
  startedAt,
  doneSets,
  tracked,
  next,
  drop,
  restTimer,
  restChangedAt,
}: FinishStatusProps) {
  const restOver = useRestOver(restTimer, restChangedAt);
  const callsNext = restOver && next !== null && drop === null;
  return (
    <div className="finish-status">
      {callsNext && (
        <p className="next-set">
          <span className="next-set-label">Next</span> <strong>{next.target}</strong>
          {next.exercise !== null && <span className="next-set-exercise"> {next.exercise}</span>}
        </p>
      )}
      {!callsNext && tracked !== null && (
        <XpTracker
          skillKey={tracked.skillKey}
          skillName={tracked.skillName}
          gainedXp={tracked.gainedXp}
          level={tracked.level}
          predicted={tracked.predicted}
          xpToNextLevel={tracked.xpToNextLevel}
          fraction={tracked.fraction}
          landing={drop?.xpText != null}
          levelsUp={drop?.levelsUp === true}
        />
      )}
      <p className="workout-progress">
        <span className="active-workout-clock">
          <WorkoutClock startedAt={startedAt} finishedAt={null} />
        </span>{' '}
        <span>· {formatCount(doneSets, 'set')} done</span>
      </p>
      {drop?.xpText && <XpFlight key={drop.key} text={drop.xpText} skillKey={tracked?.skillKey ?? null} />}
    </div>
  );
}
