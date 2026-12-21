import { useQuery } from '@tanstack/react-query';
import { memo } from 'react';
import { CharacterFigure, ItemIcon } from '../../components/PixelArt.tsx';
import { characterLabel, characterLook } from '../../lib/collection/character-rules.ts';
import { colorFor } from '../../lib/collection/item-rules.ts';
import { useStanding } from '../../lib/progress/standing.ts';
import { skillLevelsByKey } from '../../lib/progress/standing-rules.ts';
import { loadoutQuery, profileQuery } from '../../lib/query/queries.ts';
import { LIFTER_POSES, type LifterMoment } from './rest-lifter-rules.ts';
import { useCompanionPet } from './use-companion-pet.ts';

const LIFTER_SIZE = 48;
const PET_SIZE = 20;

interface RestLifterProps {
  userId: string;
  moment: LifterMoment;
}

export const RestLifter = memo(function RestLifter({ userId, moment }: RestLifterProps) {
  const standing = useStanding(userId);
  const loadout = useQuery(loadoutQuery(userId));
  const badgeColor = useQuery(profileQuery(userId)).data?.loaded.badgeColor;
  const pet = useCompanionPet(userId);
  if (badgeColor === undefined || loadout.isPending || standing.status === 'loading') return null;
  const slots = loadout.data?.slots ?? [];
  const skillLevels = standing.status === 'ready' ? skillLevelsByKey(standing.standing.skills) : null;
  const pose = LIFTER_POSES[moment];
  return (
    <span className={`rest-lifter ${moment}`} aria-hidden="true">
      <CharacterFigure
        look={characterLook(slots, badgeColor, skillLevels)}
        label={characterLabel(slots, pose)}
        pose={pose}
        size={LIFTER_SIZE}
      />
      {pet && (
        <span className="pet-companion-art">
          <ItemIcon kind={pet.icon} color={colorFor(pet)} size={PET_SIZE} />
        </span>
      )}
    </span>
  );
});
