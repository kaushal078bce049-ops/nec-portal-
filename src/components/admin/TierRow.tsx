'use client';

import { useActionState } from 'react';

import type { AdminState } from '@/app/admin/actions';

type Action = (state: AdminState, formData: FormData) => Promise<AdminState>;

export interface TierItem {
  slug: string;
  kind: 'past_paper' | 'model_set' | 'practice' | 'theory' | 'revision' | 'daily';
  title: string;
  detail: string;
}

/** One piece of content, with the control that marks it free or premium. */
export function TierRow({
  item,
  isPremium,
  setTier,
}: {
  item: TierItem;
  isPremium: boolean;
  setTier: Action;
}) {
  const [state, action, pending] = useActionState<AdminState, FormData>(setTier, {});

  return (
    <tr className="border-b border-soft last:border-0">
      <td className="px-4 py-3">
        <span className="block text-sm font-medium text-strong">{item.title}</span>
        <span className="block text-xs text-muted">
          {item.detail} · <code>{item.slug}</code>
        </span>
        {state.error && (
          <span className="block text-xs" style={{ color: 'var(--accent)' }}>
            {state.error}
          </span>
        )}
      </td>
      <td className="px-3 py-3 text-right">
        <span
          className="rounded-full px-2.5 py-1 text-xs font-semibold"
          style={{
            background: isPremium ? 'var(--accent-soft, #fde7e7)' : 'var(--sunken)',
            color: isPremium ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          {isPremium ? 'Premium' : 'Free'}
        </span>
      </td>
      <td className="px-4 py-3 text-right">
        <form action={action}>
          <input type="hidden" name="slug" value={item.slug} />
          <input type="hidden" name="kind" value={item.kind} />
          <input type="hidden" name="tier" value={isPremium ? 'free' : 'premium'} />
          <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
            {pending ? '…' : isPremium ? 'Make free' : 'Make premium'}
          </button>
        </form>
      </td>
    </tr>
  );
}
