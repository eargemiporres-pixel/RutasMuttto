// node tests/logic.test.js  — datos inventados.
const assert = require('node:assert/strict');
const L = require('../js/logic.js');
const Seed = require('../js/seed.js');

const cfg = { inicio_ciclo: '2026-12-14', semanas_ciclo: 4, nuevos_dia: 6, extras_dia: 4, eur_km: 0.26 };
const salon = (id, extra = {}) => ({ id, owner: 'a', nombre: 'Salón ' + id, municipio: 'M', cp: '46000', etiqueta: 'prospecto', estado: 'pendiente', ...extra });
const salones = Array.from({ length: 14 }, (_, i) => salon('s' + i));
salones.push(salon('cli', { etiqueta: 'cliente_activo', estado: 'cliente' }), salon('otro', { owner: 'b' }));
const t = Seed.tablas({ salones, bloques: [{ id: 'b1', owner: 'a', orden: 1 }], compras: [],
  rutas: [{ id: 'r', bloque: 'b1', owner: 'a', dia: 1, ids: ['s0','s1','s2','s3','s4','s5','s6','s7'], banquillo: ['s8'] }] }, cfg, L);
const db = { ...t, byId: new Map(t.salones.map(s => [s.id, s])) };
const ruta = db.rutas[0];
let n = 0; const id = () => 'id' + (++n);
const activos = tipo => db.ruta_salones.filter(e => e.ruta_id === 'r' && e.activo && e.tipo === tipo).length;
const visita = (sid, resultado, fecha = '2026-12-14') => {
  const c = L.registrarVisita(db, { salon: db.byId.get(sid), ruta, resultado, fecha, id, cfg });
  db.visitas.push(...c.visitas); return c;
};
const col = (sid, fecha) => { const c = L.ciclo(fecha, cfg); return L.columna(db, db.ruta_salones.find(e => e.salon_id === sid), c.desde, c.hasta); };

assert.equal(activos('nuevo'), 6); assert.equal(activos('extra'), 2); assert.equal(activos('cliente'), 1);

// descartar un nuevo: entra primero el del banquillo
assert.deepEqual(visita('s0', 'X').nuevos.map(s => s.id), ['s8']);
assert.equal(activos('nuevo'), 6); assert.equal(col('s0', '2026-12-14'), 'fuera');

// no atendida: vuelve en el siguiente ciclo
visita('s1', 'N');
assert.equal(col('s1', '2026-12-20'), 'seguimiento');
assert.equal(col('s1', '2027-01-11'), 'porvisitar');
visita('s1', 'V', '2027-01-12'); assert.equal(db.byId.get('s1').estado, 'seguimiento');

// un cliente sigue siendo cliente
visita('cli', 'N'); visita('cli', 'S'); assert.equal(db.byId.get('cli').estado, 'cliente');
// primer pedido
visita('s2', 'C'); assert.equal(db.byId.get('s2').etiqueta, 'cliente_activo');
assert.equal(activos('nuevo'), 6);

// máximo de extras y clientes
assert.match(L.anadirARuta(db, ruta, db.byId.get('s13'), cfg, id).error, /máximo 4/);
assert.match(L.anadirARuta(db, ruta, db.byId.get('otro'), cfg, id).error, /no es de este comercial/);
assert.ok(!db.ruta_salones.some(e => e.salon_id === 'otro'));

assert.equal(L.ciclo('2026-12-21', cfg).semana, 2);
assert.equal(L.ciclo('2027-01-11', cfg).numero, 2);
const r = L.resumen(db, 'a', '2026-12-14', '2027-01-10', cfg);
assert.equal(r.visitas, 5); assert.equal(r.altas, 1);
console.log('Reglas: todo correcto');

// salones por asignar: entran como sustituto solo si quedan a menos de radio_km de los salones de la ruta
{
  const c = { ...cfg, radio_km: 10 };
  const s = (id, extra = {}) => ({ id, owner: 'a', nombre: 'S' + id, municipio: 'M' + id, cp: '4' + id, etiqueta: 'prospecto', estado: 'pendiente', lat: 39.47, lng: -0.37, ...extra });
  const sal = [...Array.from({ length: 6 }, (_, i) => s('r' + i)), s('cerca', { owner: null, lat: 39.50, lng: -0.37 }), s('lejos', { owner: null, lat: 39.80, lng: -0.37 })];
  const t = Seed.tablas({ salones: sal, bloques: [{ id: 'b', owner: 'a', orden: 1 }], compras: [],
    rutas: [{ id: 'q', bloque: 'b', owner: 'a', dia: 1, ids: ['r0', 'r1', 'r2', 'r3', 'r4', 'r5'], banquillo: [] }] }, c, L);
  const d2 = { ...t, byId: new Map(t.salones.map(x => [x.id, x])) };
  const cambios = L.registrarVisita(d2, { salon: d2.byId.get('r0'), ruta: d2.rutas[0], resultado: 'X', fecha: '2026-12-14', id: () => 'z' + Math.random(), cfg: c });
  assert.deepEqual(cambios.nuevos.map(x => x.id), ['cerca']);          // 3,3 km: entra
  assert.equal(d2.byId.get('cerca').owner, 'a');                       // y pasa a ser de ese comercial
  assert.equal(d2.byId.get('lejos').owner, null);                      // 36 km: no entra
}
console.log('Salones sin asignar: todo correcto');
