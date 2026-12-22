import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Exercise } from '../../lib/exercises/catalog-rules.ts';
import { useToast } from '../../lib/ui/toast.ts';
import { type PastExercise, startDraftFromPastWorkout } from '../../offline/draft-starts.ts';
import { useWorkoutDraft } from '../../offline/use-workout-draft.ts';
import { repeatSkippedText, repeatStartProblemText, WORKOUT_OPEN_TEXT } from '../workout/workout-rules.ts';

const NOTHING_TO_REPEAT_TEXT = 'None of these exercises are available any more.';

interface RepeatWorkoutProps {
  userId: string;
  pastExercises: readonly PastExercise[];
  exercises: readonly Exercise[];
  unsavedChanges: boolean;
  busy: boolean;
}

export function RepeatWorkout({ userId, pastExercises, exercises, unsavedChanges, busy }: RepeatWorkoutProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { state, startWorkout, flush } = useWorkoutDraft(userId);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reasonId = useId();
  const workoutOpen = state.status === 'ready' && state.draft !== null;
  const reason = workoutOpen && !starting ? (problem ?? WORKOUT_OPEN_TEXT) : problem;

  const repeat = async () => {
    const { draft, skippedExerciseIds } = startDraftFromPastWorkout(
      pastExercises,
      new Map(exercises.map((exercise) => [exercise.id, exercise])),
      new Date(),
    );
    if (draft.exercises.length === 0) {
      setProblem(NOTHING_TO_REPEAT_TEXT);
      return;
    }
    setStarting(true);
    setProblem(null);
    const outcome = await startWorkout(() => draft);
    await flush();
    setStarting(false);
    if (outcome !== 'started') {
      setProblem(repeatStartProblemText(outcome));
      return;
    }
    const skipped = repeatSkippedText(skippedExerciseIds.length);
    if (skipped) showToast(skipped);
    void navigate('/');
  };

  return (
    <>
      <button
        className="button"
        type="button"
        aria-describedby={reason || unsavedChanges ? reasonId : undefined}
        disabled={busy || unsavedChanges || starting || state.status !== 'ready' || workoutOpen}
        onClick={() => void repeat()}
      >
        Repeat this workout
      </button>
      {reason && (
        <p className="hint" role="status" id={reasonId}>
          {reason}
        </p>
      )}
      {!reason && unsavedChanges && (
        <span className="visually-hidden" id={reasonId}>
          Save or undo your changes first.
        </span>
      )}
    </>
  );
}
