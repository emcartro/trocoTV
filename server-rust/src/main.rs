mod auth;
mod catalog;
mod dlna;

use axum::{
    body::Body,
    extract::{Multipart, Path as AxumPath, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use librqbit::{
    api::{Api, ApiTorrentListOpts, TorrentDetailsResponse, TorrentIdOrHash},
    AddTorrent, AddTorrentOptions, Session, SessionOptions,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::SeekFrom,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt},
    process::Command,
    sync::RwLock,
};
use tokio_util::io::ReaderStream;
use tower_http::{cors::CorsLayer, services::ServeDir};

const DEFAULT_TRACKERS: &[&str] = &[
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://open.stealth.si:80/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://tracker.bittor.pw:1337/announce",
    "udp://public.popcorn-tracker.org:6969/announce",
    "udp://tracker.dler.org:6969/announce",
    "udp://exodus.desync.com:6969/announce",
    "udp://open.demonii.com:1337/announce",
];

#[derive(Clone, Serialize)]
struct SaveJob {
    filename: String,
    #[serde(rename = "infoHash")]
    info_hash: String,
    #[serde(rename = "fileIndex")]
    file_index: usize,
    #[serde(rename = "totalBytes")]
    total_bytes: u64,
    #[serde(rename = "savedBytes")]
    saved_bytes: u64,
    progress: f64,
    status: String,
    error: Option<String>,
}

struct HlsSession {
    dir: PathBuf,
    child: tokio::process::Child,
    last_access: Instant,
}

struct AppState {
    api: Api,
    port: u16,
    download_dir: PathBuf,
    saved_dir: PathBuf,
    public_dir: PathBuf,
    ffmpeg_bin: String,
    ffprobe_bin: String,
    low_disk_mode: bool,
    probe_cache: RwLock<HashMap<String, Value>>,
    save_jobs: RwLock<HashMap<String, SaveJob>>,
    last_activity: RwLock<HashMap<String, Instant>>,
    hls_sessions: RwLock<HashMap<String, HlsSession>>,
}

#[derive(Deserialize)]
struct HlsStartBody {
    #[serde(rename = "sourceType")]
    source_type: Option<String>,
    #[serde(rename = "infoHash")]
    info_hash: Option<String>,
    #[serde(rename = "fileIndex")]
    file_index: Option<usize>,
    filename: Option<String>,
    #[serde(rename = "audioTrack")]
    audio_track: Option<usize>,
    start: Option<f64>,
    #[serde(rename = "previousSessionId")]
    previous_session_id: Option<String>,
}

#[derive(Deserialize)]
struct AddSourceBody {
    source: String,
}

#[derive(Deserialize)]
struct DeleteQuery {
    #[serde(rename = "deleteFiles")]
    delete_files: Option<String>,
}

#[derive(Deserialize)]
struct StreamQuery {
    download: Option<String>,
    dlna: Option<String>,
    #[serde(rename = "subUrl")]
    sub_url: Option<String>,
}

#[derive(Deserialize)]
struct TranscodeQuery {
    #[serde(rename = "audioTrack")]
    audio_track: Option<usize>,
    start: Option<f64>,
    #[serde(rename = "videoMode")]
    video_mode: Option<String>,
}

#[derive(Deserialize)]
struct SubQuery {
    start: Option<f64>,
}

#[derive(Deserialize)]
struct PlaylistQuery {
    #[serde(rename = "fileIndex")]
    file_index: Option<usize>,
}

#[derive(Deserialize)]
struct AudioOnsetQuery {
    #[serde(rename = "sourceType")]
    source_type: Option<String>,
    #[serde(rename = "infoHash")]
    info_hash: Option<String>,
    #[serde(rename = "fileIndex")]
    file_index: Option<usize>,
    filename: Option<String>,
    #[serde(rename = "audioTrack")]
    audio_track: Option<usize>,
}

#[derive(Deserialize)]
struct DlnaCastBody {
    #[serde(rename = "controlUrl")]
    control_url: String,
    mode: Option<String>,
    #[serde(rename = "sourceType")]
    source_type: Option<String>,
    #[serde(rename = "infoHash")]
    info_hash: Option<String>,
    #[serde(rename = "fileIndex")]
    file_index: Option<usize>,
    filename: Option<String>,
    title: Option<String>,
    #[serde(rename = "audioTrack")]
    audio_track: Option<usize>,
    start: Option<f64>,
    #[serde(rename = "externalSubIndex")]
    external_sub_index: Option<usize>,
}

#[derive(Deserialize)]
struct DlnaControlBody {
    #[serde(rename = "controlUrl")]
    control_url: String,
    action: String,
    #[serde(rename = "timeSeconds")]
    time_seconds: Option<u64>,
}

#[derive(Deserialize)]
struct DlnaStatusBody {
    #[serde(rename = "controlUrl")]
    control_url: String,
}

fn find_binary(env_key: &str, name: &str, fallback_paths: &[PathBuf]) -> String {
    if let Ok(v) = std::env::var(env_key) {
        if !v.trim().is_empty() && Path::new(&v).exists() {
            return v;
        }
    }
    for p in fallback_paths {
        if p.exists() {
            return p.to_string_lossy().to_string();
        }
    }
    name.to_string()
}

fn classify_file(filename: &str) -> &'static str {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "mp4" | "m4v" | "mkv" | "webm" | "mov" | "avi" | "ogv" | "ts" => "video",
        "mp3" | "flac" | "wav" | "ogg" | "m4a" | "aac" | "opus" => "audio",
        "srt" | "vtt" => "subtitle",
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "svg" => "image",
        "txt" | "nfo" | "md" | "json" | "log" => "text",
        _ => "other",
    }
}

fn get_stream_mime(filename: &str, is_dlna: bool, is_download: bool) -> String {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if is_download {
        return mime_guess::from_path(filename)
            .first_or_octet_stream()
            .essence_str()
            .to_string();
    }
    match ext.as_str() {
        "mkv" => {
            if is_dlna {
                "video/x-matroska".to_string()
            } else {
                "video/webm".to_string()
            }
        }
        "mp4" | "m4v" | "mov" => "video/mp4".to_string(),
        "webm" => "video/webm".to_string(),
        "mp3" => "audio/mpeg".to_string(),
        "m4a" => "audio/mp4".to_string(),
        "flac" => "audio/flac".to_string(),
        "ogg" => "audio/ogg".to_string(),
        "wav" => "audio/wav".to_string(),
        _ => mime_guess::from_path(filename)
            .first_or_octet_stream()
            .essence_str()
            .to_string(),
    }
}

fn normalize_source(raw: &str) -> Option<String> {
    let input = raw.trim();
    if input.is_empty() {
        return None;
    }
    let tr_qs: String = DEFAULT_TRACKERS
        .iter()
        .map(|t| format!("&tr={}", urlencoding::encode(t)))
        .collect();

    // 40-char hex infoHash
    if input.len() == 40 && input.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(format!("magnet:?xt=urn:btih:{}{}", input.to_ascii_lowercase(), tr_qs));
    }
    // 32-char base32 infoHash
    if input.len() == 32 && input.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Some(format!("magnet:?xt=urn:btih:{}{}", input, tr_qs));
    }
    // Webtor URL containing 40-char hash
    if input.to_ascii_lowercase().contains("webtor.io/") {
        if let Some(last) = input.split('/').next_back() {
            let clean = last.split('?').next().unwrap_or(last);
            if clean.len() == 40 && clean.chars().all(|c| c.is_ascii_hexdigit()) {
                return Some(format!("magnet:?xt=urn:btih:{}{}", clean.to_ascii_lowercase(), tr_qs));
            }
        }
    }
    // Magnet URI
    if input.to_ascii_lowercase().starts_with("magnet:?") {
        return Some(input.to_string());
    }
    // Direct .torrent URL
    if (input.starts_with("https://") || input.starts_with("http://"))
        && input.to_ascii_lowercase().contains(".torrent")
    {
        return Some(input.to_string());
    }
    None
}

