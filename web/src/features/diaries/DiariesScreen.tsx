import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ScreenProblem } from '../../components/ScreenProblem.tsx';
import { ScreenSkeleton } from '../../components/ScreenSkeleton.tsx';
import { claimTitle } from '../../lib/diaries/diaries.ts';
import { claimTitleProblemText, diaryPages, type TierCard } from '../../lib/diaries/diary-rules.ts';
import { useIsOffline } from '../../lib/platform/use-online.ts';
import { type Profile, updatePublicProfile } from '../../lib/profile/profile.ts';
import { diaryClaimsQuery, diaryFactsQuery } from '../../lib/query/queries.ts';
import { loadedState } from '../../lib/query/query-state-rules.ts';
import { wrote } from '../../lib/query/writes.ts';
import { useToast } from '../../lib/ui/toast.ts';
import { cacheFirstNotice } from '../../offline/cache-first.ts';
import { OFFLINE_DIARIES_NOTICE } from '../../offline/diaries-cache.ts';
import { useOptimisticProfileSave } from '../profile/use-optimistic-profile-save.ts';
import { useProfile } from '../profile/use-profile.ts';
import { BackToSkills } from '../skills/BackToSkills.tsx';
import { TitleCard } from './TitleCard.tsx';

interface DiariesScreenProps {
  userId: string;
}

export function DiariesScreen({ userId }: DiariesScreenProps) {
  const facts = useQuery(diaryFactsQuery(userId));
  const claims = useQuery(diaryClaimsQuery(userId));
  const { state: profileState, refresh: refreshProfile } = useProfile(userId);

  const factsState = loadedState(facts.data, facts.error);
  const claimsState = loadedState(claims.data, claims.error);
  const failed = [factsState, claimsState, profileState].find((state) => state.status === 'failed');
  if (failed) {
    return (
      <ScreenProblem
        heading={<h1 className="title">Diaries</h1>}
        problem={failed.problem}
        onRetry={() => Promise.all([facts.refetch(), claims.refetch(), refreshProfile()])}
      />
    );
  }
  if (factsState.status !== 'ready' || claimsState.status !== 'ready' || profileState.status !== 'ready')
    return <ScreenSkeleton title="Diaries" />;

  return (
    <LoadedDiaries
      userId={userId}
      facts={factsState.data.loaded}
      claimedKeys={claimsState.data.loaded}
      profile={profileState.profile}
      notice={
        cacheFirstNotice(factsState.data, OFFLINE_DIARIES_NOTICE) ??
        cacheFirstNotice(claimsState.data, OFFLINE_DIARIES_NOTICE)
      }
    />
  );
}

interface LoadedDiariesProps {
  userId: string;
  facts: Parameters<typeof diaryPages>[0];
  claimedKeys: readonly string[];
  profile: Profile;
  notice: string | null;
}

function LoadedDiaries({ userId, facts, claimedKeys, profile, notice }: LoadedDiariesProps) {
  const { replace } = useProfile(userId);
  const queryClient = useQueryClient();
  const offline = useIsOffline();
  const { showToast } = useToast();
  const title = useOptimisticProfileSave<'titleKey'>(userId, profile, replace, (changes) =>
    updatePublicProfile(userId, changes),
  );

  const diaries = diaryPages(facts, claimedKeys, profile.titleKey);
  const firstClaimable = diaries.flatMap((diary) => diary.tiers).find((card) => card.status === 'claimable');

  const claim = async (card: TierCard): Promise<string | null> => {
    const outcome = await claimTitle(userId, card.key);
    if (outcome.kind === 'ok') {
      showToast(`Claimed ${card.title}`);
      await wrote(queryClient, { change: 'title-claimed' });
      return null;
    }
    if (outcome.kind === 'http_error') void queryClient.invalidateQueries({ queryKey: ['diaries', userId] });
    return claimTitleProblemText(outcome);
  };

  return (
    <main className="screen stack">
      <BackToSkills />
      <h1 className="title">Diaries</h1>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <p className="muted">
        Finish every task in a tier to claim its title. Friends see the title you wear, and each diary you start gets a
        book on your gym shelf that grows with every title.
      </p>
      {!facts.bodyweightKnown && (
        <p className="notice">
          <span>
            Some tasks are measured against your bodyweight.{' '}
            <Link className="tap-link" to="/profile/edit">
              Set your bodyweight
            </Link>
          </span>
        </p>
      )}
      {title.problem && (
        <p className="problem" role="alert">
          {title.problem}
        </p>
      )}
      {diaries.map((diary) => (
        <section className="panel stack" key={diary.key} aria-labelledby={`diary-${diary.key}`}>
          <div className="row spread">
            <h2 id={`diary-${diary.key}`}>{diary.name}</h2>
            <span className="muted tiny">{diary.claimedText}</span>
          </div>
          <p className="muted">{diary.description}</p>
          {diary.tiers.map((card) => (
            <TitleCard
              key={card.key}
              card={card}
              offline={offline}
              primary={card.key === firstClaimable?.key}
              wearing={title.pending}
              onClaim={() => claim(card)}
              onWear={(titleKey) => void title.save({ titleKey })}
            />
          ))}
        </section>
      ))}
      <p className="muted tiny">Every workout counts, also the ones from before. A claimed title is yours to keep.</p>
    </main>
  );
}
