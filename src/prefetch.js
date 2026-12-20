// Start downloads early and hand them over later, so the phone fetches the next files while it is
// busy building the map instead of waiting until the map is done.
//
// The map's data files (data/*.json) are also kept on the phone between visits. Each deploy
// writes data/version.json: a short fingerprint of every data file. On a visit the app fetches
// only that small file; any data file whose fingerprint matches the copy on the phone is read
// from the phone, and only the ones that changed are downloaded again (then stored). Without
// storage (private browsing, an old phone) or without the fingerprint file, everything simply
// comes from the network as before. Live data (ships, tides, AIS, projects) is never kept.

const early = new Map();
const STORE = 'sj-data-v1';
let versions = null;

function dataName(url) {
  const m = /\/data\/([\w.-]+\.json)(\?|$)/.exec(url);
  return m ? m[1] : null;
}

/** The fingerprints of this site's data files (fetched once, fresh every visit). */
function loadVersions() {
  if (!versions) {
    const url = `${import.meta.env.BASE_URL}data/version.json`;
    versions = fetch(url, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.files || null)
      .catch(() => null);
  }
  return versions;
}

/** Split data only when all requested parts are advertised by the current manifest. */
export async function hasPublishedData(urls){
 const files=await loadVersions();
 return !!files&&urls.every(url=>Object.hasOwn(files,dataName(url)));
}

/** url from the phone's copy if it is current, else downloaded (and the copy refreshed). */
async function fetchData(url, opts) {
  const name = dataName(url);
  const store = typeof caches !== 'undefined' && name ? await caches.open(STORE).catch(() => null) : null;
  const want = store ? (await loadVersions())?.[name] : null;
  if (!want) return fetch(url, opts);
  const key = new URL(url, location.href).href;
  try {
    const kept = await store.match(key);
    if (kept && kept.headers.get('x-data-version') === want) return kept;
  } catch { /* fall through to the network */ }
  const res = await fetch(url, opts);
  if (res.ok) {
    try {
      const body = await res.clone().blob();
      const headers = new Headers({ 'content-type': 'application/json', 'content-length': String(body.size), 'x-data-version': want });
      store.put(key, new Response(body, { headers })).catch(() => {});
    } catch { /* the phone is out of room: fine, just not kept */ }
  }
  return res;
}

/** Was url read from the phone's copy? (For the loading screen.) */
export function fromPhone(res) {
  return !!res?.headers?.get('x-data-version');
}

/** Begin downloading url now (once). */
export function prefetch(url, opts) {
  if (early.has(url)) return;
  const p = fetchData(url, opts);
  p.catch(() => {}); // a failure is reported to whoever takes it, not as a stray error
  early.set(url, p);
}

/** The early download of url if one was started (each is handed out once), else a fresh fetch. */
export function fetchOnce(url, opts) {
  const p = early.get(url);
  if (p) { early.delete(url); return p; }
  return fetchData(url, opts);
}

/** Drop kept copies from other preview builds of the site (each PR preview has its own). */
export async function tidyStore() {
  if (typeof caches === 'undefined') return;
  try {
    const store = await caches.open(STORE);
    const here = new URL(import.meta.env.BASE_URL, location.href).href;
    for (const req of await store.keys()) {
      const u = req.url;
      // keep the main site's and this build's copies
      if (u.startsWith(here) || !/\/pr-preview\//.test(u)) continue;
      await store.delete(req);
    }
  } catch { /* nothing kept */ }
}