fn serialize_details(d: &TorrentDetailsResponse) -> Value {
    let stats = d.stats.as_ref();
    let total_bytes = stats.map(|s| s.total_bytes).unwrap_or(0);
    let progress_bytes = stats.map(|s| s.progress_bytes).unwrap_or(0);
    let uploaded_bytes = stats.map(|s| s.uploaded_bytes).unwrap_or(0);
    let progress = if total_bytes > 0 {
        (progress_bytes as f64 / total_bytes as f64).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let live = stats.and_then(|s| s.live.as_ref());
    let down_speed = live
        .map(|l| (l.download_speed.mbps * 1_048_576.0) as u64)
        .unwrap_or(0);
    let up_speed = live
        .map(|l| (l.upload_speed.mbps * 1_048_576.0) as u64)
        .unwrap_or(0);
    let num_peers = live.map(|l| l.snapshot.peer_stats.live).unwrap_or(0);
    let done = stats.map(|s| s.finished).unwrap_or(false);
    let eta_ms: Option<u64> = if !done && down_speed > 0 && total_bytes > progress_bytes {
        Some(((total_bytes - progress_bytes) * 1000) / down_speed)
    } else {
        None
    };

    let files_vec: Vec<Value> = d
        .files
        .as_ref()
        .map(|files| {
            let file_progress = stats.map(|s| s.file_progress.as_slice()).unwrap_or(&[]);
            files
                .iter()
                .enumerate()
                .map(|(idx, f)| {
                    let dl = file_progress.get(idx).copied().unwrap_or(0);
                    let f_prog = if f.length > 0 {
                        (dl as f64 / f.length as f64).clamp(0.0, 1.0)
                    } else {
                        0.0
                    };
                    let ext = Path::new(&f.name)
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|e| format!(".{}", e.to_ascii_lowercase()))
                        .unwrap_or_default();
                    let rel_path = if f.components.is_empty() {
                        f.name.clone()
                    } else {
                        f.components.join("/")
                    };
                    json!({
                        "index": idx,
                        "name": f.name,
                        "path": rel_path,
                        "length": f.length,
                        "downloaded": dl,
                        "progress": f_prog,
                        "type": classify_file(&f.name),
                        "ext": ext
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let ready = !files_vec.is_empty();
    let name = d
        .name
        .clone()
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| format!("Torrent {}", &d.info_hash[..8.min(d.info_hash.len())]));

    json!({
        "infoHash": d.info_hash.to_ascii_lowercase(),
        "name": name,
        "ready": ready,
        "length": total_bytes,
        "downloaded": progress_bytes,
        "uploaded": uploaded_bytes,
        "downloadSpeed": down_speed,
        "uploadSpeed": up_speed,
        "progress": progress,
        "numPeers": num_peers,
        "timeRemaining": eta_ms,
        "done": done,
        "files": files_vec
    })
}

fn parse_hash_id(info_hash: &str) -> Option<TorrentIdOrHash> {
    let clean = info_hash.trim().to_ascii_lowercase();
    clean.parse().ok().map(TorrentIdOrHash::Hash)
}

fn resolve_saved_path(saved_dir: &Path, raw_name: &str) -> Option<(String, PathBuf)> {
    let safe_name = Path::new(raw_name).file_name()?.to_str()?.to_string();
    if safe_name.is_empty() || safe_name == "." || safe_name == ".." {
        return None;
    }
    Some((safe_name.clone(), saved_dir.join(safe_name)))
}

fn parse_range_header(range_hdr: &str, file_size: u64) -> Option<(u64, u64)> {
    let spec = range_hdr.strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (s_str, e_str) = first.split_once('-')?;
    let start = if s_str.is_empty() { 0 } else { s_str.parse::<u64>().ok()? };
    let mut end = if e_str.is_empty() {
        file_size.saturating_sub(1)
    } else {
        e_str.parse::<u64>().ok()?
    };
    if start >= file_size || start > end {
        return None;
    }
    end = end.min(file_size - 1);
    Some((start, end))
}

fn format_track_label(lang: &str, title: &str, codec: &str, channels: Option<u64>) -> String {
    let mut parts = Vec::new();
    if !lang.is_empty() && lang != "und" {
        parts.push(lang.to_ascii_uppercase());
    }
    if !title.is_empty() {
        parts.push(title.to_string());
    }
    if parts.is_empty() {
        parts.push("Pista".to_string());
    }
    let mut tech = Vec::new();
    if !codec.is_empty() {
        tech.push(codec.to_ascii_uppercase());
    }
    if let Some(ch) = channels {
        tech.push(match ch {
            6 => "5.1".to_string(),
            8 => "7.1".to_string(),
            n => format!("{}ch", n),
        });
    }
    if tech.is_empty() {
        parts.join(" · ")
    } else {
        format!("{} ({})", parts.join(" · "), tech.join(" "))
    }
}

async fn probe_media_source(state: &AppState, cache_key: &str, input: &str, filename: &str) -> Result<Value, String> {
    if let Some(cached) = state.probe_cache.read().await.get(cache_key) {
        return Ok(cached.clone());
    }

    let out = Command::new(&state.ffprobe_bin)
        .args([
            "-v", "quiet",
            "-print_format", "json",
            "-show_format",
            "-show_streams",
            "-probesize", "10000000",
            "-analyzeduration", "10000000",
            input,
        ])
        .output()
        .await
        .map_err(|e| format!("Error ejecutando ffprobe: {}", e))?;

    if !out.status.success() {
        return Err(format!("ffprobe falló: {}", String::from_utf8_lossy(&out.stderr)));
    }

    let data: Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    let streams = data.get("streams").and_then(|s| s.as_array()).cloned().unwrap_or_default();
    let duration: f64 = data
        .get("format")
        .and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse().ok())
        .unwrap_or(0.0);

    let video_stream = streams.iter().find(|s| {
        s.get("codec_type").and_then(|v| v.as_str()) == Some("video")
            && s.get("disposition")
                .and_then(|d| d.get("attached_pic"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0)
                == 0
    });

    let video_codec = video_stream
        .and_then(|s| s.get("codec_name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let copyable_video = matches!(video_codec.as_str(), "h264" | "hevc" | "h265" | "vp9" | "av1");

    let audio_tracks: Vec<Value> = streams
        .iter()
        .filter(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("audio"))
        .enumerate()
        .map(|(idx, s)| {
            let codec = s.get("codec_name").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
            let channels = s.get("channels").and_then(|v| v.as_u64()).unwrap_or(2);
            let tags = s.get("tags");
            let lang = tags
                .and_then(|t| t.get("language").or_else(|| t.get("LANGUAGE")))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let title = tags
                .and_then(|t| t.get("title").or_else(|| t.get("TITLE")))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let supported = matches!(codec.as_str(), "aac" | "mp3" | "opus" | "vorbis" | "flac");
            json!({
                "index": idx,
                "streamIndex": s.get("index").and_then(|v| v.as_u64()).unwrap_or(0),
                "codec": codec,
                "channels": channels,
                "language": lang,
                "title": title,
                "browserSupported": supported,
                "label": format_track_label(lang, title, &codec, Some(channels))
            })
        })
        .collect();

    let subtitle_tracks: Vec<Value> = streams
        .iter()
        .filter(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("subtitle"))
        .enumerate()
        .map(|(idx, s)| {
            let codec = s.get("codec_name").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
            let tags = s.get("tags");
            let lang = tags
                .and_then(|t| t.get("language").or_else(|| t.get("LANGUAGE")))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let title = tags
                .and_then(|t| t.get("title").or_else(|| t.get("TITLE")))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let is_text = matches!(codec.as_str(), "subrip" | "srt" | "ass" | "ssa" | "webvtt" | "mov_text" | "text");
            json!({
                "index": idx,
                "streamIndex": s.get("index").and_then(|v| v.as_u64()).unwrap_or(0),
                "codec": codec,
                "language": lang,
                "title": title,
                "isText": is_text,
                "label": format_track_label(lang, title, &codec, None)
            })
        })
        .collect();

    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let default_audio_unsupported = audio_tracks
        .first()
        .and_then(|a| a.get("browserSupported"))
        .and_then(|b| b.as_bool())
        .map(|b| !b)
        .unwrap_or(false);
    let needs_transcode = default_audio_unsupported
        || matches!(ext.as_str(), "mkv" | "avi" | "ts")
        || audio_tracks.len() > 1;

    let result = json!({
        "duration": duration,
        "video": video_stream.map(|vs| json!({
            "codec": video_codec,
            "width": vs.get("width").and_then(|v| v.as_u64()).unwrap_or(0),
            "height": vs.get("height").and_then(|v| v.as_u64()).unwrap_or(0),
            "canCopy": copyable_video
        })),
        "audioTracks": audio_tracks,
        "subtitleTracks": subtitle_tracks,
        "needsTranscode": needs_transcode
    });

    state.probe_cache.write().await.insert(cache_key.to_string(), result.clone());
    Ok(result)
}

fn spawn_ffmpeg_transcode(
    ffmpeg_bin: &str,
    input: &str,
    video_codec: &str,
    audio_track: usize,
    start: f64,
    video_mode: &str,
) -> Response {
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.args(["-hide_banner", "-loglevel", "error"]);
    if start > 0.0 {
        cmd.args(["-noaccurate_seek", "-ss", &format!("{}", start)]);
    }
    cmd.args(["-i", input, "-map", "0:v:0", "-map", &format!("0:a:{}?", audio_track)]);

    if video_mode != "h264" && (video_codec == "hevc" || video_codec == "h265") {
        cmd.args(["-c:v", "copy", "-tag:v", "hvc1"]);
    } else if video_mode != "h264" && matches!(video_codec, "h264" | "vp9" | "av1") {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args(["-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-crf", "23", "-pix_fmt", "yuv420p"]);
    }

    cmd.args([
        "-c:a", "aac",
        "-ac", "2",
        "-b:a", "192k",
        "-af", "aresample=async=1",
        "-max_muxing_queue_size", "1024",
        "-f", "mp4",
        "-movflags", "frag_keyframe+empty_moov+default_base_moof",
        "pipe:1",
    ]);
    cmd.stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);

    match cmd.spawn() {
        Ok(mut child) => {
            if let Some(stdout) = child.stdout.take() {
                let stream = ReaderStream::new(stdout);
                // Keep child alive with stream via guard task
                let body_stream = futures_util::stream::unfold((stream, child), |(mut s, mut c)| async move {
                    use futures_util::StreamExt;
                    match s.next().await {
                        Some(item) => Some((item, (s, c))),
                        None => {
                            let _ = c.kill().await;
                            None
                        }
                    }
                });
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "video/mp4")
                    .header(header::CACHE_CONTROL, "no-store")
                    .body(Body::from_stream(body_stream))
                    .unwrap()
            } else {
                (StatusCode::INTERNAL_SERVER_ERROR, "No stdout").into_response()
            }
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, format!("FFmpeg error: {}", e)).into_response(),
    }
}

fn spawn_ffmpeg_subtitle(ffmpeg_bin: &str, input: &str, sub_index: usize, start: f64) -> Response {
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.args(["-hide_banner", "-loglevel", "error"]);
    if start > 0.0 {
        cmd.args(["-noaccurate_seek", "-ss", &format!("{}", start)]);
    }
    cmd.args([
        "-i", input,
        "-map", &format!("0:s:{}", sub_index),
        "-c:s", "webvtt",
        "-f", "webvtt",
        "-flush_packets", "1",
        "pipe:1",
    ]);
    cmd.stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);

    match cmd.spawn() {
        Ok(mut child) => {
            if let Some(stdout) = child.stdout.take() {
                let stream = ReaderStream::new(stdout);
                let body_stream = futures_util::stream::unfold((stream, child), |(mut s, mut c)| async move {
                    use futures_util::StreamExt;
                    match s.next().await {
                        Some(item) => Some((item, (s, c))),
                        None => {
                            let _ = c.kill().await;
                            None
                        }
                    }
                });
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "text/vtt; charset=utf-8")
                    .header(header::CACHE_CONTROL, "no-store")
                    .body(Body::from_stream(body_stream))
                    .unwrap()
            } else {
                (StatusCode::INTERNAL_SERVER_ERROR, "No stdout").into_response()
            }
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, format!("FFmpeg sub error: {}", e)).into_response(),
    }
}

// --- ROUTE HANDLERS ---

async fn health(State(st): State<Arc<AppState>>) -> impl IntoResponse {
    let list = st.api.api_torrent_list();
    Json(json!({
        "ok": true,
        "engine": "rust-librqbit",
        "lowDiskMode": st.low_disk_mode,
        "activeTorrents": list.torrents.len(),
        "downloadDir": st.download_dir,
        "savedDir": st.saved_dir,
        "ffmpegReady": true
    }))
}

async fn list_torrents(State(st): State<Arc<AppState>>) -> impl IntoResponse {
    let list = st.api.api_torrent_list_ext(ApiTorrentListOpts { with_stats: true });
    let torrents: Vec<Value> = list.torrents.iter().map(serialize_details).collect();
    Json(json!({ "torrents": torrents }))
}

async fn add_torrent_json(
    State(st): State<Arc<AppState>>,
    Json(body): Json<AddSourceBody>,
) -> impl IntoResponse {
    let Some(normalized) = normalize_source(&body.source) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Formato inválido. Ingresa un Magnet, InfoHash (40 caracteres), URL de Webtor o URL .torrent." })),
        )
            .into_response();
    };

    let opts = AddTorrentOptions {
        overwrite: true,
        ..Default::default()
    };

    let add_arg = AddTorrent::from_url(normalized);
    match st.api.api_add_torrent(add_arg, Some(opts)).await {
        Ok(resp) => {
            let hash = resp.details.info_hash.to_ascii_lowercase();
            st.last_activity.write().await.insert(hash, Instant::now());
            Json(serialize_details(&resp.details)).into_response()
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

async fn upload_torrent_file(
    State(st): State<Arc<AppState>>,
    mut multipart: Multipart,
) -> impl IntoResponse {
    while let Ok(Some(field)) = multipart.next_field().await {
        if field.name() == Some("torrent") {
            if let Ok(bytes) = field.bytes().await {
                let opts = AddTorrentOptions {
                    overwrite: true,
                    ..Default::default()
                };
                match st.api.api_add_torrent(AddTorrent::from_bytes(bytes), Some(opts)).await {
                    Ok(resp) => {
                        let hash = resp.details.info_hash.to_ascii_lowercase();
                        st.last_activity.write().await.insert(hash, Instant::now());
                        return Json(serialize_details(&resp.details)).into_response();
                    }
                    Err(e) => {
                        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response();
                    }
                }
            }
        }
    }
    (StatusCode::BAD_REQUEST, Json(json!({ "error": "No se recibió ningún archivo .torrent" }))).into_response()
}

async fn get_torrent(
    State(st): State<Arc<AppState>>,
    AxumPath(info_hash): AxumPath<String>,
) -> impl IntoResponse {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "InfoHash inválido" }))).into_response();
    };
    match st.api.api_torrent_details(id) {
        Ok(mut details) => {
            if let Ok(stats) = st.api.api_stats_v1(id) {
                details.stats = Some(stats);
            }
            Json(serialize_details(&details)).into_response()
        }
        Err(_) => (StatusCode::NOT_FOUND, Json(json!({ "error": "Torrent no encontrado" }))).into_response(),
    }
}

