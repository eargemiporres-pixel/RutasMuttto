/* Rellena estos dos valores para usar la base de datos compartida (Supabase).
   Son públicos por diseño: quien protege los datos son las reglas de supabase/schema.sql.
   NUNCA pongas aquí la clave "service_role" / "secret".
   Si los dejas vacíos, la app funciona en modo prueba, solo en este dispositivo. */
window.MUTTTO_CONFIG = {
  supabaseUrl: 'https://xrmtsoqprantygdufcmu.supabase.co',
  supabaseAnonKey: 'sb_publishable_HnHWIFJslM8AAVQ03jCuxg_o7vJXAeP'
};
