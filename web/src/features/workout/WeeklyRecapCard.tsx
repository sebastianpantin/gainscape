import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { markRecapSeen, seenRecapWeek } from '../../lib/stats/weekly-recap.ts';
import { recapCardWeek, recapPath } from '../../lib/stats/weekly-recap-rules.ts';
import { weekTitle } from '../../lib/ui/date-bucket-rules.ts';

interface WeeklyRecapCardProps {
  userId: string;
  today: string | null;
  trainedDates: readonly string[] | undefined;
}

export function WeeklyRecapCard({ userId, today, trainedDates }: WeeklyRecapCardProps) {
  const headingId = useId();
  const [seenWeek, setSeenWeek] = useState(() => seenRecapWeek(userId));
  const week = recapCardWeek(today, trainedDates, seenWeek);
  if (week === null) return null;
  return (
    <section className="panel stack" aria-labelledby={headingId}>
      <h2 id={headingId}>Your week is in</h2>
      <p className="muted">{weekTitle(week)}</p>
      <div className="row spread">
        <Link className="button" to={recapPath(week)}>
          See your recap
        </Link>
        <button
          className="button link"
          type="button"
          onClick={() => {
            markRecapSeen(userId, week);
            setSeenWeek(week);
          }}
        >
          Not now
        </button>
      </div>
    </section>
  );
}
