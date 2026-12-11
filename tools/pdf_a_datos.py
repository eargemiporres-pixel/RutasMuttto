#!/usr/bin/env python3
"""Convierte los PDF de rutas de muttto en datos-muttto.json (formato de js/seed.js).

Uso:  python3 tools/pdf_a_datos.py CARPETA_CON_PDF [salida.json] [clientes.json]
Necesita `pdftotext` (poppler). Los PDF y el JSON de salida NO se suben al repositorio (es público).
  - Rutas cíclicas de Jose y Emilio -> salones asignados + rutas + banquillos.
  - Castellón y Alicante -> salones SIN comercial y sin ruta (recámara).
"""
import re, json, sys, statistics, hashlib, unicodedata, subprocess, os, tempfile

PDFS = sys.argv[1] if len(sys.argv) > 1 else '.'
SALIDA = sys.argv[2] if len(sys.argv) > 2 else 'datos-muttto.json'
D = tempfile.mkdtemp() + '/'
# (parte del nombre del PDF, [(marca del bloque dentro del PDF o None, prefijo de id, comercial, provincia)])
FUENTES = [
    ('Ruta_ciclica_Jose', [(None, 'j', 'jose', 'Valencia')]),
    ('Valencia_sur', [(None, 'js', 'jose', 'Valencia')]),
    ('Ruta_ciclica_Emilio', [(None, 'e', 'emilio', 'Valencia')]),
    ('Valencia_norte', [(None, 'en', 'emilio', 'Valencia')]),
    ('sin_asignar', [('Castellón y Vila-real', 'cs', None, 'Castellón'), ('Ribera, Safor y Costera', 'ri', None, 'Valencia'),
                     ('Alicante norte', 'an', None, 'Alicante'), ('Alicante sur', 'as', None, 'Alicante')]),
]
ORDEN = {'jose': ['j', 'js'], 'emilio': ['e', 'en']}   # orden de las rutas de cada comercial
def _txt(clave):
    pdf = next(f for f in sorted(os.listdir(PDFS)) if clave in f and f.endswith('.pdf'))
    out = D + clave + '.txt'
    subprocess.run(['pdftotext', '-layout', os.path.join(PDFS, pdf), out], check=True)
    return open(out, encoding='utf-8').read()
HDR = re.compile(r'D Í A\s+(\d)\s*·\s*([\d\s]+:[\d\s]+)\s*·\s*V I S I TA\s+(\d)\s+D E\s+\d+\s*·\s*N º\s*(\d(?: ?\d)*)')
LABELS = {'DIRECCIÓN', 'TELÉFONO', 'INSTAGRAM', 'WEB', 'HORARIO', 'VALORACIÓN'}

def num(t):
    try: return float(str(t).replace('.', '').replace(',', '.'))
    except Exception: return None

def slug(t):
    t = unicodedata.normalize('NFD', t.lower())
    return re.sub(r'[^a-z0-9]+', '-', ''.join(c for c in t if unicodedata.category(c) != 'Mn')).strip('-')

def cp_de(dir_):
    m = re.findall(r'\b(\d{5})\b', dir_ or '')
    return m[-1] if m else None

def columnas(bloque, a, b):
    """Dos columnas con etiqueta (a | b): devuelve (izq, der) uniendo líneas que se parten."""
    for i, l in enumerate(bloque):
        if l.strip().startswith(a) and b in l:
            col = l.index(b)
            izq, der = [], []
            for l2 in bloque[i + 1:]:
                if not l2.strip() or re.match(r'^(DIRECCIÓN|INSTAGRAM|HORARIO|EQUIPO|MARCAS)', l2.strip()): break
                izq.append(l2[:col].strip()); der.append(l2[col:].strip())
            return ' '.join(x for x in izq if x), ' '.join(x for x in der if x)
    return '', ''

def completo(bloque, etiqueta):
    for i, l in enumerate(bloque):
        if l.strip().startswith(etiqueta):
            out = []
            for l2 in bloque[i + 1:]:
                if not l2.strip() or re.match(r'^(MARCAS|EQUIPO|[—\d])', l2.strip()) and out: break
                if not l2.strip(): break
                out.append(l2.strip())
            return l.strip(), ' '.join(out)
    return '', ''

