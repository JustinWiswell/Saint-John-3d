// Start downloads early and hand them over later, so the phone fetches the next files while it is
// busy building the map instead of waiting until the map is done.

const early = new Map();

/** Begin downloading url now (once). */
export function prefetch(url, opts) {
  if (early.has(url)) return;
  const p = fetch(url, opts);
  p.catch(() => {}); // a failure is reported to whoever takes it, not as a stray error
  early.set(url, p);
}

/** The early download of url if one was started (each is handed out once), else a fresh fetch. */
export function fetchOnce(url, opts) {
  const p = early.get(url);
  if (p) { early.delete(url); return p; }
  return fetch(url, opts);
}
