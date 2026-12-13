-- Studyspace MVP schema: private profiles and invite-to-request private rooms.
-- Run in Supabase SQL Editor or with the Supabase CLI migration workflow.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text unique,
  display_name text not null default 'Student' check (char_length(display_name) between 1 and 60),
  bio text not null default '' check (char_length(bio) <= 180),
  visibility text not null default 'private' check (visibility in ('private', 'room_members', 'public')),
  avatar_color text not null default 'violet' check (avatar_color in ('violet', 'blue', 'sage', 'rose', 'amber')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_handle_format check (handle is null or handle ~ '^[a-z0-9_]{3,24}$')
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 70),
  description text not null default '' check (char_length(description) <= 240),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  status text not null check (status in ('pending', 'approved', 'rejected')),
  requester_name text not null default 'Student' check (char_length(requester_name) between 1 and 60),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  primary key (room_id, user_id)
);

create table if not exists public.room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  use_count integer not null default 0 check (use_count >= 0),
  max_uses integer not null default 50 check (max_uses between 1 and 100),
  created_at timestamptz not null default now()
);

create index if not exists room_members_user_status_idx on public.room_members(user_id, status);
create index if not exists room_members_room_status_idx on public.room_members(room_id, status);
create index if not exists room_invites_room_expiry_idx on public.room_invites(room_id, expires_at);

-- Profile rows are created by the trusted auth trigger; clients cannot insert profiles directly.
create or replace function public.handle_new_studyspace_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'Student'), 60)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_studyspace_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created_studyspace on auth.users;
create trigger on_auth_user_created_studyspace
after insert on auth.users
for each row execute function public.handle_new_studyspace_user();

create or replace function private.is_room_member(p_room_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.room_members rm
    where rm.room_id = p_room_id and rm.user_id = p_user_id and rm.status = 'approved'
  );
$$;

create or replace function private.is_room_owner(p_room_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rooms r where r.id = p_room_id and r.created_by = p_user_id
  );
$$;

create or replace function private.share_a_room(p_profile_id uuid, p_viewer_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.room_members a
    join public.room_members b on b.room_id = a.room_id
    where a.user_id = p_profile_id and b.user_id = p_viewer_id
      and a.status = 'approved' and b.status = 'approved'
  );
$$;
revoke all on function private.is_room_member(uuid, uuid) from public, anon;
revoke all on function private.is_room_owner(uuid, uuid) from public, anon;
revoke all on function private.share_a_room(uuid, uuid) from public, anon;
grant execute on function private.is_room_member(uuid, uuid) to authenticated;
grant execute on function private.is_room_owner(uuid, uuid) to authenticated;
grant execute on function private.share_a_room(uuid, uuid) to authenticated;

