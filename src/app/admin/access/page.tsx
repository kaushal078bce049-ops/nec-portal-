import { setContentTier } from '@/app/admin/actions';
import { MigrationNotice, isMissingTable } from '@/components/admin/MigrationNotice';
import { TierRow, type TierItem } from '@/components/admin/TierRow';
import { getAccessPolicy } from '@/lib/access';
import { getSyllabus, listPapers } from '@/lib/content';
import { getAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Which content is marked premium.
 *
 * Marking is recorded in the database rather than in the content files, for two
 * reasons. A tier is a commercial decision that the owner should be able to
 * change at nine in the evening without a deployment; and the content files are
 * the thing that would be handed to another institute, which should not arrive
 * carrying one operator's pricing.
 *
 * Nothing on this page restricts anybody while the switch on Settings is off,
 * and the banner says so, because a screen full of "Premium" labels that do
 * nothing is otherwise alarming.
 */
export default async function AdminAccessPage() {
  const policy = await getAccessPolicy();
  const syllabus = getSyllabus();

  // The policy's tier map is only populated when gating is on -- it short
  // circuits otherwise -- so read the marks directly for display.
  const { data: rows, error } = await getAdminClient().from('content_access').select('slug, tier');
  if (isMissingTable(error)) {
    return (
      <div>
        <h2 className="text-lg">Access</h2>
        <div className="mt-6">
          <MigrationNotice migration="0005_access_tiers.sql" needs="content_access" />
        </div>
      </div>
    );
  }
  const marked = new Set((rows ?? []).filter((r) => r.tier === 'premium').map((r) => r.slug));

  const groups: { label: string; hint: string; items: TierItem[] }[] = [
    {
      label: 'Past papers',
      hint: 'Genuine NEC sittings, fully solved.',
      items: listPapers('past_paper').map((p) => ({
        slug: p.slug,
        kind: 'past_paper' as const,
        title: p.title,
        detail: p.examDate ?? p.slug,
      })),
    },
    {
      label: 'Model sets',
      hint: 'Authored to the current NEC pattern.',
      items: listPapers('model_set').map((p) => ({
        slug: p.slug,
        kind: 'model_set' as const,
        title: p.title,
        detail: p.examDate ?? p.slug,
      })),
    },
    {
      label: 'Practice banks',
      hint: 'One bank per chapter.',
      items: syllabus.chapters.map((c) => ({
        slug: `practice-${c.code}`,
        kind: 'practice' as const,
        title: `${c.no}. ${c.title}`,
        detail: c.code,
      })),
    },
    {
      label: 'Chapter theory',
      hint: 'Notes for every subchapter, grouped by chapter.',
      items: syllabus.chapters.map((c) => ({
        slug: `theory-${c.code}`,
        kind: 'theory' as const,
        title: `${c.no}. ${c.title}`,
        detail: `${c.subchapters.length} subchapters`,
      })),
    },
    {
      label: 'Quick revision',
      hint: 'The capsule decks.',
      items: syllabus.chapters.map((c) => ({
        slug: `revision-${c.code}`,
        kind: 'revision' as const,
        title: `${c.no}. ${c.title}`,
        detail: c.code,
      })),
    },
  ];

  const total = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <div>
      <h2 className="text-lg">Access</h2>
      <p className="mt-1 text-sm text-muted">
        Mark content premium here, then turn gating on from <strong>Settings</strong>. Anything not
        marked stays free, including anything added later.
      </p>

      <div
        className="mt-5 rounded-lg border border-soft p-4 text-sm"
        style={{ background: policy.premiumEnabled ? 'var(--accent-soft, #fde7e7)' : 'var(--sunken)' }}
      >
        {policy.premiumEnabled ? (
          <>
            <strong className="text-strong">Gating is ON.</strong> The {marked.size} marked{' '}
            {marked.size === 1 ? 'item is' : 'items are'} locked to entitled accounts and staff.
          </>
        ) : (
          <>
            <strong className="text-strong">Gating is OFF.</strong> These marks are recorded but not
            enforced — every one of the {total} items below is open to every signed-in account.
          </>
        )}
      </div>

      {groups.map((group) => (
        <section key={group.label} className="card mt-6 overflow-hidden">
          <div className="border-b border-soft bg-sunken px-4 py-3">
            <h3 className="text-sm font-semibold text-strong">{group.label}</h3>
            <p className="text-xs text-muted">
              {group.hint} · {group.items.filter((i) => marked.has(i.slug)).length} of{' '}
              {group.items.length} marked premium
            </p>
          </div>
          <div className="scroll-x">
            <table className="w-full text-sm">
              <tbody>
                {group.items.map((item) => (
                  <TierRow
                    key={item.slug}
                    item={item}
                    isPremium={marked.has(item.slug)}
                    setTier={setContentTier}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
