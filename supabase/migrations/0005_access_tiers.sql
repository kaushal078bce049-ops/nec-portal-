-- =============================================================================
-- Access tiers, and the switch that turns them on
--
-- The portal is free. Every paper, bank, theory page and revision deck is open
-- to any signed-in account, and that is still true after this migration runs.
--
-- What this adds is the machinery to change that later without another
-- deployment: a per-item tier, and a single setting that decides whether the
-- tier is consulted at all. While `premium_enabled` is false the tier column is
-- inert -- it is recorded, it is shown in the admin screens, and nothing reads
-- it to deny anybody anything.
--
-- It is built this way round on purpose. Marking fifty pieces of content and
-- flipping a switch is reversible and can be checked before it affects a single
-- student. Writing the gate into each call site at the moment the owner decides
-- to charge is how people lock paying users out of what they paid for.
--
-- There is deliberately NO payment, pricing or subscription table here. Taking
-- money needs a gateway, a reconciliation story and a refund path, none of which
-- belong in a migration that is really about authorisation.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Settings
--
-- Key/value rather than a column per setting, because the alternative is a
-- migration every time the owner wants to change a number. The value is jsonb so
-- a setting can grow from a boolean into an object without a type change.
--
-- Readable by any signed-in account: the client needs to know whether premium is
-- on to decide what to show, and that fact is not a secret. Writable only by the
-- service role, which is what the admin actions use.
-- -----------------------------------------------------------------------------
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb       not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid        references public.profiles (id) on delete set null
);

comment on table public.app_settings is
  'Runtime settings an administrator can change without a deployment.';
comment on column public.app_settings.value is
  'Arbitrary JSON so a setting can gain structure later without a migration.';

-- The master switch. False means every tier check answers "allowed", which is
-- the behaviour the portal has today and the behaviour it keeps until somebody
-- deliberately changes this row.
insert into public.app_settings (key, value)
values ('premium_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- Per-item access
--
-- Keyed by the content slug rather than by a foreign key, because the content
-- itself lives in version-controlled JSON files and not in this database. A row
-- here is an OVERRIDE: content with no row is free, which means the default for
-- anything added later is open rather than locked. A new set appearing behind a
-- paywall because somebody forgot to mark it is a support ticket; a new set
-- appearing free by mistake is a day of lost revenue, and the two are not
-- equally bad.
-- -----------------------------------------------------------------------------
create table if not exists public.content_access (
  slug        text primary key,
  kind        text        not null check (kind in ('past_paper', 'model_set', 'practice', 'theory', 'revision', 'daily')),
  tier        text        not null default 'free' check (tier in ('free', 'premium')),
  note        text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid        references public.profiles (id) on delete set null
);

comment on table public.content_access is
  'Overrides the access tier of one piece of content. No row means free.';
comment on column public.content_access.tier is
  'Consulted only while app_settings.premium_enabled is true.';

create index if not exists content_access_kind_idx on public.content_access (kind);

-- -----------------------------------------------------------------------------
-- Entitlements
--
-- Which accounts may see premium content once the switch is on. Separate from
-- profiles because an entitlement has a lifetime and a reason, and because a
-- row here is evidence of a grant rather than a flag somebody toggled.
--
-- `expires_at` null means it does not expire, which is what a manual grant from
-- an administrator should normally be until there is a billing cycle to tie it
-- to.
-- -----------------------------------------------------------------------------
create table if not exists public.entitlements (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  tier        text        not null default 'premium' check (tier in ('premium')),
  source      text        not null default 'manual' check (source in ('manual', 'promotional', 'payment')),
  note        text,
  granted_at  timestamptz not null default now(),
  granted_by  uuid        references public.profiles (id) on delete set null,
  expires_at  timestamptz
);

comment on table public.entitlements is
  'Accounts allowed past a tier gate. Inert while premium_enabled is false.';
comment on column public.entitlements.source is
  'How the entitlement arose. "payment" exists for a future gateway to write.';

create index if not exists entitlements_user_idx on public.entitlements (user_id);
create unique index if not exists entitlements_active_uniq
  on public.entitlements (user_id, tier)
  where expires_at is null;

-- -----------------------------------------------------------------------------
-- Row level security
--
-- Read is open to signed-in accounts for settings and content tiers, because the
-- app has to render differently depending on both and neither is sensitive.
--
-- Entitlements are readable only by their owner or an administrator: which
-- accounts have been given free access, and why, is nobody else's business.
--
-- Nothing is writable by anon or authenticated at all. Every write goes through
-- a server action holding the service role, which re-checks the caller's role.
-- -----------------------------------------------------------------------------
alter table public.app_settings    enable row level security;
alter table public.content_access  enable row level security;
alter table public.entitlements    enable row level security;

drop policy if exists settings_select_signed_in on public.app_settings;
create policy settings_select_signed_in on public.app_settings
  for select to authenticated using (true);

drop policy if exists content_access_select_signed_in on public.content_access;
create policy content_access_select_signed_in on public.content_access
  for select to authenticated using (true);

drop policy if exists entitlements_select_own_or_admin on public.entitlements;
create policy entitlements_select_own_or_admin on public.entitlements
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'admin'
    )
  );

-- -----------------------------------------------------------------------------
-- Keep updated_at honest
-- -----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists app_settings_touch on public.app_settings;
create trigger app_settings_touch
  before update on public.app_settings
  for each row execute function public.touch_updated_at();

drop trigger if exists content_access_touch on public.content_access;
create trigger content_access_touch
  before update on public.content_access
  for each row execute function public.touch_updated_at();
