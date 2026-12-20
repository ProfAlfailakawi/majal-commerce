import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

/** sha256 of the stylesheet glisse 1.0.2 (pinned exactly) injects as a <style> element at runtime. */
export const GLISSE_STYLE_HASH_FALLBACK = '9h0zxJiSjbsS33wVgpDrcjwVyLhYtXCdtuM9dWUDswI=';

/** " 'sha256-…'" for glisse's runtime stylesheet, read from the installed package so a bump cannot silently break it. */
export function glisseStyleHashSource(root = process.cwd()): string {
  try {
    const src = readFileSync(join(root, 'node_modules/glisse/dist/index.js'), 'utf8');
    const m = /var styles_default = ("(?:[^"\\]|\\.)*");/.exec(src);
    if (m) return ` 'sha256-${createHash('sha256').update(JSON.parse(m[1]) as string, 'utf8').digest('base64')}'`;
  } catch { /* fall through to the pinned value */ }
  return ` 'sha256-${GLISSE_STYLE_HASH_FALLBACK}'`;
}
