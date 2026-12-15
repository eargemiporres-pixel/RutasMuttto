/* Persistencia. Dos modos con la misma interfaz:
   - nube: Supabase; los permisos los impone la base de datos.
   - prueba: IndexedDB de este dispositivo (sin separación real entre personas). */
(function () {
  const TABLAS = ['config', 'bloques', 'salones', 'rutas', 'ruta_salones', 'visitas', 'ofertas', 'compras', 'jornadas', 'tracker'];
  const cfg = window.MUTTTO_CONFIG || {};
  const nube = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);

  /* ---------- modo prueba ---------- */
  const idb = {
    open() {
      return new Promise((ok, ko) => {
        const r = indexedDB.open('muttto-crm', 2);
        r.onupgradeneeded = () => TABLAS.forEach(t => { if (!r.result.objectStoreNames.contains(t)) r.result.createObjectStore(t, { keyPath: 'id' }); });
        r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
      });
    },
    async tx(tabla, modo, fn) {
      const db = await (this._db ||= this.open());
      return new Promise((ok, ko) => {
        const t = db.transaction(tabla, modo), out = fn(t.objectStore(tabla));
        t.oncomplete = () => ok(out && out.result); t.onerror = () => ko(t.error);
      });
    }
  };
  const local = {
    nube: false,
    async sesion() { const q = localStorage.getItem('muttto-quien'); return q ? JSON.parse(q) : null; },
    entrarComo(u) { localStorage.setItem('muttto-quien', JSON.stringify(u)); },
    async salir() { localStorage.removeItem('muttto-quien'); },
    async cargar() {
      const db = {};
      for (const t of TABLAS) db[t] = await idb.tx(t, 'readonly', s => s.getAll());
      return db;
    },
    async guardar(tabla, filas) { await idb.tx(tabla, 'readwrite', s => { filas.forEach(f => s.put(f)); }); },
    async borrar(tabla, ids) { await idb.tx(tabla, 'readwrite', s => { ids.forEach(i => s.delete(i)); }); },
    async importar(db, progreso) {
      for (const t of TABLAS) {
        await idb.tx(t, 'readwrite', s => { s.clear(); (db[t] || []).forEach(f => s.put(f)); });
        progreso && progreso(t);
      }
    }
  };

  /* ---------- modo nube ---------- */
  let sb;
  const cliente = () => sb ||= window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const chk = r => { if (r.error) throw new Error(r.error.message); return r.data; };
  const remoto = {
    nube: true,
    async sesion() {
      const { data } = await cliente().auth.getSession();
      if (!data.session) return null;
      const p = chk(await cliente().from('profiles').select('*').eq('id', data.session.user.id).maybeSingle());
      return p ? { rol: p.rol, comercial: p.comercial, nombre: p.nombre || data.session.user.email } : { rol: 'sin_alta', nombre: data.session.user.email };
    },
    async entrar(email, password) { chk(await cliente().auth.signInWithPassword({ email, password })); },
    async salir() { await cliente().auth.signOut(); },
    async cargar() {
      const db = {};
      await Promise.all(TABLAS.map(async t => {
        const filas = [];
        for (let i = 0; ; i += 1000) {
          const r = await cliente().from(t).select('*').order('id').range(i, i + 999);
          if (r.error && t === 'tracker') break;   // la tabla del tracker puede no existir todavía: la app abre igualmente
          const lote = chk(r);
          filas.push(...lote);
          if (lote.length < 1000) break;
        }
        db[t] = filas;
      }));
      return db;
    },
    async guardar(tabla, filas) {
      for (let i = 0; i < filas.length; i += 500) chk(await cliente().from(tabla).upsert(filas.slice(i, i + 500)));
    },
    async borrar(tabla, ids) { chk(await cliente().from(tabla).delete().in('id', ids)); },
    /* La importación inicial NO pisa el trabajo ya registrado: solo añade lo que falta. */
    async importar(db, progreso) {
      for (const t of TABLAS) {
        const filas = db[t] || [];
        for (let i = 0; i < filas.length; i += 200) {
          let r = null;
          for (let intento = 0; intento < 3; intento++) {   // un corte de red no debe tirar toda la carga
            r = await cliente().from(t).upsert(filas.slice(i, i + 200), { onConflict: 'id', ignoreDuplicates: true });
            if (!r.error) break;
            await new Promise(ok => setTimeout(ok, 1500 * (intento + 1)));
          }
          if (r.error) throw new Error(`Error cargando «${t}» (fila ${i}): ${r.error.message}`);
          progreso && progreso(`${t}: ${Math.min(i + 200, filas.length)} de ${filas.length}`);
        }
      }
    }
  };

  window.Store = nube ? remoto : local;
})();
