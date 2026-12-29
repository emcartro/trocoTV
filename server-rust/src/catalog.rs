use axum::{
    extract::{Path, Query},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

const CINEMETA_BASE: &str = "https://v3-cinemeta.strem.io";
const OPENSUBTITLES_BASE: &str = "https://opensubtitles-v3.strem.io";

#[derive(Deserialize)]
pub struct OpenSubSearchQuery {
    #[serde(rename = "type")]
    pub media_type: Option<String>,
    #[serde(rename = "imdbId")]
    pub imdb_id: Option<String>,
    pub query: Option<String>,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    pub lang: Option<String>,
    #[serde(rename = "subdlKey")]
    pub subdl_key: Option<String>,
    #[serde(rename = "addonUrls")]
    pub addon_urls: Option<String>,
}

#[derive(Deserialize)]
pub struct OpenSubFetchQuery {
    pub url: Option<String>,
}

#[derive(Deserialize)]
pub struct CatalogQuery {
    pub search: Option<String>,
    pub genre: Option<String>,
    pub skip: Option<u32>,
}

#[derive(Deserialize)]
pub struct DiscoverQuery {
    #[serde(rename = "type")]
    pub media_type: Option<String>,
    pub genre: Option<String>,
    pub year: Option<String>,
    pub director: Option<String>,
    pub actor: Option<String>,
    pub country: Option<String>,
    pub search: Option<String>,
}

#[derive(Deserialize)]
pub struct ManifestQuery {
    pub url: Option<String>,
}

#[derive(Deserialize)]
pub struct StreamsQuery {
    #[serde(rename = "baseUrl")]
    pub base_url: Option<String>,
    #[serde(rename = "type")]
    pub media_type: Option<String>,
    pub id: Option<String>,
}

fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .unwrap_or_default()
}

fn normalize_text(s: &str) -> String {
    s.to_lowercase()
        .replace(['á', 'à', 'ä', 'â'], "a")
        .replace(['é', 'è', 'ë', 'ê'], "e")
        .replace(['í', 'ì', 'ï', 'î'], "i")
        .replace(['ó', 'ò', 'ö', 'ô'], "o")
        .replace(['ú', 'ù', 'ü', 'û'], "u")
        .replace('ñ', "n")
        .trim()
        .to_string()
}

fn country_aliases(norm: &str) -> Vec<&'static str> {
    match norm {
        "espana" => vec!["spain", "espana"],
        "mexico" => vec!["mexico"],
        "eeuu" | "usa" | "estados unidos" => vec!["united states", "usa"],
        "reino unido" | "inglaterra" => vec!["united kingdom", "uk"],
        "francia" => vec!["france"],
        "alemania" => vec!["germany"],
        "italia" => vec!["italy"],
        "japon" => vec!["japan"],
        "corea" => vec!["south korea", "korea"],
        "brasil" => vec!["brazil"],
        "canada" => vec!["canada"],
        "argentina" => vec!["argentina"],
        "colombia" => vec!["colombia"],
        "india" => vec!["india"],
        _ => vec![],
    }
}

fn extract_years(s: &str) -> Vec<u32> {
    let mut out = Vec::new();
    let bytes = s.as_bytes();
    let mut i = 0;
    while i + 4 <= bytes.len() {
        if bytes[i..i + 4].iter().all(|b| b.is_ascii_digit()) {
            if let Ok(y) = std::str::from_utf8(&bytes[i..i + 4]).unwrap_or("").parse::<u32>() {
                if (1900..=2100).contains(&y) {
                    out.push(y);
                }
            }
            i += 4;
        } else {
            i += 1;
        }
    }
    out
}

