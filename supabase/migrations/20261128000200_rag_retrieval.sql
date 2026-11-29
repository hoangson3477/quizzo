begin;

create index quizzo_sources_ready_scope
  on public.quizzo_sources(owner_id,notebook_id,id,processing_version) where status='ready';

-- Service-only RPCs receive the actor from Supabase Auth, never from browser JSON.
create function public.quizzo_rag_scope(p_actor uuid,p_notebook uuid,p_sources uuid[])
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare items jsonb;
begin
  if p_actor is null or not exists(
    select 1 from public.quizzo_notebooks where id=p_notebook and owner_id=p_actor
  ) then raise exception using errcode='PT404',message='Notebook not found'; end if;
  if p_sources is not null then
    if cardinality(p_sources) not between 1 and 50 then
      raise exception using errcode='22023',message='Invalid source selection';
    end if;
    if exists(
      select 1 from unnest(p_sources) as selected(source_id)
      where not exists(select 1 from public.quizzo_sources s where s.id=selected.source_id
        and s.owner_id=p_actor and s.notebook_id=p_notebook and s.status<>'deleted')
    ) then raise exception using errcode='PT404',message='Source not found'; end if;
    if exists(select 1 from public.quizzo_sources s where s.owner_id=p_actor and s.notebook_id=p_notebook
      and s.id=any(p_sources) and s.status<>'ready')
      then raise exception using errcode='PT409',message='Selected source not ready'; end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'version',s.processing_version,'model',s.processing_profile->'model',
    'dimensions',s.processing_profile->'dimensions','chunks',s.processing_metadata->'chunkCount'
  ) order by s.id),'[]'::jsonb) into items
  from public.quizzo_sources s
  where s.owner_id=p_actor and s.notebook_id=p_notebook and s.status='ready'
    and (p_sources is null or s.id=any(p_sources));
  return items;
end $$;

create function public.quizzo_rag_search(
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
  where s.owner_id=p_actor and s.notebook_id=p_notebook and s.status='ready'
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
    where s.owner_id=p_actor and s.notebook_id=p_notebook and s.status='ready'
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

create function public.quizzo_rag_recheck(
  p_actor uuid,p_notebook uuid,p_sources uuid[],p_snapshot jsonb,p_references jsonb
) returns boolean language sql stable security invoker set search_path='' as $$
  select public.quizzo_rag_scope(p_actor,p_notebook,p_sources)=p_snapshot
    and jsonb_typeof(p_references)='array' and jsonb_array_length(p_references) between 1 and 12
    and not exists(
      select 1 from jsonb_to_recordset(p_references) r(source_id uuid,processing_version integer,chunk_index integer,content text,locator jsonb)
      where not exists(
        select 1 from public.quizzo_sources s
        join public.quizzo_source_chunks c on c.source_id=s.id and c.processing_version=s.processing_version
        where s.owner_id=p_actor and s.notebook_id=p_notebook and s.status='ready'
          and (p_sources is null or s.id=any(p_sources))
          and s.id=r.source_id and c.processing_version=r.processing_version and c.chunk_index=r.chunk_index
          and c.content=r.content and c.locator=r.locator
      )
    );
$$;

revoke all on function public.quizzo_rag_scope(uuid,uuid,uuid[]),
  public.quizzo_rag_search(uuid,uuid,uuid[],jsonb,double precision[],text[],integer,double precision,double precision),
  public.quizzo_rag_recheck(uuid,uuid,uuid[],jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_rag_scope(uuid,uuid,uuid[]),
  public.quizzo_rag_search(uuid,uuid,uuid[],jsonb,double precision[],text[],integer,double precision,double precision),
  public.quizzo_rag_recheck(uuid,uuid,uuid[],jsonb,jsonb) to service_role;

commit;
