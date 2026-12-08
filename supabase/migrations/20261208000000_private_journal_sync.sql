create table if not exists public.journal_snapshots (
  owner uuid primary key references auth.users (id) on delete cascade,
  version bigint not null default 1 check (version > 0),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.journal_snapshots enable row level security;

drop policy if exists "Users can read their own journal snapshot"
  on public.journal_snapshots;
create policy "Users can read their own journal snapshot"
  on public.journal_snapshots
  for select
  to authenticated
  using ((select auth.uid()) = owner);

revoke all on table public.journal_snapshots from public, anon, authenticated;
grant select on table public.journal_snapshots to authenticated;

create or replace function public.save_journal_snapshot(
  p_expected_version bigint,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_row public.journal_snapshots%rowtype;
  v_saved boolean := false;
begin
  if v_owner is null then
    raise exception 'Sign in before syncing your journal.';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Journal data must be a JSON object.';
  end if;

  insert into public.journal_snapshots (owner, version, payload, updated_at)
  values (v_owner, 1, p_payload, now())
  on conflict (owner) do update
    set version = public.journal_snapshots.version + 1,
        payload = excluded.payload,
        updated_at = now()
    where public.journal_snapshots.version = p_expected_version
  returning * into v_row;

  if found then
    v_saved := true;
  else
    select *
      into v_row
      from public.journal_snapshots
      where owner = v_owner;
  end if;

  if v_row.owner is null then
    raise exception 'Could not load the current journal snapshot.';
  end if;

  return jsonb_build_object(
    'saved', v_saved,
    'version', v_row.version,
    'payload', v_row.payload
  );
end;
$$;

revoke all on function public.save_journal_snapshot(bigint, jsonb)
  from public, anon;
grant execute on function public.save_journal_snapshot(bigint, jsonb)
  to authenticated;
