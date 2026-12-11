# muttto · rutas — contexto para Claude

CRM de calle de los comerciales (Emilio y Jose) y panel de dirección. Responder en español.

## Estado
- Publicado con GitHub Pages desde `main`: https://eargemiporres-pixel.github.io/RutasMuttto/
- Sin base de datos todavía: `js/config.js` vacío = modo prueba (cada dispositivo guarda lo suyo, sin separación).
- Pendiente: crear el proyecto Supabase (UE), ejecutar `supabase/schema.sql`, cerrar el alta de usuarios, crear los 3 usuarios (las contraseñas las pone el usuario), asignar roles, rellenar `js/config.js`, cargar `datos-muttto.json`, asignar los salones sin comercial.

## Normas
- **El repositorio es público.** Nunca subir salones, ventas, `datos-muttto.json` ni claves `service_role`/`secret`.
- Identidad: Montserrat, oro `#998234`, verde `#17241b`, crema `#f4f1ea`, logo en `assets/`.
- Sin paso de compilación. Reglas en `js/logic.js`, pantallas en `js/app.js`, datos en `js/store.js`, carga inicial en `js/seed.js`.
- Usuarios mayores y poco digitales: móvil primero, botones grandes, textos claros.

## Enlaces directos
`#panel` `#ruta` `#salones` `#clientes` `#guion` `#ajustes`; en modo prueba además `?soy=direccion|emilio|jose`.

## Pruebas
`node tests/logic.test.js` · `npm i @electric-sql/pglite && node tests/permisos.mjs`
