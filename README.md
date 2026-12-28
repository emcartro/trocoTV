# LocalWebtor — Reproductor Torrent Local

Reproductor de torrents 100% local en el navegador inspirado en **Webtor.io**, construido con **Node.js + Express + WebTorrent**.

## Características

- **Soporte completo de BitTorrent (DHT, UDP/HTTP/WS trackers, PEX)** desde tu máquina local.
- **Compatible con URLs tipo Webtor**: abre directamente `http://localhost:3000/es/<infoHash>` o pega un enlace Magnet, un InfoHash de 40 caracteres, una URL de Webtor o arrastra un archivo `.torrent`.
- **Streaming instantáneo con HTTP Range (206 Partial Content)**: adelanta o retrocede el video sin esperar a que termine la descarga.
- **Subtítulos `.srt` y `.vtt`**: detecta subtítulos dentro del torrent y permite cargar subtítulos locales (convierte `.srt` a WebVTT automáticamente).
- **Integración con VLC / IINA / mpv**: botón para descargar playlist `.m3u` o copiar la URL HTTP de stream local (ideal para MKV con audio AC3/DTS o video HEVC).
- **Telemetría en vivo**: velocidad de descarga/subida, peers conectados, progreso total y por archivo, tiempo estimado y limpieza de caché con un clic.

## Uso

```bash
cd torrent-player
npm install
npm start
```

Luego abre en tu navegador:
- Inicio: `http://localhost:3000`
- Directo con un InfoHash (como Webtor): `http://localhost:3000/es/73474d1db4f4a06bf949bd6e5b7fe8f6358752b4`

## Variables de entorno opcionales

- `PORT`: puerto del servidor (por defecto `3000`).
- `DOWNLOAD_DIR`: carpeta temporal de descarga (por defecto `<tmpdir>/local-webtor-cache`).
