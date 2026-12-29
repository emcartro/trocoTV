use axum::{
    extract::{Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Redirect, Response},
    Json,
};
use rand::RngCore;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

const SESSION_COOKIE: &str = "trocotv_session";
const SESSION_TTL_SECS: i64 = 30 * 24 * 3600; // 30 days

#[derive(Clone)]
pub struct AuthStore {
    conn: Arc<Mutex<Connection>>,
    admin_email: String,
    google_client_id: String,
    google_client_secret: String,
    public_url: String,
}

#[derive(Clone, Serialize)]
pub struct PublicUser {
    pub id: i64,
    pub name: String,
    pub email: String,
    pub role: String,
}

#[derive(Deserialize)]
pub struct RegisterBody {
    pub name: String,
    pub email: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct LoginBody {
    pub email: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct GoogleCallbackQuery {
    pub code: Option<String>,
    pub error: Option<String>,
}

#[derive(Deserialize, Serialize, Clone)]
pub struct UserSyncPayload {
    pub favorites: Option<Value>,
    pub watchlist: Option<Value>,
    pub watched: Option<Value>,
    pub history: Option<Value>,
    pub prefs: Option<Value>,
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn random_hex(num_bytes: usize) -> String {
    let mut buf = vec![0u8; num_bytes];
    rand::thread_rng().fill_bytes(&mut buf);
    buf.iter().map(|b| format!("{:02x}", b)).collect()
}

fn hash_password(password: &str, salt: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b":");
    hasher.update(password.as_bytes());
    let first = hasher.finalize();
    // Second round with salt
    let mut h2 = Sha256::new();
    h2.update(first);
    h2.update(salt.as_bytes());
    let digest = h2.finalize();
    format!("{}${}", salt, digest.iter().map(|b| format!("{:02x}", b)).collect::<String>())
}

fn verify_password(password: &str, stored: &str) -> bool {
    let Some((salt, _)) = stored.split_once('$') else {
        return false;
    };
    hash_password(password, salt) == stored
}

fn extract_token_from_headers(headers: &HeaderMap) -> Option<String> {
    if let Some(auth) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) {
        if let Some(bearer) = auth.strip_prefix("Bearer ").or_else(|| auth.strip_prefix("bearer ")) {
            let t = bearer.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }
    if let Some(cookie_hdr) = headers.get(header::COOKIE).and_then(|v| v.to_str().ok()) {
        for part in cookie_hdr.split(';') {
            let trimmed = part.trim();
            if let Some(val) = trimmed.strip_prefix(&format!("{}=", SESSION_COOKIE)) {
                let t = val.trim();
                if !t.is_empty() {
                    return Some(t.to_string());
                }
            }
        }
    }
    None
}

fn set_session_cookie_header(token: &str, clear: bool) -> HeaderValue {
    let val = if clear {
        format!("{}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0", SESSION_COOKIE)
    } else {
        format!(
            "{}={}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}",
            SESSION_COOKIE, token, SESSION_TTL_SECS
        )
    };
    HeaderValue::from_str(&val).unwrap_or_else(|_| HeaderValue::from_static(""))
}

impl AuthStore {
    pub fn open(db_path: &Path) -> Self {
        let conn = Connection::open(db_path).expect("No se pudo abrir la base de datos SQLite");
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             CREATE TABLE IF NOT EXISTS users (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 name TEXT NOT NULL,
                 email TEXT NOT NULL UNIQUE,
                 password_hash TEXT,
                 google_id TEXT UNIQUE,
                 role TEXT NOT NULL DEFAULT 'user',
                 created_at INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS sessions (
                 token TEXT PRIMARY KEY,
                 user_id INTEGER NOT NULL,
                 expires_at INTEGER NOT NULL,
                 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
             );
             CREATE TABLE IF NOT EXISTS user_data (
                 user_id INTEGER PRIMARY KEY,
                 favorites_json TEXT NOT NULL DEFAULT '[]',
                 watchlist_json TEXT NOT NULL DEFAULT '[]',
                 watched_json TEXT NOT NULL DEFAULT '[]',
                 history_json TEXT NOT NULL DEFAULT '[]',
                 prefs_json TEXT NOT NULL DEFAULT '{}',
                 updated_at INTEGER NOT NULL,
                 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
             );",
        )
        .expect("No se pudo inicializar el esquema SQLite");

        Self {
            conn: Arc::new(Mutex::new(conn)),
            admin_email: std::env::var("ADMIN_EMAIL").unwrap_or_default().trim().to_ascii_lowercase(),
            google_client_id: std::env::var("GOOGLE_CLIENT_ID").unwrap_or_default().trim().to_string(),
            google_client_secret: std::env::var("GOOGLE_CLIENT_SECRET").unwrap_or_default().trim().to_string(),
            public_url: std::env::var("PUBLIC_URL").unwrap_or_default().trim().trim_end_matches('/').to_string(),
        }
    }

    pub fn google_enabled(&self) -> bool {
        !self.google_client_id.is_empty() && !self.google_client_secret.is_empty()
    }

    fn determine_role(&self, conn: &Connection, email_lower: &str) -> String {
        if !self.admin_email.is_empty() && email_lower == self.admin_email {
            return "admin".to_string();
        }
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
            .unwrap_or(0);
        if count == 0 {
            "admin".to_string()
        } else {
            "user".to_string()
        }
    }

    fn create_session(&self, conn: &Connection, user_id: i64) -> Result<String, String> {
        let token = random_hex(32);
        let exp = now_secs() + SESSION_TTL_SECS;
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at) VALUES (?1, ?2, ?3)",
            params![token, user_id, exp],
        )
        .map_err(|e| e.to_string())?;
        Ok(token)
    }

