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