async fn delete_torrent(
    State(st): State<Arc<AppState>>,
    AxumPath(info_hash): AxumPath<String>,
    Query(q): Query<DeleteQuery>,
) -> impl IntoResponse {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "InfoHash inválido" }))).into_response();
    };
    let delete_files = q.delete_files.as_deref() != Some("false");
    let res = if delete_files {
        st.api.api_torrent_action_delete(id).await
    } else {
        st.api.api_torrent_action_forget(id).await
    };
    let lower = info_hash.to_ascii_lowercase();
    st.last_activity.write().await.remove(&lower);
    st.probe_cache.write().await.retain(|k, _| !k.starts_with(&format!("{}:", lower)));

    match res {
        Ok(_) => Json(json!({ "ok": true, "infoHash": lower })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

async fn stream_torrent_file(
    State(st): State<Arc<AppState>>,
    AxumPath((info_hash, file_index)): AxumPath<(String, usize)>,
    Query(q): Query<StreamQuery>,
    headers: HeaderMap,
) -> Response {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, "InfoHash inválido").into_response();
    };
    st.last_activity.write().await.insert(info_hash.to_ascii_lowercase(), Instant::now());

    let Ok(details) = st.api.api_torrent_details(id) else {
        return (StatusCode::NOT_FOUND, "Torrent no disponible").into_response();
    };
    let Some(file_meta) = details.files.as_ref().and_then(|f| f.get(file_index)) else {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    };
    let file_size = file_meta.length;
    let is_download = q.download.as_deref() == Some("1");
    let is_dlna = q.dlna.as_deref() == Some("1");
    let content_type = get_stream_mime(&file_meta.name, is_dlna, is_download);

    let Ok(mut stream) = st.api.api_stream(id, file_index).await else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Stream no listo aún").into_response();
    };

    let mut resp_builder = Response::builder()
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store");

    if is_download {
        resp_builder = resp_builder.header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename*=UTF-8''{}", urlencoding::encode(&file_meta.name)),
        );
    }
    if is_dlna {
        resp_builder = resp_builder
            .header("transferMode.dlna.org", "Streaming")
            .header("contentFeatures.dlna.org", "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000");
        if let Some(sub) = q.sub_url.as_deref() {
            if let Ok(val) = HeaderValue::from_str(sub) {
                resp_builder = resp_builder.header("CaptionInfo.sec", val);
            }
        }
    }

    if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        let Some((start, end)) = parse_range_header(range_val, file_size) else {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{}", file_size))
                .body(Body::empty())
                .unwrap();
        };
        if stream.seek(SeekFrom::Start(start)).await.is_err() {
            return (StatusCode::INTERNAL_SERVER_ERROR, "Error buscando rango").into_response();
        }
        let chunk_len = end - start + 1;
        let limited = stream.take(chunk_len);
        return resp_builder
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {}-{}/{}", start, end, file_size))
            .header(header::CONTENT_LENGTH, chunk_len.to_string())
            .body(Body::from_stream(ReaderStream::new(limited)))
            .unwrap();
    }

    resp_builder
        .status(StatusCode::OK)
        .header(header::CONTENT_LENGTH, file_size.to_string())
        .body(Body::from_stream(ReaderStream::new(stream)))
        .unwrap()
}

