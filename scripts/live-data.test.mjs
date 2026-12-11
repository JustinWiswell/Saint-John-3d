import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteRoot, liveUrls } from '../src/live-data.js';

const loc = (href) => new URL(href);

test('live files come from the site first, then raw.githubusercontent.com', () => {
  const u = liveUrls('ships.json', loc('https://justinwiswell.github.io/Saint-John-3d/'));
  assert.equal(u[0], 'https://justinwiswell.github.io/Saint-John-3d/live/ships.json');
  assert.match(u[1], /^https:\/\/raw\.githubusercontent\.com\/.+\/live-data\/ships\.json$/);
});

test('a PR preview reads the main site live folder', () => {
  assert.equal(siteRoot(loc('https://justinwiswell.github.io/Saint-John-3d/pr-preview/pr-61/index.html?x=1')), 'https://justinwiswell.github.io/Saint-John-3d/');
  assert.equal(siteRoot(loc('https://justinwiswell.github.io/Saint-John-3d/index.html')), 'https://justinwiswell.github.io/Saint-John-3d/');
});
