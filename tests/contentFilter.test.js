import test from 'node:test';
import assert from 'node:assert/strict';
import { checkContent, normalize, timeoutFor, describeSeconds, TIMEOUT_LADDER } from '../src/services/contentFilter.js';

const tier = (t) => checkContent(t)?.tier ?? 0;

test('clean chat passes, mild PG-13 words are allowed', () => {
  for (const t of ['hello friend', 'damn it', 'hell yeah', 'oh crap', 'that is shit', 'what the heck', 'nice ass-ets lol']) assert.equal(tier(t), 0, t);
});

test('innocent words that contain bad ones are not caught', () => {
  for (const t of ['Scunthorpe', 'cocktail party', 'peacock', 'analysis', 'assassin', 'classic', 'therapist', 'grape', 'drape',
    'cumulative', 'documents', 'Dickens', 'Essex', 'sussex', 'raccoon farm', 'Niger is a country', 'Bob is here', 'the con is on',
    'shiitake', 'button', 'spice', 'titanic', 'sexton']) assert.equal(tier(t), 0, t);
});

test('disguised spellings are caught', () => {
  for (const t of ['f.u.c.k', 'f u c k', 'fuuuuck', 'f*ck', 'f**k off', 'ph*ck', 'FuCk', 'fück', 'f​uck', 'motherfucker', 'mf u']) assert.equal(tier(t), 1, t);
});

test('tiers: swearing 1, sexual 2, slurs/hate/threats 3, worst wins', () => {
  assert.equal(tier('what a bitch'), 1);
  assert.equal(tier('send nudes'), 2);
  assert.equal(tier('b00bs'), 2);
  assert.equal(tier('pornography'), 2);
  assert.equal(tier('n1gger'), 3);
  assert.equal(tier('kys'), 3);
  assert.equal(tier('just kill yourself'), 3);
  assert.equal(tier('fuck you n1gger'), 3);
});

test('normalize undoes leetspeak and letter spacing', () => {
  assert.equal(normalize('$h1t h@pp3n$'), 'shit happens');
  assert.equal(normalize('f-u-c-k'), 'fuck');
});

test('timeouts climb per offence and start higher for worse tiers, capped at 28 days', () => {
  assert.equal(timeoutFor(1, 0), 300);
  assert.equal(timeoutFor(1, 1), 1800);
  assert.equal(timeoutFor(2, 0), 7200);
  assert.equal(timeoutFor(3, 0), 86400);
  assert.equal(timeoutFor(3, 1), 259200);
  assert.equal(timeoutFor(1, 50), TIMEOUT_LADDER.at(-1));
  assert.equal(TIMEOUT_LADDER.at(-1), 28 * 86400);
});

test('durations read well', () => {
  assert.equal(describeSeconds(300), '5 minutes');
  assert.equal(describeSeconds(3600), '1 hour');
  assert.equal(describeSeconds(2419200), '28 days');
});
