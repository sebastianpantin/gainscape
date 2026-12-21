import { describe, expect, it } from 'vitest';
import { fontPreloadTags } from '../../web/build/font-preload-plugin.ts';

const BUILT = [
  'assets/ibm-plex-mono-latin-ext-400-normal-B.woff2',
  'assets/ibm-plex-mono-latin-400-normal-A.woff2',
  'assets/silkscreen-latin-400-normal-C.woff2',
];

describe('font preloads', () => {
  it('preloads the body and heading fonts, so no line wraps anew when they arrive', () => {
    expect(fontPreloadTags(BUILT).map(({ attrs }) => attrs?.href)).toEqual([
      '/assets/ibm-plex-mono-latin-400-normal-A.woff2',
      '/assets/silkscreen-latin-400-normal-C.woff2',
    ]);
  });

  it('fails the build when a font file is gone', () => {
    expect(() => fontPreloadTags(BUILT.slice(0, 1))).toThrow('ibm-plex-mono-latin-400');
  });
});
