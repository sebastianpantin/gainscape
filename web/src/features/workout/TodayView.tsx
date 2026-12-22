import { useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode, useRef, useState } from 'react';
import { type Exercise } from '../../lib/exercises/catalog-rules.ts';
import { ListSkeleton } from '../../components/ScreenSkeleton.tsx';
import { deviceStorage } from '../../lib/platform/keyed-store.ts';
import {
  dismissFollowCard,
  featuredPrograms,
  isFollowCardDismissed,
  showsFollowProgramCard,
} from '../../lib/programs/follow-card.ts';
import { type ProgramTemplateRow, templateListEntries } from '../../lib/programs/program-enroll-rules.ts';
import {
  type ActiveProgram,
  hasProgramDayToStart,
  type ProgramLoadStatus,
} from '../../lib/programs/program-today-rules.ts';
import { type UnitPref } from '../../lib/profile/profile.ts';
import { type StandingState } from '../../lib/progress/standing.ts';
import { profileQuery, trainingDaysQuery } from '../../lib/query/queries.ts';
import { localDateIn, monthKey } from '../../lib/ui/date-bucket-rules.ts';
import { type DraftNotice } from '../../offline/draft-session.ts';
import { profileCache } from '../../offline/profile-cache.ts';
import { InstallCard } from '../../pwa/InstallCard.tsx';
import { FriendActivityStrip } from '../friends/FriendActivityStrip.tsx';
import { FirstRunDialog } from '../onboarding/FirstRunDialog.tsx';
import { DotsStat } from './DotsStat.tsx';
import { FollowProgramCard } from './FollowProgramCard.tsx';
import { HighlightsCard } from './HighlightsCard.tsx';
import { LevelStat, LoadingLevelStat } from './LevelStat.tsx';
import { LiftGoalsCard } from './LiftGoalsCard.tsx';
import { ProgramDayStarts } from './ProgramDayStarts.tsx';
import { ProgramSummary } from './ProgramSummary.tsx';
import { ProgramToday } from './ProgramToday.tsx';
import { ThisWeekCard } from './ThisWeekCard.tsx';
import { greetingFor } from './today-rules.ts';
import { ActiveQuestCard, NextLevelCard, TrainingHero } from './TrainingHero.tsx';
import { WeeklyRecapCard } from './WeeklyRecapCard.tsx';
import { useKnownWeeklyGoal } from './use-known-weekly-goal.ts';
import { SECTIONS_THROUGH_WEEK } from './settled-layout-rules.ts';
import { useSettledSections } from './use-settled-sections.ts';
import { type useWorkoutStart } from './use-workout-start.ts';

interface TodayViewProps {
  userId: string;
  deviceNotices: ReactNode;
  notice: DraftNotice | null;
  standing: StandingState;
  exercises: Exercise[];
  unit: UnitPref;
  program: ActiveProgram;
  programLoadStatus: ProgramLoadStatus;
  templates: readonly ProgramTemplateRow[];
  start: ReturnType<typeof useWorkoutStart>;
  onboarding: { open: boolean; finish: () => void };
  onFreestyleFromOnboarding: () => void;
}

