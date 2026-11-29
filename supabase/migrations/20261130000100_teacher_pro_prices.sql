-- Retain the amounts already quoted on historical orders.
alter table public.quizzo_billing_orders drop constraint quizzo_billing_orders_check;
alter table public.quizzo_billing_orders add constraint quizzo_billing_orders_check
 check ((period='month' and amount in (59000,75000))
     or (period='year' and amount in (599000,780000)));

-- Preserve the current RPC permissions and all unrelated billing/workspace logic.
do $$
declare
 definition text := pg_get_functiondef('public.quizzo_teacher_write(uuid,text,jsonb)'::regprocedure);
 original text := 'then 599000 else 59000 end';
begin
 if strpos(definition,original)=0 then
  raise exception 'Unexpected order pricing in quizzo_teacher_write';
 end if;
 execute replace(definition,original,'then 780000 else 75000 end');
end $$;
