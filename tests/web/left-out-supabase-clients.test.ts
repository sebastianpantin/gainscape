import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RealtimeClient, StorageClient } from '../../web/src/lib/platform/left-out-supabase-clients.ts';

const supabaseJs = readFileSync(
  join(import.meta.dirname, '../../node_modules/@supabase/supabase-js/dist/index.mjs'),
  'utf8',
);

function membersCalledOn(client: 'realtime' | 'storage'): string[] {
  const calls = supabaseJs.matchAll(new RegExp(`this\\.${client}\\.(\\w+)`, 'g'));
  return [...new Set([...calls].map((call) => call[1]))].sort();
}

describe('the Supabase clients left out of the web bundle', () => {
  it('answers every realtime call supabase-js makes, so a new supabase-js version cannot call a missing method', () => {
    expect(membersCalledOn('realtime')).toEqual([
      'channel',
      'getChannels',
      'removeAllChannels',
      'removeChannel',
      'setAuth',
    ]);
    expect(membersCalledOn('storage')).toEqual([]);
    for (const member of membersCalledOn('realtime')) expect(new RealtimeClient()).toHaveProperty(member);
  });

  it('accepts the auth token supabase-js hands to realtime on every sign-in and refresh', async () => {
    await expect(new RealtimeClient().setAuth()).resolves.toBeUndefined();
  });

  it('says why realtime channels and file storage do not work', () => {
    expect(() => new RealtimeClient().channel()).toThrow('left out of the web bundle');
    expect(() => new StorageClient().from()).toThrow('left out of the web bundle');
  });
});
