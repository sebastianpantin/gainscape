import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackLink } from '../../components/BackLink.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { ProblemWithRetry } from '../../components/ScreenProblem.tsx';
import { ListSkeleton } from '../../components/ScreenSkeleton.tsx';
import { formatCount, formatXp } from '../../lib/format.ts';
import { capitalized } from '../../lib/names.ts';
import { usePreferences } from '../../lib/profile/preferences.ts';
import { nearestLevelUp, nearestLevelUpText } from '../../lib/progress/next-level-rules.ts';
import { exerciseListQuery, profileQuery, standingQuery, weeklyRecapQuery } from '../../lib/query/queries.ts';
import { loadedState } from '../../lib/query/query-state-rules.ts';
import { markRecapSeen } from '../../lib/stats/weekly-recap.ts';
import {
  recapPath,
  recapWeekFrom,
  recapWeekTitle,
  weeklyRecapView,
  type WeeklyRecapView,
} from '../../lib/stats/weekly-recap-rules.ts';
import { localDateIn, shiftWeek } from '../../lib/ui/date-bucket-rules.ts';
import { cacheFirstNotice } from '../../offline/cache-first.ts';
import { OFFLINE_STATS_NOTICE } from '../../offline/stats-cache.ts';
import { PeriodCompareTable } from './PeriodCompareTable.tsx';

const PANEL_STAGGER_S = 0.12;

function RecapPanel({ id, title, order, children }: { id: string; title: string; order: number; children: ReactNode }) {
  return (
    <section
      className="panel stack rise"
      style={{ animationDelay: `${order * PANEL_STAGGER_S}s` }}
      aria-labelledby={`recap-${id}`}
    >
      <h2 id={`recap-${id}`}>{title}</h2>
      {children}
    </section>
  );
}

function RecapPanels({ view, nextUp }: { view: WeeklyRecapView; nextUp: string | null }) {
  const { records, rarestDrop } = view;
  return (
    <>
      <RecapPanel id="workouts" title={view.workoutsText} order={0}>
        <p>{view.goalText ?? 'No weekly goal that week.'}</p>
      </RecapPanel>
      <RecapPanel id="xp" title={`${formatXp(view.xp)} XP`} order={1}>
        {view.skills.length > 0 && (
          <ul className="stack exercise-list" aria-label="XP by skill">
            {view.skills.map(({ key, name, xp }) => (
              <li className="row spread" key={key}>
                <span>{name}</span>
                <span>{formatXp(xp)} XP</span>
              </li>
            ))}
          </ul>
        )}
      </RecapPanel>
      {view.levelUps.length > 0 && (
        <RecapPanel id="levels" title="Level ups" order={2}>
          <ul className="stack exercise-list">
            {view.levelUps.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </RecapPanel>
      )}
      {records && (
        <RecapPanel id="records" title={formatCount(records.count, 'record')} order={3}>
          <p>{records.best}</p>
        </RecapPanel>
      )}
      {rarestDrop && (
        <RecapPanel id="drop" title="Best drop" order={4}>
          <p>
            {rarestDrop.name} · {capitalized(rarestDrop.rarity)}
          </p>
        </RecapPanel>
      )}
      <RecapPanel id="compare" title="Against the week before" order={5}>
        <PeriodCompareTable compare={view.compare} />
      </RecapPanel>
      {nextUp && (
        <RecapPanel id="next" title="Next up" order={6}>
          <p>{nextUp}</p>
        </RecapPanel>
      )}
    </>
  );
}

function RecapWeek({ userId, week, latestWeek }: { userId: string; week: string; latestWeek: string }) {
  const recap = useQuery(weeklyRecapQuery(userId, week));
  const exercises = useQuery(exerciseListQuery(userId));
  const standing = useQuery(standingQuery(userId));
  const { unitPref } = usePreferences();
  const skills = standing.data?.loaded.skills;
  const loaded = loadedState(
    recap.data && exercises.data && skills
      ? {
          view: weeklyRecapView({
            weekStart: week,
            recap: recap.data.loaded,
            skillNames: new Map(skills.map(({ skill }) => [skill.key, skill.name])),
            exercisesById: new Map(exercises.data.map((exercise) => [exercise.id, exercise])),
            unit: unitPref,
          }),
          nearest: week === latestWeek ? nearestLevelUp(skills) : null,
          notice: cacheFirstNotice(recap.data, OFFLINE_STATS_NOTICE),
        }
      : undefined,
    recap.error ?? exercises.error ?? standing.error,
  );
  const shown = loaded.status === 'ready' && loaded.data.view !== null;
  useEffect(() => {
    if (shown) markRecapSeen(userId, week);
  }, [shown, userId, week]);

  return (
    <>
      <p className="muted" role="status">
        {recapWeekTitle(week)}
      </p>
      <nav className="row spread" aria-label="Weeks">
        <Link className="button" replace to={recapPath(shiftWeek(week, -1))}>
          <span aria-hidden="true">‹ </span>Previous week
        </Link>
        {week < latestWeek && (
          <Link className="button" replace to={recapPath(shiftWeek(week, 1))}>
            Next week<span aria-hidden="true"> ›</span>
          </Link>
        )}
      </nav>
      {loaded.status === 'loading' && <ListSkeleton />}
      {loaded.status === 'failed' && (
        <ProblemWithRetry
          problem={loaded.problem}
          onRetry={() => Promise.all([recap.refetch(), exercises.refetch(), standing.refetch()])}
        />
      )}
      {loaded.status === 'ready' && loaded.data.notice && (
        <p className="notice" role="status">
          {loaded.data.notice}
        </p>
      )}
      {loaded.status === 'ready' &&
        (loaded.data.view ? (
          <RecapPanels
            key={week}
            view={loaded.data.view}
            nextUp={loaded.data.nearest && nearestLevelUpText(loaded.data.nearest)}
          />
        ) : (
          <EmptyState text="No workouts that week." startLabel="Start a workout" />
        ))}
    </>
  );
}

export function WeeklyRecapScreen({ userId }: { userId: string }) {
  const { week } = useParams();
  const profile = useQuery(profileQuery(userId));
  const [openedAt] = useState(() => Date.now());
  const loaded = loadedState(profile.data?.loaded, profile.error);
  const today = loaded.status === 'ready' ? localDateIn(loaded.data.timezone, openedAt) : null;

  return (
    <main className="screen stack">
      <BackLink parent="/collection/stats" />
      <h1 className="title">Weekly recap</h1>
      {loaded.status === 'loading' && <ListSkeleton />}
      {loaded.status === 'failed' && <ProblemWithRetry problem={loaded.problem} onRetry={profile.refetch} />}
      {today !== null && (
        <RecapWeek userId={userId} week={recapWeekFrom(week, today)} latestWeek={recapWeekFrom(undefined, today)} />
      )}
    </main>
  );
}
