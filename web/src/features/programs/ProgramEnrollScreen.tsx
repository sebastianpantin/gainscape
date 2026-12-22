import { type ProgramDefinition, type RoundingMode } from '@domain/index.ts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { BackLink } from '../../components/BackLink.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { ScreenProblem } from '../../components/ScreenProblem.tsx';
import { ListSkeleton } from '../../components/ScreenSkeleton.tsx';
import { FieldProblem } from '../../components/FieldProblem.tsx';
import { SegmentedChoice } from '../../components/SegmentedChoice.tsx';
import { TermHelpRow } from '../../components/TermHelpRow.tsx';
import { isLiftExercise } from '../../lib/exercises/catalog-rules.ts';
import { PROGRAM_OFFLINE_TEXT, programErrorText } from '../../lib/programs/program-error-rules.ts';
import { inputHelpKeys } from '../../lib/ui/term-help-rules.ts';
import { useIsOffline } from '../../lib/platform/use-online.ts';
import { usePreferences } from '../../lib/profile/preferences.ts';
import { UNIT_OPTIONS, type UnitPref } from '../../lib/profile/profile.ts';
import { enroll as enrollIn, type EnrollChoices, savedEnrollment } from '../../lib/programs/enrollment.ts';
import { enrollChoicesQuery, lastLoggedSetsQuery, weeklyExerciseSetsQuery } from '../../lib/query/queries.ts';
import { type LoadedState, loadedState } from '../../lib/query/query-state-rules.ts';
import {
  barWeightLabel,
  type BindableExercise,
  bindingSelectLifts,
  type EnrollFieldProblem,
  enrollFieldProblems,
  type EnrollForm,
  enrollPayload,
  type EnrollProgramPayload,
  initialEnrollForm,
  inputFieldKey,
  inputFields,
  inputKindLabel,
  liftName,
  optionControls,
  optionFieldKey,
  referencePreview,
  type LoggedSets,
  recentlyLogged,
  replacedProgramName,
  roundingIncrementLabel,
  roundingTextOf,
  startingWeightExerciseIds,
  startingWeightHint,
  templateEntry,
  type TemplateListEntry,
  withOption,
  withStartingWeights,
  withUnit,
} from '../../lib/programs/program-enroll-rules.ts';
import { type CarriedFollow, carriedFollowOf, carriedInputs } from '../../lib/programs/program-follow-rules.ts';
import { DecimalInput } from '../../components/DecimalInput.tsx';

interface ProgramEnrollScreenProps {
  userId: string;
}

interface ReadyProgram {
  definition: ProgramDefinition;
  name: string;
  exercises: BindableExercise[];
}

type Loaded =
  | { status: 'loading' }
  | { status: 'failed'; problem: string }
  | { status: 'missing' }
  | { status: 'blocked'; name: string; message: string }
  | ({ status: 'ready' } & ReadyProgram);

const ROUNDING_MODES: { value: RoundingMode; label: string }[] = [
  { value: 'nearest', label: 'Nearest' },
  { value: 'down', label: 'Down' },
];

const NOT_TRACKED = '';
const NO_HISTORY: LoggedSets = {};

function describedBy(...ids: (string | false | undefined)[]): string | undefined {
  const present = ids.filter((id) => typeof id === 'string');
  return present.length > 0 ? present.join(' ') : undefined;
}

function loadedEntry(entry: TemplateListEntry | undefined, exercises: BindableExercise[]): Loaded {
  if (!entry) return { status: 'missing' };
  if (entry.kind !== 'enrollable') return { status: 'blocked', name: entry.name, message: entry.message };
  return { status: 'ready', definition: entry.definition, name: entry.name, exercises };
}

function loadedChoices(choices: LoadedState<EnrollChoices>, key: string | undefined): Loaded {
  if (choices.status !== 'ready') return choices;
  const { templates, exercises } = choices.data;
  const bindable = exercises
    .filter(isLiftExercise)
    .map((exercise) => ({ id: exercise.id, key: exercise.key ?? null, name: exercise.name, archived: false }));
  return loadedEntry(key === undefined ? undefined : templateEntry(templates, key), bindable);
}

