import Link from 'next/link';

/**
 * Shown where an admin screen needs a table that has not been created yet.
 *
 * Migrations on this project are applied by hand in the Supabase SQL editor, so
 * there is always a window between deploying code that reads a new table and
 * running the SQL that creates it. During that window the honest thing for the
 * page to do is say exactly which file is missing and where to run it, rather
 * than render an empty table that looks like "no data" or fail with a Postgres
 * error code the reader has to search for.
 *
 * Nothing about the rest of the site depends on these tables: access.ts treats
 * an unreadable policy as "everything is free", which is what the portal does
 * anyway.
 */
export function MigrationNotice({ migration, needs }: { migration: string; needs: string }) {
  return (
    <div className="card p-6">
      <h3 className="text-base font-semibold text-strong">This screen needs a database table</h3>
      <p className="mt-2 text-sm text-body">
        It reads <code>{needs}</code>, which does not exist in the database yet.
      </p>
      <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm text-body">
        <li>
          Open the Supabase dashboard for this project, then{' '}
          <strong className="text-strong">SQL Editor → New query</strong>.
        </li>
        <li>
          Paste the whole of <code>supabase/migrations/{migration}</code> and press{' '}
          <strong className="text-strong">Run</strong>.
        </li>
        <li>Reload this page.</li>
      </ol>
      <p className="mt-4 text-sm text-muted">
        The migration only adds tables — it changes nothing that already exists, and it leaves
        premium gating switched off. Until it is run, the portal behaves exactly as it does now:
        every piece of content is free to every signed-in account.
      </p>
      <Link href="/admin" className="btn btn-outline mt-5">
        Back to overview
      </Link>
    </div>
  );
}

/** Postgres `undefined_table`, which is how a missing migration presents. */
export function isMissingTable(error: { code?: string } | null | undefined): boolean {
  return error?.code === '42P01';
}