def parse_ficha(txt):
    L = txt.split('\n')
    # nombre y prioridad
    i = next((k for k, l in enumerate(L) if re.match(r'^\s*[A-F]\s{2,}\S', l) or re.match(r'^\s{0,4}[A-F]\s+\S', l.strip() and l)), None)
    if i is not None:
        m = re.match(r'^\s*([A-F])\s+(.+)$', L[i])
        prio, nombre = m.group(1), m.group(2).strip()
    else:   # ficha sin línea de nombre en el PDF: se deduce de la reserva online o del Instagram y se avisa
        j = next(k for k, l in enumerate(L) if l.strip().startswith('DIRECCIÓN')) - 1
        while j > 0 and not L[j].strip(): j -= 1
        i = j - 1
        url = re.search(r'https?://\S+?/\d+_([a-z0-9-]+?)_', txt) or re.search(r'establecimiento/([a-z0-9-]+)', txt)
        ig = re.search(r'@([\w.]+)', txt)
        nombre = (url.group(1).replace('-', ' ').title() if url else ig.group(1).replace('_', ' ').title() if ig else 'Salón sin nombre')
        prio = 'D'
    sub = L[i + 1].strip()
    cliente = False
    if 'YA ES CLIENTE' in nombre:
        cliente = True; nombre = nombre.replace('YA ES CLIENTE', '').strip()
    zona = sub.split('·')[0].strip(); motivo = sub[len(zona):].strip(' ·')
    sustituto = '(sustituto)' in sub
    motivo = motivo.replace('(sustituto)', '').strip()
    bl = L[i + 2:]
    direccion, tel = columnas(bl, 'DIRECCIÓN', 'TELÉFONO')
    insta, web = columnas(bl, 'INSTAGRAM', 'WEB')
    horario, valor = columnas(bl, 'HORARIO', 'VALORACIÓN')
    eq_l, equipo = completo(bl, 'EQUIPO')
    _, marcas = completo(bl, 'MARCAS')
    me = re.search(r'EQUIPO \((\d+)', eq_l)
    trabajadores = int(me.group(1)) if me else None
    # KPIs: ticket, x de y, n servicios
    ticket = None; pct = None; nserv = None
    for k, l in enumerate(bl):
        mk = re.match(r'^\s*(—|[\d.,]+\s*€?)\s{3,}(\d+) de (\d+)\s{3,}(\d+)\s*$', l)
        if mk:
            ticket = num(mk.group(1).replace('€', '').strip()) if mk.group(1) != '—' else None
            a, b = int(mk.group(2)), int(mk.group(3)); pct = round(100 * a / b) if b else None
            nserv = int(mk.group(4)); break
        mk = re.match(r'^\s*(—|[\d.,]+\s*€?)\s{3,}—\s{3,}(\d+)\s*$', l)
        if mk:
            ticket = num(mk.group(1).replace('€', '').strip()) if mk.group(1) != '—' else None
            nserv = int(mk.group(2)); break
    aviso = ' '.join(l.strip()[1:].strip() if l.strip().startswith('⚠') else l.strip() for l in bl if l.strip().startswith('⚠'))
    # carta
    carta = []; cat = ''; en = False
    for l in bl:
        s = l.strip()
        if re.match(r'^Servicio\s+Precio\s+Tiempo', s): en = True; continue
        if not en: continue
        if s.startswith('Otros servicios') or s.startswith('Para el marco') or s.startswith('Fuente:'): break
        if not s: continue
        if re.match(r'^[A-ZÁÉÍÓÚÑ ]{3,}$', s): cat = s.title(); continue
        p = re.split(r'\s{2,}', s)
        if len(p) >= 2 and re.search(r'\d', p[1]) or (len(p) >= 2 and p[1].lower().startswith('desde')):
            nombre_s = p[0]; precio = p[1]; tiempo = p[2] if len(p) > 2 else '—'; em = p[3] if len(p) > 3 else '—'
            if len(p) == 3 and re.match(r'^[\d.,]+$', p[2]) is None and re.match(r'^[\d.,]+$', p[1]) is None: pass
            if len(p) == 3 and re.match(r'^\d+,\d+$', p[2]):  # sin tiempo, con €/min
                tiempo, em = '—', p[2]
            carta.append([cat, nombre_s, precio, tiempo, em])
    frase = ''
    for k, l in enumerate(bl):
        if l.strip().startswith('Para el marco'):
            out = [re.sub(r'^Para el marco del guion\s*·\s*', '', l.strip())]
            for l2 in bl[k + 1:]:
                if not l2.strip() or l2.strip().startswith('Fuente'): break
                out.append(l2.strip())
            frase = ' '.join(out); break
    fuente = next((re.search(r'Fuente:\s*(\S+)', l).group(1) for l in bl if 'Fuente:' in l), None)
    em = [num(c[4]) for c in carta if num(c[4]) is not None]
    mv = re.search(r'(\d[.,]\d)\s*(?:y|;)?\s*(\d+)\s*(?:reseñas|opiniones)\s*(?:en Google)?', valor or '')
    google = re.search(r'(\d[.,]\d)\s*y\s*(\d+)\s*reseñas en Google', valor or '')
    g = google or mv
    return dict(prio=prio, nombre=nombre, zona=zona, motivo=motivo, sustituto=sustituto, cliente=cliente,
        direccion=direccion, telefono=tel if tel not in ('—', '') else None, instagram=insta if insta not in ('—', '') else None,
        web=web if web not in ('—', '') else None, horario=horario, valor=valor, equipo=equipo, marcas=marcas,
        trabajadores=trabajadores, ticket=ticket, pct=pct, aviso=aviso, carta=carta, frase=frase, fuente=fuente,
        coste_min=round(statistics.median(em), 2) if em else None,
        valoracion=float(g.group(1).replace(',', '.')) if g else None, resenas=int(g.group(2)) if g else None, nserv=nserv)

