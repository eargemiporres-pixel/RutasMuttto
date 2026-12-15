-- Permite eliminar ofertas (por si se apunta una por error). Dirección borra cualquiera; cada comercial, solo las suyas.
-- Se puede ejecutar más de una vez. No borra datos.
grant delete on ofertas to authenticated;
drop policy if exists borrar_mio on ofertas;
create policy borrar_mio on ofertas for delete to authenticated using (owner = mi_comercial());
-- (dirección ya tiene la política admin_todo, que incluye borrar)
notify pgrst, 'reload schema';
