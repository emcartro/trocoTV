use axum::{
    body::Body,
    extract::{Path, Query},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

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

#[derive(Deserialize)]
pub struct AddonCatalogQuery {
    #[serde(rename = "baseUrl")]
    pub base_url: Option<String>,
    #[serde(rename = "type")]
    pub media_type: Option<String>,
    pub id: Option<String>,
    pub genre: Option<String>,
    pub skip: Option<u32>,
}

#[derive(Deserialize)]
pub struct AddonMetaQuery {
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
    let mut extra_parts: Vec<String> = Vec::new();
    if let Some(s) = q.search.as_deref().filter(|s| !s.trim().is_empty()) {
        extra_parts.push(format!("search={}", urlencoding::encode(s.trim())));
    }
    if let Some(g) = q.genre.as_deref().filter(|s| !s.trim().is_empty()) {
        extra_parts.push(format!("genre={}", urlencoding::encode(g.trim())));
    }
    if let Some(skip) = q.skip.filter(|&s| s > 0) {
        extra_parts.push(format!("skip={}", skip));
    }

    let url = if extra_parts.is_empty() {
        format!("{}/catalog/{}/{}.json", CINEMETA_BASE, media_type, catalog_id)
    } else {
        format!(
            "{}/catalog/{}/{}/{}.json",
            CINEMETA_BASE,
            media_type,
            catalog_id,
            extra_parts.join("&")
        )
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
        if !year.is_empty() && search.is_empty() {
            let parsed_years: Vec<u32> = if let Some((a, b)) = year.split_once('-') {
                match (a.trim().parse::<u32>(), b.trim().parse::<u32>()) {
                    (Ok(min_y), Ok(max_y)) if min_y <= max_y && (max_y - min_y) <= 4 => {
                        (min_y..=max_y).rev().collect()
                    }
                    _ => vec![],
                }
            } else if let Ok(exact_y) = year.trim().parse::<u32>() {
                if (1900..=2100).contains(&exact_y) {
                    vec![exact_y]
                } else {
                    vec![]
                }
            } else {
                vec![]
            };
            for y in parsed_years {
                urls.push((
                    t.to_string(),
                    format!("{}/catalog/{}/year/genre={}.json", CINEMETA_BASE, t, y),
                ));
            }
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

pub async fn get_addon_catalog(Query(q): Query<AddonCatalogQuery>) -> impl IntoResponse {
    let Some(base) = q.base_url.as_deref().and_then(normalize_addon_base_url) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "baseUrl inválida", "metas": [] }))).into_response();
    };
    let Some(media_type) = q.media_type.as_deref().filter(|s| !s.trim().is_empty()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta type", "metas": [] }))).into_response();
    };
    let Some(id) = q.id.as_deref().filter(|s| !s.trim().is_empty()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta id", "metas": [] }))).into_response();
    };

    let mut extra_parts: Vec<String> = Vec::new();
    if let Some(g) = q.genre.as_deref().filter(|s| !s.trim().is_empty()) {
        extra_parts.push(format!("genre={}", urlencoding::encode(g.trim())));
    }
    if let Some(skip) = q.skip.filter(|&s| s > 0) {
        extra_parts.push(format!("skip={}", skip));
    }

    let url = if extra_parts.is_empty() {
        format!("{}/catalog/{}/{}.json", base, urlencoding::encode(media_type), urlencoding::encode(id))
    } else {
        format!(
            "{}/catalog/{}/{}/{}.json",
            base,
            urlencoding::encode(media_type),
            urlencoding::encode(id),
            extra_parts.join("&")
        )
    };

    match http_client().get(&url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(data) => Json(data).into_response(),
            Err(_) => Json(json!({ "metas": [] })).into_response(),
        },
        _ => Json(json!({ "metas": [] })).into_response(),
    }
}

pub async fn get_addon_meta(Query(q): Query<AddonMetaQuery>) -> impl IntoResponse {
    let Some(base) = q.base_url.as_deref().and_then(normalize_addon_base_url) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "baseUrl inválida" }))).into_response();
    };
    let Some(media_type) = q.media_type.as_deref().filter(|s| !s.trim().is_empty()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta type" }))).into_response();
    };
    let Some(id) = q.id.as_deref().filter(|s| !s.trim().is_empty()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Falta id" }))).into_response();
    };

    let url = format!("{}/meta/{}/{}.json", base, urlencoding::encode(media_type), urlencoding::encode(id));
    match http_client().get(&url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(data) => Json(data).into_response(),
            Err(_) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": "Metadatos inválidos" }))).into_response(),
        },
        _ => (StatusCode::NOT_FOUND, Json(json!({ "error": "Metadatos no encontrados en el add-on" }))).into_response(),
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

