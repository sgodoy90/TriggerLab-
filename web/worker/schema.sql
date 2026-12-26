CREATE TABLE IF NOT EXISTS triggers (
  slug TEXT PRIMARY KEY, nombre TEXT NOT NULL, marca TEXT, modelo TEXT, anio TEXT, motor TEXT, ecu TEXT, sensores TEXT, nota TEXT, autor TEXT,
  n INTEGER NOT NULL, d TEXT NOT NULL, cycle INTEGER NOT NULL, tipo TEXT NOT NULL, rueda TEXT NOT NULL, buscar TEXT NOT NULL,
  visibilidad TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'visible', clave TEXT NOT NULL, pruebas INTEGER NOT NULL DEFAULT 0, fallas INTEGER NOT NULL DEFAULT 0, creado INTEGER NOT NULL,
  -- ficha: marca|motor, o ~|rueda si es genérica. firma: el patrón sin importar dónde empieza, para no repetirlo
  ficha TEXT NOT NULL, firma TEXT NOT NULL, desde INTEGER, hasta INTEGER, persona INTEGER, usos INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS t_ficha ON triggers (ficha);
CREATE INDEX IF NOT EXISTS t_persona ON triggers (persona);
CREATE TABLE IF NOT EXISTS fotos (slug TEXT PRIMARY KEY, jpg TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS votos (slug TEXT NOT NULL, tipo TEXT NOT NULL, quien TEXT NOT NULL, creado INTEGER NOT NULL, PRIMARY KEY (slug, tipo, quien));
-- quién lo probó en una ECU real, en cuál y qué pasó: uno por persona, y se puede corregir
CREATE TABLE IF NOT EXISTS ensayos (slug TEXT NOT NULL, quien TEXT NOT NULL, ok INTEGER NOT NULL, ecu TEXT NOT NULL, vehiculo TEXT, nota TEXT, autor TEXT, creado INTEGER NOT NULL, PRIMARY KEY (slug, quien));
CREATE TABLE IF NOT EXISTS usos (dia TEXT NOT NULL, que TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, que));
-- lo que la gente busca. «cumplido» es el trigger que lo resolvió; en votos, tipo «busco», quiénes más lo buscan
CREATE TABLE IF NOT EXISTS pedidos (id TEXT PRIMARY KEY, ficha TEXT NOT NULL, marca TEXT NOT NULL, modelo TEXT, anio TEXT, motor TEXT NOT NULL, ecu TEXT, nota TEXT, autor TEXT, quien TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, cumplido TEXT, creado INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS p_ficha ON pedidos (ficha);
-- cuentas: sin contraseña. «num» es el número de miembro. Del código y de la sesión solo se guarda una huella
CREATE TABLE IF NOT EXISTS personas (num INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL, llave TEXT NOT NULL UNIQUE, creado INTEGER NOT NULL, ultima INTEGER);
CREATE TABLE IF NOT EXISTS codigos (correo TEXT PRIMARY KEY, huella TEXT NOT NULL, vence INTEGER NOT NULL, intentos INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sesiones (huella TEXT PRIMARY KEY, num INTEGER NOT NULL, vence INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS s_num ON sesiones (num);
-- visitas: cada persona cuenta una vez por día en cada parte. «quien» es una huella que cambia cada día: no sirve para seguir a nadie
CREATE TABLE IF NOT EXISTS visitas (dia TEXT NOT NULL, que TEXT NOT NULL, quien TEXT NOT NULL, pais TEXT, aparato TEXT, origen TEXT, PRIMARY KEY (dia, que, quien)) WITHOUT ROWID;