async fn probe_torrent_file(
    State(st): State<Arc<AppState>>,
    AxumPath((info_hash, file_index)): AxumPath<(String, usize)>,
) -> impl IntoResponse {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "InfoHash inválido" }))).into_response();
    };
    let Ok(details) = st.api.api_torrent_details(id) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Torrent no disponible" }))).into_response();
    };
    let Some(file_meta) = details.files.as_ref().and_then(|f| f.get(file_index)) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Archivo no encontrado" }))).into_response();
    };

    let url = format!("http://127.0.0.1:{}/api/torrents/{}/stream/{}", st.port, info_hash.to_ascii_lowercase(), file_index);
    let key = format!("{}:{}", info_hash.to_ascii_lowercase(), file_index);
    match probe_media_source(&st, &key, &url, &file_meta.name).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response(),
    }
}

async fn transcode_torrent_file(
    State(st): State<Arc<AppState>>,
    AxumPath((info_hash, file_index)): AxumPath<(String, usize)>,
    Query(q): Query<TranscodeQuery>,
) -> Response {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, "InfoHash inválido").into_response();
    };
    st.last_activity.write().await.insert(info_hash.to_ascii_lowercase(), Instant::now());
    let Ok(details) = st.api.api_torrent_details(id) else {
        return (StatusCode::NOT_FOUND, "Torrent no disponible").into_response();
    };
    let Some(file_meta) = details.files.as_ref().and_then(|f| f.get(file_index)) else {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    };

    let url = format!("http://127.0.0.1:{}/api/torrents/{}/stream/{}", st.port, info_hash.to_ascii_lowercase(), file_index);
    let key = format!("{}:{}", info_hash.to_ascii_lowercase(), file_index);
    let video_codec = probe_media_source(&st, &key, &url, &file_meta.name)
        .await
        .ok()
        .and_then(|v| v.get("video").and_then(|vv| vv.get("codec")).and_then(|c| c.as_str()).map(|s| s.to_string()))
        .unwrap_or_default();

    spawn_ffmpeg_transcode(
        &st.ffmpeg_bin,
        &url,
        &video_codec,
        q.audio_track.unwrap_or(0),
        q.start.unwrap_or(0.0).max(0.0),
        q.video_mode.as_deref().unwrap_or("copy"),
    )
}

async fn embedded_sub_torrent(
    State(st): State<Arc<AppState>>,
    AxumPath((info_hash, file_index, sub_index)): AxumPath<(String, usize, usize)>,
    Query(q): Query<SubQuery>,
) -> Response {
    let url = format!("http://127.0.0.1:{}/api/torrents/{}/stream/{}", st.port, info_hash.to_ascii_lowercase(), file_index);
    spawn_ffmpeg_subtitle(&st.ffmpeg_bin, &url, sub_index, q.start.unwrap_or(0.0).max(0.0))
}

async fn external_sub_vtt(
    State(st): State<Arc<AppState>>,
    AxumPath((info_hash, file_index)): AxumPath<(String, usize)>,
) -> Response {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, "InfoHash inválido").into_response();
    };
    let Ok(mut stream) = st.api.api_stream(id, file_index).await else {
        return (StatusCode::NOT_FOUND, "Subtítulo no disponible").into_response();
    };
    let mut buf = Vec::new();
    let _ = stream.read_to_end(&mut buf).await;
    let raw = String::from_utf8_lossy(&buf).replace('\u{feff}', "").replace("\r\n", "\n");
    let vtt = if raw.trim_start().starts_with("WEBVTT") {
        raw
    } else {
        // Simple SRT -> VTT comma replacement on timestamps
        let converted: String = raw
            .lines()
            .map(|l| if l.contains("-->") { l.replace(',', ".") } else { l.to_string() })
            .collect::<Vec<_>>()
            .join("\n");
        format!("WEBVTT\n\n{}", converted)
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/vtt; charset=utf-8")
        .body(Body::from(vtt))
        .unwrap()
}

async fn external_sub_srt(
    State(st): State<Arc<AppState>>,
    AxumPath((info_hash, file_index)): AxumPath<(String, usize)>,
) -> Response {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, "InfoHash inválido").into_response();
    };
    let Ok(stream) = st.api.api_stream(id, file_index).await else {
        return (StatusCode::NOT_FOUND, "Subtítulo no disponible").into_response();
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/srt; charset=utf-8")
        .body(Body::from_stream(ReaderStream::new(stream)))
        .unwrap()
}

async fn playlist_m3u(
    State(st): State<Arc<AppState>>,
    AxumPath(info_hash): AxumPath<String>,
    Query(q): Query<PlaylistQuery>,
    headers: HeaderMap,
) -> Response {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, "InfoHash inválido").into_response();
    };
    let Ok(details) = st.api.api_torrent_details(id) else {
        return (StatusCode::NOT_FOUND, "Torrent no listo").into_response();
    };
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("127.0.0.1:{}", st.port));

    let mut lines = vec!["#EXTM3U".to_string()];
    if let Some(files) = details.files.as_ref() {
        for (idx, f) in files.iter().enumerate() {
            if let Some(target_idx) = q.file_index {
                if idx != target_idx {
                    continue;
                }
            } else {
                let kind = classify_file(&f.name);
                if kind != "video" && kind != "audio" {
                    continue;
                }
            }
            lines.push(format!("#EXTINF:-1,{}", f.name));
            lines.push(format!("http://{}/api/torrents/{}/stream/{}", host, info_hash.to_ascii_lowercase(), idx));
        }
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "audio/x-mpegurl; charset=utf-8")
        .header(header::CONTENT_DISPOSITION, format!("attachment; filename=\"{}.m3u\"", &info_hash[..8.min(info_hash.len())]))
        .body(Body::from(lines.join("\n") + "\n"))
        .unwrap()
}

