-- FEAT-006: term plans, personal or shared with the creator's family. Modelled on events.
-- The plan itself is a versioned JSON document; the phone validates its inner shape.

create table public.term_plans (
  id          uuid primary key, -- generated on the device so offline creates work
  owner_id    uuid references public.profiles on delete set null, -- null = former member
  family_id   uuid references public.families on delete cascade,
  visibility  text not null default 'personal' check (visibility in ('personal', 'shared')),
  year        int not null,
  term        int not null,
  doc         jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles on delete set null,
  deleted_at  timestamptz,
  constraint term_plans_year_range check (year between 2020 and 2100),
  constraint term_plans_term_range check (term between 1 and 4),
  constraint term_plans_doc_is_object check (jsonb_typeof(doc) = 'object'),
  constraint term_plans_doc_size check (octet_length(doc::text) <= 262144), -- 256 KB
  constraint term_plans_shared_has_family check ((visibility = 'shared') = (family_id is not null)),
  constraint term_plans_orphans_are_shared check (owner_id is not null or visibility = 'shared')
);

create index term_plans_family_updated_idx on public.term_plans (family_id, updated_at);
create index term_plans_owner_updated_idx on public.term_plans (owner_id, updated_at);

create function public.term_plans_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Visibility decides the family: personal has none, shared uses the caller's.
  if new.visibility = 'personal' then
    new.family_id := null;
  elsif new.family_id is null then
    new.family_id := public.my_family_id();
    if new.family_id is null then
      raise exception 'not_in_family' using errcode = 'P0001';
    end if;
  end if;

  -- The server owns the timestamps; sync orders by updated_at.
  new.updated_at := clock_timestamp();
  if tg_op = 'INSERT' then
    new.created_at := new.updated_at;
  else
    new.created_at := old.created_at;
  end if;

  -- Rules for app users. Functions running as the table owner (leaving a family,
  -- deleting an account) and foreign-key cascades skip these.
  if current_user = 'authenticated' then
    new.updated_by := auth.uid();
    if tg_op = 'UPDATE' then
      if new.id is distinct from old.id then
        raise exception 'id_cannot_change' using errcode = '42501';
      end if;
      if new.owner_id is distinct from old.owner_id then
        raise exception 'owner_cannot_change' using errcode = '42501';
      end if;
      if old.visibility = 'shared' and new.visibility = 'personal'
         and old.owner_id is distinct from auth.uid() then
        raise exception 'only_creator_can_make_personal' using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end $$;

create trigger term_plans_guard
  before insert or update on public.term_plans
  for each row execute function public.term_plans_guard();

alter table public.term_plans enable row level security;

-- Personal: only the creator. Shared: everyone currently in that family.
create policy term_plans_select on public.term_plans for select to authenticated
  using ((visibility = 'personal' and owner_id = auth.uid())
      or (visibility = 'shared' and family_id = public.my_family_id()));

create policy term_plans_insert on public.term_plans for insert to authenticated
  with check (owner_id = auth.uid()
          and (visibility = 'personal' or family_id = public.my_family_id()));

create policy term_plans_update on public.term_plans for update to authenticated
  using ((visibility = 'personal' and owner_id = auth.uid())
      or (visibility = 'shared' and family_id = public.my_family_id()))
  with check ((visibility = 'personal' and owner_id = auth.uid())
           or (visibility = 'shared' and family_id = public.my_family_id()));

-- No hard deletes from the app: set deleted_at so other devices hear about it.
revoke all on public.term_plans from anon, authenticated;
grant select, insert, update on public.term_plans to authenticated;

-- Live updates for the app (RLS still applies to Realtime). The events migration
-- created the publication.
alter publication supabase_realtime add table public.term_plans;

-- Leaving a family: unchanged, except the last member's shared term plans now become
-- personal alongside their events (otherwise the family delete would cascade them away).
-- create or replace keeps the existing grants and revokes.
create or replace function public._remove_from_family(p_user uuid, p_required_owner uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  fam uuid;
  next_owner uuid;
begin
  -- Lock order everywhere: profile row, then family row.
  select family_id into fam from public.profiles where id = p_user for no key update;
  if fam is null then
    return;
  end if;
  perform 1 from public.families where id = fam for update;

  -- remove_member passes the caller; check ownership only once the family is locked.
  if p_required_owner is not null
     and (p_user = p_required_owner
          or not exists (select 1 from public.families where id = fam and owner_id = p_required_owner)) then
    raise exception 'not_family_owner' using errcode = 'P0001';
  end if;

  update public.profiles set family_id = null, joined_family_at = null
   where id = p_user and family_id = fam;

  select id into next_owner from public.profiles
   where family_id = fam
   order by joined_family_at, id
   limit 1;

  if next_owner is null then
    update public.events set visibility = 'personal'
     where family_id = fam and owner_id = p_user;
    update public.term_plans set visibility = 'personal'
     where family_id = fam and owner_id = p_user;
    delete from public.families where id = fam;
  else
    update public.families set owner_id = next_owner
     where id = fam and owner_id = p_user;
  end if;
end $$;

-- Deleting an account: unchanged, except the caller's personal term plans are deleted
-- too. Shared term plans stay with the family with owner_id null, like shared events.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  -- Leave first: if this was the last member, their shared events become personal
  -- and are then deleted with the rest.
  perform public._remove_from_family(uid);
  -- The cascade delete of our profile below needs this lock anyway; taking it here
  -- stops a write from this user's other device slipping in between. A shared-event
  -- insert from that device can still race this (Postgres aborts one side with
  -- 40P01); the app should treat that as retryable.
  perform 1 from public.profiles where id = uid for update;
  delete from public.events where owner_id = uid and visibility = 'personal';
  delete from public.term_plans where owner_id = uid and visibility = 'personal';
  -- Cascades to profiles; events.owner_id and updated_by become null.
  delete from auth.users where id = uid;
end $$;
