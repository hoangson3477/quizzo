-- Quizzo: additive schema; never drops existing application data.
begin;

create table if not exists public.quizzo_quizzes (
  id text primary key check (id ~ '^q_[a-f0-9-]{36}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description)<=500),
  category text not null default 'Của bạn' check (char_length(category) between 1 and 40),
  status text not null default 'draft' check (status in ('draft','ready')),
  version integer not null default 1 check (version>0),
  origin_key text check (origin_key is null or char_length(origin_key)<=150),
  created_at bigint not null default (floor(extract(epoch from clock_timestamp())*1000)::bigint),
  updated_at bigint not null default (floor(extract(epoch from clock_timestamp())*1000)::bigint),
  deleted_at bigint,
  unique(owner_id,origin_key)
);
create index if not exists quizzo_quizzes_owner_idx on public.quizzo_quizzes(owner_id,deleted_at,status,updated_at desc);

create table if not exists public.quizzo_questions (
  quiz_id text not null references public.quizzo_quizzes(id) on delete cascade,
  position smallint not null check (position between 0 and 29),
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  primary key(quiz_id,position)
);

-- Room payloads contain host/player tokens. They are never readable by browser roles.
create table if not exists public.quizzo_rooms (
  pin text primary key check(pin ~ '^[0-9]{6}$'),
  version integer not null default 0,
  expires_at bigint not null,
  payload jsonb not null
);
create index if not exists quizzo_rooms_expiry_idx on public.quizzo_rooms(expires_at);

alter table public.quizzo_quizzes enable row level security;
alter table public.quizzo_questions enable row level security;
alter table public.quizzo_rooms enable row level security;

revoke all on public.quizzo_quizzes,public.quizzo_questions,public.quizzo_rooms from anon,authenticated;
grant select on public.quizzo_quizzes,public.quizzo_questions to authenticated;
grant all on public.quizzo_quizzes,public.quizzo_questions,public.quizzo_rooms to service_role;

create policy quizzo_quizzes_read_own on public.quizzo_quizzes for select to authenticated
  using(owner_id=(select auth.uid()));
create policy quizzo_questions_read_own on public.quizzo_questions for select to authenticated
  using(exists(select 1 from public.quizzo_quizzes q where q.id=quiz_id and q.owner_id=(select auth.uid())));

-- Mutations go through narrowly scoped RPCs. Definer functions explicitly check auth.uid().
-- There are no browser INSERT/UPDATE/DELETE grants that can bypass revision checks.
create or replace function public.quizzo_save_quiz(p_document jsonb,p_id text,p_expected_version integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); previous public.quizzo_quizzes%rowtype;
  result public.quizzo_quizzes%rowtype; item jsonb; qs jsonb;
  title_value text; desc_value text; category_value text; status_value text; origin_value text;
  duration_value integer; correct_value integer; answer jsonb; idx integer:=0;
  now_ms bigint:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
begin
  if actor is null then raise exception 'Login required' using errcode='42501'; end if;
  if p_id is null or p_id !~ '^q_[a-f0-9-]{36}$' or jsonb_typeof(p_document)<>'object' then raise exception 'Invalid quiz' using errcode='22023'; end if;
  foreach title_value in array array['title','desc','category','status','originKey'] loop
    if p_document ? title_value and jsonb_typeof(p_document->title_value)<>'string' then raise exception 'Invalid text field' using errcode='22023'; end if;
  end loop;
  title_value:=coalesce(nullif(btrim(p_document->>'title'),''),'Quiz chưa đặt tên');
  desc_value:=coalesce(btrim(p_document->>'desc'),'');
  category_value:=coalesce(nullif(btrim(p_document->>'category'),''),'Của bạn');
  status_value:=coalesce(p_document->>'status','draft');
  origin_value:=nullif(p_document->>'originKey','');
  qs:=p_document->'questions';
  if char_length(title_value)>80 or char_length(desc_value)>500 or char_length(category_value)>40
    or char_length(origin_value)>150 or status_value not in ('draft','ready')
    or qs is null or jsonb_typeof(qs)<>'array' then raise exception 'Invalid quiz fields' using errcode='22023'; end if;
  if jsonb_array_length(qs)>30 or (status_value='ready' and (jsonb_array_length(qs)=0 or coalesce(btrim(p_document->>'title'),'')='')) then raise exception 'Quiz needs 1-30 complete questions' using errcode='22023'; end if;
  for item in select value from jsonb_array_elements(qs) loop
    if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'text') is distinct from 'string' or char_length(item->>'text')>240
      or jsonb_typeof(item->'answers') is distinct from 'array' then raise exception 'Invalid question' using errcode='22023'; end if;
    if jsonb_array_length(item->'answers')<>4 then raise exception 'Four answers required' using errcode='22023'; end if;
    for answer in select value from jsonb_array_elements(item->'answers') loop
      if jsonb_typeof(answer)<>'string' or char_length(answer#>>'{}')>120 or (status_value='ready' and btrim(answer#>>'{}')='') then raise exception 'Invalid answer' using errcode='22023'; end if;
    end loop;
    if (item ? 'duration' and jsonb_typeof(item->'duration')<>'number') or (item ? 'correct' and jsonb_typeof(item->'correct')<>'number') then raise exception 'Invalid timing or correct answer' using errcode='22023'; end if;
    duration_value:=coalesce((item->>'duration')::integer,20); correct_value:=coalesce((item->>'correct')::integer,0);
    if duration_value not between 5 and 120 or correct_value not between 0 and 3
      or (status_value='ready' and btrim(item->>'text')='') then raise exception 'Invalid question details' using errcode='22023'; end if;
    if item ? 'explanation' and (jsonb_typeof(item->'explanation')<>'string' or char_length(item->>'explanation')>300) then raise exception 'Invalid explanation' using errcode='22023'; end if;
    if item ? 'image' and (jsonb_typeof(item->'image')<>'string' or char_length(item->>'image')>1200
      or (coalesce(item->>'image','')<>'' and (item->>'image' !~ '^https?://[^[:space:]]+$' or item->>'image' ~ '^https?://[^/]*@'))) then raise exception 'Invalid image URL' using errcode='22023'; end if;
  end loop;

  -- Serialize writes per owner, including quota checks and idempotent legacy imports.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,0));
  if p_expected_version is null and origin_value is not null then
    select * into previous from public.quizzo_quizzes where owner_id=actor and origin_key=origin_value;
    if found then return to_jsonb(previous); end if;
  end if;
  select * into previous from public.quizzo_quizzes where id=p_id and owner_id=actor for update;
  if p_expected_version is null then
    if found or exists(select 1 from public.quizzo_quizzes where id=p_id) then raise exception 'Quiz ID exists' using errcode='PT409'; end if;
    if (select count(*) from public.quizzo_quizzes where owner_id=actor)>=500 then raise exception 'Library limit reached' using errcode='PT409'; end if;
    insert into public.quizzo_quizzes(id,owner_id,title,description,category,status,origin_key,created_at,updated_at)
      values(p_id,actor,title_value,desc_value,category_value,status_value,origin_value,now_ms,now_ms) returning * into result;
  else
    if not found or previous.deleted_at is not null then raise exception 'Quiz not found' using errcode='PT404'; end if;
    if previous.version<>p_expected_version then raise exception 'VERSION_CONFLICT' using errcode='PT409'; end if;
    update public.quizzo_quizzes set title=title_value,description=desc_value,category=category_value,status=status_value,
      version=version+1,updated_at=now_ms where id=p_id and owner_id=actor returning * into result;
  end if;
  delete from public.quizzo_questions where quiz_id=p_id;
  for item in select value from jsonb_array_elements(qs) loop
    insert into public.quizzo_questions(quiz_id,position,payload) values(p_id,idx,jsonb_build_object(
      'text',item->>'text','answers',item->'answers','correct',coalesce((item->>'correct')::integer,0),
      'duration',coalesce((item->>'duration')::integer,20),'image',coalesce(item->>'image',''),'explanation',coalesce(item->>'explanation','')));
    idx:=idx+1;
  end loop;
  return to_jsonb(result);
end;
$$;

create or replace function public.quizzo_trash_quiz(p_id text,p_expected_version integer,p_restore boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); previous public.quizzo_quizzes%rowtype; result public.quizzo_quizzes%rowtype;
  now_ms bigint:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
begin
  if actor is null then raise exception 'Login required' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,0));
  select * into previous from public.quizzo_quizzes where id=p_id and owner_id=actor for update;
  if not found then raise exception 'Quiz not found' using errcode='PT404'; end if;
  if p_expected_version is null or previous.version<>p_expected_version or (p_restore and previous.deleted_at is null) or (not p_restore and previous.deleted_at is not null) then raise exception 'VERSION_CONFLICT' using errcode='PT409'; end if;
  update public.quizzo_quizzes set deleted_at=case when p_restore then null else now_ms end,version=version+1,updated_at=now_ms where id=p_id and owner_id=actor returning * into result;
  return to_jsonb(result);
end;
$$;

revoke all on function public.quizzo_save_quiz(jsonb,text,integer) from public,anon;
revoke all on function public.quizzo_trash_quiz(text,integer,boolean) from public,anon;
grant execute on function public.quizzo_save_quiz(jsonb,text,integer),public.quizzo_trash_quiz(text,integer,boolean) to authenticated;

commit;

