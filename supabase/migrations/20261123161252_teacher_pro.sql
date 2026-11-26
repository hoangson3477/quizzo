-- Teacher data is readable by its owner. Mutations go through the authenticated
-- Edge service and service-only transactional functions; clients cannot buy Pro.
create table public.quizzo_teacher_accounts (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 pro_until timestamptz, version integer not null default 0,
 workspace jsonb not null default '{"classes":[],"folders":[]}'::jsonb,
 created_at timestamptz not null default now(), check(octet_length(workspace::text)<300000)
);
create table public.quizzo_teacher_admins(email text primary key);
insert into public.quizzo_teacher_admins values ('lths110307@gmail.com');
create table public.quizzo_billing_orders (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 period text not null check(period in ('month','year')), amount integer not null,
 reference text not null unique, status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(), reviewed_at timestamptz, reviewer_id uuid, transfer_reference text,
 check((period='month' and amount=59000) or (period='year' and amount=599000))
);
create unique index quizzo_orders_unique_transfer on public.quizzo_billing_orders(transfer_reference) where status='approved';
create index quizzo_orders_owner on public.quizzo_billing_orders(owner_id,created_at desc);
create table public.quizzo_assignments (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 title text not null, class_id text not null, deadline timestamptz not null,
 closed boolean not null default false, quiz jsonb not null, roster jsonb not null,
 created_at timestamptz not null default now()
);
create index quizzo_assignments_owner on public.quizzo_assignments(owner_id,deadline);
create table public.quizzo_submissions (
 assignment_id uuid not null references public.quizzo_assignments(id) on delete cascade,
 student_id text not null, payload jsonb not null, created_at timestamptz not null default now(),
 primary key(assignment_id,student_id)
);
create table public.quizzo_reports (
 id text primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 class_id text, title text not null, mode text not null, room_version integer not null,
 payload jsonb not null, created_at timestamptz not null default now()
);
create index quizzo_reports_owner on public.quizzo_reports(owner_id,created_at desc);
create table public.quizzo_ai_jobs (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('generate','analyze')), status text not null default 'reserved' check(status in ('reserved','completed','failed')),
 lease uuid not null default gen_random_uuid(), claimed_at timestamptz, payload jsonb, created_at timestamptz not null default now()
);
create index quizzo_ai_jobs_owner on public.quizzo_ai_jobs(owner_id,kind,created_at);
create table public.quizzo_collections (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 title text not null, members jsonb not null default '[]', items jsonb not null default '[]', version integer not null default 0,
 created_at timestamptz not null default now(), check(octet_length(items::text)<1000000)
);
create index quizzo_collections_owner on public.quizzo_collections(owner_id);

alter table public.quizzo_teacher_accounts enable row level security;
alter table public.quizzo_teacher_admins enable row level security;
alter table public.quizzo_billing_orders enable row level security;
alter table public.quizzo_assignments enable row level security;
alter table public.quizzo_submissions enable row level security;
alter table public.quizzo_reports enable row level security;
alter table public.quizzo_ai_jobs enable row level security;
alter table public.quizzo_collections enable row level security;
revoke all on public.quizzo_teacher_accounts,public.quizzo_teacher_admins,public.quizzo_billing_orders,public.quizzo_assignments,public.quizzo_submissions,public.quizzo_reports,public.quizzo_ai_jobs,public.quizzo_collections from anon,authenticated;
grant select on public.quizzo_teacher_accounts,public.quizzo_billing_orders to authenticated;
grant select(id,owner_id,class_id,title,mode,created_at) on public.quizzo_reports to authenticated;
create policy teacher_read_self on public.quizzo_teacher_accounts for select to authenticated using(owner_id=(select auth.uid()));
create policy orders_read_self on public.quizzo_billing_orders for select to authenticated using(owner_id=(select auth.uid()));
create policy reports_read_self on public.quizzo_reports for select to authenticated using(owner_id=(select auth.uid()) and (created_at>now()-interval '30 days' or exists(select 1 from public.quizzo_teacher_accounts a where a.owner_id=(select auth.uid()) and a.pro_until>now())));
grant all on public.quizzo_teacher_accounts,public.quizzo_teacher_admins,public.quizzo_billing_orders,public.quizzo_assignments,public.quizzo_submissions,public.quizzo_reports,public.quizzo_ai_jobs,public.quizzo_collections to service_role;