export function TodayView({
  userId,
  deviceNotices,
  notice,
  standing,
  exercises,
  unit,
  program,
  programLoadStatus,
  templates,
  start,
  onboarding,
  onFreestyleFromOnboarding,
}: TodayViewProps) {
  const startButton = useRef<HTMLButtonElement>(null);
  const [followCardDismissed, setFollowCardDismissed] = useState(() => isFollowCardDismissed(deviceStorage(), userId));
  const featured = featuredPrograms(templateListEntries(templates));
  const followCardShown = showsFollowProgramCard(programLoadStatus, followCardDismissed, featured);
  const now = new Date();
  const [savedTimezone] = useState(() => profileCache.read(deviceStorage(), userId)?.timezone);
  const timezone = useQuery(profileQuery(userId)).data?.loaded.timezone ?? savedTimezone;
  const today = timezone === undefined ? null : localDateIn(timezone, now.getTime());
  const trainingDays = useQuery({ ...trainingDaysQuery(userId, monthKey(today ?? '')), enabled: today !== null });
  const trainedDates = trainingDays.data?.loaded.map((session) => session.localDate);
  const weeklyGoal = useKnownWeeklyGoal(userId, today);
  const sectionsShown = useSettledSections({
    userId,
    today,
    trainedDates,
    trainedDatesFailed: trainingDays.isError,
    weeklyGoalSettled: weeklyGoal.settled,
    program,
    programLoadStatus,
  });
  const sections = [
    <Fragment key="program">
      <ProgramSummary userId={userId} program={program} />
      <ProgramToday
        program={program}
        exercises={exercises}
        unit={unit}
        disabled={start.startingDay}
        onStart={start.startFromPrescription}
        onSkip={start.skipProgramDay}
      />
    </Fragment>,
    <ThisWeekCard key="week" goal={weeklyGoal.status} today={today} trainedDates={trainedDates} />,
    <Fragment key="recap">
      <WeeklyRecapCard userId={userId} today={today} trainedDates={trainedDates} />
      <InstallCard userId={userId} />
      {followCardShown && (
        <FollowProgramCard
          programs={featured}
          onDismiss={() => {
            dismissFollowCard(deviceStorage(), userId);
            setFollowCardDismissed(true);
          }}
        />
      )}
    </Fragment>,
    <ProgramDayStarts
      key="program-days"
      userId={userId}
      disabled={start.startingDay}
      hideEmptyState={program.kind !== 'none' || followCardShown}
      onStart={start.startFromDay}
    />,
    <NextLevelCard key="next-level" userId={userId} standing={standing} />,
    <ActiveQuestCard key="quest" userId={userId} unit={unit} />,
    <HighlightsCard key="highlights" userId={userId} today={today} trainedDates={trainedDates} unit={unit} />,
    <Fragment key="lift-goals">
      <LiftGoalsCard userId={userId} unit={unit} />
      <FriendActivityStrip userId={userId} />
    </Fragment>,
  ];
  return (
    <main className="screen stack">
      <div className="screen-header">
        <div className="stack" style={{ gap: 'var(--space-1)' }}>
          <span className="muted">
            {greetingFor(now.getHours())} ·{' '}
            {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}
          </span>
          <h1 className="title">Train</h1>
        </div>
      </div>
      <div className="header-stats">
        {standing.status === 'loading' && <LoadingLevelStat userId={userId} />}
        {standing.status === 'ready' && (
          <LevelStat
            userId={userId}
            totalLevel={standing.standing.totalLevel}
            combatLevel={standing.standing.combatLevel}
          />
        )}
        <DotsStat userId={userId} />
      </div>
      {deviceNotices}
      {notice === 'deleted' && (
        <p className="notice" role="status">
          This workout was deleted
        </p>
      )}
      {notice === 'saved_elsewhere' && (
        <p className="notice" role="status">
          This workout was saved in another tab.
        </p>
      )}
      <TrainingHero
        userId={userId}
        standing={standing}
        unit={unit}
        today={today}
        trainedDates={trainedDates}
        now={now}
      />
      <button
        ref={startButton}
        className={hasProgramDayToStart(program) ? 'button big' : 'button primary big'}
        type="button"
        disabled={start.startingDay}
        onClick={start.startFreestyle}
      >
        Start workout
      </button>
      <p className="muted" style={{ textAlign: 'center' }}>
        Freestyle: add exercises as you go.
      </p>
      {sections.slice(0, sectionsShown)}
      {sectionsShown < SECTIONS_THROUGH_WEEK && <ListSkeleton panels={1} />}
      {onboarding.open && (
        <FirstRunDialog
          userId={userId}
          onFinish={onboarding.finish}
          onSkip={() => {
            onboarding.finish();
            requestAnimationFrame(() => startButton.current?.focus());
          }}
          onFreestyle={onFreestyleFromOnboarding}
        />
      )}
    </main>
  );
}
