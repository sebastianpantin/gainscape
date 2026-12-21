import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Exercise } from '../../lib/exercises/catalog-rules.ts';
import type { SessionDetail } from '../../lib/history/history-rules.ts';
import { itemCatalogQuery, skillsQuery, standingQuery } from '../../lib/query/queries.ts';
import { finishOutcomeCovers, hasUnopenedFinishLoot } from '../../offline/finish-outcome.ts';
import { ShareCardPanel } from './ShareCardPanel.tsx';

interface PastShareCardProps {
  userId: string;
  session: SessionDetail;
  exercises: readonly Exercise[];
}

function PastSharePanel({ userId, session, exercises }: PastShareCardProps) {
  const skills = useQuery(skillsQuery);
  const standing = useQuery(standingQuery(userId));
  const items = useQuery(itemCatalogQuery(userId));
  const [lootWaiting] = useState(() => finishOutcomeCovers(userId, session.id) && hasUnopenedFinishLoot(userId));
  const { summary, startedAt, endedAt } = session;

  return (
    <ShareCardPanel
      settled={!skills.isLoading && !standing.isLoading && !items.isLoading}
      lootWaiting={lootWaiting}
      focusOnOpen
      userId={userId}
      summary={{ xpBySkill: summary.xpBySkill, levelUps: summary.levelUps, prs: summary.prs, startedAt, endedAt }}
      drops={summary.drops ?? []}
      items={items.data?.loaded.items ?? []}
      skills={skills.data ?? []}
      exercises={exercises}
      standing={standing.data?.loaded ?? null}
    />
  );
}

export function PastShareCard(props: PastShareCardProps) {
  const [open, setOpen] = useState(false);
  if (open) return <PastSharePanel {...props} />;
  return (
    <button type="button" className="button" onClick={() => setOpen(true)}>
      Share this workout
    </button>
  );
}
