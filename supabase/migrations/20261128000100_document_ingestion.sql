begin;

create table public.quizzo_notebooks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check(char_length(title) between 1 and 80),
  created_at timestamptz not null default now(),
  unique(id, owner_id)
);
create index quizzo_notebooks_owner on public.quizzo_notebooks(owner_id, created_at desc);

create table public.quizzo_sources (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  notebook_id uuid not null,
  original_name text not null check(char_length(original_name) between 1 and 180),
  mime_type text not null check(mime_type in (
    'application/pdf','text/plain','text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )),
  file_size integer not null check(file_size between 1 and 2097152),
  storage_path text not null unique,
  status text not null default 'uploading'
    check(status in ('uploading','pending','processing','ready','failed','deleted')),
  processing_version integer not null default 1 check(processing_version > 0),
  attempts integer not null default 0 check(attempts between 0 and 3),
  lease uuid,
  lease_until timestamptz,
  next_attempt_at timestamptz not null default now(),
  upload_expires_at timestamptz not null default now()+interval '2 hours 15 minutes',
  storage_removed_at timestamptz,
  started_at timestamptz,
  last_attempt_at timestamptz,
  completed_at timestamptz,
  error_code text,
  processing_profile jsonb,
  processing_hash text check(processing_hash ~ '^[0-9a-f]{64}$'),
  processing_metadata jsonb,
  created_at timestamptz not null default now(),
  foreign key(notebook_id,owner_id) references public.quizzo_notebooks(id,owner_id) on delete cascade,
  unique(id,processing_version)
);
create index quizzo_sources_notebook on public.quizzo_sources(notebook_id,created_at desc) where status<>'deleted';
create index quizzo_sources_owner on public.quizzo_sources(owner_id,created_at desc);
create index quizzo_sources_processing on public.quizzo_sources(next_attempt_at,created_at) where status in ('pending','processing');
create index quizzo_sources_cleanup on public.quizzo_sources(upload_expires_at) where status in ('uploading','deleted') and storage_removed_at is null;

-- Keep typed arrays until the target project/version of pgvector is verified.
create table public.quizzo_source_chunks (
  source_id uuid not null,
  processing_version integer not null,
  chunk_index integer not null check(chunk_index>=0),
  content text not null check(char_length(content) between 1 and 10000),
  locator jsonb not null check(jsonb_typeof(locator)='object'),
  embedding double precision[] not null,
  embedding_model text not null,
  embedding_dimension integer not null check(embedding_dimension between 128 and 3072),
  chunking_version integer not null,
  created_at timestamptz not null default now(),
  primary key(source_id,processing_version,chunk_index),
  foreign key(source_id,processing_version) references public.quizzo_sources(id,processing_version) on delete cascade,
  check(array_ndims(embedding)=1 and cardinality(embedding)=embedding_dimension
    and array_position(embedding,null) is null
    and not ('NaN'::double precision=any(embedding) or 'Infinity'::double precision=any(embedding)
        or '-Infinity'::double precision=any(embedding)))
);

alter table public.quizzo_notebooks enable row level security;
alter table public.quizzo_sources enable row level security;
alter table public.quizzo_source_chunks enable row level security;
-- Browser roles go through authenticated API handlers. No direct table or storage object grants.
revoke all on public.quizzo_notebooks,public.quizzo_sources,public.quizzo_source_chunks from public,anon,authenticated;
grant all on public.quizzo_notebooks,public.quizzo_sources,public.quizzo_source_chunks to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('quizzo-documents','quizzo-documents',false,2097152,array[
  'application/pdf','text/plain','text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
-- Protect this bucket even if a broader permissive Storage policy exists.
create policy quizzo_documents_signed_only on storage.objects as restrictive
  for all to anon,authenticated
  using (bucket_id <> 'quizzo-documents')
  with check (bucket_id <> 'quizzo-documents');

create function public.quizzo_document_action(p_actor uuid,p_action text,p_id uuid,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.quizzo_sources%rowtype; n public.quizzo_notebooks%rowtype;
begin
  if p_actor is null then raise exception using errcode='42501',message='Missing actor'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text,83));
  if p_action='notebook' then
    if (select count(*) from public.quizzo_notebooks where owner_id=p_actor)>=20 then
      raise exception using errcode='PT402',message='Notebook limit';
    end if;
    insert into public.quizzo_notebooks(owner_id,title) values(p_actor,p_data->>'title') returning * into n;
    return to_jsonb(n);
  elsif p_action='begin' then
    if not exists(select 1 from public.quizzo_notebooks where id=(p_data->>'notebook_id')::uuid and owner_id=p_actor) then
      raise exception using errcode='PT404',message='Notebook not found';
    end if;
    select * into s from public.quizzo_sources where id=p_id;
    if found then
      if s.owner_id<>p_actor then raise exception using errcode='PT404',message='Source not found'; end if;
      if s.status<>'deleted' and (s.status<>'uploading' or s.created_at>now()-interval '10 minutes') and
        s.notebook_id=(p_data->>'notebook_id')::uuid and s.original_name=p_data->>'original_name' and
        s.mime_type=p_data->>'mime_type' and s.file_size=(p_data->>'file_size')::integer then
        return to_jsonb(s);
      end if;
      raise exception using errcode='PT409',message='Upload changed';
    end if;
    if (select count(*) from public.quizzo_sources where owner_id=p_actor and created_at>now()-interval '1 minute')>=5 then
      raise exception using errcode='PT429',message='Upload rate limit';
    end if;
    if (select count(*) from public.quizzo_sources where owner_id=p_actor and status<>'deleted')>=50 then
      raise exception using errcode='PT402',message='Source limit';
    end if;
    insert into public.quizzo_sources(id,owner_id,notebook_id,original_name,mime_type,file_size,storage_path)
    values(p_id,p_actor,(p_data->>'notebook_id')::uuid,p_data->>'original_name',p_data->>'mime_type',
           (p_data->>'file_size')::integer,p_actor::text||'/'||p_id::text)
    returning * into s;
    return to_jsonb(s);
  end if;

  select * into s from public.quizzo_sources where id=p_id and owner_id=p_actor for update;
  if not found or (s.status='deleted' and p_action<>'delete') then
    raise exception using errcode='PT404',message='Source not found';
  end if;

  if p_action='finalize' then
    if s.status='uploading' and s.upload_expires_at>now() then
      update public.quizzo_sources set status='pending',next_attempt_at=now() where id=p_id returning * into s;
    elsif s.status='uploading' then
      raise exception using errcode='PT409',message='Upload expired';
    end if;
  elsif p_action='delete' then
    if s.status<>'deleted' then
      update public.quizzo_sources set status='deleted',lease=null,lease_until=null where id=p_id returning * into s;
      delete from public.quizzo_source_chunks where source_id=p_id;
    end if;
  elsif p_action='reprocess' then
    if s.status not in ('ready','failed') or s.last_attempt_at>now()-interval '1 minute' then
      raise exception using errcode='PT409',message='Source not ready to reprocess';
    end if;
    delete from public.quizzo_source_chunks where source_id=p_id;
    update public.quizzo_sources set status='pending',processing_version=processing_version+1,attempts=0,
      lease=null,lease_until=null,next_attempt_at=now(),started_at=null,completed_at=null,
      processing_profile=null,processing_hash=null,processing_metadata=null,error_code=null where id=p_id returning * into s;
  else
    raise exception using errcode='22023',message='Invalid action';
  end if;
  return to_jsonb(s);
end $$;

create function public.quizzo_document_worker(p_action text,p_id uuid default null,p_lease uuid default null,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.quizzo_sources%rowtype; cnt integer; max_index integer;
begin
  if p_action='claim' then
    update public.quizzo_sources set status='failed',error_code='processing_timeout',
      completed_at=now(),lease=null,lease_until=null
      where status='processing' and lease_until<=now() and attempts>=3;
    select * into s from public.quizzo_sources
      where attempts<3 and ((status='pending' and next_attempt_at<=now()) or (status='processing' and lease_until<=now()))
      order by next_attempt_at,created_at limit 1 for update skip locked;
    if not found then return null; end if;
    update public.quizzo_sources set status='processing',attempts=attempts+1,lease=gen_random_uuid(),
      lease_until=now()+interval '2 minutes', started_at=coalesce(started_at,now()),last_attempt_at=now(),
      processing_profile=coalesce(processing_profile,p_data->'profile'),error_code=null
      where id=s.id returning * into s;
    return to_jsonb(s);
  elsif p_action='cleanup' then
    update public.quizzo_sources set status='deleted'
      where status='uploading' and upload_expires_at<=now();
    return coalesce((select jsonb_agg(to_jsonb(t)) from (
      select id,storage_path from public.quizzo_sources where status='deleted'
        and storage_removed_at is null and upload_expires_at<=now() order by upload_expires_at limit 10
    ) t),'[]'::jsonb);
  elsif p_action='removed' then
    update public.quizzo_sources set storage_removed_at=now() where id=p_id and status='deleted';
    return 'true'::jsonb;
  end if;

  select * into s from public.quizzo_sources where id=p_id and status='processing'
    and lease=p_lease and lease_until>now() for update;
  if not found then return 'false'::jsonb; end if;

  if p_action='checkpoint' then
    if coalesce(p_data->>'hash','') !~ '^[0-9a-f]{64}$' then
      raise exception using errcode='22023',message='Invalid source fingerprint';
    end if;
    if s.processing_hash is not null and p_data->>'hash' is distinct from s.processing_hash then
      raise exception using errcode='PT409',message='Source contents changed';
    end if;
    if jsonb_array_length(p_data->'chunks')>16 then raise exception using errcode='22023',message='Too many chunks'; end if;
    insert into public.quizzo_source_chunks(source_id,processing_version,chunk_index,content,locator,
      embedding,embedding_model,embedding_dimension,chunking_version)
      select s.id,s.processing_version,c.chunk_index,c.content,c.locator,c.embedding,
        s.processing_profile->>'model',(s.processing_profile->>'dimensions')::integer,
        (s.processing_profile->>'chunkingVersion')::integer
      from jsonb_to_recordset(p_data->'chunks') c(chunk_index integer,content text,locator jsonb,embedding double precision[])
      on conflict(source_id,processing_version,chunk_index) do nothing;
    update public.quizzo_sources set lease_until=now()+interval '2 minutes',
      processing_hash=coalesce(processing_hash,p_data->>'hash') where id=p_id;
  elsif p_action='ready' then
    select count(*),max(chunk_index) into cnt,max_index from public.quizzo_source_chunks
      where source_id=p_id and processing_version=s.processing_version;
    if cnt=0 or cnt<>coalesce((p_data->>'count')::integer,0) or max_index<>cnt-1 then
      raise exception using errcode='PT409',message='Incomplete chunks';
    end if;
    update public.quizzo_sources set status='ready',completed_at=now(),lease=null,lease_until=null,
      processing_metadata=p_data->'metadata',error_code=null where id=p_id;
  elsif p_action='fail' then
    update public.quizzo_sources set
      status=case when attempts<3 and p_data->>'retry'='true' then 'pending' else 'failed' end,
      next_attempt_at=now()+make_interval(secs=>30*attempts),
      completed_at=case when attempts<3 and p_data->>'retry'='true' then null else now() end,
      error_code=left(p_data->>'code',80),lease=null,lease_until=null where id=p_id;
  else
    raise exception using errcode='22023',message='Invalid worker action';
  end if;
  return 'true'::jsonb;
end $$;

revoke all on function public.quizzo_document_action(uuid,text,uuid,jsonb),
  public.quizzo_document_worker(text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_document_action(uuid,text,uuid,jsonb),
  public.quizzo_document_worker(text,uuid,uuid,jsonb) to service_role;

commit;
