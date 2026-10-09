/**
 * Replace the option set of a question, keeping its answer correct.
 *
 * Usage:  node tools/rewrite-options.mjs <rewrites.json> [--dry-run]
 *
 * Written for one defect: a key that is far longer than its distractors. A
 * candidate who has noticed can score well above chance on those alone, which
 * makes the paper measure attentiveness rather than engineering. The cure is
 * not to cut the key down until it is wrong -- it is usually the only option
 * stating the fact precisely -- but to write distractors that are real
 * alternatives at the same level of detail, and to trim the key's explanatory
 * tail where it has one.
 *
 * Each entry gives the whole new option set and names the key by its text
 * rather than its position, so a rewrite cannot silently move the answer. It
 * also names the key the question has NOW, and the rewrite is refused if that
 * no longer matches -- a question that has been re-keyed since the rewrite was
 * drafted must be looked at again, not overwritten.
 *
 * Entries are:
 *   { "id": "...", "was": "<current key text>", "options": [...4], "answer": "<new key text>" }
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
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('usage: node tools/rewrite-options.mjs <rewrites.json> [--dry-run]');
  process.exit(2);
}

const rewrites = new Map(JSON.parse(fs.readFileSync(file, 'utf8')).map((r) => [r.id, r]));
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();

let applied = 0;
let refused = 0;
const spreads = [];

for (const dir of DIRS) {
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const full = path.join(dir, name);
    const paper = JSON.parse(fs.readFileSync(full, 'utf8'));
    let changed = false;

    for (const q of paper.questions) {
      const r = rewrites.get(q.id);
      if (!r) continue;
      rewrites.delete(q.id);

      const current = q.options[q.answerIndex];
      if (squash(current) !== squash(r.was)) {
        console.error(`  REFUSED ${q.id}: keyed option is ${JSON.stringify(current)}, expected ${JSON.stringify(r.was)}`);
        refused++;
        continue;
      }
      if (r.options.length !== 4) {
        console.error(`  REFUSED ${q.id}: ${r.options.length} options supplied`);
        refused++;
        continue;
      }
      const at = r.options.findIndex((o) => squash(o) === squash(r.answer));
      if (at < 0) {
        console.error(`  REFUSED ${q.id}: the answer is not among the new options`);
        refused++;
        continue;
      }
      if (new Set(r.options.map(squash)).size !== 4) {
        console.error(`  REFUSED ${q.id}: the new options are not all distinct`);
        refused++;
        continue;
      }

      const before = q.options.map((o) => o.length);
      q.options = r.options;
      q.answerIndex = at;

      const lens = r.options.map((o) => o.replace(/\*\*/g, '').length);
      const gap = lens[at] - Math.max(...lens.filter((_, i) => i !== at));
      spreads.push({ id: q.id, before: Math.max(...before) - Math.min(...before), gap });

      changed = true;
      applied++;
    }

    if (changed && !DRY) fs.writeFileSync(full, `${JSON.stringify(paper, null, 2)}\n`, 'utf8');
  }
}

for (const id of rewrites.keys()) {
  console.error(`  REFUSED ${id}: no question with this id`);
  refused++;
}

const stillLong = spreads.filter((s) => s.gap > 25);
console.log(`${DRY ? 'would rewrite' : 'rewrote'} ${applied} question(s)`);
if (stillLong.length) {
  console.log(`  ${stillLong.length} still have the key more than 25 characters longer than the nearest distractor:`);
  for (const s of stillLong) console.log(`    ${s.id}  +${s.gap}`);
}
if (refused) {
  console.error(`\n${refused} refused -- nothing was guessed at`);
  process.exit(1);
}