// Curated public domain classic feature films with verified IMDb metadata & Metahub posters
pub async fn get_archive_movies() -> impl IntoResponse {
    let classics: Vec<Value> = vec![
        json!({
            "id": "tt0063350",
            "archiveId": "night_of_the_living_dead",
            "type": "movie",
            "name": "Night of the Living Dead",
            "year": "1968",
            "runtime": "96 min",
            "imdbRating": "7.8",
            "genres": ["Horror", "Thriller"],
            "director": ["George A. Romero"],
            "cast": ["Duane Jones", "Judith O'Dea", "Karl Hardman"],
            "country": "United States",
            "description": "Un grupo de desconocidos atrapados en una granja de Pensilvania lucha por sobrevivir mientras los muertos vuelven a la vida."
        }),
        json!({
            "id": "tt0056923",
            "archiveId": "Charade1963",
            "type": "movie",
            "name": "Charade",
            "year": "1963",
            "runtime": "113 min",
            "imdbRating": "7.9",
            "genres": ["Comedy", "Mystery", "Romance"],
            "director": ["Stanley Donen"],
            "cast": ["Cary Grant", "Audrey Hepburn", "Walter Matthau"],
            "country": "United States",
            "description": "Romance y suspenso en París cuando una viuda es perseguida por varios hombres tras la fortuna desaparecida de su esposo."
        }),
        json!({
            "id": "tt0032599",
            "archiveId": "his_girl_friday",
            "type": "movie",
            "name": "His Girl Friday",
            "year": "1940",
            "runtime": "92 min",
            "imdbRating": "7.8",
            "genres": ["Comedy", "Drama", "Romance"],
            "director": ["Howard Hawks"],
            "cast": ["Cary Grant", "Rosalind Russell", "Ralph Bellamy"],
            "country": "United States",
            "description": "Un astuto editor de periódico intenta impedir que su exesposa y mejor reportera se vuelva a casar tentándola con una última gran noticia."
        }),
        json!({
            "id": "tt0017136",
            "archiveId": "Metropolis1927",
            "type": "movie",
            "name": "Metropolis",
            "year": "1927",
            "runtime": "153 min",
            "imdbRating": "8.3",
            "genres": ["Drama", "Sci-Fi"],
            "director": ["Fritz Lang"],
            "cast": ["Brigitte Helm", "Alfred Abel", "Gustav Fröhlich"],
            "country": "Germany",
            "description": "En una futurista megaciudad dividida entre pensadores y obreros, el hijo del gobernador descubre el duro mundo subterráneo."
        }),
        json!({
            "id": "tt0012349",
            "archiveId": "TheKid1921",
            "type": "movie",
            "name": "The Kid",
            "year": "1921",
            "runtime": "68 min",
            "imdbRating": "8.2",
            "genres": ["Comedy", "Drama", "Family"],
            "director": ["Charles Chaplin"],
            "cast": ["Charles Chaplin", "Jackie Coogan", "Edna Purviance"],
            "country": "United States",
            "description": "El vagabundo encuentra a un bebé abandonado y lo cría con ingenio y ternura en una de las obras maestras de Chaplin."
        }),
        json!({
            "id": "tt0017925",
            "archiveId": "TheGeneral1926",
            "type": "movie",
            "name": "The General",
            "year": "1926",
            "runtime": "78 min",
            "imdbRating": "8.1",
            "genres": ["Action", "Adventure", "Comedy"],
            "director": ["Buster Keaton", "Clyde Bruckman"],
            "cast": ["Buster Keaton", "Marion Mack", "Glen Cavender"],
            "country": "United States",
            "description": "Cuando espías roban su querida locomotora durante la Guerra Civil, un maquinista emprende una espectacular persecución en solitario."
        }),
        json!({
            "id": "tt0010323",
            "archiveId": "TheCabinetOfDrCaligari1920",
            "type": "movie",
            "name": "The Cabinet of Dr. Caligari",
            "year": "1920",
            "runtime": "76 min",
            "imdbRating": "8.0",
            "genres": ["Horror", "Mystery", "Thriller"],
            "director": ["Robert Wiene"],
            "cast": ["Werner Krauss", "Conrad Veidt", "Lil Dagover"],
            "country": "Germany",
            "description": "Un hipnotizador utiliza a un sonámbulo para cometer asesinatos en un inquietante pueblo alemán; joya del expresionismo."
        }),
        json!({
            "id": "tt0013442",
            "archiveId": "Nosferatu1922",
            "type": "movie",
            "name": "Nosferatu",
            "year": "1922",
            "runtime": "94 min",
            "imdbRating": "7.9",
            "genres": ["Fantasy", "Horror"],
            "director": ["F.W. Murnau"],
            "cast": ["Max Schreck", "Gustav von Wangenheim", "Greta Schröder"],
            "country": "Germany",
            "description": "El conde Orlok, un vampiro de los Cárpatos, lleva el terror y la plaga a la ciudad de Wisborg en este clásico del cine mudo."
        }),
        json!({
            "id": "tt0016220",
            "archiveId": "ThePhantomOfTheOpera1925",
            "type": "movie",
            "name": "The Phantom of the Opera",
            "year": "1925",
            "runtime": "93 min",
            "imdbRating": "7.5",
            "genres": ["Drama", "Horror"],
            "director": ["Rupert Julian"],
            "cast": ["Lon Chaney", "Mary Philbin", "Norman Kerry"],
            "country": "United States",
            "description": "Un misterioso compositor desfigurado acecha las catacumbas de la Ópera de París obsesionado con una joven soprano."
        }),
        json!({
            "id": "tt0037638",
            "archiveId": "Detour1945",
            "type": "movie",
            "name": "Detour",
            "year": "1945",
            "runtime": "68 min",
            "imdbRating": "7.3",
            "genres": ["Crime", "Drama", "Thriller"],
            "director": ["Edgar G. Ulmer"],
            "cast": ["Tom Neal", "Ann Savage", "Claudia Drake"],
            "country": "United States",
            "description": "Un pianista que viaja a dedo rumbo a Hollywood queda atrapado en una espiral fatal tras un accidente inesperado."
        }),
        json!({
            "id": "tt0042369",
            "archiveId": "DOA1950",
            "type": "movie",
            "name": "D.O.A.",
            "year": "1950",
            "runtime": "83 min",
            "imdbRating": "7.2",
            "genres": ["Crime", "Drama", "Mystery"],
            "director": ["Rudolph Maté"],
            "cast": ["Edmond O'Brien", "Pamela Britton", "Luther Adler"],
            "country": "United States",
            "description": "Tras descubrir que ha sido envenenado con una toxina letal, un hombre tiene pocas horas para resolver su propio asesinato."
        }),
        json!({
            "id": "tt0055830",
            "archiveId": "CarnivalofSouls",
            "type": "movie",
            "name": "Carnival of Souls",
            "year": "1962",
            "runtime": "78 min",
            "imdbRating": "7.1",
            "genres": ["Horror", "Mystery"],
            "director": ["Herk Harvey"],
            "cast": ["Candace Hilligoss", "Frances Feist", "Sidney Berger"],
            "country": "United States",
            "description": "Después de sobrevivir a un accidente automovilístico, una joven organista se ve atraída hacia un pabellón abandonado."
        }),
        json!({
            "id": "tt0051744",
            "archiveId": "house_on_haunted_hill_ipod",
            "type": "movie",
            "name": "House on Haunted Hill",
            "year": "1959",
            "runtime": "75 min",
            "imdbRating": "6.8",
            "genres": ["Horror", "Mystery"],
            "director": ["William Castle"],
            "cast": ["Vincent Price", "Carol Ohmart", "Richard Long"],
            "country": "United States",
            "description": "Un excéntrico millonario ofrece 10.000 dólares a cinco invitados si logran pasar una noche encerrados en una mansión embrujada."
        }),
        json!({
            "id": "tt0058700",
            "archiveId": "TheLastManOnEarth1964",
            "type": "movie",
            "name": "The Last Man on Earth",
            "year": "1964",
            "runtime": "86 min",
            "imdbRating": "6.8",
            "genres": ["Horror", "Sci-Fi"],
            "director": ["Ubaldo Ragona", "Sidney Salkow"],
            "cast": ["Vincent Price", "Franca Bettoia", "Emma Danieli"],
            "country": "Italy, United States",
            "description": "Cuando una plaga transforma a la humanidad en criaturas nocturnas, el Dr. Robert Morgan sobrevive como el último hombre en la Tierra."
        }),
        json!({
            "id": "tt0054033",
            "archiveId": "LittleShopOfHorrors1960",
            "type": "movie",
            "name": "The Little Shop of Horrors",
            "year": "1960",
            "runtime": "72 min",
            "imdbRating": "6.3",
            "genres": ["Comedy", "Horror"],
            "director": ["Roger Corman"],
            "cast": ["Jonathan Haze", "Jackie Joseph", "Jack Nicholson"],
            "country": "United States",
            "description": "Un torpe empleado de floristería cultiva una extraña planta que habla y exige un apetito cada vez más siniestro."
        }),
        json!({
            "id": "tt0052077",
            "archiveId": "Plan_9_from_Outer_Space_1959",
            "type": "movie",
            "name": "Plan 9 from Outer Space",
            "year": "1959",
            "runtime": "79 min",
            "imdbRating": "4.0",
            "genres": ["Horror", "Sci-Fi"],
            "director": ["Ed Wood"],
            "cast": ["Gregory Walcott", "Mona McKinnon", "Bela Lugosi"],
            "country": "United States",
            "description": "Alienígenas resucitan a los muertos en el clásico de culto más famoso de la ciencia ficción serie B."
        }),
    ];

    let metas: Vec<Value> = classics
        .into_iter()
        .map(|mut m| {
            let imdb_id = m.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if let Some(obj) = m.as_object_mut() {
                obj.insert(
                    "poster".to_string(),
                    Value::String(format!("https://images.metahub.space/poster/medium/{}/img", imdb_id)),
                );
                obj.insert(
                    "background".to_string(),
                    Value::String(format!("https://images.metahub.space/background/medium/{}/img", imdb_id)),
                );
            }
            m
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

// --- RTVCPlay (Cine, Series y Documentales públicos de Colombia - rtvcplay.co) ---

#[derive(Deserialize)]
pub struct RtvcCatalogQuery {
    pub section: Option<String>,
}

#[derive(Deserialize)]
pub struct RtvcStreamQuery {
    pub slug: Option<String>,
}

fn extract_json_object_after(html: &str, marker: &str) -> Option<Value> {
    let start_idx = html.find(marker)? + marker.len();
    let rest = &html[start_idx..];
    let brace_offset = rest.find('{')?;
    let bytes = rest[brace_offset..].as_bytes();
    let mut depth: i32 = 0;
    let mut in_str = false;
    let mut escape = false;
    for (i, &b) in bytes.iter().enumerate() {
        if in_str {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_str = false;
            }
            continue;
        }
        match b {
            b'"' => in_str = true,
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    let slice = &rest[brace_offset..brace_offset + i + 1];
                    return serde_json::from_str::<Value>(slice).ok();
                }
            }
            _ => {}
        }
    }
    None
}

