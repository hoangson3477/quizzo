-- Reuse a pending transfer only when it matches today's advertised amount.
do $migration$
declare
  definition text := pg_get_functiondef('public.quizzo_teacher_write(uuid,text,jsonb)'::regprocedure);
  old_filter text := $sql$status='pending' and period=p_data->>'period' order by$sql$;
  new_filter text := $sql$status='pending' and period=p_data->>'period' and amount=(case when p_data->>'period'='year' then 780000 else 75000 end) order by$sql$;
begin
  if strpos(definition,old_filter)=0 or strpos(definition,'then 780000 else 75000 end')=0 then
    raise exception 'Unexpected billing function; review current prices before applying';
  end if;
  execute replace(definition,old_filter,new_filter);
end $migration$;