function untouchedForm(
  definition: ProgramDefinition,
  unitPref: UnitPref,
  exercises: readonly BindableExercise[],
  carried: CarriedFollow | null,
): EnrollForm {
  const form = initialEnrollForm(definition, carried?.unit ?? unitPref, exercises);
  return carried ? { ...form, inputValues: carriedInputs(carried.workingWeights, definition) } : form;
}

function useStartingHistory(userId: string, exerciseIds: readonly string[]): LoggedSets | undefined {
  const lastSets = useQuery({ ...lastLoggedSetsQuery(exerciseIds), placeholderData: keepPreviousData }).data;
  const recentWeeks = useQuery(weeklyExerciseSetsQuery(userId)).data?.loaded;
  return exerciseIds.length === 0 ? NO_HISTORY : recentlyLogged(lastSets, recentWeeks);
}

function EnrollHeading({ name = null }: { name?: string | null }) {
  return (
    <>
      <BackLink parent="/programs" />
      <h1 className="title">{name === null ? 'Follow program' : `Follow ${name}`}</h1>
    </>
  );
}

export function ProgramEnrollScreen({ userId }: ProgramEnrollScreenProps) {
  const { key } = useParams();
  const choices = useQuery(enrollChoicesQuery(userId));
  const loaded = loadedChoices(loadedState(choices.data, choices.isFetching ? null : choices.error), key);

  if (loaded.status === 'failed')
    return <ScreenProblem heading={<EnrollHeading />} problem={loaded.problem} onRetry={choices.refetch} />;
  if (loaded.status === 'loading' || loaded.status === 'missing')
    return (
      <main className="screen stack">
        <EnrollHeading />
        {loaded.status === 'loading' && <ListSkeleton />}
        {loaded.status === 'missing' && <p className="problem">This program doesn't exist.</p>}
      </main>
    );
  if (loaded.status === 'blocked')
    return (
      <main className="screen stack">
        <EnrollHeading name={loaded.name} />
        <p className="panel muted">{loaded.message}</p>
      </main>
    );
  return <EnrollFormScreen userId={userId} program={loaded} templates={choices.data?.templates ?? []} />;
}

interface EnrollFormScreenProps {
  userId: string;
  program: ReadyProgram;
  templates: EnrollChoices['templates'];
}

function EnrollFormScreen({ userId, program: { definition, name, exercises }, templates }: EnrollFormScreenProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [carried] = useState(() => carriedFollowOf(location.state));
  const { unitPref } = usePreferences();
  const [editedForm, setEditedForm] = useState<EnrollForm | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [fieldProblems, setFieldProblems] = useState<EnrollFieldProblem[]>([]);
  const [busy, setBusy] = useState(false);
  const idPrefix = useId();
  const offline = useIsOffline();
  const [confirmingReplace, setConfirmingReplace] = useState<EnrollProgramPayload | null>(null);
  const [enrolledRow] = useState(() => savedEnrollment(userId).enrollment);
  const typedForm = editedForm ?? untouchedForm(definition, unitPref, exercises, carried);
  const lastLogged = useStartingHistory(userId, startingWeightExerciseIds(definition, typedForm));
  const form = withStartingWeights(definition, typedForm, lastLogged);
  const change = (changes: Partial<EnrollForm>) => {
    setFieldProblems([]);
    setEditedForm({ ...typedForm, ...changes });
  };
  const fieldId = (field: string) => `${idPrefix}-${field}`;
  const problemId = (field: string) => `${idPrefix}-${field}-problem`;
  const problemOf = (field: string) => fieldProblems.find((problem) => problem.field === field)?.text;
  const fieldA11y = (field: string, hintId?: string) => ({
    id: fieldId(field),
    'aria-invalid': problemOf(field) ? true : undefined,
    'aria-describedby': describedBy(problemOf(field) && problemId(field), hintId),
  });
  const roundingText = roundingTextOf(form);
  const fields = inputFields(definition, form);
  const weightHint = startingWeightHint(definition, form, lastLogged);
  const weightHintId = `${idPrefix}-weight-hint`;
  const replacing = replacedProgramName(templates, enrolledRow);
  const selectLifts = bindingSelectLifts(definition);

  const enroll = async (payload: EnrollProgramPayload) => {
    setConfirmingReplace(null);
    setProblems([]);
    setBusy(true);
    try {
      await enrollIn(userId, payload);
      navigate('/');
    } catch (error) {
      setProblems([programErrorText(error)]);
      setBusy(false);
    }
  };

  const start = () => {
    const issues = enrollFieldProblems(definition, form);
    if (issues.length > 0) {
      flushSync(() => setFieldProblems(issues));
      document.getElementById(fieldId(issues[0].field))?.focus();
      return;
    }
    const result = enrollPayload(definition, form);
    if (result.kind === 'invalid') {
      setProblems(result.problems);
      return;
    }
    const refollowing = carried !== null && enrolledRow?.template_key === definition.key;
    if (replacing === null || refollowing) void enroll(result.payload);
    else setConfirmingReplace(result.payload);
  };

  return (
    <main className="screen stack">
      <EnrollHeading name={name} />
      <div className="panel stack">
        <span className="field">Unit</span>
        <SegmentedChoice
          label="Unit"
          options={UNIT_OPTIONS}
          current={form.unit}
          onPick={(unit) => setEditedForm(withUnit(typedForm, unit, definition))}
        />
      </div>
      <section className="panel stack" aria-label="Starting weights">
        <h2>Starting weights</h2>
        <TermHelpRow keys={inputHelpKeys(fields)} />
        {weightHint && (
          <p className="hint" id={weightHintId}>
            {weightHint}
          </p>
        )}
        {fields.map((field) => {
          const preview = referencePreview(definition, form, field.lift);
          const key = inputFieldKey(field.lift);
          const hinted = weightHint !== null && field.kind === 'workingWeight';
          return (
            <div className="stack" key={field.lift} style={{ gap: 'var(--space-1-5)' }}>
              {field.kinds.length > 1 && (
                <SegmentedChoice
                  label={`${liftName(definition, field.lift)} input`}
                  options={field.kinds.map((kind) => ({ value: kind, label: inputKindLabel(kind) }))}
                  current={field.kind}
                  onPick={(kind) => change({ inputKinds: { ...form.inputKinds, [field.lift]: kind } })}
                />
              )}
              <label className="field">
                {field.label}
                <DecimalInput
                  placeholder={hinted ? `e.g. ${roundingText.barWeight}` : undefined}
                  {...fieldA11y(key, hinted ? weightHintId : undefined)}
                  value={form.inputValues[field.lift] ?? ''}
                  onChange={(event) =>
                    change({ inputValues: { ...typedForm.inputValues, [field.lift]: event.target.value } })
                  }
                />
              </label>
              <FieldProblem id={problemId(key)} problem={problemOf(key)} />
              {preview && <p className="hint">{preview}</p>}
            </div>
          );
        })}
      </section>
      {definition.options.length > 0 && (
        <section className="panel stack" aria-label="Options">
          <h2>Options</h2>
          {optionControls(definition, form.unit).map((control) =>
            control.kind === 'choice' ? (
              <div
                className="stack"
                key={control.key}
                style={{ gap: 'var(--space-1-5)' }}
                tabIndex={-1}
                {...fieldA11y(optionFieldKey(control.key))}
              >
                <span className="field">{control.label}</span>
                <SegmentedChoice
                  label={control.label}
                  options={control.choices}
                  current={form.options[control.key] ?? control.defaultValue}
                  stacked={control.choices.length > 3}
                  onPick={(value) => {
                    setFieldProblems([]);
                    setEditedForm(withOption(definition, typedForm, control.key, value, exercises));
                  }}
                />
                <FieldProblem
                  id={problemId(optionFieldKey(control.key))}
                  problem={problemOf(optionFieldKey(control.key))}
                />
              </div>
            ) : (
              <div className="stack" key={control.key} style={{ gap: 'var(--space-1-5)' }}>
                <label className="field">
                  {control.label}
                  <DecimalInput
                    lowest={control.min}
                    highest={control.max}
                    {...fieldA11y(optionFieldKey(control.key))}
                    value={form.optionText?.[control.key] ?? String(control.defaultValue)}
                    onChange={(event) =>
                      change({ optionText: { ...form.optionText, [control.key]: event.target.value } })
                    }
                  />
                </label>
                <FieldProblem
                  id={problemId(optionFieldKey(control.key))}
                  problem={problemOf(optionFieldKey(control.key))}
                />
              </div>
            ),
          )}
        </section>
      )}
      {selectLifts.length > 0 && (
        <section className="panel stack" aria-label="Exercises">
          <details className="disclosure">
            <summary>Change exercises</summary>
            <div className="stack">
              {selectLifts.map((lift) => (
                <div className="field" key={lift.key}>
                  <label htmlFor={`${idPrefix}-${lift.key}`}>{lift.name} exercise</label>
                  <select
                    id={`${idPrefix}-${lift.key}`}
                    value={form.bindings[lift.key] ?? NOT_TRACKED}
                    onChange={(event) =>
                      change({
                        bindings: {
                          ...form.bindings,
                          [lift.key]: event.target.value === NOT_TRACKED ? null : event.target.value,
                        },
                      })
                    }
                  >
                    <option value={NOT_TRACKED}>Not tracked</option>
                    {exercises.map((exercise) => (
                      <option key={exercise.id} value={exercise.id}>
                        {exercise.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </details>
        </section>
      )}
      <section className="panel stack" aria-label="Rounding">
        <h2>Rounding</h2>
        <label className="field">
          {roundingIncrementLabel(form.unit)}
          <DecimalInput
            {...fieldA11y('increment')}
            value={roundingText.increment}
            onChange={(event) => change({ roundingText: { ...roundingText, increment: event.target.value } })}
          />
        </label>
        <FieldProblem id={problemId('increment')} problem={problemOf('increment')} />
        <span className="field">Rounding direction</span>
        <SegmentedChoice
          label="Rounding direction"
          options={ROUNDING_MODES}
          current={form.rounding.mode}
          onPick={(mode) => change({ rounding: { ...form.rounding, mode } })}
        />
        <label className="field">
          {barWeightLabel(form.unit)}
          <DecimalInput
            {...fieldA11y('barWeight')}
            value={roundingText.barWeight}
            onChange={(event) => change({ roundingText: { ...roundingText, barWeight: event.target.value } })}
          />
        </label>
        <FieldProblem id={problemId('barWeight')} problem={problemOf('barWeight')} />
      </section>
      {fieldProblems.length > 0 && (
        <p className="problem" role="alert">
          {fieldProblems.length === 1 ? '1 field needs fixing.' : `${fieldProblems.length} fields need fixing.`}
        </p>
      )}
      {problems.length > 0 && (
        <div className="problem" role="alert">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}
      {offline && <p className="notice">{PROGRAM_OFFLINE_TEXT}</p>}
      <button className="button primary big" type="button" disabled={busy || offline} onClick={start}>
        Start following
      </button>
      {confirmingReplace && replacing !== null && (
        <ConfirmDialog
          title={`Replace ${replacing}?`}
          confirmLabel="Replace"
          busy={busy}
          busyLabel="Replacing…"
          onConfirm={() => void enroll(confirmingReplace)}
          onCancel={() => setConfirmingReplace(null)}
        >
          <p>You'll follow {name} instead. Your logged workouts stay in your history.</p>
        </ConfirmDialog>
      )}
    </main>
  );
}