fn collect_rtvc_productions(val: &Value, out: &mut Vec<Value>, seen: &mut HashSet<String>) {
    match val {
        Value::Object(map) => {
            if let (Some(slug), Some(title)) = (
                map.get("slug").and_then(|v| v.as_str()),
                map.get("title").and_then(|v| v.as_str()),
            ) {
                let is_prod = map.get("content_type").and_then(|v| v.as_str()) == Some("production");
                if is_prod && !slug.is_empty() && seen.insert(slug.to_string()) {
                    let poster = map
                        .get("image")
                        .and_then(|img| img.get("poster"))
                        .and_then(|p| p.get("path"))
                        .and_then(|v| v.as_str())
                        .or_else(|| {
                            map.get("poster_audio")
                                .and_then(|img| img.get("cover_podcast"))
                                .and_then(|p| p.get("path"))
                                .and_then(|v| v.as_str())
                        })
                        .unwrap_or("");
                    let synopsis = map
                        .get("micro_synopsis")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let category = map
                        .get("category")
                        .and_then(|v| v.as_str())
                        .unwrap_or("RTVCPlay");
                    let is_unitary = map.get("is_unitary").and_then(|v| v.as_bool()).unwrap_or(true);
                    out.push(json!({
                        "id": format!("rtvc:{}", slug),
                        "rtvcSlug": slug,
                        "type": if is_unitary { "movie" } else { "series" },
                        "name": title,
                        "poster": poster,
                        "background": poster,
                        "description": synopsis,
                        "category": category,
                        "genres": [category],
                        "country": "Colombia",
                        "source": "rtvcplay"
                    }));
                }
            }
            for v in map.values() {
                collect_rtvc_productions(v, out, seen);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_rtvc_productions(item, out, seen);
            }
        }
        _ => {}
    }
}

