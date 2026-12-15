-- muttto · rutas. Ejecutar entero en Supabase → SQL Editor. Se puede volver a ejecutar.
-- Regla: cada comercial solo ve y toca lo suyo; dirección (rol 'admin') lo ve todo.

create table if not exists profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text,
  rol text not null default 'comercial' check (rol in ('admin', 'comercial')),
  comercial text            -- 'emilio', 'jose'… Vacío = todavía no ve nada
);
create table if not exists config (id int primary key, data jsonb not null);
create table if not exists bloques (id text primary key, owner text not null, nombre text, orden int);
create table if not exists salones (
  id text primary key, owner text, nombre text not null, municipio text, barrio text, comarca text, provincia text, cp text,
  direccion text, telefono text, email text, instagram text, web text, tipo text, servicios text, maps text, prio text,
  trabajadores numeric, ticket numeric, pct_no_rent numeric, coste_min numeric, valoracion numeric, resenas numeric,
  lat double precision, lng double precision, etiqueta text not null default 'prospecto', estado text not null default 'pendiente',
  ficha jsonb not null default '{}', cliente jsonb not null default '{}', notas text, geo_ok boolean not null default false
);
create table if not exists rutas (id text primary key, bloque text, owner text not null, dia int, zona text, km_plan numeric);
alter table rutas add column if not exists km_plan numeric;
create table if not exists ruta_salones (
  id text primary key, ruta_id text not null, salon_id text not null, owner text not null,
  orden int, tipo text, activo boolean not null default true, origen text
);
create table if not exists visitas (
  id text primary key, salon_id text not null, owner text, ruta_id text, fecha date not null,
  resultado text not null, observaciones text, proxima date, creado timestamptz not null default now()
);
create table if not exists ofertas (
  id text primary key, salon_id text not null, owner text, producto text not null,
  estado text not null, importe numeric not null default 0, fecha date not null, nota text
);
create table if not exists compras (id text primary key, salon_id text not null, mes text not null, linea text, importe numeric not null);
-- Resumen diario que los comerciales apuntan en el tracker (Google Sheet): solo cifras, sin salones. Lo ve y lo carga dirección.
create table if not exists tracker (id text primary key, owner text not null, fecha date not null, datos jsonb not null default '{}', actualizado text);
create table if not exists jornadas (
  id text primary key, owner text not null, fecha date not null, ruta_id text,
  km numeric default 0, comidas numeric default 0, dieta numeric default 0, otros numeric default 0, nota text
);
create index if not exists salones_owner on salones (owner);
create index if not exists compras_salon on compras (salon_id);

create or replace function es_admin() returns boolean
  language sql stable security definer set search_path = public
  as $$ select exists (select 1 from profiles where id = auth.uid() and rol = 'admin') $$;
create or replace function mi_comercial() returns text
  language sql stable security definer set search_path = public
  as $$ select comercial from profiles where id = auth.uid() $$;

-- Cada usuario nuevo nace sin comercial asignado: no ve ningún dato hasta que dirección lo asigne.
create or replace function alta_perfil() returns trigger
  language plpgsql security definer set search_path = public
  as $$ begin insert into profiles (id, nombre) values (new.id, new.email) on conflict do nothing; return new; end $$;
drop trigger if exists alta_perfil on auth.users;
create trigger alta_perfil after insert on auth.users for each row execute function alta_perfil();

do $$
declare t text; p record;
begin
  foreach t in array array['profiles','config','bloques','salones','rutas','ruta_salones','visitas','ofertas','compras','jornadas','tracker'] loop
    execute format('alter table %I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on %I', p.policyname, t);
    end loop;
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update on %I to authenticated', t);
    if t <> 'profiles' then
      execute format('create policy admin_todo on %I for all to authenticated using (es_admin()) with check (es_admin())', t);
    end if;
  end loop;

  -- tablas con columna owner: el comercial lee lo suyo
  foreach t in array array['bloques','salones','rutas','ruta_salones','visitas','ofertas','jornadas'] loop
    execute format('create policy leer_mio on %I for select to authenticated using (owner = mi_comercial())', t);
  end loop;
  -- y escribe lo suyo (bloques y rutas solo los cambia dirección)
  foreach t in array array['salones','jornadas'] loop
    execute format('create policy crear_mio on %I for insert to authenticated with check (owner = mi_comercial())', t);
    execute format('create policy editar_mio on %I for update to authenticated using (owner = mi_comercial()) with check (owner = mi_comercial())', t);
  end loop;
  -- además, el salón al que apuntan tiene que ser suyo
  foreach t in array array['ruta_salones','visitas','ofertas'] loop
    execute format('create policy crear_mio on %1$I for insert to authenticated with check (owner = mi_comercial() and exists (select 1 from salones s where s.id = %1$I.salon_id and s.owner = mi_comercial()))', t);
    execute format('create policy editar_mio on %1$I for update to authenticated using (owner = mi_comercial()) with check (owner = mi_comercial() and exists (select 1 from salones s where s.id = %1$I.salon_id and s.owner = mi_comercial()))', t);
  end loop;
end $$;

-- Salones por asignar (sin comercial y aún no visitados): cualquier comercial los ve y puede reclamarlos al entrar en su ruta.
-- Los clientes sin comercial NO se ven: solo los lee dirección.
-- Las ofertas se pueden eliminar (por error al apuntarlas): dirección cualquiera, el comercial las suyas.
grant delete on ofertas to authenticated;
create policy borrar_mio on ofertas for delete to authenticated using (owner = mi_comercial());

create policy leer_libres on salones for select to authenticated using (owner is null and etiqueta = 'prospecto' and mi_comercial() is not null);
create policy reclamar_libre on salones for update to authenticated using (owner is null and etiqueta = 'prospecto' and mi_comercial() is not null) with check (owner = mi_comercial());

create policy compras_mias on compras for select to authenticated
  using (exists (select 1 from salones s where s.id = compras.salon_id and s.owner = mi_comercial()));
create policy leer_reglas on config for select to authenticated using (mi_comercial() is not null);
create policy mi_perfil on profiles for select to authenticated using (id = auth.uid() or es_admin());
create policy admin_perfiles on profiles for update to authenticated using (es_admin()) with check (es_admin());
