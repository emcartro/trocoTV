import express from 'express';
import multer from 'multer';
import WebTorrent from 'webtorrent';
import mime from 'mime-types';
import ffmpegPath from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import {
  getLocalLanIp,
  discoverDlnaDevices,
  dlnaCast,
  dlnaPlay,
  dlnaPause,
  dlnaStop,
  dlnaSeek,
  dlnaGetStatus
} from './dlna.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || path.join(os.tmpdir(), 'local-webtor-cache');
const SAVED_DIR = process.env.SAVED_DIR || path.join(__dirname, 'downloads');
const ffprobePath = ffprobeStatic.path;

fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
fs.mkdirSync(SAVED_DIR, { recursive: true });

const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://tracker.bittor.pw:1337/announce',
  'udp://public.popcorn-tracker.org:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://open.demonii.com:1337/announce',
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.fastcast.nz'
];

const client = new WebTorrent();
const probeCache = new Map();
const saveJobs = new Map(); // filename -> { filename, infoHash, fileIndex, totalBytes, savedBytes, progress, status, error }

client.on('error', (err) => {
  console.error('[WebTorrent Error]', err.message || err);
});

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }
});

const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.ogv', '.ts']);
const AUDIO_EXTS = new Set(['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac', '.opus']);
const SUBTITLE_EXTS = new Set(['.srt', '.vtt']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg']);
const TEXT_EXTS = new Set(['.txt', '.nfo', '.md', '.json', '.log']);

const BROWSER_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);
const COPYABLE_VIDEO_CODECS = new Set(['h264', 'hevc', 'h265', 'vp9', 'av1']);
const TEXT_SUBTITLE_CODECS = new Set(['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);

function classifyFile(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (SUBTITLE_EXTS.has(ext)) return 'subtitle';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (TEXT_EXTS.has(ext)) return 'text';
  return 'other';
}

function getStreamMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.mkv') return 'video/webm';
  if (ext === '.mp4' || ext === '.m4v') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mov') return 'video/mp4';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.m4a') return 'audio/mp4';
  if (ext === '.flac') return 'audio/flac';
  if (ext === '.ogg') return 'audio/ogg';
  if (ext === '.wav') return 'audio/wav';
  return mime.lookup(filename) || 'application/octet-stream';
}

function normalizeSource(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) return null;

  if (/^[a-fA-F0-9]{40}$/.test(input)) {
    const hash = input.toLowerCase();
    const tr = DEFAULT_TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
    return `magnet:?xt=urn:btih:${hash}${tr}`;
  }

  if (/^[A-Z2-7]{32}$/i.test(input)) {
    const tr = DEFAULT_TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
    return `magnet:?xt=urn:btih:${input}${tr}`;
  }

  const urlHashMatch = input.match(/webtor\.io\/(?:[a-z]{2}\/)?([a-fA-F0-9]{40})/i);
  if (urlHashMatch) {
    const hash = urlHashMatch[1].toLowerCase();
    const tr = DEFAULT_TRACKERS.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
    return `magnet:?xt=urn:btih:${hash}${tr}`;
  }

  if (input.toLowerCase().startsWith('magnet:?')) {
    return input;
  }

  // Direct http(s) URL pointing to a .torrent file
  if (/^https?:\/\/.+\.torrent(\?.*)?$/i.test(input)) {
    return input;
  }

  return null;
}

function extractHashFromMagnet(magnet) {
  const match = String(magnet).match(/btih:([a-fA-F0-9]{40})/i);
  return match ? match[1].toLowerCase() : null;
}

function serializeTorrent(torrent) {
  const files = (torrent.files || []).map((file, index) => ({
    index,
    name: file.name,
    path: file.path,
    length: file.length,
    downloaded: file.downloaded,
    progress: file.progress,
    type: classifyFile(file.name),
    ext: path.extname(file.name).toLowerCase()
  }));

  return {
    infoHash: torrent.infoHash,
    name: torrent.name || `Torrent ${torrent.infoHash.slice(0, 8)}`,
    ready: Boolean(torrent.ready && torrent.files && torrent.files.length > 0),
    magnetURI: torrent.magnetURI,
    length: torrent.length || 0,
    downloaded: torrent.downloaded || 0,
    uploaded: torrent.uploaded || 0,
    downloadSpeed: torrent.downloadSpeed || 0,
    uploadSpeed: torrent.uploadSpeed || 0,
    progress: Number.isFinite(torrent.progress) ? torrent.progress : 0,
    ratio: Number.isFinite(torrent.ratio) ? torrent.ratio : 0,
    numPeers: torrent.numPeers || 0,
    timeRemaining: Number.isFinite(torrent.timeRemaining) ? torrent.timeRemaining : null,
    done: Boolean(torrent.done),
    files
  };
}

function findTorrent(infoHash) {
  const hash = String(infoHash || '').toLowerCase();
  return client.torrents.find((t) => t.infoHash && t.infoHash.toLowerCase() === hash) || null;
}

function addTorrentToClient(source) {
  return new Promise((resolve, reject) => {
    if (typeof source === 'string') {
      const hash = extractHashFromMagnet(source);
      if (hash) {
        const existing = findTorrent(hash);
        if (existing) return resolve(existing);
      }
    }

    try {
      const torrent = client.add(source, {
        path: DOWNLOAD_DIR,
        announce: DEFAULT_TRACKERS
      });

      torrent.on('error', (err) => {
        console.error(`[Torrent ${torrent.infoHash || 'unknown'} Error]`, err.message || err);
      });

      torrent.once('metadata', () => {
        console.log(`[Metadata Ready] ${torrent.name} (${torrent.infoHash}) - ${torrent.files.length} archivos`);
      });

      if (torrent.infoHash) {
        resolve(torrent);
      } else {
        torrent.once('infoHash', () => resolve(torrent));
      }
    } catch (err) {
      reject(err);
    }
  });
}

