import { isSessionEditable } from '@domain/edit-window.ts';
import { MAX_SETS_PER_SESSION } from '@domain/types.ts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BOUTS_FULL_TEXT } from '../../lib/workout/cardio-rules.ts';
import { SETS_FULL_TEXT } from '../workout/workout-rules.ts';
import { wrote } from '../../lib/query/writes.ts';
import {
  addableExercises,
  type BoutSet,
  canAddSetTo,
  type HoldSet,
  type LiftSet,
  setCount,
  updateBout,
  updateHoldSet,
  updateSet,
} from '../../lib/workout/exercise-edit-rules.ts';
import { exerciseKeys } from '../../lib/exercises/exercise-key-rules.ts';
import { formatXp } from '../../lib/format.ts';
import { deleteSession, editSession } from '../../lib/history/history.ts';
import { isUuid, programDayLabel } from '../../lib/history/history-rules.ts';
import { type CatalogItem } from '../../lib/collection/item-rules.ts';
import { usePreferences } from '../../lib/profile/preferences.ts';
import { fetchLatestExerciseList, itemCatalogQuery, programsQuery } from '../../lib/query/queries.ts';
import { useToast } from '../../lib/ui/toast.ts';
import { type Program } from '../../lib/programs/programs.ts';
import { deviceStorage } from '../../lib/platform/keyed-store.ts';
import { signOutKeepingDrafts } from '../../lib/platform/sign-out.ts';
import { forgetDeletedProgramSession } from '../../lib/programs/enrollment.ts';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { ScreenProblem } from '../../components/ScreenProblem.tsx';
import { ScreenSkeleton } from '../../components/ScreenSkeleton.tsx';
import { useUnsavedChangesGuard } from '../../components/UnsavedChangesGuard.tsx';
import { ExerciseProgressLink } from '../collection/ExerciseProgressLink.tsx';
import { saveBodyweight } from '../profile/save-bodyweight.ts';
import { forgetFinishOutcomeCovering, recallFinishOutcome } from '../../offline/finish-outcome.ts';
import { BodyweightPrompt } from '../workout/BodyweightPrompt.tsx';
import { ExercisePicker } from '../workout/ExercisePicker.tsx';
import { HistoryBoutRow, HistoryHoldRow, HistorySetRow } from './HistorySetRow.tsx';
import { type Loaded, loadSession } from './load-session.ts';
import {
  addEditExercise,
  addEditSet,
  dropsAtRisk,
  hasChanges,
  rebaseEdit,
  rebaseNotice,
  removalText,
  removedText,
  removeEditSet,
  removingSetAsksFirst,
  sameKindOfExercise,
  sameSetValues,
  type SessionEdit,
  swapEditExercise,
} from './session-edit.ts';
import {
  createSessionEditor,
  IDLE,
  type SessionBusy,
  type SessionEditorChange,
  type SessionProblem,
} from './session-editor.ts';
import { PastShareCard } from '../summary/PastShareCard.tsx';
import { RepeatWorkout } from './RepeatWorkout.tsx';
import { HISTORY_PATH, SessionHeader } from './SessionHeader.tsx';
import { StoredExerciseList } from './StoredExerciseList.tsx';
import { BackLink } from '../../components/BackLink.tsx';

const MAX_NOTES_LENGTH = 2000;
const NO_ITEMS: readonly CatalogItem[] = [];
const NO_PROGRAMS: readonly Program[] = [];

const LATER_LOOT_NOTE = "Later workouts' PR loot may be recalculated.";

interface PendingRemoval {
  exerciseIndex: number;
  setId: string;
  title: string;
}

interface SessionDetailScreenProps {
  userId: string;
}

