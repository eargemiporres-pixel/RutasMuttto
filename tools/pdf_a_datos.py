#!/usr/bin/env python3
"""Convierte los PDF de rutas de muttto en datos-muttto.json (formato de js/seed.js).

Uso:  python3 tools/pdf_a_datos.py CARPETA_CON_PDF [salida.json]
Necesita `pdftotext` (poppler). Los PDF y el JSON de salida NO se suben al repositorio (es público).
  - Rutas cíclicas de Jose y Emilio -> salones asignados + rutas + banquillos.
  - Castellón y Alicante -> salones SIN comercial y sin ruta (recámara).
"""
import re, json, sys, statistics, hashlib, unicodedata, subprocess, os, tempfile

PDFS = sys.argv[1] if len(sys.argv) > 1 else '.'
SALIDA = sys.argv[2] if len(sys.argv) > 2 else 'datos-muttto.json'
D = tempfile.mkdtemp() + '/'
FUENTES = [  # PDF (por parte del nombre), prefijo de id, owner, modo
    ('Ruta_ciclica_Jose', 'j', 'jose', 'ruta'),
    ('Ruta_ciclica_Emilio', 'e', 'emilio', 'ruta'),
    ('Castellon', 'c', None, 'reserva'),
    ('Alicante', 'a', None, 'reserva'),
]
def _txt(clave):
    pdf = next(f for f in sorted(os.listdir(PDFS)) if clave in f and f.endswith('.pdf'))
    out = D + clave + '.txt'
    subprocess.run(['pdftotext', '-layout', os.path.join(PDFS, pdf), out], check=True)
    return out
FUENTES = [(_txt(c), p, o, m) for c, p, o, m in FUENTES]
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
    i = next(k for k, l in enumerate(L) if re.match(r'^\s*[A-F]\s{2,}\S', l) or re.match(r'^\s{0,4}[A-F]\s+\S', l.strip() and l))
    m = re.match(r'^\s*([A-F])\s+(.+)$', L[i])
    prio, nombre = m.group(1), m.group(2).strip()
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

def main():
    salones, rutas, bloques, vistos = [], [], [], set()
    stats = {}
    for fich, pref, owner, modo in FUENTES:
        txt = open(fich, encoding='utf-8').read()
        dias = parse_dias(txt, pref)
        ms = list(HDR.finditer(txt))
        fichas = {}
        for k, m in enumerate(ms):
            dia, visita, nid = int(m.group(1)), int(m.group(3)), m.group(4).replace(' ', '')
            if (dia, visita) in fichas: continue
            fin = ms[k + 1].start() if k + 1 < len(ms) else len(txt)
            seg = txt[m.end():fin]
            es_cli = 'YA ES CLIENTE DE MUTTTO' in seg
            seg = seg.split('HOJA DE ANÁLISIS')[0]
            try: f = parse_ficha(seg); f['cliente'] = f['cliente'] or es_cli
            except Exception as e:
                print('ERROR ficha', fich, dia, visita, nid, e, file=sys.stderr); continue
            fichas[(dia, visita)] = (nid, f)
        stats[fich] = len(fichas)
        por_dia = {}
        for (dia, visita), (nid, f) in sorted(fichas.items()):
            sid = f'{pref}{nid}'
            por_dia.setdefault(dia, []).append(sid)
            etq = 'cliente_activo' if f['cliente'] else 'prospecto'
            ficha = {'horario': f['horario'], 'valoracion': f['valor'], 'equipo': f['equipo'], 'marcas': f['marcas'],
                     'frase': f['frase'], 'aviso': f['aviso'], 'carta': f['carta'], 'motivo': f['motivo'], 'fuente': f['fuente'],
                     'zona_ruta': f['zona'], 'sustituto': f['sustituto']}
            ficha = {k: v for k, v in ficha.items() if v not in ('', None, [], False)}
            salones.append(dict(id=sid, owner=owner, nombre=f['nombre'], municipio=f['zona'], direccion=f['direccion'],
                cp=cp_de(f['direccion']), provincia={'c': 'Castellón', 'a': 'Alicante'}.get(pref, 'Valencia'),
                telefono=f['telefono'], instagram=f['instagram'], web=f['web'], prio=f['prio'],
                trabajadores=f['trabajadores'], ticket=f['ticket'], pct_no_rent=f['pct'], coste_min=f['coste_min'],
                valoracion=f['valoracion'], resenas=f['resenas'], etiqueta=etq, estado='cliente' if f['cliente'] else 'pendiente',
                ficha=ficha, cliente={}, notas=None, geo_ok=False, maps=None, tipo=None, servicios=None))
        if modo == 'ruta':
            for d in sorted(dias):
                bid = f'{pref}-s{(d + 1) // 2}'
                if not any(b['id'] == bid for b in bloques):
                    zonas = [dias[x]['zona'] for x in (d, d + 1) if x in dias] if d % 2 else []
                    bloques.append(dict(id=bid, owner=owner, nombre=f'Semana {(d + 1) // 2} · ' + ' / '.join(zonas), orden=(d + 1) // 2))
                ban = []
                for b in dias[d]['banquillo']:
                    sid = f'{pref}b-' + hashlib.md5((b['nombre'] + b['direccion']).encode()).hexdigest()[:6]
                    ban.append(sid)
                    salones.append(dict(id=sid, owner=owner, nombre=b['nombre'], municipio=dias[d]['zona'].split('·')[0].strip(),
                        direccion=b['direccion'], cp=cp_de(b['direccion']), provincia='Valencia', telefono=b['telefono'],
                        prio='D', valoracion=b['valoracion'], resenas=b['resenas'], etiqueta='prospecto', estado='pendiente',
                        ficha={'aviso': 'Del banquillo del día: sin ficha completa todavía.'}, cliente={}, geo_ok=False,
                        instagram=None, web=None, trabajadores=None, ticket=None, pct_no_rent=None, coste_min=None, maps=None, tipo=None, servicios=None, notas=None))
                rutas.append(dict(id=f'{pref}-d{d}', bloque=f'{pref}-s{(d + 1) // 2}', owner=owner, dia=d, zona=dias[d]['zona'],
                                  ids=por_dia.get(d, []), banquillo=ban))
    # bloques: nombre = zonas de sus dos días
    for b in bloques:
        z = [r['zona'] for r in rutas if r['bloque'] == b['id']]
        b['nombre'] = ' / '.join(z)
    # comprobaciones
    from collections import Counter; ids=[s['id'] for s in salones]; assert len(ids)==len(set(ids)), [(k,v) for k,v in Counter(ids).items() if v>1][:20]
    cfg = dict(inicio_ciclo='2026-12-14', semanas_ciclo=4, nuevos_dia=6, extras_dia=4, dieta=15, eur_km=0.26, eur_min=0.85,
               catalogo=[['campana_tecna', 'Campaña Tecna'], ['mesauda', 'Mobiliario Mesauda'], ['formacion_italia', 'Formación en Italia'],
                         ['formacion_muttto', 'Formación interna muttto (Luis)'], ['formacion_yukiro', 'Formación Yukiro'],
                         ['prueba_color', 'Prueba de color Tecna'], ['viaje_estilista', 'Viaje del Estilista']])
    out = dict(config=cfg, bloques=bloques, salones=salones, rutas=rutas, compras=[])
    json.dump(out, open(SALIDA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(stats, len(salones), 'salones', len(rutas), 'rutas', len(bloques), 'bloques')

main()