-- All callers of this RPC are the service role. The API supplies the verified
-- actor from Supabase Auth, never an owner ID or entitlement from browser JSON.
create function public.quizzo_teacher_write(p_actor uuid,p_action text,p_data jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a public.quizzo_teacher_accounts%rowtype; o public.quizzo_billing_orders%rowtype;
 item public.quizzo_assignments%rowtype; pro boolean; n integer; result jsonb; job public.quizzo_ai_jobs%rowtype;
begin
 if p_actor is null or not exists(select 1 from auth.users where id=p_actor) then raise exception 'Forbidden' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text,61));
 insert into public.quizzo_teacher_accounts(owner_id) values(p_actor) on conflict do nothing;
 select * into a from public.quizzo_teacher_accounts where owner_id=p_actor for update;
 pro:=coalesce(a.pro_until>now(),false);
 if p_action='workspace' then
   if (p_data->>'version')::integer<>a.version then raise exception 'Version conflict' using errcode='PT409'; end if;
   if coalesce((p_data->>'premium')::boolean,false) and not pro then raise exception 'Pro required' using errcode='PT402'; end if;
   if jsonb_typeof(p_data->'workspace'->'classes')<>'array' or jsonb_array_length(p_data->'workspace'->'classes')>20 or jsonb_typeof(p_data->'workspace'->'folders')<>'array' or jsonb_array_length(p_data->'workspace'->'folders')>100 then raise exception 'Invalid workspace' using errcode='22023'; end if;
   if p_data->>'operation'='create-class' and not pro and jsonb_array_length(p_data->'workspace'->'classes')>1 then raise exception 'Free class limit' using errcode='PT402'; end if;
   update public.quizzo_teacher_accounts set workspace=p_data->'workspace',version=version+1 where owner_id=p_actor returning to_jsonb(quizzo_teacher_accounts.*) into result;return result;
 elsif p_action='order' then
   select * into o from public.quizzo_billing_orders where owner_id=p_actor and status='pending' and period=p_data->>'period' order by created_at desc limit 1;
   if found then return to_jsonb(o);end if;
   if (select count(*) from public.quizzo_billing_orders where owner_id=p_actor and created_at>now()-interval '1 day')>=10 then raise exception 'Too many orders' using errcode='PT429';end if;
   insert into public.quizzo_billing_orders(id,owner_id,period,amount,reference) values((p_data->>'id')::uuid,p_actor,p_data->>'period',case when p_data->>'period'='year' then 599000 else 59000 end,'QZ'||upper(substr(replace(p_data->>'id','-',''),1,12))) returning to_jsonb(quizzo_billing_orders.*) into result;return result;
 elsif p_action='review-order' then
   if not exists(select 1 from public.quizzo_teacher_admins w join auth.users u on lower(u.email)=w.email where u.id=p_actor and u.email_confirmed_at is not null) then raise exception 'Admin required' using errcode='42501';end if;
   select * into o from public.quizzo_billing_orders where id=(p_data->>'id')::uuid for update;
   if not found then raise exception 'Order not found' using errcode='PT404';end if;
   if o.status<>'pending' then return to_jsonb(o);end if;
   if p_data->>'status' not in ('approved','rejected') or (p_data->>'status'='approved' and char_length(coalesce(p_data->>'transferReference',''))<6) then raise exception 'Bank confirmation required' using errcode='22023';end if;
   if p_data->>'status'='approved' then
     insert into public.quizzo_teacher_accounts(owner_id) values(o.owner_id) on conflict do nothing;
     update public.quizzo_teacher_accounts set pro_until=greatest(coalesce(pro_until,now()),now())+case when o.period='year' then interval '1 year' else interval '1 month' end where owner_id=o.owner_id;
   end if;
   update public.quizzo_billing_orders set status=p_data->>'status',reviewer_id=p_actor,reviewed_at=now(),transfer_reference=p_data->>'transferReference' where id=o.id returning to_jsonb(quizzo_billing_orders.*) into result;return result;
 elsif p_action='assignment' then
   select * into item from public.quizzo_assignments where id=(p_data->>'id')::uuid;
   if found then if item.owner_id<>p_actor then raise exception 'Forbidden' using errcode='42501';end if;return to_jsonb(item);end if;
   select count(*) into n from public.quizzo_assignments where owner_id=p_actor and not closed and deadline>now();
   if n>=(case when pro then 20 else 1 end) then raise exception 'Assignment limit' using errcode='PT402';end if;
   if (p_data->>'deadline')::timestamptz<=now() or (p_data->>'deadline')::timestamptz>now()+interval '1 year' then raise exception 'Invalid deadline' using errcode='22023';end if;
   insert into public.quizzo_assignments(id,owner_id,title,class_id,deadline,quiz,roster) values((p_data->>'id')::uuid,p_actor,p_data->>'title',p_data->>'classId',(p_data->>'deadline')::timestamptz,p_data->'quiz',p_data->'roster') returning to_jsonb(quizzo_assignments.*) into result;return result;
 elsif p_action='reserve-ai' then
   update public.quizzo_ai_jobs set status='failed' where owner_id=p_actor and status='reserved' and created_at<now()-interval '10 minutes';
   select * into job from public.quizzo_ai_jobs where id=(p_data->>'id')::uuid;
   if found then if job.owner_id<>p_actor or job.kind<>p_data->>'kind' then raise exception 'Forbidden' using errcode='42501';end if;return to_jsonb(job);end if;
   if (select count(*) from public.quizzo_ai_jobs where owner_id=p_actor and created_at>now()-interval '1 minute')>=5 then raise exception 'Wait before retry' using errcode='PT429';end if;
   select count(*) into n from public.quizzo_ai_jobs where owner_id=p_actor and status<>'failed' and (not pro or (kind=p_data->>'kind' and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'));
   if n>=(case when pro then 30 else 3 end) then raise exception 'AI quota reached' using errcode='PT402';end if;
   if (select count(*) from public.quizzo_ai_jobs where created_at>now()-interval '1 day')>=500 then raise exception 'Daily AI limit' using errcode='PT429';end if;
   insert into public.quizzo_ai_jobs(id,owner_id,kind) values((p_data->>'id')::uuid,p_actor,p_data->>'kind') returning to_jsonb(quizzo_ai_jobs.*) into result;return result;
 elsif p_action='claim-ai' then
   update public.quizzo_ai_jobs set claimed_at=now() where id=(p_data->>'id')::uuid and owner_id=p_actor and lease=(p_data->>'lease')::uuid and status='reserved' and claimed_at is null returning to_jsonb(quizzo_ai_jobs.*) into result;
   if result is null then raise exception 'AI already running' using errcode='PT409';end if;return result;
 elsif p_action='finish-ai' then
   if p_data->>'status' not in ('completed','failed') or octet_length(coalesce(p_data->'payload','null')::text)>100000 then raise exception 'Invalid AI result' using errcode='22023';end if;
   update public.quizzo_ai_jobs set status=p_data->>'status',payload=p_data->'payload' where id=(p_data->>'id')::uuid and owner_id=p_actor and lease=(p_data->>'lease')::uuid and status='reserved' returning to_jsonb(quizzo_ai_jobs.*) into result;
   if result is null then raise exception 'AI job changed' using errcode='PT409';end if;return result;
 end if;
 raise exception 'Unsupported operation' using errcode='22023';
end $$;
revoke all on function public.quizzo_teacher_write(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_teacher_write(uuid,text,jsonb) to service_role;

create function public.quizzo_record_report(p_id text,p_owner uuid,p_class text,p_title text,p_mode text,p_version integer,p_payload jsonb) returns void language sql security invoker set search_path='' as $$
 insert into public.quizzo_reports(id,owner_id,class_id,title,mode,room_version,payload) values(p_id,p_owner,p_class,p_title,p_mode,p_version,p_payload)
 on conflict(id) do update set payload=excluded.payload,room_version=excluded.room_version where quizzo_reports.owner_id=excluded.owner_id and quizzo_reports.room_version<excluded.room_version;
$$;
revoke all on function public.quizzo_record_report(text,uuid,text,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_record_report(text,uuid,text,text,text,integer,jsonb) to service_role;

create table public.quizzo_homework_limits(key text primary key, hits integer not null, reset_at timestamptz not null);
alter table public.quizzo_homework_limits enable row level security;
revoke all on public.quizzo_homework_limits from anon,authenticated;
grant all on public.quizzo_homework_limits to service_role;
create function public.quizzo_homework_rate(p_key text) returns void language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into public.quizzo_homework_limits(key,hits,reset_at) values(left(p_key,200),1,now()+interval '1 minute')
 on conflict(key) do update set hits=case when quizzo_homework_limits.reset_at<now() then 1 else quizzo_homework_limits.hits+1 end,reset_at=case when quizzo_homework_limits.reset_at<now() then now()+interval '1 minute' else quizzo_homework_limits.reset_at end returning hits into n;
 if n>120 then raise exception 'Too many requests' using errcode='PT429';end if;
end $$;
revoke all on function public.quizzo_homework_rate(text) from public,anon,authenticated;
grant execute on function public.quizzo_homework_rate(text) to service_role;
