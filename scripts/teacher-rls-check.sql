begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('11000000-0000-4000-8000-000000000061','qa-pro-owner@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000062','qa-pro-other@example.invalid',now()),
 ('11000000-0000-4000-8000-000000000063','qa-pro-admin@example.invalid',now());
insert into public.quizzo_teacher_admins values('qa-pro-admin@example.invalid');
set local role service_role;
do $$
declare owner uuid:='11000000-0000-4000-8000-000000000061'; other uuid:='11000000-0000-4000-8000-000000000062'; admin uuid:='11000000-0000-4000-8000-000000000063';
 r jsonb; old_until timestamptz; new_until timestamptz; job jsonb; i integer;
begin
 r:=public.quizzo_teacher_write(owner,'workspace','{"version":0,"operation":"create-class","workspace":{"classes":[{"id":"c","name":"QA","students":[]}],"folders":[]}}');
 if r->>'version'<>'1' then raise exception 'Workspace version';end if;
 begin perform public.quizzo_teacher_write(owner,'workspace','{"version":1,"operation":"create-class","workspace":{"classes":[{},{}],"folders":[]}}');raise exception 'Quota bypass';exception when sqlstate 'PT402' then null;end;
 begin perform public.quizzo_teacher_write(owner,'workspace','{"version":0,"workspace":{"classes":[],"folders":[]}}');raise exception 'Version bypass';exception when sqlstate 'PT409' then null;end;
 insert into public.quizzo_billing_orders(id,owner_id,period,amount,reference) values
 (gen_random_uuid(),owner,'month',59000,'QAOLDMONTH'),(gen_random_uuid(),other,'year',599000,'QAOLDYEAR');
 r:=public.quizzo_teacher_write(owner,'order','{"id":"22000000-0000-4000-8000-000000000061","period":"month","amount":1}');
 if r->>'amount'<>'75000' then raise exception 'Forged price';end if;
 r:=public.quizzo_teacher_write(other,'order',jsonb_build_object('id',gen_random_uuid(),'period','year','amount',1));
 if r->>'amount'<>'780000' then raise exception 'Forged annual price';end if;
 begin perform public.quizzo_teacher_write(other,'review-order','{"id":"22000000-0000-4000-8000-000000000061","status":"approved","transferReference":"QA-ONLY-TRANSACTION"}');raise exception 'Admin bypass';exception when insufficient_privilege then null;end;
 r:=public.quizzo_teacher_write(admin,'review-order','{"id":"22000000-0000-4000-8000-000000000061","status":"approved","transferReference":"QA-ONLY-TRANSACTION"}');
 select pro_until into old_until from public.quizzo_teacher_accounts where owner_id=owner;
 perform public.quizzo_teacher_write(admin,'review-order','{"id":"22000000-0000-4000-8000-000000000061","status":"approved","transferReference":"QA-ONLY-TRANSACTION"}');
 select pro_until into new_until from public.quizzo_teacher_accounts where owner_id=owner;
 if old_until is null or old_until<>new_until then raise exception 'Duplicate approval extended Pro';end if;
 for i in 1..3 loop
  job:=public.quizzo_teacher_write(other,'reserve-ai',jsonb_build_object('id','33000000-0000-4000-8000-'||lpad(i::text,12,'0'),'kind','analyze'));
 end loop;
 begin perform public.quizzo_teacher_write(other,'reserve-ai','{"id":"33000000-0000-4000-8000-000000000004","kind":"generate"}');raise exception 'Trial quota bypass';exception when sqlstate 'PT402' then null;end;
 perform public.quizzo_teacher_write(other,'claim-ai',jsonb_build_object('id',job->>'id','lease',job->>'lease'));
 begin perform public.quizzo_teacher_write(other,'claim-ai',jsonb_build_object('id',job->>'id','lease',job->>'lease'));raise exception 'Duplicate model claim';exception when sqlstate 'PT409' then null;end;
 perform public.quizzo_teacher_write(other,'finish-ai',jsonb_build_object('id',job->>'id','lease',job->>'lease','status','failed'));
 perform public.quizzo_teacher_write(other,'reserve-ai','{"id":"33000000-0000-4000-8000-000000000004","kind":"generate"}');
 r:=public.quizzo_teacher_write(other,'assignment',jsonb_build_object('id','44000000-0000-4000-8000-000000000001','title','QA','classId','c','deadline',now()+interval '1 day','quiz','{"questions":[]}'::jsonb,'roster','[{"id":"s1","name":"QA","code":"PRIVATE"}]'::jsonb));
 begin perform public.quizzo_teacher_write(other,'assignment',jsonb_build_object('id','44000000-0000-4000-8000-000000000002','title','QA','classId','c','deadline',now()+interval '1 day','quiz','{}'::jsonb,'roster','[]'::jsonb));raise exception 'Assignment quota bypass';exception when sqlstate 'PT402' then null;end;
 r:=public.quizzo_homework_submit('44000000-0000-4000-8000-000000000001','s1','{"correct":1}');
 r:=public.quizzo_homework_submit('44000000-0000-4000-8000-000000000001','s1','{"correct":999}');
 if r->>'correct'<>'1' then raise exception 'Duplicate homework changed score';end if;
 update public.quizzo_assignments set closed=true where id='44000000-0000-4000-8000-000000000001';
 begin perform public.quizzo_homework_submit('44000000-0000-4000-8000-000000000001','s1','{}');raise exception 'Closed assignment submitted';exception when sqlstate 'PT409' then null;end;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.quizzo_teacher_write(uuid,text,jsonb)','execute') or has_function_privilege('anon','public.quizzo_teacher_write(uuid,text,jsonb)','execute') then raise exception 'Public plan write';end if;
 if has_table_privilege('authenticated','public.quizzo_teacher_accounts','update') then raise exception 'Client entitlement mutation';end if;
 if has_column_privilege('authenticated','public.quizzo_reports','payload','select') then raise exception 'Client report detail bypass';end if;
 if not exists(select 1 from pg_class where oid='public.quizzo_submissions'::regclass and relrowsecurity) then raise exception 'Missing RLS';end if;
end $$;
insert into public.quizzo_reports(id,owner_id,title,mode,room_version,payload) values('qa-pro-report','11000000-0000-4000-8000-000000000061','QA','classic',1,'{}');
set local request.jwt.claim.sub='11000000-0000-4000-8000-000000000062';
set local role authenticated;
do $$ begin if exists(select 1 from public.quizzo_reports where id='qa-pro-report') then raise exception 'Cross-owner report leak';end if;end $$;
reset role;
rollback;
select 'Teacher SQL checks passed, fixtures rolled back' as result;
