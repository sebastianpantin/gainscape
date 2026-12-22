import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { preconnectTags } from '../../web/build/preconnect-plugin.ts';
import { ScreenSkeleton } from '../../web/src/components/ScreenSkeleton.tsx';

const indexHtml = readFileSync(join(import.meta.dirname, '../../web/index.html'), 'utf8');

describe('the page before any script runs', () => {
  it('shows the same skeleton App renders while the session loads, so the swap to React moves nothing', () => {
    const shipped = /<div id="root">([\s\S]*)<\/div>\s*<script/.exec(indexHtml)?.[1] ?? '';
    const oneLine = shipped.replace(/\s*\n\s*/g, '');
    expect(oneLine).toBe(renderToStaticMarkup(createElement(ScreenSkeleton, { panels: 1 })));
  });

  it('opens the connection to a hosted Supabase while the scripts download', () => {
    expect(preconnectTags('https://project.supabase.co')).toEqual([
      {
        tag: 'link',
        attrs: { rel: 'preconnect', href: 'https://project.supabase.co', crossorigin: 'anonymous' },
        injectTo: 'head-prepend',
      },
    ]);
  });

  it('adds no preconnect when the API is served from the page origin', () => {
    expect(preconnectTags(undefined)).toEqual([]);
  });
});