pub async fn get_rtvc_catalog(Query(q): Query<RtvcCatalogQuery>) -> impl IntoResponse {
    let section = match q.section.as_deref().unwrap_or("peliculas-ficcion") {
        "documentales" => "documentales",
        "series-ficcion" => "series-ficcion",
        "infantil" => "infantil",
        _ => "peliculas-ficcion",
    };

    let url = format!("https://rtvcplay.co/{}", section);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(14))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
        .build()
        .unwrap_or_default();

    let Ok(resp) = client.get(&url).send().await else {
        return (StatusCode::BAD_GATEWAY, Json(json!({ "error": "No se pudo conectar con RTVCPlay", "metas": [] }))).into_response();
    };
    let Ok(html) = resp.text().await else {
        return (StatusCode::BAD_GATEWAY, Json(json!({ "error": "Error leyendo catálogo de RTVCPlay", "metas": [] }))).into_response();
    };

    let mut metas = Vec::new();
    let mut seen = HashSet::new();
    if let Some(state_json) = extract_json_object_after(&html, "__RTVCPLAY_STATE__ =")
        .or_else(|| extract_json_object_after(&html, "__RTVCPLAY_STATE__="))
        .or_else(|| extract_json_object_after(&html, "__PRELOADED_STATE__ ="))
    {
        collect_rtvc_productions(&state_json, &mut metas, &mut seen);
    }

    Json(json!({ "section": section, "metas": metas })).into_response()
}

