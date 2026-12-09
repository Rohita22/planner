-- Shared folders. Run AFTER schema.sql: Supabase > SQL Editor > paste everything > Run. Safe to run again.
-- Run this BEFORE turning "Allow new users to sign up" back on: it is what limits sign-up to invited people.

-- ---------- Tables ----------
create table if not exists public.folder_members (
  folder_id uuid not null references public.folders (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  owner_email text not null,
  role text not null check (role in ('view', 'edit')),
  created_at timestamptz not null default now(),
  primary key (folder_id, user_id)
);

-- One link per person: random, works once, expires after 7 days
create table if not exists public.folder_invites (
  token uuid primary key default gen_random_uuid(),
  folder_id uuid not null references public.folders (id) on delete cascade,
  role text not null check (role in ('view', 'edit')),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  claimed_by uuid,
  used_at timestamptz
);

-- An invite can also be addressed to one email address, so it shows up as a notification in the app
alter table public.folder_invites add column if not exists invitee_email text;
alter table public.folder_invites add column if not exists declined_at timestamptz;

-- The person who runs this planner: only their invites let someone create an account
create table if not exists public.app_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references auth.users (id) on delete cascade
);
insert into public.app_owner (user_id) select id from auth.users order by created_at limit 1
  on conflict do nothing;

-- ---------- Who may do what ----------
-- The owner of a folder is whoever owns the top folder above it
create or replace function public.tree_owner(folder uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select id, parent_id, user_id from public.folders where id = folder
    union
    select f.id, f.parent_id, f.user_id from public.folders f join up on f.id = up.parent_id
  )
  select user_id from up where parent_id is null
$$;

-- 'edit', 'view' or nothing: the best access given to me on this folder or any folder above it
create or replace function public.member_role(folder uuid) returns text
language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select id, parent_id from public.folders where id = folder
    union
    select f.id, f.parent_id from public.folders f join up on f.id = up.parent_id
  )
  select m.role from up join public.folder_members m on m.folder_id = up.id
  where m.user_id = auth.uid() order by (m.role = 'edit') desc limit 1
$$;