def parse_dias(txt, pref):
    """Zonas de cada día y banquillo."""
    dias = {}
    for m in re.finditer(r'^\f?Día (\d) · ((?:(?!Día \d)[^\n])+(?:\n(?!\d+ visitas)[^\n]+){0,3})\n(\d+) visitas', txt, re.M):
        dias[int(m.group(1))] = dict(zona=re.sub(r'\s+', ' ', m.group(2)).strip(), banquillo=[])
    # hojas de ruta
    for m in re.finditer(r'Banquillo del día.*?\n(.*?)\n\s*Ruta de \w+ · Día (\d) · hoja de ruta', txt, re.S):
        d = int(m.group(2)); cuerpo = m.group(1).split('\n')
        # saltar cabecera
        k = 0
        while k < len(cuerpo) and 'Salón y dirección' not in cuerpo[k]: k += 1
        filas = [l for l in cuerpo[k + 1:] if l.strip()]
        for j in range(0, len(filas) - 2, 3):
            n, t, a = filas[j].strip(), filas[j + 1], filas[j + 2].strip()
            tel = re.split(r'\s{3,}', t.strip())
            g = re.search(r'([\d,]+)\s*·\s*(\d+)\s*reseñas', t)
            dias[d]['banquillo'].append(dict(nombre=n, telefono=tel[0] if tel[0] != '—' else None, direccion=a,
                valoracion=float(g.group(1).replace(',', '.')) if g else None, resenas=int(g.group(2)) if g else None))
    return dias


# ---------- clientes ----------
# Los clientes NO van en el repositorio (es público). Se leen de un fichero local `clientes.json` (carpeta de los PDF o 3.er argumento):
#   {"propios": [[buscar, comercial, etiqueta, direccion, municipio, producto|null], ...],   clientes de Jose/Emilio: aparecen en su ruta
#    "otros": ["nombre", ...],                                                               resto de clientes: solo los ve dirección
#    "mostrar": {"buscar": "nombre completo"}}
CLIENTES_JSON = sys.argv[3] if len(sys.argv) > 3 else os.path.join(PDFS, 'clientes.json')
try:
    _c = json.load(open(CLIENTES_JSON, encoding='utf-8'))
except FileNotFoundError:
    print('AVISO: no hay clientes.json; no se marcarán clientes.', file=sys.stderr); _c = {}
PROPIOS = [tuple(x) for x in _c.get('propios', [])]
OTROS = _c.get('otros', [])
MOSTRAR = _c.get('mostrar', {})
STOP = {'de', 'la', 'el', 'by', 'y', 'hair', 'salon', 'peluqueria', 'peluquerias', 'estilistas', 'estudio', 'beauty', 'the', 'del', 'las', 'los', 'studio', 'centro'}
def toks(t):
    return [w for w in re.sub(r'[^a-z0-9 ]+', ' ', slug(t).replace('-', ' ')).split() if w not in STOP and len(w) > 1]
def coincide(cliente, salon):
    a, b = toks(cliente), toks(salon['nombre'])
    return bool(a) and all(w in b for w in a)

