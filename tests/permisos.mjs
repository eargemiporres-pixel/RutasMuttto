// Comprueba las reglas de supabase/schema.sql en un Postgres embebido.  npm i @electric-sql/pglite && node tests/permisos.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(`create role anon; create role authenticated;
  create schema auth; create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;`);
const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
await db.exec(sql);
await db.exec(sql);   // repetible

const U = { admin: '00000000-0000-0000-0000-00000000000a', emilio: '00000000-0000-0000-0000-00000000000e', jose: '00000000-0000-0000-0000-00000000000f', nuevo: '00000000-0000-0000-0000-000000000001' };
for (const [k, v] of Object.entries(U)) await db.query('insert into auth.users values ($1, $2)', [v, k + '@x.es']);
await db.exec(`update profiles set rol = 'admin' where nombre = 'admin@x.es';
  update profiles set comercial = 'emilio' where nombre = 'emilio@x.es';
  update profiles set comercial = 'jose' where nombre = 'jose@x.es';
  insert into config values (1, '{}');
  insert into salones (id, owner, nombre) values ('se', 'emilio', 'E'), ('sj', 'jose', 'J'), ('s0', null, 'sin');
  insert into salones (id, owner, nombre, etiqueta) values ('cl0', null, 'cliente solo direccion', 'cliente_activo');
  insert into compras values ('ce', 'se', '2026-01', 'x', 1), ('cj', 'sj', '2026-01', 'x', 2);
  insert into visitas (id, salon_id, owner, fecha, resultado) values ('vj', 'sj', 'jose', '2026-01-01', 'V');
  insert into ruta_salones (id, ruta_id, salon_id, owner) values ('rj', 'r', 'sj', 'jose');`);

const como = async (quien, q) => {
  await db.exec(`set test.uid = '${U[quien] || ''}'; set role ${quien === 'anon' ? 'anon' : 'authenticated'};`);
  try { return await db.query(q); } finally { await db.exec('reset role'); }
};
const ids = async (quien, tabla) => (await como(quien, `select id from ${tabla} order by id`)).rows.map(r => r.id);
const prohibido = (quien, q) => assert.rejects(como(quien, q), /row-level security|permission denied/, `${quien}: ${q}`);

assert.deepEqual(await ids('emilio', 'salones'), ['s0', 'se']);   // + los salones por asignar; los clientes sin comercial no
assert.deepEqual(await ids('jose', 'salones'), ['s0', 'sj']);
assert.deepEqual(await ids('emilio', 'compras'), ['ce']);
assert.deepEqual(await ids('emilio', 'visitas'), []);
assert.deepEqual(await ids('emilio', 'ruta_salones'), []);
assert.deepEqual(await ids('admin', 'salones'), ['cl0', 's0', 'se', 'sj']);
assert.deepEqual(await ids('nuevo', 'salones'), []);
assert.deepEqual(await ids('nuevo', 'config'), []);
assert.deepEqual(await ids('emilio', 'profiles'), [U.emilio]);
await prohibido('anon', 'select * from salones');

// Emilio no puede tocar ni apropiarse de lo de Jose
assert.equal((await como('emilio', `update salones set nombre = 'hack' where id = 'sj'`)).affectedRows, 0);
await prohibido('emilio', `insert into salones (id, owner, nombre) values ('x', 'jose', 'x')`);
await prohibido('emilio', `update salones set owner = 'jose' where id = 'se'`);
await prohibido('emilio', `insert into salones (id, owner, nombre) values ('sj', 'emilio', 'x') on conflict (id) do update set owner = 'emilio'`);
await prohibido('emilio', `insert into visitas (id, salon_id, owner, fecha, resultado) values ('v1', 'sj', 'emilio', '2026-01-01', 'V')`);
await prohibido('emilio', `insert into ofertas (id, salon_id, owner, producto, estado, fecha) values ('o1', 'sj', 'emilio', 'p', 'vendido', '2026-01-01')`);
await prohibido('emilio', `insert into compras values ('z', 'se', '2026-01', 'x', 999)`);
assert.equal((await como('emilio', `update profiles set rol = 'admin' where id = '${U.emilio}'`)).affectedRows, 0);
await prohibido('emilio', `insert into profiles values ('${U.emilio}', 'x', 'admin', null)`);
assert.equal((await como('emilio', `update config set data = '{"dieta": 99}'`)).affectedRows, 0);

// lo suyo sí
await como('emilio', `insert into visitas (id, salon_id, owner, fecha, resultado) values ('v1', 'se', 'emilio', '2026-01-01', 'V') on conflict (id) do update set resultado = 'S'`);
await como('emilio', `insert into salones (id, owner, nombre) values ('se2', 'emilio', 'nuevo') on conflict (id) do update set nombre = excluded.nombre`);
await como('emilio', `update salones set estado = 'seguimiento' where id = 'se'`);
await como('emilio', `insert into ruta_salones (id, ruta_id, salon_id, owner) values ('re', 'r', 'se', 'emilio')`);
await como('emilio', `insert into jornadas (id, owner, fecha) values ('j1', 'emilio', '2026-01-01')`);
assert.deepEqual(await ids('jose', 'jornadas'), []);
// salones por asignar: se pueden reclamar para uno mismo, no para otro ni los clientes de dirección
assert.equal((await como('emilio', `update salones set owner = 'emilio' where id = 'cl0'`)).affectedRows, 0);
await prohibido('emilio', `update salones set owner = 'jose' where id = 's0'`);
assert.equal((await como('emilio', `update salones set owner = 'emilio' where id = 's0'`)).affectedRows, 1);
assert.deepEqual(await ids('jose', 'salones'), ['sj']);   // ya no está libre
console.log('Permisos: todo correcto');