    pub fn get_user_by_token(&self, token: &str) -> Option<PublicUser> {
        let conn = self.conn.lock().ok()?;
        let now = now_secs();
        conn.query_row(
            "SELECT u.id, u.name, u.email, u.role
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token = ?1 AND s.expires_at > ?2",
            params![token, now],
            |r| {
                Ok(PublicUser {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    email: r.get(2)?,
                    role: r.get(3)?,
                })
            },
        )
        .ok()
    }

    pub fn get_user_from_headers(&self, headers: &HeaderMap) -> Option<PublicUser> {
        let token = extract_token_from_headers(headers)?;
        self.get_user_by_token(&token)
    }
}

// --- HTTP HANDLERS ---

pub async fn auth_me(State(store): State<AuthStore>, headers: HeaderMap) -> impl IntoResponse {
    let user = store.get_user_from_headers(&headers);
    Json(json!({
        "authenticated": user.is_some(),
        "user": user,
        "googleEnabled": store.google_enabled()
    }))
}

pub async fn auth_register(
    State(store): State<AuthStore>,
    Json(body): Json<RegisterBody>,
) -> Response {
    let name = body.name.trim().to_string();
    let email = body.email.trim().to_ascii_lowercase();
    let password = body.password.trim();

    if name.len() < 2 || !email.contains('@') || password.len() < 4 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Ingresa nombre, correo válido y contraseña (mínimo 4 caracteres)." })),
        )
            .into_response();
    }

    let salt = random_hex(16);
    let pw_hash = hash_password(password, &salt);
    let now = now_secs();

    let result: Result<(PublicUser, String), (StatusCode, String)> = {
        let Ok(conn) = store.conn.lock() else {
            return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "DB lock error" }))).into_response();
        };
        let role = store.determine_role(&conn, &email);
        match conn.execute(
            "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![name, email, pw_hash, role, now],
        ) {
            Ok(_) => {
                let user_id = conn.last_insert_rowid();
                let _ = conn.execute(
                    "INSERT OR IGNORE INTO user_data (user_id, updated_at) VALUES (?1, ?2)",
                    params![user_id, now],
                );
                match store.create_session(&conn, user_id) {
                    Ok(token) => Ok((
                        PublicUser {
                            id: user_id,
                            name,
                            email,
                            role,
                        },
                        token,
                    )),
                    Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
                }
            }
            Err(_) => Err((StatusCode::CONFLICT, "Ese correo ya está registrado.".to_string())),
        }
    };

    match result {
        Ok((user, token)) => {
            let mut resp = Json(json!({ "ok": true, "user": user, "token": token })).into_response();
            resp.headers_mut()
                .insert(header::SET_COOKIE, set_session_cookie_header(&token, false));
            resp
        }
        Err((code, msg)) => (code, Json(json!({ "error": msg }))).into_response(),
    }
}

