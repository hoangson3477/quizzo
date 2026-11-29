begin;
-- Anonymous homework remains valid. Consent and a live roster binding at submission
-- are required for attribution. No historical name/code matching or backfill.
alter table public.quizzo_submissions add column study_user_id uuid references auth.users(id) on delete set null;
create index quizzo_submission_study_user on public.quizzo_submissions(study_user_id,created_at desc) where study_user_id is not null;
create index quizzo_study_class_assignments on public.quizzo_assignments(owner_id,class_id,created_at desc);
create index quizzo_study_saved_resources on public.quizzo_ai_artifacts(owner_id,created_at desc,id) where saved;
create table public.quizzo_study_practice (
 artifact_id uuid primary key references public.quizzo_ai_artifacts(id) on delete cascade,
 revision integer not null check(revision>0),
 correct boolean[] not null check(cardinality(correct) between 1 and 8 and array_position(correct,null) is null),
 completed_at timestamptz not null default now()
);
create index quizzo_practice_expiry on public.quizzo_study_practice(completed_at);
alter table public.quizzo_study_practice enable row level security;
revoke all on public.quizzo_study_practice from public,anon,authenticated;
grant all on public.quizzo_study_practice to service_role;

create function public.quizzo_study_linked(p_actor uuid,p_teacher uuid,p_class text,p_student text)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.quizzo_roster_accounts l
 join public.quizzo_teacher_accounts t on t.owner_id=l.teacher_id
 cross join lateral jsonb_array_elements(t.workspace->'classes') c
 where l.user_id=p_actor and l.teacher_id=p_teacher and l.class_id::text=p_class and l.student_id::text=p_student
 and c->>'id'=p_class and exists(select 1 from jsonb_array_elements(c->'students') s where s->>'id'=p_student));
