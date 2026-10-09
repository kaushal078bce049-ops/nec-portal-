/**
 * Fill in the missing `examTip.trap` of a question.
 *
 * Usage:  node tools/add-traps.mjs <traps.json> [--dry-run]
 *
 * Every question is supposed to carry three tips. The `trick` is how to get the
 * answer and the `mnemonic` is how to keep it; the `trap` is the one that names
 * the distractor a candidate is most likely to fall for, and says why it is
 * tempting. 757 questions had the other two and not this one.
 *
 * A trap is only worth writing if it names something REAL -- a specific wrong
 * option, and the particular confusion that makes it attractive. "Read the
 * question carefully" teaches nothing and would be worse than the empty field
 * it replaced, because it looks as though the work has been done.
 *
 * So this refuses to write a trap that does not appear to refer to the question
 * it belongs to: it requires some vocabulary in common with the options, which
 * catches a trap pasted against the wrong id. It also refuses to overwrite a
 * trap that already exists, since this is a tool for filling gaps and not for
 * revising work that was done deliberately.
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
  console.error('usage: node tools/add-traps.mjs <traps.json> [--dry-run]');
  process.exit(2);
}

const traps = new Map(JSON.parse(fs.readFileSync(file, 'utf8')).map((t) => [t.id, t.trap]));
const words = (s) => new Set(String(s).toLowerCase().match(/[a-z]{5,}/g) ?? []);

let applied = 0;
let refused = 0;

for (const dir of DIRS) {
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const full = path.join(dir, name);
    const paper = JSON.parse(fs.readFileSync(full, 'utf8'));
    let changed = false;

    for (const q of paper.questions) {
      const trap = traps.get(q.id);
      if (trap === undefined) continue;
      traps.delete(q.id);

      const existing = String(q.examTip?.trap ?? '').trim();
      if (existing) {
        console.error(`  REFUSED ${q.id}: already has a trap`);
        refused++;
        continue;
      }
      if (trap.replace(/\*\*/g, '').trim().length < 30) {
        console.error(`  REFUSED ${q.id}: trap is too short to teach anything`);
        refused++;
        continue;
      }

      // Does it look like it belongs to this question at all?
      const inQuestion = words(`${q.stem} ${q.options.join(' ')} ${q.solution}`);
      const shared = [...words(trap)].filter((w) => inQuestion.has(w));
      if (!shared.length) {
        console.error(`  REFUSED ${q.id}: trap shares no vocabulary with the question`);
        console.error(`           ${trap.slice(0, 90)}`);
        refused++;
        continue;
      }

      q.examTip = { ...(q.examTip ?? {}), trap };
      changed = true;
      applied++;
    }

    if (changed && !DRY) fs.writeFileSync(full, `${JSON.stringify(paper, null, 2)}\n`, 'utf8');
  }
}

for (const id of traps.keys()) {
  console.error(`  REFUSED ${id}: no question with this id`);
  refused++;
}

console.log(`${DRY ? 'would add' : 'added'} ${applied} trap(s)`);
if (refused) {
  console.error(`${refused} refused`);
  process.exit(1);
}