export function SessionDetailScreen({ userId }: SessionDetailScreenProps) {
  const { sessionId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { unitPref, effortInputMode } = usePreferences();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [edit, setEdit] = useState<SessionEdit | null>(null);
  const [readOnly, setReadOnly] = useState(true);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [problem, setProblem] = useState<SessionProblem<Loaded> | null>(null);
  const [busy, setBusy] = useState<SessionBusy>(IDLE);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);
  const items = useQuery(itemCatalogQuery(userId)).data?.loaded.items ?? NO_ITEMS;
  const programs = useQuery(programsQuery(userId)).data?.loaded ?? NO_PROGRAMS;
  const { showToast } = useToast();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const unsaved = useUnsavedChangesGuard(
    !readOnly && loaded !== null && edit !== null && hasChanges(edit, loaded.original),
  );
  const { allowLeaving } = unsaved;

  const loadWithCatalog = useCallback(
    () =>
      loadSession(sessionId, () =>
        fetchLatestExerciseList(queryClient, userId).then(({ loaded: exercises }) => exercises),
      ),
    [queryClient, sessionId, userId],
  );

  const adopt = useCallback((next: Loaded) => {
    setLoaded(next);
    setEdit(next.original);
    setReadOnly(!isSessionEditable(next.session, Date.now()));
  }, []);

  const goBackGone = useCallback(() => {
    allowLeaving();
    void navigate(HISTORY_PATH, { replace: true, state: { notice: 'That workout is no longer there.' } });
  }, [allowLeaving, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    if (!isUuid(sessionId)) {
      goBackGone();
      return () => controller.abort();
    }
    loadWithCatalog().then(
      (next) => {
        if (controller.signal.aborted) return;
        if (next) adopt(next);
        else goBackGone();
      },
      (error: Error) => !controller.signal.aborted && setLoadProblem(error.message),
    );
    return () => controller.abort();
  }, [sessionId, adopt, goBackGone, loadWithCatalog, loadAttempt]);

  if (loadProblem)
    return (
      <ScreenProblem
        heading={
          <>
            <BackLink parent={HISTORY_PATH} />
            <h1 className="title">Workout</h1>
          </>
        }
        problem={loadProblem}
        onRetry={() => {
          setLoadProblem(null);
          setLoadAttempt((attempt) => attempt + 1);
        }}
      />
    );
  if (!loaded || !edit) return <ScreenSkeleton title="Workout" />;

  const editor = () =>
    createSessionEditor<Loaded>({
      sessionId,
      signal: () => controllerRef.current!.signal,
      editSession: (payload, signal, onRetry) => editSession(userId, payload, signal, onRetry),
      deleteSession: (payload, signal, onRetry) => deleteSession(userId, payload, signal, onRetry),
      loadSession: loadWithCatalog,
      latestExercises: () =>
        fetchLatestExerciseList(queryClient, userId).then(
          (latest) => (latest.fromCache ? loaded.exercises : latest.loaded),
          () => loaded.exercises,
        ),
      rememberedSummaryIds: () => recallFinishOutcome(userId)?.sessionIds ?? [],
      forgetSummaries: forgetFinishOutcomeCovering,
      forgetDeletedSession: () => forgetDeletedProgramSession(userId, sessionId),
      describeRevoked: (drops) => removedText(drops, items),
      apply: (change: SessionEditorChange<Loaded>) => {
        switch (change.kind) {
          case 'busy':
            return setBusy(change.busy);
          case 'problem':
            return setProblem(change.problem);
          case 'notice':
            return setNotice(change.notice);
          case 'edit':
            return setEdit(change.edit);
          case 'saved': {
            const { saved } = change;
            void wrote(queryClient, { change: 'workout-changed' });
            setLoaded(
              (current) =>
                current && {
                  ...current,
                  session: { ...current.session, revision: saved.revision },
                  original: saved,
                  summaryOutdated: true,
                },
            );
            return setEdit(saved);
          }
          case 'adopt':
            return adopt(change.fresh);
          case 'read_only':
            setReadOnly(true);
            return setEdit(loaded.original);
          case 'delete_settled':
            return setConfirmingDelete(false);
          case 'deleted':
            void wrote(queryClient, { change: 'workout-changed', deleted: { userId, sessionId } });
            allowLeaving();
            return navigate(HISTORY_PATH, { replace: true, state: { notice: change.notice } });
          case 'gone':
            return goBackGone();
          case 'sign_out':
            return void signOutKeepingDrafts();
        }
      },
    });
  const save = (toSend: SessionEdit) => editor().save(toSend);
  const remove = () => editor().remove(loaded.session.revision);

  const { session } = loaded;
  const scoredSets = new Map(
    loaded.xpBasis.exercises.flatMap((exercise) =>
      exercise.sets.map(
        (set: LiftSet | BoutSet | HoldSet) => [set.id, { exerciseId: exercise.exerciseId, set }] as const,
      ),
    ),
  );
  const storedXp = new Map(loaded.sets.map((row) => [row.id, row.xpAwarded]));
  const xpShownFor = (exerciseId: string, set: LiftSet | BoutSet | HoldSet) => {
    const scored = scoredSets.get(set.id);
    const unchanged = scored?.exerciseId === exerciseId && sameSetValues(scored.set, set);
    return unchanged ? { label: formatXp(storedXp.get(set.id) ?? 0), note: 'XP' } : { label: '~?', note: 'after save' };
  };
  const unknownIds = problem?.kind === 'unknown_exercise' ? problem.exerciseIds : [];
  const pickable = loaded.exercises.filter((exercise) => !exercise.archived);
  const working = busy.kind !== 'idle';
  const changed = hasChanges(edit, loaded.original);
  const editedSetCount = setCount(edit);
  const askingBodyweight = problem?.kind === 'bodyweight';
  const canSave =
    changed && !working && !askingBodyweight && editedSetCount > 0 && editedSetCount <= MAX_SETS_PER_SESSION;
  const roomForSets = canAddSetTo(edit, 'lift');
  const roomForBouts = canAddSetTo(edit, 'cardio');
  const activeDrops = session.summary.drops ?? [];
  const editWarning = removalText(dropsAtRisk(edit, loaded.original, activeDrops), items);
  const deleteWarning = removalText(activeDrops, items);

  const askToRemove = (removal: PendingRemoval) => {
    if (removingSetAsksFirst(loaded.original, removal.setId)) setPendingRemoval(removal);
    else setEdit(removeEditSet(edit, removal.exerciseIndex, removal.setId));
  };

  const header = (
    <SessionHeader
      session={session}
      programLabel={programDayLabel(programs, session.programDayId)}
      headingRef={headingRef}
    />
  );

  const shareCard = !session.historyOnly && !changed && !loaded.summaryOutdated && (
    <PastShareCard userId={userId} session={session} exercises={loaded.exercises} />
  );

  const repeatWorkout = (
    <RepeatWorkout
      userId={userId}
      pastExercises={loaded.original.exercises}
      exercises={loaded.exercises}
      unsavedChanges={changed}
      busy={working}
    />
  );

  const undoChanges = () => {
    const undone = edit;
    setEdit(loaded.original);
    setProblem(null);
    setNotice(null);
    headingRef.current?.focus();
    showToast('Changes undone.', { label: 'Undo', onAct: () => setEdit(undone) });
  };

  const problemPanel = problem && (
    <>
      {problem.kind === 'message' && (
        <p className="problem" role="alert">
          {problem.text}
        </p>
      )}
      {problem.kind === 'refresh_failed' && (
        <div className="panel stack" role="alert">
          <p className="problem">{problem.text}</p>
          <button
            className="button"
            type="button"
            onClick={() => {
              setProblem(null);
              problem.retry();
            }}
          >
            Try again
          </button>
        </div>
      )}
      {problem.kind === 'conflict' && (
        <div className="panel stack" role="alert">
          <p>This workout was changed on another device.</p>
          <button
            className="button primary"
            type="button"
            onClick={() => {
              const { fresh } = problem;
              const rebased = rebaseEdit(edit, loaded.original, fresh.original);
              adopt(fresh);
              setEdit(rebased.edit);
              setProblem(null);
              setNotice(rebaseNotice(rebased, fresh.original));
            }}
          >
            Apply my changes to the latest version
          </button>
          <button
            className="button"
            type="button"
            onClick={() => {
              adopt(problem.fresh);
              setProblem(null);
            }}
          >
            Discard my changes
          </button>
        </div>
      )}
      {problem.kind === 'bodyweight' && (
        <BodyweightPrompt
          unit={unitPref}
          submitLabel="Save bodyweight and changes"
          onSave={async (bodyweightKg) => {
            await saveBodyweight({ userId, bodyweightKg, storage: deviceStorage(), queryClient });
            await save(problem.pending);
          }}
        />
      )}
    </>
  );

  if (readOnly) {
    return (
      <main className="screen stack">
        {header}
        {problemPanel}
        {!session.historyOnly && (
          <p className="notice" role="status">
            Only workouts from the last 7 days can be changed.
          </p>
        )}
        {repeatWorkout}
        <StoredExerciseList exercises={loaded.original.exercises} storedXp={storedXp} unit={unitPref} />
        {session.notes && <p className="panel">{session.notes}</p>}
        {shareCard}
      </main>
    );
  }

  const editKeys = exerciseKeys(edit.exercises);
  return (
    <main className="screen stack">
      {header}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {busy.kind !== 'idle' && busy.retrying && (
        <p className="notice" role="status">
          Couldn't reach the server. Retrying…
        </p>
      )}
      {problemPanel}
      {repeatWorkout}
      <fieldset className="stack" disabled={working || askingBodyweight} style={{ border: 'none', padding: 0 }}>
        {edit.exercises.map((exercise, exerciseIndex) => (
          <section className="panel stack exercise-card" key={editKeys[exerciseIndex]}>
            <header>
              <h2>{exercise.name}</h2>
              {exercise.modality === 'lift' && !changed && (
                <ExerciseProgressLink exerciseId={exercise.exerciseId} exerciseName={exercise.name} />
              )}
            </header>
            {unknownIds.includes(exercise.exerciseId) && (
              <>
                <p className="problem" role="alert">
                  This exercise isn't available. Pick another one or remove its sets.
                </p>
                <ExercisePicker
                  userId={userId}
                  exercises={pickable.filter((candidate) => sameKindOfExercise(candidate, exercise))}
                  placeholder="Replace with…"
                  onPick={(replacement) => {
                    setEdit(swapEditExercise(edit, exerciseIndex, replacement));
                    const remaining = unknownIds.filter((id) => id !== exercise.exerciseId);
                    setProblem(remaining.length > 0 ? { kind: 'unknown_exercise', exerciseIds: remaining } : null);
                  }}
                />
              </>
            )}
            <ol className="set-list">
              {exercise.modality === 'cardio'
                ? exercise.sets.map((bout, boutIndex) => {
                    const xp = xpShownFor(exercise.exerciseId, bout);
                    return (
                      <HistoryBoutRow
                        key={bout.id}
                        boutNumber={boutIndex + 1}
                        bout={bout}
                        paceUnit={exercise.paceUnit}
                        tracksDistance={exercise.tracksDistance}
                        xpLabel={xp.label}
                        xpNote={xp.note}
                        unit={unitPref}
                        onChange={(changes) => setEdit(updateBout(edit, exerciseIndex, bout.id, changes))}
                        onRemove={() =>
                          askToRemove({
                            exerciseIndex,
                            setId: bout.id,
                            title: `Remove bout ${boutIndex + 1} of ${exercise.name}?`,
                          })
                        }
                      />
                    );
                  })
                : exercise.modality === 'hold'
                  ? exercise.sets.map((set, setIndex) => {
                      const xp = xpShownFor(exercise.exerciseId, set);
                      return (
                        <HistoryHoldRow
                          key={set.id}
                          setNumber={setIndex + 1}
                          set={set}
                          measure={exercise.measure}
                          loadType={exercise.loadType}
                          xpLabel={xp.label}
                          xpNote={xp.note}
                          unit={unitPref}
                          onChange={(changes) => setEdit(updateHoldSet(edit, exerciseIndex, set.id, changes))}
                          onRemove={() =>
                            askToRemove({
                              exerciseIndex,
                              setId: set.id,
                              title: `Remove set ${setIndex + 1} of ${exercise.name}?`,
                            })
                          }
                        />
                      );
                    })
                  : exercise.sets.map((set, setIndex) => {
                      const xp = xpShownFor(exercise.exerciseId, set);
                      return (
                        <HistorySetRow
                          key={set.id}
                          setNumber={setIndex + 1}
                          loadType={exercise.loadType}
                          set={set}
                          xpLabel={xp.label}
                          xpNote={xp.note}
                          unit={unitPref}
                          effortMode={effortInputMode}
                          onChange={(changes) => setEdit(updateSet(edit, exerciseIndex, set.id, changes))}
                          onRemove={() =>
                            askToRemove({
                              exerciseIndex,
                              setId: set.id,
                              title: `Remove set ${setIndex + 1} of ${exercise.name}?`,
                            })
                          }
                        />
                      );
                    })}
            </ol>
            <button
              className="button dashed"
              type="button"
              disabled={!canAddSetTo(edit, exercise.modality)}
              onClick={() => setEdit(addEditSet(edit, exerciseIndex))}
            >
              {exercise.modality === 'cardio' ? '+ Add bout' : '+ Add set'}
            </button>
            {exercise.modality === 'cardio' && roomForSets && !roomForBouts && (
              <p className="hint">{BOUTS_FULL_TEXT}</p>
            )}
          </section>
        ))}
        {roomForSets ? (
          <ExercisePicker
            userId={userId}
            exercises={addableExercises(edit, pickable)}
            onPick={(exercise) => setEdit(addEditExercise(edit, exercise))}
          />
        ) : (
          <p className="hint">{SETS_FULL_TEXT}</p>
        )}
        {roomForSets && !roomForBouts && <p className="hint">Cardio exercises are not offered. {BOUTS_FULL_TEXT}</p>}
        <label className="field notes-field">
          Notes
          <textarea
            maxLength={MAX_NOTES_LENGTH}
            value={edit.notes}
            onChange={(event) => setEdit({ ...edit, notes: event.target.value })}
          />
        </label>
      </fieldset>
      {editedSetCount === 0 && (
        <p className="hint">A workout needs at least one set. Delete it instead to remove it.</p>
      )}
      {changed && (
        <div className="notice" role="status" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          {editWarning && <p>{editWarning}</p>}
          <p>{LATER_LOOT_NOTE}</p>
        </div>
      )}
      <button className="button primary big" type="button" disabled={!canSave} onClick={() => void save(edit)}>
        {busy.kind === 'saving' ? 'Saving…' : 'Save changes'}
      </button>
      {changed && (
        <button className="button" type="button" disabled={working || askingBodyweight} onClick={undoChanges}>
          Undo my changes
        </button>
      )}
      {pendingRemoval && (
        <ConfirmDialog
          title={pendingRemoval.title}
          confirmLabel="Remove"
          danger
          onConfirm={() => {
            setEdit(removeEditSet(edit, pendingRemoval.exerciseIndex, pendingRemoval.setId));
            setPendingRemoval(null);
          }}
          onCancel={() => setPendingRemoval(null)}
        >
          <p>It goes when you save. Until then, Undo my changes brings it back.</p>
        </ConfirmDialog>
      )}
      {shareCard}
      <section className="danger-zone">
        <button
          className="button danger-outline"
          type="button"
          disabled={working}
          onClick={() => setConfirmingDelete(true)}
        >
          Delete workout
        </button>
      </section>
      {confirmingDelete && (
        <ConfirmDialog
          title="Delete this workout?"
          confirmLabel="Delete for good"
          busyLabel="Deleting…"
          cancelLabel="Keep workout"
          busy={busy.kind === 'deleting'}
          disabled={working}
          danger
          onConfirm={() => void remove()}
          onCancel={() => setConfirmingDelete(false)}
        >
          <p>This can't be undone. XP and records are recalculated without it.</p>
          {deleteWarning && <p>{deleteWarning}</p>}
          <p>{LATER_LOOT_NOTE}</p>
        </ConfirmDialog>
      )}
      {unsaved.prompt}
    </main>
  );
}
