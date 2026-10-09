/**
 * Spread the answer letters of questions whose options were rewritten.
 *
 * Usage:  node tools/respread-rewritten.mjs <rewrites*.json ...> [--dry-run]
 *
 * tools/rewrite-options.mjs keys whichever position the answer occupies in the
 * supplied option list, and the lists were written answer-first. Rewriting 287
 * questions that way pushed the whole bank to 30 per cent A, and three practice
 * banks past 42 per cent -- which hands back, in a different currency, exactly
 * the free marks the rewrite was meant to take away.
 *
 * Only the questions named in the rewrite files are touched. Everything else is
 * left exactly as it is, because for a transcribed past paper the option order
 * is part of the record of the sitting and moving it destroys evidence. For
 * these questions that order is already gone -- it was replaced deliberately --
 * so choosing a position now is restoring a property the paper should have had,
 * not discarding one it did have.
 *
 * Within each paper the rewritten questions are dealt the letters that paper is
 * SHORT of, worst deficit first, so the result is a paper nearer 25/25/25/25
 * rather than merely a different skew.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIRS = ['past-papers', 'model-sets', 'practice'].map((d) =>
  path.join(ROOT, 'content', 'questions', d),
);

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const files = args.filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('usage: node tools/respread-rewritten.mjs <rewrites*.json ...> [--dry-run]');
  process.exit(2);
}

const rewritten = new Set();
for (const f of files) for (const r of JSON.parse(fs.readFileSync(f, 'utf8'))) rewritten.add(r.id);

let moved = 0;
const before = [0, 0, 0, 0];
const after = [0, 0, 0, 0];

for (const dir of DIRS) {
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const full = path.join(dir, name);
    const paper = JSON.parse(fs.readFileSync(full, 'utf8'));

    const mine = paper.questions.filter((q) => rewritten.has(q.id));
    if (!mine.length) continue;

    for (const q of paper.questions) before[q.answerIndex]++;

    // How many of each letter this paper would have if the rewritten questions
    // were set aside, and how many of each it needs to reach a quarter.
    const fixed = [0, 0, 0, 0];
    for (const q of paper.questions) if (!rewritten.has(q.id)) fixed[q.answerIndex]++;
    const target = paper.questions.length / 4;

    // Build the pool of letters to deal out, taking the scarcest first.
    const need = fixed.map((count, letter) => ({ letter, short: target - count }));
    const pool = [];
    while (pool.length < mine.length) {
      need.sort((a, b) => b.short - a.short);
      pool.push(need[0].letter);
      need[0].short -= 1;
    }

    mine.forEach((q, i) => {
      const to = pool[i];
      if (to === q.answerIndex) return;
      const key = q.options[q.answerIndex];
      const rest = q.options.filter((_, k) => k !== q.answerIndex);
      const placed = [];
      let r = 0;
      for (let k = 0; k < 4; k++) placed[k] = k === to ? key : rest[r++];
      q.options = placed;
      q.answerIndex = to;
      moved++;
    });

    for (const q of paper.questions) after[q.answerIndex]++;
    if (!DRY) fs.writeFileSync(full, `${JSON.stringify(paper, null, 2)}\n`, 'utf8');
  }
}

const pct = (t) => {
  const n = t.reduce((a, b) => a + b, 0);
  return t.map((x) => `${((100 * x) / n).toFixed(1)}%`).join(' ');
};
console.log(`${DRY ? 'would move' : 'moved'} ${moved} of ${rewritten.size} rewritten questions`);
console.log(`  before: ${before.join('/')}   ${pct(before)}`);
console.log(`  after:  ${after.join('/')}   ${pct(after)}`);