pub async fn get_rtvc_stream(Query(q): Query<RtvcStreamQuery>) -> impl IntoResponse {
    let Some(raw_slug) = q.slug.as_deref().map(|s| s.trim()).filter(|s| s.starts_with('/')) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Slug de RTVCPlay inválido" }))).into_response();
    };
    if raw_slug.contains("..") || raw_slug.contains("://") {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Slug inválido" }))).into_response();
    }

    let url = format!("https://rtvcplay.co{}", raw_slug);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(14))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
        .build()
        .unwrap_or_default();

    let Ok(resp) = client.get(&url).send().await else {
        return (StatusCode::BAD_GATEWAY, Json(json!({ "error": "No se pudo conectar con RTVCPlay" }))).into_response();
    };
    let Ok(html) = resp.text().await else {
        return (StatusCode::BAD_GATEWAY, Json(json!({ "error": "Error leyendo página de RTVCPlay" }))).into_response();
    };

    let mut main_stream = String::new();
    let mut main_duration = String::new();
    let mut trailer_stream = String::new();
    let mut trailer_duration = String::new();
    let mut episodes: Vec<Value> = Vec::new();

    if let Some(state_json) = extract_json_object_after(&html, "__RTVCPLAY_STATE__ =")
        .or_else(|| extract_json_object_after(&html, "__RTVCPLAY_STATE__="))
    {
        if let Some(cc) = state_json.get("content").and_then(|c| c.get("currentContent")) {
            let tpl = cc
                .get("base_url_hls")
                .and_then(|v| v.as_str())
                .filter(|s| s.contains("[node:field_asset_id]"))
                .unwrap_or("https://streaming.rtvc.gov.co/RTVCPlay-vod/smil:[node:field_asset_id].smil/playlist.m3u8");

            let build_hls = |asset_id: &str| -> String {
                tpl.replace("[node:field_asset_id]", asset_id.trim())
            };

            if let Some(vid) = cc.get("video") {
                if let Some(aid) = vid
                    .get("assetid")
                    .or_else(|| vid.get("asset_id"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    main_stream = build_hls(aid);
                }
                if let Some(dur) = vid.get("duration").and_then(|v| v.as_str()) {
                    main_duration = dur.to_string();
                }
            }

            if let Some(tr) = cc.get("trailer") {
                if let Some(aid) = tr
                    .get("assetid")
                    .or_else(|| tr.get("asset_id"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    trailer_stream = build_hls(aid);
                }
                if let Some(dur) = tr.get("duration").and_then(|v| v.as_str()) {
                    trailer_duration = dur.to_string();
                }
            }

            // Collect series episodes if present in seasons -> chapters
            if let Some(seasons) = cc.get("seasons").and_then(|v| v.as_array()) {
                for (s_idx, season) in seasons.iter().enumerate() {
                    let s_num = season
                        .get("season_number")
                        .and_then(|v| v.as_u64())
                        .unwrap_or((s_idx + 1) as u64);
                    if let Some(chapters) = season.get("chapters").and_then(|v| v.as_array()) {
                        for (c_idx, ch) in chapters.iter().enumerate() {
                            let aid = ch
                                .get("assetid")
                                .or_else(|| ch.get("asset_id"))
                                .or_else(|| ch.get("video").and_then(|v| v.get("assetid")))
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            if !aid.trim().is_empty() {
                                let ch_title = ch
                                    .get("title")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("Episodio");
                                let ch_dur = ch
                                    .get("duration")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("");
                                let ep_num = ch
                                    .get("chapter_number")
                                    .and_then(|v| v.as_u64())
                                    .unwrap_or((c_idx + 1) as u64);
                                episodes.push(json!({
                                    "season": s_num,
                                    "episode": ep_num,
                                    "title": ch_title,
                                    "duration": ch_dur,
                                    "streamUrl": build_hls(aid)
                                }));
                            }
                        }
                    }
                }
            }
        }
    }

    if main_stream.is_empty() && !episodes.is_empty() {
        main_stream = episodes[0]
            .get("streamUrl")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
    }

    let extract_meta = |prop: &str| -> String {
        let pat = format!("property=\"{}\" content=\"", prop);
        if let Some(i) = html.find(&pat) {
            let rest = &html[i + pat.len()..];
            if let Some(e) = rest.find('"') {
                return rest[..e].to_string();
            }
        }
        String::new()
    };

    let og_title = extract_meta("og:title");
    let og_desc = extract_meta("og:description");
    let og_image = extract_meta("og:image");

    if main_stream.is_empty() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({
                "error": "No se encontró stream HLS de la película completa en RTVCPlay (puede requerir abrir en rtvcplay.co)",
                "pageUrl": url,
                "trailerUrl": trailer_stream,
                "title": og_title,
                "description": og_desc,
                "background": og_image
            })),
        )
            .into_response();
    }

    Json(json!({
        "ok": true,
        "streamUrl": main_stream,
        "duration": main_duration,
        "trailerUrl": trailer_stream,
        "trailerDuration": trailer_duration,
        "episodes": episodes,
        "pageUrl": url,
        "title": og_title,
        "description": og_desc,
        "background": og_image
    }))
    .into_response()
}

// --- LIVE TV (RTVC Colombia + Public Free-to-Air M3U / IPTV-org + Custom M3U) ---

#[derive(Deserialize)]
pub struct LiveTvQuery {
    pub source: Option<String>,
    pub url: Option<String>,
}

fn extract_m3u_attr(line: &str, attr: &str) -> String {
    let pat = format!("{}=\"", attr);
    if let Some(i) = line.find(&pat) {
        let rest = &line[i + pat.len()..];
        if let Some(e) = rest.find('"') {
            return rest[..e].trim().to_string();
        }
    }
    String::new()
}

