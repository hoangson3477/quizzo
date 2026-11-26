alter table public.quizzo_assignments add column group_id uuid;
create index quizzo_assignment_group on public.quizzo_assignments(owner_id,group_id) where group_id is not null;

create function public.quizzo_assign_group(p_actor uuid,p_group uuid,p_classes jsonb,p_quiz jsonb,p_title text,p_deadline timestamptz)
returns void language plpgsql security invoker set search_path=public as $$
declare account public.quizzo_teacher_accounts%rowtype; cid text; classroom jsonb; aid uuid;
begin
 select * into account from public.quizzo_teacher_accounts where owner_id=p_actor for update;
 if account.pro_until is null or account.pro_until<=now() then raise exception 'Pro required' using errcode='PT402'; end if;
 if exists(select 1 from public.quizzo_assignments where owner_id=p_actor and group_id=p_group) then return; end if;
 if jsonb_array_length(p_classes) not between 2 and 20 then raise exception 'Invalid classes' using errcode='22023'; end if;
 for cid in select jsonb_array_elements_text(p_classes) loop
  select value into classroom from jsonb_array_elements(account.workspace->'classes') where value->>'id'=cid;
  if classroom is null or jsonb_array_length(classroom->'students')=0 then raise exception 'Empty class' using errcode='22023'; end if;
  aid:=gen_random_uuid();
  perform public.quizzo_teacher_write(p_actor,'assignment',jsonb_build_object('id',aid,'title',p_title,'classId',cid,'deadline',p_deadline,'quiz',p_quiz,'roster',classroom->'students'));
  update public.quizzo_assignments set group_id=p_group where id=aid;
 end loop;
end $$;
revoke all on function public.quizzo_assign_group(uuid,uuid,jsonb,jsonb,text,timestamptz) from public,anon,authenticated;
grant execute on function public.quizzo_assign_group(uuid,uuid,jsonb,jsonb,text,timestamptz) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('quizzo-slides','quizzo-slides',true,2097152,array['application/pdf'])
on conflict(id) do nothing;
