import { type ReactNode, useState } from 'react';
import { type UnitPref } from '../../lib/profile/profile.ts';
import { RATE_LIMITED_CODE } from '../../lib/platform/rate-limit.ts';
import { type FinishStatus } from '../../offline/finish-retries.ts';
import { BodyweightPrompt } from './BodyweightPrompt.tsx';
import { DiscardWorkoutDialog } from './DiscardWorkoutDialog.tsx';
import { finishProblemSeen, savingStage } from './saving-drumroll-rules.ts';
import { SavingDrumroll, type SavingDrumrollFacts } from './SavingDrumroll.tsx';
import {
  FINISH_HOLD_TEXT,
  finishSyncDelayMs,
  rejectionText,
  stalledSyncText,
  syncProblemText,
} from './workout-rules.ts';

const SENDING_TEXT = 'Sending your workout…';

interface SavingWorkoutViewProps {
  deviceNotices: ReactNode;
  finishStatus: FinishStatus;
  holding: boolean;
  windowMs: number;
  finishedAt: string;
  drumroll: SavingDrumrollFacts;
  offline: boolean;
  unit: UnitPref;
  onSaveNow: () => void;
  onRetryNow: () => void;
  onBackToEditing: () => void;
  onSaveBodyweight: (bodyweightKg: number) => Promise<void>;
  onDiscard: () => void;
}

export function SavingWorkoutView({
  deviceNotices,
  finishStatus,
  holding,
  windowMs,
  finishedAt,
  drumroll,
  offline,
  unit,
  onSaveNow,
  onRetryNow,
  onBackToEditing,
  onSaveBodyweight,
  onDiscard,
}: SavingWorkoutViewProps) {
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const finishChoices = (
    <>
      <button className="button primary" type="button" onClick={onSaveNow}>
        Save now
      </button>
      <button className="button" type="button" onClick={onBackToEditing}>
        Keep training
      </button>
    </>
  );
  const [leftAtStartMs] = useState(() => finishSyncDelayMs(Date.parse(finishedAt), Date.now(), windowMs));
  const [offlineAtStart] = useState(offline);
  const [problemSeen, setProblemSeen] = useState(false);
  if (!problemSeen && finishProblemSeen(finishStatus)) setProblemSeen(true);
  const stage = savingStage({ leftAtStartMs, offlineAtStart, problemSeen, holding, status: finishStatus });
  return (
    <main className="screen stack">
      <h1 className="title">Saving workout…</h1>
      {deviceNotices}
      {stage !== 'plain' && (
        <SavingDrumroll
          {...drumroll}
          unit={unit}
          lifting={stage === 'lifting'}
          windowMs={windowMs}
          elapsedAtStartMs={windowMs - leftAtStartMs}
        >
          <p role="status">{holding ? FINISH_HOLD_TEXT : SENDING_TEXT}</p>
          {holding && finishChoices}
        </SavingDrumroll>
      )}
      {stage === 'plain' && holding && (
        <div className="panel stack">
          <p role="status">{FINISH_HOLD_TEXT}</p>
          {finishChoices}
        </div>
      )}
      {stage === 'plain' && !holding && finishStatus.kind === 'syncing' && (
        <div className="panel stack" role="status">
          <p>
            {finishStatus.lastProblem
              ? syncProblemText(finishStatus.lastProblem, finishStatus.waitMs, offline)
              : SENDING_TEXT}
          </p>
          {finishStatus.lastProblem && finishStatus.lastProblem !== RATE_LIMITED_CODE && (
            <button className="button" type="button" onClick={onRetryNow}>
              Retry now
            </button>
          )}
          {finishStatus.lastProblem && (
            <button className="button" type="button" onClick={onBackToEditing}>
              Back to editing
            </button>
          )}
        </div>
      )}
      {finishStatus.kind === 'stalled' && (
        <div className="panel stack">
          <p className="problem" role="alert">
            {stalledSyncText(finishStatus.reason)}
          </p>
          <button className="button" type="button" onClick={onRetryNow}>
            Retry now
          </button>
          <button className="button" type="button" onClick={onBackToEditing}>
            Back to editing
          </button>
        </div>
      )}
      {finishStatus.kind === 'rejected' && finishStatus.reason === 'bodyweight_required' && (
        <BodyweightPrompt unit={unit} onSave={onSaveBodyweight} />
      )}
      {finishStatus.kind === 'rejected' && finishStatus.reason !== 'bodyweight_required' && (
        <div className="panel stack">
          <p className="problem" role="alert">
            {rejectionText(finishStatus.reason)}
          </p>
          <button className="button" type="button" onClick={onBackToEditing}>
            Back to editing
          </button>
          <button className="button danger" type="button" onClick={() => setConfirmingDiscard(true)}>
            Discard workout
          </button>
        </div>
      )}
      {confirmingDiscard && <DiscardWorkoutDialog onConfirm={onDiscard} onCancel={() => setConfirmingDiscard(false)} />}
    </main>
  );
}
