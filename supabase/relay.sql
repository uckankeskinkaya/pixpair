-- Pixpair cloud relay. Run once in a Supabase project (SQL editor or migration).
-- The table is not reachable directly; everything goes through functions that need the room code,
-- so knowing a room code is what lets you read or draw in that room.

create table if not exists public.pixpair_sprites (
  room        text not null check (room ~ '^[A-Z2-9]{5}-[A-Z2-9]{5}$'),
  name        text not null check (char_length(name) between 1 and 64),
  pxl         text not null check (char_length(pxl) <= 400000),
  w           int  not null check (w between 1 and 512),
  h           int  not null check (h between 1 and 512),
  frames      int  not null check (frames between 1 and 256),
  source      text not null default 'agent' check (source in ('agent', 'app')),
  rev         bigint not null default 1,
  updated_at  timestamptz not null default now(),
  primary key (room, name)
);

alter table public.pixpair_sprites enable row level security;
-- no policies on purpose: anon/authenticated cannot touch the table directly
revoke all on public.pixpair_sprites from anon, authenticated;

create or replace function public.pixpair_get(p_room text, p_name text)
returns table (name text, pxl text, rev bigint, source text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.name, s.pxl, s.rev, s.source, s.updated_at
  from public.pixpair_sprites s where s.room = p_room and s.name = p_name;
$$;

create or replace function public.pixpair_list(p_room text)
returns table (name text, w int, h int, frames int, source text, rev bigint, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.name, s.w, s.h, s.frames, s.source, s.rev, s.updated_at
  from public.pixpair_sprites s where s.room = p_room order by s.updated_at desc limit 500;
$$;

create or replace function public.pixpair_put(p_room text, p_name text, p_pxl text, p_w int, p_h int, p_frames int, p_source text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare r bigint;
begin
  if (select count(*) from public.pixpair_sprites where room = p_room) >= 500
     and not exists (select 1 from public.pixpair_sprites where room = p_room and name = p_name) then
    raise exception 'room is full (500 sprites)';
  end if;
  insert into public.pixpair_sprites as s (room, name, pxl, w, h, frames, source)
  values (p_room, p_name, p_pxl, p_w, p_h, p_frames, p_source)
  on conflict (room, name) do update
    set pxl = excluded.pxl, w = excluded.w, h = excluded.h, frames = excluded.frames,
        source = excluded.source, rev = s.rev + 1, updated_at = now()
  returning s.rev into r;
  return r;
end $$;

revoke all on function public.pixpair_get(text, text) from public;
revoke all on function public.pixpair_list(text) from public;
revoke all on function public.pixpair_put(text, text, text, int, int, int, text) from public;
grant execute on function public.pixpair_get(text, text) to anon, authenticated;
grant execute on function public.pixpair_list(text) to anon, authenticated;
grant execute on function public.pixpair_put(text, text, text, int, int, int, text) to anon, authenticated;

-- rooms untouched for 30 days are cleaned up (needs the pg_cron extension; skip if unavailable)
-- select cron.schedule('pixpair-cleanup', '17 3 * * *', $$delete from public.pixpair_sprites where updated_at < now() - interval '30 days'$$);