function srtToVtt(srtText) {
  const cleaned = srtText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${cleaned}`;
}

function formatTrackLabel(lang, title, codec, channels) {
  const parts = [];
  if (lang && lang !== 'und') parts.push(lang.toUpperCase());
  if (title) parts.push(title);
  if (parts.length === 0) parts.push('Pista');
  const tech = [];
  if (codec) tech.push(codec.toUpperCase());
  if (channels) tech.push(channels === 6 ? '5.1' : channels === 8 ? '7.1' : `${channels}ch`);
  return tech.length ? `${parts.join(' · ')} (${tech.join(' ')})` : parts.join(' · ');
}

function probeMediaSource(cacheKey, inputSource, filename) {
  if (probeCache.has(cacheKey)) {
    return probeCache.get(cacheKey);
  }

  const promise = new Promise((resolve, reject) => {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      '-probesize', '10000000',
      '-analyzeduration', '10000000',
      inputSource
    ];

    const proc = spawn(ffprobePath, args);
    const chunks = [];
    const errChunks = [];

    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('Tiempo de espera agotado al analizar el archivo multimedia.'));
    }, 30000);

    proc.stdout.on('data', (c) => chunks.push(c));
    proc.stderr.on('data', (c) => errChunks.push(c));
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(`ffprobe falló (código ${code}): ${Buffer.concat(errChunks).toString('utf8')}`));
      }

      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const streams = data.streams || [];
        const duration = parseFloat(data.format?.duration) || 0;

        const videoStream = streams.find(
          (s) => s.codec_type === 'video' && (!s.disposition || !s.disposition.attached_pic)
        );
        const videoCodec = (videoStream?.codec_name || '').toLowerCase();

        const audioTracks = streams
          .filter((s) => s.codec_type === 'audio')
          .map((s, idx) => {
            const codec = (s.codec_name || '').toLowerCase();
            const lang = s.tags?.language || s.tags?.LANGUAGE || '';
            const title = s.tags?.title || s.tags?.TITLE || '';
            return {
              index: idx,
              streamIndex: s.index,
              codec,
              channels: s.channels || 2,
              language: lang,
              title,
              browserSupported: BROWSER_AUDIO_CODECS.has(codec),
              label: formatTrackLabel(lang, title, codec, s.channels)
            };
          });

        const subtitleTracks = streams
          .filter((s) => s.codec_type === 'subtitle')
          .map((s, idx) => {
            const codec = (s.codec_name || '').toLowerCase();
            const lang = s.tags?.language || s.tags?.LANGUAGE || '';
            const title = s.tags?.title || s.tags?.TITLE || '';
            return {
              index: idx,
              streamIndex: s.index,
              codec,
              language: lang,
              title,
              isText: TEXT_SUBTITLE_CODECS.has(codec),
              label: formatTrackLabel(lang, title, codec)
            };
          });

        const ext = path.extname(filename).toLowerCase();
        const defaultAudioUnsupported = audioTracks.length > 0 && !audioTracks[0].browserSupported;
        const needsTranscode =
          defaultAudioUnsupported ||
          ext === '.mkv' ||
          ext === '.avi' ||
          ext === '.ts' ||
          audioTracks.length > 1;

        resolve({
          duration,
          video: videoStream
            ? {
                codec: videoCodec,
                width: videoStream.width || 0,
                height: videoStream.height || 0,
                canCopy: COPYABLE_VIDEO_CODECS.has(videoCodec)
              }
            : null,
          audioTracks,
          subtitleTracks,
          needsTranscode
        });
      } catch (err) {
        reject(err);
      }
    });
  }).catch((err) => {
    probeCache.delete(cacheKey);
    throw err;
  });

  probeCache.set(cacheKey, promise);
  return promise;
}

function probeMediaFile(infoHash, fileIndex, filename) {
  const cacheKey = `${infoHash.toLowerCase()}:${fileIndex}`;
  const streamUrl = `http://127.0.0.1:${PORT}/api/torrents/${infoHash}/stream/${fileIndex}`;
  return probeMediaSource(cacheKey, streamUrl, filename);
}

function resolveSavedFilePath(rawName) {
  const safeName = path.basename(String(rawName || ''));
  if (!safeName || safeName === '.' || safeName === '..') return null;
  const fullPath = path.resolve(SAVED_DIR, safeName);
  if (!fullPath.startsWith(path.resolve(SAVED_DIR) + path.sep)) return null;
  return { safeName, fullPath };
}

