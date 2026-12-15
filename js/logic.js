/* Reglas de negocio. Sin DOM ni red, para poder probarlas con node. */
(function (root) {
  'use strict';
  const RESULTADOS = {
    V:  { txt: 'Visitado', estado: null },
    N:  { txt: 'No atendida', estado: 'no_atendido' },
    S:  { txt: 'Seguimiento', estado: 'seguimiento' },
    AG: { txt: 'Reunión agendada', estado: 'reunion' },
    C:  { txt: 'Cliente (1.er pedido)', estado: 'cliente' },
    X:  { txt: 'Descartado', estado: 'descartado' },
    NC: { txt: 'No volver a contactar', estado: 'no_contactar' }
  };
  const ESTADOS = { pendiente: 'Por visitar', no_atendido: 'No atendida', seguimiento: 'En seguimiento',
    reunion: 'Reunión agendada', cliente: 'Cliente', descartado: 'Descartado', no_contactar: 'No contactar' };
  const ETIQUETAS = { prospecto: 'Prospecto', cliente_viaje: 'Cliente Viaje del Estilista',
    cliente_activo: 'Cliente activo', cliente_inactivo: 'Cliente inactivo' };
  /* Tablero de "mis salones de hoy": una columna por resultado de la visita. */
  const KCOLS = [['porvisitar', 'Por visitar'], ['visitado', 'Visitado'], ['seguimiento', 'Seguimiento'], ['noatendida', 'No atendida'],
    ['reunion', 'Reunión agendada'], ['cliente', 'Cliente'], ['descartado', 'Descartado']];
  const KRES = { visitado: 'V', seguimiento: 'S', noatendida: 'N', reunion: 'AG', cliente: 'C', descartado: 'X' };
  const RESK = { V: 'visitado', S: 'seguimiento', N: 'noatendida', AG: 'reunion', C: 'cliente', X: 'descartado', NC: 'descartado' };
  const SALEN = ['reunion', 'descartado', 'no_contactar'];   // dejan la ruta de captación
  const PRIO = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 };

  const dia = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const iso = n => new Date(n * 864e5).toISOString().slice(0, 10);

  /** Semana del ciclo (1..n), número de ciclo y fechas para una fecha dada. */
  function ciclo(fecha, cfg) {
    const ini = dia(cfg.inicio_ciclo), len = (cfg.semanas_ciclo || 4);
    const w = Math.max(0, Math.floor((dia(fecha) - ini) / 7));
    const n = Math.floor(w / len);
    // El primer ciclo recoge también las visitas hechas antes de la fecha de arranque.
    return { numero: n + 1, semana: (w % len) + 1, desde: iso(ini + (n || -1) * len * 7), hasta: iso(ini + (n + 1) * len * 7 - 1),
             inicio: iso(ini + n * len * 7),
             diaSemana: (new Date(dia(fecha) * 864e5).getUTCDay() + 6) % 7 + 1 };
  }

  const esCliente = s => s.etiqueta === 'cliente_viaje' || s.etiqueta === 'cliente_activo';
  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const esBarberia = s => /barber|barberia|caballero/.test(norm(s.nombre + ' ' + (s.tipo || '')));

  function km(a, b) {
    if (a.lat == null || b.lat == null) return null;
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  /** Menor = más cerca. Las coordenadas de partida son del centro del municipio,
      por eso pesan antes el código postal, el barrio y el municipio. */
  function cercania(s, ref) {
    let best = Infinity;
    for (const r of ref) {
      let d;
      if (s.cp && s.cp === r.cp) d = 0;
      else if (s.barrio && s.barrio === r.barrio && s.municipio === r.municipio) d = 0.5;
      else if (s.municipio && s.municipio === r.municipio) d = 1.5;
      else { const k = km(s, r); d = k == null ? 9999 : 3 + k; }
      if (d < best) best = d;
    }
    return best;
  }

  /** Salones nuevos que podrían entrar en una ruta, del más cercano al menos. */
  function candidatos(db, ruta, n = 1, cfg = {}) {
    const usados = new Set(db.ruta_salones.filter(e => e.tipo !== 'banquillo').map(e => e.salon_id));
    const byId = db.byId, radio = cfg.radio_km || 10;
    const ref = db.ruta_salones.filter(e => e.ruta_id === ruta.id && e.tipo !== 'banquillo').map(e => byId.get(e.salon_id)).filter(Boolean);
    const base = s => s && s.estado === 'pendiente' && s.etiqueta === 'prospecto' && !usados.has(s.id) && !esBarberia(s);
    const libre = s => base(s) && s.owner === ruta.owner;
    const sinAsignar = s => base(s) && !s.owner;
    const banquillo = db.ruta_salones.filter(e => e.ruta_id === ruta.id && e.tipo === 'banquillo' && e.activo)
      .sort((a, b) => a.orden - b.orden).map(e => byId.get(e.salon_id)).filter(libre);
    const out = banquillo.slice(0, n);
    if (out.length < n && ref.length) {
      const ya = new Set(out.map(s => s.id));
      // 1.º los salones ya asignados a este comercial; 2.º los sin asignar, solo si quedan a menos de radio_km de algún salón de la ruta
      const cand = db.salones.filter(s => !ya.has(s.id) && (libre(s) || sinAsignar(s)))
        .map(s => [cercania(s, ref), PRIO[s.prio] ?? 9, -(s.resenas || 0), s])
        .filter(x => x[3].owner ? x[0] < 40 : x[0] <= radio)
        .sort((a, b) => (a[3].owner ? 0 : 1) - (b[3].owner ? 0 : 1) || a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
      cand.slice(0, n - out.length).forEach(x => out.push(x[3]));
    }
    return out;
  }

  /** Registra el resultado de una visita y devuelve las filas a guardar. */
  function registrarVisita(db, { salon, ruta, resultado, observaciones, fecha, proxima, id, cfg }) {
    const R = RESULTADOS[resultado];
    if (!R) throw new Error('Resultado desconocido: ' + resultado);
    const cambios = { salones: [], ruta_salones: [], visitas: [], nuevos: [] };
    cambios.visitas.push({ id: id(), salon_id: salon.id, owner: salon.owner, ruta_id: ruta ? ruta.id : null,
      fecha, resultado, observaciones: observaciones || '', proxima: proxima || null, creado: new Date().toISOString() });
    // Un cliente sigue siendo cliente aunque no le atiendan o quede en seguimiento.
    const sigueCliente = esCliente(salon) && !['X', 'NC', 'C'].includes(resultado);
    if (sigueCliente) salon.estado = 'cliente';
    else if (R.estado) salon.estado = R.estado;
    else if (['pendiente', 'no_atendido'].includes(salon.estado)) salon.estado = 'seguimiento';
    if (resultado === 'C') salon.etiqueta = 'cliente_activo';
    cambios.salones.push(salon);

    const afectadas = new Set();
    for (const e of db.ruta_salones.filter(e => e.salon_id === salon.id && e.activo)) {
      if (SALEN.includes(salon.estado)) { e.activo = false; cambios.ruta_salones.push(e); }
      else if (resultado === 'C') { e.tipo = 'cliente'; cambios.ruta_salones.push(e); }
      else continue;
      afectadas.add(e.ruta_id);
    }
    for (const rid of afectadas) {
      const r = db.rutas.find(x => x.id === rid);
      if (r) rellenar(db, r, cfg, id, cambios);
    }
    return cambios;
  }

  /** Completa la ruta hasta tener el bloque de salones nuevos del día. */
  function rellenar(db, ruta, cfg, id, cambios = { ruta_salones: [], nuevos: [] }) {
    const activos = () => db.ruta_salones.filter(e => e.ruta_id === ruta.id && e.activo && e.tipo !== 'banquillo');
    const faltan = (cfg.nuevos_dia || 6) - activos().filter(e => e.tipo === 'nuevo').length;
    if (faltan <= 0) return cambios;
    for (const s of candidatos(db, ruta, faltan, cfg)) {
      if (!s.owner) { s.owner = ruta.owner; (cambios.salones ||= []).push(s); }   // entra un salón sin asignar: pasa a ser de este comercial
      const previa = db.ruta_salones.find(e => e.ruta_id === ruta.id && e.salon_id === s.id);
      const orden = Math.max(0, ...activos().map(e => e.orden)) + 1;
      const e = previa || { id: id(), ruta_id: ruta.id, salon_id: s.id, owner: ruta.owner };
      Object.assign(e, { orden, tipo: 'nuevo', activo: true, origen: 'sustituto' });
      if (!previa) db.ruta_salones.push(e);
      cambios.ruta_salones.push(e);
      cambios.nuevos.push(s);
    }
    return cambios;
  }

  /** Añade a mano un salón a una ruta (como extra o cliente). */
  function anadirARuta(db, ruta, salon, cfg, id) {
    const enRuta = db.ruta_salones.filter(e => e.ruta_id === ruta.id && e.activo && e.tipo !== 'banquillo');
    const previa = db.ruta_salones.find(e => e.ruta_id === ruta.id && e.salon_id === salon.id);
    if (previa && previa.activo && previa.tipo !== 'banquillo') return { error: 'Ese salón ya está en esta ruta.' };
    if (salon.owner !== ruta.owner) return { error: 'Ese salón no es de este comercial.' };
    if (salon.estado === 'no_contactar') return { error: 'Está marcado como "no volver a contactar".' };
    const extras = enRuta.filter(e => e.tipo !== 'nuevo').length;
    if (extras >= (cfg.extras_dia || 4)) return { error: `Esta ruta ya tiene ${extras} extras (máximo ${cfg.extras_dia || 4}). Quita uno antes.` };
    const e = previa || { id: id(), ruta_id: ruta.id, salon_id: salon.id, owner: ruta.owner };
    Object.assign(e, { orden: Math.max(0, ...enRuta.map(x => x.orden)) + 1, tipo: esCliente(salon) ? 'cliente' : 'extra', activo: true, origen: 'manual' });
    if (!previa) db.ruta_salones.push(e);
    return { entrada: e };
  }

  /** Reparte los clientes de un comercial entre sus días de ruta más cercanos (visita cada ciclo). */
  function repartirClientes(db, owner, cfg, id) {
    const nuevas = [], sin = [];
    const rutas = db.rutas.filter(r => r.owner === owner);
    for (const s of db.salones.filter(s => s.owner === owner && esCliente(s))) {
      if (db.ruta_salones.some(e => e.salon_id === s.id && e.activo && e.tipo !== 'banquillo')) continue;
      const orden = rutas.map(r => {
        const act = db.ruta_salones.filter(e => e.ruta_id === r.id && e.activo && e.tipo !== 'banquillo');
        const ref = act.map(e => db.byId.get(e.salon_id)).filter(Boolean);
        return { r, d: ref.length ? cercania(s, ref) : 9999, libre: act.filter(e => e.tipo !== 'nuevo').length < (cfg.extras_dia || 4) };
      }).filter(x => x.libre && x.d < 30).sort((a, b) => a.d - b.d);
      if (!orden.length) { sin.push(s); continue; }
      const res = anadirARuta(db, orden[0].r, s, cfg, id);
      if (res.entrada) nuevas.push(res.entrada); else sin.push(s);
    }
    return { nuevas, sin };
  }

  /** Columna del tablero para un salón de una ruta en el ciclo actual. */
  function columna(db, entrada, desde, hasta) {
    const s = db.byId.get(entrada.salon_id);
    if (!s) return null;
    if (['descartado', 'no_contactar'].includes(s.estado)) return 'fuera';
    if (s.estado === 'reunion' || !entrada.activo && s.estado === 'cliente') return 'avanzado';
    if (!entrada.activo) return 'quitado';
    const v = visitasDe(db, s.id).find(v => v.fecha >= desde && v.fecha <= hasta);
    if (!v) return 'porvisitar';
    return v.resultado === 'S' || v.resultado === 'N' ? 'seguimiento' : 'visitado';
  }

  /** Columna del tablero en este ciclo: lo que pasó en la última visita; sin visita, "por visitar" si sigue en la ruta. */
  function columnaK(db, entrada, desde, hasta) {
    const s = db.byId.get(entrada.salon_id);
    if (!s) return null;
    const v = visitasDe(db, s.id).find(v => v.fecha >= desde && v.fecha <= hasta);
    if (v) return RESK[v.resultado] || 'visitado';
    return entrada.activo ? 'porvisitar' : null;
  }

  const visitasDe = (db, sid) => db.visitas.filter(v => v.salon_id === sid)
    .sort((a, b) => (b.fecha + b.creado).localeCompare(a.fecha + a.creado));

  /** Ciclos seguidos en seguimiento (S) sin avanzar. */
  function rachaS(db, sid) {
    let n = 0;
    for (const v of visitasDe(db, sid)) { if (v.resultado === 'S') n++; else if (v.resultado !== 'N') break; }
    return n;
  }

  const num = t => t == null ? null : parseFloat(String(t).replace(/\./g, '').replace(',', '.'));
  /** Analiza la carta de un salón: €/min de cada servicio y precio mínimo según el €/min de los ajustes. */
  function analizarCarta(carta, minimo) {
    return (carta || []).map(([cat, servicio, precio, tiempo, eurmin]) => {
      const e = num(eurmin), m = parseInt(String(tiempo), 10);
      return { cat, servicio, precio, tiempo, eurmin: isNaN(e) ? null : e,
        rojo: !!minimo && e != null && !isNaN(e) && e < minimo, muttto: m && minimo ? Math.round(m * minimo) : null };
    });
  }

  /** Cifras de dirección para un comercial (o todos) entre dos fechas. */
  function resumen(db, owner, desde, hasta, cfg) {
    const mio = x => !owner || x.owner === owner;
    const en = f => f && f >= desde && f <= hasta;
    const visitas = db.visitas.filter(v => mio(v) && en(v.fecha));
    const salones = db.salones.filter(mio);
    const ofertas = db.ofertas.filter(o => mio(o) && en(o.fecha));
    const jornadas = db.jornadas.filter(j => mio(j) && en(j.fecha));
    const ids = new Set(salones.map(s => s.id));
    const compras = db.compras.filter(c => ids.has(c.salon_id) && c.mes >= desde.slice(0, 7) && c.mes <= hasta.slice(0, 7));
    const suma = (a, f) => a.reduce((t, x) => t + (+f(x) || 0), 0);
    const cuenta = (a, f) => a.reduce((m, x) => (m[f(x)] = (m[f(x)] || 0) + 1, m), {});
    const porResultado = cuenta(visitas, v => v.resultado);
    const vendido = ofertas.filter(o => ['vendido', 'realizado', 'pagado'].includes(o.estado));   // pedido cerrado, cobrado o no
    const pagado = ofertas.filter(o => o.estado === 'pagado');
    const gasto = suma(jornadas, j => (+j.dieta || 0) + (+j.otros || 0) + (+j.km || 0) * (cfg.eur_km || 0));
    // "conocido": ya era cliente o ya se le había visitado antes (como el Excel de seguimiento)
    const conocidos = visitas.filter(v => { const sl = db.salones.find(x => x.id === v.salon_id); return (sl && sl.etiqueta !== 'prospecto') || db.visitas.some(w => w.salon_id === v.salon_id && w.fecha < v.fecha); }).length;
    const altas = new Set(visitas.filter(v => v.resultado === 'C').map(v => v.salon_id)).size;
    return {
      visitas: visitas.length, atendidas: visitas.length - (porResultado.N || 0), porResultado,
      reuniones: porResultado.AG || 0, altas,
      estados: cuenta(salones, s => s.estado),
      trabajados: cuenta(salones.filter(s => s.estado !== 'pendiente' && s.estado !== 'cliente'), s => s.estado),
      ofrecido: suma(ofertas, o => o.importe), vendido: suma(vendido, o => o.importe), pagado: suma(pagado, o => o.importe), porCobrar: suma(vendido, o => o.importe) - suma(pagado, o => o.importe),
      comprado: suma(compras, c => c.importe) + suma(pagado, o => o.importe),
      pendiente: suma(ofertas.filter(o => o.estado === 'ofrecido'), o => o.importe),
      perdido: suma(ofertas.filter(o => o.estado === 'rechazado'), o => o.importe),
      ofertas, compras: suma(compras, c => c.importe), detalleCompras: compras,
      km: suma(jornadas, j => j.km), dietas: suma(jornadas, j => j.dieta), gasto,
      conocidos, noConocidos: visitas.length - conocidos, campanasPresentadas: ofertas.filter(o => /^campana/.test(o.producto)).length,
      campanasVendidas: vendido.filter(o => /^campana/.test(o.producto)).length, pedidos: vendido.length,
      clientesActivos: salones.filter(esCliente).length, abiertas: salones.filter(s => ['seguimiento', 'reunion'].includes(s.estado)).length,
      porAbrir: salones.filter(s => s.estado === 'pendiente' && s.etiqueta === 'prospecto').length,
      kmPlan: suma(jornadas, j => (db.rutas.find(r => r.id === j.ruta_id) || {}).km_plan),
      porVisita: visitas.length ? gasto / visitas.length : null, porAlta: altas ? gasto / altas : null
    };
  }

  /** Enlaces de Google Maps para el recorrido (Maps admite 9 paradas intermedias por enlace). */
  function enlacesMaps(salones) {
    const q = s => encodeURIComponent([s.nombre, s.direccion || s.municipio].filter(Boolean).join(', '));
    const out = [];
    for (let i = 0; i < salones.length; i += 10) {
      const t = salones.slice(i, i + 10), dest = t.pop();
      out.push('https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + q(dest) +
        (t.length ? '&waypoints=' + t.map(q).join('%7C') : ''));
    }
    return out;
  }

  const api = { RESULTADOS, ESTADOS, ETIQUETAS, ciclo, esCliente, esBarberia, km, cercania, candidatos, registrarVisita,
    rellenar, anadirARuta, KCOLS, KRES, RESK, columnaK, repartirClientes, columna, visitasDe, rachaS, analizarCarta, resumen, enlacesMaps, norm, iso, dia };
  if (typeof module !== 'undefined') module.exports = api; else root.L = api;
})(this);
