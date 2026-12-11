/* Convierte el fichero de datos (datos-muttto.json) en las tablas de la base de datos. */
(function (root) {
  const SALON = ['id','owner','nombre','municipio','barrio','comarca','provincia','cp','direccion','telefono','email','instagram','web','tipo','servicios','maps','prio','trabajadores','ticket','pct_no_rent','coste_min','valoracion','resenas','lat','lng','etiqueta','estado','ficha','cliente','notas','geo_ok'];
  function tablas(seed, cfg, L) {
    const salones = seed.salones.map(s => Object.fromEntries(SALON.map(k => [k, s[k] ?? (k === 'ficha' || k === 'cliente' ? {} : k === 'geo_ok' ? false : null)])));
    const byId = new Map(salones.map(s => [s.id, s]));
    const rutas = seed.rutas.map(r => ({ id: r.id, bloque: r.bloque, owner: r.owner, dia: r.dia, zona: r.zona, km_plan: r.km_plan ?? null }));
    const ruta_salones = [], usado = new Set();
    for (const r of seed.rutas) {
      let nuevos = 0;
      r.ids.forEach((sid, i) => {
        if (usado.has(sid)) return;
        usado.add(sid);
        const s = byId.get(sid);
        const tipo = L.esCliente(s) ? 'cliente' : nuevos < (cfg.nuevos_dia || 6) ? (nuevos++, 'nuevo') : 'extra';
        ruta_salones.push({ id: `${r.id}-${sid}`, ruta_id: r.id, salon_id: sid, owner: r.owner, orden: i + 1, tipo, activo: true, origen: 'pdf' });
      });
    }
    for (const r of seed.rutas) r.banquillo.forEach((sid, i) => {
      if (usado.has(sid)) return;
      usado.add(sid);
      ruta_salones.push({ id: `${r.id}-b-${sid}`, ruta_id: r.id, salon_id: sid, owner: r.owner, orden: i + 1, tipo: 'banquillo', activo: true, origen: 'pdf' });
    });
    const compras = seed.compras.map(c => ({ ...c }));
    const db = { config: [{ id: 1, data: cfg }], bloques: seed.bloques, salones, rutas, ruta_salones, compras, visitas: [], ofertas: (seed.ofertas || []).map(o => ({ ...o })), jornadas: [], tracker: (seed.tracker || []).map(t => ({ ...t })) };
    // días con menos salones nuevos que el bloque (p. ej. porque uno ya es cliente): se completan
    const vista = { ...db, byId };
    let n = 0;
    for (const r of rutas) L.rellenar(vista, r, cfg, () => `auto-${++n}`);
    for (const o of new Set(rutas.map(r => r.owner))) L.repartirClientes(vista, o, cfg, () => `auto-${++n}`);
    return db;
  }
  if (typeof module !== 'undefined') module.exports = { tablas }; else root.Seed = { tablas };
})(this);