fn parse_m3u_channels(text: &str, default_group: &str, limit: usize) -> Vec<Value> {
    let mut channels = Vec::new();
    let mut seen_urls = HashSet::new();
    let mut pending_meta: Option<(String, String, String)> = None;
    let mut pending_ua = String::new();
    let mut pending_ref = String::new();

    for raw_line in text.lines() {
        let line = raw_line.trim().trim_start_matches('\u{feff}');
        if line.is_empty() {
            continue;
        }
        let upper = line.to_ascii_uppercase();
        if upper.starts_with("#EXTINF:") {
            let logo = extract_m3u_attr(line, "tvg-logo");
            let mut group = extract_m3u_attr(line, "group-title");
            if group.is_empty() {
                group = default_group.to_string();
            }
            let name = line
                .rsplit_once(',')
                .map(|(_, n)| n.trim().to_string())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| "Canal en vivo".to_string());
            pending_meta = Some((name, logo, group));
            pending_ua.clear();
            pending_ref.clear();
        } else if upper.starts_with("#EXTVLCOPT:") {
            let opt = line[11..].trim();
            let opt_lower = opt.to_ascii_lowercase();
            if opt_lower.starts_with("http-user-agent=") {
                pending_ua = opt[16..].trim().to_string();
            } else if opt_lower.starts_with("http-referrer=") {
                pending_ref = opt[14..].trim().to_string();
            } else if opt_lower.starts_with("http-referer=") {
                pending_ref = opt[13..].trim().to_string();
            }
        } else if !line.starts_with('#') && (line.starts_with("http://") || line.starts_with("https://")) {
            let (clean_url, pipe_opts) = match line.split_once('|') {
                Some((u, opts)) => (u.trim(), Some(opts)),
                None => (line, None),
            };
            let mut ua = std::mem::take(&mut pending_ua);
            let mut referer = std::mem::take(&mut pending_ref);
            if let Some(opts) = pipe_opts {
                for pair in opts.split('&') {
                    if let Some((k, v)) = pair.split_once('=') {
                        let kl = k.trim().to_ascii_lowercase();
                        if kl == "user-agent" && ua.is_empty() {
                            ua = v.trim().to_string();
                        } else if (kl == "referer" || kl == "referrer") && referer.is_empty() {
                            referer = v.trim().to_string();
                        }
                    }
                }
            }

            let (name, logo, group) = pending_meta.take().unwrap_or_else(|| {
                ("Canal en vivo".to_string(), String::new(), default_group.to_string())
            });

            if !clean_url.is_empty() && seen_urls.insert(clean_url.to_string()) {
                let mut obj = json!({
                    "name": name,
                    "logo": logo,
                    "group": group,
                    "url": clean_url,
                    "live": true
                });
                if !ua.is_empty() {
                    obj["ua"] = Value::String(ua);
                }
                if !referer.is_empty() {
                    obj["ref"] = Value::String(referer);
                }
                channels.push(obj);
                if channels.len() >= limit {
                    break;
                }
            }
        }
    }
    channels
}

static LIVETV_CACHE: OnceLock<RwLock<HashMap<String, (Instant, Vec<Value>)>>> = OnceLock::new();

fn livetv_cache() -> &'static RwLock<HashMap<String, (Instant, Vec<Value>)>> {
    LIVETV_CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

fn first_m3u8_child_url(playlist_text: &str, base_url: &str) -> Option<String> {
    for line in playlist_text.lines() {
        let t = line.trim();
        if !t.is_empty() && !t.starts_with('#') {
            return Some(resolve_relative_url(base_url, t));
        }
    }
    None
}

async fn check_hls_alive(client: &reqwest::Client, url: &str) -> bool {
    let Ok(resp) = client
        .get(url)
        .timeout(Duration::from_millis(2800))
        .send()
        .await
    else {
        return false;
    };
    if !resp.status().is_success() {
        return false;
    }
    let final_url = resp.url().to_string();
    let Ok(text) = resp.text().await else {
        return false;
    };
    if !text.trim_start().starts_with("#EXTM3U") {
        return false;
    }

    // Deep check: follow master -> media playlist -> first segment (catches geoblocked 403/404 segments)
    let Some(mut child_url) = first_m3u8_child_url(&text, &final_url) else {
        return false;
    };

    if child_url.contains(".m3u8") || text.contains("#EXT-X-STREAM-INF") {
        let Ok(cresp) = client
            .get(&child_url)
            .timeout(Duration::from_millis(2500))
            .send()
            .await
        else {
            return false;
        };
        if !cresp.status().is_success() {
            return false;
        }
        let cfinal = cresp.url().to_string();
        let Ok(ctext) = cresp.text().await else {
            return false;
        };
        if !ctext.trim_start().starts_with("#EXTM3U") {
            return false;
        }
        let Some(seg_url) = first_m3u8_child_url(&ctext, &cfinal) else {
            return false;
        };
        child_url = seg_url;
    }

    // Probe first media segment with a tiny byte-range GET to confirm playable & not geoblocked
    match client
        .get(&child_url)
        .header(header::RANGE, "bytes=0-1023")
        .timeout(Duration::from_millis(2500))
        .send()
        .await
    {
        Ok(sresp) => sresp.status().is_success() || sresp.status() == StatusCode::PARTIAL_CONTENT,
        Err(_) => false,
    }
}

