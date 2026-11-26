begin;
create or replace function public.quizzo_normalize_question_v1(item jsonb, ready boolean)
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
revoke all on function public.quizzo_normalize_question_v1(jsonb,boolean) from public,anon,authenticated;

create or replace function public.quizzo_normalize_question(item jsonb,ready boolean)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare kind text; result jsonb; arr jsonb; v jsonb; n integer; numbers integer[]:='{}'; key text; num numeric; low numeric; high numeric; step_value numeric; target_value numeric; tolerance_value numeric; point jsonb;
begin
  kind:=coalesce(item->>'type','single');
  if kind in ('single','true_false','multiple','short_answer') then return public.quizzo_normalize_question_v1(item,ready); end if;
  if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'type') is distinct from 'string' or kind not in ('puzzle','slider','pin','poll','word_cloud','slide') then raise exception 'Unknown activity type' using errcode='22023'; end if;
  result:=public.quizzo_normalize_question_v1(item||jsonb_build_object('type','single','answers',jsonb_build_array('a','b'),'correct',0),ready)-'correct';
  result:=result||jsonb_build_object('type',kind,'answers','[]'::jsonb);
  if kind='word_cloud' then return result; end if;
  if kind='slide' then
    if item ? 'body' and (jsonb_typeof(item->'body') is distinct from 'string' or char_length(item->>'body')>2000) then raise exception 'Invalid slide body' using errcode='22023'; end if;
    return result||jsonb_build_object('body',coalesce(item->>'body',''));
  end if;
  if kind='pin' then
    point:=coalesce(item->'target','{"x":0.5,"y":0.5,"radius":0.1}'::jsonb);
    if jsonb_typeof(point) is distinct from 'object' then raise exception 'Invalid pin area' using errcode='22023'; end if;
    foreach key in array array['x','y','radius'] loop
      if jsonb_typeof(point->key) is distinct from 'number' then raise exception 'Invalid pin coordinate' using errcode='22023'; end if;
      num:=(point->>key)::numeric;
      if num<0 or num>1 or (key='radius' and (num<0.01 or num>0.5)) then raise exception 'Invalid pin area' using errcode='22023'; end if;
    end loop;
    if ready and coalesce(item->>'image','')='' then raise exception 'Pin requires image' using errcode='22023'; end if;
    return result||jsonb_build_object('target',jsonb_build_object('x',(point->>'x')::numeric,'y',(point->>'y')::numeric,'radius',(point->>'radius')::numeric));
  end if;
  if kind='slider' then
    foreach key in array array['min','max','step','target','tolerance'] loop
      if item ? key and jsonb_typeof(item->key) is distinct from 'number' then raise exception 'Invalid slider number' using errcode='22023'; end if;
    end loop;
    low:=coalesce((item->>'min')::numeric,0);high:=coalesce((item->>'max')::numeric,100);step_value:=coalesce((item->>'step')::numeric,1);target_value:=coalesce((item->>'target')::numeric,50);tolerance_value:=coalesce((item->>'tolerance')::numeric,0);
    if abs(low)>1000000000 or abs(high)>1000000000 or low>=high or step_value<=0 or step_value>high-low or target_value<low or target_value>high or tolerance_value<0 or tolerance_value>high-low then raise exception 'Invalid slider interval' using errcode='22023'; end if;
    if (high-low)/step_value>10000 or abs((high-low)/step_value-round((high-low)/step_value))>0.000001 or abs((target_value-low)/step_value-round((target_value-low)/step_value))>0.000001 then raise exception 'Unreachable slider value' using errcode='22023'; end if;
    if item ? 'unit' and (jsonb_typeof(item->'unit') is distinct from 'string' or char_length(item->>'unit')>20) then raise exception 'Invalid slider unit' using errcode='22023'; end if;
    return result||jsonb_build_object('min',low,'max',high,'step',step_value,'target',target_value,'tolerance',tolerance_value,'unit',coalesce(item->>'unit',''));
  end if;
  arr:=item->'answers';
  if jsonb_typeof(arr) is distinct from 'array' then raise exception 'Activity choices required' using errcode='22023'; end if;
  n:=jsonb_array_length(arr);
  if n<2 or n>(case when kind='puzzle' then 8 else 6 end) then raise exception 'Invalid activity choice count' using errcode='22023'; end if;
  for v in select value from jsonb_array_elements(arr) loop
    if jsonb_typeof(v) is distinct from 'string' or char_length(v#>>'{}')>120 or (ready and btrim(v#>>'{}')='') then raise exception 'Invalid activity choice' using errcode='22023'; end if;
  end loop;
  result:=result||jsonb_build_object('answers',arr);
  if kind='poll' then return result; end if;
  if ready and (select count(distinct lower(normalize(btrim(value#>>'{}'),NFC))) from jsonb_array_elements(arr))<>n then raise exception 'Duplicate puzzle items' using errcode='22023'; end if;
  arr:=coalesce(item->'correctOrder',(select jsonb_agg(i) from generate_series(0,n-1) i));
  if jsonb_typeof(arr) is distinct from 'array' then raise exception 'Invalid puzzle order' using errcode='22023'; end if;
  if jsonb_array_length(arr)<>n then raise exception 'Incomplete puzzle order' using errcode='22023'; end if;
  for v in select value from jsonb_array_elements(arr) loop
    if jsonb_typeof(v) is distinct from 'number' then raise exception 'Invalid puzzle index' using errcode='22023'; end if;
    num:=(v#>>'{}')::numeric;
    if num<0 or num>=n or num<>trunc(num) or num::integer=any(numbers) then raise exception 'Invalid puzzle permutation' using errcode='22023'; end if;
    numbers:=array_append(numbers,num::integer);
  end loop;
  return result||jsonb_build_object('correctOrder',to_jsonb(numbers));
end;
$$;
revoke all on function public.quizzo_normalize_question(jsonb,boolean) from public,anon,authenticated;
revoke all on function public.quizzo_normalize_question_v1(jsonb,boolean) from public,anon,authenticated;
commit;