$$;
create function public.quizzo_study_submit(p_actor uuid,p_assignment uuid,p_student text,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.quizzo_assignments%rowtype; result jsonb; previous boolean;
begin
 select * into a from public.quizzo_assignments where id=p_assignment for update;
 if not found then raise exception using errcode='PT404',message='Assignment unavailable'; end if;
 if not public.quizzo_study_linked(p_actor,a.owner_id,a.class_id,p_student) then
   raise exception using errcode='PT403',message='Roster account mismatch'; end if;
 select exists(select 1 from public.quizzo_submissions where assignment_id=a.id and student_id=p_student) into previous;
 result:=public.quizzo_homework_submit(a.id,p_student,p_payload);
 if not previous then update public.quizzo_submissions set study_user_id=p_actor where assignment_id=a.id and student_id=p_student; end if;
 return result;
end $$;

-- Only grounded artifacts owned by this actor can be practiced or offered as links.
create function public.quizzo_study_practice_save(p_actor uuid,p_book uuid,p_id uuid,p_revision integer,p_correct boolean[])
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.quizzo_ai_artifacts%rowtype; result public.quizzo_study_practice%rowtype;
begin
 select * into a from public.quizzo_ai_artifacts where id=p_id and notebook_id=p_book and owner_id=p_actor and kind='quiz'
   and (saved or created_at>now()-interval '1 hour') for update;
 if not found or public.quizzo_notebook_role(p_actor,p_book) is null then raise exception using errcode='PT404',message='Practice unavailable'; end if;
 if a.revision is distinct from p_revision or public.quizzo_chat_visible(p_actor,p_book,'{}',a.provenance)<>'{}'::jsonb then
   raise exception using errcode='PT409',message='Source changed'; end if;
 if cardinality(p_correct) is distinct from jsonb_array_length(a.material->'items') then raise exception using errcode='22023',message='Invalid marking'; end if;
 insert into public.quizzo_study_practice(artifact_id,revision,correct) values(a.id,a.revision,p_correct)
 on conflict(artifact_id) do update set correct=excluded.correct,revision=excluded.revision,completed_at=now()
 where quizzo_study_practice.revision<excluded.revision or quizzo_study_practice.completed_at<now()-interval '90 days';
 update public.quizzo_ai_artifacts set saved=true where id=a.id;
 select * into result from public.quizzo_study_practice where artifact_id=a.id;
 return jsonb_build_object('correct',(select count(*) from unnest(result.correct) v where v),'total',cardinality(result.correct),'at',result.completed_at);
end $$;

create function public.quizzo_study_history(p_actor uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 with hw as (
   select a.id,a.title,a.quiz,s.created_at,s.payload->'review' as review from public.quizzo_submissions s
   join public.quizzo_assignments a on a.id=s.assignment_id where s.study_user_id=p_actor
   and s.created_at>=now()-interval '90 days' and public.quizzo_study_linked(p_actor,a.owner_id,a.class_id,s.student_id)
   order by s.created_at desc,a.id limit 101
 ), private_artifacts as not materialized (
   select a.id,a.title,a.notebook_id,a.kind,a.config,a.revision,a.material,a.created_at
   from public.quizzo_ai_artifacts a where a.owner_id=p_actor and a.saved
   and public.quizzo_notebook_role(p_actor,a.notebook_id) is not null
   and public.quizzo_chat_visible(p_actor,a.notebook_id,'{}',a.provenance)='{}'::jsonb
 ), activity as (
   select h.id,h.title,h.created_at as at,'homework' as kind,null::text as focus,
    (select jsonb_agg(jsonb_build_object('correct',r->'correct','topic',h.quiz->>'studyTopic','type',coalesce(q->>'type','single')))
      from jsonb_array_elements(h.review) with ordinality rv(r,n)
      cross join lateral (select h.quiz->'questions'->(n::int-1) as q) question
      where r->'index'=to_jsonb(n-1) and r->'graded'='true'::jsonb and jsonb_typeof(r->'correct')='boolean'
    and jsonb_typeof(r->'answer')='object' and r->'answer'<>'{}'::jsonb and q is not null) as marks
   from hw h
   union all
   select a.id,a.title,p.completed_at,'practice',a.config->>'studyFocus',
    (select jsonb_agg(jsonb_build_object('correct',v,'type',item->'question'->>'type','topic',coalesce(nullif(a.config->>'topic',''),item->>'topic')))
      from unnest(p.correct) with ordinality rv(v,n)
      cross join lateral (select a.material->'items'->(n::int-1) as item) question)
   from private_artifacts a join public.quizzo_study_practice p on p.artifact_id=a.id and p.revision=a.revision
   where p.completed_at>=now()-interval '90 days'
 ), resources as (
   select a.id,a.title,a.notebook_id as "notebookId",a.kind,
    array(select distinct label from (select a.config->>'topic' as label union all
      select item->>'topic' from jsonb_array_elements(a.material->'items') item) topics where length(label) between 1 and 200) as topics
   from private_artifacts a order by a.created_at desc,a.id limit 100
 )
 select jsonb_build_object('activity',coalesce((select jsonb_agg(to_jsonb(v) order by at desc,id)
   from (select * from activity order by at desc,id limit 101) v),'[]'),
   'resources',coalesce((select jsonb_agg(to_jsonb(r)) from resources r),'[]'));
$$;

create function public.quizzo_study_class(p_actor uuid,p_class uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.quizzo_learning_teacher(p_actor) or not exists(select 1 from public.quizzo_teacher_accounts t
   cross join lateral jsonb_array_elements(t.workspace->'classes') with ordinality rooms(c,n)
   where t.owner_id=p_actor and c->>'id'=p_class::text and (n=1 or t.pro_until>now())) then
   raise exception using errcode='PT404',message='Class unavailable'; end if;
 return (with results as (
  select a.id,s.student_id,nullif(lower(btrim(a.quiz->>'studyTopic')),'') as topic,r->'correct'='true'::jsonb as ok
  from public.quizzo_assignments a join public.quizzo_submissions s on s.assignment_id=a.id
  cross join lateral jsonb_array_elements(s.payload->'review') with ordinality rv(r,n)
  where a.owner_id=p_actor and a.class_id=p_class::text and s.created_at>=now()-interval '90 days'
    and r->'index'=to_jsonb(n-1) and r->'graded'='true'::jsonb and jsonb_typeof(r->'correct')='boolean'
    and jsonb_typeof(r->'answer')='object' and r->'answer'<>'{}'::jsonb
    and a.quiz->'questions'->(n::int-1) is not null
    and coalesce(a.quiz->'questions'->(n::int-1)->>'type','single') in
      ('single','true_false','multiple','short_answer','puzzle','slider','pin')
 ), grouped as (
  select topic,count(*) as total,count(*) filter(where ok) as correct,count(distinct id) as exercises,
   count(distinct student_id) as participants from results group by topic having count(distinct student_id)>=5
 )
 select coalesce(jsonb_agg(to_jsonb(g) order by topic),'[]') from grouped g);
end $$;

create function public.quizzo_study_cleanup() returns void language sql security invoker set search_path='' as $$
 delete from public.quizzo_study_practice where completed_at<now()-interval '90 days';
 update public.quizzo_submissions set study_user_id=null where study_user_id is not null and created_at<now()-interval '90 days';
$$;
revoke all on function public.quizzo_study_linked(uuid,uuid,text,text),public.quizzo_study_submit(uuid,uuid,text,jsonb),
 public.quizzo_study_practice_save(uuid,uuid,uuid,integer,boolean[]),public.quizzo_study_history(uuid),
 public.quizzo_study_class(uuid,uuid),public.quizzo_study_cleanup() from public,anon,authenticated;
grant execute on function public.quizzo_study_linked(uuid,uuid,text,text),public.quizzo_study_submit(uuid,uuid,text,jsonb),
 public.quizzo_study_practice_save(uuid,uuid,uuid,integer,boolean[]),public.quizzo_study_history(uuid),
 public.quizzo_study_class(uuid,uuid),public.quizzo_study_cleanup() to service_role;
commit;
