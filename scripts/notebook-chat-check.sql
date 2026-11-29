-- Run against an isolated test database with the Phase 4 migration applied.
begin;
do $$
declare
  teacher uuid:=gen_random_uuid(); learner uuid:=gen_random_uuid(); second uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid(); unconfirmed uuid:=gen_random_uuid(); book uuid:=gen_random_uuid(); personal uuid:=gen_random_uuid();
  classroom uuid:=gen_random_uuid(); pupil uuid:=gen_random_uuid(); other_pupil uuid:=gen_random_uuid(); source uuid:=gen_random_uuid();
  chat uuid; other_chat uuid; turn uuid:=gen_random_uuid(); payload jsonb; reservation jsonb; citation jsonb;
  membership jsonb; answer jsonb:='{"answer":"Thông tin riêng [1]","grounded":true,"outcome":"supported","citations":[{"quote":"Thông tin riêng"}]}';
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (teacher,'phase4-teacher-'||teacher||'@example.test',now()), (learner,'phase4-a-'||learner||'@example.test',now()),
    (second,'phase4-b-'||second||'@example.test',now()), (outsider,'phase4-out-'||outsider||'@example.test',now()),
    (unconfirmed,'phase4-no-'||unconfirmed||'@example.test',null);
  insert into public.quizzo_teacher_accounts(owner_id,workspace) values(teacher,jsonb_build_object('classes',jsonb_build_array(
    jsonb_build_object('id',classroom,'name','10A16','students',jsonb_build_array(
      jsonb_build_object('id',pupil,'name','A','code','KEEP_PRIVATE'),jsonb_build_object('id',other_pupil,'name','B','code','KEEP_PRIVATE')
    ))),'folders','[]'::jsonb));
  insert into public.quizzo_notebooks(id,owner_id,title) values(book,teacher,'Book'),(personal,learner,'Personal');
  if has_table_privilege('authenticated','public.quizzo_ai_turns','SELECT')
     or has_function_privilege('anon','public.quizzo_chat_action(uuid,text,uuid,jsonb)','EXECUTE') then
    raise exception 'Private chat is exposed';
  end if;
  perform public.quizzo_notebook_manage(teacher,book,'rename','{"title":"Vật lý","description":"Chương 2"}');
  if public.quizzo_notebook_role(teacher,book) is distinct from 'owner' or public.quizzo_notebook_role(learner,book) is not null then
    raise exception 'Private notebook became visible';
  end if;
  begin
    perform public.quizzo_notebook_read(outsider,'sources',book);
    raise exception 'Unrelated learner listed private sources';
  exception when sqlstate 'PT404' then null; end;
  begin
    perform public.quizzo_notebook_manage(teacher,book,'link',jsonb_build_object('classId',classroom,'studentId',pupil,'email','phase4-no-'||unconfirmed||'@example.test'));
    raise exception 'Unconfirmed email accepted';
  exception when sqlstate 'PT404' then null; end;
  perform public.quizzo_notebook_manage(teacher,book,'link',jsonb_build_object('classId',classroom,'studentId',pupil,'email','phase4-a-'||learner||'@example.test'));
  perform public.quizzo_notebook_manage(teacher,book,'link',jsonb_build_object('classId',classroom,'studentId',other_pupil,'email','phase4-b-'||second||'@example.test'));
  membership:=public.quizzo_notebook_manage(teacher,book,'sharing');
  if membership::text like '%KEEP_PRIVATE%' or membership->'classes'->0->>'name' is distinct from '10A16' then
    raise exception 'Roster secret leaked or sharing list malformed';
  end if;
  perform public.quizzo_notebook_manage(teacher,book,'grant',jsonb_build_object('classId',classroom,'studentId',pupil));
  if public.quizzo_notebook_role(learner,book) is distinct from 'viewer' or public.quizzo_notebook_role(second,book) is not null then
    raise exception 'Direct share escaped its scope';
  end if;
  perform public.quizzo_notebook_manage(teacher,book,'grant',jsonb_build_object('classId',classroom));
  if public.quizzo_notebook_role(second,book) is distinct from 'viewer' or
     jsonb_array_length(public.quizzo_notebook_read(learner,'notebooks'))<>2 then raise exception 'Class sharing not visible'; end if;

  payload:=jsonb_build_object('notebook_id',book,'original_name','Lesson.txt','mime_type','text/plain','file_size',32);
  begin
    perform public.quizzo_document_action(learner,'begin',source,payload);
    raise exception 'Viewer was allowed to upload';
  exception when sqlstate 'PT404' then null; end;
  perform public.quizzo_document_action(teacher,'begin',source,payload);
  perform public.quizzo_document_action(teacher,'finalize',source);
  update public.quizzo_sources set status='ready',processing_profile='{"model":"gemini-embedding-001","dimensions":128}',
    processing_metadata='{"chunkCount":1}' where id=source;
  insert into public.quizzo_source_chunks(source_id,processing_version,chunk_index,content,locator,embedding,embedding_model,embedding_dimension,chunking_version)
    values(source,1,0,'Thông tin riêng của sổ.','{"pageNumber":1}',array_prepend(1::float8,array_fill(0::float8,array[127])),'gemini-embedding-001',128,1);
  if public.quizzo_notebook_read(learner,'source',source)->>'status' is distinct from 'ready' then raise exception 'Viewer cannot see source'; end if;
  begin
    perform public.quizzo_notebook_read(outsider,'source',source);
    raise exception 'Unauthorized signed URL precursor';
  exception when sqlstate 'PT404' then null; end;
  begin
    perform public.quizzo_document_action(second,'delete',source);
    raise exception 'Viewer was allowed to delete';
  exception when sqlstate 'PT404' then null; end;

  payload:=public.quizzo_rag_scope(learner,book,array[source]);
  if jsonb_array_length(public.quizzo_rag_search(learner,book,array[source],payload,
      array_prepend(1::float8,array_fill(0::float8,array[127])),array[]::text[],6,null,0))<>1 then
    raise exception 'Viewer cannot retrieve evidence';
  end if;

  chat:=(public.quizzo_chat_action(learner,'create',book,'{"title":"A chat"}')->>'id')::uuid;
  other_chat:=(public.quizzo_chat_action(second,'create',book,'{"title":"B chat"}')->>'id')::uuid;
  if jsonb_array_length(public.quizzo_chat_action(teacher,'list',book))<>0 or
     public.quizzo_chat_action(learner,'list',book)->0->>'id' is distinct from chat::text then raise exception 'Conversation listing leaked'; end if;
  begin
    perform public.quizzo_chat_action(second,'history',chat);
    raise exception 'Peer conversation was readable';
  exception when sqlstate 'PT404' then null; end;

  payload:=jsonb_build_object('requestId',turn,'question','Giải thích đoạn này?','sourceIds',jsonb_build_array(source));
  reservation:=public.quizzo_chat_action(learner,'reserve',chat,payload);
  begin
    perform public.quizzo_chat_action(learner,'reserve',chat,payload);
    raise exception 'Duplicate pending request acquired a second lease';
  exception when sqlstate 'PT409' then null; end;
  citation:=jsonb_build_array(jsonb_build_object('source_id',source,'version',1));
  perform public.quizzo_chat_action(learner,'finish',chat,jsonb_build_object('requestId',turn,'lease',reservation->>'lease','response',answer,'provenance',citation));
  if public.quizzo_chat_action(learner,'reserve',chat,payload)->>'cached' is distinct from 'true' then
    raise exception 'Ready request was not idempotent';
  end if;
  turn:=gen_random_uuid();
  reservation:=public.quizzo_chat_action(learner,'reserve',chat,jsonb_build_object('requestId',turn,'question','Vì sao?'));
  if reservation->'history'->0->>'question' is distinct from 'Giải thích đoạn này?' or
     reservation->'history'->0->'provenance' is distinct from citation then raise exception 'Previous turn not available'; end if;
  perform public.quizzo_chat_action(learner,'fail',chat,jsonb_build_object('requestId',turn,'lease',reservation->>'lease'));
  if public.quizzo_chat_action(learner,'reserve',chat,jsonb_build_object('requestId',turn,'question','Vì sao?'))->>'lease'=reservation->>'lease' then
    raise exception 'Retry reused a stale lease';
  end if;

  perform public.quizzo_document_action(teacher,'delete',source);
  if public.quizzo_chat_action(learner,'history',chat)->'turns'->0->'response'->>'outcome' is distinct from 'source_unavailable' or
      public.quizzo_chat_action(learner,'history',chat)::text like '%Thông tin riêng%' then raise exception 'Deleted source leaked via chat'; end if;
  perform public.quizzo_notebook_manage(teacher,book,'unlink',jsonb_build_object('classId',classroom,'studentId',pupil));
  if public.quizzo_notebook_role(learner,book) is not null or public.quizzo_notebook_role(second,book) is distinct from 'viewer' then
    raise exception 'Roster unlink did not revoke the correct account';
  end if;
  begin
    perform public.quizzo_chat_action(learner,'history',chat);
    raise exception 'Revoked viewer read their old conversation through the shared book';
  exception when sqlstate 'PT404' then null; end;
  if public.quizzo_chat_action(second,'history',other_chat)->>'id' is distinct from other_chat::text then
    raise exception 'Other conversation was incorrectly revoked';
  end if;
end $$;
rollback;
