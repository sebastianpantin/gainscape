import { z } from 'npm:zod@4.6.5';
import { readAlone } from '../_shared/batch.ts';
import { sql } from '../_shared/db.ts';
import { diaryTitle, missingDiaryTasks } from '../_shared/domain/index.ts';
import { HttpError } from '../_shared/http.ts';
import { takeRateLimit } from '../_shared/rate-limit.ts';
import { serveAuthenticated } from '../_shared/serve-authenticated.ts';
import { parseOr422 } from '../_shared/session-payload.ts';
import { diaryFactsRead, insertTitleClaim, type TitleClaim, titleClaimRead } from '../_shared/stores/diaries.ts';
import { lockUser } from '../_shared/stores/sessions.ts';

const claimTitleSchema = z.object({ titleKey: z.string().max(60) }).strict();

type ClaimTitlePayload = z.infer<typeof claimTitleSchema>;

async function claimTitle(userId: string, { titleKey }: ClaimTitlePayload): Promise<TitleClaim> {
  const title = diaryTitle(titleKey);
  if (title === null) throw new HttpError(404, 'title_not_found');
  return await sql.begin(async (tx) => {
    await lockUser(tx, userId);
    const claimed = await readAlone(titleClaimRead(tx, userId, titleKey));
    if (claimed !== null) return claimed;

    await takeRateLimit(tx, 'diary_claim_hour', userId);
    const missing = missingDiaryTasks(title, await readAlone(diaryFactsRead(tx, userId)));
    if (missing.length > 0) {
      throw new HttpError(409, 'diary_tasks_not_done', { missing: missing.map((task) => task.text) });
    }
    return await insertTitleClaim(tx, userId, titleKey);
  });
}

serveAuthenticated((body) => parseOr422(claimTitleSchema, body), claimTitle);
