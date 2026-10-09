'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { audit } from '@/lib/security';
import { getAdminClient, getSessionUser } from '@/lib/supabase/server';

/**
 * Administrative mutations.
 *
 * Every action re-checks the caller's role from the database. The `/admin`
 * redirect in proxy.ts is convenience only — an action must never assume it was
 * reached through a guarded page, because a Server Action is an HTTP endpoint
 * that can be called directly.
 */

export interface AdminState {
  error?: string;
  notice?: string;
}

async function requireAdminUser() {
  const user = await getSessionUser();
  if (!user || user.role !== 'admin') return null;
  return user;
}

async function requireModeratorUser() {
  const user = await getSessionUser();
  if (!user || (user.role !== 'admin' && user.role !== 'moderator')) return null;
  return user;
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

const roleSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(['student', 'moderator', 'admin']),
});

export async function setUserRole(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdminUser();
  if (!admin) return { error: 'Not authorised.' };

  const parsed = roleSchema.safeParse({
    userId: formData.get('userId'),
    role: formData.get('role'),
  });
  if (!parsed.success) return { error: 'Invalid request.' };

  // Refuse to let the last admin demote themselves and lock everyone out.
  if (parsed.data.userId === admin.id && parsed.data.role !== 'admin') {
    const { count } = await getAdminClient()
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'admin');
    if ((count ?? 0) <= 1) {
      return { error: 'You are the only administrator — promote someone else first.' };
    }
  }

  const { error } = await getAdminClient()
    .from('profiles')
    .update({ role: parsed.data.role })
    .eq('id', parsed.data.userId);

  if (error) return { error: 'Could not change that role.' };

  await audit({
    actorId: admin.id,
    action: 'admin.user.role',
    target: parsed.data.userId,
    detail: { role: parsed.data.role },
  });
  revalidatePath('/admin/users');
  return { notice: `Role updated to ${parsed.data.role}.` };
}

const banSchema = z.object({
  userId: z.string().uuid(),
  banned: z.enum(['true', 'false']),
  reason: z.string().trim().max(500).optional(),
});

export async function setUserBanned(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdminUser();
  if (!admin) return { error: 'Not authorised.' };

  const parsed = banSchema.safeParse({
    userId: formData.get('userId'),
    banned: formData.get('banned'),
    reason: formData.get('reason') || undefined,
  });
  if (!parsed.success) return { error: 'Invalid request.' };
  if (parsed.data.userId === admin.id) return { error: 'You cannot ban yourself.' };

  const banning = parsed.data.banned === 'true';
  const { error } = await getAdminClient()
    .from('profiles')
    .update({
      is_banned: banning,
      banned_reason: banning ? (parsed.data.reason ?? 'No reason given') : null,
    })
    .eq('id', parsed.data.userId);

  if (error) return { error: 'Could not update that account.' };

  await audit({
    actorId: admin.id,
    action: banning ? 'admin.user.ban' : 'admin.user.unban',
    target: parsed.data.userId,
    detail: { reason: parsed.data.reason },
  });
  revalidatePath('/admin/users');
  return { notice: banning ? 'Account suspended.' : 'Account restored.' };
}

// ---------------------------------------------------------------------------
// Forum moderation
// ---------------------------------------------------------------------------

const threadModSchema = z.object({
  threadId: z.string().uuid(),
  operation: z.enum(['hide', 'restore', 'lock', 'unlock', 'pin', 'unpin']),
});

export async function moderateThread(formData: FormData): Promise<void> {
  const mod = await requireModeratorUser();
  if (!mod) return;

  const parsed = threadModSchema.safeParse({
    threadId: formData.get('threadId'),
    operation: formData.get('operation'),
  });
  if (!parsed.success) return;

  const patch: Record<string, unknown> = {};
  switch (parsed.data.operation) {
    case 'hide': patch.state = 'hidden'; break;
    case 'restore': patch.state = 'visible'; break;
    case 'lock': patch.is_locked = true; break;
    case 'unlock': patch.is_locked = false; break;
    case 'pin': patch.is_pinned = true; break;
    case 'unpin': patch.is_pinned = false; break;
  }

  await getAdminClient().from('forum_threads').update(patch).eq('id', parsed.data.threadId);
  await audit({
    actorId: mod.id,
    action: `admin.thread.${parsed.data.operation}`,
    target: parsed.data.threadId,
  });

  revalidatePath('/admin/moderation');
  revalidatePath(`/forum/thread/${parsed.data.threadId}`);
}

export async function moderatePost(formData: FormData): Promise<void> {
  const mod = await requireModeratorUser();
  if (!mod) return;

  const postId = String(formData.get('postId') ?? '');
  const operation = String(formData.get('operation') ?? '');
  if (!z.string().uuid().safeParse(postId).success) return;
  if (!['hide', 'restore'].includes(operation)) return;

  await getAdminClient()
    .from('forum_posts')
    .update({ state: operation === 'hide' ? 'hidden' : 'visible' })
    .eq('id', postId);

  await audit({ actorId: mod.id, action: `admin.post.${operation}`, target: postId });
  revalidatePath('/admin/moderation');
}

