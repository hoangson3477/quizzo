-- This service-only function needs to look up verified emails in auth.users.
-- Do not grant the service role broad read access to the auth schema.
alter function public.quizzo_teacher_write(uuid,text,jsonb) security definer;
revoke all on function public.quizzo_teacher_write(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_teacher_write(uuid,text,jsonb) to service_role;

create function public.quizzo_homework_submit(p_assignment uuid,p_student text,p_payload jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a public.quizzo_assignments%rowtype; result jsonb;
begin
 select * into a from public.quizzo_assignments where id=p_assignment for update;
 if not found or a.closed or a.deadline<=clock_timestamp() then raise exception 'Assignment closed' using errcode='PT409';end if;
 if not exists(select 1 from jsonb_array_elements(a.roster) s where s->>'id'=p_student) then raise exception 'Unknown student' using errcode='42501';end if;
 if octet_length(p_payload::text)>100000 then raise exception 'Submission too large' using errcode='22023';end if;
 insert into public.quizzo_submissions(assignment_id,student_id,payload) values(p_assignment,p_student,p_payload) on conflict do nothing;
 select payload into result from public.quizzo_submissions where assignment_id=p_assignment and student_id=p_student;
 return result;
end $$;
revoke all on function public.quizzo_homework_submit(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.quizzo_homework_submit(uuid,text,jsonb) to service_role;
