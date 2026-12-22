import { useState } from 'react';
import { ProgressBar } from '../../components/ProgressBar.tsx';
import { type TierCard } from '../../lib/diaries/diary-rules.ts';

interface TitleCardProps {
  card: TierCard;
  offline: boolean;
  primary: boolean;
  wearing: boolean;
  onClaim: () => Promise<string | null>;
  onWear: (titleKey: string | null) => void;
}

export function TitleCard({ card, offline, primary, wearing, onClaim, onWear }: TitleCardProps) {
  const [claiming, setClaiming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const claim = async () => {
    setClaiming(true);
    setProblem(null);
    setProblem(await onClaim());
    setClaiming(false);
  };

  return (
    <details className="disclosure" open={card.unfolded}>
      <summary>
        {card.title} <span className="muted tiny">{card.summary}</span>
      </summary>
      <div className="stack">
        <ul className="quest-list" aria-label={`${card.title} tasks`}>
          {card.tasks.map((task) => (
            <li key={task.text} className={task.done ? 'quest-step done' : 'quest-step'}>
              <span className="quest-mark">{task.done ? 'Done' : 'To do'}</span> {task.text}
              {task.progress && (
                <span className="stack quest-progress">
                  <ProgressBar
                    fraction={task.progress.fraction}
                    label={`${task.text} progress`}
                    valueText={task.progress.text}
                  />
                  <span className="muted tiny">{task.progress.text}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
        {card.status === 'claimable' && (
          <button
            className={primary ? 'button primary' : 'button'}
            type="button"
            aria-label={`Claim ${card.title}`}
            aria-busy={claiming}
            disabled={offline || claiming}
            onClick={() => void claim()}
          >
            {claiming ? 'Claiming…' : 'Claim title'}
          </button>
        )}
        {card.status === 'claimed' && (
          <button
            className="button"
            type="button"
            aria-label={card.worn ? `Take off ${card.title}` : `Wear ${card.title}`}
            disabled={offline || wearing}
            onClick={() => onWear(card.worn ? null : card.key)}
          >
            {card.worn ? 'Take off' : 'Wear title'}
          </button>
        )}
        {offline && card.status !== 'open' && <p className="muted tiny">Connect to change your title.</p>}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </details>
  );
}