def procesar(txt, pref, owner, prov):
    dias = parse_dias(txt, pref)
    fichas = {}
    for k, m in enumerate(list(HDR.finditer(txt))):
        pass
    ms = list(HDR.finditer(txt))
    for k, m in enumerate(ms):
        dia, visita, nid = int(m.group(1)), int(m.group(3)), m.group(4).replace(' ', '')
        if (dia, visita) in fichas: continue
        fin = ms[k + 1].start() if k + 1 < len(ms) else len(txt)
        seg = txt[m.end():fin]
        es_cli = 'YA ES CLIENTE DE MUTTTO' in seg
        seg = seg.split('HOJA DE ANÁLISIS')[0]
        try:
            f = parse_ficha(seg); f['cliente'] = f['cliente'] or es_cli
        except Exception as e:
            print('ERROR ficha', pref, dia, visita, nid, e, file=sys.stderr); continue
        fichas[(dia, visita)] = (nid, f)
    salones, por_dia = [], {}
    for (dia, visita), (nid, f) in sorted(fichas.items()):
        sid = f'{pref}{nid}'
        por_dia.setdefault(dia, []).append(sid)
        ficha = {'horario': f['horario'], 'valoracion': f['valor'], 'equipo': f['equipo'], 'marcas': f['marcas'], 'frase': f['frase'],
                 'aviso': f['aviso'], 'carta': f['carta'], 'motivo': f['motivo'], 'fuente': f['fuente'], 'zona_ruta': f['zona']}
        ficha = {k: v for k, v in ficha.items() if v not in ('', None, [], False)}
        salones.append(dict(id=sid, owner=owner, nombre=f['nombre'], municipio=f['zona'], direccion=f['direccion'], cp=cp_de(f['direccion']),
            provincia=prov, telefono=f['telefono'], instagram=f['instagram'], web=f['web'], prio=f['prio'], trabajadores=f['trabajadores'],
            ticket=f['ticket'], pct_no_rent=f['pct'], coste_min=f['coste_min'], valoracion=f['valoracion'], resenas=f['resenas'],
            etiqueta='cliente_activo' if f['cliente'] else 'prospecto', estado='cliente' if f['cliente'] else 'pendiente',
            ficha=ficha, cliente={}, notas=None, geo_ok=False, maps=None, tipo=None, servicios=None))
    rutas = []
    for d in sorted(dias):
        ban = []
        if owner:
            for b in dias[d]['banquillo']:
                sid = f'{pref}b-' + hashlib.md5((b['nombre'] + b['direccion']).encode()).hexdigest()[:6]
                ban.append(sid)
                salones.append(dict(id=sid, owner=owner, nombre=b['nombre'], municipio=dias[d]['zona'].split('·')[0].strip(), direccion=b['direccion'],
                    cp=cp_de(b['direccion']), provincia=prov, telefono=b['telefono'], prio='D', valoracion=b['valoracion'], resenas=b['resenas'],
                    etiqueta='prospecto', estado='pendiente', ficha={'aviso': 'Del banquillo del día: sin ficha completa todavía.'}, cliente={}, geo_ok=False,
                    instagram=None, web=None, trabajadores=None, ticket=None, pct_no_rent=None, coste_min=None, maps=None, tipo=None, servicios=None, notas=None))
        rutas.append(dict(zona=dias[d]['zona'], ids=por_dia.get(d, []), banquillo=ban))
    return salones, rutas

