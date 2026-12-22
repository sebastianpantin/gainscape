import { type HtmlTagDescriptor, type Plugin } from 'vite';

const FIRST_SCREEN_FONTS = [
  /\/ibm-plex-mono-latin-400-normal-[^/]+\.woff2$/,
  /\/silkscreen-latin-400-normal-[^/]+\.woff2$/,
];

export function fontPreloadTags(files: readonly string[]): HtmlTagDescriptor[] {
  return FIRST_SCREEN_FONTS.map((font) => {
    const file = files.find((candidate) => font.test(candidate));
    if (!file) throw new Error(`The build has no font matching ${font.source}`);
    return {
      tag: 'link',
      attrs: { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: 'anonymous' },
      injectTo: 'head',
    };
  });
}

export function fontPreloadPlugin(): Plugin {
  return {
    name: 'gainscape-font-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (_html, { bundle }) => fontPreloadTags(Object.keys(bundle ?? {})),
    },
  };
}
