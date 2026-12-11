-- Tabla del tracker diario (cifras del Google Sheet). Se puede ejecutar más de una vez. No borra nada.
create table if not exists tracker (id text primary key, owner text not null, fecha date not null, datos jsonb not null default '{}', actualizado text);
alter table tracker enable row level security;
drop policy if exists admin_todo on tracker;
revoke all on tracker from anon;
grant select, insert, update on tracker to authenticated;
create policy admin_todo on tracker for all to authenticated using (es_admin()) with check (es_admin());

-- Avisa a la API de que hay una tabla nueva (si no, tarda en verla).
notify pgrst, 'reload schema';
