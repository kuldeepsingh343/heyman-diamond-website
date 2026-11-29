-- Migration: Bulk inventory transactions, undo history, and Flomiz sync lock protection
-- DO NOT APPLY WITHOUT EXPLICIT USER APPROVAL (User will apply manually to TEST first)

-- 1. Add sync lock columns to protect manual prices and statuses from Flomiz sync overwrites
alter table public.diamonds_inventory
  add column if not exists price_locked boolean not null default false,
  add column if not exists status_locked boolean not null default false;

create index if not exists idx_diamonds_inventory_price_locked
  on public.diamonds_inventory (price_locked)
  where price_locked = true;

-- 2. Audit & undo snapshot table for atomic bulk actions (max 5,000 rows per batch)
create table if not exists public.diamond_bulk_batches (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (
    action in (
      'bulk_price_update',
      'bulk_discount_update',
      'bulk_status_update',
      'bulk_soft_delete',
      'bulk_unlock',
      'bulk_undo'
    )
  ),
  summary text not null default '',
  affected_count integer not null default 0 check (affected_count >= 0 and affected_count <= 5000),
  changes jsonb not null default '[]'::jsonb,
  undone_at timestamptz default null,
  undone_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_diamond_bulk_batches_created_at
  on public.diamond_bulk_batches (created_at desc);

alter table public.diamond_bulk_batches enable row level security;

grant all privileges on table public.diamond_bulk_batches to service_role, postgres;
revoke all on table public.diamond_bulk_batches from anon, authenticated;

-- 3. Atomic single-transaction RPC for applying bulk updates & bulk soft deletes
-- Note: bulk_undo is intentionally disallowed here and handled only by undo_diamond_bulk_batch.
create or replace function public.apply_diamond_bulk_batch(
  p_actor_user_id uuid,
  p_action text,
  p_summary text,
  p_updates jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch_id uuid := pg_catalog.gen_random_uuid();
  v_now timestamptz := pg_catalog.now();
  v_input_count integer;
  v_found_count integer;
  v_conflict_skus text;
  v_count integer;
  v_changes jsonb;
begin
  if p_action is null or p_action not in (
    'bulk_price_update',
    'bulk_discount_update',
    'bulk_status_update',
    'bulk_soft_delete',
    'bulk_unlock'
  ) then
    raise exception 'Invalid bulk action: %', coalesce(p_action, '<null>');
  end if;

  if p_updates is null or pg_catalog.jsonb_typeof(p_updates) <> 'array' then
    raise exception 'Bulk update payload must be a JSON array.';
  end if;

  v_input_count := pg_catalog.jsonb_array_length(p_updates);
  if v_input_count = 0 then
    raise exception 'Bulk update payload cannot be empty.';
  end if;
  if v_input_count > 5000 then
    raise exception 'Batch size % exceeds the maximum allowed limit of 5,000 rows.', v_input_count;
  end if;

  -- Lock all target rows in deterministic ID order to prevent concurrent modifications/deadlocks
  perform d.id
  from public.diamonds_inventory d
  join (
    select distinct (e ->> 'id')::uuid as id
    from pg_catalog.jsonb_array_elements(p_updates) as e
  ) req on req.id = d.id
  order by d.id
  for update of d;

  -- Verify every requested ID exists and none were duplicated
  select pg_catalog.count(distinct (e ->> 'id')::uuid)
  into v_found_count
  from pg_catalog.jsonb_array_elements(p_updates) as e
  join public.diamonds_inventory d on d.id = (e ->> 'id')::uuid;

  if v_found_count <> v_input_count then
    raise exception 'One or more target diamonds were not found or were duplicated (% found vs % requested).', v_found_count, v_input_count;
  end if;

  -- Verify every update row carries a non-null expected_updated_at timestamp from the preview
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_updates) as e
    where not (e ? 'expected_updated_at')
       or nullif(e ->> 'expected_updated_at', '') is null
  ) then
    raise exception 'Concurrency error: every update must include a valid expected_updated_at from the preview snapshot.';
  end if;

  -- Compare updated_at as timestamptz (never text) against raw DB timestamp from preview
  select pg_catalog.string_agg(d.sku, ', ' order by d.sku)
  into v_conflict_skus
  from pg_catalog.jsonb_array_elements(p_updates) as e
  join public.diamonds_inventory d on d.id = (e ->> 'id')::uuid
  where d.updated_at <> (e ->> 'expected_updated_at')::timestamptz;

  if v_conflict_skus is not null then
    raise exception 'Conflict: diamond(s) were modified after preview: %. Please run preview again.', v_conflict_skus;
  end if;

  -- Apply set-based atomic update and build changes snapshot via jsonb_agg
  with req as (
    select
      (e ->> 'id')::uuid as id,
      e as patch
    from pg_catalog.jsonb_array_elements(p_updates) as e
  ),
  before_snap as (
    select
      d.id,
      d.sku,
      r.patch,
      pg_catalog.jsonb_build_object(
        'customer_price', d.customer_price,
        'customer_discount_price', d.customer_discount_price,
        'customer_discount_percent', d.customer_discount_percent,
        'dealer_price', d.dealer_price,
        'dealer_discount_price', d.dealer_discount_price,
        'dealer_discount_percent', d.dealer_discount_percent,
        'status', d.status,
        'deleted_at', d.deleted_at,
        'deleted_by', d.deleted_by,
        'price_locked', d.price_locked,
        'status_locked', d.status_locked
      ) as before_json
    from public.diamonds_inventory d
    join req r on r.id = d.id
  ),
  upd as (
    update public.diamonds_inventory d
    set
      customer_price = case
        when p_action in ('bulk_price_update', 'bulk_discount_update')
             and (b.patch ? 'customer_price')
             and nullif(b.patch ->> 'customer_price', '') is not null
          then (b.patch ->> 'customer_price')::numeric
        else d.customer_price
      end,
      customer_discount_price = case
        when p_action in ('bulk_price_update', 'bulk_discount_update')
             and (b.patch ? 'customer_discount_price')
          then nullif(b.patch ->> 'customer_discount_price', '')::numeric
        else d.customer_discount_price
      end,
      customer_discount_percent = case
        when p_action in ('bulk_price_update', 'bulk_discount_update')
             and (b.patch ? 'customer_discount_percent')
          then nullif(b.patch ->> 'customer_discount_percent', '')::numeric
        else d.customer_discount_percent
      end,
      dealer_price = case
        when p_action in ('bulk_price_update', 'bulk_discount_update')
             and (b.patch ? 'dealer_price')
             and nullif(b.patch ->> 'dealer_price', '') is not null
          then (b.patch ->> 'dealer_price')::numeric
        else d.dealer_price
      end,
      dealer_discount_price = case
        when p_action in ('bulk_price_update', 'bulk_discount_update')
             and (b.patch ? 'dealer_discount_price')
          then nullif(b.patch ->> 'dealer_discount_price', '')::numeric
        else d.dealer_discount_price
      end,
      dealer_discount_percent = case
        when p_action in ('bulk_price_update', 'bulk_discount_update')
             and (b.patch ? 'dealer_discount_percent')
          then nullif(b.patch ->> 'dealer_discount_percent', '')::numeric
        else d.dealer_discount_percent
      end,
      status = case
        when p_action = 'bulk_soft_delete' then 'hidden'
        when p_action = 'bulk_status_update' and nullif(b.patch ->> 'status', '') is not null
          then (b.patch ->> 'status')
        else d.status
      end,
      deleted_at = case
        when p_action = 'bulk_soft_delete' then v_now
        else d.deleted_at
      end,
      deleted_by = case
        when p_action = 'bulk_soft_delete' then p_actor_user_id
        else d.deleted_by
      end,
      price_locked = case
        when p_action = 'bulk_unlock' then false
        when p_action in ('bulk_price_update', 'bulk_discount_update') then true
        else d.price_locked
      end,
      status_locked = case
        when p_action = 'bulk_unlock' then false
        when p_action in ('bulk_status_update', 'bulk_soft_delete') then true
        else d.status_locked
      end,
      updated_at = v_now
    from before_snap b
    where d.id = b.id
    returning
      d.id,
      b.sku,
      b.before_json,
      pg_catalog.jsonb_build_object(
        'customer_price', d.customer_price,
        'customer_discount_price', d.customer_discount_price,
        'customer_discount_percent', d.customer_discount_percent,
        'dealer_price', d.dealer_price,
        'dealer_discount_price', d.dealer_discount_price,
        'dealer_discount_percent', d.dealer_discount_percent,
        'status', d.status,
        'deleted_at', d.deleted_at,
        'deleted_by', d.deleted_by,
        'price_locked', d.price_locked,
        'status_locked', d.status_locked
      ) as after_json
  )
  select
    pg_catalog.count(*)::integer,
    coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', u.id,
          'sku', u.sku,
          'before', u.before_json,
          'after', u.after_json
        )
      ),
      '[]'::jsonb
    )
  into v_count, v_changes
  from upd u;

  insert into public.diamond_bulk_batches (
    id,
    actor_user_id,
    action,
    summary,
    affected_count,
    changes,
    created_at
  ) values (
    v_batch_id,
    p_actor_user_id,
    p_action,
    coalesce(p_summary, ''),
    v_count,
    v_changes,
    v_now
  );

  insert into public.audit_log (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    metadata,
    created_at
  ) values (
    p_actor_user_id,
    p_action,
    'diamond',
    v_batch_id,
    pg_catalog.jsonb_build_object(
      'batch_id', v_batch_id,
      'affected_count', v_count,
      'summary', coalesce(p_summary, '')
    ),
    v_now
  );

  return pg_catalog.jsonb_build_object(
    'batch_id', v_batch_id,
    'affected_count', v_count,
    'created_at', v_now
  );
