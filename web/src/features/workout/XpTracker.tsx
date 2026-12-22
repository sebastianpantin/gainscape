import { memo } from 'react';
import { SkillIcon } from '../../components/PixelArt.tsx';
import { type TrackedSkill, trackerText } from './xp-tracker-rules.ts';

const TRACKER_ICON_SIZE = 20;

type XpTrackerProps = Omit<TrackedSkill, 'xp'> & { landing: boolean; levelsUp: boolean };

export const XpTracker = memo(function XpTracker({ landing, levelsUp, ...tracked }: XpTrackerProps) {
  const { skillKey, level, predicted, fraction } = tracked;
  const { title, detail } = trackerText(tracked);
  return (
    <div className={landing ? 'xp-tracker landing' : 'xp-tracker'}>
      <span className="xp-tracker-icon">
        <SkillIcon skillKey={skillKey} size={TRACKER_ICON_SIZE} />
      </span>
      <p className="xp-tracker-text">
        <strong className={predicted ? 'predicted' : undefined}>{title}</strong> {detail}
      </p>
      {fraction !== null && (
        <span className="xp-tracker-bar" aria-hidden="true">
          <span key={`${skillKey}-${level}`} style={{ transform: `scaleX(${fraction})` }} />
        </span>
      )}
      {levelsUp && <span className="xp-tracker-flash" aria-hidden="true" />}
    </div>
  );
});
