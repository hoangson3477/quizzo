create table public.quizzo_worker_tickets(token uuid primary key default gen_random_uuid(), expires_at timestamptz not null default now()+interval '2 minutes');
alter table public.quizzo_worker_tickets enable row level security;
revoke all on public.quizzo_worker_tickets from public,anon,authenticated;
create function public.quizzo_consume_worker_ticket(p_token uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 delete from public.quizzo_worker_tickets where token=p_token and expires_at>now();
 return found;
end $$;
revoke all on function public.quizzo_consume_worker_ticket(uuid) from public,anon,authenticated;
grant execute on function public.quizzo_consume_worker_ticket(uuid) to service_role;
