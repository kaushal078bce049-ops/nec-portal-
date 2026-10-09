'use client';

import { useActionState, useState } from 'react';

import { setAppSetting, type AdminState } from '@/app/admin/actions';

/**
 * The one control that can take content away from someone who had it.
 *
 * Turning it ON asks for confirmation and spells out the consequence in the
 * numbers that matter -- how much content locks, how many accounts keep it.
 * Turning it OFF does not ask, because that direction only ever gives access
 * back, and an administrator who has just realised they locked out their
 * students should not have to read a dialogue first.
 */
export function PremiumSwitch({
  enabled,
  marked,
  entitled,
}: {
  enabled: boolean;
  marked: number;
  entitled: number;
}) {
  const [state, action, pending] = useActionState<AdminState, FormData>(setAppSetting, {});
  const [confirming, setConfirming] = useState(false);

  const message = state.error ?? state.notice;

  if (enabled) {
    return (
      <div>
        <form action={action}>
          <input type="hidden" name="key" value="premium_enabled" />
          <input type="hidden" name="value" value="false" />
          <button type="submit" className="btn btn-outline" disabled={pending}>
            {pending ? 'Switching off…' : 'Turn premium gating OFF'}
          </button>
        </form>
        <p className="mt-2 text-xs text-muted">
          Opens every piece of content to every signed-in account, immediately.
        </p>
        {message && (
          <p className="mt-3 text-sm" style={{ color: state.error ? 'var(--accent)' : 'var(--positive)' }}>
            {message}
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      {!confirming ? (
        <button type="button" className="btn btn-outline" onClick={() => setConfirming(true)}>
          Turn premium gating ON…
        </button>
      ) : (
        <div className="rounded-lg border border-soft p-4">
          <p className="text-sm text-body">
            This will lock <strong className="text-strong">{marked}</strong>{' '}
            {marked === 1 ? 'item' : 'items'} to{' '}
            <strong className="text-strong">{entitled}</strong> entitled{' '}
            {entitled === 1 ? 'account' : 'accounts'} and to staff. Every other signed-in account
            loses access to {marked === 1 ? 'it' : 'them'} until you switch this back off.
          </p>
          {marked === 0 && (
            <p className="mt-2 text-sm text-muted">
              Nothing is marked premium, so this will not change what anyone can see.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <form action={action}>
              <input type="hidden" name="key" value="premium_enabled" />
              <input type="hidden" name="value" value="true" />
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {pending ? 'Switching on…' : 'Yes, turn gating on'}
              </button>
            </form>
            <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {message && (
        <p className="mt-3 text-sm" style={{ color: state.error ? 'var(--accent)' : 'var(--positive)' }}>
          {message}
        </p>
      )}
    </div>
  );
}
