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


# ---------- listado general de salones (CSV) ----------
GRANDES = {'valencia', 'alicante', 'castellon de la plana', 'elche', 'torrevieja', 'benidorm', 'gandia', 'elda'}   # ciudades que se reparten por distrito / código postal
COMARCAS = {  # nombres de zona unificados
    'Baix Segura / La Vega Baja': 'Vega Baja', 'Vega Baja': 'Vega Baja', 'Vinalopó Mitjà / El Vinalopó Medio': 'Vinalopó Mitjà (Elda · Petrer)',
    'Vinalopó Mitjà': 'Vinalopó Mitjà (Elda · Petrer)', "l'Alt Vinalopó / El Alto Vinalopó": 'Alt Vinalopó (Villena · Caudete)', 'Alt Vinalopó': 'Alt Vinalopó (Villena · Caudete)',
    "l'Alacantí": "l'Alacantí (Alicante · Sant Joan)", 'Marina Alta': 'Marina Alta (Dénia · Jávea)', 'Marina Baixa': 'Marina Baixa (Benidorm · La Vila)', 'Baix Vinalopó': 'Baix Vinalopó (Elche · Crevillent)',
    "l'Alcoià": "l'Alcoià (Alcoy · Ibi)", 'Comtat': 'El Comtat', 'Safor': 'La Safor (Gandia · Oliva)', 'La Safor': 'La Safor (Gandia · Oliva)', 'Plana Alta': 'Plana Alta (Castellón · Benicàssim)',
    'Plana Baixa': 'Plana Baixa (Vila-real · Burriana)', 'Baix Maestrat': 'Baix Maestrat (Vinaròs · Benicarló)', "l'Alt Palància": 'Alt Palància (Segorbe)', "l'Alcalatén": 'Alcalatén', 'Ports': 'Els Ports',
    'Ribera Alta': 'Ribera Alta (Alzira · Carcaixent)', 'Ribera Baixa': 'Ribera Baixa (Sueca · Cullera)', 'Costera': 'La Costera (Xàtiva)', "Vall d'Albaida": "Vall d'Albaida (Ontinyent)",
    'Camp de Morvedre': 'Camp de Morvedre (Sagunt)', 'Camp de Túria': 'Camp de Túria (Llíria · Riba-roja)', "l'Horta Nord": 'Horta Nord', "l'Horta Sud": 'Horta Sud', "l'Horta Oest": 'Horta Oest',
    'Plana de Utiel-Requena': 'Utiel-Requena', 'Hoya de Buñol': 'Hoya de Buñol', 'Serranía': 'Serranía', 'Canal de Navarrés': 'Canal de Navarrés', 'Valle de Cofrentes-Ayora': 'Cofrentes-Ayora'}
def fnum(t):
    t = str(t or '').strip().replace(',', '.')
    try: return float(t)
    except Exception: return None
def mun_norm(m):
    m = re.sub(r'\(.*?\)', '', m or '')
    m = slug(m).replace('valencia-ciudad', 'valencia')
    m = re.sub(r'^(la|el|les|els|l)-', '', m)
    return {'valencia': 'valencia', 'alacant': 'alicante', 'castello-de-la-plana': 'castellon-de-la-plana'}.get(m, m).replace('-', ' ')
def mun_de_dir(d):
    p = [x.strip() for x in (d or '').split(',') if x.strip()]
    return mun_norm(p[-1]) if p else ''
def tel9(t): return re.sub(r'\D', '', t or '')[-9:]

def clase_csv(trab, ticket, cumple):
    """Mismo criterio que los dossiers: A 3+ estilistas y ticket ≤ 50 €; B 3+ estilistas; C ticket ≤ 50 €; D el resto."""
    t = (trab or 0) >= 3 or str(cumple).startswith('Sí'); b = ticket is not None and ticket <= 50
    return 'A' if t and b else 'B' if t else 'C' if b else 'D'