function streamFfmpegTranscode(req, res, inputSource, videoCodec, { audioTrack = 0, start = 0, videoMode = 'copy' } = {}) {
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (start > 0) {
    args.push('-noaccurate_seek', '-ss', String(start));
  }
  args.push('-i', inputSource, '-map', '0:v:0', '-map', `0:a:${audioTrack}?`);

  if (videoMode !== 'h264' && (videoCodec === 'hevc' || videoCodec === 'h265')) {
    args.push('-c:v', 'copy', '-tag:v', 'hvc1');
  } else if (videoMode !== 'h264' && COPYABLE_VIDEO_CODECS.has(videoCodec)) {
    args.push('-c:v', 'copy');
  } else {
    args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '23', '-pix_fmt', 'yuv420p');
  }

  args.push(
    '-c:a', 'aac',
    '-ac', '2',
    '-b:a', '192k',
    '-af', 'aresample=async=1',
    '-max_muxing_queue_size', '1024',
    '-f', 'mp4',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1'
  );

  res.writeHead(200, {
    'Content-Type': 'video/mp4',
    'Cache-Control': 'no-store'
  });

  const proc = spawn(ffmpegPath, args);
  proc.stdout.pipe(res);

  proc.stderr.on('data', (chunk) => {
    const msg = chunk.toString('utf8').trim();
    if (msg) console.error('[ffmpeg transcode]', msg);
  });

  const cleanup = () => {
    if (!proc.killed) proc.kill('SIGKILL');
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
  proc.on('error', (err) => {
    console.error('[ffmpeg spawn error]', err.message);
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
}

function streamFfmpegSubtitle(req, res, inputSource, subIndex, start = 0) {
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (start > 0) {
    args.push('-noaccurate_seek', '-ss', String(start));
  }
  args.push(
    '-i', inputSource,
    '-map', `0:s:${subIndex}`,
    '-c:s', 'webvtt',
    '-f', 'webvtt',
    '-flush_packets', '1',
    'pipe:1'
  );

  res.writeHead(200, {
    'Content-Type': 'text/vtt; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no'
  });

  const proc = spawn(ffmpegPath, args);
  proc.stdout.pipe(res);

  const cleanup = () => {
    if (!proc.killed) proc.kill('SIGKILL');
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
  proc.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
}

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';

function normalizeAddonBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  // Remove trailing /manifest.json or trailing slash
  const cleaned = trimmed.replace(/\/manifest\.json\/?$/i, '').replace(/\/+$/, '');
  return cleaned;
}

// --- STREMIO CATALOG (CINEMETA) & ADD-ON PROTOCOL PROXY ROUTES ---

const COUNTRY_ALIASES = {
  espana: ['spain', 'españa'],
  mexico: ['mexico', 'méxico'],
  eeuu: ['united states', 'usa', 'u.s.a'],
  usa: ['united states', 'usa'],
  'estados unidos': ['united states', 'usa'],
  'reino unido': ['united kingdom', 'uk'],
  inglaterra: ['united kingdom', 'uk'],
  francia: ['france'],
  alemania: ['germany'],
  italia: ['italy'],
  japon: ['japan'],
  corea: ['south korea', 'korea'],
  brasil: ['brazil'],
  canada: ['canada'],
  argentina: ['argentina'],
  colombia: ['colombia'],
  india: ['india']
};

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function matchesYearFilter(meta, yearFilter) {
  if (!yearFilter) return true;
  const raw = String(meta.year || meta.releaseInfo || '');
  const years = raw.match(/\d{4}/g)?.map(Number) || [];
  if (years.length === 0) return false;

  const rangeMatch = yearFilter.match(/^(\d{4})\s*-\s*(\d{4})$/);
  if (rangeMatch) {
    const minY = Number(rangeMatch[1]);
    const maxY = Number(rangeMatch[2]);
    return years.some((y) => y >= minY && y <= maxY);
  }
  const exact = parseInt(yearFilter, 10);
  if (!Number.isNaN(exact)) {
    return years.includes(exact);
  }
  return raw.includes(yearFilter);
}

function matchesCountryFilter(meta, countryFilter) {
  if (!countryFilter) return true;
  const normFilter = normalizeText(countryFilter);
  const metaCountry = normalizeText(meta.country || '');
  if (!metaCountry) return false;

  const candidates = COUNTRY_ALIASES[normFilter] || [normFilter];
  return candidates.some((c) => metaCountry.includes(normalizeText(c)));
}

app.get('/api/catalog/:type/:catalogId', async (req, res) => {
  const { type, catalogId } = req.params;
  if (!['movie', 'series'].includes(type)) {
    return res.status(400).json({ error: 'Tipo de catálogo inválido.' });
  }
  const search = String(req.query.search || '').trim();
  const genre = String(req.query.genre || '').trim();
  const skip = parseInt(req.query.skip, 10) || 0;

  let targetUrl;
  if (search) {
    targetUrl = `${CINEMETA_BASE}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(catalogId)}/search=${encodeURIComponent(search)}.json`;
  } else if (genre) {
    targetUrl = `${CINEMETA_BASE}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(catalogId)}/genre=${encodeURIComponent(genre)}.json`;
  } else if (skip > 0) {
    targetUrl = `${CINEMETA_BASE}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(catalogId)}/skip=${skip}.json`;
  } else {
    targetUrl = `${CINEMETA_BASE}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(catalogId)}.json`;
  }

  try {
    const upstream = await fetch(targetUrl, { signal: AbortSignal.timeout(12000) });
    if (!upstream.ok) return res.status(upstream.status).json({ error: 'Error consultando Cinemeta.' });
    const data = await upstream.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message || 'No se pudo conectar con Cinemeta.' });
  }
});

// Multi-criteria catalog filter (type, genre, year, director, actor, country, search)
app.get('/api/discover', async (req, res) => {
  const typeParam = String(req.query.type || 'all').toLowerCase();
  const types = typeParam === 'movie' ? ['movie'] : typeParam === 'series' ? ['series'] : ['movie', 'series'];
  const genre = String(req.query.genre || '').trim();
  const year = String(req.query.year || '').trim();
  const director = String(req.query.director || '').trim();
  const actor = String(req.query.actor || '').trim();
  const country = String(req.query.country || '').trim();
  const search = String(req.query.search || '').trim();

  const urls = [];
  for (const t of types) {
    if (search) {
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/top/search=${encodeURIComponent(search)}.json` });
    } else if (genre) {
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/top/genre=${encodeURIComponent(genre)}.json` });
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/imdbRating/genre=${encodeURIComponent(genre)}.json` });
    } else {
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/top.json` });
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/top/skip=50.json` });
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/imdbRating.json` });
    }
    // Also query Cinemeta search for director/actor names to expand matches beyond top 100
    if (director && !search) {
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/top/search=${encodeURIComponent(director)}.json` });
    }
    if (actor && !search) {
      urls.push({ type: t, url: `${CINEMETA_BASE}/catalog/${t}/top/search=${encodeURIComponent(actor)}.json` });
    }
  }

  try {
    const responses = await Promise.all(
      urls.map(async ({ type, url }) => {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
          if (!r.ok) return [];
          const d = await r.json();
          return (d.metas || []).map((m) => ({ ...m, type: m.type || type }));
        } catch {
          return [];
        }
      })
    );

    const seen = new Set();
    const pool = [];
    for (const batch of responses) {
      for (const m of batch) {
        const key = `${m.type}:${m.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          pool.push(m);
        }
      }
    }

    const normGenre = normalizeText(genre);
    const normDirector = normalizeText(director);
    const normActor = normalizeText(actor);

    const filtered = pool.filter((m) => {
      if (normGenre) {
        const genres = (m.genres || m.genre || []).map(normalizeText);
        if (!genres.some((g) => g.includes(normGenre))) return false;
      }
      if (year && !matchesYearFilter(m, year)) return false;
      if (normDirector) {
        const dirs = (Array.isArray(m.director) ? m.director : [m.director]).map(normalizeText);
        if (!dirs.some((d) => d.includes(normDirector))) return false;
      }
      if (normActor) {
        const actors = (Array.isArray(m.cast) ? m.cast : [m.cast]).map(normalizeText);
        if (!actors.some((a) => a.includes(normActor))) return false;
      }
      if (country && !matchesCountryFilter(m, country)) return false;
      return true;
    });

    res.json({ total: filtered.length, metas: filtered.slice(0, 60) });
  } catch (err) {
    res.status(502).json({ error: err.message || 'Error al filtrar el catálogo.' });
  }
});

