-- Bounded structural sampling for a whole scope, a named section or an exact passage.
-- Reuse the same snapshot and authorization as the semantic retriever.
create function public.quizzo_learning_sample(p_actor uuid,p_notebook uuid,p_sources uuid[],p_snapshot jsonb,
  p_section text,p_passage text,p_limit integer) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if public.quizzo_rag_scope(p_actor,p_notebook,p_sources) is distinct from p_snapshot then
    raise exception using errcode='PT409',message='Source changed';
  end if;
  if p_limit is null or p_limit not between 1 and 36 then raise exception using errcode='22023',message='Invalid sample size'; end if;
  return (with groups as (
    select s.id,s.original_name,s.processing_version,array_agg(c.chunk_index order by c.chunk_index) as indices
    from public.quizzo_sources s join public.quizzo_source_chunks c on c.source_id=s.id and c.processing_version=s.processing_version
    where s.notebook_id=p_notebook and s.status='ready' and (p_sources is null or s.id=any(p_sources))
      and (p_section is null or lower(btrim(c.locator->>'sectionTitle'))=lower(p_section))
      and (p_passage is null or strpos(regexp_replace(c.content,'[[:space:]]+',' ','g'),p_passage)>0)
    group by s.id
  ), picks as (
    select g.id as source_id,g.processing_version,g.original_name,g.indices[1+round((cardinality(g.indices)-1)*f)::int] as idx,ord
    from groups g cross join unnest(array[0,1,0.5,0.25,0.75,0.125,0.875,0.375,0.625,
      0.0625,0.9375,0.3125,0.6875,0.1875,0.8125,0.4375,0.5625]::numeric[]) with ordinality fractions(f,ord)
  ), chosen as (
    select source_id,processing_version,original_name,idx,min(ord) as ord from picks
    group by source_id,processing_version,original_name,idx order by min(ord),source_id limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object('source_id',r.source_id,'processing_version',r.processing_version,
    'original_name',r.original_name,'chunk_index',r.idx,'content',c.content,'locator',c.locator)
    order by r.ord,r.source_id),'[]') from chosen r join public.quizzo_source_chunks c on
    c.source_id=r.source_id and c.processing_version=r.processing_version and c.chunk_index=r.idx);
end $$;

create table public.quizzo_ai_artifacts (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.quizzo_notebooks(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in ('summary','quiz','flashcards','explanation','comparison')),
  title text not null check(char_length(title) between 1 and 80),
  config jsonb not null,
  material jsonb not null check(jsonb_typeof(material)='object' and octet_length(material::text)<=120000),
  provenance jsonb not null check(jsonb_typeof(provenance)='array' and jsonb_array_length(provenance) between 1 and 12),
  studio_until timestamptz,
  revision integer not null default 1,
  saved boolean not null default false,
  created_at timestamptz not null default now()
);
create index quizzo_artifact_shelf on public.quizzo_ai_artifacts(owner_id,notebook_id,saved,created_at desc);
create index quizzo_artifact_preview_expiry on public.quizzo_ai_artifacts(created_at) where not saved;
alter table public.quizzo_ai_artifacts enable row level security;
revoke all on public.quizzo_ai_artifacts from public,anon,authenticated;
grant all on public.quizzo_ai_artifacts to service_role;

-- Classes in a teacher workspace can be self-created. A trusted Auth administrator
-- supplies this application metadata claim. Users cannot edit app_metadata themselves.
create function public.quizzo_learning_teacher(p_actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users u where u.id=p_actor
    and u.raw_app_meta_data->>'quizzo_role'='teacher');
$$;
revoke all on function public.quizzo_learning_teacher(uuid) from public,anon,authenticated;
grant execute on function public.quizzo_learning_teacher(uuid) to service_role;