// --- LOCAL LIBRARY (downloads/) ---

async fn save_torrent_file_local(
    State(st): State<Arc<AppState>>,
    AxumPath((info_hash, file_index)): AxumPath<(String, usize)>,
) -> impl IntoResponse {
    let Some(id) = parse_hash_id(&info_hash) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "InfoHash inválido" }))).into_response();
    };
    let Ok(details) = st.api.api_torrent_details(id) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Torrent no disponible" }))).into_response();
    };
    let Some(file_meta) = details.files.as_ref().and_then(|f| f.get(file_index)) else {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Archivo no encontrado" }))).into_response();
    };

    let safe_name: String = Path::new(&file_meta.name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("video.mkv")
        .chars()
        .map(|c| if "/\\?%*:|\"<>".contains(c) { '_' } else { c })
        .collect();
    let target_path = st.saved_dir.join(&safe_name);
    let part_path = st.saved_dir.join(format!("{}.part", safe_name));

    if let Some(existing) = st.save_jobs.read().await.get(&safe_name) {
        if existing.status == "saving" {
            return Json(json!({ "ok": true, "alreadySaving": true, "job": existing })).into_response();
        }
    }
    if target_path.exists() {
        if let Ok(md) = std::fs::metadata(&target_path) {
            if md.len() == file_meta.length {
                return Json(json!({ "ok": true, "alreadySaved": true, "filename": safe_name })).into_response();
            }
        }
    }

    let Ok(mut stream) = st.api.api_stream(id, file_index).await else {
        return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": "Stream no disponible" }))).into_response();
    };

    let job = SaveJob {
        filename: safe_name.clone(),
        info_hash: info_hash.to_ascii_lowercase(),
        file_index,
        total_bytes: file_meta.length,
        saved_bytes: 0,
        progress: 0.0,
        status: "saving".to_string(),
        error: None,
    };
    st.save_jobs.write().await.insert(safe_name.clone(), job.clone());

    let st_clone = st.clone();
    let total = file_meta.length;
    tokio::spawn(async move {
        let mut out = match tokio::fs::File::create(&part_path).await {
            Ok(f) => f,
            Err(e) => {
                if let Some(j) = st_clone.save_jobs.write().await.get_mut(&safe_name) {
                    j.status = "error".to_string();
                    j.error = Some(e.to_string());
                }
                return;
            }
        };
        let mut buf = vec![0u8; 256 * 1024];
        let mut saved: u64 = 0;
        loop {
            match stream.read(&mut buf).await {
                Ok(0) => break,
                Ok(n) => {
                    if out.write_all(&buf[..n]).await.is_err() {
                        break;
                    }
                    saved += n as u64;
                    if let Some(j) = st_clone.save_jobs.write().await.get_mut(&safe_name) {
                        j.saved_bytes = saved;
                        j.progress = if total > 0 { (saved as f64 / total as f64).min(1.0) } else { 0.0 };
                    }
                }
                Err(_) => break,
            }
        }
        let _ = out.flush().await;
        if tokio::fs::rename(&part_path, &target_path).await.is_ok() {
            if let Some(j) = st_clone.save_jobs.write().await.get_mut(&safe_name) {
                j.status = "done".to_string();
                j.progress = 1.0;
                j.saved_bytes = total;
            }
        }
    });

    Json(json!({ "ok": true, "job": job })).into_response()
}

async fn list_library(State(st): State<Arc<AppState>>) -> impl IntoResponse {
    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&st.saved_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
            if name.starts_with('.') || name.ends_with(".part") {
                continue;
            }
            if let Ok(md) = entry.metadata() {
                let mtime = md
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                let ext = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| format!(".{}", e.to_ascii_lowercase()))
                    .unwrap_or_default();
                files.push(json!({
                    "name": name,
                    "size": md.len(),
                    "modifiedAt": mtime,
                    "type": classify_file(name),
                    "ext": ext
                }));
            }
        }
    }
    files.sort_by(|a, b| b["modifiedAt"].as_u64().cmp(&a["modifiedAt"].as_u64()));
    let active_jobs: Vec<SaveJob> = st
        .save_jobs
        .read()
        .await
        .values()
        .filter(|j| j.status == "saving")
        .cloned()
        .collect();

    Json(json!({
        "savedDir": st.saved_dir,
        "files": files,
        "activeJobs": active_jobs
    }))
}

async fn delete_library_file(
    State(st): State<Arc<AppState>>,
    AxumPath(filename): AxumPath<String>,
) -> impl IntoResponse {
    let Some((safe_name, full_path)) = resolve_saved_path(&st.saved_dir, &filename) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Nombre inválido" }))).into_response();
    };
    if !full_path.exists() {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Archivo no encontrado" }))).into_response();
    }
    match std::fs::remove_file(&full_path) {
        Ok(_) => {
            st.probe_cache.write().await.remove(&format!("local:{}", safe_name));
            st.save_jobs.write().await.remove(&safe_name);
            Json(json!({ "ok": true, "filename": safe_name })).into_response()
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

async fn probe_library_file(
    State(st): State<Arc<AppState>>,
    AxumPath(filename): AxumPath<String>,
) -> impl IntoResponse {
    let Some((safe_name, full_path)) = resolve_saved_path(&st.saved_dir, &filename) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Nombre inválido" }))).into_response();
    };
    if !full_path.exists() {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": "Archivo no encontrado" }))).into_response();
    }
    let key = format!("local:{}", safe_name);
    match probe_media_source(&st, &key, &full_path.to_string_lossy(), &safe_name).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response(),
    }
}

async fn stream_library_file(
    State(st): State<Arc<AppState>>,
    AxumPath(filename): AxumPath<String>,
    Query(q): Query<StreamQuery>,
    headers: HeaderMap,
) -> Response {
    let Some((safe_name, full_path)) = resolve_saved_path(&st.saved_dir, &filename) else {
        return (StatusCode::BAD_REQUEST, "Nombre inválido").into_response();
    };
    let Ok(mut file) = tokio::fs::File::open(&full_path).await else {
        return (StatusCode::NOT_FOUND, "Archivo local no encontrado").into_response();
    };
    let Ok(md) = file.metadata().await else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Error leyendo archivo").into_response();
    };
    let file_size = md.len();
    let is_download = q.download.as_deref() == Some("1");
    let is_dlna = q.dlna.as_deref() == Some("1");
    let content_type = get_stream_mime(&safe_name, is_dlna, is_download);

    let mut resp_builder = Response::builder()
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes");

    if is_download {
        resp_builder = resp_builder.header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename*=UTF-8''{}", urlencoding::encode(&safe_name)),
        );
    }
    if is_dlna {
        resp_builder = resp_builder
            .header("transferMode.dlna.org", "Streaming")
            .header("contentFeatures.dlna.org", "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000");
    }

    if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        let Some((start, end)) = parse_range_header(range_val, file_size) else {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{}", file_size))
                .body(Body::empty())
                .unwrap();
        };
        let _ = file.seek(SeekFrom::Start(start)).await;
        let len = end - start + 1;
        return resp_builder
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {}-{}/{}", start, end, file_size))
            .header(header::CONTENT_LENGTH, len.to_string())
            .body(Body::from_stream(ReaderStream::new(file.take(len))))
            .unwrap();
    }

    resp_builder
        .status(StatusCode::OK)
        .header(header::CONTENT_LENGTH, file_size.to_string())
        .body(Body::from_stream(ReaderStream::new(file)))
        .unwrap()
}