app.get('/api/meta/:type/:id', async (req, res) => {
  const { type, id } = req.params;
  if (!['movie', 'series'].includes(type)) {
    return res.status(400).json({ error: 'Tipo inválido.' });
  }
  const targetUrl = `${CINEMETA_BASE}/meta/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
  try {
    const upstream = await fetch(targetUrl, { signal: AbortSignal.timeout(12000) });
    if (!upstream.ok) return res.status(upstream.status).json({ error: 'Metadatos no encontrados.' });
    const data = await upstream.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message || 'No se pudieron obtener los metadatos.' });
  }
});

app.get('/api/addon/manifest', async (req, res) => {
  const baseUrl = normalizeAddonBaseUrl(req.query.url);
  if (!baseUrl) {
    return res.status(400).json({ error: 'URL de manifest.json inválida.' });
  }
  try {
    const upstream = await fetch(`${baseUrl}/manifest.json`, { signal: AbortSignal.timeout(10000) });
    if (!upstream.ok) return res.status(upstream.status).json({ error: `El complemento respondió HTTP ${upstream.status}` });
    const manifest = await upstream.json();
    if (!manifest || !manifest.id || !manifest.name) {
      return res.status(400).json({ error: 'El JSON recibido no es un manifest válido de Stremio.' });
    }
    res.json({ baseUrl, manifest });
  } catch (err) {
    res.status(502).json({ error: err.message || 'No se pudo cargar el manifest del complemento.' });
  }
});

app.get('/api/addon/streams', async (req, res) => {
  const baseUrl = normalizeAddonBaseUrl(req.query.baseUrl);
  const type = String(req.query.type || '');
  const id = String(req.query.id || '');
  if (!baseUrl || !['movie', 'series'].includes(type) || !id) {
    return res.status(400).json({ error: 'Parámetros inválidos.' });
  }

  const targetUrl = `${baseUrl}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
  try {
    const upstream = await fetch(targetUrl, { signal: AbortSignal.timeout(15000) });
    if (!upstream.ok) return res.status(upstream.status).json({ streams: [] });
    const data = await upstream.json();
    res.json({ streams: Array.isArray(data?.streams) ? data.streams : [] });
  } catch (err) {
    res.status(502).json({ streams: [], error: err.message });
  }
});

// --- API ROUTES ---

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    activeTorrents: client.torrents.length,
    downloadDir: DOWNLOAD_DIR,
    ffmpegReady: Boolean(ffmpegPath && ffprobePath)
  });
});

app.get('/api/torrents', (_req, res) => {
  res.json({
    torrents: client.torrents.map(serializeTorrent)
  });
});

// Add torrent by magnet / infoHash / webtor URL / direct .torrent URL
app.post('/api/torrents', async (req, res) => {
  const normalized = normalizeSource(req.body?.source);
  if (!normalized) {
    return res.status(400).json({
      error: 'Formato inválido. Ingresa un enlace Magnet, un InfoHash (40 caracteres), una URL de Webtor o una URL directa a un archivo .torrent.'
    });
  }

  try {
    let sourceToAdd = normalized;
    if (/^https?:\/\//i.test(normalized)) {
      const upstream = await fetch(normalized, { signal: AbortSignal.timeout(15000) });
      if (!upstream.ok) {
        return res.status(upstream.status).json({ error: `No se pudo descargar el .torrent (HTTP ${upstream.status}).` });
      }
      sourceToAdd = Buffer.from(await upstream.arrayBuffer());
    }
    const torrent = await addTorrentToClient(sourceToAdd);
    res.json(serializeTorrent(torrent));
  } catch (err) {
    res.status(500).json({ error: err.message || 'No se pudo cargar el torrent.' });
  }
});

app.post('/api/torrents/upload', upload.single('torrent'), async (req, res) => {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: 'No se recibió ningún archivo .torrent.' });
  }

  try {
    const torrent = await addTorrentToClient(req.file.buffer);
    res.json(serializeTorrent(torrent));
  } catch (err) {
    res.status(500).json({ error: err.message || 'Archivo .torrent inválido o dañado.' });
  }
});

app.get('/api/torrents/:infoHash', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent) {
    return res.status(404).json({ error: 'Torrent no encontrado en la sesión actual.' });
  }
  res.json(serializeTorrent(torrent));
});

app.delete('/api/torrents/:infoHash', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent) {
    return res.status(404).json({ error: 'Torrent no encontrado.' });
  }

  const hashLower = torrent.infoHash.toLowerCase();
  for (const key of probeCache.keys()) {
    if (key.startsWith(`${hashLower}:`)) probeCache.delete(key);
  }

  const destroyStore = req.query.deleteFiles !== 'false';
  torrent.destroy({ destroyStore }, (err) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ ok: true, infoHash: req.params.infoHash });
  });
});

