create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('quizzo-document-worker','* * * * *',$job$
do $run$
declare ticket uuid;
begin
 delete from public.quizzo_worker_tickets where expires_at<=now();
 if exists(select 1 from public.quizzo_sources where
 (status='pending' and next_attempt_at<=now()) or (status='processing' and lease_until<=now()) or
 (status='uploading' and upload_expires_at<=now()) or (status='deleted' and storage_removed_at is null and upload_expires_at<=now())) then
 insert into public.quizzo_worker_tickets default values returning token into ticket;
 perform net.http_post(url:='https://uxveisnboqjwkwmcpefz.supabase.co/functions/v1/document-worker',
 headers:=jsonb_build_object('Authorization','Bearer '||ticket),body:='{}'::jsonb,timeout_milliseconds:=90000);
 end if;
end $run$;
$job$);