async fn transcode_library_file(
    State(st): State<Arc<AppState>>,
    AxumPath(filename): AxumPath<String>,
    Query(q): Query<TranscodeQuery>,
) -> Response {
    let Some((safe_name, full_path)) = resolve_saved_path(&st.saved_dir, &filename) else {
        return (StatusCode::BAD_REQUEST, "Nombre inválido").into_response();
    };
    if !full_path.exists() {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    }
    let path_str = full_path.to_string_lossy().to_string();
    let key = format!("local:{}", safe_name);
    let video_codec = probe_media_source(&st, &key, &path_str, &safe_name)
        .await
        .ok()
        .and_then(|v| v.get("video").and_then(|vv| vv.get("codec")).and_then(|c| c.as_str()).map(|s| s.to_string()))
        .unwrap_or_default();

    spawn_ffmpeg_transcode(
        &st.ffmpeg_bin,
        &path_str,
        &video_codec,
        q.audio_track.unwrap_or(0),
        q.start.unwrap_or(0.0).max(0.0),
        q.video_mode.as_deref().unwrap_or("copy"),
    )
}

async fn embedded_sub_library(
    State(st): State<Arc<AppState>>,
    AxumPath((filename, sub_index)): AxumPath<(String, usize)>,
    Query(q): Query<SubQuery>,
) -> Response {
    let Some((_, full_path)) = resolve_saved_path(&st.saved_dir, &filename) else {
        return (StatusCode::BAD_REQUEST, "Nombre inválido").into_response();
    };
    if !full_path.exists() {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    }
    spawn_ffmpeg_subtitle(&st.ffmpeg_bin, &full_path.to_string_lossy(), sub_index, q.start.unwrap_or(0.0).max(0.0))
}

async fn audio_onset(
    State(st): State<Arc<AppState>>,
    Query(q): Query<AudioOnsetQuery>,
) -> impl IntoResponse {
    let input = if q.source_type.as_deref() == Some("local") {
        let Some(fname) = q.filename.as_deref() else {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta filename" }))).into_response();
        };
        let Some((_, p)) = resolve_saved_path(&st.saved_dir, fname) else {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Nombre inválido" }))).into_response();
        };
        p.to_string_lossy().to_string()
    } else if let Some(hash) = q.info_hash.as_deref() {
        format!("http://127.0.0.1:{}/api/torrents/{}/stream/{}", st.port, hash.to_ascii_lowercase(), q.file_index.unwrap_or(0))
    } else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta fuente" }))).into_response();
    };

    let out = Command::new(&st.ffmpeg_bin)
        .args([
            "-hide_banner",
            "-t", "90",
            "-i", &input,
            "-map", &format!("0:a:{}?", q.audio_track.unwrap_or(0)),
            "-af", "silencedetect=noise=-32dB:d=0.4",
            "-f", "null",
            "-",
        ])
        .output()
        .await;

    let first_audio_sec = match out {
        Ok(o) => {
            let stderr = String::from_utf8_lossy(&o.stderr);
            stderr
                .lines()
                .find_map(|line| {
                    let idx = line.find("silence_end:")?;
                    line[idx + 12..].trim().split_whitespace().next()?.parse::<f64>().ok()
                })
                .unwrap_or(0.0)
        }
        Err(_) => 0.0,
    };

    Json(json!({ "firstAudioSec": first_audio_sec })).into_response()
}

// --- REAL-TIME HLS STREAMING (100% compatible with iOS Safari, Android Chrome, Smart TVs) ---

async fn cleanup_hls_session(st: &AppState, session_id: &str) {
    if let Some(mut sess) = st.hls_sessions.write().await.remove(session_id) {
        let _ = sess.child.kill().await;
        let _ = tokio::fs::remove_dir_all(&sess.dir).await;
    }
}