create or replace function public.create_private_room(p_name text, p_description text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room_id uuid;
  v_name text := trim(coalesce(p_name, ''));
  v_description text := trim(coalesce(p_description, ''));
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 70 then raise exception 'Room name must be 1 to 70 characters'; end if;
  if char_length(v_description) > 240 then raise exception 'Room description is too long'; end if;
  insert into public.rooms(name, description, created_by)
  values (v_name, v_description, v_user) returning id into v_room_id;
  insert into public.room_members(room_id, user_id, role, status, requester_name)
  select v_room_id, v_user, 'owner', 'approved', p.display_name from public.profiles p where p.id = v_user;
  return v_room_id;
end;
$$;

create or replace function public.create_room_invite(p_room_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_token text;
begin
  if v_user is null or not private.is_room_owner(p_room_id, v_user) then raise exception 'Not allowed'; end if;
  update public.room_invites set revoked_at = now()
  where room_id = p_room_id and revoked_at is null;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.room_invites(room_id, token_hash, created_by, expires_at)
  values (p_room_id, encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'), v_user, now() + interval '7 days');
  return v_token;
end;
$$;

create or replace function public.request_room_access(p_invite_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room_id uuid;
  v_requester_name text;
  v_existing_status text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_invite_token is null or p_invite_token !~ '^[0-9a-fA-F]{64}$' then raise exception 'Invite is invalid or expired'; end if;
  select ri.room_id into v_room_id
  from public.room_invites ri
  where ri.token_hash = encode(extensions.digest(convert_to(lower(p_invite_token), 'UTF8'), 'sha256'), 'hex')
    and ri.revoked_at is null and ri.expires_at > now() and ri.use_count < ri.max_uses
  for update;
  if v_room_id is null then raise exception 'Invite is invalid or expired'; end if;
  select display_name into v_requester_name from public.profiles where id = v_user;
  select status into v_existing_status from public.room_members where room_id = v_room_id and user_id = v_user;
  if v_existing_status = 'approved' then raise exception 'You already belong to this room'; end if;
  if v_existing_status = 'pending' then raise exception 'Your request is already awaiting approval'; end if;
  insert into public.room_members(room_id, user_id, role, status, requester_name)
  values (v_room_id, v_user, 'member', 'pending', coalesce(v_requester_name, 'Student'))
  on conflict (room_id, user_id) do update
    set status = 'pending', requester_name = excluded.requester_name,
        created_at = now(), reviewed_at = null
    where public.room_members.status = 'rejected';
  update public.room_invites set use_count = use_count + 1
  where token_hash = encode(extensions.digest(convert_to(lower(p_invite_token), 'UTF8'), 'sha256'), 'hex');
  return 'pending';
end;
$$;

create or replace function public.review_room_request(p_room_id uuid, p_user_id uuid, p_decision text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_updated integer;
begin
  if auth.uid() is null or not private.is_room_owner(p_room_id, auth.uid()) then raise exception 'Not allowed'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Invalid decision'; end if;
  update public.room_members
  set status = p_decision, reviewed_at = now()
  where room_id = p_room_id and user_id = p_user_id and status = 'pending' and role = 'member';
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

create or replace function public.revoke_room_invite(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_room_owner(p_room_id, auth.uid()) then raise exception 'Not allowed'; end if;
  update public.room_invites set revoked_at = now() where room_id = p_room_id and revoked_at is null;
  return true;
end;
$$;

create or replace function public.leave_private_room(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if private.is_room_owner(p_room_id, auth.uid()) then raise exception 'Room owner must delete the room instead'; end if;
  delete from public.room_members where room_id = p_room_id and user_id = auth.uid();
  return true;
end;
$$;

create or replace function public.delete_private_room(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_room_owner(p_room_id, auth.uid()) then raise exception 'Not allowed'; end if;
  delete from public.rooms where id = p_room_id;
  return true;
end;
$$;

-- Deny direct writes to membership/room records: mutations go through checked RPCs.
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_invites enable row level security;

revoke all on public.profiles, public.rooms, public.room_members, public.room_invites from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant select on public.rooms, public.room_members to authenticated;
grant update (handle, display_name, bio, visibility, avatar_color, updated_at) on public.profiles to authenticated;

create policy "profile owner can read" on public.profiles for select to authenticated using (id = auth.uid());
create policy "public profile visibility" on public.profiles for select to anon, authenticated using (visibility = 'public');
create policy "shared-room profile visibility" on public.profiles for select to authenticated using (visibility = 'room_members' and private.share_a_room(id, auth.uid()));
create policy "profile owner updates own row" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "room owner or approved member can read" on public.rooms for select to authenticated using (created_by = auth.uid() or private.is_room_member(id, auth.uid()));
create policy "room participants can read membership" on public.room_members for select to authenticated using (
  user_id = auth.uid() or private.is_room_owner(room_id, auth.uid()) or private.is_room_member(room_id, auth.uid())
);
-- No client policies exist for room_invites; invite hashes are never exposed through PostgREST.

revoke all on function public.create_private_room(text, text) from public, anon;
revoke all on function public.create_room_invite(uuid) from public, anon;
revoke all on function public.request_room_access(text) from public, anon;
revoke all on function public.review_room_request(uuid, uuid, text) from public, anon;
revoke all on function public.revoke_room_invite(uuid) from public, anon;
revoke all on function public.leave_private_room(uuid) from public, anon;
revoke all on function public.delete_private_room(uuid) from public, anon;
grant execute on function public.create_private_room(text, text) to authenticated;
grant execute on function public.create_room_invite(uuid) to authenticated;
grant execute on function public.request_room_access(text) to authenticated;
grant execute on function public.review_room_request(uuid, uuid, text) to authenticated;
grant execute on function public.revoke_room_invite(uuid) to authenticated;
grant execute on function public.leave_private_room(uuid) to authenticated;
grant execute on function public.delete_private_room(uuid) to authenticated;