fn matches_year(meta: &Value, year_filter: &str) -> bool {
    let raw = meta
        .get("year")
        .and_then(|v| v.as_str())
        .or_else(|| meta.get("releaseInfo").and_then(|v| v.as_str()))
        .unwrap_or("");
    let years = extract_years(raw);
    if years.is_empty() {
        return false;
    }
    if let Some((a, b)) = year_filter.split_once('-') {
        if let (Ok(min_y), Ok(max_y)) = (a.trim().parse::<u32>(), b.trim().parse::<u32>()) {
            return years.iter().any(|&y| y >= min_y && y <= max_y);
        }
    }
    if let Ok(exact) = year_filter.trim().parse::<u32>() {
        return years.contains(&exact);
    }
    raw.contains(year_filter)
}

fn matches_country(meta: &Value, country_filter: &str) -> bool {
    let norm = normalize_text(country_filter);
    let meta_country = normalize_text(meta.get("country").and_then(|v| v.as_str()).unwrap_or(""));
    if meta_country.is_empty() {
        return false;
    }
    let aliases = country_aliases(&norm);
    if !aliases.is_empty() {
        aliases.iter().any(|a| meta_country.contains(a))
    } else {
        meta_country.contains(&norm)
    }
}

fn value_string_list(val: Option<&Value>) -> Vec<String> {
    match val {
        Some(Value::Array(arr)) => arr
            .iter()
            .filter_map(|v| v.as_str().map(normalize_text))
            .collect(),
        Some(Value::String(s)) => vec![normalize_text(s)],
        _ => vec![],
    }
}

pub fn normalize_addon_base_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return None;
    }
    let stripped = trimmed
        .trim_end_matches('/')
        .strip_suffix("/manifest.json")
        .unwrap_or(trimmed.trim_end_matches('/'))
        .trim_end_matches('/');
    Some(stripped.to_string())
}

pub async fn get_catalog(
    Path((media_type, catalog_id)): Path<(String, String)>,
    Query(q): Query<CatalogQuery>,
) -> impl IntoResponse {
    if media_type != "movie" && media_type != "series" {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Tipo inválido" }))).into_response();
    }
    let url = if let Some(s) = q.search.as_deref().filter(|s| !s.trim().is_empty()) {
        format!(
            "{}/catalog/{}/{}/search={}.json",
            CINEMETA_BASE,
            media_type,
            catalog_id,
            urlencoding::encode(s.trim())
        )
    } else if let Some(g) = q.genre.as_deref().filter(|s| !s.trim().is_empty()) {
        format!(
            "{}/catalog/{}/{}/genre={}.json",
            CINEMETA_BASE,
            media_type,
            catalog_id,
            urlencoding::encode(g.trim())
        )
    } else if let Some(skip) = q.skip.filter(|&s| s > 0) {
        format!("{}/catalog/{}/{}/skip={}.json", CINEMETA_BASE, media_type, catalog_id, skip)
    } else {
        format!("{}/catalog/{}/{}.json", CINEMETA_BASE, media_type, catalog_id)
    };

    match http_client().get(&url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(data) => Json(data).into_response(),
            Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.to_string() }))).into_response(),
        },
        Ok(resp) => (
            StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY),
            Json(json!({ "error": "Error consultando Cinemeta" })),
        )
            .into_response(),
        Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

pub async fn get_meta(Path((media_type, id)): Path<(String, String)>) -> impl IntoResponse {
    if media_type != "movie" && media_type != "series" {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Tipo inválido" }))).into_response();
    }
    let url = format!("{}/meta/{}/{}.json", CINEMETA_BASE, media_type, urlencoding::encode(&id));
    match http_client().get(&url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(data) => Json(data).into_response(),
            Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.to_string() }))).into_response(),
        },
        _ => (StatusCode::NOT_FOUND, Json(json!({ "error": "Metadatos no encontrados" }))).into_response(),
    }
}

