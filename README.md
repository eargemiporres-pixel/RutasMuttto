# muttto · rutas

CRM de calle para los comerciales: rutas por semana y día, visitas, ofertas, ficha de cada salón, km y dietas, y panel de dirección.

**Este repositorio es público: aquí solo va el programa.** Los datos de salones y ventas (`datos-muttto.json`) no se suben nunca; se cargan desde la propia app.

## Enlaces

| Para | Enlace (modo prueba) |
|---|---|
| Dirección · panel | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=direccion#panel> |
| Dirección · rutas | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=direccion#ruta> |
| Dirección · salones | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=direccion#salones> |
| Dirección · clientes | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=direccion#clientes> |
| Dirección · ajustes | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=direccion#ajustes> |
| Emilio · mi ruta | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=emilio#ruta> |
| Emilio · mis clientes | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=emilio#clientes> |
| Jose · mi ruta | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=jose#ruta> |
| Jose · mis clientes | <https://eargemiporres-pixel.github.io/RutasMuttto/?soy=jose#clientes> |

Con la base de datos conectada, `?soy=` se ignora: entra quien inicia sesión y quedan los `#panel`, `#ruta`…

## Probarlo (modo prueba)

Abre `index.html` (doble clic) o la web publicada, elige `datos-muttto.json` y entra como Emilio, Jose o Dirección.
En este modo cada dispositivo guarda lo suyo y **cualquiera puede elegir perfil**: sirve para probar, no para trabajar.

## Ponerlo a trabajar

### 1. Base de datos (Supabase)
1. Crea un proyecto en <https://supabase.com> (región de la UE).
2. *SQL Editor* → pega entero `supabase/schema.sql` → *Run*.
3. *Authentication* → ajustes de registro → **desactiva el alta de usuarios nuevos** (*Allow new users to sign up*).
4. *Authentication → Users → Add user*: crea tu usuario, el de Emilio y el de Jose (con *Auto Confirm*).
5. En *SQL Editor*, con vuestros correos:
```sql
update profiles set rol = 'admin'      where nombre = 'tu-correo@…';
update profiles set comercial = 'emilio' where nombre = 'correo-de-emilio@…';
update profiles set comercial = 'jose'   where nombre = 'correo-de-jose@…';
```
6. *Project Settings → API*: copia la URL y la clave **anon / publishable** en `js/config.js`. Nunca la `service_role` / `secret`.

### 2. Publicar la web (GitHub Pages)
*Settings → Pages → Deploy from a branch → `main` / `(root)`*.

### 3. Cargar los datos
Entra con tu usuario de dirección y elige `datos-muttto.json`. La carga solo añade lo que falta: repetirla no borra visitas.

## Reglas
- Ciclo de 4 semanas; cada semana es un bloque de zona y cada bloque tiene 6 días. Se cambia en *Ajustes*.
- Cada día: 6 salones nuevos y hasta 4 extras o clientes.
- Si un salón se descarta, pide no volver o agenda reunión, sale de la ruta y entra otro cercano.
- Quien no atiende o queda en seguimiento vuelve en el ciclo siguiente. A los 3 seguimientos se avisa.
- Cada comercial solo ve lo suyo: lo impone la base de datos (`supabase/schema.sql`), no la pantalla.

## Límites actuales
- Hace falta cobertura: sin conexión no se guarda (en modo nube).
- Los km se calculan con OpenStreetMap/OSRM (servicios gratuitos, de uso moderado) y se pueden corregir a mano.
- «Cercano» se decide por código postal, barrio y municipio; mejora a medida que se calculan km.
- Las compras son una foto del último volcado de facturación; no se sincronizan solas.

## Pruebas
```
node tests/logic.test.js
npm i @electric-sql/pglite && node tests/permisos.mjs
```
