/**
 * Re-key questions whose published answer is wrong.
 *
 * Usage:  node tools/correct-answers.mjs <fixes.json> [--dry-run]
 *
 * These are not formatting repairs. Each entry moves the key from one option to
 * another, which changes what a candidate is marked right for, so every entry
 * names the option it expects to find keyed now and the option it should be
 * keyed to. If either is missing, or the key has already moved, the question is
 * reported and left alone -- a re-key applied to the wrong question is worse
 * than the error it was meant to fix.
 *
 * The option ORDER is never touched. Only answerIndex, the solution and the
 * exam tip change, so a paper's letter distribution is unaffected and no
 * rebalancing is needed afterwards.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIRS = ['past-papers', 'model-sets'].map((d) => path.join(ROOT, 'content', 'questions', d));

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const fixFile = args.find((a) => !a.startsWith('--'));
if (!fixFile) {
  console.error('usage: node tools/correct-answers.mjs <fixes.json> [--dry-run]');
  process.exit(2);
}

const fixes = new Map(JSON.parse(fs.readFileSync(fixFile, 'utf8')).map((f) => [f.id, f]));
const today = new Date().toISOString().slice(0, 10);

let applied = 0;
let refused = 0;

for (const dir of DIRS) {
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const full = path.join(dir, file);
    const paper = JSON.parse(fs.readFileSync(full, 'utf8'));
    let changed = false;

    for (const q of paper.questions) {
      const fix = fixes.get(q.id);
      if (!fix) continue;
      fixes.delete(q.id);

      const current = q.options[q.answerIndex];
      const target = q.options.indexOf(fix.nowKeyed);

      if (current !== fix.wasKeyed) {
        console.error(`  REFUSED ${q.id}: expected ${JSON.stringify(fix.wasKeyed)} to be keyed, found ${JSON.stringify(current)}`);
        refused++;
        continue;
      }
      if (target < 0) {
        console.error(`  REFUSED ${q.id}: ${JSON.stringify(fix.nowKeyed)} is not one of the options`);
        refused++;
        continue;
      }

      q.answerIndex = target;
      if (fix.solution) q.solution = fix.solution;
      q.examTip = {
        ...(q.examTip ?? {}),
        ...(fix.trick ? { trick: fix.trick } : {}),
        ...(fix.trap ? { trap: fix.trap } : {}),
        ...(fix.mnemonic ? { mnemonic: fix.mnemonic } : {}),
      };
      q.verification = {
        status: 'key-corrected',
        checkedOn: today,
        notes: `Re-keyed from "${fix.wasKeyed}" to "${fix.nowKeyed}".`,
      };
      console.log(`  ${q.id}: ${fix.wasKeyed}  ->  ${fix.nowKeyed}`);
      changed = true;
      applied++;
    }

    if (changed && !DRY) fs.writeFileSync(full, `${JSON.stringify(paper, null, 2)}\n`, 'utf8');
  }
}

for (const id of fixes.keys()) {
  console.error(`  REFUSED ${id}: no question with this id`);
  refused++;
}

console.log(`\n${DRY ? 'would re-key' : 're-keyed'} ${applied} question(s)`);
if (refused) {
  console.error(`${refused} refused -- nothing was guessed at`);
  process.exit(1);
}