create function public.quizzo_learning_artifact(p_actor uuid,p_book uuid,p_action text,p_id uuid,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.quizzo_ai_artifacts%rowtype; role_name text; can_export boolean; in_studio boolean;
begin
  role_name:=public.quizzo_notebook_role(p_actor,p_book);
  if role_name is null then raise exception using errcode='PT404',message='Notebook not found'; end if;
  if p_action='list' then
    return (select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at desc),'[]') from (
      select id,case when public.quizzo_chat_visible(p_actor,p_book,'{}'::jsonb,provenance)='{}'::jsonb then title else 'Học liệu cũ' end as title,
        kind,created_at,public.quizzo_chat_visible(p_actor,p_book,'{}'::jsonb,provenance)='{}'::jsonb as available from public.quizzo_ai_artifacts
      where owner_id=p_actor and notebook_id=p_book and saved
    ) v);
  end if;
  if p_action='preview' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text,85));
    delete from public.quizzo_ai_artifacts where not saved and created_at<=now()-interval '1 hour';
    if (select count(*) from public.quizzo_ai_artifacts where owner_id=p_actor and notebook_id=p_book)>=150 then
      raise exception using errcode='PT422',message='Artifact limit';
    end if;
    if public.quizzo_chat_visible(p_actor,p_book,'{}'::jsonb,p_data->'provenance')<>'{}'::jsonb then
      raise exception using errcode='PT409',message='Source changed'; end if;
    insert into public.quizzo_ai_artifacts(notebook_id,owner_id,kind,title,config,material,provenance)
    values(p_book,p_actor,p_data->>'kind',p_data->>'title',p_data->'config',p_data->'material',p_data->'provenance') returning * into a;
  else
    select * into a from public.quizzo_ai_artifacts where id=p_id and notebook_id=p_book and owner_id=p_actor
      and (saved or created_at>now()-interval '1 hour') for update;
    if not found then raise exception using errcode='PT404',message='Artifact not found'; end if;
    if p_action='delete' then
      if a.studio_until>now() or exists(select 1 from public.quizzo_quizzes where owner_id=p_actor and origin_key='learning:'||p_book::text||':'||a.id::text) then
        raise exception using errcode='PT422',message='Artifact linked to quiz'; end if;
      delete from public.quizzo_ai_artifacts where id=a.id; return 'true'::jsonb; end if;
    if public.quizzo_chat_visible(p_actor,p_book,'{}'::jsonb,a.provenance)<>'{}'::jsonb then
      raise exception using errcode='PT409',message='Source changed'; end if;
    if p_action not in ('read','save','studio','rename','edit') then raise exception using errcode='22023',message='Invalid action'; end if;
  end if;
  in_studio:=exists(select 1 from public.quizzo_quizzes where owner_id=p_actor and origin_key='learning:'||p_book::text||':'||a.id::text);
  if p_action='edit' then
    if a.kind<>'quiz' or in_studio or a.studio_until>now() or (p_data->>'revision')::integer is distinct from a.revision then
      raise exception using errcode='PT409',message='Draft changed'; end if;
    update public.quizzo_ai_artifacts set material=jsonb_set(material,'{items}',p_data->'items'),saved=true,revision=revision+1
      where id=a.id returning * into a;
  end if;
  can_export:=a.kind='quiz' and role_name='owner' and public.quizzo_learning_teacher(p_actor);
  if p_action='studio' and not can_export then raise exception using errcode='PT403',message='Teacher workspace required'; end if;
  if p_action in ('save','studio','rename') then
    update public.quizzo_ai_artifacts set saved=true,studio_until=case when p_action='studio' then now()+interval '60 seconds' else studio_until end,title=case when p_action='rename' then p_data->>'title' else title end
      where id=a.id returning * into a;
  end if;
  return jsonb_build_object('id',a.id,'notebookId',a.notebook_id,'title',a.title,'kind',a.kind,'saved',a.saved,
    'editable',a.kind='quiz' and not in_studio and coalesce(a.studio_until<=now(),true),'revision',a.revision,'createdAt',a.created_at,'config',a.config,'material',a.material,'canExport',can_export);
end $$;
revoke all on function public.quizzo_learning_sample(uuid,uuid,uuid[],jsonb,text,text,integer),
  public.quizzo_learning_artifact(uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_learning_sample(uuid,uuid,uuid[],jsonb,text,text,integer),
  public.quizzo_learning_artifact(uuid,uuid,text,uuid,jsonb) to service_role;

-- The native save RPC also serves authenticated PostgREST clients. Check authority
-- inside the database when a learning draft enters the quiz library or becomes ready.
create function public.quizzo_guard_learning_quiz() returns trigger
language plpgsql security definer set search_path='' as $$
declare a public.quizzo_ai_artifacts%rowtype;
begin
  select * into a from public.quizzo_ai_artifacts where owner_id=new.owner_id and kind='quiz' and saved
    and 'learning:'||notebook_id::text||':'||id::text=new.origin_key and 'q_'||id::text=new.id;
  if not found or public.quizzo_notebook_role(new.owner_id,a.notebook_id) is distinct from 'owner'
    or public.quizzo_chat_visible(new.owner_id,a.notebook_id,'{}'::jsonb,a.provenance)<>'{}'::jsonb
    or not public.quizzo_learning_teacher(new.owner_id)
    or (tg_op='INSERT' and (new.status<>'draft' or a.studio_until is null or a.studio_until<=now())) then
    raise exception using errcode='PT403',message='Teacher review required';
  end if;
  return new;
end $$;
revoke all on function public.quizzo_guard_learning_quiz() from public,anon,authenticated;
create trigger quizzo_guard_learning_insert before insert on public.quizzo_quizzes for each row
  when (new.origin_key like 'learning:%') execute function public.quizzo_guard_learning_quiz();
create trigger quizzo_guard_learning_ready before update of status on public.quizzo_quizzes for each row
  when (new.origin_key like 'learning:%' and new.status='ready') execute function public.quizzo_guard_learning_quiz();
