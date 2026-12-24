import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
// @ts-ignore -- إضافة بلا أنواع: تحقن بصمة البناء وتطبعها في dist/build-id.json و sw.js
import {buildStamp} from './scripts/build-stamp.mjs';

/**
 * Resolves __PUBLIC_ORIGIN__ in index.html.
 *
 * og:image has to be an absolute URL — most crawlers will not resolve a relative one
 * against the page — but the origin is only known per deployment. APP_URL already carries
 * it, so the build substitutes it here. With APP_URL unset the placeholder collapses to
 * an empty string, leaving a root-relative path: no broken literal in the markup, and
 * exactly the behaviour the file had before.
 */
function publicOriginPlugin() {
  const origin = (process.env.APP_URL || '')
    .trim()
    .replace(/\/+$/, '');
  return {
    name: 'majal-public-origin',
    transformIndexHtml(html: string, ctx: { bundle?: unknown }) {
      // The Docker build has no APP_URL (Cloud Run injects it at runtime), so a production
      // bundle keeps the placeholder and server.ts fills in the live origin per response.
      if (!origin && ctx.bundle) return html;
      return html.replaceAll('__PUBLIC_ORIGIN__', origin);
    },
  };
}

/* الافتتاحية أول ما يُرسم: ملفات التنسيق في <head> توقف أول رسم حتى تصل، فتبقى الشاشة بيضاء على الاتصال البطيء.
   تُنقل هنا إلى ما بعد العلامة <!-- /splash --> في index.html: المتصفح يرسم الافتتاحية من الصفحة نفسها فورًا،
   والتطبيق (وحدة مؤجّلة) ينتظر التنسيق كما كان، فلا يظهر شيء بلا تنسيق. */
function splashFirst() {
  const mark = '<!-- /splash -->';
  return {
    name: 'splash-first',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string) {
        if (html.split(mark).length !== 2) throw new Error(`index.html must hold ${mark} exactly once`);
        const links: string[] = [];
        const rest = html.replace(/[ \t]*<link rel="stylesheet"[^>]* href="\/(?:assets|fonts)\/[^>]*>\n?/g, tag => {
          links.push(tag.trim());
          return '';
        });
        return rest.replace(mark, () => [mark, ...links].join('\n    '));
      },
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), publicOriginPlugin(), buildStamp(), splashFirst()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify: file watching is disabled to prevent flickering during agent edits.
      // The HMR websocket port is pinned to a MAJAL-specific value (overridable via
      // VITE_HMR_PORT) so it never collides with a sibling Vite project — e.g. «مِراس»
      // on Vite's default 24678 — which would otherwise silently break live reload.
      hmr:
        process.env.DISABLE_HMR === 'true'
          ? false
          : { port: Number(process.env.VITE_HMR_PORT) || 24699 },
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