def integrar_csv(ruta, salones, por_id):
    import csv, collections
    R = list(csv.DictReader(open(ruta, encoding='utf-8-sig')))
    print('CSV:', len(R), 'salones')
    # 1) salones del PDF ya asignados: municipio -> comercial, código postal de València -> comercial
    munown, cpown, comown = collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter)
    for s in salones:
        if not s['owner'] or s['etiqueta'] != 'prospecto': continue
        m = mun_de_dir(s['direccion']) or mun_norm(s['municipio'])
        munown[m][s['owner']] += 1
        if m == 'valencia' and s.get('cp'): cpown[s['cp']][s['owner']] += 1
    ya = {tel9(s['telefono']): s for s in salones if s.get('telefono')}
    ya_nom = {slug(s['nombre'])[:18] + '|' + (mun_de_dir(s['direccion']) or '')[:6]: s for s in salones}
    nuevos, enlazados = [], 0
    for k, r in enumerate(R):
        mun = r['Municipio'].strip(); m = mun_norm(mun); cp = (r['CP'] or '').strip() or cp_de(r['Dirección completa'])
        tel = r['Teléfono'].strip(); t9 = tel9(tel)
        previo = ya.get(t9) if t9 and len(t9) == 9 else None
        previo = previo or ya_nom.get(slug(r['Nombre completo'])[:18] + '|' + m[:6])
        com = COMARCAS.get(r['Comarca'].strip(), r['Comarca'].strip())
        email = r['Email'].strip(); email = None if email.lower().startswith('no encontrado') else email
        if previo:   # ya está en los PDF: solo se completa lo que le falta
            enlazados += 1
            for campo, v in (('email', email), ('web', r['Web'].strip() or None), ('instagram', r['Instagram (@usuario)'].strip() or None), ('telefono', tel or None)):
                if v and not previo.get(campo): previo[campo] = v
            previo['comarca'] = com; previo['barrio'] = previo.get('barrio') or (r['Barrio/zona'].strip() or None); previo['_mun'] = m; previo['municipio_csv'] = mun
            continue
        val = fnum(r['Valoración Google']) or fnum(r['Valoración Treatwell'])
        s = dict(id='x%04d' % (k + 1), owner=None, nombre=r['Nombre completo'].strip(), municipio=mun, barrio=r['Barrio/zona'].strip() or None, comarca=com,
            provincia=r['Provincia'].strip(), cp=cp, direccion=r['Dirección completa'].strip(), telefono=tel or None, email=email,
            instagram=r['Instagram (@usuario)'].strip() or None, web=r['Web'].strip() or None, tipo=r['Tipo de negocio'].strip(), servicios=r['Servicios típicos'].strip() or None,
            prio=clase_csv(fnum(r['Nº trabajadores estimado']), fnum(r['Ticket medio (€)']), r['Cumple 3+']), trabajadores=fnum(r['Nº trabajadores estimado']), ticket=fnum(r['Ticket medio (€)']),
            pct_no_rent=(round(100 * fnum(r['% servicios no rentables'])) if fnum(r['% servicios no rentables']) is not None else None),
            coste_min=fnum(r['Coste por minuto medio (€)']), valoracion=val, resenas=int(fnum(r['Reseñas Google']) or fnum(r['Nº reseñas Treatwell']) or 0) or None,
            etiqueta='prospecto', estado='pendiente', cliente={}, geo_ok=False, maps=None, notas=None, _mun=m,
            ficha={k2: v for k2, v in {'aviso': 'Del listado general: sin ficha completa todavía (carta de precios sin leer).', 'motivo': r['Prioridad para verificar'].strip(),
                   'equipo': r['Evidencia'].strip(), 'valoracion': ('%s · %s reseñas en Google' % (r['Valoración Google'], r['Reseñas Google'])) if r['Valoración Google'] else '',
                   'fuente': r['Fuente(s)'].strip()}.items() if v})
        if re.search(r'caballeros|barber', slug(s['nombre'] + ' ' + s['tipo'])): s['ficha']['aviso'] = 'Barbería: no entra en las rutas de captación.'
        nuevos.append(s)
    print('CSV: ya estaban en los PDF', enlazados, '· nuevos', len(nuevos))
    # 2) dueño de cada salón nuevo: mismo municipio que las rutas de un comercial (València: por código postal)
    puntos = {c: collections.Counter() for c in ORDEN}
    for s in salones:
        if s['owner'] in puntos and s.get('comarca'): puntos[s['owner']][s['comarca']] += 1
    def dueno(s):
        m = s['_mun']
        if m == 'valencia':
            c = cpown.get(s['cp']); return c.most_common(1)[0][0] if c else None
        c = munown.get(m); return c.most_common(1)[0][0] if c else None
    for s in nuevos: s['owner'] = dueno(s)
    esbarb = lambda s: bool(re.search(r'caballeros|barber', slug(s['nombre'] + ' ' + (s.get('tipo') or ''))))
    extra = {}
    # 4) el resto de salones de los municipios de cada comercial son suyos (sustitutos); lo demás queda por asignar y se agrupa en zonas
    for s in nuevos:
        if s['owner'] is None:
            m = s['_mun']; c = munown.get(m)
            if c: s['owner'] = c.most_common(1)[0][0]
    # 5) rutas: lo que falta hasta 120 salones por comercial sale de sus propios municipios nuevos, agrupados por municipio y cercanos entre sí
    for c in ORDEN:
        tiene = len([x for x in salones if x['owner'] == c and x['etiqueta'] == 'prospecto' and not x['id'].startswith('x')])
        falta = 10**6
        mios = collections.defaultdict(list)
        for x in nuevos:
            if x['owner'] == c and not esbarb(x): mios[x['_mun']].append(x)
        ordm = sorted(mios, key=lambda m: (-len(munown.get(m, {})) , -len(mios[m])))
        ids = []
        for m in ordm:
            for x in sorted(mios[m], key=lambda x: (x['prio'] != 'B', -(x['resenas'] or 0))):
                if len(ids) < falta: ids.append(x['id'])
        extra[c] = ids
        print(c, 'completa rutas con', len(ids), 'salones del listado general')
    for s in nuevos + [x for x in salones if x.get('_mun')]:
        m = s['_mun']
        if not s.get('barrio'):
            s['barrio'] = ('CP ' + s['cp']) if (m in GRANDES and s.get('cp')) else (s['municipio'] if m not in GRANDES else 'sin distrito (por localizar)')
        s['ficha'] = dict(s.get('ficha') or {}, zona=f"{s['comarca']} · {s['barrio']}" if m not in GRANDES else f"{s['municipio']} · {s['barrio']}")
        if m in GRANDES: s['comarca'] = s['municipio'] if m != 'valencia' else 'València ciudad'
        s.pop('_mun', None); s.pop('municipio_csv', None)
    salones.extend(nuevos)
    return extra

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
    # correcciones de reparto: municipios que pasan de un comercial a otro
    CAMBIOS = {'mislata': 'emilio'}
    for s_ in salones:
        if s_['owner'] and CAMBIOS.get(mun_de_dir(s_['direccion']) or mun_norm((s_['municipio'] or '').split('·')[0])) not in (None, s_['owner']):
            s_['owner'] = CAMBIOS[mun_de_dir(s_['direccion']) or mun_norm((s_['municipio'] or '').split('·')[0])]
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
    por_id = {s['id']: s for s in salones}
    # ---------- listado general (CSV) ----------
    csv_path = sys.argv[4] if len(sys.argv) > 4 else next((os.path.join(PDFS, f) for f in sorted(os.listdir(PDFS)) if f.endswith('.csv') and 'salones' in f), None)
    extra = integrar_csv(csv_path, salones, por_id) if csv_path else {}
    por_id = {s['id']: s for s in salones}
    # ---------- rutas de 6 salones: 20 por comercial = 4 semanas x 5 días ----------
    bloques, rutas = [], []
    for owner, orden in ORDEN.items():
        seq = []   # salones de las listas en el orden geográfico de los PDF (sin clientes ni salones que ya no son del comercial)
        for pref in orden:
            for d in rutas_por[owner].get(pref, []):
                seq += [i for i in d['ids'] if i in por_id and por_id[i]['owner'] == owner and por_id[i]['etiqueta'] == 'prospecto' and i not in seq]
        seq += [x['id'] for x in salones if x['owner'] == owner and x['etiqueta'] == 'prospecto' and not x['id'].startswith('x') and x['id'] not in seq and not re.search(r'caballeros|barber', slug(x['nombre']))]
        seq += extra.get(owner, [])
        trozos = [seq[i:i + 6] for i in range(0, len(seq), 6)][:20]
        # los salones de sobra (más de 20 rutas) quedan como suyos pero fuera de ruta: sirven de sustitutos
        for n in range(1, 21):
            sem, dia = (n - 1) // 5 + 1, (n - 1) % 5 + 1
            if dia == 1: bloques.append(dict(id=f'{owner[0]}-s{sem}', owner=owner, nombre='', orden=sem))
            ids = trozos[n - 1] if n <= len(trozos) else []
            muni = []
            for i in ids:
                m = por_id[i]['municipio'] or ''
                if m and m not in muni: muni.append(m)
            zona = ' · '.join(muni[:3]) + (' …' if len(muni) > 3 else '') if muni else 'Por completar'
            rutas.append(dict(id=f'{owner[0]}-r{n}', bloque=f'{owner[0]}-s{sem}', owner=owner, dia=dia, zona=zona, ids=ids, banquillo=[], km_plan=None))
    for b in bloques:
        b['nombre'] = ' / '.join(r['zona'] for r in rutas if r['bloque'] == b['id'] and r['zona'] != 'Por completar') or 'Por completar'
    cfg = dict(inicio_ciclo='2026-12-14', semanas_ciclo=4, dias_semana=5, nuevos_dia=6, extras_dia=4, radio_km=10, dieta=15, eur_km=0.26, eur_min=0.85,
               catalogo=[['viaje_estilista', 'Viaje del Estilista'], ['campana_tecna', 'Campaña Tecna'], ['pedido_tecna', 'Pedido Tecna'], ['mesauda', 'Mobiliario Mesauda'],
                         ['formacion_italia', 'Formación en Italia'], ['formacion_muttto', 'Formación interna muttto (Luis)'], ['formacion_yukiro', 'Formación Yukiro'],
                         ['prueba_color', 'Prueba de color Tecna']])
    from collections import Counter
    ids = [s['id'] for s in salones]; assert len(ids) == len(set(ids)), [k for k, v in Counter(ids).items() if v > 1][:10]
    json.dump(dict(config=cfg, bloques=bloques, salones=salones, rutas=rutas, compras=[], ofertas=ofertas), open(SALIDA, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(len(salones), 'salones;', Counter(s['owner'] for s in salones), '; rutas con salones:', Counter(r['owner'] for r in rutas if r['ids']))

main()
