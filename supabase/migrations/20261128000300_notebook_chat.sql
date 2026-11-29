begin;
alter table public.quizzo_notebooks
  add column description text not null default '' check(char_length(description)<=300),
  add column updated_at timestamptz not null default now();

-- A roster ID remains authoritative; this relation only binds it to a login.
create table public.quizzo_roster_accounts (
  teacher_id uuid not null references auth.users(id) on delete cascade,
  class_id uuid not null,
  student_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key(teacher_id,class_id,student_id),
  unique(teacher_id,class_id,user_id)
);
create index quizzo_roster_accounts_user on public.quizzo_roster_accounts(user_id,teacher_id,class_id);
create table public.quizzo_notebook_shares (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null,
  teacher_id uuid not null,
  class_id uuid not null,
  student_id uuid,
  created_at timestamptz not null default now(),
  foreign key(notebook_id,teacher_id) references public.quizzo_notebooks(id,owner_id) on delete cascade
);
create unique index quizzo_notebook_class_share on public.quizzo_notebook_shares(notebook_id,class_id) where student_id is null;
create unique index quizzo_notebook_student_share on public.quizzo_notebook_shares(notebook_id,class_id,student_id) where student_id is not null;
create index quizzo_notebook_share_class on public.quizzo_notebook_shares(teacher_id,class_id);

