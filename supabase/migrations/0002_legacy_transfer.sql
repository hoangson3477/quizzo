begin;
create table public.quizzo_legacy_users (
  source text not null check(source in ('online','local')),
  id text not null,
  username text not null,
  payload jsonb not null,
  claimed_by uuid references auth.users(id),
  primary key(source,id), unique(source,username)
);
create table public.quizzo_legacy_quizzes (
  source text not null,
  id text not null,
  source_owner_id text not null,
  payload jsonb not null,
  primary key(source,id),
  foreign key(source,source_owner_id) references public.quizzo_legacy_users(source,id)
);
create index quizzo_legacy_quizzes_owner_idx on public.quizzo_legacy_quizzes(source,source_owner_id);
create table public.quizzo_rate_limits (key text primary key,attempts integer not null,expires_at timestamptz not null);
alter table public.quizzo_legacy_users enable row level security;
alter table public.quizzo_legacy_quizzes enable row level security;
alter table public.quizzo_rate_limits enable row level security;
revoke all on public.quizzo_legacy_users,public.quizzo_legacy_quizzes,public.quizzo_rate_limits from anon,authenticated;
grant all on public.quizzo_legacy_users,public.quizzo_legacy_quizzes,public.quizzo_rate_limits to service_role;

create function public.quizzo_hit_limit(p_key text,p_max integer,p_seconds integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare amount integer;
begin
  insert into public.quizzo_rate_limits(key,attempts,expires_at) values(p_key,1,now()+make_interval(secs=>p_seconds))
  on conflict(key) do update set attempts=case when quizzo_rate_limits.expires_at<=now() then 1 else quizzo_rate_limits.attempts+1 end,
    expires_at=case when quizzo_rate_limits.expires_at<=now() then excluded.expires_at else quizzo_rate_limits.expires_at end
  returning attempts into amount;
  return amount<=p_max;
end; $$;
revoke all on function public.quizzo_hit_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.quizzo_hit_limit(text,integer,integer) to service_role;
commit;