// Probe media tracks (video, audio, embedded subtitles, duration)
app.get('/api/torrents/:infoHash/probe/:fileIndex', async (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) {
    return res.status(404).json({ error: 'Torrent no disponible.' });
  }

  const fileIndex = Number(req.params.fileIndex);
  const file = torrent.files[fileIndex];
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado.' });
  }

  file.select();

  try {
    const info = await probeMediaFile(torrent.infoHash, fileIndex, file.name);
    res.json(info);
  } catch (err) {
    console.error('[Probe Error]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Real-time remux & audio transcoding to fragmented MP4 (AAC stereo audio + H.264/HEVC video)
app.get('/api/torrents/:infoHash/transcode/:fileIndex', async (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) {
    return res.status(404).json({ error: 'Torrent no disponible.' });
  }

  const fileIndex = Number(req.params.fileIndex);
  const file = torrent.files[fileIndex];
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado.' });
  }

  file.select();

  const audioTrack = Math.max(0, parseInt(req.query.audioTrack, 10) || 0);
  const start = Math.max(0, parseFloat(req.query.start) || 0);
  const videoMode = req.query.videoMode === 'h264' ? 'h264' : 'copy';

  let videoCodec = '';
  try {
    const probe = await probeMediaFile(torrent.infoHash, fileIndex, file.name);
    videoCodec = probe.video?.codec || '';
  } catch {
    // fallback to h264 if probe failed
  }

  const streamUrl = `http://127.0.0.1:${PORT}/api/torrents/${torrent.infoHash}/stream/${fileIndex}`;
  const args = ['-hide_banner', '-loglevel', 'error'];

  if (start > 0) {
    args.push('-noaccurate_seek', '-ss', String(start));
  }

  args.push('-i', streamUrl);
  args.push('-map', '0:v:0');
  args.push('-map', `0:a:${audioTrack}?`);

  if (videoMode !== 'h264' && (videoCodec === 'hevc' || videoCodec === 'h265')) {
    args.push('-c:v', 'copy', '-tag:v', 'hvc1');
  } else if (videoMode !== 'h264' && COPYABLE_VIDEO_CODECS.has(videoCodec)) {
    args.push('-c:v', 'copy');
  } else {
    args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '23', '-pix_fmt', 'yuv420p');
  }

  args.push(
    '-c:a', 'aac',
    '-ac', '2',
    '-b:a', '192k',
    '-af', 'aresample=async=1',
    '-max_muxing_queue_size', '1024',
    '-f', 'mp4',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1'
  );

  res.writeHead(200, {
    'Content-Type': 'video/mp4',
    'Cache-Control': 'no-store'
  });

  const proc = spawn(ffmpegPath, args);
  proc.stdout.pipe(res);

  proc.stderr.on('data', (chunk) => {
    const msg = chunk.toString('utf8').trim();
    if (msg) console.error('[ffmpeg transcode]', msg);
  });

  const cleanup = () => {
    if (!proc.killed) {
      proc.kill('SIGKILL');
    }
  };

  req.on('close', cleanup);
  res.on('close', cleanup);
  proc.on('error', (err) => {
    console.error('[ffmpeg spawn error]', err.message);
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
});

// Stream embedded subtitle track progressively as WebVTT from any seek offset
app.get('/api/torrents/:infoHash/embedded-sub/:fileIndex/:subIndex', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) {
    return res.status(404).send('Torrent no listo.');
  }

  const fileIndex = Number(req.params.fileIndex);
  const subIndex = Math.max(0, parseInt(req.params.subIndex, 10) || 0);
  const start = Math.max(0, parseFloat(req.query.start) || 0);
  const file = torrent.files[fileIndex];
  if (!file) {
    return res.status(404).send('Archivo no encontrado.');
  }

  file.select();

  const streamUrl = `http://127.0.0.1:${PORT}/api/torrents/${torrent.infoHash}/stream/${fileIndex}`;
  const args = ['-hide_banner', '-loglevel', 'error'];

  if (start > 0) {
    args.push('-noaccurate_seek', '-ss', String(start));
  }

  args.push(
    '-i', streamUrl,
    '-map', `0:s:${subIndex}`,
    '-c:s', 'webvtt',
    '-f', 'webvtt',
    '-flush_packets', '1',
    'pipe:1'
  );

  res.writeHead(200, {
    'Content-Type': 'text/vtt; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no'
  });

  const proc = spawn(ffmpegPath, args);
  proc.stdout.pipe(res);

  proc.stderr.on('data', (chunk) => {
    const msg = chunk.toString('utf8').trim();
    if (msg) console.error('[ffmpeg sub]', msg);
  });

  const cleanup = () => {
    if (!proc.killed) proc.kill('SIGKILL');
  };

  req.on('close', cleanup);
  res.on('close', cleanup);
  proc.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
});

// Direct stream or download a file from torrent with HTTP Range support
app.get('/api/torrents/:infoHash/stream/:fileIndex', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) {
    return res.status(404).json({ error: 'Torrent no disponible o esperando metadatos.' });
  }

  const fileIndex = Number(req.params.fileIndex);
  const file = torrent.files[fileIndex];
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado en el torrent.' });
  }

  file.select();

  const fileSize = file.length;
  const isDownload = req.query.download === '1';
  const isDlna = req.query.dlna === '1';
  const contentType = isDownload
    ? (mime.lookup(file.name) || 'application/octet-stream')
    : isDlna && path.extname(file.name).toLowerCase() === '.mkv'
      ? 'video/x-matroska'
      : getStreamMimeType(file.name);

  if (isDownload) {
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  }
  if (isDlna) {
    res.setHeader('transferMode.dlna.org', 'Streaming');
    res.setHeader('contentFeatures.dlna.org', 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000');
    if (req.query.subUrl) {
      res.setHeader('CaptionInfo.sec', String(req.query.subUrl));
    }
  }

  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }

    let start = match[1] ? parseInt(match[1], 10) : 0;
    let end = match[2] ? parseInt(match[2], 10) : fileSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }

    end = Math.min(end, fileSize - 1);
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });

    if (req.method === 'HEAD') return res.end();

    const stream = file.createReadStream({ start, end });
    stream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(500).end(err.message);
      } else {
        res.destroy();
      }
    });
    req.on('close', () => {
      stream.destroy();
    });
    stream.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });

    if (req.method === 'HEAD') return res.end();

    const stream = file.createReadStream();
    stream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(500).end(err.message);
      } else {
        res.destroy();
      }
    });
    req.on('close', () => {
      stream.destroy();
    });
    stream.pipe(res);
  }
});

