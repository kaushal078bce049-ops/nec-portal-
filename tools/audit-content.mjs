/**
 * Deep audit of every question, option, solution and theory section.
 *
 * Usage:  node tools/audit-content.mjs [--json <out>] [--only <check>]
 *
 * This is stricter than `validate-content.mjs` on purpose. The validator asks
 * whether the content is WELL FORMED -- four options, a key in range, a known
 * subchapter -- and refuses to build if it is not. This asks whether the content
 * is GOOD, which is a different question and not one that should ever block a
 * build: a guessable distractor is not a broken file.
 *
 * So everything here is a finding, not an error, and each finding names the one
 * question it is about. The checks fall into four groups:
 *
 *   STRUCTURE   fields that exist but are empty, stubbed or self-contradictory
 *   GUESSABLE   patterns that let a candidate score without knowing the answer
 *   DUPLICATE   the same question, or the same option, appearing twice
 *   DAMAGE      text that did not survive extraction from the source PDFs
 *
 * The guessable group is the point of the exercise. A bank assembled from many
 * sources drifts into habits its author cannot see -- keying the longest option,
 * keying the only one written in sentence case, keying "All of the above"
 * whenever it is offered. Each of those is worth a few free marks to a candidate
 * who has noticed, which makes the paper measure attentiveness rather than
 * civil engineering.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CONTENT = path.join(ROOT, 'content');

const args = process.argv.slice(2);
const jsonAt = args.indexOf('--json');
const JSON_OUT = jsonAt >= 0 ? args[jsonAt + 1] : null;
const onlyAt = args.indexOf('--only');
const ONLY = onlyAt >= 0 ? args[onlyAt + 1] : null;

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const findings = [];
const add = (group, check, where, message, detail) => {
  if (ONLY && check !== ONLY) return;
  findings.push({ group, check, where, message, ...(detail ? { detail } : {}) });
};

// ---------------------------------------------------------------- load

const BANKS = ['past-papers', 'model-sets', 'practice'];
const papers = [];
for (const dir of BANKS) {
  const full = path.join(CONTENT, 'questions', dir);
  if (!fs.existsSync(full)) continue;
  for (const file of fs.readdirSync(full).filter((f) => f.endsWith('.json'))) {
    const data = readJson(path.join(full, file));
    papers.push({ bank: dir, file, slug: data.slug ?? file, questions: data.questions ?? [] });
  }
}
const allQuestions = papers.flatMap((p) => p.questions.map((q) => ({ ...q, _paper: p })));

const syllabus = readJson(path.join(CONTENT, 'syllabus.json'));
const subToChapter = new Map(
  syllabus.chapters.flatMap((c) => c.subchapters.map((s) => [s.code, c.code])),
);

// ---------------------------------------------------------------- helpers

/*
 * Normalise for comparison.
 *
 * Operators are kept, because "c + sigma tan" and "c sigma tan" are different
 * formulas. Sub- and superscripts are flattened to ASCII rather than dropped,
 * for the same reason: strip them and D60/D10 becomes indistinguishable from
 * D30^2/D60, which made every formula question in the bank look as though it
 * were offering the same option four times.
 */
const SUP = { '⁰': '^0', '¹': '^1', '²': '^2', '³': '^3', '⁴': '^4', '⁵': '^5', '⁶': '^6', '⁷': '^7', '⁸': '^8', '⁹': '^9', 'ⁿ': '^n' };
const SUB = { '₀': '_0', '₁': '_1', '₂': '_2', '₃': '_3', '₄': '_4', '₅': '_5', '₆': '_6', '₇': '_7', '₈': '_8', '₉': '_9' };
/*
 * Typographic operators are folded to their ASCII equivalents rather than
 * discarded, and brackets and Greek letters are kept. Each of those was found
 * the hard way: dropping U+2212 made "a(n-1)b" identical to "a - (n-1)b",
 * dropping brackets made "i/(1+i)^n - 1" identical to "i/[(1+i)^n - 1]", and
 * dropping Greek made "gamma QH/eta" identical to "QH/eta". All three pairs are
 * real options in real questions, offered against each other on purpose.
 */
