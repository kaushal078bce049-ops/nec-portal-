/**
 * Repair the quick revision cards whose formulas did not survive the capsule's
 * text extraction.
 *
 * Usage:  node tools/fix-quick-revision-formulas.mjs <repairs.json> [--dry-run]
 *
 * The capsule typesets its mathematics rather than writing it inline. A
 * fraction puts the numerator above the denominator with the bar drawn as a
 * rule, and a superscript is a glyph set higher on the page. Neither the rule
 * nor the raised position is a character, so extraction returns the pieces in
 * reading order with nothing between them: "i/[(1+i)^n - 1]" arrives as the
 * five fragments "i", "(", "1 + i) n", "-", "1", and joining them produced the
 * prose that was published.
 *
 * The structure that was lost cannot be recovered from the text, so each repair
 * is written out by hand against the source and listed in the repairs file.
 * What this script contributes is that it refuses to guess: every repair names
 * a fragment of the text it expects to find, and a card whose text has moved on
 * since the repair was written is reported rather than overwritten.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIR = path.join(ROOT, 'content', 'quick-revision');

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const repairFile = args.find((a) => !a.startsWith('--'));
if (!repairFile) {
  console.error('usage: node tools/fix-quick-revision-formulas.mjs <repairs.json> [--dry-run]');
  process.exit(2);
}

const repairs = JSON.parse(fs.readFileSync(repairFile, 'utf8'));
const byId = new Map(repairs.map((r) => [r.id, r]));

let applied = 0;
let missing = 0;
let stale = 0;
const touched = new Set();

for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.json'))) {
  const full = path.join(DIR, file);
  const cards = JSON.parse(fs.readFileSync(full, 'utf8'));
  let changed = false;

  for (const card of cards) {
    const r = byId.get(card.id);
    if (!r) continue;
    byId.delete(card.id);

    if (!card.fact.includes(r.expect)) {
      console.error(`  STALE ${card.id}: expected to find ${JSON.stringify(r.expect)}`);
      console.error(`        card now reads: ${card.fact}`);
      stale++;
      continue;
    }

    card.fact = r.fact;
    if (r.status) {
      card.verification = { status: r.status, ...(r.notes ? { notes: r.notes } : {}) };
    }
    changed = true;
    applied++;
    touched.add(file);
  }

  if (changed && !DRY) fs.writeFileSync(full, `${JSON.stringify(cards, null, 2)}\n`, 'utf8');
}

for (const id of byId.keys()) {
  console.error(`  MISSING ${id}: no card with this id`);
  missing++;
}

console.log(`${DRY ? 'would apply' : 'applied'} ${applied} of ${repairs.length} repairs`);
console.log(`files touched: ${[...touched].sort().join(', ') || 'none'}`);
if (stale || missing) {
  console.error(`\n${stale} stale, ${missing} missing -- nothing was guessed at`);
  process.exit(1);
}