create or replace function public.direct_role(folder uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.folder_members where folder_id = folder and user_id = auth.uid()
$$;

-- ---------- Rules that apply to every change ----------
create or replace function public.guard_item() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  parent uuid;
  old_parent uuid;
begin
  if tg_op = 'DELETE' then
    if tg_table_name = 'folders' and me is not null and me <> old.user_id and public.direct_role(old.id) is not null then
      raise exception 'Only the owner can delete a shared folder';
    end if;
    return old;
  end if;

  if tg_table_name = 'folders' then parent := new.parent_id; else parent := new.folder_id; end if;

  if tg_op = 'INSERT' then
    -- Everything inside a folder belongs to that folder's owner
    if parent is not null then new.user_id := public.tree_owner(parent);
    elsif me is not null then new.user_id := me;
    end if;
    return new;
  end if;

  new.user_id := old.user_id;
  if me is null then return new; end if;
  if tg_table_name = 'folders' then
    old_parent := old.parent_id;
    if me <> old.user_id and public.direct_role(old.id) is not null then
      raise exception 'Only the owner can rename or move a shared folder';
    end if;
    if parent is not null and exists (
      with recursive up as (
        select id, parent_id from public.folders where id = parent
        union
        select f.id, f.parent_id from public.folders f join up on f.id = up.parent_id
      ) select 1 from up where id = old.id
    ) then
      raise exception 'A folder cannot go inside itself';
    end if;
  else
    old_parent := old.folder_id;
  end if;
  if parent is distinct from old_parent then
    if parent is null and me <> old.user_id then raise exception 'Only the owner can move things out of a shared folder'; end if;
    if parent is not null and public.tree_owner(parent) <> old.user_id then
      raise exception 'Things cannot move between two people''s folders. Make a copy instead';
    end if;
  end if;
  return new;
end $$;

-- A file's storage path can only be introduced by the person who uploaded it,
-- so nobody can gain access to a file by writing its path into their own folder
create or replace function public.guard_paths() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mine text := auth.uid()::text || '/%';
begin
  if auth.uid() is null then return new; end if;
  if tg_table_name = 'files' then
    if tg_op = 'UPDATE' then
      if new.path is distinct from old.path then raise exception 'A file path cannot change'; end if;
    elsif new.path not like mine then
      raise exception 'That file is not yours';
    end if;
  elsif exists (
    select 1 from jsonb_array_elements(coalesce(new.content -> 'files', '[]'::jsonb)) f
    where coalesce(f ->> 'path', '') not like mine
      and not (tg_op = 'UPDATE' and coalesce(old.content -> 'files', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('path', f ->> 'path')))
  ) then
    raise exception 'That attachment is not yours';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['folders', 'files', 'pages'] loop
    execute format('drop trigger if exists guard_item on public.%I', t);
    execute format('create trigger guard_item before insert or update or delete on public.%I for each row execute function public.guard_item()', t);
  end loop;
  foreach t in array array['files', 'pages'] loop
    execute format('drop trigger if exists guard_paths on public.%I', t);
    execute format('create trigger guard_paths before insert or update on public.%I for each row execute function public.guard_paths()', t);
  end loop;
end $$;

-- ---------- Row Level Security ----------
drop policy if exists "own rows" on public.folders;
drop policy if exists "see" on public.folders;
drop policy if exists "add" on public.folders;
drop policy if exists "change" on public.folders;
drop policy if exists "remove" on public.folders;
create policy "see" on public.folders for select to authenticated
  using (user_id = (select auth.uid()) or public.direct_role(id) is not null or public.member_role(parent_id) is not null);
create policy "add" on public.folders for insert to authenticated
  with check (user_id = (select auth.uid()) or public.member_role(parent_id) = 'edit');
create policy "change" on public.folders for update to authenticated
  using (user_id = (select auth.uid()) or public.member_role(id) = 'edit')
  with check (user_id = (select auth.uid()) or public.direct_role(id) = 'edit' or public.member_role(parent_id) = 'edit');
create policy "remove" on public.folders for delete to authenticated
  using (user_id = (select auth.uid()) or public.member_role(id) = 'edit');

do $$
declare t text;
begin
  foreach t in array array['files', 'pages'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('drop policy if exists "see" on public.%I', t);
    execute format('drop policy if exists "add" on public.%I', t);
    execute format('drop policy if exists "change" on public.%I', t);
    execute format('drop policy if exists "remove" on public.%I', t);
    execute format('create policy "see" on public.%I for select to authenticated
      using (user_id = (select auth.uid()) or public.member_role(folder_id) is not null)', t);
    execute format('create policy "add" on public.%I for insert to authenticated
      with check (user_id = (select auth.uid()) or public.member_role(folder_id) = ''edit'')', t);
    execute format('create policy "change" on public.%I for update to authenticated
      using (user_id = (select auth.uid()) or public.member_role(folder_id) = ''edit'')
      with check (user_id = (select auth.uid()) or public.member_role(folder_id) = ''edit'')', t);
    execute format('create policy "remove" on public.%I for delete to authenticated
      using (user_id = (select auth.uid()) or public.member_role(folder_id) = ''edit'')', t);
  end loop;
end $$;

alter table public.folder_members enable row level security;
alter table public.folder_invites enable row level security;
alter table public.app_owner enable row level security;
revoke all on public.folder_members, public.folder_invites, public.app_owner from anon, authenticated;
grant select, delete on public.folder_members to authenticated;
grant update (role) on public.folder_members to authenticated;
grant select, insert, delete on public.folder_invites to authenticated;

drop policy if exists "see" on public.folder_members;
drop policy if exists "change" on public.folder_members;
drop policy if exists "remove" on public.folder_members;
create policy "see" on public.folder_members for select to authenticated
  using (user_id = (select auth.uid()) or public.tree_owner(folder_id) = (select auth.uid()) or public.member_role(folder_id) is not null);
create policy "change" on public.folder_members for update to authenticated
  using (public.tree_owner(folder_id) = (select auth.uid()));
create policy "remove" on public.folder_members for delete to authenticated
  using (user_id = (select auth.uid()) or public.tree_owner(folder_id) = (select auth.uid()));

drop policy if exists "owner" on public.folder_invites;
create policy "owner" on public.folder_invites for all to authenticated
  using (public.tree_owner(folder_id) = (select auth.uid()))
  with check (public.tree_owner(folder_id) = (select auth.uid()) and created_by = (select auth.uid())
    and claimed_by is null and used_at is null and expires_at <= now() + interval '8 days');

-- ---------- Invitations ----------
-- What an invite link is for, shown before signing in
create or replace function public.invite_info(invite uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('folder', f.name, 'from', u.email, 'role', i.role, 'to', i.invitee_email)
  from public.folder_invites i
  join public.folders f on f.id = i.folder_id
  join auth.users u on u.id = i.created_by
  where i.token = invite and i.used_at is null and i.declined_at is null and i.expires_at > now()
$$;

create or replace function public.accept_invite(invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  i public.folder_invites;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into i from public.folder_invites
    where token = invite and used_at is null and declined_at is null and expires_at > now() and (claimed_by is null or claimed_by = me)
    for update;
  if not found then raise exception 'This invite link has expired or was already used'; end if;
  if i.invitee_email is not null and lower(i.invitee_email) <> lower((select email from auth.users where id = me)) then
    raise exception 'This invite was sent to a different email address';
  end if;
  if public.tree_owner(i.folder_id) = me then raise exception 'This folder is already yours'; end if;
  insert into public.folder_members (folder_id, user_id, email, owner_email, role)
  select i.folder_id, me, mine.email, theirs.email, i.role
  from auth.users mine, auth.users theirs where mine.id = me and theirs.id = i.created_by
  on conflict (folder_id, user_id) do update set role = excluded.role;
  update public.folder_invites set used_at = now(), claimed_by = me where token = i.token;
  return i.folder_id;
end $$;

-- Invites sent to my email address: the notifications in the app
create or replace function public.my_invites() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('token', i.token, 'folder', f.name, 'from', u.email, 'role', i.role, 'at', i.created_at)
    order by i.created_at desc), '[]'::jsonb)
  from public.folder_invites i
  join public.folders f on f.id = i.folder_id
  join auth.users u on u.id = i.created_by
  where lower(i.invitee_email) = lower((select email from auth.users where id = auth.uid()))
    and i.used_at is null and i.declined_at is null and i.expires_at > now()
    and public.tree_owner(i.folder_id) <> auth.uid()
$$;

create or replace function public.decline_invite(invite uuid) returns void
language sql security definer set search_path = '' as $$
  update public.folder_invites set declined_at = now()
  where token = invite and used_at is null and lower(invitee_email) = lower((select email from auth.users where id = auth.uid()))
$$;

-- Creating an account needs an unused invite from the owner of this planner
create or replace function public.require_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare boss uuid;
begin
  select user_id into boss from public.app_owner;
  if boss is null then return new; end if;
  update public.folder_invites set claimed_by = new.id
    where token::text = new.raw_user_meta_data ->> 'invite'
      and created_by = boss and used_at is null and declined_at is null and claimed_by is null and expires_at > now()
      and (invitee_email is null or lower(invitee_email) = lower(new.email));
  if not found then raise exception 'An invitation is needed to create an account'; end if;
  return new;
end $$;
drop trigger if exists require_invite on auth.users;
create trigger require_invite before insert on auth.users for each row execute function public.require_invite();

-- For the server: my access to a folder, and whose folder it is
create or replace function public.folder_access(folder uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'role', case when public.tree_owner(folder) = auth.uid() then 'owner' else public.member_role(folder) end,
    'owner', (select email from auth.users where id = public.tree_owner(folder)))
  where public.tree_owner(folder) = auth.uid() or public.member_role(folder) is not null
$$;

-- ---------- Uploaded files: access follows the note or folder that lists them ----------
create or replace function public.material_access(path text, writing boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  listed boolean := false;
  r record;
begin
  for r in
    select user_id, folder_id from public.files f where f.path = material_access.path
    union all
    select user_id, folder_id from public.pages p
      where p.content -> 'files' @> jsonb_build_array(jsonb_build_object('path', material_access.path))
  loop
    listed := true;
    if r.user_id = me then return true; end if;
    if writing and public.member_role(r.folder_id) = 'edit' then return true; end if;
    if not writing and public.member_role(r.folder_id) is not null then return true; end if;
  end loop;
  -- Not listed anywhere yet (just uploaded, or left over): only the uploader
  return not listed and path like me::text || '/%';
end $$;

drop policy if exists "own materials" on storage.objects;
drop policy if exists "upload materials" on storage.objects;
drop policy if exists "read materials" on storage.objects;
drop policy if exists "delete materials" on storage.objects;
create policy "upload materials" on storage.objects for insert to authenticated
  with check (bucket_id = 'materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "read materials" on storage.objects for select to authenticated
  using (bucket_id = 'materials' and public.material_access(name, false));
create policy "delete materials" on storage.objects for delete to authenticated
  using (bucket_id = 'materials' and public.material_access(name, true));

-- ---------- Live typing ----------
-- Each note has a private channel: readers may listen, editors may also send
create or replace function public.channel_role(topic text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare p record;
begin
  if topic !~ '^note:[0-9a-f-]{36}$' then return null; end if;
  select user_id, folder_id into p from public.pages where id = substr(topic, 6)::uuid;
  if not found then return null; end if;
  if p.user_id = auth.uid() then return 'edit'; end if;
  return public.member_role(p.folder_id);
end $$;

drop policy if exists "note listeners" on realtime.messages;
drop policy if exists "note writers" on realtime.messages;
create policy "note listeners" on realtime.messages for select to authenticated
  using (public.channel_role((select realtime.topic())) is not null);
create policy "note writers" on realtime.messages for insert to authenticated
  with check (public.channel_role((select realtime.topic())) = 'edit');

-- A question and answer in a shared lesson: added in one step, so two people asking at once keep both
create or replace function public.add_question(page uuid, step text, turn jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  select user_id, folder_id into p from public.pages where id = page;
  if not found or not (p.user_id = auth.uid() or public.member_role(p.folder_id) = 'edit') then
    raise exception 'You cannot add to this lesson';
  end if;
  update public.pages set updated_at = now(), content = jsonb_set(content, '{asked}',
    jsonb_set(coalesce(content -> 'asked', '{}'), array[step], coalesce(content -> 'asked' -> step, '[]') || turn))
  where id = page;
end $$;

revoke execute on function public.tree_owner(uuid), public.member_role(uuid), public.direct_role(uuid), public.guard_item(),
  public.guard_paths(), public.accept_invite(uuid), public.require_invite(), public.folder_access(uuid),
  public.material_access(text, boolean), public.channel_role(text), public.invite_info(uuid), public.add_question(uuid, text, jsonb), public.my_invites(), public.decline_invite(uuid) from public, anon, authenticated;
grant execute on function public.tree_owner(uuid), public.member_role(uuid), public.direct_role(uuid), public.accept_invite(uuid),
  public.folder_access(uuid), public.material_access(text, boolean), public.channel_role(text), public.add_question(uuid, text, jsonb), public.my_invites(), public.decline_invite(uuid) to authenticated;
grant execute on function public.invite_info(uuid) to anon, authenticated;

-- Check this shows YOUR email: only your invite links can create accounts
select u.email as planner_owner from public.app_owner o join auth.users u on u.id = o.user_id;
