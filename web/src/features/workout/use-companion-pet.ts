import type { DropSummary } from '@domain/types.ts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { companionPetStore } from '../../lib/collection/companion-pet-store.ts';
import { type CatalogItem, companionPet, heldBefore } from '../../lib/collection/item-rules.ts';
import { deviceStorage } from '../../lib/platform/keyed-store.ts';
import { ownedPetsQuery } from '../../lib/query/queries.ts';

const NO_DROPS: readonly DropSummary[] = [];

export function useCompanionPet(userId: string, unopenedDrops: readonly DropSummary[] = NO_DROPS): CatalogItem | null {
  const pets = useQuery(ownedPetsQuery(userId));
  const [chosenId] = useState(() => companionPetStore.read(deviceStorage(), userId));
  return pets.data ? companionPet(pets.data.items, heldBefore(pets.data.held, unopenedDrops), chosenId) : null;
}
