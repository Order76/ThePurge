import test from 'node:test';
import assert from 'node:assert/strict';
import { cooldownLeft, mintErrorText, mintPlayLink, parsePlayButtonId, playButtonId, playReply } from '../src/services/playLinks.js';

test('play ids round-trip and reject junk', () => {
  assert.deepEqual(parsePlayButtonId(playButtonId('emerald-quest')), { slug: 'emerald-quest' });
  assert.equal(parsePlayButtonId('play:Bad Slug'), null);
  assert.equal(parsePlayButtonId('play:a:b'), null);
  assert.equal(parsePlayButtonId('rolebtn:x'), null);
});

test('cooldown allows one click per 3 seconds per user', () => {
  const map = new Map();
  assert.equal(cooldownLeft('u', 1000, map), 0);
  assert.equal(cooldownLeft('u', 2000, map), 2);
  assert.equal(cooldownLeft('v', 2000, map), 0);
  assert.equal(cooldownLeft('u', 4000, map), 0);
});

test('error codes become plain messages', () => {
  assert.match(mintErrorText('rate_limited', 42), /42 seconds/);
  assert.match(mintErrorText('not_available'), /no web build/);
  assert.match(mintErrorText('weird'), /did not answer/);
});

test('reply shows a link button and the open-by time', () => {
  const r = playReply({ url: 'https://phgames.us/p/abc', title: 'Emerald Quest', expiresAt: '2026-11-29T20:00:00Z', playWindowSeconds: 3600 });
  assert.match(r.content, /1 hour after you start/);
  assert.match(r.content, /<t:\d+:R>/);
  const btn = r.components[0].toJSON().components[0];
  assert.equal(btn.url, 'https://phgames.us/p/abc');
});

test('mint sends bearer + body and maps errors', async () => {
  let seen;
  const okFetch = async (url, opts) => { seen = { url, opts }; return { ok: true, json: async () => ({ ok: true, url: 'https://phgames.us/p/t', title: 'X', expiresAt: '2026-11-29T20:00:00Z', playWindowSeconds: 3600 }) }; };
  const r = await mintPlayLink({ slug: 'angry-bear', userId: '1', guildId: '2' }, { env: { PHG_PLAY_MINT_TOKEN: 'tkn' }, fetchImpl: okFetch });
  assert.equal(r.ok, true);
  assert.equal(seen.opts.headers.Authorization, 'Bearer tkn');
  assert.deepEqual(JSON.parse(seen.opts.body), { game: 'angry-bear', discordUserId: '1', guildId: '2' });
  const limited = async () => ({ ok: false, json: async () => ({ ok: false, error: 'rate_limited', retryAfter: 9 }) });
  assert.deepEqual(await mintPlayLink({ slug: 'a' }, { env: { PHG_PLAY_MINT_TOKEN: 't' }, fetchImpl: limited }), { ok: false, error: 'rate_limited', retryAfter: 9 });
  assert.equal((await mintPlayLink({ slug: 'a' }, { env: {} })).error, 'not_configured');
  const down = async () => { throw new Error('ECONNREFUSED'); };
  assert.equal((await mintPlayLink({ slug: 'a' }, { env: { PHG_PLAY_MINT_TOKEN: 't' }, fetchImpl: down })).error, 'server_error');
});
