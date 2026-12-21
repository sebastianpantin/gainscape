import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShownNumber } from '../../components/ShownNumber.tsx';
import { deviceStorage } from '../../lib/platform/keyed-store.ts';
import { readLastSeenNumber } from '../../lib/ui/last-seen-number-store.ts';
import { useCountUp } from '../../lib/ui/use-count-up.ts';

const NO_NUMBER_YET = '\u00a0';

interface LevelStatProps {
  userId: string;
  totalLevel: number;
  combatLevel: number;
}

export function LevelStat({ userId, totalLevel, combatLevel }: LevelStatProps) {
  const total = useCountUp(userId, 'total-level', totalLevel);
  const combat = useCountUp(userId, 'combat-level', combatLevel);
  const rose = total.rose || combat.rose;
  const glowRun = `${totalLevel}-${combatLevel}`;

  return (
    <Link className={rose ? 'header-stat level-rose' : 'header-stat'} to="/skills">
      <span className="header-stat-part">
        <span className="muted tiny">Total level</span>{' '}
        <strong key={glowRun}>
          <ShownNumber shown={total.shown} value={totalLevel} />
        </strong>
      </span>
      <span className="header-stat-part">
        <span className="muted tiny">Combat</span>{' '}
        <strong key={glowRun}>
          <ShownNumber shown={combat.shown} value={combatLevel} />
        </strong>
      </span>
    </Link>
  );
}

export function LoadingLevelStat({ userId }: { userId: string }) {
  const [[total, combat]] = useState(() =>
    ['total-level', 'combat-level'].map((metric) => readLastSeenNumber(deviceStorage(), userId, metric)),
  );
  return (
    <div className="header-stat" aria-hidden="true">
      <span className="header-stat-part">
        <span className="muted tiny">Total level</span> <strong>{total ?? NO_NUMBER_YET}</strong>
      </span>
      <span className="header-stat-part">
        <span className="muted tiny">Combat</span> <strong>{combat ?? NO_NUMBER_YET}</strong>
      </span>
    </div>
  );
}