pub async fn auth_login(
    State(store): State<AuthStore>,
    Json(body): Json<LoginBody>,
) -> Response {
    let email = body.email.trim().to_ascii_lowercase();
    let password = body.password.trim();

    let result: Result<(PublicUser, String), (StatusCode, String)> = {
        let Ok(conn) = store.conn.lock() else {
            return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "DB lock error" }))).into_response();
        };
        let row = conn.query_row(
            "SELECT id, name, email, password_hash, role FROM users WHERE email = ?1",
            params![email],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                ))
            },
        );
        match row {
            Ok((id, name, em, Some(pw_hash), role)) if verify_password(password, &pw_hash) => {
                match store.create_session(&conn, id) {
                    Ok(token) => Ok((PublicUser { id, name, email: em, role }, token)),
                    Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
                }
            }
            _ => Err((StatusCode::UNAUTHORIZED, "Correo o contraseña incorrectos.".to_string())),
        }
    };

    match result {
        Ok((user, token)) => {
            let mut resp = Json(json!({ "ok": true, "user": user, "token": token })).into_response();
            resp.headers_mut()
                .insert(header::SET_COOKIE, set_session_cookie_header(&token, false));
            resp
        }
        Err((code, msg)) => (code, Json(json!({ "error": msg }))).into_response(),
    }
}

pub async fn auth_logout(State(store): State<AuthStore>, headers: HeaderMap) -> Response {
    if let Some(token) = extract_token_from_headers(&headers) {
        if let Ok(conn) = store.conn.lock() {
            let _ = conn.execute("DELETE FROM sessions WHERE token = ?1", params![token]);
        }
    }
    let mut resp = Json(json!({ "ok": true })).into_response();
    resp.headers_mut()
        .insert(header::SET_COOKIE, set_session_cookie_header("", true));
    resp
}

pub async fn auth_google_start(State(store): State<AuthStore>, headers: HeaderMap) -> Response {
    if !store.google_enabled() {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "Google OAuth no está configurado aún. Define GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en Coolify.",
        )
            .into_response();
    }
    let origin = if !store.public_url.is_empty() {
        store.public_url.clone()
    } else {
        let host = headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("localhost:3000");
        let proto = headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("http");
        format!("{}://{}", proto, host)
    };
    let redirect_uri = format!("{}/api/auth/google/callback", origin);
    let url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=online&prompt=select_account",
        urlencoding::encode(&store.google_client_id),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode("openid email profile")
    );
    Redirect::temporary(&url).into_response()
}

