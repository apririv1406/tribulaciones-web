// Migraciones de la base de datos. Cada migración se aplica una sola vez, en orden.
// Para añadir tablas o columnas en una fase futura, se añade una migración nueva.
export const MIGRATIONS = [
  { v: 1, sql: [
    `CREATE TABLE IF NOT EXISTS cargos(id INTEGER PRIMARY KEY AUTOINCREMENT,nombre TEXT NOT NULL UNIQUE,permiso TEXT NOT NULL DEFAULT 'none' CHECK(permiso IN('none','tes','actas')),orden INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS hermanas(id INTEGER PRIMARY KEY AUTOINCREMENT,nombre TEXT NOT NULL,email TEXT UNIQUE COLLATE NOCASE,cargo_id INTEGER REFERENCES cargos(id),estado TEXT NOT NULL DEFAULT 'Activa' CHECK(estado IN('Activa','Pasiva','Baja')),es_admin INTEGER NOT NULL DEFAULT 0,anio_entrada INTEGER,visible_web INTEGER NOT NULL DEFAULT 0,foto_id INTEGER,pass_hash TEXT,invitada TEXT,ultimo_acceso TEXT,creada TEXT NOT NULL DEFAULT (datetime('now')))` ,
    `CREATE TABLE IF NOT EXISTS sesiones(id TEXT PRIMARY KEY,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,expira INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS tokens(id TEXT PRIMARY KEY,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,tipo TEXT NOT NULL,expira INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS intentos(clave TEXT NOT NULL,ts INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS ix_intentos ON intentos(clave,ts)`,
    `CREATE TABLE IF NOT EXISTS imagenes(id INTEGER PRIMARY KEY AUTOINCREMENT,tipo TEXT NOT NULL,datos TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS noticias(id INTEGER PRIMARY KEY AUTOINCREMENT,titulo TEXT NOT NULL,texto TEXT NOT NULL,fecha TEXT NOT NULL DEFAULT (date('now')),imagen_id INTEGER,autor_id INTEGER)`,
    `CREATE TABLE IF NOT EXISTS hitos(id INTEGER PRIMARY KEY AUTOINCREMENT,anio TEXT NOT NULL,texto TEXT NOT NULL,orden INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS config(clave TEXT PRIMARY KEY,valor TEXT NOT NULL)`,
    `INSERT OR IGNORE INTO cargos(nombre,permiso,orden) VALUES ('Presidenta','none',1),('Vicepresidenta','none',2),('Secretaria','actas',3),('Vicesecretaria','actas',4),('Tesorera','tes',5),('Vicetesorera','tes',6),('Vocal','none',7),('Hermana','none',8)`,
    `INSERT INTO hitos(anio,texto,orden) VALUES ('2007','El 15 de junio, quince hermanas se reúnen, eligen presidenta y fijan una cuota mínima.',1),('2012','El 21 de septiembre nos convertimos en Primer Grupo de María Stma. de la Victoria.',2)`,
  ]},
  { v: 2, sql: [
    `ALTER TABLE hermanas ADD COLUMN telefono TEXT`,
  ]},
  { v: 3, sql: [
    // Sábados, confirmaciones y alergias. Una respuesta por hermana y sábado.
    `CREATE TABLE IF NOT EXISTS sabados(id INTEGER PRIMARY KEY AUTOINCREMENT,fecha TEXT NOT NULL,hora TEXT,titulo TEXT NOT NULL,descripcion TEXT,estado TEXT NOT NULL DEFAULT 'abierto' CHECK(estado IN('abierto','cerrado','cancelado')),creado_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')))` ,
    `CREATE TABLE IF NOT EXISTS asistencias_sabado(id INTEGER PRIMARY KEY AUTOINCREMENT,sabado_id INTEGER NOT NULL REFERENCES sabados(id) ON DELETE CASCADE,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,asiste INTEGER NOT NULL DEFAULT 1 CHECK(asiste IN(0,1)),acompanantes INTEGER NOT NULL DEFAULT 0,detalle_acompanantes TEXT,alergias TEXT,observaciones TEXT,actualizado TEXT NOT NULL DEFAULT (datetime('now')),UNIQUE(sabado_id,hermana_id))`,
    `CREATE INDEX IF NOT EXISTS ix_sabados_fecha ON sabados(fecha)`,
    `CREATE INDEX IF NOT EXISTS ix_asistencias_sabado ON asistencias_sabado(sabado_id)`,

    // Cuotas mensuales y pagos. El periodo YYYY-MM evita duplicados por hermana.
    `CREATE TABLE IF NOT EXISTS cuotas(id INTEGER PRIMARY KEY AUTOINCREMENT,hermana_id INTEGER NOT NULL REFERENCES hermanas(id),periodo TEXT NOT NULL,importe_centimos INTEGER NOT NULL CHECK(importe_centimos>=0),estado TEXT NOT NULL DEFAULT 'pendiente' CHECK(estado IN('pendiente','parcial','pagada')),generada TEXT NOT NULL DEFAULT (datetime('now')),UNIQUE(hermana_id,periodo))`,
    `CREATE INDEX IF NOT EXISTS ix_cuotas_periodo_estado ON cuotas(periodo,estado)`,
    `CREATE TABLE IF NOT EXISTS pagos(id INTEGER PRIMARY KEY AUTOINCREMENT,hermana_id INTEGER NOT NULL REFERENCES hermanas(id),cuota_id INTEGER REFERENCES cuotas(id),importe_centimos INTEGER NOT NULL CHECK(importe_centimos>0),fecha_pago TEXT NOT NULL,metodo TEXT,concepto TEXT,estado TEXT NOT NULL DEFAULT 'pendiente' CHECK(estado IN('pendiente','confirmado','rechazado')),registrado_por INTEGER REFERENCES hermanas(id),confirmado_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')))` ,
    `CREATE INDEX IF NOT EXISTS ix_pagos_cuota ON pagos(cuota_id,estado)`,

    // Caja y gastos recurrentes. Los importes se guardan en céntimos.
    `CREATE TABLE IF NOT EXISTS movimientos(id INTEGER PRIMARY KEY AUTOINCREMENT,tipo TEXT NOT NULL CHECK(tipo IN('ingreso','gasto')),fecha TEXT NOT NULL,concepto TEXT NOT NULL,categoria TEXT,importe_centimos INTEGER NOT NULL CHECK(importe_centimos>0),hermana_id INTEGER REFERENCES hermanas(id),cuota_id INTEGER REFERENCES cuotas(id),pago_id INTEGER REFERENCES pagos(id),creado_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE INDEX IF NOT EXISTS ix_movimientos_fecha ON movimientos(fecha,tipo)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_movimientos_pago ON movimientos(pago_id) WHERE pago_id IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS gastos_fijos(id INTEGER PRIMARY KEY AUTOINCREMENT,concepto TEXT NOT NULL,categoria TEXT,importe_centimos INTEGER NOT NULL CHECK(importe_centimos>0),periodicidad TEXT NOT NULL DEFAULT 'mensual' CHECK(periodicidad IN('mensual','trimestral','anual')),dia INTEGER NOT NULL DEFAULT 1 CHECK(dia BETWEEN 1 AND 28),activo INTEGER NOT NULL DEFAULT 1,ultimo_periodo TEXT,creado_por INTEGER REFERENCES hermanas(id))`,

    // Justificantes de compra: se conserva el archivo y su relación con el gasto.
    `CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT,movimiento_id INTEGER REFERENCES movimientos(id) ON DELETE SET NULL,sabado_id INTEGER REFERENCES sabados(id) ON DELETE SET NULL,nombre_archivo TEXT NOT NULL,mime TEXT NOT NULL,datos TEXT NOT NULL,tamano INTEGER NOT NULL,subido_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')))` ,
    `CREATE INDEX IF NOT EXISTS ix_tickets_movimiento ON tickets(movimiento_id)`,

    // Organización de cocina y alergias de las hermanas.
    `CREATE TABLE IF NOT EXISTS turnos_cocina(id INTEGER PRIMARY KEY AUTOINCREMENT,fecha TEXT NOT NULL,turno TEXT,menu TEXT,responsable TEXT,presupuesto_centimos INTEGER,observaciones TEXT,creado_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE INDEX IF NOT EXISTS ix_turnos_cocina_fecha ON turnos_cocina(fecha)`,
    `CREATE TABLE IF NOT EXISTS alergias_hermanas(id INTEGER PRIMARY KEY AUTOINCREMENT,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,alergias TEXT NOT NULL,observaciones TEXT,actualizado TEXT NOT NULL DEFAULT (datetime('now')),UNIQUE(hermana_id))`,

    // Juntas, convocatorias, asistencia y actas.
    `CREATE TABLE IF NOT EXISTS juntas(id INTEGER PRIMARY KEY AUTOINCREMENT,fecha TEXT NOT NULL,hora TEXT,lugar TEXT,convocatoria TEXT,orden_dia TEXT,estado TEXT NOT NULL DEFAULT 'convocada' CHECK(estado IN('convocada','celebrada','cancelada')),creado_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')))` ,
    `CREATE TABLE IF NOT EXISTS asistencia_junta(id INTEGER PRIMARY KEY AUTOINCREMENT,junta_id INTEGER NOT NULL REFERENCES juntas(id) ON DELETE CASCADE,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,asiste INTEGER NOT NULL DEFAULT 1 CHECK(asiste IN(0,1)),UNIQUE(junta_id,hermana_id))`,
    `CREATE TABLE IF NOT EXISTS actas(id INTEGER PRIMARY KEY AUTOINCREMENT,junta_id INTEGER NOT NULL UNIQUE REFERENCES juntas(id) ON DELETE CASCADE,texto TEXT NOT NULL,acuerdos TEXT,redactada_por INTEGER REFERENCES hermanas(id),actualizada TEXT NOT NULL DEFAULT (datetime('now')))` ,
    `CREATE INDEX IF NOT EXISTS ix_juntas_fecha ON juntas(fecha)`,
  ]},
  { v: 4, sql: [
    `CREATE TABLE IF NOT EXISTS consumos_sabado(id INTEGER PRIMARY KEY AUTOINCREMENT,sabado_id INTEGER NOT NULL REFERENCES sabados(id) ON DELETE CASCADE,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,copas INTEGER NOT NULL DEFAULT 0 CHECK(copas BETWEEN 0 AND 50),refrescos INTEGER NOT NULL DEFAULT 0 CHECK(refrescos BETWEEN 0 AND 50),actualizado TEXT NOT NULL DEFAULT (datetime('now')),UNIQUE(sabado_id,hermana_id))`,
    `CREATE INDEX IF NOT EXISTS ix_consumos_sabado ON consumos_sabado(sabado_id)`,
  ]},
  { v: 5, sql: [
    `CREATE TABLE IF NOT EXISTS turnos_cocina_hermanas(id INTEGER PRIMARY KEY AUTOINCREMENT,turno_id INTEGER NOT NULL REFERENCES turnos_cocina(id) ON DELETE CASCADE,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,asignada TEXT NOT NULL DEFAULT (datetime('now')),UNIQUE(turno_id,hermana_id))`,
    `CREATE INDEX IF NOT EXISTS ix_turnos_cocina_hermanas ON turnos_cocina_hermanas(turno_id)`,
  ]},
  { v: 6, sql: [
    `ALTER TABLE tickets ADD COLUMN turno_cocina_id INTEGER REFERENCES turnos_cocina(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS ix_tickets_turno_cocina ON tickets(turno_cocina_id)`,
  ]},
  { v: 7, sql: [
    `ALTER TABLE sabados ADD COLUMN categoria TEXT NOT NULL DEFAULT 'Cuaresma'`,
    `ALTER TABLE movimientos ADD COLUMN cuenta TEXT NOT NULL DEFAULT 'Banco'`,
    `ALTER TABLE movimientos ADD COLUMN traspaso_id TEXT`,
    `ALTER TABLE movimientos ADD COLUMN import_key TEXT`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_movimientos_import_key ON movimientos(import_key) WHERE import_key IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS cargos_hermanas(id INTEGER PRIMARY KEY AUTOINCREMENT,hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,categoria TEXT NOT NULL CHECK(categoria IN('Cuaresma','Semana Santa','Otros')),concepto TEXT NOT NULL,importe_centimos INTEGER NOT NULL CHECK(importe_centimos>=0),source_key TEXT NOT NULL UNIQUE,creado TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE INDEX IF NOT EXISTS ix_cargos_hermanas ON cargos_hermanas(hermana_id,categoria)`,
    `ALTER TABLE pagos ADD COLUMN cargo_id INTEGER REFERENCES cargos_hermanas(id)`,
    `CREATE INDEX IF NOT EXISTS ix_pagos_cargo ON pagos(cargo_id,estado)`,
  ]},
  { v: 8, sql: [
    `ALTER TABLE tickets ADD COLUMN comercio TEXT`,
    `ALTER TABLE tickets ADD COLUMN importe_centimos INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE tickets ADD COLUMN forma_pago TEXT NOT NULL DEFAULT 'tarjeta'`,
    `ALTER TABLE tickets ADD COLUMN categoria TEXT`,
    `ALTER TABLE tickets ADD COLUMN cuenta TEXT NOT NULL DEFAULT 'Banco'`,
    `ALTER TABLE tickets ADD COLUMN estado TEXT NOT NULL DEFAULT 'pendiente'`,
  ]},
  { v: 9, sql: [
    `CREATE TABLE IF NOT EXISTS documentos(id INTEGER PRIMARY KEY AUTOINCREMENT,clave TEXT NOT NULL UNIQUE,nombre TEXT NOT NULL,mime TEXT NOT NULL,datos TEXT NOT NULL,tamano INTEGER NOT NULL,subido_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')))`,
  ]},
  { v: 10, sql: [
    `ALTER TABLE cargos_hermanas ADD COLUMN grupo TEXT NOT NULL DEFAULT 'extraordinaria'`,
    `UPDATE cargos_hermanas SET grupo='sabados' WHERE source_key LIKE 'sabado:%'`,
    `ALTER TABLE pagos ADD COLUMN categoria TEXT`,
    `CREATE TABLE IF NOT EXISTS pagos_aplicaciones(id INTEGER PRIMARY KEY AUTOINCREMENT,pago_id INTEGER NOT NULL REFERENCES pagos(id) ON DELETE CASCADE,cuota_id INTEGER REFERENCES cuotas(id),cargo_id INTEGER REFERENCES cargos_hermanas(id),importe_centimos INTEGER NOT NULL CHECK(importe_centimos>0),CHECK((cuota_id IS NOT NULL) != (cargo_id IS NOT NULL)))`,
    `CREATE INDEX IF NOT EXISTS ix_pagos_aplicaciones_cuota ON pagos_aplicaciones(cuota_id,pago_id)`,
    `CREATE INDEX IF NOT EXISTS ix_pagos_aplicaciones_cargo ON pagos_aplicaciones(cargo_id,pago_id)`,
  ]},
  { v: 11, sql: [
    `ALTER TABLE gastos_fijos ADD COLUMN cuenta TEXT NOT NULL DEFAULT 'Banco'`,
    `ALTER TABLE gastos_fijos ADD COLUMN variable INTEGER NOT NULL DEFAULT 0 CHECK(variable IN(0,1))`,
    `ALTER TABLE gastos_fijos ADD COLUMN mes INTEGER NOT NULL DEFAULT 1 CHECK(mes BETWEEN 1 AND 12)`,
    `ALTER TABLE movimientos ADD COLUMN gasto_fijo_id INTEGER REFERENCES gastos_fijos(id)`,
    `ALTER TABLE movimientos ADD COLUMN periodo_fijo TEXT`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_movimientos_gasto_fijo_periodo ON movimientos(gasto_fijo_id,periodo_fijo) WHERE gasto_fijo_id IS NOT NULL`,
  ]},
  { v: 12, sql: [
    `CREATE TABLE IF NOT EXISTS lts_alergias_evento(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sabado_id INTEGER NOT NULL REFERENCES sabados(id) ON DELETE CASCADE,
      hermana_id INTEGER NOT NULL REFERENCES hermanas(id) ON DELETE CASCADE,
      persona_tipo TEXT NOT NULL CHECK(persona_tipo IN('hermana','invitada')),
      persona_numero INTEGER NOT NULL DEFAULT 0 CHECK(persona_numero>=0),
      alergias TEXT NOT NULL DEFAULT '',
      observaciones TEXT,
      actualizado TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(sabado_id,hermana_id,persona_tipo,persona_numero)
    )`,
    `CREATE INDEX IF NOT EXISTS ix_lts_alergias_evento ON lts_alergias_evento(sabado_id,hermana_id)`,
    `CREATE TABLE IF NOT EXISTS lts_perfil_alergias(
      hermana_id INTEGER PRIMARY KEY REFERENCES hermanas(id) ON DELETE CASCADE,
      alergias TEXT NOT NULL DEFAULT '',
      observaciones TEXT,
      actualizado TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  ]},


  { v: 13, sql: [
    `CREATE TABLE IF NOT EXISTS lts_cambios_cocina(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      turno_id INTEGER NOT NULL REFERENCES turnos_cocina(id) ON DELETE CASCADE,
      hermana_sale_id INTEGER NOT NULL REFERENCES hermanas(id),
      hermana_entra_id INTEGER NOT NULL REFERENCES hermanas(id),
      registrado_por INTEGER NOT NULL REFERENCES hermanas(id),
      creado TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS ix_lts_cambios_cocina_turno ON lts_cambios_cocina(turno_id,creado)`,
  ]},

  { v: 14, sql: [
    `ALTER TABLE movimientos ADD COLUMN estado TEXT NOT NULL DEFAULT 'confirmado' CHECK(estado IN('pendiente','confirmado','rechazado'))`,
    `ALTER TABLE movimientos ADD COLUMN confirmado_por INTEGER REFERENCES hermanas(id)`,
    `ALTER TABLE movimientos ADD COLUMN confirmado TEXT`,
    `CREATE INDEX IF NOT EXISTS ix_movimientos_estado_fecha ON movimientos(estado,fecha)`,
  ]},
  { v: 15, sql: [
    `ALTER TABLE noticias ADD COLUMN url TEXT`,
  ]},
  { v: 16, sql: [
    `ALTER TABLE noticias ADD COLUMN tipo TEXT NOT NULL DEFAULT 'noticia' CHECK(tipo IN ('noticia','cronica'))`,
    `CREATE INDEX IF NOT EXISTS ix_noticias_tipo_fecha ON noticias(tipo,fecha,id)`,
  ]},

  { v: 17, sql: [
    "DELETE FROM hitos WHERE (SELECT COUNT(*) FROM hitos)=2 AND EXISTS(SELECT 1 FROM hitos WHERE anio='2007' AND texto='El 15 de junio, quince hermanas se reúnen, eligen presidenta y fijan una cuota mínima.') AND EXISTS(SELECT 1 FROM hitos WHERE anio='2012' AND texto='El 21 de septiembre nos convertimos en Primer Grupo de María Stma. de la Victoria.')",
    "INSERT INTO hitos(anio,texto,orden) SELECT '2007','Tras la Estación de Penitencia de Nuestro Padre Jesús de las Penas Chiquito, en abril de 2007, un grupo de jóvenes costaleras comenzó a compartir la ilusión de crear un espacio propio. El 15 de junio, quince hermanas se reunieron para establecer las primeras normas, elegir presidenta y dar forma a aquel proyecto. El 17 de noviembre eligieron el nombre de Las Tribulaciones de Sara.',1 WHERE NOT EXISTS(SELECT 1 FROM hitos)",
    "INSERT INTO hitos(anio,texto,orden) SELECT '2008–2011','La primera Cuaresma llegó en 2008. Las hermanas prepararon su primera casa y comenzaron a vivir juntas las tradiciones del pueblo. Tras una primera etapa vinculada a Nuestro Padre Jesús de las Penas, el grupo consolidó su organización e identidad propia.',2 WHERE (SELECT COUNT(*) FROM hitos)=1 AND EXISTS(SELECT 1 FROM hitos WHERE anio='2007')",
    "INSERT INTO hitos(anio,texto,orden) SELECT '2012–2013','En 2012, las hermanas acordaron incorporarse a la Hermandad de Nuestro Padre Jesús en la Oración del Huerto y María Santísima de la Victoria. El 21 de septiembre quedó reconocida nuestra vinculación como primer grupo filial de picoruchos de María Santísima de la Victoria. En 2013 fuimos autorizadas como hermanas de Cabildo y comenzamos a acompañar a nuestra titular el Miércoles Santo.',3 WHERE (SELECT COUNT(*) FROM hitos)=2",
    "INSERT INTO hitos(anio,texto,orden) SELECT '2017–2018','Diez años después de nuestra fundación, celebramos el X aniversario de Las Tribulaciones de Sara. Recordamos los comienzos y compartimos lo vivido. Entre los actos conmemorativos destacó la presentación de una revista especial en febrero de 2018.',4 WHERE (SELECT COUNT(*) FROM hitos)=3",
    "INSERT INTO hitos(anio,texto,orden) SELECT '2023','Conmemoramos los diez años desde nuestra incorporación como primer grupo filial de picoruchos de María Santísima de la Victoria. Para celebrar aquella vinculación, entregamos a nuestra titular un broche conmemorativo diseñado y realizado en los talleres de Orfebrería Raúl Cejas.',5 WHERE (SELECT COUNT(*) FROM hitos)=4",
    "INSERT INTO hitos(anio,texto,orden) SELECT 'Octubre de 2025','En colaboración con nuestra hermana Alicia Cosano, organizamos el taller Manos que salvan, dedicado a la RCP básica y a la maniobra de desobstrucción de la vía aérea por atragantamiento. La formación comenzó con las hermanas y continuó con jornadas dirigidas a personas vinculadas a la Semana Santa, los cuarteles y las hermandades.',6 WHERE (SELECT COUNT(*) FROM hitos)=5",
    "INSERT INTO hitos(anio,texto,orden) SELECT '2026','Estrenamos nueva sede en la calle San Sebastián, 27. Comienza una nueva etapa entre nuevas paredes y en una nueva ubicación, con las mismas ganas de compartir la Cuaresma y la Semana Santa, mantener vivas nuestras tradiciones y seguir creando recuerdos.',7 WHERE (SELECT COUNT(*) FROM hitos)=6"
  ]},
  { v: 18, sql: [
    "CREATE TABLE IF NOT EXISTS eventos_cuartel(id INTEGER PRIMARY KEY AUTOINCREMENT,titulo TEXT NOT NULL,tipo TEXT NOT NULL DEFAULT 'otros' CHECK(tipo IN('cofradia','cruz_mayo','cultos','convivencia','otros')),fecha TEXT NOT NULL,hora TEXT,lugar TEXT,descripcion TEXT,estado TEXT NOT NULL DEFAULT 'publicado' CHECK(estado IN('publicado','cancelado')),creado_por INTEGER REFERENCES hermanas(id),creado TEXT NOT NULL DEFAULT (datetime('now')),actualizado TEXT NOT NULL DEFAULT (datetime('now')))",
    "CREATE INDEX IF NOT EXISTS ix_eventos_cuartel_fecha ON eventos_cuartel(estado,fecha)"
  ]},
  { v: 19, sql: [
    `CREATE TABLE IF NOT EXISTS compras_listas(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      tipo TEXT NOT NULL DEFAULT 'extraordinaria' CHECK(tipo IN('general','cuaresma','semana_santa','extraordinaria')),
      anio INTEGER,
      creado_por INTEGER REFERENCES hermanas(id),
      creado TEXT NOT NULL DEFAULT (datetime('now')),
      actualizado TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS ix_compras_listas_tipo_anio ON compras_listas(tipo,anio,id)`,
    `CREATE TABLE IF NOT EXISTS compras_items(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lista_id INTEGER NOT NULL REFERENCES compras_listas(id) ON DELETE CASCADE,
      producto TEXT NOT NULL,
      cantidad TEXT NOT NULL DEFAULT '',
      notas TEXT,
      comprado INTEGER NOT NULL DEFAULT 0 CHECK(comprado IN(0,1)),
      creado_por INTEGER REFERENCES hermanas(id),
      actualizado_por INTEGER REFERENCES hermanas(id),
      creado TEXT NOT NULL DEFAULT (datetime('now')),
      actualizado TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS ix_compras_items_lista ON compras_items(lista_id,comprado,id)`,
    `INSERT INTO compras_listas(nombre,tipo) SELECT 'Lista general','general' WHERE NOT EXISTS(SELECT 1 FROM compras_listas WHERE tipo='general')`
  ]},
  { v: 20, sql: [
    `ALTER TABLE compras_listas ADD COLUMN duplicada_de INTEGER REFERENCES compras_listas(id) ON DELETE SET NULL`
  ]},
  { v: 21, sql: [
    `ALTER TABLE movimientos ADD COLUMN afecta_resultado INTEGER NOT NULL DEFAULT 1 CHECK(afecta_resultado IN(0,1))`,
    `ALTER TABLE tickets ADD COLUMN reembolsado INTEGER NOT NULL DEFAULT 0 CHECK(reembolsado IN(0,1))`,
    `ALTER TABLE movimientos ADD COLUMN reembolso_ticket_id INTEGER REFERENCES tickets(id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_movimientos_reembolso_ticket ON movimientos(reembolso_ticket_id) WHERE reembolso_ticket_id IS NOT NULL`
  ]},
  { v: 22, sql: [
    // Importación inicial de saldos pendientes 2026. Solo meses marcados con X;
    // PA y meses vacíos no generan deuda. Diciembre queda fuera.
    `WITH x(nombre,periodo) AS (VALUES
      ('Cristina Martín Estepa','2026-11'),
      ('Nuria Baena Ogalla','2026-10'),
      ('Nuria Baena Ogalla','2026-11'),
      ('Isabel Delgado García','2026-08'),
      ('Isabel Delgado García','2026-09'),
      ('Isabel Delgado García','2026-10'),
      ('Isabel Delgado García','2026-11'),
      ('Cristina Leyva Celemín','2026-01'),
      ('Cristina Leyva Celemín','2026-02'),
      ('Cristina Leyva Celemín','2026-03'),
      ('Cristina Leyva Celemín','2026-04'),
      ('Cristina Leyva Celemín','2026-05'),
      ('Cristina Leyva Celemín','2026-06'),
      ('Cristina Leyva Celemín','2026-07'),
      ('Cristina Leyva Celemín','2026-08'),
      ('Cristina Leyva Celemín','2026-09'),
      ('Cristina Leyva Celemín','2026-10'),
      ('Cristina Leyva Celemín','2026-11'),
      ('Alicia Cosano Navas','2026-02'),
      ('Alicia Cosano Navas','2026-03'),
      ('Alicia Cosano Navas','2026-04'),
      ('Alicia Cosano Navas','2026-05'),
      ('María Esojo Rivas','2026-10'),
      ('María Esojo Rivas','2026-11'),
      ('Alba Prieto Rivas','2026-11'),
      ('Carmen Amador Cuenca','2026-10'),
      ('Carmen Amador Cuenca','2026-11'),
      ('Laura Bascón Lozano','2026-10'),
      ('Laura Bascón Lozano','2026-11'),
      ('Beatriz Cuenca Franco','2026-11'),
      ('Teresa Palos Carreño','2026-03'),
      ('Teresa Palos Carreño','2026-04'),
      ('Teresa Palos Carreño','2026-05'),
      ('Teresa Palos Carreño','2026-06'),
      ('Teresa Palos Carreño','2026-07'),
      ('Teresa Palos Carreño','2026-08'),
      ('Teresa Palos Carreño','2026-09'),
      ('Teresa Palos Carreño','2026-10'),
      ('Teresa Palos Carreño','2026-11'),
      ('Carmen Leyva Celemín','2026-11'),
      ('Alejandra Logroño Neto','2026-08'),
      ('Alejandra Logroño Neto','2026-09'),
      ('Alejandra Logroño Neto','2026-10'),
      ('Alejandra Logroño Neto','2026-11'),
      ('Natalia Sánchez Almeda','2026-07'),
      ('Natalia Sánchez Almeda','2026-08'),
      ('Natalia Sánchez Almeda','2026-09'),
      ('Natalia Sánchez Almeda','2026-10'),
      ('Natalia Sánchez Almeda','2026-11'),
      ('Laura Quero Chicano','2026-09'),
      ('Laura Quero Chicano','2026-10'),
      ('Laura Quero Chicano','2026-11')
    )
    INSERT INTO cuotas(hermana_id,periodo,importe_centimos)
    SELECT h.id,x.periodo,3500
    FROM hermanas h JOIN x ON lower(trim(h.nombre))=lower(x.nombre)
    WHERE 1
    ON CONFLICT(hermana_id,periodo) DO UPDATE SET importe_centimos=excluded.importe_centimos`,
    // Conceptos independientes de las cuotas mensuales.
    "INSERT INTO cargos_hermanas(hermana_id,categoria,concepto,importe_centimos,source_key,grupo)\n    SELECT id,'Semana Santa','PAPELETAS + CUARESMA + SEMANA SANTA',15000,'importacion:cuotas-2026:cristina-leyva:extraordinaria','importacion_extraordinaria'\n    FROM hermanas WHERE lower(trim(nombre))=lower('Cristina Leyva Celemín')\n    ON CONFLICT(source_key) DO UPDATE SET categoria=excluded.categoria,concepto=excluded.concepto,importe_centimos=excluded.importe_centimos,grupo=excluded.grupo",
    "INSERT INTO cargos_hermanas(hermana_id,categoria,concepto,importe_centimos,source_key,grupo)\n    SELECT id,'Semana Santa','4 invitadas · Semana Santa',10000,'importacion:cuotas-2026:alejandra-logrono:invitadas','importacion_invitadas'\n    FROM hermanas WHERE lower(trim(nombre))=lower('Alejandra Logroño Neto')\n    ON CONFLICT(source_key) DO UPDATE SET categoria=excluded.categoria,concepto=excluded.concepto,importe_centimos=excluded.importe_centimos,grupo=excluded.grupo"
    ]},

  { v: 23, sql: [
    `CREATE TABLE IF NOT EXISTS tesoreria_cuadres(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha TEXT NOT NULL,
      titulo TEXT NOT NULL,
      banco_centimos INTEGER,
      caja_centimos INTEGER,
      saldo_libro_centimos INTEGER,
      diferencia_centimos INTEGER,
      detalle_json TEXT NOT NULL DEFAULT '{}',
      creado_por INTEGER REFERENCES hermanas(id),
      creado TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE INDEX IF NOT EXISTS ix_tesoreria_cuadres_fecha ON tesoreria_cuadres(fecha DESC,id DESC)`,
    `INSERT INTO tesoreria_cuadres(fecha,titulo,banco_centimos,caja_centimos,saldo_libro_centimos,diferencia_centimos,detalle_json)
      SELECT '2026-08-02','Junta · 2 de agosto de 2026',829866,129607,977574,-18101,
      '{"total_real_centimos":959473,"descuadre_libro_menos_real_centimos":18101,"nota":"El libro reflejaba 181,01 € más que el saldo contado en la junta. Diferencia histórica pendiente de explicar."}'
      WHERE NOT EXISTS(SELECT 1 FROM tesoreria_cuadres WHERE fecha='2026-08-02' AND titulo='Junta · 2 de agosto de 2026')`,
    `INSERT INTO tesoreria_cuadres(fecha,titulo,banco_centimos,caja_centimos,saldo_libro_centimos,diferencia_centimos,detalle_json)
      SELECT '2026-11-15','Recuento · 15 de noviembre de 2026',1020091,76197,1099316,-3028,
      '{"total_real_centimos":1096288,"caja_nuria_centimos":56197,"caja_alejandra_centimos":20000,"caja_alejandra_estado":"estimacion","caja_esperada_centimos":79225,"diferencia_caja_centimos":15073,"efectivo_alejandra_para_cuadrar_centimos":23028,"nota":"Los 200,00 € de Alejandra son una estimación pendiente de recuento. El importe de 230,28 € es el necesario para cuadrar, no un efectivo confirmado."}'
      WHERE NOT EXISTS(SELECT 1 FROM tesoreria_cuadres WHERE fecha='2026-11-15' AND titulo='Recuento · 15 de noviembre de 2026')`
  ]},
  { v: 24, sql: [
    `ALTER TABLE noticias ADD COLUMN slug TEXT`,
    `ALTER TABLE noticias ADD COLUMN alt TEXT`,
    `CREATE UNIQUE INDEX IF NOT EXISTS ux_noticias_tipo_slug ON noticias(tipo,slug) WHERE slug IS NOT NULL AND slug<>''`
  ]},
  { v: 25, sql: [
    `ALTER TABLE hermanas ADD COLUMN excluir_sorteo_limpieza INTEGER NOT NULL DEFAULT 0 CHECK(excluir_sorteo_limpieza IN(0,1))`,
    `ALTER TABLE hermanas ADD COLUMN excluir_sorteo_cocina INTEGER NOT NULL DEFAULT 0 CHECK(excluir_sorteo_cocina IN(0,1))`
  ]},
  { v: 26, sql: [
    `CREATE TABLE IF NOT EXISTS limpieza_meses(id INTEGER PRIMARY KEY AUTOINCREMENT,anio INTEGER NOT NULL,mes INTEGER NOT NULL CHECK(mes BETWEEN 1 AND 12),tipo TEXT NOT NULL DEFAULT 'hermanas' CHECK(tipo IN('hermanas','limpiadora')),hermanas_json TEXT NOT NULL DEFAULT '[]',estado TEXT NOT NULL DEFAULT 'pendiente' CHECK(estado IN('pendiente','realizada')),realizada_por INTEGER REFERENCES hermanas(id),realizada_en TEXT,UNIQUE(anio,mes))`,
    `CREATE INDEX IF NOT EXISTS ix_limpieza_anio_mes ON limpieza_meses(anio,mes)`
  ]},
];

async function ensureColumn(db, table, column, definition) {
  let etapa = 'consultar_columna';
  try {
    const info = await db.prepare(`PRAGMA table_info(${table})`).all();
    if (!(info.results || []).some(x => x.name === column)) {
      etapa = 'añadir_columna';
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
    }
  } catch (e) {
    console.error('[SCHEMA_DIAGNOSTICO] ' + JSON.stringify({ etapa, tabla: table, columna: column, definicion: definition,
      name: e?.name || 'Error', message: e?.message || String(e), stack: e?.stack || null }));
    throw e;
  }
}

export async function ensureSchema(db) {
  let etapa = 'crear_meta', migracion = null, sentenciasLote = null;
  try {
  await db.prepare('CREATE TABLE IF NOT EXISTS meta(clave TEXT PRIMARY KEY,valor TEXT)').run();
  etapa = 'leer_version_esquema';
  const r = await db.prepare("SELECT valor FROM meta WHERE clave='schema'").first();
  let cur = r ? +r.valor : 0;
  for (const m of MIGRATIONS) {
    if (m.v > cur) {
      migracion = m.v; etapa = 'aplicar_migracion'; sentenciasLote = m.sql.length;
      await db.batch(m.sql.map(s => db.prepare(s)));
      etapa = 'guardar_version_esquema'; sentenciasLote = null;
      await db.prepare("INSERT OR REPLACE INTO meta(clave,valor) VALUES('schema',?)").bind(String(m.v)).run();
      cur = m.v;
    }
  }

  // Completa slugs para publicaciones antiguas sin modificar sus identificadores.
  etapa = 'backfill_slugs_publicaciones';
  const pendientesSlug = await db.prepare("SELECT id,titulo,tipo FROM noticias WHERE slug IS NULL OR slug='' ORDER BY id").all();
  for (const n of pendientesSlug.results || []) {
    let slug = String(n.titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-+/g, '-');
    if (!slug) slug = 'publicacion';
    if (slug.length > 60) {
      const corte = slug.slice(0, 60), guion = corte.lastIndexOf('-');
      slug = (guion > 0 ? corte.slice(0, guion) : corte).replace(/-+$/g, '') || 'publicacion';
    }
    const baseSlug = slug;
    let intento = 0;
    let colision = await db.prepare('SELECT id FROM noticias WHERE tipo=? AND slug=?').bind(n.tipo, slug).first();
    while (colision) {
      const sufijo = '-' + n.id + (intento ? '-' + intento : '');
      slug = baseSlug.slice(0, 60 - sufijo.length).replace(/-+$/g, '') + sufijo;
      intento++;
      colision = await db.prepare('SELECT id FROM noticias WHERE tipo=? AND slug=?').bind(n.tipo, slug).first();
    }
    await db.prepare('UPDATE noticias SET slug=? WHERE id=?').bind(slug, n.id).run();
  }

  // Compatibilidad con tablas de sábados creadas por versiones anteriores.
  // Añade únicamente columnas ausentes; nunca borra ni reemplaza datos.
  const columnas = {
    sabados: {
      hora: 'TEXT',
      titulo: "TEXT NOT NULL DEFAULT 'Sábado'",
      descripcion: 'TEXT',
      categoria: "TEXT NOT NULL DEFAULT 'Cuaresma'",
      estado: "TEXT NOT NULL DEFAULT 'abierto'",
      creado_por: 'INTEGER',
    },
    asistencias_sabado: {
      asiste: 'INTEGER NOT NULL DEFAULT 1',
      acompanantes: 'INTEGER NOT NULL DEFAULT 0',
      detalle_acompanantes: 'TEXT',
      alergias: "TEXT NOT NULL DEFAULT ''",
      observaciones: 'TEXT',
      actualizado: "TEXT NOT NULL DEFAULT ''",
    },
    consumos_sabado: {
      copas: 'INTEGER NOT NULL DEFAULT 0',
      refrescos: 'INTEGER NOT NULL DEFAULT 0',
      actualizado: "TEXT NOT NULL DEFAULT ''",
    },
  };
  etapa = 'comprobar_columnas_compatibilidad'; migracion = null;
  for (const [tabla, campos] of Object.entries(columnas)) {
    for (const [columna, definicion] of Object.entries(campos)) {
      await ensureColumn(db, tabla, columna, definicion);
    }
  }

  // Copia histórica de alergias a las tablas nuevas una sola vez.
  etapa = 'comprobar_migracion_alergias';
  const migradas = await db.prepare("SELECT valor FROM meta WHERE clave='lts_alergias_migradas'").first();
  if (!migradas) {
    etapa = 'migrar_alergias_perfil';
    await db.prepare(`INSERT OR IGNORE INTO lts_perfil_alergias(hermana_id,alergias,observaciones)
      SELECT hermana_id,COALESCE(alergias,''),observaciones FROM alergias_hermanas`).run();
    etapa = 'migrar_alergias_evento';
    await db.prepare(`INSERT OR IGNORE INTO lts_alergias_evento(sabado_id,hermana_id,persona_tipo,persona_numero,alergias,observaciones)
      SELECT sabado_id,hermana_id,'hermana',0,COALESCE(alergias,''),observaciones
      FROM asistencias_sabado
      WHERE COALESCE(alergias,'')<>'' OR COALESCE(observaciones,'')<>''`).run();
    etapa = 'marcar_migracion_alergias_completada';
    await db.prepare("INSERT OR REPLACE INTO meta(clave,valor) VALUES('lts_alergias_migradas','1')").run();
  }
  } catch (e) {
    console.error('[SCHEMA_DIAGNOSTICO] ' + JSON.stringify({ etapa, migracion, sentenciasLote,
      name: e?.name || 'Error', message: e?.message || String(e), stack: e?.stack || null }));
    throw e;
  }
}
