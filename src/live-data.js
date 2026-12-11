// Where the app finds the data that GitHub Actions refreshes every 15 minutes (live ships, tides,
// and a copy of the harbour AIS): first on the map's own site (live/ on GitHub Pages, written by
// .github/workflows/live-ships.yml), then the older live-data branch on raw.githubusercontent.com.
// The own-site copy comes first because strict work networks can refuse outside sites (Justin's
// work phones showed "unauthorized download" for the raw.githubusercontent.com files).

const RAW = 'https://raw.githubusercontent.com/JustinWiswell/Saint-John-3d/live-data/';

/** The site's top folder, also from a PR preview (…/pr-preview/pr-N/). */
export function siteRoot(loc = globalThis.location) {
  if (!loc?.href) return null;
  const path = loc.pathname.replace(/pr-preview\/pr-\d+\/.*$/, '').replace(/[^/]*$/, '');
  return new URL(path, loc.href).href;
}

/** URLs to try in order for a live file such as 'ships.json'. */
export function liveUrls(name, loc) {
  const root = siteRoot(loc);
  return [...(root ? [`${root}live/${name}`] : []), RAW + name];
}

/** The first of the URLs that answers with JSON, or null. */
export async function fetchFirst(urls, opts = {}, timeout = 8000) {
  for (const u of urls) {
    try {
      const res = await fetch(u, { cache: 'no-cache', ...opts, signal: AbortSignal.timeout(timeout) });
      if (res.ok) return await res.json();
    } catch { /* try the next one */ }
  }
  return null;
}