// Serve external subtitles inside torrent (.vtt or auto-converted .srt -> .vtt)
app.get('/api/torrents/:infoHash/subtitles/:fileIndex', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) {
    return res.status(404).send('Torrent no listo.');
  }

  const file = torrent.files[Number(req.params.fileIndex)];
  if (!file) {
    return res.status(404).send('Subtítulo no encontrado.');
  }

  file.select();
  const chunks = [];
  const stream = file.createReadStream();

  stream.on('data', (chunk) => chunks.push(chunk));
  stream.on('error', (err) => {
    if (!res.headersSent) res.status(500).send(err.message);
  });
  stream.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const ext = path.extname(file.name).toLowerCase();
    const vtt = ext === '.srt' ? srtToVtt(raw) : raw;
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.send(vtt);
  });
});

// Generate M3U playlist for VLC / IINA / mpv
app.get('/api/torrents/:infoHash/playlist.m3u', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) {
    return res.status(404).send('Torrent no listo.');
  }

  const origin = `${req.protocol}://${req.get('host')}`;
  const fileIndexParam = req.query.fileIndex;

  let targetFiles = torrent.files.map((f, index) => ({ f, index }));
  if (fileIndexParam !== undefined) {
    const idx = Number(fileIndexParam);
    targetFiles = targetFiles.filter((item) => item.index === idx);
  } else {
    targetFiles = targetFiles.filter((item) => {
      const type = classifyFile(item.f.name);
      return type === 'video' || type === 'audio';
    });
  }

  const lines = ['#EXTM3U'];
  for (const { f, index } of targetFiles) {
    lines.push(`#EXTINF:-1,${f.name}`);
    lines.push(`${origin}/api/torrents/${torrent.infoHash}/stream/${index}`);
  }

  res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${torrent.infoHash.slice(0, 8)}.m3u"`);
  res.send(lines.join('\n') + '\n');
});

// --- LOCAL DOWNLOADS LIBRARY ROUTES (torrent-player/downloads) ---

// Save a torrent file permanently into ./downloads
app.post('/api/torrents/:infoHash/save/:fileIndex', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) {
    return res.status(404).json({ error: 'Torrent no disponible.' });
  }
  const fileIndex = Number(req.params.fileIndex);
  const file = torrent.files[fileIndex];
  if (!file) {
    return res.status(404).json({ error: 'Archivo no encontrado en el torrent.' });
  }

  const safeName = path.basename(file.name).replace(/[/\\?%*:|"<>]/g, '_');
  const targetPath = path.join(SAVED_DIR, safeName);
  const partPath = `${targetPath}.part`;

  if (saveJobs.has(safeName) && saveJobs.get(safeName).status === 'saving') {
    return res.json({ ok: true, alreadySaving: true, job: saveJobs.get(safeName) });
  }

  if (fs.existsSync(targetPath)) {
    const st = fs.statSync(targetPath);
    if (st.size === file.length) {
      return res.json({
        ok: true,
        alreadySaved: true,
        filename: safeName,
        path: targetPath
      });
    }
  }

  file.select();
  const job = {
    filename: safeName,
    infoHash: torrent.infoHash,
    fileIndex,
    totalBytes: file.length,
    savedBytes: 0,
    progress: 0,
    status: 'saving',
    error: null
  };
  saveJobs.set(safeName, job);

  const readStream = file.createReadStream();
  const writeStream = fs.createWriteStream(partPath);

  readStream.on('data', (chunk) => {
    job.savedBytes += chunk.length;
    job.progress = job.totalBytes > 0 ? Math.min(1, job.savedBytes / job.totalBytes) : 0;
  });

  const failJob = (err) => {
    job.status = 'error';
    job.error = err.message || 'Error guardando archivo';
    readStream.destroy();
    writeStream.destroy();
    try { fs.unlinkSync(partPath); } catch { /* ignore */ }
  };

  readStream.on('error', failJob);
  writeStream.on('error', failJob);
  writeStream.on('finish', () => {
    try {
      fs.renameSync(partPath, targetPath);
      job.status = 'done';
      job.progress = 1;
      job.savedBytes = job.totalBytes;
      console.log(`[Guardado en local] ${targetPath}`);
    } catch (err) {
      failJob(err);
    }
  });

  readStream.pipe(writeStream);
  res.json({ ok: true, job });
});