pub async fn discover_catalog(Query(q): Query<DiscoverQuery>) -> impl IntoResponse {
    let types: Vec<&str> = match q.media_type.as_deref().unwrap_or("all") {
        "movie" => vec!["movie"],
        "series" => vec!["series"],
        _ => vec!["movie", "series"],
    };

    let genre = q.genre.unwrap_or_default().trim().to_string();
    let year = q.year.unwrap_or_default().trim().to_string();
    let director = q.director.unwrap_or_default().trim().to_string();
    let actor = q.actor.unwrap_or_default().trim().to_string();
    let country = q.country.unwrap_or_default().trim().to_string();
    let search = q.search.unwrap_or_default().trim().to_string();

    let mut urls: Vec<(String, String)> = Vec::new();
    for t in &types {
        if !search.is_empty() {
            urls.push((
                t.to_string(),
                format!("{}/catalog/{}/top/search={}.json", CINEMETA_BASE, t, urlencoding::encode(&search)),
            ));
        } else if !genre.is_empty() {
            urls.push((
                t.to_string(),
                format!("{}/catalog/{}/top/genre={}.json", CINEMETA_BASE, t, urlencoding::encode(&genre)),
            ));
            urls.push((
                t.to_string(),
                format!("{}/catalog/{}/imdbRating/genre={}.json", CINEMETA_BASE, t, urlencoding::encode(&genre)),
            ));
        } else {
            urls.push((t.to_string(), format!("{}/catalog/{}/top.json", CINEMETA_BASE, t)));
            urls.push((t.to_string(), format!("{}/catalog/{}/top/skip=50.json", CINEMETA_BASE, t)));
            urls.push((t.to_string(), format!("{}/catalog/{}/imdbRating.json", CINEMETA_BASE, t)));
        }
        if !director.is_empty() && search.is_empty() {
            urls.push((
                t.to_string(),
                format!("{}/catalog/{}/top/search={}.json", CINEMETA_BASE, t, urlencoding::encode(&director)),
            ));
        }
        if !actor.is_empty() && search.is_empty() {
            urls.push((
                t.to_string(),
                format!("{}/catalog/{}/top/search={}.json", CINEMETA_BASE, t, urlencoding::encode(&actor)),
            ));
        }
    }

    let client = http_client();
    let mut handles = Vec::new();
    for (t, u) in urls {
        let c = client.clone();
        handles.push(tokio::spawn(async move {
            let mut items = Vec::new();
            if let Ok(resp) = c.get(&u).send().await {
                if resp.status().is_success() {
                    if let Ok(val) = resp.json::<Value>().await {
                        if let Some(arr) = val.get("metas").and_then(|m| m.as_array()) {
                            for item in arr {
                                let mut obj = item.clone();
                                if let Some(map) = obj.as_object_mut() {
                                    map.entry("type").or_insert(Value::String(t.clone()));
                                }
                                items.push(obj);
                            }
                        }
                    }
                }
            }
            items
        }));
    }

    let mut seen = HashSet::new();
    let mut pool = Vec::new();
    for h in handles {
        if let Ok(batch) = h.await {
            for item in batch {
                let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let tp = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
                let key = format!("{}:{}", tp, id);
                if !id.is_empty() && seen.insert(key) {
                    pool.push(item);
                }
            }
        }
    }

    let norm_genre = normalize_text(&genre);
    let norm_director = normalize_text(&director);
    let norm_actor = normalize_text(&actor);

    let filtered: Vec<Value> = pool
        .into_iter()
        .filter(|m| {
            if !norm_genre.is_empty() {
                let genres = value_string_list(m.get("genres").or_else(|| m.get("genre")));
                if !genres.iter().any(|g| g.contains(&norm_genre)) {
                    return false;
                }
            }
            if !year.is_empty() && !matches_year(m, &year) {
                return false;
            }
            if !norm_director.is_empty() {
                let dirs = value_string_list(m.get("director"));
                if !dirs.iter().any(|d| d.contains(&norm_director)) {
                    return false;
                }
            }
            if !norm_actor.is_empty() {
                let actors = value_string_list(m.get("cast"));
                if !actors.iter().any(|a| a.contains(&norm_actor)) {
                    return false;
                }
            }
            if !country.is_empty() && !matches_country(m, &country) {
                return false;
            }
            true
        })
        .collect();

    let total = filtered.len();
    let metas: Vec<Value> = filtered.into_iter().take(60).collect();
    Json(json!({ "total": total, "metas": metas })).into_response()
}