create table public.quizzo_ai_conversations (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.quizzo_notebooks(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check(char_length(title) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quizzo_conversations_owner on public.quizzo_ai_conversations(owner_id,notebook_id,updated_at desc);
create table public.quizzo_ai_turns (
  conversation_id uuid not null references public.quizzo_ai_conversations(id) on delete cascade,
  request_id uuid not null,
  position integer not null check(position>0),
  question text not null check(char_length(question) between 1 and 600),
  source_ids uuid[],
  status text not null check(status in ('pending','ready','failed')),
  lease uuid,
  lease_until timestamptz,
  response jsonb,
  provenance jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key(conversation_id,request_id),
  unique(conversation_id,position)
);
create unique index quizzo_one_chat_turn_pending on public.quizzo_ai_turns(conversation_id) where status='pending';

alter table public.quizzo_roster_accounts enable row level security;
alter table public.quizzo_notebook_shares enable row level security;
alter table public.quizzo_ai_conversations enable row level security;
alter table public.quizzo_ai_turns enable row level security;
revoke all on public.quizzo_roster_accounts,public.quizzo_notebook_shares,public.quizzo_ai_conversations,public.quizzo_ai_turns from public,anon,authenticated;
grant all on public.quizzo_roster_accounts,public.quizzo_notebook_shares,public.quizzo_ai_conversations,public.quizzo_ai_turns to service_role;

create function public.quizzo_notebook_role(p_actor uuid,p_book uuid)
returns text language sql stable security invoker set search_path='' as $$
  select case when n.owner_id=p_actor then 'owner' when exists(
    select 1 from public.quizzo_notebook_shares s
      join public.quizzo_roster_accounts a on a.teacher_id=s.teacher_id and a.class_id=s.class_id
      join public.quizzo_teacher_accounts t on t.owner_id=s.teacher_id
      cross join lateral jsonb_array_elements(t.workspace->'classes') c
    where s.notebook_id=n.id and a.user_id=p_actor and (s.student_id is null or a.student_id=s.student_id)
      and c->>'id'=a.class_id::text and exists(
        select 1 from jsonb_array_elements(c->'students') pupil where pupil->>'id'=a.student_id::text
      )
  ) then 'viewer' end
  from public.quizzo_notebooks n where n.id=p_book;
$$;

create function public.quizzo_notebook_read(p_actor uuid,p_action text,p_id uuid default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
  if p_action='notebooks' then
    select coalesce(jsonb_agg(to_jsonb(v) order by v.updated_at desc,v.id),'[]') into result from (
      select n.id,n.title,n.description,n.created_at,n.updated_at,public.quizzo_notebook_role(p_actor,n.id) as role
      from public.quizzo_notebooks n where n.owner_id=p_actor or n.id in (
        select s.notebook_id from public.quizzo_roster_accounts a join public.quizzo_notebook_shares s
          on s.teacher_id=a.teacher_id and s.class_id=a.class_id and (s.student_id is null or s.student_id=a.student_id)
        where a.user_id=p_actor
      )
      order by n.updated_at desc,n.id
    ) v where v.role is not null;
    return result;
  elsif p_action='sources' and public.quizzo_notebook_role(p_actor,p_id) is not null then
    return (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc,s.id),'[]')
      from public.quizzo_sources s where s.notebook_id=p_id and s.status<>'deleted');
  elsif p_action='source' then
    select to_jsonb(s) into result from public.quizzo_sources s
    where s.id=p_id and s.status<>'deleted' and public.quizzo_notebook_role(p_actor,s.notebook_id) is not null;
    if result is not null then return result; end if;
  end if;
  raise exception using errcode='PT404',message='Resource not found';
end $$;

create function public.quizzo_notebook_manage(p_actor uuid,p_book uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.quizzo_notebooks%rowtype; classroom jsonb; roster jsonb; account_email text;
  class_id_arg uuid; student_id_arg uuid; target_user uuid; access_allowed boolean; account_matches bigint;
begin
  select * into n from public.quizzo_notebooks where id=p_book and owner_id=p_actor for update;
  if not found then raise exception using errcode='PT404',message='Notebook not found'; end if;
  if p_action='rename' then
    update public.quizzo_notebooks set title=p_data->>'title',description=coalesce(p_data->>'description',description),
      updated_at=now() where id=p_book returning * into n;
    return jsonb_build_object('id',n.id,'title',n.title,'description',n.description,'updated_at',n.updated_at,'role','owner');
  end if;
  if p_action='sharing' then
    return jsonb_build_object(
      'classes',coalesce((select jsonb_agg(jsonb_build_object(
        'id',c->>'id','name',c->>'name','students',coalesce((
          select jsonb_agg(jsonb_build_object('id',pupil->>'id','name',pupil->>'name','email',u.email))
          from jsonb_array_elements(c->'students') pupil
          left join public.quizzo_roster_accounts a on a.teacher_id=p_actor
            and a.class_id::text=c->>'id' and a.student_id::text=pupil->>'id'
          left join auth.users u on u.id=a.user_id
        ),'[]'))) from public.quizzo_teacher_accounts t
          cross join lateral jsonb_array_elements(t.workspace->'classes') with ordinality as rooms(c,ordinal)
          where t.owner_id=p_actor and (ordinal=1 or t.pro_until>now())),'[]'),
      'shares',coalesce((select jsonb_agg(jsonb_build_object('id',id,'classId',class_id,'studentId',student_id) order by created_at)
          from public.quizzo_notebook_shares where notebook_id=p_book),'[]'));
  end if;
  if p_action='revoke' then
    delete from public.quizzo_notebook_shares where notebook_id=p_book and id=(p_data->>'shareId')::uuid;
    return 'true'::jsonb;
  end if;
  class_id_arg:=(p_data->>'classId')::uuid;
  student_id_arg:=(p_data->>'studentId')::uuid;
  select c,(ordinal=1 or t.pro_until>now()) into classroom,access_allowed
    from public.quizzo_teacher_accounts t
    cross join lateral jsonb_array_elements(t.workspace->'classes') with ordinality as rooms(c,ordinal)
    where t.owner_id=p_actor and c->>'id'=class_id_arg::text
    for share of t;
  if not found or (p_action<>'unlink' and not coalesce(access_allowed,false)) then
    raise exception using errcode='PT404',message='Class not found';
  end if;
  if student_id_arg is not null then
    select pupil into roster from jsonb_array_elements(classroom->'students') pupil
      where pupil->>'id'=student_id_arg::text;
    if not found then raise exception using errcode='PT404',message='Student not found'; end if;
  end if;
  if p_action='link' then
    if student_id_arg is null then raise exception using errcode='22023',message='Missing student'; end if;
    account_email:=lower(p_data->>'email');
    select count(*),min(u.id::text)::uuid into account_matches,target_user
      from auth.users u where lower(u.email)=account_email and u.email_confirmed_at is not null;
    if account_matches<>1 or target_user=p_actor then raise exception using errcode='PT404',message='Verified student account not found'; end if;
    begin
      insert into public.quizzo_roster_accounts(teacher_id,class_id,student_id,user_id)
        values(p_actor,class_id_arg,student_id_arg,target_user)
        on conflict(teacher_id,class_id,student_id) do update set user_id=excluded.user_id;
    exception when unique_violation then
      raise exception using errcode='PT409',message='Account already bound to this class';
    end;
  elsif p_action='unlink' then
    delete from public.quizzo_roster_accounts where teacher_id=p_actor and class_id=class_id_arg and student_id=student_id_arg;
  elsif p_action='grant' then
    if student_id_arg is not null and not exists(select 1 from public.quizzo_roster_accounts
      where teacher_id=p_actor and class_id=class_id_arg and student_id=student_id_arg) then
      raise exception using errcode='PT409',message='Link the student first';
    end if;
    insert into public.quizzo_notebook_shares(notebook_id,teacher_id,class_id,student_id)
      values(p_book,p_actor,class_id_arg,student_id_arg) on conflict do nothing;
  else
    raise exception using errcode='22023',message='Unknown notebook action';
  end if;
  return 'true'::jsonb;
end $$;

-- Only message owners can see a turn. Old responses are withheld when any evidence
-- source is inaccessible, gone, being processed, or has a different version.
create function public.quizzo_chat_visible(p_actor uuid,p_book uuid,p_response jsonb,p_provenance jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
  select case when p_response is null then null
    when public.quizzo_notebook_role(p_actor,p_book) is null or p_provenance is null or exists(
      select 1 from jsonb_to_recordset(p_provenance) r(source_id uuid,version integer)
      where not exists(select 1 from public.quizzo_sources s where s.id=r.source_id and s.notebook_id=p_book
        and s.status='ready' and s.processing_version=r.version)
    ) then jsonb_build_object('outcome','source_unavailable','citations','[]'::jsonb,
           'answer','Không thể hiển thị câu trả lời vì nguồn tham chiếu đã thay đổi hoặc không còn truy cập được.')
    else p_response end;
$$;

create function public.quizzo_chat_action(p_actor uuid,p_action text,p_id uuid,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.quizzo_ai_conversations%rowtype; t public.quizzo_ai_turns%rowtype;
  req uuid; selection uuid[]; pos integer; latest jsonb;
begin
  if p_action in ('list','create') then
    if public.quizzo_notebook_role(p_actor,p_id) is null then
      raise exception using errcode='PT404',message='Notebook not found';
    end if;
    if p_action='list' then
      return (select coalesce(jsonb_agg(to_jsonb(v) order by v.updated_at desc,v.id),'[]') from (
        select id,title,created_at,updated_at from public.quizzo_ai_conversations
        where notebook_id=p_id and owner_id=p_actor order by updated_at desc,id limit 100
      ) v);
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text,84));
    if (select count(*) from public.quizzo_ai_conversations where notebook_id=p_id and owner_id=p_actor)>=100 then
      raise exception using errcode='PT402',message='Conversation limit';
    end if;
    insert into public.quizzo_ai_conversations(notebook_id,owner_id,title) values(p_id,p_actor,p_data->>'title') returning * into c;
    return jsonb_build_object('id',c.id,'title',c.title,'created_at',c.created_at,'updated_at',c.updated_at);
  end if;

  select * into c from public.quizzo_ai_conversations where id=p_id and owner_id=p_actor for update;
  if not found or public.quizzo_notebook_role(p_actor,c.notebook_id) is null then
    raise exception using errcode='PT404',message='Conversation not found';
  end if;
  if p_action='history' then
    return jsonb_build_object('id',c.id,'title',c.title,'notebookId',c.notebook_id,'turns',coalesce((
      select jsonb_agg(jsonb_build_object('id',request_id,'question',question,'created_at',created_at,
        'finished_at',finished_at,'sourceIds',source_ids,
        'status',case when status='pending' and lease_until<=now() then 'failed' else status end,
        'response',public.quizzo_chat_visible(p_actor,c.notebook_id,response,provenance)) order by position)
      from public.quizzo_ai_turns where conversation_id=p_id
    ),'[]'));
  end if;
  req:=(p_data->>'requestId')::uuid;
  if p_action='reserve' then
    if p_data->'sourceIds' is not null and p_data->'sourceIds'<>'null'::jsonb then
      select array_agg(v::uuid order by v::uuid) into selection from jsonb_array_elements_text(p_data->'sourceIds') v;
    end if;
    update public.quizzo_ai_turns set status='failed',lease=null,lease_until=null,finished_at=now()
      where conversation_id=p_id and status='pending' and lease_until<=now();
    select * into t from public.quizzo_ai_turns where conversation_id=p_id and request_id=req;
    select coalesce(max(position),0) into pos from public.quizzo_ai_turns where conversation_id=p_id;
    if t.request_id is not null then
      if t.question is distinct from p_data->>'question' or t.source_ids is distinct from selection then
        raise exception using errcode='PT409',message='Request content changed';
      end if;
      if t.status='ready' then return jsonb_build_object('cached',true,
        'response',public.quizzo_chat_visible(p_actor,c.notebook_id,t.response,t.provenance)); end if;
      if t.position<>pos or t.status='pending' then raise exception using errcode='PT409',message='Turn already active or moved'; end if;
    end if;
    if selection is not null then perform public.quizzo_rag_scope(p_actor,c.notebook_id,selection); end if;
    if exists(select 1 from public.quizzo_ai_turns where conversation_id=p_id and status='pending') then
      raise exception using errcode='PT409',message='Another turn is active';
    end if;
    if t.request_id is null then
      if pos>=200 then raise exception using errcode='PT402',message='Turn limit'; end if;
      insert into public.quizzo_ai_turns(conversation_id,request_id,position,question,source_ids,status,lease,lease_until)
        values(p_id,req,pos+1,p_data->>'question',selection,'pending',gen_random_uuid(),now()+interval '90 seconds')
        returning * into t;
    else
      update public.quizzo_ai_turns set status='pending',lease=gen_random_uuid(),lease_until=now()+interval '90 seconds',finished_at=null
        where conversation_id=p_id and request_id=req returning * into t;
    end if;
    update public.quizzo_ai_conversations set updated_at=now() where id=p_id;
    select coalesce(jsonb_agg(jsonb_build_object('question',question,
      'assistant',case when response->>'outcome'='supported' and response->>'grounded'='true' then left(response->>'answer',250) end,
      'provenance',provenance) order by position),'[]') into latest from (
      select question,position,response,provenance from public.quizzo_ai_turns where conversation_id=p_id and position<t.position and status='ready'
      order by position desc limit 2
    ) previous;
    return jsonb_build_object('lease',t.lease,'notebookId',c.notebook_id,'question',t.question,'sourceIds',t.source_ids,'history',latest);
  end if;

  select * into t from public.quizzo_ai_turns where conversation_id=p_id and request_id=req
    and status='pending' and lease=(p_data->>'lease')::uuid and lease_until>now();
  if not found then raise exception using errcode='PT409',message='Turn lease expired'; end if;
  if p_action='finish' then
    if jsonb_typeof(p_data->'response') is distinct from 'object' or
       octet_length((p_data->'response')::text)>60000 or
       jsonb_typeof(p_data->'provenance') is distinct from 'array' or jsonb_array_length(p_data->'provenance')>12 or
       (p_data->'response'->>'grounded'='true' and jsonb_array_length(p_data->'provenance')=0) then
      raise exception using errcode='22023',message='Invalid answer';
    end if;
    update public.quizzo_ai_turns set status='ready',response=p_data->'response',provenance=p_data->'provenance',
      finished_at=now(),lease=null,lease_until=null
      where conversation_id=p_id and request_id=req returning * into t;
    return public.quizzo_chat_visible(p_actor,c.notebook_id,t.response,t.provenance);
  elsif p_action='fail' then
    update public.quizzo_ai_turns set status='failed',finished_at=now(),lease=null,lease_until=null
      where conversation_id=p_id and request_id=req;
    return 'true'::jsonb;
  end if;
  raise exception using errcode='22023',message='Unknown chat action';
end $$;

revoke all on function public.quizzo_notebook_role(uuid,uuid),public.quizzo_notebook_read(uuid,text,uuid),
 public.quizzo_notebook_manage(uuid,uuid,text,jsonb),public.quizzo_chat_visible(uuid,uuid,jsonb,jsonb),
 public.quizzo_chat_action(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_notebook_role(uuid,uuid),public.quizzo_notebook_read(uuid,text,uuid),
 public.quizzo_notebook_manage(uuid,uuid,text,jsonb),public.quizzo_chat_visible(uuid,uuid,jsonb,jsonb),
 public.quizzo_chat_action(uuid,text,uuid,jsonb) to service_role;

-- Phase 3 retrieval uses the same algorithm within an authorized notebook.
create or replace function public.quizzo_rag_scope(p_actor uuid,p_notebook uuid,p_sources uuid[])
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare items jsonb;
begin
  if p_actor is null or public.quizzo_notebook_role(p_actor,p_notebook) is null then raise exception using errcode='PT404',message='Notebook not found'; end if;
  if p_sources is not null then
    if cardinality(p_sources) not between 1 and 50 then
      raise exception using errcode='22023',message='Invalid source selection';
    end if;
    if exists(
      select 1 from unnest(p_sources) as selected(source_id)
      where not exists(select 1 from public.quizzo_sources s where s.id=selected.source_id
        and s.notebook_id=p_notebook and s.status<>'deleted')
    ) then raise exception using errcode='PT404',message='Source not found'; end if;
    if exists(select 1 from public.quizzo_sources s where s.notebook_id=p_notebook
      and s.id=any(p_sources) and s.status<>'ready')
      then raise exception using errcode='PT409',message='Selected source not ready'; end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'version',s.processing_version,'model',s.processing_profile->'model',
    'dimensions',s.processing_profile->'dimensions','chunks',s.processing_metadata->'chunkCount'
  ) order by s.id),'[]'::jsonb) into items
  from public.quizzo_sources s
  where s.notebook_id=p_notebook and s.status='ready'
    and (p_sources is null or s.id=any(p_sources));
  return items;
end $$;

create or replace function public.quizzo_rag_search(
  p_actor uuid,p_notebook uuid,p_sources uuid[],p_snapshot jsonb,p_embedding double precision[],
  p_terms text[],p_limit integer,p_min double precision,p_keyword_weight double precision
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare wanted_model text; dimensions integer; qnorm double precision; coordinates bigint; results jsonb;
begin
  if public.quizzo_rag_scope(p_actor,p_notebook,p_sources) is distinct from p_snapshot then
    raise exception using errcode='PT409',message='Source scope changed';
  end if;
  if p_snapshot='[]'::jsonb then return '[]'::jsonb; end if;
  wanted_model:=p_snapshot->0->>'model';
  dimensions:=(p_snapshot->0->>'dimensions')::integer;
  if wanted_model is null or dimensions is null or dimensions not between 128 and 3072 or exists(
    select 1 from jsonb_array_elements(p_snapshot) x
    where x->>'model' is distinct from wanted_model or (x->>'dimensions')::integer is distinct from dimensions
  ) then raise exception using errcode='PT409',message='Embedding profiles differ'; end if;
  if cardinality(p_embedding) is distinct from dimensions or array_ndims(p_embedding) is distinct from 1
      or array_position(p_embedding,null) is not null
      or exists(select 1 from unnest(p_embedding) v where not (abs(v)<=1000000))
      or p_limit is null or p_limit not between 1 and 36
      or p_keyword_weight is null or p_keyword_weight not between 0 and 0.8
      or (p_min is not null and p_min not between 0 and 1)
      or p_terms is null or cardinality(p_terms)>16 then
    raise exception using errcode='22023',message='Invalid retrieval configuration';
  end if;
  select sqrt(sum(v*v)) into qnorm from unnest(p_embedding) v;
  if qnorm<=0 then raise exception using errcode='22023',message='Invalid query embedding'; end if;

  select count(*)*dimensions into coordinates
  from public.quizzo_sources s join public.quizzo_source_chunks c
    on c.source_id=s.id and c.processing_version=s.processing_version
  where s.notebook_id=p_notebook and s.status='ready'
    and (p_sources is null or s.id=any(p_sources))
    and c.embedding_model=wanted_model and c.embedding_dimension=dimensions;
  if coordinates>6000000 then raise exception using errcode='PT413',message='Select fewer sources'; end if;

  with scored as materialized (
    select s.id as source_id,s.processing_version,s.original_name,c.chunk_index,c.content,c.locator,
           case when sim.cosine is null then null else greatest(-1,least(1,sim.cosine)) end as similarity,
           hits.matches
    from public.quizzo_sources s
    join public.quizzo_source_chunks c on c.source_id=s.id and c.processing_version=s.processing_version
    cross join lateral (
      select sum(v.x*v.y) / nullif(sqrt(sum(v.x*v.x))*qnorm,0) as cosine
      from rows from (unnest(c.embedding),unnest(p_embedding)) v(x,y)
    ) sim
    cross join lateral (
      select case when p_keyword_weight=0 or cardinality(p_terms)=0 then 0 else (
        select count(*)::integer from unnest(p_terms) t
        where t=any(tsvector_to_array(to_tsvector('pg_catalog.simple'::regconfig,c.content)))
      ) end as matches
    ) hits
    where s.notebook_id=p_notebook and s.status='ready'
      and (p_sources is null or s.id=any(p_sources))
      and c.embedding_model=wanted_model and c.embedding_dimension=dimensions
  ), ranked as (
    select *, (1-p_keyword_weight)*greatest(0,coalesce(similarity,0))
      + p_keyword_weight*coalesce(matches::double precision/nullif(cardinality(p_terms),0),0) as score
    from scored
    where (similarity>0 and (p_min is null or similarity>=p_min))
       or (p_keyword_weight>0 and cardinality(p_terms)>0 and matches>=least(2,cardinality(p_terms)))
  ), unique_content as (
    select *,row_number() over (
      partition by md5(lower(regexp_replace(content,'[[:space:]]+',' ','g')))
      order by score desc,source_id,chunk_index
    ) as occurrence
    from ranked
  )
  select coalesce(jsonb_agg(to_jsonb(result) order by result.score desc,result.source_id,result.chunk_index),'[]'::jsonb)
  into results
  from (
    select source_id,processing_version,original_name,chunk_index,content,locator,similarity,matches,score
    from unique_content where occurrence=1 order by score desc,source_id,chunk_index limit p_limit
  ) result;
  return results;
end $$;

create or replace function public.quizzo_rag_recheck(
  p_actor uuid,p_notebook uuid,p_sources uuid[],p_snapshot jsonb,p_references jsonb
) returns boolean language sql stable security invoker set search_path='' as $$
  select public.quizzo_rag_scope(p_actor,p_notebook,p_sources)=p_snapshot
    and jsonb_typeof(p_references)='array' and jsonb_array_length(p_references) between 1 and 12
    and not exists(
      select 1 from jsonb_to_recordset(p_references) r(source_id uuid,processing_version integer,chunk_index integer,content text,locator jsonb)
      where not exists(
        select 1 from public.quizzo_sources s
        join public.quizzo_source_chunks c on c.source_id=s.id and c.processing_version=s.processing_version
        where s.notebook_id=p_notebook and s.status='ready'
          and (p_sources is null or s.id=any(p_sources))
          and s.id=r.source_id and c.processing_version=r.processing_version and c.chunk_index=r.chunk_index
          and c.content=r.content and c.locator=r.locator
      )
    );
$$;

commit;
