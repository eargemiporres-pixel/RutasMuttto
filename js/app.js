(function () {
  'use strict';
  const { L, Store, Seed } = window;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = v => (+v || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const nf = (v, d = 0) => (+v || 0).toLocaleString('es-ES', { maximumFractionDigits: d });
  const hoy = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const id = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const fechaES = f => f ? f.split('-').reverse().join('/') : '';

  let yo, db, cfg;
  const LOGO = window.__LOGO__ || 'assets/logo-muttto.png';
  const marca = `<img class="logo-g" src="${LOGO}" alt="muttto · the beauty lab"><h1>Rutas comerciales</h1>`;
  const VISTAS = { admin: ['panel', 'comerciales', 'ruta', 'salones', 'mapa', 'clientes', 'ajustes'], comercial: ['ruta', 'salones', 'mapa', 'clientes', 'guion'] };
  /* Enlaces directos: #panel, #ruta, #salones… y, solo en modo prueba, ?soy=emilio|jose|direccion */
  const pedida = () => { const v = location.hash.slice(1); return VISTAS[yo.rol]?.includes(v) ? v : null; };
  const ponerHash = () => { if (location.hash !== '#' + ui.vista) history.replaceState(null, '', location.pathname + location.search + '#' + ui.vista); };
  const ui = { vista: null, comercial: null, semana: null, dia: null, col: 'porvisitar', q: '', fEtq: '', fEst: '', fProd: '', pag: 1, periodo: 'ciclo', cq: '', cprod: '', fRuta: 'hoy' };
  const admin = () => yo.rol === 'admin';

  /* ---------- datos ---------- */
  async function cargar() {
    const raw = await Store.cargar();
    if (!Store.nube && !admin()) {           // en modo prueba imitamos lo que haría la base de datos
      for (const t of ['bloques', 'rutas', 'ruta_salones', 'visitas', 'ofertas', 'jornadas']) raw[t] = raw[t].filter(x => x.owner === yo.comercial);
      raw.salones = raw.salones.filter(x => x.owner === yo.comercial || (!x.owner && x.etiqueta === 'prospecto'));
      const ids = new Set(raw.salones.map(s => s.id));
      raw.compras = raw.compras.filter(c => ids.has(c.salon_id));
    }
    raw.tracker ||= []; if (!admin()) raw.tracker = [];
    db = raw;
    db.byId = new Map(db.salones.map(s => [s.id, s]));
    db.ruta_salones = db.ruta_salones.filter(e => db.byId.has(e.salon_id));   // p. ej. un salón reasignado a otro comercial
    cfg = (db.config.find(c => c.id === 1) || db.config[0] || {}).data || { inicio_ciclo: '2026-12-14', semanas_ciclo: 4, dias_semana: 5, radio_km: 10, nuevos_dia: 6, extras_dia: 4, dieta: 15, eur_km: 0.26, catalogo: [] };
    indexar();
  }
  let idxCompras;
  function indexar() {
    idxCompras = new Map();
    for (const c of db.compras) (idxCompras.get(c.salon_id) || idxCompras.set(c.salon_id, []).get(c.salon_id)).push(c);
  }
  async function borrarOferta(oid) {
    const o = db.ofertas.find(x => x.id === oid); if (!o) return false;
    const s = db.byId.get(o.salon_id);
    if (!confirm(`¿Eliminar esta oferta?\n${s ? s.nombre : ''} · ${(cfg.catalogo.find(x => x[0] === o.producto) || [0, o.producto])[1]} · ${eur(o.importe)}\nNo se puede deshacer.`)) return false;
    try { await Store.borrar('ofertas', [oid]); } catch (e) { aviso('No se ha podido eliminar: ' + e.message, true); return false; }
    db.ofertas = db.ofertas.filter(x => x.id !== oid); aviso('Oferta eliminada'); return true;
  }
  async function guardar(cambios) {
    try {
      for (const t of ['salones', 'rutas', 'ruta_salones', 'visitas', 'ofertas', 'jornadas', 'bloques', 'config', 'tracker']) {
        const filas = cambios[t];
        if (filas && filas.length) await Store.guardar(t, [...new Set(filas)]);
      }
    } catch (e) {
      aviso('No se ha podido guardar: ' + e.message, true);
      await cargar(); pintar();
      throw e;
    }
  }
  const meter = (tabla, fila) => { const i = db[tabla].findIndex(x => x.id === fila.id); if (i < 0) db[tabla].push(fila); else db[tabla][i] = fila; if (tabla === 'salones') db.byId.set(fila.id, fila); };

  function aviso(txt, mal) {
    const t = $('#toast'); t.textContent = txt; t.className = 'ver' + (mal ? ' mal' : '');
    clearTimeout(aviso.t); aviso.t = setTimeout(() => t.className = '', 4500);
  }
  function modal(html, alSalir) {
    const d = $('#modal');
    d.innerHTML = `<button class="cerrar" data-a="cerrar" aria-label="Cerrar">✕</button>${html}`;
    if (!d.open) d.showModal();
    d.scrollTop = 0; d.onclose = alSalir || null;
  }
  const cerrar = () => { const d = $('#modal'); if (d.open) d.close(); };

  /* ---------- arranque ---------- */
  async function arrancar() {
    try {
      const soy = new URLSearchParams(location.search).get('soy');
      if (!Store.nube && ['emilio', 'jose', 'direccion'].includes(soy)) Store.entrarComo(soy === 'direccion' ? { rol: 'admin', comercial: null } : { rol: 'comercial', comercial: soy });
      yo = await Store.sesion();
      if (!Store.nube) {
        const hay = (await Store.cargar()).salones.length;
        if (!hay) {
          if (window.__SEED__) await importarSeed(window.__SEED__);
          else return pantallaImportar();
        }
      }
      if (!yo) return pantallaEntrar();
      if (yo.rol === 'sin_alta' || (yo.rol === 'comercial' && !yo.comercial)) return pantallaSinAlta();
      await cargar();
      if (Store.nube && !db.salones.length && admin()) return pantallaImportar();
      ui.vista = pedida() || (admin() ? 'panel' : 'ruta');
      ui.comercial = admin() ? 'emilio' : yo.comercial;
      const c = L.ciclo(hoy(), cfg);
      ui.semana = c.semana; ui.dia = Math.min(c.diaSemana, cfg.dias_semana || 5);
      pintar();
    } catch (e) { $('#app').innerHTML = `<div class="centro"><h1>No se ha podido abrir</h1><p>${esc(e.message)}</p></div>`; console.error(e); }
  }

  async function importarSeed(seed, progreso) {
    if (!seed || !seed.salones || !seed.rutas) throw new Error('Ese fichero no es el de datos de muttto.');
    await Store.importar(Seed.tablas(seed, seed.config, L), progreso);
  }
  function pantallaImportar() {
    $('#app').innerHTML = `<div class="centro">${marca}
      <p>Carga el fichero de datos <b>datos-muttto.json</b> (salones, rutas y compras). Solo hace falta una vez.</p>
      <label class="btn pri">Elegir fichero<input type="file" accept=".json" id="fseed" hidden></label><p id="prog" class="gris"></p></div>`;
    $('#fseed').onchange = async e => {
      try {
        $('#prog').textContent = 'Cargando…';
        await importarSeed(JSON.parse(await e.target.files[0].text()), t => $('#prog').textContent = 'Cargando ' + t);
        arrancar();
      } catch (err) { $('#prog').textContent = err.message; }
    };
  }
  function pantallaEntrar() {
    if (!Store.nube) {
      $('#app').innerHTML = `<div class="centro">${marca}<p class="nota">Modo prueba: los datos se quedan en este dispositivo y cualquiera puede elegir perfil. Para el equipo, conecta la base de datos (ver README).</p>
        <button class="btn pri" data-a="soy" data-rol="comercial" data-c="emilio">Soy Emilio</button>
        <button class="btn pri" data-a="soy" data-rol="comercial" data-c="jose">Soy Jose</button>
        <button class="btn" data-a="soy" data-rol="admin">Dirección</button></div>`;
    } else {
      $('#app').innerHTML = `<form class="centro" id="login">${marca}
        <label>Correo<input name="email" type="email" autocomplete="username" required></label>
        <label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn pri">Entrar</button><p id="err" class="mal"></p></form>`;
      $('#login').onsubmit = async e => {
        e.preventDefault(); const f = new FormData(e.target);
        try { await Store.entrar(f.get('email'), f.get('password')); arrancar(); }
        catch { $('#err').textContent = 'Correo o contraseña incorrectos.'; }
      };
    }
  }
  function pantallaSinAlta() {
    $('#app').innerHTML = `<div class="centro"><h1>Falta dar de alta tu usuario</h1><p>${esc(yo.nombre)} todavía no tiene comercial asignado. Pídeselo a dirección.</p><button class="btn" data-a="salir">Salir</button></div>`;
  }

  /* ---------- marco ---------- */
  function pintar() {
    const menu = admin()
      ? [['panel', 'Panel'], ['comerciales', 'Comerciales'], ['ruta', 'Rutas'], ['salones', 'Salones'], ['mapa', 'Mapa'], ['clientes', 'Clientes'], ['ajustes', 'Ajustes']]
      : [['ruta', 'Mi ruta'], ['salones', 'Mis salones'], ['mapa', 'Mapa'], ['clientes', 'Mis clientes'], ['guion', 'Guion']];
    ponerHash();
    $('#app').innerHTML = `<header><img class="logo" src="${LOGO}" alt="muttto"><nav>${menu.map(([v, t]) => `<button data-a="vista" data-v="${v}" class="${ui.vista === v ? 'on' : ''}">${t}</button>`).join('')}</nav>
      <button class="quien" data-a="salir" title="Salir">${esc(admin() ? 'Dirección' : nombreC(yo.comercial))} ⎋</button></header>
      ${Store.nube ? '' : '<div class="banda">Modo prueba · los cambios solo se guardan en este dispositivo</div>'}<main id="main"></main>`;
    ({ ruta: vRuta, salones: vSalones, mapa: vMapa, comerciales: vComerciales, clientes: vClientes, guion: vGuion, panel: vPanel, ajustes: vAjustes })[ui.vista]();
  }
  const nombreC = c => c ? c[0].toUpperCase() + c.slice(1) : 'Sin asignar';
  const comerciales = () => ['emilio', 'jose', ...new Set(db.salones.map(s => s.owner).filter(o => o && o !== 'emilio' && o !== 'jose'))];

  /* ---------- ruta ---------- */

  /* ---------- mapa de zonas (Leaflet + OpenStreetMap) ---------- */
  const COLOR = { jose: '#2f6fa8', emilio: '#d9822b', libre: '#8f998f' };
  const colorDe = o => COLOR[o] || '#7a4f9a';
  function cargarLeaflet() {
    if (window.L && window.L.map) return Promise.resolve(window.L);
    return new Promise((ok, ko) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
      const js = document.createElement('script'); js.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
      js.onload = () => ok(window.L); js.onerror = () => ko(new Error('No se ha podido cargar el mapa (sin conexión).'));
      document.head.appendChild(js);
    });
  }
  // sitio que representa a un salón en el mapa: el barrio en València ciudad, o el municipio
  function zonaDe(s) {
    const m = (s.municipio || '').trim(), partes = m.split(/\s*[–-]\s*/);
    const esVal = /^val[eè]ncia$/i.test(partes[0]);
    let nombre, consulta;
    if (esVal && partes[1] && !/^cp\b/i.test(partes[1]) && !/sin barrio/i.test(partes[1])) { nombre = 'València · ' + partes[1].trim(); consulta = partes[1].trim() + ', València'; }
    else if (esVal && s.barrio && !/^cp\b|sin distrito/i.test(s.barrio)) { nombre = 'València · ' + s.barrio; consulta = s.barrio + ', València'; }
    else if (esVal) { nombre = 'València'; consulta = 'València'; }
    else { nombre = partes[0].replace(/\s*\(.*\)\s*$/, '').trim(); consulta = nombre + (s.provincia ? ', ' + s.provincia : ', Comunitat Valenciana'); }
    return nombre ? { nombre, consulta } : null;
  }
  const geomDe = () => ((db.config.find(c => c.id === 2) || {}).data || {}).geom || {};
  // reduce un contorno a pocos puntos (sin huecos) para que el mapa sea ligero
  function simplificar(anillo) {
    const out = []; let ult = null;
    for (const [ln, la] of anillo) { if (!ult || Math.hypot(la - ult[0], ln - ult[1]) > 0.0009) { ult = [+la.toFixed(4), +ln.toFixed(4)]; out.push(ult); } }
    return out.length >= 3 ? out : null;
  }
  function contornos(g) {
    if (!g) return null;
    const polis = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null;
    if (!polis) return null;
    const rs = polis.map(pl => simplificar(pl[0])).filter(Boolean);
    return rs.length ? rs.slice(0, 8) : null;
  }
  async function prepararMapa(info) {
    const zonas = new Map();
    for (const s of db.salones) { if (s.etiqueta !== 'prospecto') continue; const z = zonaDe(s); if (!z) continue; if (!zonas.has(z.nombre)) zonas.set(z.nombre, { ...z, o: {} }); const w = zonas.get(z.nombre), k = s.owner || 'libre'; w.o[k] = (w.o[k] || 0) + 1; }
    cfg.geo ||= {}; const geom = { ...geomDe() }; let n = 0;
    const pendientes = [...zonas.values()].filter(z => !(z.nombre in geom));
    for (const [i, z] of pendientes.entries()) {
      info(`Dibujando zonas ${i + 1} de ${pendientes.length}: ${z.nombre}…`);
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&polygon_geojson=1&polygon_threshold=0.0006&countrycodes=es&viewbox=-1.6,40.9,0.7,37.7&bounded=1&q=' + encodeURIComponent(z.consulta)).then(r => r.json()).catch(() => null);
      if (r) {
        const poli = r.find(x => x.category === 'boundary' && contornos(x.geojson)) || r.find(x => contornos(x.geojson));
        if (r[0] && !cfg.geo[z.nombre]) cfg.geo[z.nombre] = [+(+r[0].lat).toFixed(4), +(+r[0].lon).toFixed(4)];
        if (poli) { geom[z.nombre] = contornos(poli.geojson); cfg.geo[z.nombre] = [+(+poli.lat).toFixed(4), +(+poli.lon).toFixed(4)]; } else geom[z.nombre] = null;
      }
      await new Promise(ok => setTimeout(ok, 1100));
      if (++n % 20 === 0) await guardar({ config: [{ id: 1, data: cfg }, { id: 2, data: { geom } }] });
    }
    cfg.zonas = {};
    for (const z of zonas.values()) { const g = cfg.geo[z.nombre]; if (g) cfg.zonas[z.nombre] = { la: g[0], ln: g[1], o: z.o }; }
    for (const k of Object.keys(geom)) if (!zonas.has(k)) delete geom[k];
    await guardar({ config: [{ id: 1, data: cfg }, { id: 2, data: { geom } }] });
    db.config = [...db.config.filter(c => c.id !== 2), { id: 2, data: { geom } }];
    return Object.keys(cfg.zonas).length;
  }
  function vMapa() {
    const mis = admin() ? null : yo.comercial;
    $('#main').innerHTML = `<div class="filtros">${admin() ? '<button class="btn" id="bmapa">Actualizar el mapa (localiza los municipios)</button>' : ''}
      <div id="leyenda" class="gris"></div></div><p class="gris" id="mapainfo"></p><div id="mapa" style="height:68vh;min-height:360px;border-radius:12px;background:#e8e6df"></div>`;
    const zonas = Object.entries(cfg.zonas || {});
    const leyenda = ['jose', 'emilio', 'libre'].map(o => `<label style="margin-right:14px"><input type="checkbox" class="fz" value="${o}" checked> <span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${COLOR[o]};vertical-align:-1px"></span> ${nombreC(o === 'libre' ? null : o)}${mis && o === mis ? ' (tú)' : ''}</label>`).join('');
    $('#leyenda').innerHTML = leyenda + (admin() ? '<label><input type="checkbox" class="fz" value="pts"> Ver salones localizados (puntos)</label>' : '');
    if (admin()) $('#bmapa').onclick = async ev => {
      const b = ev.target; b.disabled = true;
      try { const n = await prepararMapa(t => $('#mapainfo').textContent = t); vMapa(); $('#mapainfo').textContent = `Hecho: ${n} zonas en el mapa.`; return; } catch (e) { $('#mapainfo').textContent = 'Se ha parado: ' + e.message; }
      b.disabled = false;
    };
    if (!zonas.length) { $('#mapainfo').textContent = admin() ? 'El mapa aún no tiene zonas. Pulsa «Actualizar el mapa» (tarda unos minutos y se puede repetir).' : 'Dirección todavía no ha preparado el mapa de zonas.'; }
    cargarLeaflet().then(Lf => {
      if (!$('#mapa')) return;
      const mapa = Lf.map('mapa').setView([39.45, -0.55], 8);
      Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(mapa);
      const capas = { jose: Lf.layerGroup(), emilio: Lf.layerGroup(), libre: Lf.layerGroup(), pts: null }, ptos = [];
      const geom = geomDe();
      for (const [nombre, z] of zonas) {
        const dom = Object.entries(z.o).filter(([k]) => k !== 'libre').sort((a, b) => b[1] - a[1])[0], dueno = dom ? dom[0] : 'libre', n = Object.values(z.o).reduce((a, b) => a + b, 0);
        const col = colorDe(dueno), general = nombre === 'València', estilo = general ? { color: '#6b756b', weight: 1.5, fill: false, dashArray: '6 6' } : { color: col, weight: 1.5, fillColor: col, fillOpacity: dueno === 'libre' ? 0.12 : 0.5 }, anillos = geom[nombre];
        const c = anillos ? Lf.polygon(anillos, estilo) : Lf.circle([z.la, z.ln], { ...estilo, radius: 1200 + Math.sqrt(n) * 300, dashArray: '4 4' });   // sin contorno en el mapa: círculo discontinuo
        const reparto = admin() ? '<br>' + Object.entries(z.o).map(([k, v]) => `${nombreC(k === 'libre' ? null : k)}: ${v}`).join(' · ') : '';
        c.bindPopup(`<b>${esc(nombre)}</b><br>${dueno === 'libre' ? 'Sin asignar' : 'Zona de ' + esc(nombreC(dueno))}${reparto}`);
        (capas[dueno] || (capas[dueno] = Lf.layerGroup())).addLayer(c); ptos.push([z.la, z.ln]);
      }
      // dirección: cada salón ya localizado, para ver las calles
      if (admin()) { const pts = Lf.layerGroup(); for (const sl of db.salones) if (sl.lat != null && sl.etiqueta === 'prospecto') Lf.circleMarker([sl.lat, sl.lng], { radius: 3, weight: 0, fillOpacity: 0.9, fillColor: colorDe(sl.owner || 'libre') }).bindPopup(`<b>${esc(sl.nombre)}</b><br>${esc(sl.direccion || '')}`).addTo(pts); capas.pts = pts; }
      // el comercial ve además los salones de su ruta de hoy, si ya están localizados
      if (mis) {
        const cc = L.ciclo(hoy(), cfg), b = bloquesDe(mis)[cc.semana - 1], r = b && db.rutas.find(x => x.bloque === b.id && x.dia === Math.min(cc.diaSemana, cfg.dias_semana || 5));
        let i = 0, n = 0; if (r) for (const e of entradas(r)) { i++; const sl = db.byId.get(e.salon_id); if (sl && sl.lat != null) { n++; Lf.marker([sl.lat, sl.lng]).addTo(mapa).bindPopup(`<b>${i}. ${esc(sl.nombre)}</b><br>${esc(sl.direccion || '')}`); ptos.push([sl.lat, sl.lng]); } }
        if (r && n) $('#mapainfo').textContent = `Pinchos: ${n} salones de tu ruta de hoy ya localizados.`;
      }
      const pintarCapas = () => document.querySelectorAll('.fz').forEach(ch => { const g = capas[ch.value]; if (!g) return; ch.checked ? g.addTo(mapa) : mapa.removeLayer(g); });
      document.querySelectorAll('.fz').forEach(ch => ch.onchange = pintarCapas); pintarCapas();
      if (ptos.length) mapa.fitBounds(ptos, { padding: [20, 20] });
    }).catch(e => { $('#mapainfo').textContent = e.message; });
  }
  const bloquesDe = o => db.bloques.filter(b => b.owner === o).sort((a, b) => a.orden - b.orden);
  function rutaActual() {
    const b = bloquesDe(ui.comercial)[ui.semana - 1];
    return b ? db.rutas.find(r => r.bloque === b.id && r.dia === ui.dia) : null;
  }
  const DIAS = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const numRuta = r => { const b = db.bloques.find(x => x.id === r.bloque); return ((b ? b.orden : 1) - 1) * (cfg.dias_semana || 5) + r.dia; };
  function entradas(r) { return db.ruta_salones.filter(e => e.ruta_id === r.id && e.tipo !== 'banquillo').sort((a, b) => a.orden - b.orden); }

  function vRuta() {
    const c = L.ciclo(hoy(), cfg), bloques = bloquesDe(ui.comercial), r = rutaActual();
    const dias = bloques[ui.semana - 1] ? db.rutas.filter(x => x.bloque === bloques[ui.semana - 1].id).sort((a, b) => a.dia - b.dia) : [];
    const esHoy = r && ui.semana === c.semana && r.dia === Math.min(c.diaSemana, cfg.dias_semana || 5);
    let cuerpo = '<p class="vacio">No hay ruta para esta semana.</p>';
    if (r) {
      const es = entradas(r).map(e => ({ e, col: L.columnaK(db, e, c.desde, c.hasta) })).filter(x => x.col);
      const act = es.filter(x => x.e.activo);
      const nuevos = act.filter(x => x.e.tipo === 'nuevo').length;
      const jor = db.jornadas.find(j => j.id === `${r.owner}-${hoy()}`);
      cuerpo = `<div class="resumen"><div><h2>${esHoy && !admin() ? 'Mis salones de hoy' : `Ruta ${numRuta(r)}`} · ${esc(r.zona)}</h2><span>${nuevos}/${cfg.nuevos_dia} nuevos · ${act.length - nuevos}/${cfg.extras_dia} extras y clientes · ${es.filter(x => x.col !== 'porvisitar').length} visitados</span>
        <span>Km previstos: <b>${r.km_plan != null ? nf(r.km_plan, 1) + ' km' : 'sin calcular'}</b> · Km hechos hoy: <b>${jor ? nf(jor.km, 1) + ' km' : '—'}</b></span></div>
        <div class="acciones"><button class="btn pri" data-a="maps">Abrir en Maps</button><button class="btn" data-a="anadir">+ Añadir salón</button><button class="btn" data-a="jornada">Km y dieta</button></div></div>
        <p class="gris pista">Arrastra cada salón (⠿) a su columna para registrar cómo ha ido la visita.</p>
        <div class="kanban" id="kanban">${L.KCOLS.map(([k, t]) => { const l = es.filter(x => x.col === k); return `<section class="kcol" data-col="${k}"><h3>${t} <small>${l.length}</small></h3><div class="kcuerpo">${l.map(x => tarjeta(x.e, k, c)).join('') || '<p class="vacio">—</p>'}</div></section>`; }).join('')}</div>`;
    }
    $('#main').innerHTML = `<div class="filtros">
      ${admin() ? `<label>Comercial<select data-c="comercial">${comerciales().map(o => `<option value="${o}" ${o === ui.comercial ? 'selected' : ''}>${nombreC(o)}</option>`).join('')}</select></label>` : ''}
      <label>Semana<select data-c="semana">${Array.from({ length: cfg.semanas_ciclo }, (_, i) => `<option value="${i + 1}" ${ui.semana === i + 1 ? 'selected' : ''}>${i + 1}${c.semana === i + 1 ? ' (esta)' : ''} · ${esc(bloques[i]?.nombre || 'libre')}</option>`).join('')}</select></label>
      <span class="gris">Ciclo ${c.numero}: ${fechaES(c.inicio)} – ${fechaES(c.hasta)} · se repite cada ${cfg.semanas_ciclo} semanas</span></div>
      ${citas()}<div class="dias">${dias.map(d => `<button data-a="dia" data-d="${d.dia}" class="${ui.dia === d.dia ? 'on' : ''}">${DIAS[d.dia]} · Ruta ${numRuta(d)}</button>`).join('')}</div>${cuerpo}`;
    activarArrastre();
  }

  /* Arrastrar y soltar (ratón y dedo) con eventos de puntero. Al soltar en una columna se abre el registro de la visita. */
  function activarArrastre() {
    const kb = $('#kanban'); if (!kb) return;
    let d = null;
    const columnaBajo = (x, y) => document.elementsFromPoint(x, y).map(el => el.closest && el.closest('.kcol')).find(Boolean);
    const fin = () => { if (!d) return; d.ghost && d.ghost.remove(); d.card.classList.remove('arrastrando'); kb.querySelectorAll('.sobre').forEach(e => e.classList.remove('sobre')); document.body.classList.remove('arrastrando-ya'); d = null; };
    kb.onpointerdown = ev => {
      const card = ev.target.closest('.kcard');
      if (!card || ev.target.closest('button:not(.asa):not(.nombre),a,select,input,textarea')) return;
      if (ev.pointerType !== 'mouse' && !ev.target.closest('.asa')) return;        // con el dedo, solo desde el asa para no bloquear el scroll
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      d = { card, x: ev.clientX, y: ev.clientY, on: false, ghost: null, origen: card.closest('.kcol').dataset.col };
      try { card.setPointerCapture(ev.pointerId); } catch {}
    };
    kb.onpointermove = ev => {
      if (!d) return;
      if (!d.on) {
        if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
        d.on = true;
        const r = d.card.getBoundingClientRect(), g = d.card.cloneNode(true);
        g.classList.add('fantasma'); g.style.width = r.width + 'px'; d.dx = ev.clientX - r.left; d.dy = ev.clientY - r.top;
        document.body.appendChild(g); d.ghost = g; d.card.classList.add('arrastrando'); document.body.classList.add('arrastrando-ya');
      }
      ev.preventDefault();
      d.ghost.style.left = (ev.clientX - d.dx) + 'px'; d.ghost.style.top = (ev.clientY - d.dy) + 'px';
      const col = columnaBajo(ev.clientX, ev.clientY);
      kb.querySelectorAll('.sobre').forEach(e => e !== col && e.classList.remove('sobre')); col && col.classList.add('sobre');
      const kr = kb.getBoundingClientRect();
      if (ev.clientX < kr.left + 60) kb.scrollLeft -= 18; else if (ev.clientX > kr.right - 60) kb.scrollLeft += 18;
      if (ev.clientY < 80) window.scrollBy(0, -14); else if (ev.clientY > innerHeight - 80) window.scrollBy(0, 14);
    };
    kb.onpointerup = ev => {
      if (!d) return;
      const { on, card, origen } = d, col = on ? columnaBajo(ev.clientX, ev.clientY) : null;
      fin();
      if (on) {   // tras arrastrar no debe contar como clic (p. ej. en el nombre)
        const parar = e => { e.stopPropagation(); e.preventDefault(); };
        document.addEventListener('click', parar, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', parar, true), 250);
      }
      if (on && col && col.dataset.col !== origen) soltar(card.dataset.sid, col.dataset.col);
    };
    kb.onpointercancel = fin;
    kb.ondragstart = e => e.preventDefault();
  }
  function soltar(sid, col) {
    if (col === 'porvisitar') return aviso('Para dejarlo por visitar no hay que hacer nada. Elige el resultado de la visita en otra columna.', true);
    modalVisita(sid, L.KRES[col]);
  }

  /* Salones con fecha de próximo contacto ya cumplida y sin visita posterior. */
  function citas() {
    const ultima = new Map();
    for (const v of db.visitas) if (v.owner === ui.comercial) {
      const u = ultima.get(v.salon_id);
      if (!u || (v.fecha + v.creado) > (u.fecha + u.creado)) ultima.set(v.salon_id, v);
    }
    const h = hoy(), pend = [...ultima.values()].filter(v => v.proxima && v.proxima <= h && db.byId.has(v.salon_id)).sort((a, b) => a.proxima.localeCompare(b.proxima));
    return pend.length ? `<details class="citas"><summary>Contactos pendientes (${pend.length})</summary>${pend.map(v => `<div class="fila"><div><button class="nombre" data-a="ficha" data-id="${esc(v.salon_id)}">${esc(db.byId.get(v.salon_id).nombre)}</button><div class="gris">Para el ${fechaES(v.proxima)} · ${esc(v.observaciones)}</div></div></div>`).join('')}</details>` : '';
  }


  /* ---------- panel por comercial (dirección): qué ofertas, a quién y en qué estado ---------- */
  const ESTADOS_OF = [['ofrecido', 'Ofrecido'], ['vendido', 'Vendido (pedido hecho)'], ['pagado', 'Pagado (comprado)'], ['realizado', 'Hecho / asistió'], ['rechazado', 'No le interesa']];
  function vComerciales() {
    const [desde, hasta] = rango(), cs = comerciales(), sel = ui.vcom || '';
    const quien = sel ? [sel] : cs, f = ui.fof || '';
    const R = quien.map(c => ({ c, r: L.resumen(db, c, desde, hasta, cfg) }));
    const ofs = db.ofertas.filter(o => (!sel || o.owner === sel) && o.fecha >= desde && o.fecha <= hasta && (!f || (f === 'cobrar' ? (o.estado === 'vendido' || o.estado === 'realizado') : o.estado === f)))
      .map(o => ({ o, s: db.byId.get(o.salon_id) })).filter(x => x.s)
      .sort((a, b) => b.o.fecha.localeCompare(a.o.fecha) || a.s.nombre.localeCompare(b.s.nombre));
    const total = ofs.reduce((t, x) => t + +x.o.importe, 0);
    const nombreP = k => (cfg.catalogo.find(x => x[0] === k) || [0, k])[1];
    const sinCobrar = ofs.filter(x => x.o.estado === 'vendido' || x.o.estado === 'realizado').length;
    $('#main').innerHTML = `<div class="filtros">
      <label>Comercial<select data-c="vcom"><option value="">Todos</option>${cs.map(c => `<option value="${c}" ${c === sel ? 'selected' : ''}>${nombreC(c)}</option>`).join('')}</select></label>
      <label>Periodo<select data-c="periodo">${[['semana', 'Esta semana'], ['ciclo', 'Este ciclo'], ['mes', 'Este mes'], ['año', 'Este año'], ['todo', 'Todo']].map(([k, t]) => `<option value="${k}" ${ui.periodo === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Estado<select data-c="fof"><option value="">Todos</option><option value="cobrar" ${f === 'cobrar' ? 'selected' : ''}>Pendiente de cobro</option>${ESTADOS_OF.map(([k, t]) => `<option value="${k}" ${f === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <section><h3>Resumen del periodo</h3><div class="scroll"><table><thead><tr><th>Comercial</th><th class="n">Visitas</th><th class="n">Reuniones</th><th class="n">Clientes nuevos</th><th class="n">Ofrecido</th><th class="n">Vendido</th><th class="n">Pagado</th><th class="n">Pendiente de cobro</th></tr></thead><tbody>
        ${R.map(({ c, r }) => `<tr><th>${nombreC(c)}</th><td class="n">${nf(r.visitas)}</td><td class="n">${nf(r.reuniones)}</td><td class="n">${nf(r.altas)}</td><td class="n">${eur(r.ofrecido)}</td><td class="n">${eur(r.vendido)}</td><td class="n">${eur(r.pagado)}</td><td class="n"><b>${eur(r.porCobrar)}</b></td></tr>`).join('')}</tbody></table></div></section>
      <section><h3>Ofertas y pedidos (${ofs.length}) · ${eur(total)}${f === 'cobrar' || sinCobrar ? ` · ${sinCobrar} sin cobrar` : ''}</h3>
        ${ofs.length ? `<div class="scroll"><table><thead><tr><th>Fecha</th><th>Comercial</th><th>Salón</th><th>Dónde</th><th>Producto</th><th class="n">Importe</th><th>Estado</th></tr></thead><tbody>
        ${ofs.map(({ o, s }) => `<tr><td>${fechaES(o.fecha)}</td><td>${nombreC(o.owner)}</td>
          <th><div class="fnombre">${chip(s)}<button class="nombre" data-a="ficha" data-id="${esc(s.id)}">${esc(s.nombre)}</button></div><div class="gris">${esc(L.ETIQUETAS[s.etiqueta] || '')}${s.telefono ? ' · ' + esc(s.telefono) : ''}</div></th>
          <td>${esc(s.municipio || '')}<div class="gris">${esc(s.direccion || '')}</div><a target="_blank" rel="noopener" href="${esc(/^https:\/\/www\.google\.com\/maps\//.test(s.maps) ? s.maps : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.nombre + ', ' + (s.direccion || s.municipio || '')))}">Ver en Maps</a></td>
          <td>${esc(nombreP(o.producto))}${o.nota ? `<div class="gris">${esc(o.nota)}</div>` : ''}</td><td class="n">${eur(o.importe)}</td>
          <td><select data-of2="${esc(o.id)}">${ESTADOS_OF.map(([k, t]) => `<option value="${k}" ${o.estado === k ? 'selected' : ''}>${t}</option>`).join('')}</select> <button class="btn mini" data-a="delof" data-id="${esc(o.id)}" title="Eliminar esta oferta">Eliminar</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="vacio">No hay ofertas con estos filtros.</p>'}
        <p class="gris">Cambia el estado desde aquí (por ejemplo a «Pagado» cuando cobren) o abre la ficha del salón.</p></section>`;
    document.querySelectorAll('[data-of2]').forEach(sel2 => sel2.onchange = async () => {
      const o = db.ofertas.find(x => x.id === sel2.dataset.of2); o.estado = sel2.value; await guardar({ ofertas: [o] }); aviso('Estado actualizado'); vComerciales();
    });
  }
  /* ---------- clasificación del salón (criterio de los dossiers) ---------- */
  const CLASES = { A: ['#1f7a4d', '3+ estilistas y ticket ≤ 50 €'], B: ['#2f8f6b', '3+ estilistas'], C: ['#2f6fa8', 'Ticket ≤ 50 €'], D: ['#8a8f8a', 'Sustituta (siguiente prioridad por reseñas)'], E: ['#a98a3d', 'Reseñas medias (100-299)'], F: ['#a56f5c', 'Pocas reseñas o sin datos'] };
  function clase(s) {   // los salones del listado general no traen letra de los PDF: se calcula con el mismo criterio
    if (!/^(x|h-)/.test(s.id)) return s.prio || '';
    const t = +s.trabajadores >= 3, b = s.ticket != null && +s.ticket <= 50;
    return t && b ? 'A' : t ? 'B' : b ? 'C' : 'D';
  }
  const chip = s => { const c = clase(s), d = CLASES[c]; return c ? `<span class="clase" style="background:${d ? d[0] : '#8a8f8a'}" title="${esc(d ? 'Clasificación ' + c + ': ' + d[1] : 'Clasificación ' + c)}">${esc(c)}</span>` : ''; };
  function tarjeta(e, col, c) {
    const s = db.byId.get(e.salon_id), v = L.visitasDe(db, s.id)[0], racha = L.rachaS(db, s.id);
    const etq = L.esCliente(s) ? `<span class="tag cli">${s.etiqueta === 'cliente_viaje' ? 'Viaje del Estilista' : 'Cliente activo'}</span>`
      : `<span class="tag ${e.tipo}">${e.tipo === 'nuevo' ? 'Nuevo' : 'Extra'}</span>`;
    return `<article class="card kcard" data-sid="${esc(s.id)}" data-eid="${esc(e.id)}">
      <div class="top"><button class="asa" aria-label="Arrastrar" title="Arrastra a otra columna">⠿</button>${etq}${e.origen === 'sustituto' ? '<span class="tag sus">Sustituto</span>' : ''}${col === 'porvisitar' && v && (v.resultado === 'S' || v.resultado === 'N') ? '<span class="tag seg">Vuelve</span>' : ''}${!s.owner ? '' : ''}</div>
      <div class="fnombre">${chip(s)}<button class="nombre" data-a="ficha" data-id="${esc(s.id)}">${esc(s.nombre)}</button></div>
      <div class="gris">${esc(s.direccion || s.municipio || 'Sin dirección')}</div>
      ${v ? `<div class="ult">${fechaES(v.fecha)} · ${L.RESULTADOS[v.resultado]?.txt || ''}${v.observaciones ? ': ' + esc(v.observaciones) : ''}</div>` : ''}
      ${v?.proxima ? `<div class="gris">Próximo contacto: ${fechaES(v.proxima)}</div>` : ''}
      ${racha >= 3 ? `<div class="mal">${racha} ciclos en seguimiento sin avanzar: valora descartarlo.</div>` : ''}
      <div class="acciones">
        <button class="btn pri" data-a="visita" data-id="${esc(s.id)}">${col === 'porvisitar' ? 'Registrar visita' : 'Cambiar resultado'}</button>
        ${s.telefono && /\d/.test(s.telefono) ? `<a class="btn" href="tel:${esc(s.telefono.replace(/[^\d+]/g, ''))}">Llamar</a>` : ''}
        ${e.activo ? `<button class="btn mini" data-a="subir" data-id="${esc(e.id)}" aria-label="Subir">↑</button><button class="btn mini" data-a="bajar" data-id="${esc(e.id)}" aria-label="Bajar">↓</button><button class="btn mini" data-a="quitar" data-id="${esc(e.id)}">Quitar</button>` : ''}
      </div></article>`;
  }

  function modalVisita(sid, pre) {
    const s = db.byId.get(sid);
    modal(`<h2>${esc(s.nombre)}</h2><form id="fv">
      <fieldset class="res"><legend>¿Qué ha pasado?</legend>${Object.entries(L.RESULTADOS).map(([k, r]) => `<label><input type="radio" name="resultado" value="${k}" ${k === pre ? 'checked' : ''} required><span>${r.txt}</span></label>`).join('')}</fieldset>
      <label>Observaciones<textarea name="obs" rows="3" placeholder="Qué te ha contado, con quién has hablado, objeciones…"></textarea></label>
      <fieldset><legend>¿Le has ofrecido algo? (puedes añadir varios)</legend><div id="ofs"></div>
        <button type="button" class="btn" id="masof">+ Añadir producto o servicio</button></fieldset>
      <div class="dos"><label>Fecha de la visita<input type="date" name="fecha" value="${hoy()}" max="${hoy()}" required></label><label>Próximo contacto<input type="date" name="proxima"></label></div>
      <button class="btn pri grande">Guardar visita</button></form>`);
    const f = $('#fv');
    const nuevaOf = () => {
      const d = document.createElement('div'); d.className = 'of';
      d.innerHTML = `<label>Producto o servicio<select class="op"><option value="">Nada</option>${cfg.catalogo.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
        <div class="dos"><label>Importe (€)<input class="oi" type="number" step="0.01" min="0"></label>
        <label>Resultado<select class="oe"><option value="ofrecido">Ofrecido</option><option value="vendido">Vendido (pedido hecho)</option><option value="pagado">Pagado</option><option value="rechazado">No le interesa</option></select></label></div>`;
      d.querySelector('.op').onchange = e => { const it = cfg.catalogo.find(x => x[0] === e.target.value); d.querySelector('.oi').value = it && it[2] ? it[2] : ''; };
      $('#ofs').appendChild(d);
    };
    nuevaOf(); $('#masof').onclick = nuevaOf;
    f.onsubmit = async ev => {
      ev.preventDefault(); const d = Object.fromEntries(new FormData(f));
      const cambios = L.registrarVisita(db, { salon: s, ruta: ui.vista === 'ruta' && rutaActual() && db.ruta_salones.some(e => e.ruta_id === rutaActual().id && e.salon_id === s.id) ? rutaActual() : null, resultado: d.resultado, observaciones: d.obs.trim(), fecha: d.fecha, proxima: d.proxima, id, cfg });
      const previa = db.visitas.find(v => v.salon_id === s.id && v.fecha === d.fecha);
      if (previa) {   // corregir el resultado del mismo día no duplica la visita
        cambios.visitas[0].id = previa.id; db.visitas = db.visitas.filter(v => v !== previa);
        if (!['AG', 'X', 'NC'].includes(d.resultado)) for (const e of db.ruta_salones.filter(x => x.salon_id === s.id && !x.activo)) { e.activo = true; cambios.ruta_salones.push(e); }
      }
      db.visitas.push(...cambios.visitas);
      const nofs = [...f.querySelectorAll('.of')].filter(x => x.querySelector('.op').value).map(x => ({ id: id(), salon_id: s.id, owner: s.owner, producto: x.querySelector('.op').value, estado: x.querySelector('.oe').value, importe: +x.querySelector('.oi').value || 0, fecha: d.fecha, nota: '' }));
      if (nofs.length) { db.ofertas.push(...nofs); cambios.ofertas = nofs; }
      f.querySelector('button.grande').disabled = true;
      await guardar(cambios); cerrar(); pintar();
      aviso(cambios.nuevos.length ? `Guardado. Entra en la ruta: ${cambios.nuevos.map(x => x.nombre).join(', ')}` : 'Visita guardada');
    };
  }

  async function quitar(eid) {
    const e = db.ruta_salones.find(x => x.id === eid), r = db.rutas.find(x => x.id === e.ruta_id), s = db.byId.get(e.salon_id);
    if (!confirm(`¿Quitar "${s.nombre}" de esta ruta?\n\nSi es un salón nuevo, entra otro cercano. Para descartarlo del todo usa "Registrar visita".`)) return;
    e.activo = false;
    const cambios = { ruta_salones: [e], nuevos: [] };
    if (e.tipo === 'nuevo') L.rellenar(db, r, cfg, id, cambios);
    await guardar(cambios); pintar();
    if (cambios.nuevos.length) aviso('Entra en la ruta: ' + cambios.nuevos.map(x => x.nombre).join(', '));
  }
  async function mover(eid, paso) {
    const e = db.ruta_salones.find(x => x.id === eid);
    const lista = entradas({ id: e.ruta_id }).filter(x => x.activo);
    const i = lista.indexOf(e), j = i + paso;
    if (j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    lista.forEach((x, n) => x.orden = n + 1);
    await guardar({ ruta_salones: lista }); pintar();
  }

  function modalAnadir() {
    const r = rutaActual();
    const cerca = L.candidatos(db, r, 8, cfg);
    modal(`<h2>Añadir salón al Día ${r.dia}</h2>
      <label>Buscar entre tus salones<input id="bq" placeholder="Nombre, calle o municipio"></label><div id="bres"></div>
      <details><summary>Es un salón que no está en la lista</summary><form id="fn">
        <label>Nombre<input name="nombre" required></label><label>Dirección<input name="direccion"></label>
        <div class="dos"><label>Municipio<input name="municipio" required></label><label>Teléfono<input name="telefono" type="tel"></label></div>
        <button class="btn pri">Crear y añadir</button></form></details>`);
    const fila = s => `<div class="fila"><div><b>${esc(s.nombre)}</b><div class="gris">${esc(s.municipio || '')} · ${esc(L.ESTADOS[s.estado])}${L.esCliente(s) ? ' · cliente' : ''}</div></div><button class="btn" data-a="meter" data-id="${esc(s.id)}">Añadir</button></div>`;
    const pintarRes = () => {
      const q = L.norm($('#bq').value.trim());
      const lista = q.length < 2 ? cerca : db.salones.filter(s => s.owner === r.owner && L.norm(s.nombre + ' ' + s.direccion + ' ' + s.municipio).includes(q)).slice(0, 25);
      $('#bres').innerHTML = (q.length < 2 ? '<p class="gris">Cercanos a esta ruta:</p>' : '') + (lista.map(fila).join('') || '<p class="vacio">Sin resultados</p>');
    };
    $('#bq').oninput = pintarRes; pintarRes();
    $('#fn').onsubmit = async ev => {
      ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.target));
      const ref = entradas(r).map(e => db.byId.get(e.salon_id)).find(s => L.norm(s.municipio) === L.norm(d.municipio));
      const s = { id: 'n-' + id(), owner: r.owner, ...d, barrio: null, comarca: ref?.comarca || null, provincia: ref?.provincia || null, cp: null, email: null, instagram: null, web: null, tipo: null, servicios: null, maps: null, prio: null, trabajadores: null, ticket: null, pct_no_rent: null, coste_min: null, valoracion: null, resenas: null, lat: ref?.lat ?? null, lng: ref?.lng ?? null, etiqueta: 'prospecto', estado: 'pendiente', ficha: {}, cliente: {}, notas: null, geo_ok: false };
      meter('salones', s); await guardar({ salones: [s] }); await meterEnRuta(s.id);
    };
  }
  async function meterEnRuta(sid, ruta = rutaActual()) {
    const res = L.anadirARuta(db, ruta, db.byId.get(sid), cfg, id);
    if (res.error) return aviso(res.error, true);
    await guardar({ ruta_salones: [res.entrada] }); cerrar(); pintar(); aviso('Añadido a la ruta');
  }

  /* ---------- km y dieta ---------- */
  const paradas = () => entradas(rutaActual()).filter(e => e.activo).map(e => db.byId.get(e.salon_id)).filter(s => s.direccion || s.municipio);
  function modalJornada() {
    const r = rutaActual(), f = hoy(), jid = `${r.owner}-${f}`, j = db.jornadas.find(x => x.id === jid);
    const base = JSON.parse(localStorage.getItem('muttto-base') || 'null');
    modal(`<h2>Km y dieta</h2><form id="fj">
      <label>Fecha<input type="date" name="fecha" value="${f}" max="${f}" required></label>
      <p class="gris">Km previstos para esta ruta: <b>${r.km_plan != null ? nf(r.km_plan, 1) + ' km' : 'sin calcular'}</b>. Escribe abajo los que has hecho de verdad.</p><label>Kilómetros que has hecho hoy<input name="km" type="number" step="0.1" min="0" value="${j?.km ?? ''}"></label>
      <div class="acciones"><button type="button" class="btn" id="calc">Calcular por carretera</button><button type="button" class="btn" id="base">${base ? 'Cambiar punto de salida' : 'Salgo desde aquí'}</button></div>
      <p class="gris" id="calcinfo">${base ? 'Incluye ida y vuelta desde tu punto de salida.' : 'Sin punto de salida solo se cuenta el recorrido entre salones.'} Si Google Maps te marca otra cifra, escríbela encima.</p>
      <div class="dos"><label>Comidas<input name="comidas" type="number" min="0" max="4" value="${j?.comidas ?? 1}"></label><label>Dieta (€)<input name="dieta" type="number" step="0.01" min="0" value="${j?.dieta ?? cfg.dieta}"></label></div>
      <label>Otros tickets (€)<input name="otros" type="number" step="0.01" min="0" value="${j?.otros ?? 0}"></label>
      <label>Nota<input name="nota" value="${esc(j?.nota || '')}"></label>
      <button class="btn pri grande">Guardar el día</button></form>`);
    const fj = $('#fj');
    fj.comidas.oninput = () => fj.dieta.value = (+fj.comidas.value || 0) * cfg.dieta;
    $('#base').onclick = () => navigator.geolocation.getCurrentPosition(p => { localStorage.setItem('muttto-base', JSON.stringify({ lat: p.coords.latitude, lng: p.coords.longitude })); aviso('Punto de salida guardado en este móvil'); $('#calcinfo').textContent = 'Incluye ida y vuelta desde tu punto de salida.'; }, () => aviso('No se pudo leer la ubicación', true));
    $('#calc').onclick = async ev => {
      const b = ev.target; b.disabled = true;
      try { const k = await calcularKm(paradas(), t => $('#calcinfo').textContent = t); fj.km.value = k.km; $('#calcinfo').textContent = k.nota; }
      catch (e) { $('#calcinfo').textContent = 'No se pudo calcular: ' + e.message; }
      b.disabled = false;
    };
    fj.onsubmit = async ev => {
      ev.preventDefault(); const d = Object.fromEntries(new FormData(fj));
      const fila = { id: `${r.owner}-${d.fecha}`, owner: r.owner, fecha: d.fecha, ruta_id: r.id, km: +d.km || 0, comidas: +d.comidas || 0, dieta: +d.dieta || 0, otros: +d.otros || 0, nota: d.nota };
      meter('jornadas', fila); await guardar({ jornadas: [fila] }); cerrar(); aviso('Día guardado');
    };
  }
  /* Direcciones con OpenStreetMap (1 consulta por segundo) y ruta con OSRM. Las coordenadas quedan guardadas. */
  async function localizar(salones, info) {
    const cambiados = []; let aprox = 0;
    for (const [i, s] of salones.entries()) {
      if (s.geo_ok || s.lat != null) continue;
      info(`Localizando ${i + 1} de ${salones.length}…`);
      const calle = (s.direccion || '').replace(/,?\s*(bajo|local|pta|puerta)\b[^,]*/gi, '');
      const mun = s.municipio && !L.norm(s.direccion).includes(L.norm(s.municipio)) ? ', ' + s.municipio : '';
      // 1) dirección completa; 2) código postal + municipio; 3) solo municipio (posición aproximada)
      const intentos = [calle + mun, [s.cp, (s.municipio || '').split(/[–-]/)[0].trim(), s.provincia].filter(Boolean).join(' '), [(s.municipio || '').split(/[–-]/)[0].trim(), s.provincia].filter(Boolean).join(', ')].filter((q, k, v) => q.trim().length > 2 && v.indexOf(q) === k);
      for (const [k, q] of intentos.entries()) {
        const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=es&q=' + encodeURIComponent(q)).then(r => r.json()).catch(() => []);
        await new Promise(ok => setTimeout(ok, 1100));
        if (res[0]) { s.lat = +res[0].lat; s.lng = +res[0].lon; s.geo_ok = k === 0; if (k) aprox++; cambiados.push(s); break; }
        if (k === intentos.length - 1) aprox++;
      }
    }
    if (cambiados.length) await guardar({ salones: cambiados });
    return aprox;
  }
  async function calcularKm(salones, info, conBase = true) {
    const aprox = await localizar(salones, info);
    const base = conBase ? JSON.parse(localStorage.getItem('muttto-base') || 'null') : null;
    const pts = salones.filter(s => s.lat != null);
    if (base) { pts.unshift(base); pts.push(base); }
    if (pts.length < 2) throw new Error('no hay suficientes direcciones localizadas');
    const aviso2 = aprox ? ` ${aprox} direcciones no se han encontrado y van con posición aproximada.` : '';
    try {
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${pts.map(p => p.lng + ',' + p.lat).join(';')}?overview=false`).then(r => r.json());
      if (r.code !== 'Ok') throw new Error(r.code);
      return { km: Math.round(r.routes[0].distance / 100) / 10, nota: 'Calculado por carretera.' + aviso2 };
    } catch {
      let t = 0; for (let i = 1; i < pts.length; i++) t += L.km(pts[i - 1], pts[i]);
      return { km: Math.round(t * 13.5) / 10, nota: 'Estimación (línea recta + 35 %): no hay respuesta del calculador de rutas.' + aviso2 };
    }
  }

  /* ---------- salones ---------- */
  const GRUPOS = [['viaje', 'Viaje'], ['tecna', 'Tecna'], ['campanas', 'Campañas'], ['mesauda', 'Mesauda'], ['yukiro', 'Yukiro'], ['mobiliario', 'Mobiliario / interiorismo'], ['form_italia', 'Formación Italia'], ['form_interna', 'Formación muttto'], ['form_yukiro', 'Formación Yukiro'], ['prueba_color', 'Prueba de color'], ['vibbro', 'La Vibbro']];
  const grupoLinea = l => l === 'Mesauda' ? 'mesauda' : /Yukiro/.test(l) ? 'yukiro' : /Mobiliario|Interiorismo|Iluminación/.test(l) ? 'mobiliario' : /campaña/i.test(l) ? 'campanas' : /Vibbro/.test(l) ? 'vibbro' : /Formación|formación/.test(l) ? 'form_interna' : /Organic|Otros|Publicidad|Branding|Sin clasificar/.test(l) ? null : 'tecna';
  const grupoOferta = p => p.startsWith('viaje') ? 'viaje' : p.startsWith('campana') ? 'campanas' : p === 'pedido_tecna' ? 'tecna' : p === 'interiorismo' ? 'mobiliario' : p;
  const CERRADA = o => ['vendido', 'realizado', 'pagado'].includes(o.estado);
  const pagadoDe = (sid, desde) => db.ofertas.filter(o => o.salon_id === sid && o.estado === 'pagado' && (!desde || o.fecha.slice(0, 7) >= desde)).reduce((t, o) => t + +o.importe, 0);
  function productosDe(s, ofertasPor) {
    const g = new Set();
    if (s.etiqueta === 'cliente_viaje') g.add('viaje');
    for (const c of idxCompras.get(s.id) || []) { const x = grupoLinea(c.linea); if (x) g.add(x); }
    for (const o of ofertasPor.get(s.id) || []) if (CERRADA(o)) g.add(grupoOferta(o.producto));
    return g;
  }
  const porSalon = filas => filas.reduce((m, x) => (m.get(x.salon_id) || m.set(x.salon_id, []).get(x.salon_id)).push(x) && m, new Map());
  const opc = (lista, sel, todo) => `<option value="">${todo}</option>` + lista.map(([k, t]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');

  function vSalones() {
    $('#main').innerHTML = `<div class="filtros">
      <input id="q" placeholder="Buscar salón, calle, municipio o teléfono" value="${esc(ui.q)}">
      <select data-c="fEtq">${opc(Object.entries(L.ETIQUETAS), ui.fEtq, 'Todas las etiquetas')}</select>
      <select data-c="fEst">${opc(Object.entries(L.ESTADOS), ui.fEst, 'Todos los estados')}</select>
      ${admin() ? `<select data-c="fOwn">${opc([...comerciales().map(c => [c, nombreC(c)]), ['-', 'Sin asignar']], ui.fOwn, 'Todos los comerciales')}</select>` : `<select data-c="fRuta"><option value="">Todos mis salones</option><option value="hoy" ${ui.fRuta === 'hoy' ? 'selected' : ''}>Mi ruta de hoy</option></select>`}
    </div><div id="lista"></div>`;
    const hoyRuta = new Map();   // salón → columna en la ruta de hoy (los mismos que salen en «Mi ruta»)
    if (!admin() && ui.fRuta === 'hoy') {
      const c = L.ciclo(hoy(), cfg), b = bloquesDe(yo.comercial)[c.semana - 1], r = b && db.rutas.find(x => x.bloque === b.id && x.dia === Math.min(c.diaSemana, cfg.dias_semana || 5));
      if (r) for (const e of entradas(r)) { const col = L.columnaK(db, e, c.desde, c.hasta); if (col) hoyRuta.set(e.salon_id, col); }
    }
    const lista = () => {
      const q = L.norm(ui.q.trim());
      const res = db.salones.filter(s => (admin() || s.owner === yo.comercial) && (ui.fRuta !== 'hoy' || admin() || hoyRuta.has(s.id)) && (!ui.fEtq || s.etiqueta === ui.fEtq) && (!ui.fEst || s.estado === ui.fEst) && (!ui.fOwn || (ui.fOwn === '-' ? !s.owner : s.owner === ui.fOwn)) &&
        (!q || L.norm(`${s.nombre} ${s.direccion} ${s.municipio} ${s.telefono}`).includes(q)))
          .sort((a, b) => hoyRuta.size ? [...hoyRuta.keys()].indexOf(a.id) - [...hoyRuta.keys()].indexOf(b.id) : (clase(a) || 'Z').localeCompare(clase(b) || 'Z') || a.nombre.localeCompare(b.nombre));
      const ver = res.slice(0, ui.pag * 60);
      $('#lista').innerHTML = `<p class="gris">${nf(res.length)} salones</p><div class="rejilla">${ver.map(s => `<article class="card"><div class="top">${hoyRuta.has(s.id) ? `<span class="tag" style="background:#e6efe4">Hoy: ${esc((L.KCOLS.find(k => k[0] === hoyRuta.get(s.id)) || [0, ''])[1])}</span>` : ''}<span class="tag">${esc(L.ESTADOS[s.estado])}</span>${s.etiqueta !== 'prospecto' ? `<span class="tag cli">${esc(L.ETIQUETAS[s.etiqueta])}</span>` : ''}</div>
        <div class="fnombre">${chip(s)}<button class="nombre" data-a="ficha" data-id="${esc(s.id)}">${esc(s.nombre)}</button></div><div class="gris">${esc(s.municipio || 'Sin dirección')}${s.ticket ? ' · ticket ' + nf(s.ticket) + ' €' : ''}${admin() ? ' · ' + nombreC(s.owner) : ''}</div></article>`).join('')}</div>
        ${res.length > ver.length ? '<button class="btn grande" data-a="mas">Ver más</button>' : ''}`;
    };
    $('#q').oninput = e => { ui.q = e.target.value; ui.pag = 1; lista(); };
    ui.relista = lista; lista();
  }

  function vClientes() {
    const ofertasPor = porSalon(db.ofertas);
    const desde3 = L.iso(L.dia(hoy()) - 92).slice(0, 7);
    let cli = db.salones.filter(s => (admin() || s.owner === yo.comercial) && (s.etiqueta !== 'prospecto') || (ofertasPor.get(s.id) || []).some(CERRADA))
      .map(s => { const cs = idxCompras.get(s.id) || []; return { s, g: productosDe(s, ofertasPor), total: cs.reduce((t, c) => t + +c.importe, 0) + pagadoDe(s.id), ult3: cs.filter(c => c.mes >= desde3).reduce((t, c) => t + +c.importe, 0) + pagadoDe(s.id, desde3), ult: [...cs.map(c => c.mes), ...db.ofertas.filter(o => o.salon_id === s.id && o.estado === 'pagado').map(o => o.fecha.slice(0, 7))].reduce((m, c) => c > m ? c : m, '') }; });
    if (ui.cprod) cli = cli.filter(x => x.g.has(ui.cprod));
    cli.sort((a, b) => b.ult3 - a.ult3 || b.total - a.total || a.s.nombre.localeCompare(b.s.nombre));
    $('#main').innerHTML = `<div class="filtros"><select data-c="cprod">${opc(GRUPOS, ui.cprod, 'Han comprado: cualquier cosa')}</select><span class="gris">${cli.length} clientes</span>
      <button class="btn" data-a="repartir">Meter clientes en las rutas</button></div>
      <div class="scroll"><table class="matriz"><thead><tr><th>Salón</th><th>Etiqueta</th>${admin() ? '<th>Comercial</th>' : ''}<th class="n">Últ. 3 meses</th><th class="n">Histórico</th><th>Última compra</th>${GRUPOS.map(g => `<th class="v">${g[1]}</th>`).join('')}</tr></thead>
      <tbody>${cli.map(x => `<tr><th><button class="nombre" data-a="ficha" data-id="${esc(x.s.id)}">${esc(x.s.nombre)}</button></th><td>${esc(L.ETIQUETAS[x.s.etiqueta])}</td>${admin() ? `<td>${nombreC(x.s.owner)}</td>` : ''}<td class="n">${eur(x.ult3)}</td><td class="n">${eur(x.total)}</td><td>${x.ult ? x.ult.split('-').reverse().join('/') : '—'}</td>${GRUPOS.map(g => `<td class="c">${x.g.has(g[0]) ? '✓' : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="gris">Importes sin IVA. Las compras llegan del último volcado de facturación; lo que se vende desde aquí aparece en cada ficha como oferta vendida.</p>`;
  }

  async function repartir() {
    let nuevas = [], sin = [];
    for (const o of admin() ? comerciales() : [yo.comercial]) { const r = L.repartirClientes(db, o, cfg, id); nuevas.push(...r.nuevas); sin.push(...r.sin); }
    if (nuevas.length) await guardar({ ruta_salones: nuevas });
    pintar();
    aviso(`${nuevas.length} clientes añadidos a rutas.` + (sin.length ? ` ${sin.length} quedan fuera por distancia o falta de hueco.` : ''));
  }

  /* ---------- ficha ---------- */
  function ficha(sid) {
    const s = db.byId.get(sid), f = s.ficha || {};
    const visitas = L.visitasDe(db, sid), ofertas = db.ofertas.filter(o => o.salon_id === sid).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const compras = idxCompras.get(sid) || [];
    const años = [...new Set(compras.map(c => c.mes.slice(0, 4)))].sort();
    const lineas = [...new Set(compras.map(c => c.linea))].map(l => ({ l, v: años.map(a => compras.filter(c => c.linea === l && c.mes.startsWith(a)).reduce((t, c) => t + +c.importe, 0)) })).sort((a, b) => b.v.reduce((x, y) => x + y, 0) - a.v.reduce((x, y) => x + y, 0));
    const carta = L.analizarCarta(f.carta, cfg.eur_min), rojos = carta.filter(c => c.rojo).length;
    const campo = (n, t, extra = '') => `<label>${t}<input name="${n}" value="${esc(s[n])}" ${extra}></label>`;
    const enRutas = db.ruta_salones.filter(e => e.salon_id === sid && e.activo && e.tipo !== 'banquillo').map(e => db.rutas.find(r => r.id === e.ruta_id)).filter(Boolean);
    const rutasPosibles = db.rutas.filter(r => r.owner === s.owner).sort((a, b) => a.bloque.localeCompare(b.bloque) || a.dia - b.dia);
    const semanaDe = r => db.bloques.find(b => b.id === r.bloque);
    modal(`<h2 class="fnombre">${chip(s)}${esc(s.nombre)}</h2>
      ${clase(s) ? `<p class="gris">Clasificación ${esc(clase(s))}${CLASES[clase(s)] ? ' · ' + esc(CLASES[clase(s)][1]) : ''}</p>` : ''}
      <div class="top"><span class="tag">${esc(L.ESTADOS[s.estado])}</span><span class="tag ${L.esCliente(s) ? 'cli' : ''}">${esc(L.ETIQUETAS[s.etiqueta])}</span></div>
      <p class="gris">${esc(s.direccion || s.municipio || 'Sin dirección')}</p>
      <div class="acciones"><button class="btn pri" data-a="visita" data-id="${esc(sid)}">Registrar visita</button>
        ${s.telefono && /\d/.test(s.telefono) ? `<a class="btn" href="tel:${esc(s.telefono.replace(/[^\d+]/g, ''))}">Llamar</a>` : ''}
        <a class="btn" target="_blank" rel="noopener" href="${esc(/^https:\/\/www\.google\.com\/maps\//.test(s.maps) ? s.maps : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.nombre + ', ' + (s.direccion || s.municipio || '')))}">Ubicación</a>
        ${s.instagram && s.instagram.startsWith('@') ? `<a class="btn" target="_blank" rel="noopener" href="https://www.instagram.com/${encodeURIComponent(s.instagram.slice(1))}/">Instagram</a>` : ''}</div>
      <div class="kpis"><div><span>Ticket medio</span><b>${s.ticket ? nf(s.ticket, 2) + ' €' : '—'}</b></div><div><span>Colaboradores</span><b>${s.trabajadores ?? '—'}</b></div>
        <div><span>Comprado (pagado)</span><b>${eur(compras.reduce((t, c) => t + +c.importe, 0) + pagadoDe(sid))}</b></div><div><span>Vendido sin cobrar</span><b>${eur(ofertas.filter(o => o.estado === 'vendido' || o.estado === 'realizado').reduce((t, o) => t + +o.importe, 0))}</b></div><div><span>Ofrecido en total</span><b>${eur(ofertas.reduce((t, o) => t + +o.importe, 0))}</b></div></div>
      <p class="gris">${enRutas.length ? 'En ruta: ' + enRutas.map(r => `${esc(semanaDe(r)?.nombre)} · Día ${r.dia}`).join(', ') : 'No está en ninguna ruta.'}</p>
      ${rutasPosibles.length ? `<div class="dos"><select id="aruta">${rutasPosibles.map(r => `<option value="${r.id}">Semana ${semanaDe(r)?.orden} · Día ${r.dia} · ${esc(r.zona)}</option>`).join('')}</select><button class="btn" id="baruta">Añadir a esa ruta</button></div>` : ''}

      <details open><summary>Visitas y observaciones (${visitas.length})</summary>
        ${visitas.map(v => `<div class="fila"><div><b>${fechaES(v.fecha)} · ${L.RESULTADOS[v.resultado]?.txt || ''}</b><div>${esc(v.observaciones)}</div>${v.proxima ? `<div class="gris">Próximo contacto: ${fechaES(v.proxima)}</div>` : ''}</div></div>`).join('') || '<p class="vacio">Todavía sin visitas.</p>'}</details>

      <details open><summary>Ofertas y ventas (${ofertas.length})</summary>
        ${(() => { const v = [...new Set(ofertas.filter(CERRADA).map(o => cfg.catalogo.find(x => x[0] === o.producto)?.[1] || o.producto))]; return v.length ? `<p><b>Servicios contratados (${v.length}):</b> ${v.map(esc).join(' · ')}</p>` : ''; })()}
        ${ofertas.map(o => `<div class="fila"><div><b>${esc(cfg.catalogo.find(x => x[0] === o.producto)?.[1] || o.producto)}</b><div class="gris">${fechaES(o.fecha)} · ${eur(o.importe)}${o.nota ? ' · ' + esc(o.nota) : ''}</div></div>
          <select data-oferta="${esc(o.id)}">${[['ofrecido', 'Ofrecido'], ['vendido', 'Vendido (pedido hecho)'], ['pagado', 'Pagado (comprado)'], ['realizado', 'Hecho / asistió'], ['rechazado', 'No le interesa']].map(([k, t]) => `<option value="${k}" ${o.estado === k ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="btn mini" data-a="delof" data-id="${esc(o.id)}" title="Eliminar esta oferta">Eliminar</button></div>`).join('')}
        <form id="fo" class="linea"><select name="producto" required>${cfg.catalogo.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select><input name="importe" type="number" step="0.01" min="0" placeholder="€"><select name="estado"><option value="ofrecido">Ofrecido</option><option value="vendido">Vendido (pedido hecho)</option><option value="pagado">Pagado (comprado)</option><option value="realizado">Hecho / asistió</option><option value="rechazado">No le interesa</option></select><input name="nota" placeholder="Nota"><button class="btn">Añadir</button></form></details>

      ${compras.length ? `<details><summary>Qué ha comprado (sin IVA)</summary><div class="scroll"><table><thead><tr><th>Línea</th>${años.map(a => `<th class="n">${a}</th>`).join('')}</tr></thead><tbody>${lineas.map(x => `<tr><th>${esc(x.l)}</th>${x.v.map(v => `<td class="n">${v ? eur(v) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>` : ''}

      <details><summary>Lista de precios${carta.length ? ` (${rojos} de ${carta.length} por debajo del mínimo)` : ''}</summary>
        ${carta.length ? `<div class="scroll"><table><thead><tr><th>Servicio</th><th class="n">Precio</th><th>Tiempo</th><th class="n">€/min</th><th class="n">Mínimo muttto</th></tr></thead><tbody>${carta.map(c => `<tr class="${c.rojo ? 'rojo' : ''}"><th>${esc(c.servicio)}</th><td class="n">${esc(c.precio)}</td><td>${esc(c.tiempo)}</td><td class="n">${esc(c.eurmin ?? '—')}</td><td class="n">${c.muttto ? c.muttto + ' €' : '—'}</td></tr>`).join('')}</tbody></table></div>` : `<p class="vacio">Sin carta leída. Apunta aquí 3 servicios en la visita (color raíz, mechas, corte + secado).</p>`}
        <form id="fc" class="linea"><input name="servicio" placeholder="Servicio" required><input name="precio" type="number" step="0.01" min="0" placeholder="Precio €" required><input name="min" type="number" min="1" placeholder="Minutos" required><button class="btn">Añadir precio</button></form></details>

      <details><summary>Equipo, marcas y guion de este salón</summary>
        ${[['Horario', f.horario], ['Valoración', f.valoracion || (s.valoracion ? `${s.valoracion} · ${s.resenas || 0} reseñas en Google` : '')], ['Equipo', f.equipo], ['Marcas que usa', f.marcas], ['Para el guion', f.frase], ['Aviso', f.aviso], ['Servicios', s.servicios]].filter(x => x[1]).map(([t, v]) => `<p><b>${t}:</b> ${esc(v)}</p>`).join('') || '<p class="vacio">Sin datos.</p>'}</details>

      <details><summary>Editar ficha</summary><form id="fe">
        ${campo('nombre', 'Nombre', 'required')}${campo('direccion', 'Dirección')}
        <div class="dos">${campo('municipio', 'Municipio')}${campo('cp', 'Código postal')}</div>
        <div class="dos">${campo('telefono', 'Teléfono', 'type="tel"')}${campo('email', 'Email', 'type="email"')}</div>
        <div class="dos">${campo('instagram', 'Instagram')}${campo('trabajadores', 'Colaboradores', 'type="number" min="0" step="0.5"')}</div>
        <div class="dos">${campo('ticket', 'Ticket medio (€)', 'type="number" min="0" step="0.01"')}<label>Etiqueta<select name="etiqueta">${Object.entries(L.ETIQUETAS).map(([k, t]) => `<option value="${k}" ${s.etiqueta === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <label>Estado<select name="estado">${Object.entries(L.ESTADOS).map(([k, t]) => `<option value="${k}" ${s.estado === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        ${admin() ? `<label>Comercial<select name="owner">${opc(comerciales().map(c => [c, nombreC(c)]), s.owner, 'Sin asignar')}</select></label>` : ''}
        <label>Notas<textarea name="notas" rows="3">${esc(s.notas)}</textarea></label><button class="btn pri">Guardar ficha</button></form></details>`, pintar);

    $('#baruta') && ($('#baruta').onclick = async () => {
      const res = L.anadirARuta(db, db.rutas.find(r => r.id === $('#aruta').value), s, cfg, id);
      if (res.error) return aviso(res.error, true);
      await guardar({ ruta_salones: [res.entrada] }); ficha(sid); aviso('Añadido a la ruta');
    });
    $('#fo').onsubmit = async ev => {
      ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.target));
      const o = { id: id(), salon_id: sid, owner: s.owner, producto: d.producto, estado: d.estado, importe: +d.importe || +(cfg.catalogo.find(x => x[0] === d.producto)?.[2] || 0), fecha: hoy(), nota: d.nota };
      db.ofertas.push(o); await guardar({ ofertas: [o] }); ficha(sid);
    };
    $('#modal').querySelectorAll('[data-oferta]').forEach(sel => sel.onchange = async () => {
      const o = db.ofertas.find(x => x.id === sel.dataset.oferta); o.estado = sel.value; await guardar({ ofertas: [o] }); aviso('Oferta actualizada');
    });
    $('#fc').onsubmit = async ev => {
      ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.target));
      const es = n => (+n).toFixed(2).replace('.', ',');
      s.ficha = { ...f, carta: [...(f.carta || []), ['', d.servicio, es(d.precio) + ' €', d.min + ' min', es(d.precio / d.min)]] };
      await guardar({ salones: [s] }); ficha(sid);
    };
    $('#fe').onsubmit = async ev => {
      ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.target));
      const antes = { owner: s.owner, estado: s.estado };
      for (const [k, v] of Object.entries(d)) s[k] = v === '' ? null : ['trabajadores', 'ticket'].includes(k) ? +v : v;
      if (d.direccion !== undefined) s.geo_ok = false;
      const cambios = { salones: [s], ruta_salones: [], nuevos: [] };
      const movido = 'owner' in d && antes.owner !== s.owner;
      if (movido || (antes.estado !== s.estado && ['descartado', 'no_contactar'].includes(s.estado))) {
        const quitadas = db.ruta_salones.filter(e => e.salon_id === sid && e.activo);
        quitadas.forEach(e => { e.activo = false; cambios.ruta_salones.push(e); });
        for (const rid of new Set(quitadas.filter(e => e.tipo === 'nuevo').map(e => e.ruta_id))) L.rellenar(db, db.rutas.find(r => r.id === rid), cfg, id, cambios);
      }
      if (movido) {   // el historial acompaña al salón
        for (const t of ['visitas', 'ofertas']) cambios[t] = db[t].filter(x => x.salon_id === sid).map(x => (x.owner = s.owner, x));
      }
      await guardar(cambios); ficha(sid); aviso('Ficha guardada');
    };
  }

  /* ---------- guion ---------- */
  function vGuion() {
    $('#main').innerHTML = `<div class="texto"><h2>Guion de visita</h2><pre>${esc((cfg.guion || 'Sin guion cargado.').replaceAll('[tu nombre]', nombreC(yo.comercial)))}</pre></div>`;
  }

  /* ---------- panel de dirección ---------- */
  function rango() {
    const h = hoy(), c = L.ciclo(h, cfg), d = L.dia(h), lunes = d - (c.diaSemana - 1);
    return ({ semana: [L.iso(lunes), L.iso(lunes + 6)], ciclo: [c.desde, c.hasta], mes: [h.slice(0, 7) + '-01', h.slice(0, 7) + '-31'], año: [h.slice(0, 4) + '-01-01', h.slice(0, 4) + '-12-31'], todo: ['2000-01-01', '2999-12-31'] })[ui.periodo];
  }
  function barras(pares, fmt = nf) {
    const max = Math.max(1, ...pares.map(p => p[1]));
    return pares.map(([t, v]) => `<div class="barra"><span>${esc(t)}</span><i><u style="width:${(v / max) * 100}%"></u></i><b>${fmt(v)}</b></div>`).join('') || '<p class="vacio">Sin datos en este periodo.</p>';
  }
  const TRK = [['vc', 'Visitas realizadas · conocidos'], ['vn', 'Visitas realizadas · no conocidos'], ['ac', 'Atendidas (+5 min) · conocidos'], ['an', 'Atendidas (+5 min) · no conocidos'], ['rac', 'Reuniones agendadas · conocidos'], ['ran', 'Reuniones agendadas · no conocidos'], ['rrc', 'Reuniones realizadas · conocidos'], ['rrn', 'Reuniones realizadas · no conocidos'], ['pa', 'Pruebas agendadas'], ['pr', 'Pruebas realizadas'], ['pp', 'Primer pedido'], ['ci', 'Cierres / arranques de proyecto'], ['cp', 'Campañas presentadas'], ['cv', 'Campañas vendidas'], ['ca', 'Clientes activos'], ['pe', 'Pedidos tramitados'], ['im', 'Importe pedidos (€)'], ['de', 'Devoluciones']];
  function trackerTabla(desde, hasta) {
    const filas = (db.tracker || []).filter(t => t.fecha >= desde && t.fecha <= hasta), cs = comerciales();
    if (!filas.length) return '<p class="vacio">Sin datos del tracker en este periodo. Cárgalos en Ajustes → «Actualizar el tracker».</p>';
    const suma = (c, k) => filas.filter(t => !c || t.owner === c).reduce((a, t) => a + (+(t.datos || {})[k] || 0), 0);
    const ult = filas.map(t => t.actualizado || '').sort().pop();
    return `<div class="scroll"><table><thead><tr><th></th>${cs.map(c => `<th class="n">${nombreC(c)}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>
      <tr><th>Visitas realizadas (total)</th>${[...cs, null].map(c => `<td class="n"><b>${nf(suma(c, 'vc') + suma(c, 'vn'))}</b></td>`).join('')}</tr>
      ${TRK.map(([k, t]) => `<tr><th>${t}</th>${[...cs, null].map(c => `<td class="n">${k === 'im' ? eur(suma(c, k)) : nf(suma(c, k))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="gris">${filas.length} días registrados en el tracker${ult ? ' · última actualización ' + esc(ult) : ''}. Son cifras diarias: no dicen qué salones se visitaron. «Clientes activos» se suma día a día, así que mira mejor el último día.</p>`;
  }
  function vPanel() {
    const [desde, hasta] = rango(), cs = comerciales();
    const R = cs.map(c => ({ c, r: L.resumen(db, c, desde, hasta, cfg) })), T = L.resumen(db, null, desde, hasta, cfg);
    const tabla = (filas) => `<div class="scroll"><table><thead><tr><th></th>${R.map(x => `<th class="n">${nombreC(x.c)}</th>`).join('')}<th class="n">Total empresa</th></tr></thead><tbody>${filas.map(([t, f, fmt = nf]) => `<tr><th>${t}</th>${[...R.map(x => x.r), T].map(r => `<td class="n">${f(r) == null ? '—' : fmt(f(r))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const prod = {};
    for (const o of T.ofertas) { const p = prod[o.producto] ||= { n: 0, of: 0, ve: 0, no: 0, pe: 0, pa: 0 }; p.n++; p.of += +o.importe; if (o.estado === 'pagado') p.pa += +o.importe; if (CERRADA(o)) p.ve += +o.importe; else if (o.estado === 'rechazado') p.no += +o.importe; else p.pe += +o.importe; }
    const lineas = {};
    for (const c of T.detalleCompras) lineas[c.linea] = (lineas[c.linea] || 0) + +c.importe;
    for (const o of T.ofertas) if (o.estado === 'pagado') { const n = (cfg.catalogo.find(x => x[0] === o.producto) || [0, o.producto])[1] + ' (pagado en CRM)'; lineas[n] = (lineas[n] || 0) + +o.importe; }
    const ciclo = L.ciclo(hoy(), cfg);
    const rutas = db.rutas.map(r => {
      const b = db.bloques.find(x => x.id === r.bloque), es = entradas(r).map(e => L.columnaK(db, e, ciclo.desde, ciclo.hasta));
      const n = k => es.filter(x => x === k).length, total = es.filter(Boolean).length, hechos = total - n('porvisitar');
      return { r, b, total, hechos, seg: n('seguimiento') + n('noatendida'), av: n('reunion') + n('cliente'), fuera: n('descartado'), pct: total ? hechos / total : 0 };
    }).filter(x => x.b).sort((a, b) => a.b.orden - b.b.orden || a.r.owner.localeCompare(b.r.owner) || a.r.dia - b.r.dia);
    const limite = L.iso(L.dia(hoy()) - 92).slice(0, 7);
    const dormidos = db.salones.filter(s => s.etiqueta !== 'prospecto').map(s => ({ s, ult: (idxCompras.get(s.id) || []).reduce((m, c) => c.mes > m ? c.mes : m, '') })).filter(x => x.ult && x.ult < limite);
    const huerfanas = db.rutas.filter(r => !db.bloques.some(b => b.id === r.bloque)).length;
    $('#main').innerHTML = (huerfanas ? `<p class="aviso-datos" style="background:#fde8e4;padding:10px;border-radius:8px"><b>Datos mezclados:</b> ${huerfanas} rutas no tienen semana. Se cargó el fichero sin vaciar antes las tablas: ejecuta <code>migracion-2-rutas-20.sql</code> en Supabase y vuelve a cargar el fichero de datos.</p>` : '') + `<div class="filtros"><label>Periodo<select data-c="periodo">${[['semana', 'Esta semana'], ['ciclo', 'Este ciclo'], ['mes', 'Este mes'], ['año', 'Este año'], ['todo', 'Todo']].map(([k, t]) => `<option value="${k}" ${ui.periodo === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><span class="gris">${ui.periodo === 'todo' ? '' : (ui.periodo === 'ciclo' && L.ciclo(hoy(), cfg).numero === 1 ? 'Hasta el ' : fechaES(desde) + ' – ') + fechaES(hasta)}</span></div>
      <div class="kpis"><div><span>Visitas</span><b>${nf(T.visitas)}</b></div><div><span>Reuniones agendadas</span><b>${nf(T.reuniones)}</b></div><div><span>Clientes nuevos</span><b>${nf(T.altas)}</b></div><div><span>Vendido (CRM)</span><b>${eur(T.vendido)}</b></div><div><span>Pagado (comprado)</span><b>${eur(T.pagado)}</b></div><div><span>Pendiente de cobro</span><b>${eur(T.porCobrar)}</b><button class="btn mini" data-a="vercobros">Ver cuáles</button></div><div><span>Pendiente de respuesta</span><b>${eur(T.pendiente)}</b></div><div><span>Gasto de calle</span><b>${eur(T.gasto)}</b></div></div>
      <section><h3>Tracker diario (Google Sheet)</h3>${trackerTabla(desde, hasta)}</section>
      <section><h3>Actividad por comercial</h3>${tabla([['Visitas realizadas', r => r.visitas], ['· salones conocidos', r => r.conocidos], ['· salones no conocidos', r => r.noConocidos], ['Atendidas', r => r.atendidas], ['No atendidas', r => r.porResultado.N || 0], ['En seguimiento', r => r.porResultado.S || 0], ['Reuniones agendadas', r => r.reuniones], ['Primer pedido / clientes nuevos', r => r.altas], ['Campañas presentadas', r => r.campanasPresentadas], ['Campañas vendidas', r => r.campanasVendidas], ['Descartados', r => r.porResultado.X || 0], ['No contactar', r => r.porResultado.NC || 0]])}</section>
      <section><h3>Oportunidades (hoy)</h3>${tabla([['Abiertas (seguimiento y reunión)', r => r.abiertas], ['Por abrir (sin visitar)', r => r.porAbrir], ['Clientes activos', r => r.clientesActivos]])}</section>
      <section><h3>Kilómetros</h3>${tabla([['Km previstos de las rutas hechas', r => r.kmPlan, v => nf(v, 1)], ['Km hechos (marcados por el comercial)', r => r.km, v => nf(v, 1)], ['Diferencia', r => r.km - r.kmPlan, v => nf(v, 1)]])}</section>
      <section><h3>Estado de las oportunidades (hoy)</h3>${tabla(Object.entries(L.ESTADOS).map(([k, t]) => [t, r => r.estados[k] || 0]))}</section>
      <p class="gris">El total empresa incluye los salones todavía sin comercial.</p><section><h3>Dinero</h3>${tabla([['Ofrecido', r => r.ofrecido, eur], ['Vendido (pedidos hechos)', r => r.vendido, eur], ['· de ellos pagado (comprado)', r => r.pagado, eur], ['· pendiente de cobro', r => r.porCobrar, eur], ['Pendiente de respuesta', r => r.pendiente, eur], ['No conseguido', r => r.perdido, eur], ['Compras de los meses del periodo (sin IVA)', r => r.compras, eur], ['Total comprado (compras + pagado en CRM)', r => r.comprado, eur], ['Km', r => r.km, v => nf(v, 1)], ['Dietas', r => r.dietas, eur], ['Gasto total (dietas, tickets y km)', r => r.gasto, eur], ['Gasto por visita', r => r.porVisita, eur], ['Gasto por cliente nuevo', r => r.porAlta, eur]])}</section>
      <section><h3>Por producto o servicio</h3>${Object.keys(prod).length ? `<div class="scroll"><table><thead><tr><th>Producto</th><th class="n">Veces</th><th class="n">Ofrecido</th><th class="n">Vendido</th><th class="n">Pagado</th><th class="n">Pendiente</th><th class="n">No conseguido</th></tr></thead><tbody>${Object.entries(prod).sort((a, b) => b[1].of - a[1].of).map(([k, p]) => `<tr><th>${esc(cfg.catalogo.find(x => x[0] === k)?.[1] || k)}</th><td class="n">${p.n}</td><td class="n">${eur(p.of)}</td><td class="n">${eur(p.ve)}</td><td class="n">${eur(p.pa)}</td><td class="n">${eur(p.pe)}</td><td class="n">${eur(p.no)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="vacio">Aún no hay ofertas registradas en este periodo.</p>'}</section>
      <section><h3>Compras por línea</h3>${barras(Object.entries(lineas).sort((a, b) => b[1] - a[1]).slice(0, 12), eur)}</section>
      <section><h3>Estado de las rutas en este ciclo</h3><div class="scroll"><table><thead><tr><th>Ruta</th><th>Comercial</th><th class="n">Hechos</th><th>Avance</th><th class="n">Seguimiento</th><th class="n">Reunión/cliente</th><th class="n">Fuera</th></tr></thead><tbody>${rutas.map(x => `<tr><th><button class="nombre" data-a="irruta" data-r="${esc(x.r.id)}">S${x.b.orden} · Día ${x.r.dia} · ${esc(x.r.zona)}</button></th><td>${nombreC(x.r.owner)}</td><td class="n">${x.hechos}/${x.total}</td><td><i class="prog"><u style="width:${x.pct * 100}%"></u></i></td><td class="n">${x.seg}</td><td class="n">${x.av}</td><td class="n">${x.fuera}</td></tr>`).join('')}</tbody></table></div></section>
      <section><h3>Clientes que llevan más de 3 meses sin comprar (${dormidos.length})</h3>${dormidos.sort((a, b) => b.ult.localeCompare(a.ult)).map(x => `<div class="fila"><div><button class="nombre" data-a="ficha" data-id="${esc(x.s.id)}">${esc(x.s.nombre)}</button><div class="gris">${nombreC(x.s.owner)} · última compra ${x.ult.split('-').reverse().join('/')}</div></div></div>`).join('') || '<p class="vacio">Ninguno.</p>'}</section>`;
  }

  /* ---------- ajustes ---------- */
  function zonasLibres() {
    const z = {};
    db.salones.filter(s => !s.owner && s.etiqueta === 'prospecto').forEach(s => { const k = (s.ficha && s.ficha.zona) || s.comarca || 'Sin zona'; z[k] = (z[k] || 0) + 1; });
    const filas = Object.entries(z).sort((a, b) => b[1] - a[1]);
    return filas.length ? `<div class="tabla-scroll" style="max-height:320px;overflow:auto"><table class="tabla"><tbody>${filas.map(([k, n]) => `<tr><td>${esc(k)}</td><td style="text-align:right">${n}</td></tr>`).join('')}</tbody></table></div>` : '<p class="gris">No quedan salones sin asignar.</p>';
  }
  function leerCSV(t) {
    t = t.replace(/^\uFEFF/, ''); const d = [',', ';', '\t'].map(c => [c, (t.split('\n')[0].split(c).length)]).sort((a, b) => b[1] - a[1])[0][0];
    const filas = []; let f = [], c = '', q = false;
    for (let i = 0; i < t.length; i++) { const x = t[i];
      if (q) { if (x === '"' && t[i + 1] === '"') { c += '"'; i++; } else if (x === '"') q = false; else c += x; }
      else if (x === '"') q = true; else if (x === d) { f.push(c); c = ''; } else if (x === '\n') { f.push(c.replace(/\r$/, '')); filas.push(f); f = []; c = ''; } else c += x; }
    if (c || f.length) { f.push(c); filas.push(f); }
    return filas.filter(r => r.some(x => x.trim()));
  }
  async function masSalones(file) {
    const norm = x => (x || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const filas = leerCSV(await file.text()); if (filas.length < 2) return aviso('El fichero está vacío', true);
    const cab = filas[0].map(norm), col = (...ns) => cab.findIndex(h => ns.some(n => h === n || h.startsWith(n)));
    const I = { nombre: col('nombre', 'salon', 'negocio'), dir: col('direccion'), mun: col('municipio', 'poblacion', 'localidad', 'ciudad'), prov: col('provincia'), com: col('comarca'), cp: col('cp', 'codigo postal'), tel: col('telefono', 'tel', 'movil'), email: col('email', 'correo'), ig: col('instagram usuario', 'instagram'), web: col('web', 'pagina'), barrio: col('barrio', 'zona') };
    if (I.nombre < 0) return aviso('No encuentro la columna «Nombre»', true);
    const t9 = x => (x || '').replace(/\D/g, '').slice(-9);
    const tel = new Set(db.salones.map(x => t9(x.telefono)).filter(x => x.length === 9)), nom = new Set(db.salones.map(x => norm(x.nombre) + '|' + norm(x.municipio)));
    const nuevos = []; let repetidos = 0;
    for (const r of filas.slice(1)) {
      const g = k => (I[k] >= 0 ? (r[I[k]] || '').trim() : '') || null, nombre = g('nombre'); if (!nombre) continue;
      let mun = g('mun'), dir = g('dir'); if (!mun && dir) mun = dir.split(',').slice(-1)[0].trim();
      const te = g('tel'), clave = norm(nombre) + '|' + norm(mun);
      if ((te && tel.has(t9(te))) || nom.has(clave)) { repetidos++; continue; }
      if (te) tel.add(t9(te)); nom.add(clave);
      const cp = g('cp') || (dir || '').match(/\b\d{5}\b/)?.[0] || null, zona = [g('com') || g('prov') || 'Sin zona', g('barrio') || (cp ? 'CP ' + cp : mun || 'sin distrito')].join(' · ');
      nuevos.push({ id: 'h-' + id(), owner: null, nombre, municipio: mun, barrio: g('barrio'), comarca: g('com'), provincia: g('prov'), cp, direccion: dir, telefono: te, email: g('email'), instagram: g('ig'), web: g('web'), tipo: null, servicios: null, maps: null, prio: null, trabajadores: null, ticket: null, pct_no_rent: null, coste_min: null, valoracion: null, resenas: null, lat: null, lng: null, etiqueta: 'prospecto', estado: 'pendiente', ficha: { aviso: 'Añadido desde una hoja: sin ficha completa todavía.', zona }, cliente: {}, notas: null, geo_ok: false });
    }
    if (nuevos.length) { db.salones.push(...nuevos); nuevos.forEach(x => db.byId.set(x.id, x)); await guardar({ salones: nuevos }); }
    $('#masinfo').textContent = `${nuevos.length} salones nuevos añadidos · ${repetidos} ya existían y se han saltado.`;
    aviso(`${nuevos.length} salones añadidos`);
  }
  const TRK_COL = { 'visitas realizadas conocidos': 'vc', 'visitas realizadas no conocidos': 'vn', 'visitas atendidas 5 min conocidos': 'ac', 'visitas atendidas 5 min no conocidos': 'an', 'reun agendadas conocidos': 'rac', 'reun agendadas no conocidos': 'ran', 'reun realizadas conocidos': 'rrc', 'reun realizadas no conocidos': 'rrn', 'pruebas agendadas': 'pa', 'pruebas realizadas': 'pr', 'primer pedido': 'pp', 'cierres arranques proyectos': 'ci', 'campanas presentadas': 'cp', 'campanas vendidas': 'cv', 'clientes activos': 'ca', 'pedidos tramitados': 'pe', 'importe pedidos': 'im', 'devoluciones': 'de' };
  async function cargarTracker(file) {
    const norm = x => (x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const filas = leerCSV(await file.text()), cab = filas[0].map(norm);
    const iF = cab.indexOf('fecha'), iC = cab.indexOf('comercial'), iA = cab.indexOf('actualizado');
    if (iF < 0 || iC < 0) return aviso('No es la pestaña Registros (faltan Fecha y Comercial)', true);
    const num = v => { const t = (v || '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'); return t === '' ? 0 : +t || 0; };
    const out = [];
    for (const r of filas.slice(1)) {
      const m = (r[iF] || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (!m) continue;
      const fecha = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, owner = norm(r[iC]);
      if (!owner) continue;
      const datos = {}; cab.forEach((h, i) => { const k = TRK_COL[h]; if (k) datos[k] = num(r[i]); });
      out.push({ id: `${owner}-${fecha}`, owner, fecha, datos, actualizado: (r[iA] || '').trim() || null });
    }
    if (!out.length) return aviso('No he encontrado filas con fecha', true);
    for (const o of out) { db.tracker = db.tracker.filter(x => x.id !== o.id); db.tracker.push(o); }
    await guardar({ tracker: out });
    $('#trkinfo').textContent = `${out.length} días cargados del tracker.`; aviso('Tracker actualizado');
  }
  function vAjustes() {
    const sin = db.salones.filter(s => !s.owner).length;
    const campo = (k, t, tipo = 'number') => `<label>${t}<input name="${k}" type="${tipo}" step="any" value="${esc(cfg[k])}" required></label>`;
    $('#main').innerHTML = `<section><h3>Reglas de ruta</h3><form id="fcfg"><div class="dos">${campo('inicio_ciclo', 'Primer lunes del ciclo', 'date')}${campo('semanas_ciclo', 'Semanas por ciclo')}</div>
        <div class="dos">${campo('nuevos_dia', 'Salones nuevos al día')}${campo('extras_dia', 'Máximo de extras y clientes')}</div>
        <div class="dos">${campo('dias_semana', 'Días de ruta por semana')}${campo('radio_km', 'Radio para salones sin asignar (km)')}</div>
        <div class="dos">${campo('dieta', 'Dieta por comida (€)')}${campo('eur_km', 'Coste por km (€)')}</div><div class="dos">${campo('eur_min', 'Precio mínimo por minuto de servicio (€)')}<span></span></div><button class="btn pri">Guardar</button></form></section>
      <section><h3>Orden de los bloques en el ciclo</h3>${comerciales().map(c => `<p><b>${nombreC(c)}</b></p>${bloquesDe(c).map(b => `<div class="fila"><div>Semana ${b.orden} · ${esc(b.nombre)}</div>${b.orden > 1 ? `<button class="btn mini" data-a="adelantar" data-id="${esc(b.id)}">↑</button>` : ''}</div>`).join('')}`).join('')}</section>
      <section><h3>Añadir más salones desde una hoja</h3><p class="gris">Para sumar salones a los que ya hay (por ejemplo los de un Google Sheet: Archivo → Descargar → CSV). No borra ni cambia nada: los que ya existen se saltan y los nuevos entran sin comercial, agrupados por zona. Columnas que entiende: Nombre, Dirección, Municipio, Provincia, Comarca, CP, Teléfono, Email, Instagram, Web.</p>
        <label class="btn">Elegir CSV<input type="file" accept=".csv,.tsv,.txt" id="fmas" hidden></label><p class="gris" id="masinfo"></p></section>
      <section><h3>Actualizar el tracker</h3><p class="gris">Descarga la pestaña <b>Registros</b> del Google Sheet como CSV (Archivo → Descargar → CSV) y cárgala aquí. Sustituye los días que ya estaban y añade los nuevos. Las cifras salen en el panel de dirección.</p>
        <label class="btn">Elegir CSV de Registros<input type="file" accept=".csv" id="ftrk" hidden></label><p class="gris" id="trkinfo"></p></section>
      <section><h3>Salones sin comercial (${sin})</h3><p class="gris">Son los salones por asignar (Castellón, Alicante, Ribera…) y los clientes que solo ve dirección. Un salón por asignar entra solo en una ruta si queda a menos de ${cfg.radio_km || 10} km de sus salones.</p><button class="btn" data-a="sinasignar">Ver y asignar</button></section>
      <section><h3>Kilómetros y ubicación</h3><p class="gris">Localiza los salones con OpenStreetMap y calcula los km por carretera de cada ruta (unos 1,1 s por salón; se puede dejar a medias y seguir). Los salones sin asignar se localizan para aplicar la regla de los ${cfg.radio_km || 10} km.</p>
        <div class="acciones"><button class="btn" data-a="kmrutas">Calcular km de todas las rutas</button><button class="btn" data-a="localizarlibres">Localizar salones sin asignar</button></div><p class="gris" id="kminfo"></p></section>
      <section class="caja"><h3>Salones sin asignar por zona</h3>${zonasLibres()}</section>
      <section><h3>Copia de seguridad</h3><button class="btn" data-a="exportar">Descargar todo (JSON)</button></section>`;
    $('#ftrk').onchange = e => { const f = e.target.files[0]; e.target.value = ''; f && cargarTracker(f).catch(x => aviso('No se ha podido leer: ' + x.message, true)); };
    $('#fmas').onchange = e => { const f = e.target.files[0]; e.target.value = ''; f && masSalones(f).catch(x => aviso('No se ha podido leer: ' + x.message, true)); };
    $('#fcfg').onsubmit = async ev => {
      ev.preventDefault();
      for (const [k, v] of new FormData(ev.target)) cfg[k] = k === 'inicio_ciclo' ? v : +v;
      await guardar({ config: [{ id: 1, data: cfg }] }); aviso('Reglas guardadas');
    };
  }
  async function adelantar(bid) {
    const b = db.bloques.find(x => x.id === bid), otro = db.bloques.find(x => x.owner === b.owner && x.orden === b.orden - 1);
    [b.orden, otro.orden] = [otro.orden, b.orden];
    await guardar({ bloques: [b, otro] }); pintar();
  }
  function exportar() {
    const copia = { ...db }; delete copia.byId;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(copia)], { type: 'application/json' }));
    a.download = `muttto-crm-copia-${hoy()}.json`; a.click(); URL.revokeObjectURL(a.href);
  }

  /* ---------- eventos ---------- */
  const acciones = {
    cerrar,
    soy: b => { Store.entrarComo({ rol: b.dataset.rol, comercial: b.dataset.c || null }); arrancar(); },
    salir: async () => { await Store.salir(); location.replace(location.pathname); },
    vista: b => { ui.vista = b.dataset.v; ui.pag = 1; pintar(); window.scrollTo(0, 0); },
    dia: b => { ui.dia = +b.dataset.d; ui.col = 'porvisitar'; pintar(); },
    col: b => { ui.col = b.dataset.k; pintar(); },
    ficha: b => ficha(b.dataset.id),
    visita: b => modalVisita(b.dataset.id),
    quitar: b => quitar(b.dataset.id),
    subir: b => mover(b.dataset.id, -1),
    bajar: b => mover(b.dataset.id, 1),
    anadir: modalAnadir,
    meter: b => meterEnRuta(b.dataset.id),
    jornada: modalJornada,
    maps: () => {
      const c = L.ciclo(hoy(), cfg);
      let s = entradas(rutaActual()).filter(e => e.activo && L.columna(db, e, c.desde, c.hasta) === 'porvisitar').map(e => db.byId.get(e.salon_id));
      if (!s.length) s = paradas();
      if (!s.length) return aviso('No hay paradas en esta ruta', true);
      const urls = L.enlacesMaps(s);
      modal(`<h2>Recorrido en Google Maps</h2>${urls.map((u, i) => `<p><a class="btn pri grande" target="_blank" rel="noopener" href="${esc(u)}">Abrir recorrido${urls.length > 1 ? ' ' + (i + 1) : ''}</a></p>`).join('')}<ol>${s.map(x => `<li>${esc(x.nombre)}</li>`).join('')}</ol>`);
    },
    mas: () => { ui.pag++; ui.relista(); },
    repartir,
    delof: async b => {
      const o = db.ofertas.find(x => x.id === b.dataset.id), sid = o && o.salon_id;
      if (await borrarOferta(b.dataset.id)) { if (ui.vista === 'comerciales') vComerciales(); else if ($('#modal').open && sid) ficha(sid); else pintar(); }
    },
    vercobros: () => { ui.vcom = ''; ui.fof = 'cobrar'; ui.vista = 'comerciales'; pintar(); },
    irruta: b => { const r = db.rutas.find(x => x.id === b.dataset.r); ui.comercial = r.owner; ui.semana = (db.bloques.find(x => x.id === r.bloque) || { orden: 1 }).orden; ui.dia = r.dia; ui.vista = 'ruta'; pintar(); },
    adelantar: b => adelantar(b.dataset.id),
    kmrutas: async b => {
      b.disabled = true; const info = t => $('#kminfo').textContent = t; const saltadas = [];
      try {
        for (const [i, r] of db.rutas.filter(r => r.km_plan == null).entries()) {
          const sl = entradas(r).filter(e => e.activo).map(e => db.byId.get(e.salon_id)).filter(x => x && (x.direccion || x.municipio));
          if (sl.length < 2) continue;
          info(`Ruta ${numRuta(r)} de ${nombreC(r.owner)}…`);
          try {
            const k = await calcularKm(sl, t => info(`Ruta ${numRuta(r)} de ${nombreC(r.owner)} · ${t}`), false);
            r.km_plan = k.km; await guardar({ rutas: [r] });
          } catch (e) { saltadas.push(`${numRuta(r)} de ${nombreC(r.owner)}`); }
        }
        info('Hecho. Los km previstos ya aparecen en cada ruta.' + (saltadas.length ? ` Sin calcular (faltan direcciones): ruta ${saltadas.join(', ')}.` : ''));
      } catch (e) { info('Se ha parado: ' + e.message + '. Vuelve a pulsar para seguir donde se quedó.'); }
      b.disabled = false;
    },
    localizarlibres: async b => {
      b.disabled = true; const info = t => $('#kminfo').textContent = t;
      try { const n = await localizar(db.salones.filter(x => !x.owner && x.etiqueta === 'prospecto'), info); info(`Hecho.${n ? ' ' + n + ' direcciones no se encontraron.' : ''}`); }
      catch (e) { info('Se ha parado: ' + e.message); }
      b.disabled = false;
    },
    sinasignar: () => { ui.vista = 'salones'; ui.fOwn = '-'; ui.q = ui.fEtq = ui.fEst = ''; pintar(); },
    exportar
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && acciones[b.dataset.a]) acciones[b.dataset.a](b); });
  document.addEventListener('change', e => {
    const k = e.target.dataset.c;
    if (!k) return;
    ui[k] = ['semana'].includes(k) ? +e.target.value : e.target.value; ui.pag = 1;
    if (k === 'semana' || k === 'comercial') { ui.col = 'porvisitar'; }
    pintar();
  });
  window.addEventListener('hashchange', () => { const v = yo && db && pedida(); if (v && v !== ui.vista) { cerrar(); ui.vista = v; pintar(); } });
  arrancar();
})();