pub async fn get_addon_manifest(Query(q): Query<ManifestQuery>) -> impl IntoResponse {
    let Some(base_url) = q.url.as_deref().and_then(normalize_addon_base_url) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "URL de manifest.json inválida" }))).into_response();
    };
    let target = format!("{}/manifest.json", base_url);
    match http_client().get(&target).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(manifest) if manifest.get("id").is_some() && manifest.get("name").is_some() => {
                Json(json!({ "baseUrl": base_url, "manifest": manifest })).into_response()
            }
            _ => (StatusCode::BAD_REQUEST, Json(json!({ "error": "Manifest de Stremio inválido" }))).into_response(),
        },
        Ok(resp) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("El complemento respondió HTTP {}", resp.status()) })),
        )
            .into_response(),
        Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

pub async fn get_addon_streams(Query(q): Query<StreamsQuery>) -> impl IntoResponse {
    let Some(base_url) = q.base_url.as_deref().and_then(normalize_addon_base_url) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "streams": [] }))).into_response();
    };
    let media_type = q.media_type.unwrap_or_default();
    let id = q.id.unwrap_or_default();
    if (media_type != "movie" && media_type != "series") || id.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "streams": [] }))).into_response();
    }

    let target = format!(
        "{}/stream/{}/{}.json",
        base_url,
        media_type,
        urlencoding::encode(&id)
    );
    match http_client().get(&target).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<HashMap<String, Value>>().await {
            Ok(mut map) => {
                let streams = map.remove("streams").unwrap_or_else(|| json!([]));
                Json(json!({ "streams": streams })).into_response()
            }
            Err(_) => Json(json!({ "streams": [] })).into_response(),
        },
        _ => Json(json!({ "streams": [] })).into_response(),
    }
}

