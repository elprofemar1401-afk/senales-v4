# App Señales V4 (PWA, solo simulación)

App web instalable en el celular. Corre todo en el navegador con datos públicos de Binance:
- `v4.js`: motor V4 en JavaScript (réplica exacta de `sistema_v4/reglas_v4.py` y `papel_diario.py`; verificado día por día y con 631 operaciones simuladas 2025–2026).
- `index.html`: precios en vivo (WebSocket data-stream.binance.vision / stream.binance.com), señal al cierre, "si cerrara ahora", carteras en papel V4 y Conservadora, alertas.
- `sw.js`: funciona sin conexión, revisión periódica (Android Chrome instalada) y notificaciones.
- Necesita un sitio HTTPS (las páginas de Claude bloquean conexiones a Binance).
Para publicar cambios: subir los archivos de esta carpeta al hosting y subir `VERSION` en sw.js.
