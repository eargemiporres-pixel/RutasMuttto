-- Migración 2: km previstos por ruta y salones por asignar. Ejecuta esto UNA vez en Supabase → SQL Editor.
alter table rutas add column if not exists km_plan numeric;
drop policy if exists leer_libres on salones;
drop policy if exists reclamar_libre on salones;
create policy leer_libres on salones for select to authenticated using (owner is null and etiqueta = 'prospecto' and mi_comercial() is not null);
create policy reclamar_libre on salones for update to authenticated using (owner is null and etiqueta = 'prospecto' and mi_comercial() is not null) with check (owner = mi_comercial());

-- Borra los datos cargados la primera vez para volver a cargar datos-muttto.json con las 20 rutas.
-- ¡Solo mientras no haya visitas reales registradas! Borra también visitas, ofertas y jornadas.
truncate table ruta_salones, visitas, ofertas, jornadas, compras, rutas, bloques, salones, config cascade;