pub async fn get_livetv_channels(Query(q): Query<LiveTvQuery>) -> impl IntoResponse {
    let source = q.source.as_deref().unwrap_or("co");
    let cache_key = if source == "custom" {
        format!("custom:{}", q.url.as_deref().unwrap_or(""))
    } else {
        source.to_string()
    };

    // Return cached verified channels if fresh (< 5 min)
    {
        let guard = livetv_cache().read().await;
        if let Some((ts, cached)) = guard.get(&cache_key) {
            if ts.elapsed() < Duration::from_secs(300) && !cached.is_empty() {
                return Json(json!({ "source": source, "total": cached.len(), "channels": cached, "verified": true })).into_response();
            }
        }
    }

    let mut candidates: Vec<Value> = Vec::new();

    // Always lead Colombia with verified official RTVC + Spanish news public HLS channels
    if source == "co" {
        let featured = vec![
            (
                "Señal Colombia",
                "https://rtvcplay-v2.s3-accelerate.amazonaws.com/s3fs-public/field/logo/brands/logo-senal-colombia.png",
                "RTVC Colombia",
                "https://streaming.rtvc.gov.co/TV_Senal_Colombia_live/smil:live.smil/playlist.m3u8",
            ),
            (
                "Canal Institucional",
                "https://rtvcplay-v2.s3-accelerate.amazonaws.com/s3fs-public/field/logo/brands/logo-canal-institucional.png",
                "RTVC Colombia",
                "https://streaming.rtvc.gov.co/TV_CanalInstitucional_live/smil:live.smil/playlist.m3u8",
            ),
            (
                "DW Español",
                "https://upload.wikimedia.org/wikipedia/commons/thumb/7/75/Deutsche_Welle_symbol_2012.svg/240px-Deutsche_Welle_symbol_2012.svg.png",
                "Noticias Internacional",
                "https://dwamdstream104.akamaized.net/hls/live/2015530/dwstream104/index.m3u8",
            ),
        ];
        for (name, logo, group, url) in featured {
            candidates.push(json!({
                "name": name,
                "logo": logo,
                "group": group,
                "url": url,
                "live": true,
                "featured": true
            }));
        }
    }

    let m3u_url = if source == "custom" {
        let Some(u) = q.url.as_deref().map(|s| s.trim()).filter(|s| s.starts_with("http://") || s.starts_with("https://")) else {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": "URL de lista M3U inválida", "channels": [] }))).into_response();
        };
        u.to_string()
    } else {
        match source {
            "tdt" => "https://www.tdtchannels.com/lists/tv.m3u8".to_string(),
            "spa" => "https://iptv-org.github.io/iptv/languages/spa.m3u".to_string(),
            "movies" => "https://iptv-org.github.io/iptv/categories/movies.m3u".to_string(),
            "news" => "https://iptv-org.github.io/iptv/categories/news.m3u".to_string(),
            "docs" => "https://iptv-org.github.io/iptv/categories/documentary.m3u".to_string(),
            "es" => "https://iptv-org.github.io/iptv/countries/es.m3u".to_string(),
            "mx" => "https://iptv-org.github.io/iptv/countries/mx.m3u".to_string(),
            "ar" => "https://iptv-org.github.io/iptv/countries/ar.m3u".to_string(),
            "us" => "https://iptv-org.github.io/iptv/countries/us.m3u".to_string(),
            _ => "https://iptv-org.github.io/iptv/countries/co.m3u".to_string(),
        }
    };

    if let Ok(resp) = http_client().get(&m3u_url).send().await {
        if resp.status().is_success() {
            if let Ok(text) = resp.text().await {
                let parsed = parse_m3u_channels(&text, "TV Abierta", 75);
                let mut existing: HashSet<String> = candidates
                    .iter()
                    .filter_map(|c| c.get("url").and_then(|v| v.as_str()).map(|s| s.to_string()))
                    .collect();
                for ch in parsed {
                    let u = ch.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    if !u.is_empty() && u.contains(".m3u8") && existing.insert(u.to_string()) {
                        candidates.push(ch);
                    }
                }
            }
        }
    }

    // Concurrently verify which HLS streams are genuinely online right now
    let probe_client = reqwest::Client::builder()
        .timeout(Duration::from_millis(2800))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
        .build()
        .unwrap_or_default();

    let mut handles = Vec::with_capacity(candidates.len());
    for ch in candidates {
        let c = probe_client.clone();
        handles.push(tokio::spawn(async move {
            let url = ch.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if check_hls_alive(&c, url).await {
                Some(ch)
            } else {
                None
            }
        }));
    }

    let mut live_channels = Vec::new();
    for h in handles {
        if let Ok(Some(ch)) = h.await {
            live_channels.push(ch);
        }
    }

    livetv_cache()
        .write()
        .await
        .insert(cache_key, (Instant::now(), live_channels.clone()));

    Json(json!({ "source": source, "total": live_channels.len(), "channels": live_channels, "verified": true })).into_response()
}

#[derive(Deserialize)]
pub struct ParseM3uBody {
    pub content: String,
    pub name: Option<String>,
    pub verify: Option<bool>,
}

