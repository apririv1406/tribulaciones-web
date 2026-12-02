-- Regularización del cierre de tesorería del 15/11/2026
-- Ejecutar en Cloudflare D1 Console sobre la base de datos de producción.
-- No incluye los ingresos pendientes de Laura Bascón ni Beatriz Cuenca.
-- Los 25,00 € de Papeletas (14/11) ya son anteriores al cierre y NO se descuentan otra vez.

-- 1) Corregir el cierre histórico con el efectivo realmente contado el 15/11.
-- Banco: 10.200,91 € | Nuria: 561,97 € | Alejandra: 279,23 €
-- Efectivo total: 841,20 € | Total contado: 11.042,11 €
-- Diferencia frente al libro (10.993,16 €): +48,95 €
UPDATE tesoreria_cuadres
SET banco_centimos = 1020091,
    caja_centimos = 84120,
    saldo_libro_centimos = 1099316,
    diferencia_centimos = 4895,
    detalle_json = '{"total_real_centimos":1104211,"caja_nuria_centimos":56197,"caja_alejandra_centimos":27923,"caja_alejandra_estado":"confirmado","nota":"Recuento confirmado a 15 de noviembre de 2026. Efectivo: 561,97 € de Nuria y 279,23 € de Alejandra."}'
WHERE fecha = '2026-11-15'
  AND titulo = 'Recuento · 15 de noviembre de 2026';

-- 2) Registrar los dos gastos posteriores al cierre, pagados desde Caja fuerte.
-- Se comprueba fecha + concepto + importe + cuenta para evitar duplicarlos si
-- ya fueron introducidos desde la web por alguna hermana.
INSERT INTO movimientos
  (tipo, fecha, concepto, categoria, importe_centimos, cuenta, estado, import_key)
SELECT
  'gasto', '2026-11-21', 'Décimos (2) Cofradía Navidad 26',
  'Otros gastos', 4600, 'Caja fuerte', 'confirmado',
  'regularizacion:2026-11-21:decimos-navidad-26'
WHERE NOT EXISTS (
  SELECT 1 FROM movimientos
  WHERE tipo='gasto' AND fecha='2026-11-21'
    AND concepto='Décimos (2) Cofradía Navidad 26'
    AND importe_centimos=4600 AND cuenta='Caja fuerte'
);

INSERT INTO movimientos
  (tipo, fecha, concepto, categoria, importe_centimos, cuenta, estado, import_key)
SELECT
  'gasto', '2026-11-21', 'Comunidad',
  'Otros', 26900, 'Caja fuerte', 'confirmado',
  'regularizacion:2026-11-21:comunidad'
WHERE NOT EXISTS (
  SELECT 1 FROM movimientos
  WHERE tipo='gasto' AND fecha='2026-11-21'
    AND concepto='Comunidad'
    AND importe_centimos=26900 AND cuenta='Caja fuerte'
);

-- 3) Comprobación: el cierre debe mostrar 841,20 € de caja y +48,95 €.
SELECT id, fecha, titulo, banco_centimos, caja_centimos,
       saldo_libro_centimos, diferencia_centimos, detalle_json
FROM tesoreria_cuadres
WHERE fecha='2026-11-15'
  AND titulo='Recuento · 15 de noviembre de 2026';

-- 4) Comprobación: estos dos gastos deben aparecer una sola vez.
SELECT fecha, concepto, categoria, importe_centimos, cuenta, estado
FROM movimientos
WHERE fecha='2026-11-21'
  AND concepto IN ('Décimos (2) Cofradía Navidad 26', 'Comunidad')
ORDER BY concepto;

-- El efectivo tras los gastos posteriores al cierre es 526,20 €:
-- 841,20 € - 46,00 € - 269,00 € = 526,20 €.
-- El saldo de caja se obtiene en la web al incorporar los movimientos.
