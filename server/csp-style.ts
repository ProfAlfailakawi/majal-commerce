import { createHash } from 'node:crypto';

/**
 * Main-app Content-Security-Policy. Script stays self-only. `<style>` elements are limited to self,
 * the font stylesheet host and the hash-pinned boot splash in index.html (placeholder below);
 * `style-src-attr` keeps 'unsafe-inline' only for style attributes (React `style={}` props).
 */
export const MAIN_CSP = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-elem 'self' https://fonts.googleapis.com__STYLE_HASHES__; style-src-attr 'unsafe-inline'; img-src 'self' data: https://images.unsplash.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://orbitq8.web.app; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

/** " 'sha256-…' 'sha256-…'" for every inline <style> block of the HTML shell ('' when there is none). */
export function inlineStyleHashSources(html: string): string {
  const out: string[] = [];
  for (const m of html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/gi)) {
    out.push(` 'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  }
  return out.join('');
}
