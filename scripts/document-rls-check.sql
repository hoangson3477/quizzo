-- Run after the ingestion migration in an isolated test database.
begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  fixture_source uuid := gen_random_uuid();
  note jsonb; source jsonb; lease_id uuid; row_data jsonb; parameters jsonb;
  profile jsonb := '{"model":"gemini-embedding-001","dimensions":128,"chunkingVersion":1,"targetTokens":640,"overlapTokens":96}';
begin
  if not exists (select 1 from storage.buckets where id='quizzo-documents' and not public and file_size_limit=2097152) then
    raise exception 'Bucket is not private or size limit is wrong';
  end if;
  if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
    and policyname='quizzo_documents_signed_only' and permissive='RESTRICTIVE') then
    raise exception 'Storage guard policy is missing';
  end if;
  if has_table_privilege('anon','public.quizzo_sources','SELECT')
     or has_table_privilege('authenticated','public.quizzo_sources','SELECT')
     or has_table_privilege('authenticated','public.quizzo_notebooks','INSERT')
     or has_table_privilege('authenticated','public.quizzo_source_chunks','SELECT')
     or has_function_privilege('authenticated','public.quizzo_document_action(uuid,text,uuid,jsonb)','EXECUTE')
     or has_function_privilege('anon','public.quizzo_document_worker(text,uuid,uuid,jsonb)','EXECUTE') then
    raise exception 'Browser roles should not reach document tables/functions';
  end if;

  if exists(select 1 from public.quizzo_sources where status in ('uploading','pending','processing','deleted')) then
    raise exception 'Use an isolated database without queued sources';
  end if;

  insert into auth.users(id) values(owner_id),(other_id);
  note := public.quizzo_document_action(owner_id,'notebook',null,'{"title":"Notebook test"}');
  parameters := jsonb_build_object('notebook_id',note->>'id','original_name','fixture.txt','mime_type','text/plain','file_size',42);
  begin
    perform public.quizzo_document_action(other_id,'begin',fixture_source,parameters);
    raise exception 'Cross-owner upload accepted';
  exception when sqlstate 'PT404' then null; end;
  source := public.quizzo_document_action(owner_id,'begin',fixture_source,parameters);
  if source->>'status' is distinct from 'uploading' then raise exception 'Incorrect upload state'; end if;
  perform public.quizzo_document_action(owner_id,'finalize',fixture_source);
  if (public.quizzo_document_action(owner_id,'begin',fixture_source,parameters)->>'status') is distinct from 'pending' then
    raise exception 'Upload retry changed the source';
  end if;
  begin
    perform public.quizzo_document_action(other_id,'delete',fixture_source);
    raise exception 'Cross-owner deletion accepted';
  exception when sqlstate 'PT404' then null; end;

  source := public.quizzo_document_worker('claim',null,null,jsonb_build_object('profile',profile));
  lease_id := (source->>'lease')::uuid;
  if source->>'status' is distinct from 'processing' then raise exception 'Worker could not claim'; end if;
  if public.quizzo_document_worker('checkpoint',fixture_source,gen_random_uuid(),'{"chunks":[]}') is distinct from 'false'::jsonb then
    raise exception 'Wrong lease accepted';
  end if;
  row_data := jsonb_build_object('chunk_index',0,'content','Fractions','locator','{"pageNumber":1}'::jsonb,
    'embedding',to_jsonb(array_fill(0.5::double precision,array[128])));
  perform public.quizzo_document_worker('checkpoint',fixture_source,lease_id,jsonb_build_object('chunks',jsonb_build_array(row_data),'hash',repeat('a',64)));
  perform public.quizzo_document_worker('fail',fixture_source,lease_id,'{"code":"embedding_rate_limited","retry":true}');
  update public.quizzo_sources set next_attempt_at=now() where id=fixture_source;
  source := public.quizzo_document_worker('claim',null,null,
    jsonb_build_object('profile',profile||'{"model":"gemini-embedding-2","dimensions":768}'::jsonb));
  lease_id := (source->>'lease')::uuid;
  if source->'processing_profile' is distinct from profile then raise exception 'Embedding profile changed during retry'; end if;
  begin
    perform public.quizzo_document_worker('checkpoint',fixture_source,lease_id,jsonb_build_object('chunks','[]'::jsonb,'hash',repeat('b',64)));
    raise exception 'Changed source accepted';
  exception when sqlstate 'PT409' then null; end;
  perform public.quizzo_document_worker('checkpoint',fixture_source,lease_id,jsonb_build_object('chunks',jsonb_build_array(row_data),'hash',repeat('a',64)));
  begin
    perform public.quizzo_document_worker('ready',fixture_source,lease_id,'{"count":2}');
    raise exception 'Incomplete chunks marked ready';
  exception when sqlstate 'PT409' then null; end;
  perform public.quizzo_document_worker('ready',fixture_source,lease_id,'{"count":1,"metadata":{"chunkCount":1}}');
  if (select status from public.quizzo_sources where id=fixture_source) is distinct from 'ready' then raise exception 'Not ready'; end if;
  if (select count(*) from public.quizzo_source_chunks where quizzo_source_chunks.source_id=fixture_source)<>1 then raise exception 'Duplicate chunks'; end if;

  update public.quizzo_sources set last_attempt_at=now()-interval '5 minutes' where id=fixture_source;
  source := public.quizzo_document_action(owner_id,'reprocess',fixture_source);
  if source->>'processing_version' is distinct from '2' or source->>'status' is distinct from 'pending' then
    raise exception 'Invalid reprocess state';
  end if;
  if exists(select 1 from public.quizzo_source_chunks c where c.source_id=fixture_source) then raise exception 'Old chunks left after reprocess'; end if;

  source := public.quizzo_document_worker('claim',null,null,jsonb_build_object('profile',profile));
  lease_id := (source->>'lease')::uuid;
  perform public.quizzo_document_worker('checkpoint',fixture_source,lease_id,jsonb_build_object('chunks',jsonb_build_array(row_data),'hash',repeat('a',64)));
  perform public.quizzo_document_action(owner_id,'delete',fixture_source);
  if exists(select 1 from public.quizzo_source_chunks c where c.source_id=fixture_source) then raise exception 'Orphan chunks after delete'; end if;
  if public.quizzo_document_worker('checkpoint',fixture_source,lease_id,'{"chunks":[]}') is distinct from 'false'::jsonb then
    raise exception 'Deleted source accepted a checkpoint';
  end if;
  if jsonb_array_length(public.quizzo_document_worker('cleanup'))<>0 then raise exception 'Cleanup ran before upload URL expiry'; end if;
  update public.quizzo_sources set upload_expires_at=now()-interval '1 minute' where id=fixture_source;
  if not (public.quizzo_document_worker('cleanup') @> jsonb_build_array(jsonb_build_object('id',fixture_source))) then
    raise exception 'Deleted source not scheduled for storage cleanup';
  end if;
  perform public.quizzo_document_worker('removed',fixture_source);
end $$;

rollback;