async fn start_hls_session(
    State(st): State<Arc<AppState>>,
    Json(body): Json<HlsStartBody>,
) -> impl IntoResponse {
    if let Some(prev) = body.previous_session_id.as_deref() {
        if !prev.is_empty() {
            cleanup_hls_session(&st, prev).await;
        }
    }

    let is_local = body.source_type.as_deref() == Some("local");
    let (input, filename, cache_key) = if is_local {
        let Some(fname) = body.filename.as_deref() else {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta filename" }))).into_response();
        };
        let Some((safe, full)) = resolve_saved_path(&st.saved_dir, fname) else {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Nombre inválido" }))).into_response();
        };
        if !full.exists() {
            return (StatusCode::NOT_FOUND, Json(json!({ "error": "Archivo local no encontrado" }))).into_response();
        }
        (full.to_string_lossy().to_string(), safe.clone(), format!("local:{}", safe))
    } else if let Some(hash) = body.info_hash.as_deref() {
        let lower = hash.to_ascii_lowercase();
        let file_idx = body.file_index.unwrap_or(0);
        let Some(id) = parse_hash_id(&lower) else {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "InfoHash inválido" }))).into_response();
        };
        let Ok(details) = st.api.api_torrent_details(id) else {
            return (StatusCode::NOT_FOUND, Json(json!({ "error": "Torrent no disponible" }))).into_response();
        };
        let Some(fmeta) = details.files.as_ref().and_then(|f| f.get(file_idx)) else {
            return (StatusCode::NOT_FOUND, Json(json!({ "error": "Archivo no encontrado" }))).into_response();
        };
        st.last_activity.write().await.insert(lower.clone(), Instant::now());
        (
            format!("http://127.0.0.1:{}/api/torrents/{}/stream/{}", st.port, lower, file_idx),
            fmeta.name.clone(),
            format!("{}:{}", lower, file_idx),
        )
    } else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta fuente multimedia" }))).into_response();
    };

    let video_codec = probe_media_source(&st, &cache_key, &input, &filename)
        .await
        .ok()
        .and_then(|v| v.get("video").and_then(|vv| vv.get("codec")).and_then(|c| c.as_str()).map(|s| s.to_string()))
        .unwrap_or_default();

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let session_id = format!("hls_{}", ts);
    let hls_dir = std::env::temp_dir().join("trocotv-hls").join(&session_id);
    if let Err(e) = tokio::fs::create_dir_all(&hls_dir).await {
        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response();
    }

    let playlist_path = hls_dir.join("index.m3u8");
    let seg_pattern = hls_dir.join("seg_%05d.ts");
    let start_sec = body.start.unwrap_or(0.0).max(0.0);
    let audio_track = body.audio_track.unwrap_or(0);

    let mut cmd = Command::new(&st.ffmpeg_bin);
    cmd.args(["-hide_banner", "-loglevel", "error"]);
    if start_sec > 0.0 {
        cmd.args(["-noaccurate_seek", "-ss", &format!("{}", start_sec)]);
    }
    cmd.args(["-i", &input, "-map", "0:v:0", "-map", &format!("0:a:{}?", audio_track)]);

    // For universal mobile compatibility (iOS Safari + Android):
    // Copy H.264 directly (0% CPU); transcode HEVC/AV1/other to ultrafast H.264
    if video_codec == "h264" {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args([
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-tune", "zerolatency",
            "-crf", "24",
            "-vf", "scale='min(1280,iw)':-2",
            "-pix_fmt", "yuv420p",
            "-profile:v", "main",
            "-level", "4.0",
        ]);
    }

    cmd.args([
        "-c:a", "aac",
        "-ac", "2",
        "-b:a", "160k",
        "-af", "aresample=async=1",
        "-max_muxing_queue_size", "1024",
        "-f", "hls",
        "-hls_time", "4",
        "-hls_list_size", "20",
        "-hls_flags", "delete_segments+append_list+independent_segments",
        "-hls_segment_filename", &seg_pattern.to_string_lossy(),
        &playlist_path.to_string_lossy(),
    ]);
    cmd.stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);

    let child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            let _ = tokio::fs::remove_dir_all(&hls_dir).await;
            return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": format!("FFmpeg HLS error: {}", e) }))).into_response();
        }
    };

    st.hls_sessions.write().await.insert(
        session_id.clone(),
        HlsSession {
            dir: hls_dir.clone(),
            child,
            last_access: Instant::now(),
        },
    );

    // Wait up to 15 seconds for first HLS segment & playlist to be ready
    for _ in 0..50 {
        if playlist_path.exists() {
            if let Ok(content) = tokio::fs::read_to_string(&playlist_path).await {
                if content.contains(".ts") {
                    break;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }

    Json(json!({
        "ok": true,
        "sessionId": session_id,
        "playlistUrl": format!("/api/hls/{}/index.m3u8", session_id)
    }))
    .into_response()
}

async fn serve_hls_file(
    State(st): State<Arc<AppState>>,
    AxumPath((session_id, file_name)): AxumPath<(String, String)>,
) -> Response {
    let safe_file = Path::new(&file_name).file_name().and_then(|n| n.to_str()).unwrap_or("");
    if safe_file.is_empty() || (!safe_file.ends_with(".m3u8") && !safe_file.ends_with(".ts")) {
        return (StatusCode::BAD_REQUEST, "Archivo HLS inválido").into_response();
    }

    let dir = {
        let mut map = st.hls_sessions.write().await;
        if let Some(sess) = map.get_mut(&session_id) {
            sess.last_access = Instant::now();
            sess.dir.clone()
        } else {
            return (StatusCode::NOT_FOUND, "Sesión HLS expirada").into_response();
        }
    };

    let full_path = dir.join(safe_file);
    match tokio::fs::read(&full_path).await {
        Ok(bytes) => {
            let ct = if safe_file.ends_with(".m3u8") {
                "application/vnd.apple.mpegurl"
            } else {
                "video/mp2t"
            };
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, ct)
                .header(header::CACHE_CONTROL, "no-store")
                .body(Body::from(bytes))
                .unwrap()
        }
        Err(_) => (StatusCode::NOT_FOUND, "Segmento HLS aún no disponible").into_response(),
    }
}

async fn stop_hls_session(
    State(st): State<Arc<AppState>>,
    AxumPath(session_id): AxumPath<String>,
) -> impl IntoResponse {
    cleanup_hls_session(&st, &session_id).await;
    Json(json!({ "ok": true }))
}

// --- DLNA ROUTES ---

async fn dlna_devices(State(st): State<Arc<AppState>>) -> impl IntoResponse {
    let lan_ip = dlna::get_local_lan_ip();
    let devices = dlna::discover_devices(2600).await;
    Json(json!({ "lanIp": lan_ip, "port": st.port, "devices": devices }))
}

async fn dlna_cast_handler(
    State(st): State<Arc<AppState>>,
    Json(body): Json<DlnaCastBody>,
) -> impl IntoResponse {
    let lan_ip = dlna::get_local_lan_ip();
    let base_origin = format!("http://{}:{}", lan_ip, st.port);
    let mode = body.mode.as_deref().unwrap_or("direct");
    let title = body.title.as_deref().unwrap_or("trocoTV");

    let subtitle_url = if body.source_type.as_deref() != Some("local") {
        match (body.info_hash.as_deref(), body.external_sub_index) {
            (Some(h), Some(sub_idx)) => Some(format!("{}/api/torrents/{}/subtitles-srt/{}", base_origin, h.to_ascii_lowercase(), sub_idx)),
            _ => None,
        }
    } else {
        None
    };

    let (stream_url, mime_type) = if body.source_type.as_deref() == Some("local") {
        let Some(fname) = body.filename.as_deref() else {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta filename" }))).into_response();
        };
        let enc = urlencoding::encode(fname);
        if mode == "transcode" {
            (
                format!("{}/api/library/transcode/{}?audioTrack={}&start={}", base_origin, enc, body.audio_track.unwrap_or(0), body.start.unwrap_or(0.0).max(0.0) as u64),
                "video/mp4".to_string(),
            )
        } else {
            (
                format!("{}/api/library/stream/{}?dlna=1", base_origin, enc),
                get_stream_mime(fname, true, false),
            )
        }
    } else if let Some(hash) = body.info_hash.as_deref() {
        let file_idx = body.file_index.unwrap_or(0);
        let file_name = parse_hash_id(hash)
            .and_then(|id| st.api.api_torrent_details(id).ok())
            .and_then(|d| d.files.and_then(|f| f.get(file_idx).map(|fm| fm.name.clone())))
            .unwrap_or_else(|| "video.mp4".to_string());
        if mode == "transcode" {
            (
                format!("{}/api/torrents/{}/transcode/{}?audioTrack={}&start={}", base_origin, hash.to_ascii_lowercase(), file_idx, body.audio_track.unwrap_or(0), body.start.unwrap_or(0.0).max(0.0) as u64),
                "video/mp4".to_string(),
            )
        } else {
            let sub_q = subtitle_url.as_deref().map(|u| format!("&subUrl={}", urlencoding::encode(u))).unwrap_or_default();
            (
                format!("{}/api/torrents/{}/stream/{}?dlna=1{}", base_origin, hash.to_ascii_lowercase(), file_idx, sub_q),
                get_stream_mime(&file_name, true, false),
            )
        }
    } else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta fuente" }))).into_response();
    };

    match dlna::cast_uri(&body.control_url, &stream_url, title, &mime_type, subtitle_url.as_deref()).await {
        Ok(_) => Json(json!({ "ok": true, "streamUrl": stream_url, "mimeType": mime_type })).into_response(),
        Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e }))).into_response(),
    }
}

async fn dlna_control_handler(Json(body): Json<DlnaControlBody>) -> impl IntoResponse {
    match dlna::control(&body.control_url, &body.action, body.time_seconds).await {
        Ok(_) => Json(json!({ "ok": true })).into_response(),
        Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e }))).into_response(),
    }
}

async fn dlna_status_handler(Json(body): Json<DlnaStatusBody>) -> impl IntoResponse {
    Json(dlna::get_status(&body.control_url).await)
}

async fn spa_index(State(st): State<Arc<AppState>>) -> impl IntoResponse {
    let idx = st.public_dir.join("index.html");
    match tokio::fs::read_to_string(&idx).await {
        Ok(html) => Html(html).into_response(),
        Err(_) => (StatusCode::NOT_FOUND, "index.html no encontrado").into_response(),
    }
}

fn load_dotenv_if_present() {
    for candidate in [".env", "../.env"] {
        if let Ok(text) = std::fs::read_to_string(candidate) {
            for raw_line in text.lines() {
                let line = raw_line.trim();
                if line.is_empty() || line.starts_with('#') {
                    continue;
                }
                if let Some((k, v)) = line.split_once('=') {
                    let key = k.trim();
                    let val = v.trim().trim_matches('"').trim_matches('\'');
                    if !key.is_empty() && std::env::var(key).is_err() {
                        std::env::set_var(key, val);
                    }
                }
            }
        }
    }
}

