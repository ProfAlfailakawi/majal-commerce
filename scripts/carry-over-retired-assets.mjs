#!/usr/bin/env node
/**
 * Keep the previous builds' hashed files in /assets/ for 14 days after they retire.
 * (Same mechanism as Dr.Ahmad's scripts/carry-over-retired-assets.mjs.)
 *
 * Why: each Cloud Run revision serves only the files of its own build. A tab opened
 * before a deploy still holds the old index.html; when it lazy-loads a chunk (or a
 * crawler fetches the page, then its /assets/index-*.js minutes later) the old hashed
 * file is gone, the server answers 404, and the page goes white.
 *
 * How (runs in the Dockerfile right after `npm run build`, so both the GitHub deploy
 * workflow and scripts/deploy-cloud-run.sh get it):
 *   1. Read the live /asset-history.json ({file: retiredAtISO}) from the site.
 *   2. Walk the live asset graph: index.html → every /assets/ file it names →
 *      every /assets/ file those name (Vite chunks name each other).
 *   3. Every live file missing from the new dist/assets is downloaded into it,
 *      unless it retired more than KEEP_DAYS ago.
 *   4. Write dist/asset-history.json for the next deploy.
 *
 * It never overwrites a file of the new build and never fails the deploy: any
 * network error leaves the new build exactly as it was.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SITE = process.env.SITE_ORIGIN || 'https://majal.web.app'
const DIST = resolve(process.argv[2] || 'dist')
const ASSETS = join(DIST, 'assets')
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 14)
const MAX_FILES = 4000
const now = new Date()
const ASSET_RE = /assets\/[A-Za-z0-9._~-]+\.(?:js|mjs|css|woff2?|ttf|png|jpe?g|webp|avif|svg|gif|json|wasm)/g

async function get(path, asText = true) {
  const res = await fetch(new URL(path, SITE), { headers: { 'user-agent': 'asset-carry-over' }, redirect: 'follow' })
  if (!res.ok) return null
  return asText ? res.text() : Buffer.from(await res.arrayBuffer())
}

const namesIn = (text) => new Set([...String(text).matchAll(ASSET_RE)].map((m) => m[0].slice('assets/'.length)))

async function main() {
  if (!existsSync(ASSETS)) { console.log(`no ${ASSETS}; nothing to do`); return }
  const fresh = new Set(readdirSync(ASSETS))

  let history = {}
  try { history = JSON.parse((await get('/asset-history.json')) || '{}') || {} } catch { history = {} }

  const html = await get('/')
  if (!html) { console.log('live site unreachable; deploying the new build as is'); return }

  // Walk the live graph. Only JS and CSS name other files.
  const live = new Map() // name -> Buffer
  const queue = [...namesIn(html), ...Object.keys(history)]
  const seen = new Set()
  while (queue.length && seen.size < MAX_FILES) {
    const name = queue.shift()
    if (seen.has(name)) continue
    seen.add(name)
    if (fresh.has(name)) continue // the new build already has it
    const buf = await get(`/assets/${name}`, false).catch(() => null)
    if (!buf) continue
    live.set(name, buf)
    if (/\.(m?js|css)$/.test(name)) for (const n of namesIn(buf.toString('utf8'))) if (!seen.has(n)) queue.push(n)
  }

  const kept = {}
  let added = 0, dropped = 0
  mkdirSync(ASSETS, { recursive: true })
  for (const [name, buf] of live) {
    const retiredAt = history[name] ? new Date(history[name]) : now
    const ageDays = (now - retiredAt) / 86_400_000
    if (!(ageDays <= KEEP_DAYS)) { dropped++; continue }
    writeFileSync(join(ASSETS, name), buf)
    kept[name] = retiredAt.toISOString()
    added++
  }
  writeFileSync(join(DIST, 'asset-history.json'), JSON.stringify(kept, null, 0) + '\n')
  console.log(`✓ kept ${added} retired asset(s) for up to ${KEEP_DAYS} days; dropped ${dropped} older than that; new build has ${fresh.size}`)
}

main().catch((err) => {
  console.log(`::warning::asset carry-over skipped: ${err?.message || err}`)
})
