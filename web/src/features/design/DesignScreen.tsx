import { GEAR_SLOTS, ITEM_TIERS, type ItemTier } from '@domain/crafting.ts';
import { type ReactNode, useId, useRef, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { NumberTextField } from '../../components/NumberTextField.tsx';
import { BUILD_TIERS, CHARACTER_POSES, type CharacterPose } from '../../components/character-sprites.ts';
import { CharacterFigure, GymScene, PressScene } from '../../components/PixelArt.tsx';
import { ProblemWithRetry } from '../../components/ScreenProblem.tsx';
import { ListSkeleton } from '../../components/ScreenSkeleton.tsx';
import { SegmentedChoice } from '../../components/SegmentedChoice.tsx';
import { Switch } from '../../components/Switch.tsx';
import { characterLabel, characterLook } from '../../lib/collection/character-rules.ts';
import { type EquippedGear } from '../../lib/collection/gear-rules.ts';
import { capitalized } from '../../lib/names.ts';
import { BADGE_COLOR_KEYS, type BadgeColor } from '../../lib/profile/profile-rules.ts';
import {
  EQUIPMENT_MIN_SKILL_LEVEL,
  EQUIPMENT_SKILL,
  PENNANT_QUEST_POINTS,
  SCENE_EQUIPMENT,
  SCENE_STAGE_MIN_TOTAL_LEVEL,
  SCENE_STAGES,
  type SceneEquipment,
  type SceneInput,
  sceneFor,
  sceneLabel,
} from '../../lib/progress/scene-rules.ts';
import { useToast } from '../../lib/ui/toast.ts';
import { DEFAULT_PLATE_SETTINGS, barbellPlates, barbellPlatesText } from '../../lib/workout/plate-rules.ts';
import { type DraftSet } from '../../offline/draft-format.ts';
import tokensCss from '../../styles/tokens.css?raw';
import { CardioEffortSelector } from '../workout/CardioEffortSelector.tsx';
import { SetRow } from '../workout/SetRow.tsx';
import { SampleShareCards } from './SampleShareCards.tsx';

const TOKEN_NAMES = [...tokensCss.matchAll(/(--[a-z0-9-]+):/g)].map((match) => match[1]);
const COLOR_TOKENS = TOKEN_NAMES.filter((name) => name.startsWith('--color-'));
const SPACE_TOKENS = TOKEN_NAMES.filter((name) => name.startsWith('--space-'));
const TYPE_TOKENS = TOKEN_NAMES.filter((name) => name.startsWith('--font-size-'));

const BAR_SETUP = { ...DEFAULT_PLATE_SETTINGS.kg, barFromProgram: false };

const SAMPLE_SETS: readonly DraftSet[] = [
  {
    id: 'design-set-1',
    weightKg: 100,
    reps: 5,
    isWarmup: false,
    effort: { type: 'level', level: 'hard' },
    done: true,
  },
  {
    id: 'design-set-2',
    weightKg: 100,
    reps: 5,
    isWarmup: false,
    effort: null,
    done: false,
  },
];

function sampleLoadout(tier: ItemTier): EquippedGear[] {
  return GEAR_SLOTS.map((slot) => ({
    slot,
    itemId: `design-${tier}-${slot}`,
    itemKey: `${tier}_${slot}`,
    name: `${capitalized(tier)} ${slot}`,
    tier,
  }));
}

interface SampleCharacterProps {
  slots: EquippedGear[];
  badge: BadgeColor;
  caption: string;
  pose?: CharacterPose;
}

function SampleCharacter({ slots, badge, caption, pose = 'idle' }: SampleCharacterProps) {
  return (
    <figure className="stack design-character">
      <CharacterFigure look={characterLook(slots, badge)} label={characterLabel(slots, pose)} pose={pose} />
      <figcaption className="muted tiny">{caption}</figcaption>
    </figure>
  );
}

function SampleCharacters() {
  return (
    <>
      <div className="row wrap">
        {BADGE_COLOR_KEYS.map((badge) => (
          <SampleCharacter key={badge} slots={[]} badge={badge} caption={`${capitalized(badge)}, no gear`} />
        ))}
      </div>
      <div className="row wrap">
        {GEAR_SLOTS.map((slot) => (
          <SampleCharacter
            key={slot}
            slots={sampleLoadout('forged').filter((gear) => gear.slot === slot)}
            badge="blue"
            caption={`Forged ${slot}`}
          />
        ))}
      </div>
      <div className="row wrap">
        {ITEM_TIERS.map((tier) => (
          <SampleCharacter key={tier} slots={sampleLoadout(tier)} badge="stone" caption={`Full ${tier}`} />
        ))}
      </div>
      <div className="row wrap">
        {BUILD_TIERS.flatMap((frame) =>
          BUILD_TIERS.map((arms) => (
            <figure key={`${frame}-${arms}`} className="stack design-character">
              <CharacterFigure
                look={{ ...characterLook(sampleLoadout('forged'), 'rust'), build: { arms, frame } }}
                label={`Character with ${arms} arms on a ${frame} frame`}
              />
              <figcaption className="muted tiny">{`${capitalized(arms)} arms, ${frame} frame`}</figcaption>
            </figure>
          )),
        )}
      </div>
      <div className="row wrap">
        {CHARACTER_POSES.flatMap((pose) => [
          <SampleCharacter key={pose} slots={[]} badge="green" caption={capitalized(pose)} pose={pose} />,
          <SampleCharacter
            key={`${pose}-dressed`}
            slots={sampleLoadout('titan')}
            badge="green"
            caption={`${capitalized(pose)}, full titan`}
            pose={pose}
          />,
        ])}
      </div>
      <div className="row wrap">
        {[[], sampleLoadout('titan')].map((slots) => (
          <figure key={slots.length} className="stack design-character">
            <PressScene
              look={characterLook(slots, 'green')}
              lifting
              clock={{ animationDuration: '5s', animationIterationCount: 'infinite' }}
              label={characterLabel(slots, 'lifting')}
            />
            <figcaption className="muted tiny">The wait after Finish</figcaption>
          </figure>
        ))}
      </div>
    </>
  );
}

const SAMPLE_SCENE_OTHER_HOURS = [6, 19, 23] as const;

function SampleScene({ input, caption }: { input: SceneInput; caption: string }) {
  const scene = sceneFor(input);
  return (
    <figure className="stack design-scene">
      <div className="training-scene">
        <GymScene scene={scene} label={sceneLabel(scene)} />
      </div>
      <figcaption className="muted tiny">{caption}</figcaption>
    </figure>
  );
}

const SAMPLE_SCENE_TODAY = '2026-11-18';
const SAMPLE_RECORD_DATES = ['2026-11-18', '2026-11-01', '2026-06-01'] as const;

function sampleSkillLevels(equipment: readonly SceneEquipment[]): Record<string, number> {
  return Object.fromEntries(equipment.map((piece) => [EQUIPMENT_SKILL[piece], EQUIPMENT_MIN_SKILL_LEVEL]));
}

function SampleScenes() {
  const fullest = {
    totalLevel: SCENE_STAGE_MIN_TOTAL_LEVEL.skyline,
    recordDates: SAMPLE_RECORD_DATES,
    questPoints: PENNANT_QUEST_POINTS[PENNANT_QUEST_POINTS.length - 1],
    streakWeeks: 12,
    diaryTiers: [4, 3, 2, 1],
    skillLevels: sampleSkillLevels(SCENE_EQUIPMENT),
    today: SAMPLE_SCENE_TODAY,
  };
  return (
    <>
      {SCENE_STAGES.map((stage, index) => (
        <SampleScene
          key={stage}
          input={{
            totalLevel: SCENE_STAGE_MIN_TOTAL_LEVEL[stage],
            recordDates: SAMPLE_RECORD_DATES.slice(SAMPLE_RECORD_DATES.length - index),
            questPoints: index * index,
            streakWeeks: index * 3,
            diaryTiers: [index, 0, 0, 0],
            skillLevels: sampleSkillLevels(SCENE_EQUIPMENT.slice(0, index * 2)),
            today: SAMPLE_SCENE_TODAY,
            hour: 12,
          }}
          caption={`${capitalized(stage)}, total level ${SCENE_STAGE_MIN_TOTAL_LEVEL[stage]}`}
        />
      ))}
      {SAMPLE_SCENE_OTHER_HOURS.map((hour) => (
        <SampleScene key={hour} input={{ ...fullest, hour }} caption={`Skyline at ${hour}:00`} />
      ))}
    </>
  );
}

function GallerySection({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section className="panel stack" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {children}
    </section>
  );
}

function TokenList({ names, sample }: { names: readonly string[]; sample: (name: string) => ReactNode }) {
  return (
    <ul className="stack exercise-list">
      {names.map((name) => (
        <li key={name} className="row">
          {sample(name)}
          <code>{name}</code>
        </li>
      ))}
    </ul>
  );
}

function SampleSetRows() {
  const [sets, setSets] = useState(SAMPLE_SETS);
  const menu = useRef<HTMLButtonElement>(null);
  const change = (id: string, changes: Partial<Omit<DraftSet, 'id'>>) =>
    setSets((current) => current.map((set) => (set.id === id ? { ...set, ...changes } : set)));
  return (
    <section className="panel stack exercise-card" aria-label="Sample exercise">
      <h2>Set row: Barbell Bench Press</h2>
      <ol className="set-list">
        {sets.map((set, index) => (
          <SetRow
            key={set.id}
            setNumber={index + 1}
            loadType="external"
            set={set}
            current={set.id === sets.find((candidate) => !candidate.done)?.id}
            preview={{ xp: 42, basis: set.done ? 'logged' : 'estimated', estimatedRirForXp: 2 }}
            record={null}
            drop={null}
            unit="kg"
            effortMode="level"
            markers={[]}
            barbell={{
              plates: barbellPlates(set.weightKg, BAR_SETUP, 'kg').plates,
              text: barbellPlatesText(set.weightKg, BAR_SETUP, 'kg'),
              setup: BAR_SETUP,
            }}
            last={{ weightKg: 97.5, reps: 5 }}
            backoff={null}
            onChange={(changes) => change(set.id, changes)}
            menuRef={menu}
            onRemove={() => undefined}
            onToggleDone={() => change(set.id, { done: !set.done })}
            focusDone={false}
            onDoneFocused={() => undefined}
          />
        ))}
      </ol>
    </section>
  );
}

export function DesignScreen() {
  const { showToast } = useToast();
  const [unit, setUnit] = useState<'kg' | 'lb'>('kg');
  const [reminders, setReminders] = useState(true);
  const [bodyweight, setBodyweight] = useState(80);
  const [gz, setGz] = useState(true);
  const [confirming, setConfirming] = useState(false);
  return (
    <main className="screen stack">
      <h1 className="title">Design</h1>
      <p className="muted">Development-only gallery of the tokens and shared controls in docs/design-system.md.</p>

      <GallerySection title="Colour tokens">
        <TokenList
          names={COLOR_TOKENS}
          sample={(name) => (
            <span className="line-chart-swatch" aria-hidden="true" style={{ background: `var(${name})` }} />
          )}
        />
      </GallerySection>

      <GallerySection title="Spacing">
        <TokenList
          names={SPACE_TOKENS}
          sample={(name) => (
            <span className="meter" aria-hidden="true" style={{ width: `calc(var(${name}) * 4)` }}>
              <span className="meter-fill" style={{ width: '100%' }} />
            </span>
          )}
        />
      </GallerySection>

      <GallerySection title="Type scale">
        <TokenList
          names={TYPE_TOKENS}
          sample={(name) => (
            <span className="pixel" style={{ fontSize: `var(${name})` }}>
              Aa
            </span>
          )}
        />
      </GallerySection>

      <GallerySection title="Buttons">
        <div className="row wrap">
          <button type="button" className="button primary">
            Primary
          </button>
          <button type="button" className="button">
            Default
          </button>
          <button type="button" className="button danger">
            Danger
          </button>
          <button type="button" className="button outline">
            Outline
          </button>
          <button type="button" className="button dashed">
            Dashed
          </button>
          <button type="button" className="button link">
            Link
          </button>
          <button type="button" className="button icon" aria-label="Add">
            +
          </button>
          <button type="button" className="button" disabled>
            Disabled
          </button>
        </div>
        <button type="button" className="button primary big">
          Primary big
        </button>
        <div className="row wrap">
          <button
            type="button"
            className="button toggle gz-button"
            aria-pressed={gz}
            aria-label={gz ? 'Remove your gz' : 'Congratulate (gz)'}
            onClick={() => setGz(!gz)}
          >
            <span className="pixel">gz</span>
            <span className="tiny">3</span>
          </button>
          <button
            type="button"
            className="button toggle gz-button"
            aria-pressed={false}
            aria-label="Congratulate a friend"
          >
            <span className="pixel">gz</span>
            <span className="tiny">0</span>
          </button>
        </div>
        <CardioEffortSelector selected={{ type: 'cardio', level: 'moderate' }} onSelect={() => undefined} />
      </GallerySection>

      <GallerySection title="Choices and fields">
        <SegmentedChoice
          label="Units"
          options={[
            { value: 'kg', label: 'Kilograms' },
            { value: 'lb', label: 'Pounds' },
          ]}
          current={unit}
          onPick={setUnit}
        />
        <Switch
          label="Rest reminders"
          hint="Buzz when the rest timer ends."
          checked={reminders}
          onChange={setReminders}
        />
        <label className="field">
          <NumberTextField
            label="Bodyweight (kg)"
            value={bodyweight}
            lowest={20}
            highest={400}
            onCommit={setBodyweight}
          />
        </label>
      </GallerySection>

      <SampleSetRows />

      <GallerySection title="Character">
        <SampleCharacters />
      </GallerySection>

      <GallerySection title="Gym scene">
        <SampleScenes />
      </GallerySection>

      <GallerySection title="Share card">
        <SampleShareCards />
      </GallerySection>

      <GallerySection title="Chips and tags">
        <div className="row wrap">
          <span className="stalled-tag">Stalled</span>
          <span className="history-record-badge">PR</span>
          <span className="streak-badge">3 week streak</span>
          <span className="warmup-badge">W</span>
        </div>
      </GallerySection>

      <GallerySection title="Screen states">
        <ListSkeleton panels={1} />
        <ProblemWithRetry problem="Could not load this. Check your connection." onRetry={() => undefined} />
        <EmptyState text="No workouts yet." startLabel="Start a workout" />
      </GallerySection>

      <GallerySection title="Feedback">
        <p className="toast">Saved on this device.</p>
        <div className="row wrap">
          <button
            type="button"
            className="button"
            onClick={() => showToast('Set removed', { label: 'Undo', onAct: () => undefined })}
          >
            Show toast
          </button>
          <button type="button" className="button" onClick={() => setConfirming(true)}>
            Open confirm dialog
          </button>
        </div>
      </GallerySection>

      {confirming && (
        <ConfirmDialog
          title="Delete this workout?"
          confirmLabel="Delete"
          danger
          onConfirm={() => setConfirming(false)}
          onCancel={() => setConfirming(false)}
        >
          <p>This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </main>
  );
}