#[tokio::main]
async fn main() {
    load_dotenv_if_present();
    let port: u16 = std::env::var("PORT").ok().and_then(|s| s.parse().ok()).unwrap_or(3000);
    let host = std::env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let low_disk_mode = std::env::var("LOW_DISK_MODE").map(|v| v == "1" || v == "true").unwrap_or(true);
    let idle_ttl_minutes: u64 = std::env::var("IDLE_TTL_MINUTES").ok().and_then(|s| s.parse().ok()).unwrap_or(15);

    let download_dir = std::env::var("DOWNLOAD_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir().join("local-webtor-rust-cache"));
    let saved_dir = std::env::var("SAVED_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("../downloads"));
    let public_dir = std::env::var("PUBLIC_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("../public"));

    let _ = std::fs::create_dir_all(&download_dir);
    let _ = std::fs::create_dir_all(&saved_dir);

    let ffmpeg_bin = find_binary(
        "FFMPEG_PATH",
        "ffmpeg",
        &[
            PathBuf::from("../node_modules/ffmpeg-static/ffmpeg"),
            PathBuf::from("/opt/homebrew/bin/ffmpeg"),
            PathBuf::from("/usr/local/bin/ffmpeg"),
        ],
    );
    let ffprobe_bin = find_binary(
        "FFPROBE_PATH",
        "ffprobe",
        &[
            PathBuf::from("../node_modules/ffprobe-static/bin/darwin/arm64/ffprobe"),
            PathBuf::from("../node_modules/ffprobe-static/bin/darwin/x64/ffprobe"),
            PathBuf::from("/opt/homebrew/bin/ffprobe"),
            PathBuf::from("/usr/local/bin/ffprobe"),
        ],
    );

    let mut session_opts = SessionOptions::default();
    session_opts.fastresume = false;
    let session = Session::new_with_opts(download_dir.clone(), session_opts)
        .await
        .expect("No se pudo iniciar la sesión librqbit");
    let api = Api::new(session, None);

    let state = Arc::new(AppState {
        api,
        port,
        download_dir: download_dir.clone(),
        saved_dir: saved_dir.clone(),
        public_dir: public_dir.clone(),
        ffmpeg_bin: ffmpeg_bin.clone(),
        ffprobe_bin: ffprobe_bin.clone(),
        low_disk_mode,
        probe_cache: RwLock::new(HashMap::new()),
        save_jobs: RwLock::new(HashMap::new()),
        last_activity: RwLock::new(HashMap::new()),
        hls_sessions: RwLock::new(HashMap::new()),
    });

    // Background HLS idle reaper (cleans up HLS temp segments after 5 min idle)
    {
        let hls_reaper = state.clone();
        tokio::spawn(async move {
            let ttl = Duration::from_secs(300);
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                let now = Instant::now();
                let expired: Vec<String> = hls_reaper
                    .hls_sessions
                    .read()
                    .await
                    .iter()
                    .filter(|(_, s)| now.duration_since(s.last_access) > ttl)
                    .map(|(id, _)| id.clone())
                    .collect();
                for id in expired {
                    cleanup_hls_session(&hls_reaper, &id).await;
                }
            }
        });
    }

    // Low-disk mode idle torrent reaper (auto-cleans cache after IDLE_TTL_MINUTES)
    if low_disk_mode && idle_ttl_minutes > 0 {
        let reaper_state = state.clone();
        tokio::spawn(async move {
            let ttl = Duration::from_secs(idle_ttl_minutes * 60);
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                let now = Instant::now();
                let expired: Vec<String> = reaper_state
                    .last_activity
                    .read()
                    .await
                    .iter()
                    .filter(|(_, last)| now.duration_since(**last) > ttl)
                    .map(|(h, _)| h.clone())
                    .collect();
                for h in expired {
                    if let Some(id) = parse_hash_id(&h) {
                        let _ = reaper_state.api.api_torrent_action_delete(id).await;
                    }
                    reaper_state.last_activity.write().await.remove(&h);
                    reaper_state.probe_cache.write().await.retain(|k, _| !k.starts_with(&format!("{}:", h)));
                    println!("[Low-Disk Reaper] Caché liberada para torrent inactivo: {}", h);
                }
            }
        });
    }

    let db_path = std::env::var("DB_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| saved_dir.join("trocotv.db"));
    let auth_store = auth::AuthStore::open(&db_path);

    let auth_router = Router::new()
        .route("/api/auth/me", get(auth::auth_me))
        .route("/api/auth/register", post(auth::auth_register))
        .route("/api/auth/login", post(auth::auth_login))
        .route("/api/auth/logout", post(auth::auth_logout))
        .route("/api/auth/google", get(auth::auth_google_start))
        .route("/api/auth/google/callback", get(auth::auth_google_callback))
        .route("/api/user/sync", get(auth::get_user_sync).put(auth::put_user_sync))
        .with_state(auth_store);

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/torrents", get(list_torrents).post(add_torrent_json))
        .route("/api/torrents/upload", post(upload_torrent_file))
        .route("/api/torrents/:infoHash", get(get_torrent).delete(delete_torrent))
        .route("/api/torrents/:infoHash/stream/:fileIndex", get(stream_torrent_file))
        .route("/api/torrents/:infoHash/probe/:fileIndex", get(probe_torrent_file))
        .route("/api/torrents/:infoHash/transcode/:fileIndex", get(transcode_torrent_file))
        .route("/api/torrents/:infoHash/embedded-sub/:fileIndex/:subIndex", get(embedded_sub_torrent))
        .route("/api/torrents/:infoHash/subtitles/:fileIndex", get(external_sub_vtt))
        .route("/api/torrents/:infoHash/subtitles-srt/:fileIndex", get(external_sub_srt))
        .route("/api/torrents/:infoHash/playlist.m3u", get(playlist_m3u))
        .route("/api/torrents/:infoHash/save/:fileIndex", post(save_torrent_file_local))
        .route("/api/library", get(list_library))
        .route("/api/library/:filename", delete(delete_library_file))
        .route("/api/library/probe/:filename", get(probe_library_file))
        .route("/api/library/stream/:filename", get(stream_library_file))
        .route("/api/library/transcode/:filename", get(transcode_library_file))
        .route("/api/library/embedded-sub/:filename/:subIndex", get(embedded_sub_library))
        .route("/api/catalog/:type/:catalogId", get(catalog::get_catalog))
        .route("/api/meta/:type/:id", get(catalog::get_meta))
        .route("/api/discover", get(catalog::discover_catalog))
        .route("/api/addon/manifest", get(catalog::get_addon_manifest))
        .route("/api/addon/catalog", get(catalog::get_addon_catalog))
        .route("/api/addon/meta", get(catalog::get_addon_meta))
        .route("/api/addon/streams", get(catalog::get_addon_streams))
        .route("/api/opensubtitles/search", get(catalog::search_opensubtitles))
        .route("/api/opensubtitles/fetch", get(catalog::fetch_opensubtitle_vtt))
        .route("/api/archive/movies", get(catalog::get_archive_movies))
        .route("/api/archive/stream/:identifier", get(catalog::get_archive_stream))
        .route("/api/rtvc/catalog", get(catalog::get_rtvc_catalog))
        .route("/api/rtvc/stream", get(catalog::get_rtvc_stream))
        .route("/api/livetv/channels", get(catalog::get_livetv_channels))
        .route("/api/livetv/parse-m3u", post(catalog::parse_livetv_m3u_content))
        .route("/api/livetv/proxy", get(catalog::proxy_livetv_hls))
        .route("/api/audio-onset", get(audio_onset))
        .route("/api/hls/start", post(start_hls_session))
        .route("/api/hls/:sessionId/:fileName", get(serve_hls_file))
        .route("/api/hls/:sessionId", delete(stop_hls_session))
        .route("/api/dlna/devices", get(dlna_devices))
        .route("/api/dlna/cast", post(dlna_cast_handler))
        .route("/api/dlna/control", post(dlna_control_handler))
        .route("/api/dlna/status", post(dlna_status_handler))
        .route("/es/:infoHash", get(spa_index))
        .nest_service("/", ServeDir::new(&public_dir))
        .with_state(state)
        .merge(auth_router)
        .layer(CorsLayer::permissive());

    let bind_addr = format!("{}:{}", host, port);
    let lan_ip = dlna::get_local_lan_ip();
    println!("\n🦀 trocoTV Rust Backend activo en: http://localhost:{}", port);
    println!("📡 Red local (TV / Proyector): http://{}:{}", lan_ip, port);
    println!("⚡ Modo Bajo Disco: {} (TTL inactivo: {} min)", if low_disk_mode { "ACTIVO" } else { "DESACTIVADO" }, idle_ttl_minutes);
    println!("💾 Descargas locales: {}", saved_dir.display());
    println!("🗄️  Base de datos SQLite: {}\n", db_path.display());

    let listener = tokio::net::TcpListener::bind(&bind_addr).await.expect("No se pudo abrir el puerto");
    axum::serve(listener, app).await.expect("Error en el servidor HTTP");
}
