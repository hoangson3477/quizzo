begin;
-- Internal validator; no browser execution or new table grants.
create or replace function public.quizzo_normalize_question(item jsonb, ready boolean)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare kind text; result jsonb; choices jsonb; accepted jsonb; v jsonb; n integer; d numeric; c numeric; seen text[]:='{}'; key text; indices integer[]:='{}';
begin
  if jsonb_typeof(item) is distinct from 'object' then raise exception 'Invalid question' using errcode='22023'; end if;
  if item ? 'type' and jsonb_typeof(item->'type') is distinct from 'string' then raise exception 'Invalid question type' using errcode='22023'; end if;
  kind:=coalesce(item->>'type','single');
  if kind not in ('single','true_false','multiple','short_answer') then raise exception 'Unknown question type' using errcode='22023'; end if;
  foreach key in array array['text','image','explanation'] loop
    if item ? key and jsonb_typeof(item->key) is distinct from 'string' then raise exception 'Invalid text' using errcode='22023'; end if;
  end loop;
  if char_length(coalesce(item->>'text',''))>240 or char_length(coalesce(item->>'explanation',''))>300 or char_length(coalesce(item->>'image',''))>1200 or (ready and btrim(coalesce(item->>'text',''))='') then raise exception 'Invalid question content' using errcode='22023'; end if;
  if coalesce(item->>'image','')<>'' and (item->>'image' !~ '^https?://[^[:space:]]+$' or item->>'image' ~ '^https?://[^/]*@') then raise exception 'Invalid image URL' using errcode='22023'; end if;
  if item ? 'duration' and jsonb_typeof(item->'duration') is distinct from 'number' then raise exception 'Invalid duration' using errcode='22023'; end if;
  d:=coalesce((item->>'duration')::numeric,20);
  if d<5 or d>120 or d<>trunc(d) then raise exception 'Invalid duration' using errcode='22023'; end if;
  result:=jsonb_build_object('type',kind,'text',btrim(coalesce(item->>'text','')),'duration',d::integer,'image',coalesce(item->>'image',''),'explanation',btrim(coalesce(item->>'explanation','')));
  if kind='short_answer' then
    accepted:=item->'acceptedAnswers';
    if jsonb_typeof(accepted) is distinct from 'array' then raise exception 'Accepted answers required' using errcode='22023'; end if;
    if jsonb_array_length(accepted) not between 1 and 8 then raise exception 'Accepted answer count' using errcode='22023'; end if;
    choices:='[]'::jsonb;
    for v in select value from jsonb_array_elements(accepted) loop
      if jsonb_typeof(v) is distinct from 'string' or char_length(v#>>'{}')>120 or (ready and btrim(v#>>'{}')='') then raise exception 'Invalid accepted answer' using errcode='22023'; end if;
      key:=lower(normalize(regexp_replace(btrim(v#>>'{}'),'[[:space:]]+',' ','g'),NFC));
      if key<>'' and key=any(seen) then raise exception 'Duplicate accepted answer' using errcode='22023'; end if;
      seen:=array_append(seen,key);choices:=choices||jsonb_build_array(btrim(v#>>'{}'));
    end loop;
    return result||jsonb_build_object('answers','[]'::jsonb,'acceptedAnswers',choices);
  end if;
  choices:=case when kind='true_false' then '["Đúng","Sai"]'::jsonb else item->'answers' end;
  if jsonb_typeof(choices) is distinct from 'array' then raise exception 'Choices required' using errcode='22023'; end if;
  n:=jsonb_array_length(choices);
  if n not between 2 and 6 then raise exception 'Need 2-6 choices' using errcode='22023'; end if;
  accepted:='[]'::jsonb;
  for v in select value from jsonb_array_elements(choices) loop
    if jsonb_typeof(v) is distinct from 'string' or char_length(v#>>'{}')>120 or (ready and btrim(v#>>'{}')='') then raise exception 'Invalid choice' using errcode='22023'; end if;
    accepted:=accepted||jsonb_build_array(btrim(v#>>'{}'));
  end loop;
  result:=result||jsonb_build_object('answers',accepted);
  if kind='multiple' then
    choices:=coalesce(item->'correctAnswers','[]'::jsonb);
    if jsonb_typeof(choices) is distinct from 'array' then raise exception 'Correct choices required' using errcode='22023'; end if;
    if jsonb_array_length(choices)>n or (ready and jsonb_array_length(choices)<2) then raise exception 'Need at least 2 correct choices' using errcode='22023'; end if;
    for v in select value from jsonb_array_elements(choices) loop
      if jsonb_typeof(v) is distinct from 'number' then raise exception 'Invalid correct choice' using errcode='22023'; end if;
      c:=(v#>>'{}')::numeric;
      if c<0 or c>=n or c<>trunc(c) or c::integer=any(indices) then raise exception 'Invalid correct choice' using errcode='22023'; end if;
      indices:=array_append(indices,c::integer);
    end loop;
    return result||jsonb_build_object('correctAnswers',coalesce((select jsonb_agg(i order by i) from unnest(indices) i),'[]'::jsonb));
  end if;
  if item ? 'correct' and jsonb_typeof(item->'correct') is distinct from 'number' then raise exception 'Invalid correct answer' using errcode='22023'; end if;
  c:=coalesce((item->>'correct')::numeric,0);
  if c<0 or c>=n or c<>trunc(c) then raise exception 'Invalid correct answer' using errcode='22023'; end if;
  return result||jsonb_build_object('correct',c::integer);
end;
$$;
revoke all on function public.quizzo_normalize_question(jsonb,boolean) from public,anon,authenticated;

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
  select coalesce(jsonb_agg(public.quizzo_normalize_question(value,status_value='ready') order by ord),'[]'::jsonb) into qs from jsonb_array_elements(qs) with ordinality as x(value,ord);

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
    insert into public.quizzo_questions(quiz_id,position,payload) values(p_id,idx,item);
    idx:=idx+1;
  end loop;
  return to_jsonb(result);
end;
$$;


revoke all on function public.quizzo_save_quiz(jsonb,text,integer) from public,anon;
grant execute on function public.quizzo_save_quiz(jsonb,text,integer) to authenticated;
commit;