pub async fn parse_livetv_m3u_content(Json(body): Json<ParseM3uBody>) -> impl IntoResponse {
    let default_group = body
        .name
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("Mi lista M3U");
    let parsed = parse_m3u_channels(&body.content, default_group, 2000);

    if body.verify.unwrap_or(false) && !parsed.is_empty() {
        let probe_client = reqwest::Client::builder()
            .timeout(Duration::from_millis(2800))
            .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
            .build()
            .unwrap_or_default();

        let mut handles = Vec::with_capacity(parsed.len().min(80));
        for ch in parsed.into_iter().take(80) {
            let c = probe_client.clone();
            handles.push(tokio::spawn(async move {
                let url = ch.get("url").and_then(|v| v.as_str()).unwrap_or("");
                if check_hls_alive(&c, url).await { Some(ch) } else { None }
            }));
        }
        let mut live = Vec::new();
        for h in handles {
            if let Ok(Some(ch)) = h.await {
                live.push(ch);
            }
        }
        return Json(json!({ "source": "file", "total": live.len(), "channels": live })).into_response();
    }

    Json(json!({ "source": "file", "total": parsed.len(), "channels": parsed })).into_response()
}

#[derive(Deserialize)]
pub struct HlsProxyQuery {
    pub url: Option<String>,
    pub ua: Option<String>,
    #[serde(rename = "ref")]
    pub referer: Option<String>,
}

fn resolve_relative_url(base: &str, rel: &str) -> String {
    let r = rel.trim();
    if r.starts_with("http://") || r.starts_with("https://") {
        return r.to_string();
    }
    if r.starts_with("//") {
        let scheme = if base.starts_with("https://") { "https:" } else { "http:" };
        return format!("{}{}", scheme, r);
    }
    if r.starts_with('/') {
        if let Some(idx) = base.find("://") {
            let after_scheme = &base[idx + 3..];
            if let Some(slash) = after_scheme.find('/') {
                let origin = &base[..idx + 3 + slash];
                return format!("{}{}", origin, r);
            }
        }
        return format!("{}{}", base.trim_end_matches('/'), r);
    }
    let clean_base = base.split('?').next().unwrap_or(base);
    if let Some(pos) = clean_base.rfind('/') {
        format!("{}{}", &clean_base[..=pos], r)
    } else {
        format!("{}/{}", clean_base, r)
    }
}

fn build_proxy_url(abs: &str, ua: Option<&str>, referer: Option<&str>) -> String {
    let mut out = format!("/api/livetv/proxy?url={}", urlencoding::encode(abs));
    if let Some(u) = ua.filter(|s| !s.is_empty()) {
        out.push_str("&ua=");
        out.push_str(&urlencoding::encode(u));
    }
    if let Some(r) = referer.filter(|s| !s.is_empty()) {
        out.push_str("&ref=");
        out.push_str(&urlencoding::encode(r));
    }
    out
}

fn rewrite_m3u8_playlist(content: &str, base_url: &str, ua: Option<&str>, referer: Option<&str>) -> String {
    content
        .lines()
        .map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return String::new();
            }
            if trimmed.starts_with('#') {
                if let Some(uri_idx) = trimmed.find("URI=\"") {
                    let prefix = &trimmed[..uri_idx + 5];
                    let rest = &trimmed[uri_idx + 5..];
                    if let Some(end_q) = rest.find('"') {
                        let raw_uri = &rest[..end_q];
                        let suffix = &rest[end_q..];
                        let abs = resolve_relative_url(base_url, raw_uri);
                        return format!("{}{}{}", prefix, build_proxy_url(&abs, ua, referer), suffix);
                    }
                }
                return trimmed.to_string();
            }
            let abs = resolve_relative_url(base_url, trimmed);
            build_proxy_url(&abs, ua, referer)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

static PROXY_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn proxy_http_client() -> &'static reqwest::Client {
    PROXY_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .pool_idle_timeout(Duration::from_secs(60))
            .pool_max_idle_per_host(16)
            .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
            .build()
            .unwrap_or_default()
    })
}

pub async fn proxy_livetv_hls(Query(q): Query<HlsProxyQuery>) -> Response {
    let Some(target) = q
        .url
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
    else {
        return (StatusCode::BAD_REQUEST, "URL inválida").into_response();
    };

    let mut req = proxy_http_client().get(target);
    if let Some(ua) = q.ua.as_deref().filter(|s| !s.trim().is_empty()) {
        req = req.header(header::USER_AGENT, ua.trim());
    }
    if let Some(r) = q.referer.as_deref().filter(|s| !s.trim().is_empty()) {
        req = req.header(header::REFERER, r.trim());
    }

    let Ok(resp) = req.send().await else {
        return (StatusCode::BAD_GATEWAY, "Canal no disponible").into_response();
    };

    if !resp.status().is_success() {
        return (
            StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY),
            "Stream no disponible",
        )
            .into_response();
    }

    let final_url = resp.url().to_string();
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();

    let Ok(bytes) = resp.bytes().await else {
        return (StatusCode::BAD_GATEWAY, "Error leyendo stream").into_response();
    };

    let is_playlist = final_url.contains(".m3u8")
        || ct.contains("mpegurl")
        || ct.contains("m3u8")
        || bytes.starts_with(b"#EXTM3U");

    if is_playlist {
        let text = String::from_utf8_lossy(&bytes);
        let rewritten = rewrite_m3u8_playlist(&text, &final_url, q.ua.as_deref(), q.referer.as_deref());
        Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Body::from(rewritten))
            .unwrap()
    } else {
        let len = bytes.len();
        Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, ct)
            .header(header::CONTENT_LENGTH, len.to_string())
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Body::from(bytes))
            .unwrap()
    }
}