const OPS = { '−': '-', '–': '-', '—': '-', '×': '*', '·': '*', '÷': '/', '∕': '/', '⁄': '/', '≤': '<=', '≥': '>=', '≠': '!=', '½': '0.5' };
const norm = (s) =>
  String(s)
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ]/g, (c) => SUP[c])
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g, (c) => SUB[c])
    .replace(/[−–—×·÷∕⁄≤≥≠½]/g, (c) => OPS[c])
    .toLowerCase()
    .replace(/\*\*/g, '')
    .replace(/[^a-z0-9α-ω+\-*/=<>^_√π°%.()[\]{}!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const words = (s) => String(s).toLowerCase().match(/[a-z]{4,}/g) ?? [];
const CATCH_ALL = /^(all|none|both)\b|\b(of (the )?(above|these)|of them)\b/i;
const isCatchAll = (o) => CATCH_ALL.test(String(o).replace(/\*\*/g, '').trim());

/** Text that did not survive extraction from a source PDF. */
/*
 * Two earlier rules here were measuring the wrong thing and are gone.
 *
 * Matching "of" or "to" followed by a letter flagged 436 questions, nearly all
 * of them the word "off". The damage this was meant to find is specifically a
 * sentence running into the single-letter symbol that began a formula -- "isi",
 * "isa", "isk" -- so the rule now requires exactly that shape and excludes the
 * handful of real three-letter words it would otherwise hit.
 *
 * And a double space is not damage: solutions are Markdown, where two trailing
 * spaces are a line break and column padding inside a table is ordinary.
 */
const REAL_THREE = new Set([
  'ism', 'its', 'ise', 'ash', 'asp', 'ass', 'ask', 'ate', 'are', 'ore', 'ors',
  'toe', 'ton', 'top', 'tot', 'tow', 'toy', 'tor', 'too', 'tod', 'tog',
  'off', 'oft', 'bye', 'iso', 'ions',
]);

function damageIn(text) {
  const out = [];
  const t = String(text);
  if (/[-]/.test(t)) out.push('symbol-font glyph never decoded');
  // Lower case only. "ISD" and "Iso" are abbreviations, not a fused "is";
  // matching case-insensitively flagged eighty-nine of them.
  for (const m of t.match(/\b(?:is|as|of|to|by)[a-z]\b/g) ?? []) {
    if (!REAL_THREE.has(m)) {
      out.push('word fused to the symbol that followed it');
      break;
    }
  }
  if (/[A-Za-z]{2,} - [A-Za-z]{2,}/.test(t)) out.push('spaced hyphen');
  if (/\b[A-Za-z]\s+\d{1,2}\s+[A-Za-z]\s+\d{1,2}\b/.test(t)) out.push('division bar lost between subscripts');
  return out;
}

// ---------------------------------------------------------------- per question

for (const q of allQuestions) {
  const where = `${q._paper.slug} ${q.id}`;
  const opts = q.options ?? [];
  const key = opts[q.answerIndex];

  // --- STRUCTURE -----------------------------------------------------------
  const tip = q.examTip ?? {};
  for (const field of ['trap', 'trick', 'mnemonic']) {
    const v = String(tip[field] ?? '').trim();
    if (!v) add('STRUCTURE', 'examtip-missing', where, `examTip.${field} is missing`);
    else if (v.replace(/\*\*/g, '').length < 15) {
      add('STRUCTURE', 'examtip-thin', where, `examTip.${field} is too short to teach anything`, v);
    }
  }

  if (!String(q.solution ?? '').trim()) add('STRUCTURE', 'solution-missing', where, 'solution is empty');
  if (subToChapter.get(q.subchapter) !== q.chapter) {
    add('STRUCTURE', 'chapter-mismatch', where, `subchapter ${q.subchapter} does not sit in ${q.chapter}`);
  }

  const stem = String(q.stem ?? '').trim();
  if (!stem) add('STRUCTURE', 'stem-missing', where, 'stem is empty');
  // A fill-in-the-blank ends in an ellipsis and a worked question ends in a
  // bracketed instruction such as "(Take C = 1.7)". Both are deliberate.
  else if (!/[:?.)…]$|…+s*$|.{2,}s*$/.test(stem)) {
    add('STRUCTURE', 'stem-punctuation', where, 'stem ends without a colon, question mark or full stop', stem.slice(-60));
  }

  /*
   * The solution should begin by naming the option it is defending. Where it
   * names a DIFFERENT option, one of the two is wrong and the question is
   * actively teaching the error -- this is the single most valuable check here.
   */
  const lead = String(q.solution ?? '').match(/^\*\*(.+?)\*\*/);
  if (lead && key && opts.length === 4) {
    /*
     * Asking whether the opening matches the KEY is useless, because a solution
     * legitimately paraphrases it: "0" is restated as "Zero", "1.25-1.5" as
     * "1.25 to 1.5". What matters is which option it matches BEST. If some
     * other option fits the opening better than the keyed one does, the
     * solution and the key have genuinely come apart.
     */
    const stated = norm(lead[1]).replace(/\.$/, '');
    const score = (o) => {
      const t = norm(o).replace(/\.$/, '');
      if (!t || !stated) return 0;
      if (stated.includes(t) || t.includes(stated)) return 1;
      const a = new Set(words(t));
      const b = new Set(words(stated));
      if (!a.size || !b.size) return 0;
      let shared = 0;
      for (const w of a) if (b.has(w)) shared++;
      return shared / Math.max(a.size, b.size);
    };
    const scores = opts.map(score);
    const best = Math.max(...scores);
    // Only a clear, unambiguous win for a distractor is worth reporting.
    if (best > 0.5 && scores[q.answerIndex] < best - 0.25) {
      add('STRUCTURE', 'solution-disagrees', where,
        'the solution opens by naming a different option than the one keyed',
        `keyed:          ${key}\n      solution opens: ${lead[1]}\n      better match:   ${opts[scores.indexOf(best)]}`);
    }
  }

  // --- DUPLICATE -----------------------------------------------------------
  const seen = new Map();
  opts.forEach((o, i) => {
    const n = norm(o);
    if (seen.has(n)) add('DUPLICATE', 'option-repeated', where, `options ${'ABCD'[seen.get(n)]} and ${'ABCD'[i]} are the same`, o);
    else seen.set(n, i);
  });

  // --- GUESSABLE -----------------------------------------------------------
  if (key && opts.length === 4) {
    const lens = opts.map((o) => String(o).replace(/\*\*/g, '').length);
    const others = lens.filter((_, i) => i !== q.answerIndex);
    const longest = Math.max(...others);
    if (lens[q.answerIndex] > longest * 1.7 && lens[q.answerIndex] - longest > 25) {
      add('GUESSABLE', 'key-longest', where,
        `the key is ${lens[q.answerIndex]} characters against a longest distractor of ${longest}`, key);
    }

    const plain = opts.map((o) => String(o).replace(/\*\*/g, '').trim());
    // A number, a percentage or an acronym has no lower case to lose, so it
    // trivially equals its own upper case. Require at least two words of
    // real letters before calling an option "written in capitals".
    const caps = plain.map((o) => /[A-Z]{2,}s+[A-Z]{2,}/.test(o) && o === o.toUpperCase());
    if (caps.filter(Boolean).length === 1 && caps[q.answerIndex]) {
      add('GUESSABLE', 'key-only-caps', where, 'the key is the only option in capitals', key);
    }
    // A formula legitimately opens lower case -- q_f, d1, c-prime, tan phi.
    // Only prose counts, so require a lower-case letter followed by more
    // letters and a space, not a subscript or an operator.
    const lower = plain.map((o) => /^[a-z]{3,}s/.test(o));
    if (lower.filter(Boolean).length === 1 && lower[q.answerIndex]) {
      add('GUESSABLE', 'key-only-lowercase', where, 'the key is the only option starting lower case', key);
    }
    /*
     * There was a check here for 'the key is the only all/none-of-the-above
     * option', and it fired 57 times. It was measuring nothing: a question
     * normally offers one catch-all, so the check fires whenever that option
     * happens to be right, which proves only that it is sometimes right.
     *
     * What would be a defect is the catch-all being right MORE OFTEN than
     * chance, since a candidate can then pick it without reading the stem.
     * Across the bank it is keyed in 62 of the 248 questions that offer it,
     * which is 25.0 per cent against a chance rate of 25 per cent. The
     * per-paper version of that test is below and is the one worth keeping.
     */

    /*
     * An option so long it is unreadable under exam conditions.
     *
     * The threshold is high and deliberately not a proxy for the giveaway. What
     * makes a long option a defect is being long WHILE THE OTHERS ARE SHORT,
     * which `key-longest` above already measures. Flagging every option over a
     * modest length punishes the correct fix for that defect -- writing
     * distractors at the same level of detail as the key -- and this check was
     * doing exactly that, rising by ten every time fourteen questions were
     * repaired.
     */
    opts.forEach((o, i) => {
      const n = String(o).replace(/\*\*/g, '').length;
      if (n > 170) add('GUESSABLE', 'option-unreadable', where, `option ${'ABCD'[i]} runs to ${n} characters`, o);
    });
  }

  // --- DAMAGE --------------------------------------------------------------
  for (const [label, text] of [['stem', q.stem], ...opts.map((o, i) => [`option ${'ABCD'[i]}`, o])]) {
    for (const d of damageIn(text)) add('DAMAGE', 'text-damage', where, `${label}: ${d}`, String(text).slice(0, 110));
  }
}

// ---------------------------------------------------------------- per paper

for (const p of papers) {
  const n = p.questions.length;
  if (!n) continue;

  const letters = [0, 0, 0, 0];
  for (const q of p.questions) letters[q.answerIndex]++;
  const expected = n / 4;
  const worst = Math.max(...letters.map((c) => Math.abs(c - expected)));
  if (worst > Math.max(4, expected * 0.35)) {
    add('GUESSABLE', 'letter-skew', p.slug,
      `answer letters are ${letters.join('/')} across ${n} questions`);
  }

  const catchAllKeyed = p.questions.filter((q) => isCatchAll(q.options?.[q.answerIndex])).length;
  const catchAllOffered = p.questions.filter((q) => (q.options ?? []).some(isCatchAll)).length;
  if (catchAllOffered >= 8 && catchAllKeyed / catchAllOffered > 0.6) {
    add('GUESSABLE', 'catchall-usually-right', p.slug,
      `"all/none of the above" is offered ${catchAllOffered} times and keyed ${catchAllKeyed} of them`);
  }
}

// ---------------------------------------------------------------- duplicates across banks

const byStem = new Map();
for (const q of allQuestions) {
  const k = norm(q.stem);
  if (!k) continue;
  if (!byStem.has(k)) byStem.set(k, []);
  byStem.get(k).push(q);
}
for (const [, group] of byStem) {
  if (group.length < 2) continue;
  const ids = group.map((q) => `${q._paper.slug} ${q.id}`);
  const keys = new Set(group.map((q) => norm(q.options?.[q.answerIndex] ?? '')));
  add('DUPLICATE', keys.size > 1 ? 'duplicate-stem-different-key' : 'duplicate-stem',
    ids[0], `${group.length} papers ask this identically${keys.size > 1 ? ' AND key it differently' : ''}`,
    `${group[0].stem}\n      ${ids.join('\n      ')}`);
}

// ---------------------------------------------------------------- theory

const theoryDir = path.join(CONTENT, 'theory');
const theorySubs = new Set();
if (fs.existsSync(theoryDir)) {
  for (const file of fs.readdirSync(theoryDir).filter((f) => f.endsWith('.json'))) {
    const t = readJson(path.join(theoryDir, file));
    const where = `theory/${file}`;
    theorySubs.add(t.subchapter);

    if (!String(t.summary ?? '').trim()) add('STRUCTURE', 'theory-no-summary', where, 'summary is empty');
    const sections = t.sections ?? [];
    if (!sections.length) add('STRUCTURE', 'theory-no-sections', where, 'no sections');
    sections.forEach((s, i) => {
      const body = String(s.body ?? '');
      if (body.trim().length < 120) {
        add('STRUCTURE', 'theory-thin-section', where, `section ${i + 1} "${s.heading}" is only ${body.trim().length} characters`);
      }
      for (const d of damageIn(body)) add('DAMAGE', 'text-damage', where, `section ${i + 1} "${s.heading}": ${d}`);
    });
    for (const d of damageIn(t.summary ?? '')) add('DAMAGE', 'text-damage', where, `summary: ${d}`);
  }
}
for (const c of syllabus.chapters) {
  for (const s of c.subchapters) {
    if (!theorySubs.has(s.code)) add('STRUCTURE', 'theory-missing', `theory/${s.code}`, `no theory for ${s.code} ${s.title}`);
  }
}

// ---------------------------------------------------------------- report

const order = ['STRUCTURE', 'GUESSABLE', 'DUPLICATE', 'DAMAGE'];
const byCheck = new Map();
for (const f of findings) {
  const k = `${f.group}/${f.check}`;
  if (!byCheck.has(k)) byCheck.set(k, []);
  byCheck.get(k).push(f);
}

console.log(`audited ${allQuestions.length} questions across ${papers.length} papers, and ${theorySubs.size} theory subchapters\n`);
console.log(`${findings.length} findings\n`);
for (const group of order) {
  const rows = [...byCheck.entries()].filter(([k]) => k.startsWith(`${group}/`));
  if (!rows.length) continue;
  console.log(`  ${group}`);
  for (const [k, list] of rows.sort((a, b) => b[1].length - a[1].length)) {
    console.log(`    ${String(list.length).padStart(5)}  ${k.split('/')[1]}`);
  }
}

if (JSON_OUT) {
  fs.writeFileSync(JSON_OUT, JSON.stringify(findings, null, 2), 'utf8');
  console.log(`\nfull detail -> ${JSON_OUT}`);
}
