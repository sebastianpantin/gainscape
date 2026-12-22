import { programSetMarkers, programSetMarkerTexts } from '../../lib/programs/program-set-rules.ts';
import { type BackoffSuggestion } from '../../lib/workout/backoff-rules.ts';
import { updateSet } from '../../lib/workout/exercise-edit-rules.ts';
import { barbellPlates, barbellPlatesText } from '../../lib/workout/plate-rules.ts';
import { stopsRestForWarmup } from '../../lib/workout/rest-timer-rules.ts';
import { nextInRound } from '../../lib/workout/superset-rules.ts';
import { useLatestCallbacks } from '../../lib/ui/use-latest-callbacks.ts';
import { shownWeight } from '../../lib/units.ts';
import { type DraftSet, type LiftDraftExercise } from '../../offline/draft-format.ts';
import { toggleSetDone } from '../../offline/draft-edits.ts';
import { isBarbellLift, restStartsAfterChange } from './exercise-card-rules.ts';
import { lastSetForRow } from './last-set-rules.ts';
import { type LiftCardContext } from './lift-card-context.ts';
import { feedbackLabel } from './set-feedback-rules.ts';
import { SetRow } from './SetRow.tsx';

interface LiftSetRowProps {
  exercise: LiftDraftExercise;
  exerciseIndex: number;
  set: DraftSet;
  setIndex: number;
  lift: LiftCardContext;
  backoff: BackoffSuggestion | null;
  doneLabel?: string;
  rowLabel?: string;
}

export function LiftSetRow({
  exercise,
  exerciseIndex,
  set,
  setIndex,
  lift,
  backoff,
  doneLabel,
  rowLabel,
}: LiftSetRowProps) {
  const { draft, rest, actions, unit, barbellSetup } = lift;
  const compound = lift.equipment.compoundIds.has(exercise.exerciseId);
  const place = { exerciseIndex, setIndex, label: feedbackLabel(exercise.name, 'set', setIndex + 1) };
  const startRestAfter = (changes: Partial<Omit<DraftSet, 'id'>>) => {
    if (restStartsAfterChange(draft, exerciseIndex, set, changes)) rest.start(set.id, exercise.exerciseId, compound);
  };
  const callbacks = useLatestCallbacks({
    onDoneFocused: () => lift.onFocusSet(null),
    onChange: (changes: Partial<Omit<DraftSet, 'id'>>) => {
      startRestAfter(changes);
      if (stopsRestForWarmup(set, changes, rest.timer)) rest.stop();
      actions.editSet(set.id, place, (latest) => updateSet(latest, exerciseIndex, set.id, changes));
    },
    menuRef: (button: HTMLButtonElement | null) => actions.focusTarget(set.id)(button),
    onTouched: () => actions.touchSet(set.id),
    onRemove: () => actions.removeSetAt(exerciseIndex, set.id),
    onToggleDone: () => {
      startRestAfter({ done: !set.done });
      lift.onFocusSet(set.done ? null : (nextInRound(draft, exerciseIndex, set.id)?.setId ?? null));
      actions.editSet(set.id, place, (latest) => toggleSetDone(latest, exerciseIndex, set.id));
    },
  });
  return (
    <SetRow
      setNumber={setIndex + 1}
      loadType={exercise.loadType}
      set={set}
      preview={lift.previews[exerciseIndex][setIndex]}
      record={lift.records[exerciseIndex][setIndex]}
      drop={actions.dropOn(set.id)}
      unit={unit}
      effortMode={lift.effortMode}
      markers={programSetMarkerTexts(programSetMarkers(set, unit))}
      barbell={
        isBarbellLift(exercise, lift.equipment)
          ? {
              plates: barbellPlates(shownWeight(set.weightKg, unit), barbellSetup, unit).plates,
              text: barbellPlatesText(shownWeight(set.weightKg, unit), barbellSetup, unit),
              setup: barbellSetup,
            }
          : null
      }
      backoff={backoff?.setIndex === setIndex ? backoff : null}
      last={lastSetForRow(draft.exercises, exerciseIndex, setIndex, lift.recentSessions.get(exercise.exerciseId)?.[0])}
      doneLabel={doneLabel}
      rowLabel={rowLabel}
      current={lift.currentSetId === set.id}
      focusDone={lift.focusSetId === set.id}
      {...callbacks}
    />
  );
}