end;
$$;

-- 4. Atomic single-transaction RPC for undoing a bulk batch
-- Only restores if every row's updated_at still matches the batch created_at (timestamptz equality).
create or replace function public.undo_diamond_bulk_batch(
  p_actor_user_id uuid,
  p_batch_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch record;
  v_now timestamptz := pg_catalog.now();
  v_batch_len integer;
  v_locked_count integer;
  v_changed_skus text;
  v_restored_count integer;
begin
  select *
  into v_batch
  from public.diamond_bulk_batches b
  where b.id = p_batch_id
  for update;

  if not found then
    raise exception 'Bulk batch % not found.', p_batch_id;
  end if;

  if v_batch.undone_at is not null then
    raise exception 'This bulk action has already been undone.';
  end if;

  v_batch_len := pg_catalog.jsonb_array_length(v_batch.changes);
  if v_batch_len = 0 then
    raise exception 'Bulk batch % contains no changes to undo.', p_batch_id;
  end if;
  if v_batch_len > 5000 then
    raise exception 'Bulk batch % exceeds 5,000 rows.', p_batch_id;
  end if;

  -- Lock all rows in deterministic ID order
  perform d.id
  from public.diamonds_inventory d
  join (
    select (c ->> 'id')::uuid as id
    from pg_catalog.jsonb_array_elements(v_batch.changes) as c
  ) req on req.id = d.id
  order by d.id
  for update of d;

  select pg_catalog.count(*)
  into v_locked_count
  from pg_catalog.jsonb_array_elements(v_batch.changes) as c
  join public.diamonds_inventory d on d.id = (c ->> 'id')::uuid;

  if v_locked_count <> v_batch_len then
    raise exception 'Undo blocked: one or more diamonds from batch % no longer exist.', p_batch_id;
  end if;

  -- Block undo if ANY row was subsequently modified (updated_at <> batch.created_at)
  select pg_catalog.string_agg(coalesce(d.sku, c ->> 'sku'), ', ' order by coalesce(d.sku, c ->> 'sku'))
  into v_changed_skus
  from pg_catalog.jsonb_array_elements(v_batch.changes) as c
  join public.diamonds_inventory d on d.id = (c ->> 'id')::uuid
  where d.updated_at <> v_batch.created_at;

  if v_changed_skus is not null then
    raise exception 'Undo blocked: the following diamond(s) were modified after this batch: %', v_changed_skus;
  end if;

  with restore_rows as (
    select
      (c ->> 'id')::uuid as id,
      (c -> 'before') as b
    from pg_catalog.jsonb_array_elements(v_batch.changes) as c
  ),
  restored as (
    update public.diamonds_inventory d
    set
      customer_price = (r.b ->> 'customer_price')::numeric,
      customer_discount_price = nullif(r.b ->> 'customer_discount_price', '')::numeric,
      customer_discount_percent = nullif(r.b ->> 'customer_discount_percent', '')::numeric,
      dealer_price = (r.b ->> 'dealer_price')::numeric,
      dealer_discount_price = nullif(r.b ->> 'dealer_discount_price', '')::numeric,
      dealer_discount_percent = nullif(r.b ->> 'dealer_discount_percent', '')::numeric,
      status = r.b ->> 'status',
      deleted_at = nullif(r.b ->> 'deleted_at', '')::timestamptz,
      deleted_by = nullif(r.b ->> 'deleted_by', '')::uuid,
      price_locked = coalesce((r.b ->> 'price_locked')::boolean, false),
      status_locked = coalesce((r.b ->> 'status_locked')::boolean, false),
      updated_at = v_now
    from restore_rows r
    where d.id = r.id
    returning d.id
  )
  select pg_catalog.count(*)::integer
  into v_restored_count
  from restored;

  update public.diamond_bulk_batches
  set
    undone_at = v_now,
    undone_by = p_actor_user_id
  where id = p_batch_id;

  insert into public.audit_log (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    metadata,
    created_at
  ) values (
    p_actor_user_id,
    'bulk_undo',
    'diamond',
    p_batch_id,
    pg_catalog.jsonb_build_object(
      'undone_batch_id', p_batch_id,
      'restored_count', v_restored_count
    ),
    v_now
  );

  return pg_catalog.jsonb_build_object(
    'batch_id', p_batch_id,
    'restored_count', v_restored_count,
    'undone_at', v_now
  );
end;
$$;

revoke all on function public.apply_diamond_bulk_batch(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.apply_diamond_bulk_batch(uuid, text, text, jsonb) to service_role, postgres;

revoke all on function public.undo_diamond_bulk_batch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.undo_diamond_bulk_batch(uuid, uuid) to service_role, postgres;