pub async fn search_opensubtitles(Query(q): Query<OpenSubSearchQuery>) -> impl IntoResponse {
    let client = http_client();
    let mut media_type = q.media_type.clone().unwrap_or_else(|| "movie".to_string());
    if media_type != "movie" && media_type != "series" {
        media_type = "movie".to_string();
    }

    let mut imdb_id = q.imdb_id.clone().unwrap_or_default().trim().to_string();

    // If no IMDb ID provided, resolve via Cinemeta search
    if imdb_id.is_empty() {
        let raw_query = q.query.clone().unwrap_or_default().trim().to_string();
        if raw_query.is_empty() {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Ingresa un título o IMDb ID" }))).into_response();
        }
        let try_types: Vec<&str> = if q.season.is_some() || q.episode.is_some() {
            vec!["series", "movie"]
        } else if media_type == "series" {
            vec!["series", "movie"]
        } else {
            vec!["movie", "series"]
        };

        for t in try_types {
            let search_url = format!(
                "{}/catalog/{}/top/search={}.json",
                CINEMETA_BASE,
                t,
                urlencoding::encode(&raw_query)
            );
            if let Ok(resp) = client.get(&search_url).send().await {
                if resp.status().is_success() {
                    if let Ok(val) = resp.json::<Value>().await {
                        if let Some(first) = val.get("metas").and_then(|m| m.as_array()).and_then(|a| a.first()) {
                            if let Some(id) = first.get("id").and_then(|v| v.as_str()) {
                                imdb_id = id.to_string();
                                media_type = t.to_string();
                                break;
                            }
                        }
                    }
                }
            }
        }
    }

    if imdb_id.is_empty() {
        return Json(json!({ "imdbId": "", "subtitles": [] })).into_response();
    }

    // Build OpenSubtitles v3 resource ID (series uses tt123456:season:episode)
    let full_id = if media_type == "series" && !imdb_id.contains(':') {
        let s = q.season.unwrap_or(1);
        let e = q.episode.unwrap_or(1);
        format!("{}:{}:{}", imdb_id, s, e)
    } else {
        imdb_id.clone()
    };

    let target = format!(
        "{}/subtitles/{}/{}.json",
        OPENSUBTITLES_BASE,
        media_type,
        urlencoding::encode(&full_id)
    );

    let lang_filter = q.lang.unwrap_or_default().trim().to_ascii_lowercase();
    let subdl_key = q
        .subdl_key
        .clone()
        .filter(|k| !k.trim().is_empty())
        .or_else(|| std::env::var("SUBDL_API_KEY").ok().filter(|k| !k.trim().is_empty()));

    let mut all_subs: Vec<Value> = Vec::new();

    // 1. OpenSubtitles v3 (always free, no key required)
    if let Ok(resp) = client.get(&target).send().await {
        if resp.status().is_success() {
            if let Ok(data) = resp.json::<Value>().await {
                let raw_subs = data
                    .get("subtitles")
                    .and_then(|s| s.as_array())
                    .cloned()
                    .unwrap_or_default();
                for s in raw_subs {
                    let Some(url) = s.get("url").and_then(|v| v.as_str()) else { continue };
                    let lang = s.get("lang").and_then(|v| v.as_str()).unwrap_or("und").to_ascii_lowercase();
                    if !lang_filter.is_empty() && lang != lang_filter {
                        continue;
                    }
                    let filename = s
                        .get("subtitleFileName")
                        .or_else(|| s.get("movieReleaseName"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("Subtítulo OpenSubtitles")
                        .to_string();
                    let release = s.get("movieReleaseName").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let id = s.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    all_subs.push(json!({
                        "id": id,
                        "source": "OpenSubtitles",
                        "lang": lang,
                        "filename": filename,
                        "release": release,
                        "url": url
                    }));
                }
            }
        }
    }

    // 2. SubDL official API v1 (if SUBDL_API_KEY env or user key is set)
    if let Some(api_key) = subdl_key {
        let base_imdb = imdb_id.split(':').next().unwrap_or(&imdb_id);
        let subdl_lang = match lang_filter.as_str() {
            "spa" | "es" => "ES",
            "eng" | "en" => "EN",
            _ => "ES,EN",
        };
        let mut subdl_url = format!(
            "https://api.subdl.com/api/v1/subtitles?api_key={}&imdb_id={}&languages={}",
            urlencoding::encode(api_key.trim()),
            urlencoding::encode(base_imdb),
            subdl_lang
        );
        if media_type == "series" {
            if let Some(s) = q.season {
                subdl_url.push_str(&format!("&season_number={}", s));
            }
            if let Some(e) = q.episode {
                subdl_url.push_str(&format!("&episode_number={}", e));
            }
        }
        if let Ok(resp) = client.get(&subdl_url).send().await {
            if resp.status().is_success() {
                if let Ok(data) = resp.json::<Value>().await {
                    if let Some(arr) = data.get("subtitles").and_then(|v| v.as_array()) {
                        for s in arr.iter().take(20) {
                            let Some(dl_path) = s.get("url").and_then(|v| v.as_str()) else { continue };
                            let full_dl = if dl_path.starts_with("http") {
                                dl_path.to_string()
                            } else {
                                format!("https://dl.subdl.com{}", dl_path)
                            };
                            let lang = s.get("lang").and_then(|v| v.as_str()).unwrap_or("es").to_ascii_lowercase();
                            let release = s.get("release_name").and_then(|v| v.as_str()).unwrap_or("SubDL").to_string();
                            all_subs.push(json!({
                                "id": dl_path,
                                "source": "SubDL",
                                "lang": lang,
                                "filename": release,
                                "release": s.get("author").and_then(|v| v.as_str()).unwrap_or("SubDL"),
                                "url": full_dl
                            }));
                        }
                    }
                }
            }
        }
    }

    // 3. Any user-installed Stremio subtitle add-ons passed via addonUrls (comma-separated base URLs)
    if let Some(urls_csv) = q.addon_urls.as_deref() {
        for raw_base in urls_csv.split(',').take(5) {
            let Some(base) = normalize_addon_base_url(raw_base) else { continue };
            let addon_target = format!("{}/subtitles/{}/{}.json", base, media_type, urlencoding::encode(&full_id));
            if let Ok(resp) = client.get(&addon_target).send().await {
                if resp.status().is_success() {
                    if let Ok(data) = resp.json::<Value>().await {
                        if let Some(arr) = data.get("subtitles").and_then(|v| v.as_array()) {
                            for s in arr.iter().take(15) {
                                let Some(u) = s.get("url").and_then(|v| v.as_str()) else { continue };
                                let lang = s.get("lang").and_then(|v| v.as_str()).unwrap_or("und").to_ascii_lowercase();
                                if !lang_filter.is_empty() && lang != lang_filter {
                                    continue;
                                }
                                let fname = s
                                    .get("subtitleFileName")
                                    .or_else(|| s.get("id"))
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("Subtítulo Add-on")
                                    .to_string();
                                all_subs.push(json!({
                                    "id": u,
                                    "source": "Add-on",
                                    "lang": lang,
                                    "filename": fname,
                                    "release": base,
                                    "url": u
                                }));
                            }
                        }
                    }
                }
            }
        }
    }

    // Prioritize Spanish, then English, then others
    all_subs.sort_by_key(|s| {
        match s.get("lang").and_then(|v| v.as_str()).unwrap_or("") {
            "spa" | "es" | "spanish" => 0,
            "eng" | "en" | "english" => 1,
            _ => 2,
        }
    });

    let limited: Vec<Value> = all_subs.into_iter().take(50).collect();
    Json(json!({
        "imdbId": full_id,
        "type": media_type,
        "subtitles": limited
    }))
    .into_response()
}

pub async fn fetch_opensubtitle_vtt(Query(q): Query<OpenSubFetchQuery>) -> impl IntoResponse {
    let raw_url = q.url.unwrap_or_default().trim().to_string();
    let allowed = raw_url.starts_with("https://") || raw_url.starts_with("http://");
    if !allowed {
        return (StatusCode::BAD_REQUEST, "URL de subtítulo inválida").into_response();
    }

    match http_client().get(&raw_url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.bytes().await {
            Ok(bytes) => {
                // If response is a ZIP archive (e.g. SubDL), extract first .srt/.vtt entry using unzip via std/zip or plain text
                let raw_text = if bytes.len() >= 4 && &bytes[0..2] == b"PK" {
                    // Extract first .srt/.vtt from zip using python3/unzip if available, fallback error
                    let tmp_zip = std::env::temp_dir().join(format!("sub_{}.zip", std::process::id()));
                    let _ = tokio::fs::write(&tmp_zip, &bytes).await;
                    let out = tokio::process::Command::new("sh")
                        .args(["-c", &format!("unzip -p '{}' '*.srt' '*.vtt' 2>/dev/null || true", tmp_zip.display())])
                        .output()
                        .await;
                    let _ = tokio::fs::remove_file(&tmp_zip).await;
                    match out {
                        Ok(o) if !o.stdout.is_empty() => String::from_utf8_lossy(&o.stdout).to_string(),
                        _ => return (StatusCode::BAD_GATEWAY, "No se pudo extraer .srt del ZIP de SubDL").into_response(),
                    }
                } else {
                    String::from_utf8_lossy(&bytes).to_string()
                };

                let raw = raw_text.replace('\u{feff}', "").replace("\r\n", "\n");
                let vtt = if raw.trim_start().starts_with("WEBVTT") {
                    raw
                } else {
                    let converted: String = raw
                        .lines()
                        .map(|l| if l.contains("-->") { l.replace(',', ".") } else { l.to_string() })
                        .collect::<Vec<_>>()
                        .join("\n");
                    format!("WEBVTT\n\n{}", converted)
                };
                axum::response::Response::builder()
                    .status(StatusCode::OK)
                    .header(axum::http::header::CONTENT_TYPE, "text/vtt; charset=utf-8")
                    .body(axum::body::Body::from(vtt))
                    .unwrap()
            }
            Err(e) => (StatusCode::BAD_GATEWAY, e.to_string()).into_response(),
        },
        _ => (StatusCode::BAD_GATEWAY, "No se pudo descargar el subtítulo").into_response(),
    }
}

// Public domain feature films from Internet Archive (archive.org) with instant fallback
pub async fn get_archive_movies() -> impl IntoResponse {
    let url = "https://archive.org/advancedsearch.php?q=collection%3Afeature_films%20AND%20mediatype%3Amovies&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=year&sort%5B%5D=downloads+desc&rows=24&page=1&output=json";
    if let Ok(resp) = http_client().get(url).send().await {
        if resp.status().is_success() {
            if let Ok(data) = resp.json::<Value>().await {
                let docs = data
                    .get("response")
                    .and_then(|r| r.get("docs"))
                    .and_then(|d| d.as_array())
                    .cloned()
                    .unwrap_or_default();

                let metas: Vec<Value> = docs
                    .into_iter()
                    .filter_map(|d| {
                        let id = d.get("identifier").and_then(|v| v.as_str())?.to_string();
                        let title = d.get("title").and_then(|v| v.as_str()).unwrap_or(&id).to_string();
                        let year = d
                            .get("year")
                            .map(|v| match v {
                                Value::String(s) => s.clone(),
                                Value::Number(n) => n.to_string(),
                                _ => String::new(),
                            })
                            .unwrap_or_default();
                        Some(json!({
                            "id": format!("archive:{}", id),
                            "archiveId": id,
                            "type": "archive",
                            "name": title,
                            "year": year,
                            "poster": format!("https://archive.org/services/img/{}", id)
                        }))
                    })
                    .collect();
                if !metas.is_empty() {
                    return Json(json!({ "metas": metas })).into_response();
                }
            }
        }
    }

    let fallback = vec![
        ("night_of_the_living_dead", "Night of the Living Dead", "1968"),
        ("Charade1963", "Charade", "1963"),
        ("his_girl_friday", "His Girl Friday", "1940"),
        ("house_on_haunted_hill_ipod", "House on Haunted Hill", "1959"),
        ("CarnivalofSouls", "Carnival of Souls", "1962"),
        ("TheGeneral1926", "The General", "1926"),
        ("Nosferatu1922", "Nosferatu", "1922"),
        ("Plan_9_from_Outer_Space_1959", "Plan 9 from Outer Space", "1959"),
    ];
    let metas: Vec<Value> = fallback
        .into_iter()
        .map(|(id, name, year)| {
            json!({
                "id": format!("archive:{}", id),
                "archiveId": id,
                "type": "archive",
                "name": name,
                "year": year,
                "poster": format!("https://archive.org/services/img/{}", id)
            })
        })
        .collect();
    Json(json!({ "metas": metas })).into_response()
}

pub async fn get_archive_stream(Path(identifier): Path<String>) -> impl IntoResponse {
    let url = format!("https://archive.org/metadata/{}", urlencoding::encode(&identifier));
    match http_client().get(&url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(data) => {
                let files = data.get("files").and_then(|f| f.as_array()).cloned().unwrap_or_default();
                let mp4 = files.iter().find(|f| {
                    let name = f.get("name").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
                    name.ends_with(".mp4") && !name.contains("512kb")
                }).or_else(|| {
                    files.iter().find(|f| {
                        f.get("name").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase().ends_with(".mp4")
                    })
                });

                if let Some(f) = mp4 {
                    let fname = f.get("name").and_then(|v| v.as_str()).unwrap_or("");
                    let stream_url = format!("https://archive.org/download/{}/{}", urlencoding::encode(&identifier), urlencoding::encode(fname));
                    return Json(json!({ "ok": true, "streamUrl": stream_url, "filename": fname })).into_response();
                }
                (StatusCode::NOT_FOUND, Json(json!({ "error": "No se encontró archivo MP4 reproducible" }))).into_response()
            }
            Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.to_string() }))).into_response(),
        },
        _ => (StatusCode::BAD_GATEWAY, Json(json!({ "error": "No se pudo consultar Internet Archive" }))).into_response(),
    }
}
