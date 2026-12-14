const origin = 'https://majal.web.app';

async function fetchText(path) {
  const response = await fetch(new URL(path, origin), { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}

async function verifyRelease() {
  const [readyText, versionText, stampText, html] = await Promise.all([
    fetchText('/api/ready'),
    fetchText('/api/version'),
    fetchText('/build-id.json'),
    fetchText('/'),
  ]);
  const ready = JSON.parse(readyText);
  if (ready.ready !== true || ready.phase !== 'READY') throw new Error('/api/ready is not READY');

  const version = JSON.parse(versionText);
  const stamp = JSON.parse(stampText);
  if (!version.build || version.build !== stamp.build) {
    throw new Error(`/api/version (${version.build || 'missing'}) does not match build-id.json (${stamp.build || 'missing'})`);
  }

  const refs = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/gi)]
    .map(match => match[1]);
  const assets = await Promise.all([...new Set(refs)].map(async ref => {
    const url = new URL(ref, origin);
    if (url.origin !== origin) throw new Error(`Unexpected external app asset: ${ref}`);
    const body = await fetchText(`${url.pathname}${url.search}`);
    return { ref, body, type: url.pathname.endsWith('.js') ? 'js' : 'css' };
  }));
  if (!assets.some(asset => asset.type === 'js') || !assets.some(asset => asset.type === 'css')) {
    throw new Error('The live app shell did not expose both JavaScript and CSS assets');
  }

  const stale = assets.find(asset => asset.body.includes('majal-ai-fab'));
  if (stale) throw new Error(`The live bundle still includes the removed floating assistant: ${stale.ref}`);

  console.log(`Live Majal release ${version.build} is ready; ${assets.length} loaded JS/CSS assets contain no removed assistant button.`);
}

const attempts = 6;
for (let attempt = 1; attempt <= attempts; attempt++) {
  try {
    await verifyRelease();
    process.exit(0);
  } catch (error) {
    console.error(`Live release check ${attempt}/${attempts}: ${error instanceof Error ? error.message : error}`);
    if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 10_000));
  }
}
process.exit(1);