pub async fn auth_google_callback(
    State(store): State<AuthStore>,
    headers: HeaderMap,
    Query(q): Query<GoogleCallbackQuery>,
) -> Response {
    let Some(code) = q.code else {
        return Redirect::temporary("/?authError=google_cancelled").into_response();
    };
    if !store.google_enabled() {
        return Redirect::temporary("/?authError=google_disabled").into_response();
    }

    let origin = if !store.public_url.is_empty() {
        store.public_url.clone()
    } else {
        let host = headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("localhost:3000");
        let proto = headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("http");
        format!("{}://{}", proto, host)
    };
    let redirect_uri = format!("{}/api/auth/google/callback", origin);

    let client = reqwest::Client::new();
    let token_resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("code", code.as_str()),
            ("client_id", store.google_client_id.as_str()),
            ("client_secret", store.google_client_secret.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await;

    let Ok(tr) = token_resp else {
        return Redirect::temporary("/?authError=google_token").into_response();
    };
    let Ok(token_json) = tr.json::<Value>().await else {
        return Redirect::temporary("/?authError=google_token_json").into_response();
    };
    let Some(access_token) = token_json.get("access_token").and_then(|v| v.as_str()) else {
        return Redirect::temporary("/?authError=google_no_access_token").into_response();
    };

    let info_resp = client
        .get("https://www.googleapis.com/oauth2/v2/userinfo")
        .bearer_auth(access_token)
        .send()
        .await;
    let Ok(ir) = info_resp else {
        return Redirect::temporary("/?authError=google_userinfo").into_response();
    };
    let Ok(profile) = ir.json::<Value>().await else {
        return Redirect::temporary("/?authError=google_profile").into_response();
    };

    let google_id = profile.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let email = profile
        .get("email")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let name = profile
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Usuario Google")
        .to_string();

    if email.is_empty() {
        return Redirect::temporary("/?authError=google_no_email").into_response();
    }

    let now = now_secs();
    let token_res: Result<String, String> = {
        let Ok(conn) = store.conn.lock() else {
            return Redirect::temporary("/?authError=db").into_response();
        };
        let existing: Option<i64> = conn
            .query_row(
                "SELECT id FROM users WHERE google_id = ?1 OR email = ?2",
                params![google_id, email],
                |r| r.get(0),
            )
            .ok();

        let user_id = if let Some(id) = existing {
            let _ = conn.execute(
                "UPDATE users SET google_id = ?1, name = ?2 WHERE id = ?3",
                params![google_id, name, id],
            );
            id
        } else {
            let role = store.determine_role(&conn, &email);
            if let Err(e) = conn.execute(
                "INSERT INTO users (name, email, google_id, role, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![name, email, google_id, role, now],
            ) {
                return Redirect::temporary(&format!("/?authError={}", urlencoding::encode(&e.to_string()))).into_response();
            }
            let id = conn.last_insert_rowid();
            let _ = conn.execute(
                "INSERT OR IGNORE INTO user_data (user_id, updated_at) VALUES (?1, ?2)",
                params![id, now],
            );
            id
        };
        store.create_session(&conn, user_id)
    };

    match token_res {
        Ok(session_token) => {
            let mut resp = Redirect::temporary("/?authOk=1").into_response();
            resp.headers_mut()
                .insert(header::SET_COOKIE, set_session_cookie_header(&session_token, false));
            resp
        }
        Err(_) => Redirect::temporary("/?authError=session").into_response(),
    }
}

pub async fn get_user_sync(State(store): State<AuthStore>, headers: HeaderMap) -> impl IntoResponse {
    let Some(user) = store.get_user_from_headers(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Inicia sesión para sincronizar" }))).into_response();
    };
    let Ok(conn) = store.conn.lock() else {
        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "DB lock" }))).into_response();
    };

    let row = conn.query_row(
        "SELECT favorites_json, watchlist_json, watched_json, history_json, prefs_json, updated_at
         FROM user_data WHERE user_id = ?1",
        params![user.id],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, i64>(5)?,
            ))
        },
    );

    match row {
        Ok((fav, wl, wat, hist, prefs, updated_at)) => Json(json!({
            "ok": true,
            "user": user,
            "favorites": serde_json::from_str::<Value>(&fav).unwrap_or_else(|_| json!([])),
            "watchlist": serde_json::from_str::<Value>(&wl).unwrap_or_else(|_| json!([])),
            "watched": serde_json::from_str::<Value>(&wat).unwrap_or_else(|_| json!([])),
            "history": serde_json::from_str::<Value>(&hist).unwrap_or_else(|_| json!([])),
            "prefs": serde_json::from_str::<Value>(&prefs).unwrap_or_else(|_| json!({})),
            "updatedAt": updated_at
        }))
        .into_response(),
        Err(_) => Json(json!({
            "ok": true,
            "user": user,
            "favorites": [],
            "watchlist": [],
            "watched": [],
            "history": [],
            "prefs": {},
            "updatedAt": 0
        }))
        .into_response(),
    }
}

pub async fn put_user_sync(
    State(store): State<AuthStore>,
    headers: HeaderMap,
    Json(body): Json<UserSyncPayload>,
) -> impl IntoResponse {
    let Some(user) = store.get_user_from_headers(&headers) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Inicia sesión para guardar cambios" }))).into_response();
    };
    let Ok(conn) = store.conn.lock() else {
        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "DB lock" }))).into_response();
    };
    let now = now_secs();

    let existing = conn
        .query_row(
            "SELECT favorites_json, watchlist_json, watched_json, history_json, prefs_json FROM user_data WHERE user_id = ?1",
            params![user.id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            },
        )
        .unwrap_or_else(|_| ("[]".into(), "[]".into(), "[]".into(), "[]".into(), "{}".into()));

    let fav_s = body.favorites.map(|v| v.to_string()).unwrap_or(existing.0);
    let wl_s = body.watchlist.map(|v| v.to_string()).unwrap_or(existing.1);
    let wat_s = body.watched.map(|v| v.to_string()).unwrap_or(existing.2);
    let hist_s = body.history.map(|v| v.to_string()).unwrap_or(existing.3);
    let prefs_s = body.prefs.map(|v| v.to_string()).unwrap_or(existing.4);

    let res = conn.execute(
        "INSERT INTO user_data (user_id, favorites_json, watchlist_json, watched_json, history_json, prefs_json, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(user_id) DO UPDATE SET
           favorites_json = excluded.favorites_json,
           watchlist_json = excluded.watchlist_json,
           watched_json = excluded.watched_json,
           history_json = excluded.history_json,
           prefs_json = excluded.prefs_json,
           updated_at = excluded.updated_at",
        params![user.id, fav_s, wl_s, wat_s, hist_s, prefs_s, now],
    );

    match res {
        Ok(_) => Json(json!({ "ok": true, "updatedAt": now })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}
