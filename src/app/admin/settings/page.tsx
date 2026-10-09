import { MigrationNotice, isMissingTable } from '@/components/admin/MigrationNotice';
import { getAccessPolicy } from '@/lib/access';
import { getAdminClient } from '@/lib/supabase/server';

import { PremiumSwitch } from './PremiumSwitch';

export const dynamic = 'force-dynamic';

/**
 * Settings an administrator can change without a deployment.
 *
 * At present that is one switch, and it is written up at length rather than
 * dropped in as a toggle, because turning it on is the single action on this
 * site that can take content away from someone who had it yesterday. Whoever
 * flips it should be able to see, on the same screen, exactly how much content
 * is marked and how many accounts would keep their access.
 */
export default async function AdminSettingsPage() {
  const policy = await getAccessPolicy();
  const client = getAdminClient();

  const [marks, ents, settingRow] = await Promise.all([
    client.from('content_access').select('*', { count: 'exact', head: true }).eq('tier', 'premium'),
    client.from('entitlements').select('*', { count: 'exact', head: true }).eq('tier', 'premium'),
    client.from('app_settings').select('updated_at').eq('key', 'premium_enabled').maybeSingle(),
  ]);

  // Migrations are run by hand, so this code can be live before its tables are.
  if (isMissingTable(settingRow.error) || isMissingTable(marks.error)) {
    return (
      <div>
        <h2 className="text-lg">Settings</h2>
        <div className="mt-6">
          <MigrationNotice
            migration="0005_access_tiers.sql"
            needs="app_settings, content_access and entitlements"
          />
        </div>
      </div>
    );
  }

  const { count: markedCount } = marks;
  const { count: entitledCount } = ents;
  const { data: setting } = settingRow;

  const marked = markedCount ?? 0;
  const entitled = entitledCount ?? 0;

  return (
    <div>
      <h2 className="text-lg">Settings</h2>
      <p className="mt-1 text-sm text-muted">
        Changes here take effect on the next page load. Every change is written to the audit log.
      </p>

      <section className="card mt-6 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-strong">Premium gating</h3>
            <p className="mt-1 text-sm text-muted">
              Whether the access tier recorded against a piece of content is consulted at all.
            </p>
          </div>
          <span
            className="rounded-full px-3 py-1 text-xs font-semibold"
            style={{
              background: policy.premiumEnabled ? 'var(--accent-soft, #fde7e7)' : 'var(--sunken)',
              color: policy.premiumEnabled ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            {policy.premiumEnabled ? 'ON — content is gated' : 'OFF — everything is free'}
          </span>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div className="rounded-lg bg-sunken p-4">
            <dt className="text-xs uppercase tracking-wide text-muted">Marked premium</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums text-strong">{marked}</dd>
          </div>
          <div className="rounded-lg bg-sunken p-4">
            <dt className="text-xs uppercase tracking-wide text-muted">Accounts entitled</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums text-strong">{entitled}</dd>
          </div>
          <div className="rounded-lg bg-sunken p-4">
            <dt className="text-xs uppercase tracking-wide text-muted">Last changed</dt>
            <dd className="mt-1 text-sm text-body">
              {setting?.updated_at ? new Date(setting.updated_at).toLocaleString() : 'never'}
            </dd>
          </div>
        </dl>

        {!policy.premiumEnabled && marked > 0 && (
          <p className="mt-5 rounded-lg border border-soft bg-sunken p-4 text-sm text-body">
            <strong className="text-strong">{marked}</strong>{' '}
            {marked === 1 ? 'item is' : 'items are'} marked premium and currently open to everyone.
            Turning the switch on would lock {marked === 1 ? 'it' : 'them'} to the {entitled}{' '}
            entitled {entitled === 1 ? 'account' : 'accounts'} and to staff.
          </p>
        )}

        {!policy.premiumEnabled && marked === 0 && (
          <p className="mt-5 rounded-lg border border-soft bg-sunken p-4 text-sm text-body">
            Nothing is marked premium yet, so turning this on would change nothing. Mark content on
            the <strong className="text-strong">Access</strong> tab first.
          </p>
        )}

        <div className="mt-6">
          <PremiumSwitch enabled={policy.premiumEnabled} marked={marked} entitled={entitled} />
        </div>

        <div className="mt-6 border-t border-soft pt-5 text-sm text-body">
          <h4 className="font-semibold text-strong">What this switch does not do</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li>It does not take payment. There is no gateway wired to this portal.</li>
            <li>
              It does not grant anybody access. Entitlements are granted by hand on the{' '}
              <strong className="text-strong">Users</strong> tab.
            </li>
            <li>
              It does not affect administrators or moderators, who are never gated out of content.
            </li>
            <li>
              It is fully reversible. Switching back off restores access instantly and loses no
              marking.
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
