CREATE TABLE IF NOT EXISTS triggers (
  slug TEXT PRIMARY KEY, nombre TEXT NOT NULL, marca TEXT, modelo TEXT, anio TEXT, motor TEXT, ecu TEXT, sensores TEXT, nota TEXT, autor TEXT,
  n INTEGER NOT NULL, d TEXT NOT NULL, cycle INTEGER NOT NULL, tipo TEXT NOT NULL, rueda TEXT NOT NULL, buscar TEXT NOT NULL,
  visibilidad TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'visible', clave TEXT NOT NULL, pruebas INTEGER NOT NULL DEFAULT 0, fallas INTEGER NOT NULL DEFAULT 0, creado INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS t_lista ON triggers (visibilidad, estado, creado DESC);
CREATE TABLE IF NOT EXISTS fotos (slug TEXT PRIMARY KEY, jpg TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS votos (slug TEXT NOT NULL, tipo TEXT NOT NULL, quien TEXT NOT NULL, creado INTEGER NOT NULL, PRIMARY KEY (slug, tipo, quien));
-- quién lo probó en una ECU real, en cuál y qué pasó: uno por persona, y se puede corregir
CREATE TABLE IF NOT EXISTS ensayos (slug TEXT NOT NULL, quien TEXT NOT NULL, ok INTEGER NOT NULL, ecu TEXT NOT NULL, vehiculo TEXT, nota TEXT, autor TEXT, creado INTEGER NOT NULL, PRIMARY KEY (slug, quien));
CREATE TABLE IF NOT EXISTS usos (dia TEXT NOT NULL, que TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (dia, que));
