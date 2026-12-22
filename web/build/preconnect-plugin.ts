import { type HtmlTagDescriptor, type Plugin } from 'vite';

export function preconnectTags(supabaseUrl: string | undefined): HtmlTagDescriptor[] {
  if (!supabaseUrl) return [];
  const href = new URL(supabaseUrl).origin;
  return [{ tag: 'link', attrs: { rel: 'preconnect', href, crossorigin: 'anonymous' }, injectTo: 'head-prepend' }];
}

export function preconnectPlugin(): Plugin {
  let supabaseUrl: string | undefined;
  return {
    name: 'gainscape-preconnect',
    configResolved(config) {
      supabaseUrl = config.env.VITE_SUPABASE_URL;
    },
    transformIndexHtml: () => preconnectTags(supabaseUrl),
  };
}
