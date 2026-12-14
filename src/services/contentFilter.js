// PG-13 content filter: finds language beyond PG-13 in a message, even when it is disguised
// (f.u.c.k, f u c k, fuuuck, f*ck, phuck, leetspeak like sh1t / @ss, accents, zero-width characters).
// Three tiers; the tier sets where the timeout ladder starts (see timeoutFor).
//   1 strong swearing   2 sexual content   3 slurs, hate and threats
// Mild words (damn, hell, crap, heck, ass, shit) are within PG-13 and allowed.

const TIERS = {
  1: {
    words: ['fuck', 'fucks', 'fucked', 'fucker', 'fuckers', 'fucking', 'fuckin', 'fck', 'fcking', 'fuk', 'fuking', 'fuq', 'phuck',
      'phuk', 'motherfucker', 'mf', 'mfer', 'cunt', 'cunts', 'twat', 'twats', 'wanker', 'wankers', 'wank', 'bollocks',
      'bastard', 'bastards', 'bitch', 'bitches', 'bitching', 'biatch', 'beyotch', 'asshole', 'assholes', 'arsehole', 'dickhead',
      'dickheads', 'cocksucker', 'shithead', 'shitheads', 'bullshit', 'jackass', 'dumbass', 'stfu', 'gtfo', 'wtf'],
    stems: ['fuck', 'motherf', 'cunt', 'bitch', 'asshole', 'cocksuck', 'wank'],
  },
  2: {
    words: ['porn', 'porno', 'pornhub', 'xvideos', 'xhamster', 'onlyfans', 'hentai', 'rule34', 'r34', 'nsfw', 'nude', 'nudes',
      'naked', 'blowjob', 'blowjobs', 'handjob', 'rimjob', 'footjob', 'deepthroat', 'cum', 'cums', 'cumming', 'cumshot', 'jizz',
      'creampie', 'dildo', 'dildos', 'vibrator', 'buttplug', 'masturbate', 'masturbating', 'masturbation', 'jerkoff', 'fap',
      'fapping', 'orgasm', 'orgasms', 'horny', 'erection', 'boner', 'boners', 'penis', 'penises', 'vagina', 'vaginas', 'clit',
      'clitoris', 'pussy', 'pussies', 'cock', 'cocks', 'dick', 'dicks', 'tits', 'titties', 'titty', 'boobs', 'boobies', 'anal',
      'sext', 'sexting', 'nipple', 'nipples', 'genitals', 'threesome', 'gangbang', 'milf', 'milfs', 'fetish', 'bdsm', 'bondage',
      'stripper', 'strippers', 'hooker', 'hookers', 'whore', 'whores', 'slut', 'sluts', 'slutty', 'thot', 'thots', 'camgirl',
      'sex', 'sexy', 'sexual', 'sexually', 'smut', 'lewd', 'lewds', 'xxx', 'boob', 'semen', 'scrotum', 'testicles', 'balls deep'],
    stems: ['porn', 'blowjob', 'handjob', 'masturbat', 'orgasm', 'dildo', 'hentai', 'gangbang', 'creampie', 'onlyfans', 'deepthroat'],
  },
  3: {
    words: ['nigger', 'niggers', 'nigga', 'niggas', 'niggah', 'nigguh', 'niga', 'nigs', 'negro', 'negroes', 'fag', 'fags', 'faggot',
      'faggots', 'fagot', 'dyke', 'dykes', 'tranny', 'trannies', 'retard', 'retards', 'retarded', 'tard', 'kike', 'kikes', 'spic',
      'spics', 'chink', 'chinks', 'gook', 'gooks', 'wetback', 'wetbacks', 'beaner', 'beaners', 'coon', 'coons', 'raghead',
      'towelhead', 'paki', 'pakis', 'kys', 'kms', 'rape', 'raped', 'raping', 'rapist', 'rapists', 'molest', 'molester', 'pedo',
      'pedos', 'pedophile', 'paedo', 'paedophile', 'nazi', 'nazis', 'heil', 'hitler', '1488',
      'kill yourself', 'kill urself', 'kill your self', 'go die', 'hang yourself', 'neck yourself', 'white power', 'white pride', 'sieg heil'],
    stems: ['nigg', 'faggot', 'pedophil', 'paedophil', 'molest'],
  },
};

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i', '|': 'i', '+': 't', '€': 'e', '£': 'l', '¡': 'i' };
// A star or similar standing in for one letter of these words: f*ck, f**k, sh*t-heads, c*nt, n*gger.
const MASKED = [
  [/\bf[*#%]+c?k/g, 'fuck'], [/\bph[*#%]+c?k/g, 'fuck'], [/\bf[*#%]{2,}/g, 'fuck'], [/\bc[*#%]+nt/g, 'cunt'], [/\bn[*#%]+gg/g, 'nigg'], [/\bb[*#%]+tch/g, 'bitch'],
];

/** Lower-case, strip accents and invisible characters, undo leetspeak, mask tricks and letter spacing. Pure. */
export function normalize(text) {
  let s = String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[​-‏⁠﻿]/g, '').toLowerCase();
  for (const [pattern, word] of MASKED) s = s.replace(pattern, word);
  s = s.replace(/[0134578@$!|+€£¡9]/g, (ch) => LEET[ch] || ch);
  // "f u c k", "f.u.c.k", "f-u-c-k": join runs of single letters split by one separator.
  s = s.replace(/\b(?:[a-z][\s._\-*~]){2,}[a-z]\b/g, (run) => run.replace(/[\s._\-*~]/g, ''));
  return s.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

const esc = (ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Each letter may repeat ("fuuuck"), but a word's double letters still need two ("boob" never matches "bob").
const stretch = (word) => word.split('').map((ch) => `${esc(ch)}+`).join('');

const INDEX = [];
for (const tier of [3, 2, 1]) { // worst first, so a message with both reports the worse tier
  const { words, stems } = TIERS[tier];
  const single = words.filter((w) => !w.includes(' ') && /[a-z]/.test(w));
  INDEX.push({
    tier,
    whole: single.map((w) => [w, new RegExp(`^${stretch(w)}$`)]),
    prefix: stems.map((w) => [w, new RegExp(`^${stretch(w)}`)]),
    phrases: words.filter((w) => w.includes(' ')),
    numbers: words.filter((w) => /^[0-9]+$/.test(w)),
  });
}

/** The first beyond-PG-13 term in the text, as { tier, term }, or null. Pure. */
export function checkContent(text) {
  const raw = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const clean = normalize(text);
  if (!clean && raw.trim() === '') return null;
  const tokens = clean ? clean.split(' ') : [];
  const glued = ` ${clean} `;
  for (const { tier, whole, prefix, phrases, numbers } of INDEX) {
    for (const n of numbers) if (raw.includes(` ${n} `)) return { tier, term: n };
    for (const phrase of phrases) if (glued.includes(` ${phrase} `)) return { tier, term: phrase };
    for (const token of tokens) {
      for (const [term, re] of whole) if (re.test(token)) return { tier, term };
      for (const [term, re] of prefix) if (re.test(token)) return { tier, term };
    }
  }
  return null;
}

// ---------- escalating timeouts ----------

/** 5 min, 30 min, 2 h, 12 h, 1 day, 3 days, 1 week, 28 days (Discord's maximum). */
export const TIMEOUT_LADDER = [300, 1800, 7200, 43200, 86400, 259200, 604800, 2419200];
export const OFFENCE_WINDOW_DAYS = 90;
const TIER_START = { 1: 0, 2: 2, 3: 4 }; // first offence: tier 1 = 5 min, tier 2 = 2 h, tier 3 = 1 day

/** Timeout in seconds for an offence of this tier, after `priorOffences` in the window. Pure. */
export function timeoutFor(tier, priorOffences) {
  const step = (TIER_START[tier] ?? 0) + Math.max(0, Number(priorOffences) || 0);
  return TIMEOUT_LADDER[Math.min(step, TIMEOUT_LADDER.length - 1)];
}

/** "2 hours", "1 day", "28 days". Pure. */
export function describeSeconds(seconds) {
  const units = [[86400, 'day'], [3600, 'hour'], [60, 'minute']];
  for (const [size, name] of units) {
    if (seconds >= size && seconds % size === 0) { const n = seconds / size; return `${n} ${name}${n === 1 ? '' : 's'}`; }
  }
  return `${seconds} seconds`;
}

/** Record this offence and return how many earlier ones this member has in the window. */
export async function recordOffence(db, { guildId, userId, tier, term }) {
  const prior = await db.query(
    `SELECT COUNT(*)::int AS n FROM automod_offences WHERE guild_id = $1 AND user_id = $2 AND created_at > NOW() - ($3 || ' days')::interval`,
    [guildId, userId, String(OFFENCE_WINDOW_DAYS)],
  );
  await db.query('INSERT INTO automod_offences (guild_id, user_id, tier, term) VALUES ($1, $2, $3, $4)', [guildId, userId, tier, term]);
  return prior.rows[0]?.n || 0;
}