// List saved local files + active save jobs
app.get('/api/library', (_req, res) => {
  try {
    const entries = fs.readdirSync(SAVED_DIR, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && !e.name.startsWith('.') && !e.name.endsWith('.part'))
      .map((e) => {
        const fullPath = path.join(SAVED_DIR, e.name);
        const st = fs.statSync(fullPath);
        return {
          name: e.name,
          size: st.size,
          modifiedAt: st.mtimeMs,
          type: classifyFile(e.name),
          ext: path.extname(e.name).toLowerCase()
        };
      })
      .sort((a, b) => b.modifiedAt - a.modifiedAt);

    const activeJobs = Array.from(saveJobs.values()).filter((j) => j.status === 'saving');
    res.json({ savedDir: SAVED_DIR, files, activeJobs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a saved local file
app.delete('/api/library/:filename', (req, res) => {
  const resolved = resolveSavedFilePath(req.params.filename);
  if (!resolved) return res.status(400).json({ error: 'Nombre de archivo inválido.' });
  if (!fs.existsSync(resolved.fullPath)) return res.status(404).json({ error: 'Archivo no encontrado.' });

  try {
    fs.unlinkSync(resolved.fullPath);
    probeCache.delete(`local:${resolved.safeName}`);
    saveJobs.delete(resolved.safeName);
    res.json({ ok: true, filename: resolved.safeName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Probe a saved local file
app.get('/api/library/probe/:filename', async (req, res) => {
  const resolved = resolveSavedFilePath(req.params.filename);
  if (!resolved || !fs.existsSync(resolved.fullPath)) {
    return res.status(404).json({ error: 'Archivo local no encontrado.' });
  }
  try {
    const info = await probeMediaSource(`local:${resolved.safeName}`, resolved.fullPath, resolved.safeName);
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Stream a saved local file with HTTP Range support
app.get('/api/library/stream/:filename', (req, res) => {
  const resolved = resolveSavedFilePath(req.params.filename);
  if (!resolved || !fs.existsSync(resolved.fullPath)) {
    return res.status(404).json({ error: 'Archivo local no encontrado.' });
  }

  const stat = fs.statSync(resolved.fullPath);
  const fileSize = stat.size;
  const isDownload = req.query.download === '1';
  const isDlna = req.query.dlna === '1';
  const contentType = isDownload
    ? (mime.lookup(resolved.safeName) || 'application/octet-stream')
    : isDlna && path.extname(resolved.safeName).toLowerCase() === '.mkv'
      ? 'video/x-matroska'
      : getStreamMimeType(resolved.safeName);

  if (isDownload) {
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(resolved.safeName)}`);
  }
  if (isDlna) {
    res.setHeader('transferMode.dlna.org', 'Streaming');
    res.setHeader('contentFeatures.dlna.org', 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000');
    if (req.query.subUrl) {
      res.setHeader('CaptionInfo.sec', String(req.query.subUrl));
    }
  }

  const range = req.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }
    let start = match[1] ? parseInt(match[1], 10) : 0;
    let end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }
    end = Math.min(end, fileSize - 1);
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': contentType
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(resolved.fullPath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(resolved.fullPath).pipe(res);
  }
});

// Transcode a saved local file (AAC audio + H.264/HEVC copy)
app.get('/api/library/transcode/:filename', async (req, res) => {
  const resolved = resolveSavedFilePath(req.params.filename);
  if (!resolved || !fs.existsSync(resolved.fullPath)) {
    return res.status(404).json({ error: 'Archivo local no encontrado.' });
  }
  const audioTrack = Math.max(0, parseInt(req.query.audioTrack, 10) || 0);
  const start = Math.max(0, parseFloat(req.query.start) || 0);
  const videoMode = req.query.videoMode === 'h264' ? 'h264' : 'copy';

  let videoCodec = '';
  try {
    const probe = await probeMediaSource(`local:${resolved.safeName}`, resolved.fullPath, resolved.safeName);
    videoCodec = probe.video?.codec || '';
  } catch { /* fallback */ }

  streamFfmpegTranscode(req, res, resolved.fullPath, videoCodec, { audioTrack, start, videoMode });
});

// Stream embedded subtitles from a saved local file
app.get('/api/library/embedded-sub/:filename/:subIndex', (req, res) => {
  const resolved = resolveSavedFilePath(req.params.filename);
  if (!resolved || !fs.existsSync(resolved.fullPath)) {
    return res.status(404).send('Archivo local no encontrado.');
  }
  const subIndex = Math.max(0, parseInt(req.params.subIndex, 10) || 0);
  const start = Math.max(0, parseFloat(req.query.start) || 0);
  streamFfmpegSubtitle(req, res, resolved.fullPath, subIndex, start);
});

// Detect first non-silent audio onset (used for subtitle Auto-Sync)
app.get('/api/audio-onset', (req, res) => {
  const sourceType = req.query.sourceType === 'local' ? 'local' : 'torrent';
  const audioTrack = Math.max(0, parseInt(req.query.audioTrack, 10) || 0);
  let inputSource = null;

  if (sourceType === 'local' && req.query.filename) {
    const resolved = resolveSavedFilePath(req.query.filename);
    if (!resolved || !fs.existsSync(resolved.fullPath)) {
      return res.status(404).json({ error: 'Archivo local no encontrado.' });
    }
    inputSource = resolved.fullPath;
  } else if (req.query.infoHash) {
    const torrent = findTorrent(req.query.infoHash);
    const fileIndex = Number(req.query.fileIndex || 0);
    if (!torrent || !torrent.ready || !torrent.files[fileIndex]) {
      return res.status(404).json({ error: 'Torrent o archivo no disponible.' });
    }
    torrent.files[fileIndex].select();
    inputSource = `http://127.0.0.1:${PORT}/api/torrents/${torrent.infoHash}/stream/${fileIndex}`;
  } else {
    return res.status(400).json({ error: 'Falta fuente de audio.' });
  }

  const args = [
    '-hide_banner',
    '-t', '90',
    '-i', inputSource,
    '-map', `0:a:${audioTrack}?`,
    '-af', 'silencedetect=noise=-32dB:d=0.4',
    '-f', 'null',
    '-'
  ];

  const proc = spawn(ffmpegPath, args);
  let stderr = '';

  const timer = setTimeout(() => {
    if (!proc.killed) proc.kill('SIGKILL');
  }, 15000);

  proc.stderr.on('data', (c) => {
    stderr += c.toString('utf8');
  });

  proc.on('close', () => {
    clearTimeout(timer);
    // Find first silence_end (when initial silence finishes and audio/dialogue begins)
    const endMatches = [...stderr.matchAll(/silence_end:\s*([0-9.]+)/g)].map((m) => parseFloat(m[1]));
    const firstAudioSec = endMatches.length > 0 ? endMatches[0] : 0;
    res.json({ firstAudioSec: Number.isFinite(firstAudioSec) ? firstAudioSec : 0 });
  });

  proc.on('error', (err) => {
    clearTimeout(timer);
    res.status(500).json({ error: err.message });
  });
});

// --- DLNA / UPnP TV CAST ROUTES (Samsung Tizen, LG, Sony, etc.) ---

// Serve raw .srt external subtitle for Samsung DLNA TVs
app.get('/api/torrents/:infoHash/subtitles-srt/:fileIndex', (req, res) => {
  const torrent = findTorrent(req.params.infoHash);
  if (!torrent || !torrent.ready) return res.status(404).send('Torrent no listo.');
  const file = torrent.files[Number(req.params.fileIndex)];
  if (!file) return res.status(404).send('Subtítulo no encontrado.');

  file.select();
  res.setHeader('Content-Type', 'text/srt; charset=utf-8');
  file.createReadStream().pipe(res);
});

app.get('/api/dlna/devices', async (_req, res) => {
  try {
    const lanIp = getLocalLanIp();
    const devices = await discoverDlnaDevices(2800);
    res.json({ lanIp, port: PORT, devices });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error buscando televisores en la red.' });
  }
});

app.post('/api/dlna/cast', async (req, res) => {
  const {
    controlUrl,
    mode = 'direct', // 'direct' | 'transcode'
    sourceType = 'torrent', // 'torrent' | 'local'
    infoHash,
    fileIndex = 0,
    filename,
    title = 'LocalWebtor',
    audioTrack = 0,
    start = 0,
    externalSubIndex = null
  } = req.body || {};

  if (!controlUrl) {
    return res.status(400).json({ error: 'Falta controlUrl del televisor.' });
  }

  const lanIp = getLocalLanIp();
  const baseOrigin = `http://${lanIp}:${PORT}`;
  let subtitleUrl = null;

  if (sourceType === 'torrent' && infoHash && externalSubIndex !== null && externalSubIndex !== undefined) {
    subtitleUrl = `${baseOrigin}/api/torrents/${infoHash}/subtitles-srt/${externalSubIndex}`;
  }

  let streamUrl;
  let mimeType = 'video/mp4';

  if (sourceType === 'local' && filename) {
    const enc = encodeURIComponent(filename);
    if (mode === 'transcode') {
      streamUrl = `${baseOrigin}/api/library/transcode/${enc}?audioTrack=${Number(audioTrack) || 0}&start=${Math.max(0, Math.floor(Number(start) || 0))}`;
      mimeType = 'video/mp4';
    } else {
      const subParam = subtitleUrl ? `&subUrl=${encodeURIComponent(subtitleUrl)}` : '';
      streamUrl = `${baseOrigin}/api/library/stream/${enc}?dlna=1${subParam}`;
      mimeType = path.extname(filename).toLowerCase() === '.mkv' ? 'video/x-matroska' : getStreamMimeType(filename);
    }
  } else if (infoHash) {
    const torrent = findTorrent(infoHash);
    if (!torrent || !torrent.ready) {
      return res.status(404).json({ error: 'Torrent no disponible.' });
    }
    const file = torrent.files[Number(fileIndex)];
    if (!file) {
      return res.status(404).json({ error: 'Archivo no encontrado en el torrent.' });
    }
    file.select();

    if (mode === 'transcode') {
      streamUrl = `${baseOrigin}/api/torrents/${torrent.infoHash}/transcode/${fileIndex}?audioTrack=${Number(audioTrack) || 0}&start=${Math.max(0, Math.floor(Number(start) || 0))}`;
      mimeType = 'video/mp4';
    } else {
      const subParam = subtitleUrl ? `&subUrl=${encodeURIComponent(subtitleUrl)}` : '';
      streamUrl = `${baseOrigin}/api/torrents/${torrent.infoHash}/stream/${fileIndex}?dlna=1${subParam}`;
      mimeType = path.extname(file.name).toLowerCase() === '.mkv' ? 'video/x-matroska' : getStreamMimeType(file.name);
    }
  } else {
    return res.status(400).json({ error: 'Falta especificar el torrent o archivo local.' });
  }

  try {
    await dlnaCast({ controlUrl, streamUrl, title, mimeType, subtitleUrl });
    res.json({ ok: true, streamUrl, mimeType, subtitleUrl });
  } catch (err) {
    console.error('[DLNA Cast Error]', err.message);
    res.status(502).json({ error: err.message || 'No se pudo iniciar la reproducción en la TV.' });
  }
});

app.post('/api/dlna/control', async (req, res) => {
  const { controlUrl, action, timeSeconds } = req.body || {};
  if (!controlUrl || !action) {
    return res.status(400).json({ error: 'Faltan parámetros.' });
  }

  try {
    if (action === 'play') await dlnaPlay(controlUrl);
    else if (action === 'pause') await dlnaPause(controlUrl);
    else if (action === 'stop') await dlnaStop(controlUrl);
    else if (action === 'seek') await dlnaSeek(controlUrl, Number(timeSeconds) || 0);
    else return res.status(400).json({ error: 'Acción DLNA no soportada.' });
    res.json({ ok: true });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.post('/api/dlna/status', async (req, res) => {
  const { controlUrl } = req.body || {};
  if (!controlUrl) return res.status(400).json({ error: 'Falta controlUrl.' });
  try {
    const status = await dlnaGetStatus(controlUrl);
    res.json(status);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get(['/', '/es/:infoHash', '/:infoHash([a-fA-F0-9]{40})'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = app.listen(PORT, HOST, () => {
  const lanIp = getLocalLanIp();
  console.log(`\n🎬 Local Webtor activo en: http://localhost:${PORT}`);
  console.log(`📡 Red local (TV / Proyector): http://${lanIp}:${PORT}`);
  console.log(`📁 Carpeta temporal de caché: ${DOWNLOAD_DIR}`);
  console.log(`💾 Descargas locales: ${SAVED_DIR}`);
  console.log(`🎛️  Transcodificación FFmpeg: ${ffmpegPath ? 'Activa' : 'No disponible'}\n`);
});

function shutdown() {
  console.log('\nCerrando Local Webtor...');
  client.destroy(() => {
    server.close(() => process.exit(0));
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
