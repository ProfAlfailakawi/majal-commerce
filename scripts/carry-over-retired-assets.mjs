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
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const SITE = process.env.SITE_ORIGIN || 'https://majal.web.app'
const DIST = resolve(process.argv[2] || 'dist')
const ASSETS = join(DIST, 'assets')
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 14)
const MAX_FILES = 4000
// Bounded run time: one fetch may take at most FETCH_MS, the whole walk at most DEADLINE_MS.
// When the deadline passes the walk stops and keeps what it already fetched.
const FETCH_MS = 10_000
const DEADLINE_MS = Number(process.env.CARRY_OVER_DEADLINE_MS || 60_000)
const startedAt = Date.now()
const timeLeft = () => DEADLINE_MS - (Date.now() - startedAt)
const now = new Date()
const ASSET_RE = /assets\/[A-Za-z0-9._~-]+\.(?:js|mjs|css|woff2?|ttf|png|jpe?g|webp|avif|svg|gif|json|wasm)/g

// A plain asset file name: no folders, no `..`, nothing the live history could use to
// reach outside dist/assets.
export const isSafeAssetName = (name) =>
  typeof name === 'string' && name.length <= 200 && /^[A-Za-z0-9._~-]+$/.test(name) && !name.includes('..') && !name.startsWith('.')

// The resolved write path must stay inside dist/assets.
const insideAssets = (path) => resolve(path).startsWith(resolve(ASSETS) + sep)

async function get(path, asText = true) {
  const ms = Math.max(1, Math.min(FETCH_MS, timeLeft()))
  const res = await fetch(new URL(path, SITE), { headers: { 'user-agent': 'asset-carry-over' }, redirect: 'follow', signal: AbortSignal.timeout(ms) })
  if (!res.ok) return null
  return asText ? res.text() : Buffer.from(await res.arrayBuffer())
}

const namesIn = (text) => new Set([...String(text).matchAll(ASSET_RE)].map((m) => m[0].slice('assets/'.length)))

async function main() {
  if (!existsSync(ASSETS)) { console.log(`no ${ASSETS}; nothing to do`); return }
  const fresh = new Set(readdirSync(ASSETS))

  let history = {}
  try { history = JSON.parse((await get('/asset-history.json')) || '{}') || {} } catch { history = {} }
  if (typeof history !== 'object' || Array.isArray(history)) history = {}
  // The live history is input from the network: keep only safe names with a readable date.
  history = Object.fromEntries(Object.entries(history).filter(([name, at]) =>
    isSafeAssetName(name) && typeof at === 'string' && !Number.isNaN(new Date(at).getTime())))

  const html = await get('/')
  if (!html) { console.log('live site unreachable; deploying the new build as is'); return }

  // Walk the live graph. Only JS and CSS name other files.
  const live = new Map() // name -> Buffer
  const queue = [...namesIn(html), ...Object.keys(history)]
  const seen = new Set()
  let timedOut = false
  while (queue.length && seen.size < MAX_FILES) {
    if (timeLeft() <= 0) { timedOut = true; break }
    const name = queue.shift()
    if (!isSafeAssetName(name) || seen.has(name)) continue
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
    const target = join(ASSETS, name)
    if (!isSafeAssetName(name) || !insideAssets(target)) { dropped++; continue }
    writeFileSync(target, buf)
    kept[name] = retiredAt.toISOString()
    added++
  }
  writeFileSync(join(DIST, 'asset-history.json'), JSON.stringify(kept, null, 0) + '\n')
  if (timedOut) console.log(`::warning::asset carry-over stopped at its ${DEADLINE_MS / 1000}s deadline; kept what it had fetched`)
  console.log(`✓ kept ${added} retired asset(s) for up to ${KEEP_DAYS} days; dropped ${dropped} older than that; new build has ${fresh.size}`)
}

// Always exit 0: a carry-over problem must never block a deploy. Only when run directly,
// so a test can import isSafeAssetName without starting the walk.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
    .catch((err) => { console.log(`::warning::asset carry-over skipped: ${err?.message || err}`) })
    .finally(() => process.exit(0))
}