def main():
    salones, rutas_por = [], {}
    for clave, bloques in FUENTES:
        txt = _txt(clave)
        if len(bloques) == 1 and bloques[0][0] is None:
            partes = [(bloques[0], txt)]
        else:
            idx = [(txt.index('Ruta sin asignar · ' + b[0]), b) for b in bloques]
            idx.sort(key=lambda x: x[0])
            partes = [(b, txt[p:(idx[i + 1][0] if i + 1 < len(idx) else len(txt))]) for i, (p, b) in enumerate(idx)]
        for (marca, pref, owner, prov), t in partes:
            s, r = procesar(t, pref, owner, prov)
            salones += s
            if owner: rutas_por.setdefault(owner, {})[pref] = r
            print(pref, owner, len(s), 'salones', len(r), 'días')
    # duplicados entre listas (mismo nombre y misma calle): se queda el asignado
    def clave(s): return slug(s['nombre'])[:25] + '|' + slug(s['direccion'] or '')[:18]
    vistos, quitar = {}, set()
    for s in sorted(salones, key=lambda s: (s['owner'] is None, s['id'])):
        k = clave(s)
        if k in vistos: quitar.add(s['id'])
        else: vistos[k] = s['id']
    print('duplicados descartados:', len(quitar))
    salones = [s for s in salones if s['id'] not in quitar]
    por_id = {s['id']: s for s in salones}
    ofertas = []
    # clientes propios de Jose y Emilio
    for nombre, owner, etq, direccion, muni, prod in PROPIOS:
        cand = [s for s in salones if coincide(nombre, s)]
        if cand:
            s = cand[0]; print('cliente propio encontrado:', nombre, '->', s['id'], s['nombre'], s['owner'])
        else:
            s = dict(id='cl-' + slug(nombre), nombre=MOSTRAR.get(nombre, nombre.title()), municipio=muni, direccion=direccion, cp=cp_de(direccion), provincia='Valencia', ficha={}, cliente={}, geo_ok=False,
                     prio=None, telefono=None, instagram=None, web=None, trabajadores=None, ticket=None, pct_no_rent=None, coste_min=None, valoracion=None, resenas=None, notas=None, maps=None, tipo=None, servicios=None)
            salones.append(s); por_id[s['id']] = s; print('cliente propio creado:', nombre)
        s.update(owner=owner, etiqueta=etq, estado='cliente')
        if prod: ofertas.append(dict(id='of-' + s['id'], salon_id=s['id'], owner=owner, producto=prod, estado='vendido', importe=0, fecha='2026-12-01', nota='Campaña de color comprada'))
    # resto de clientes: solo dirección
    for nombre in OTROS:
        cand = [s for s in salones if coincide(nombre, s) and s['id'] not in {p for p in []}]
        if cand:
            for s in cand[:1]:
                print('cliente (solo dirección):', nombre, '->', s['id'], s['nombre'])
                s.update(owner=None, etiqueta='cliente_activo', estado='cliente')
        else:
            salones.append(dict(id='cl-' + slug(nombre), owner=None, nombre=nombre.title(), municipio=None, direccion=None, cp=None, provincia='Valencia',
                etiqueta='cliente_activo', estado='cliente', ficha={}, cliente={}, geo_ok=False, prio=None, telefono=None, instagram=None, web=None,
                trabajadores=None, ticket=None, pct_no_rent=None, coste_min=None, valoracion=None, resenas=None, notas='Cliente activo (sin dirección en las listas).', maps=None, tipo=None, servicios=None))
    por_id = {s['id']: s for s in salones}
    # rutas: 20 por comercial = 4 semanas x 5 días; salen de las rutas de las listas en orden
    bloques, rutas = [], []
    for owner, orden in ORDEN.items():
        dias = [d for pref in orden for d in rutas_por[owner].get(pref, [])]
        usados = set()
        for n in range(1, 21):
            sem, dia = (n - 1) // 5 + 1, (n - 1) % 5 + 1
            if dia == 1:
                bloques.append(dict(id=f'{owner[0]}-s{sem}', owner=owner, nombre='', orden=sem))
            d = dias[n - 1] if n <= len(dias) else dict(zona='Por completar', ids=[], banquillo=[])
            ids = [i for i in d['ids'] if i in por_id and por_id[i]['owner'] == owner and i not in usados]
            usados.update(ids)
            ban = [i for i in d['banquillo'] if i in por_id and por_id[i]['owner'] == owner and i not in usados]
            rutas.append(dict(id=f'{owner[0]}-r{n}', bloque=f'{owner[0]}-s{sem}', owner=owner, dia=dia, zona=d['zona'], ids=ids, banquillo=ban, km_plan=None))
    for b in bloques:
        b['nombre'] = ' / '.join(r['zona'] for r in rutas if r['bloque'] == b['id'] and r['zona'] != 'Por completar') or 'Por completar'
    cfg = dict(inicio_ciclo='2026-12-14', semanas_ciclo=4, dias_semana=5, nuevos_dia=6, extras_dia=4, radio_km=10, dieta=15, eur_km=0.26, eur_min=0.85,
               catalogo=[['viaje_estilista', 'Viaje del Estilista'], ['campana_tecna', 'Campaña Tecna'], ['pedido_tecna', 'Pedido Tecna'], ['mesauda', 'Mobiliario Mesauda'],
                         ['formacion_italia', 'Formación en Italia'], ['formacion_muttto', 'Formación interna muttto (Luis)'], ['formacion_yukiro', 'Formación Yukiro'],
                         ['prueba_color', 'Prueba de color Tecna']])
    from collections import Counter
    ids = [s['id'] for s in salones]; assert len(ids) == len(set(ids)), [k for k, v in Counter(ids).items() if v > 1][:10]
    json.dump(dict(config=cfg, bloques=bloques, salones=salones, rutas=rutas, compras=[], ofertas=ofertas), open(SALIDA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(len(salones), 'salones;', Counter(s['owner'] for s in salones), '; rutas con salones:', Counter(r['owner'] for r in rutas if r['ids']))

main()
