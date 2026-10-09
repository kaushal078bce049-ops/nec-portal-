import 'server-only';

import { cache } from 'react';

import { getAdminClient, getSessionUser } from '@/lib/supabase/server';

/**
 * Who may see what.
 *
 * The portal is free and this module currently says yes to everything. It exists
 * so that when the owner decides to charge, the decision is made in one place
 * that is already wired into every call site, rather than in a dozen page
 * components written months apart.
 *
 * The whole thing hangs on one setting. While `premium_enabled` is false,
 * `canAccess` returns true before it has looked at a tier, an entitlement or a
 * user — so a mistake in the tier data cannot lock anybody out while the switch
 * is off, and turning the switch off is a complete and immediate rollback.
 *
 * Failure is open, deliberately. If the settings table cannot be read -- the
 * database is down, the migration has not run, the anon key is a placeholder --
 * the policy returned is "premium disabled", which means everybody keeps the
 * access they have today. The alternative, failing closed, would turn a brief
 * database problem into every student losing their revision material mid-exam.
 */

export type Tier = 'free' | 'premium';

export type ContentKind =
  | 'past_paper'
  | 'model_set'
  | 'practice'
  | 'theory'
  | 'revision'
  | 'daily';

export interface AccessPolicy {
  /** The master switch. False means every check below answers "allowed". */
  premiumEnabled: boolean;
  /** slug -> tier, for content an administrator has marked. Absent means free. */
  tiers: Map<string, Tier>;
  /** Whether the signed-in viewer holds an unexpired premium entitlement. */
  viewerIsPremium: boolean;
  /** Admins and moderators are never gated out of content. */
  viewerIsStaff: boolean;
}

export const FREE_POLICY: AccessPolicy = {
  premiumEnabled: false,
  tiers: new Map(),
  viewerIsPremium: false,
  viewerIsStaff: false,
};

/**
 * Read the policy once per request.
 *
 * `cache` is React's per-request memo, not a cross-request cache: a change made
 * in the admin screens is visible on the very next page load, which is what an
 * administrator expects after flipping a switch. The queries are two indexed
 * reads of small tables, so there is nothing here worth caching for longer at
 * the cost of surprising whoever just changed a setting.
 */
export const getAccessPolicy = cache(async (): Promise<AccessPolicy> => {
  try {
    const admin = getAdminClient();

    const { data: setting } = await admin
      .from('app_settings')
      .select('value')
      .eq('key', 'premium_enabled')
      .maybeSingle();

    const premiumEnabled = setting?.value === true || setting?.value === 'true';

    // Nothing else is worth fetching while the gate is open: the tier map and
    // the viewer's entitlement cannot change the answer.
    if (!premiumEnabled) return FREE_POLICY;

    const user = await getSessionUser();
    const viewerIsStaff = user?.role === 'admin' || user?.role === 'moderator';

    const { data: rows } = await admin.from('content_access').select('slug, tier');
    const tiers = new Map<string, Tier>();
    for (const row of rows ?? []) {
      if (row.tier === 'premium') tiers.set(row.slug, 'premium');
    }

    let viewerIsPremium = false;
    if (user) {
      const { data: ent } = await admin
        .from('entitlements')
        .select('id, expires_at')
        .eq('user_id', user.id)
        .eq('tier', 'premium');
      viewerIsPremium = (ent ?? []).some(
        (e) => !e.expires_at || new Date(e.expires_at).getTime() > Date.now(),
      );
    }

    return { premiumEnabled, tiers, viewerIsPremium, viewerIsStaff };
  } catch {
    // See the note at the top: a policy that cannot be read is a policy that
    // does not restrict. Never turn an outage into a lockout.
    return FREE_POLICY;
  }
});

/**
 * Narrow a set of entitlement rows to the ones still in force.
 *
 * Lives here rather than in the admin page because reading the clock is an
 * impure call, and React's purity rule forbids one anywhere in a component
 * body -- reasonably, since a component may be rendered more than once per
 * request and should not get two different answers. Asking this module is also
 * the right shape: whether an entitlement is live is an access question.
 */
export function activeEntitlements<T extends { user_id: string; expires_at: string | null }>(
  rows: T[] | null | undefined,
): Set<string> {
  const now = Date.now();
  const live = new Set<string>();
  for (const row of rows ?? []) {
    if (!row.expires_at || new Date(row.expires_at).getTime() > now) live.add(row.user_id);
  }
  return live;
}

/** Whether a viewer under this policy may open a piece of content. */
export function canAccess(policy: AccessPolicy, slug: string): boolean {
  if (!policy.premiumEnabled) return true;
  if (policy.tiers.get(slug) !== 'premium') return true;
  return policy.viewerIsPremium || policy.viewerIsStaff;
}

/** The tier recorded against a slug, whether or not the gate is switched on. */
export function tierOf(policy: AccessPolicy, slug: string): Tier {
  return policy.tiers.get(slug) ?? 'free';
}

/**
 * Convenience for a page that only needs the one answer.
 * Reads the policy itself, so it is safe to call from anywhere on the server.
 */
export async function viewerCanAccess(slug: string): Promise<boolean> {
  return canAccess(await getAccessPolicy(), slug);
}