export async function resolveReport(formData: FormData): Promise<void> {
  const mod = await requireModeratorUser();
  if (!mod) return;

  const reportId = String(formData.get('reportId') ?? '');
  if (!z.string().uuid().safeParse(reportId).success) return;

  await getAdminClient()
    .from('forum_reports')
    .update({ resolved_at: new Date().toISOString(), resolved_by: mod.id })
    .eq('id', reportId);

  await audit({ actorId: mod.id, action: 'admin.report.resolve', target: reportId });
  revalidatePath('/admin/moderation');
}

// ---------------------------------------------------------------------------
// Settings and access tiers
// ---------------------------------------------------------------------------
//
// The portal is free. Everything below records intent -- which content WOULD be
// premium, and which accounts WOULD be entitled -- without any of it taking
// effect, because `premium_enabled` is false and src/lib/access.ts answers
// "allowed" before consulting a tier whenever that is so.
//
// Separating the marking from the switching is the point. Fifty pieces of
// content can be marked, reviewed and corrected over several sittings while the
// portal carries on exactly as it does now, and the moment of change is one
// deliberate action that can be undone just as quickly.

const SETTING_KEYS = ['premium_enabled'] as const;

const settingSchema = z.object({
  key: z.enum(SETTING_KEYS),
  value: z.enum(['true', 'false']),
});

export async function setAppSetting(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdminUser();
  if (!admin) return { error: 'Not authorised.' };

  const parsed = settingSchema.safeParse({
    key: formData.get('key'),
    value: formData.get('value'),
  });
  if (!parsed.success) return { error: 'Invalid request.' };

  const on = parsed.data.value === 'true';
  const { error } = await getAdminClient()
    .from('app_settings')
    .upsert(
      { key: parsed.data.key, value: on, updated_by: admin.id, updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    );

  if (error) return { error: 'Could not save that setting.' };

  await audit({
    actorId: admin.id,
    action: 'admin.setting.set',
    target: parsed.data.key,
    detail: { value: on },
  });
  revalidatePath('/admin/settings');
  revalidatePath('/admin/access');

  if (parsed.data.key === 'premium_enabled') {
    return {
      notice: on
        ? 'Premium gating is now ON. Content marked premium is locked for accounts without an entitlement.'
        : 'Premium gating is OFF. Every piece of content is open to every signed-in account.',
    };
  }
  return { notice: 'Setting saved.' };
}

const tierSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  kind: z.enum(['past_paper', 'model_set', 'practice', 'theory', 'revision', 'daily']),
  tier: z.enum(['free', 'premium']),
});

export async function setContentTier(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdminUser();
  if (!admin) return { error: 'Not authorised.' };

  const parsed = tierSchema.safeParse({
    slug: formData.get('slug'),
    kind: formData.get('kind'),
    tier: formData.get('tier'),
  });
  if (!parsed.success) return { error: 'Invalid request.' };

  const client = getAdminClient();

  // "free" is the default, so it is stored as the ABSENCE of a row rather than
  // as a row saying free. That keeps the table a list of what is restricted,
  // which is the thing an administrator wants to be able to read at a glance.
  const { error } =
    parsed.data.tier === 'free'
      ? await client.from('content_access').delete().eq('slug', parsed.data.slug)
      : await client.from('content_access').upsert(
          {
            slug: parsed.data.slug,
            kind: parsed.data.kind,
            tier: 'premium',
            updated_by: admin.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'slug' },
        );

  if (error) return { error: 'Could not change that tier.' };

  await audit({
    actorId: admin.id,
    action: 'admin.content.tier',
    target: parsed.data.slug,
    detail: { tier: parsed.data.tier, kind: parsed.data.kind },
  });
  revalidatePath('/admin/access');
  return { notice: `${parsed.data.slug} marked ${parsed.data.tier}.` };
}

const entitlementSchema = z.object({
  userId: z.string().uuid(),
  grant: z.enum(['true', 'false']),
  note: z.string().trim().max(300).optional(),
});

export async function setEntitlement(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdminUser();
  if (!admin) return { error: 'Not authorised.' };

  const parsed = entitlementSchema.safeParse({
    userId: formData.get('userId'),
    grant: formData.get('grant'),
    note: formData.get('note') || undefined,
  });
  if (!parsed.success) return { error: 'Invalid request.' };

  const client = getAdminClient();
  const granting = parsed.data.grant === 'true';

  const { error } = granting
    ? await client.from('entitlements').upsert(
        {
          user_id: parsed.data.userId,
          tier: 'premium',
          source: 'manual',
          note: parsed.data.note ?? null,
          granted_by: admin.id,
        },
        { onConflict: 'user_id,tier' },
      )
    : await client
        .from('entitlements')
        .delete()
        .eq('user_id', parsed.data.userId)
        .eq('tier', 'premium');

  if (error) return { error: 'Could not change that entitlement.' };

  await audit({
    actorId: admin.id,
    action: granting ? 'admin.entitlement.grant' : 'admin.entitlement.revoke',
    target: parsed.data.userId,
    detail: { note: parsed.data.note },
  });
  revalidatePath('/admin/users');
  return { notice: granting ? 'Premium access granted.' : 'Premium access removed.' };
}
