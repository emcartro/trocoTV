package com.localwebtor.tv

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class CatalogItem(
    val id: String,
    val type: String,
    val name: String,
    val poster: String,
    val subtitle: String,
    val localFilename: String? = null,
    val infoHash: String? = null,
    val fileIndex: Int = 0
)

object ApiClient {
    private const val PREFS = "localwebtor_tv_prefs"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_AUTH_TOKEN = "auth_token"
    private const val KEY_USER_NAME = "user_name"
    private const val KEY_DEFAULT_QUALITY = "default_quality"
    private const val DEFAULT_SERVER = "https://trocotv.emcartro.com"

    fun getServerUrl(ctx: Context): String {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return (prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER) ?: DEFAULT_SERVER).trimEnd('/')
    }

    fun setServerUrl(ctx: Context, url: String) {
        val clean = url.trim().trimEnd('/')
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, clean)
            .apply()
    }

    fun getAuthToken(ctx: Context): String? {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_AUTH_TOKEN, null)
    }

    fun getUserName(ctx: Context): String? {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_USER_NAME, null)
    }

    fun setAuthSession(ctx: Context, token: String?, userName: String?) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_AUTH_TOKEN, token)
            .putString(KEY_USER_NAME, userName)
            .apply()
    }

    fun getDefaultQuality(ctx: Context): String {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_DEFAULT_QUALITY, "1080p") ?: "1080p"
    }

    fun setDefaultQuality(ctx: Context, quality: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_DEFAULT_QUALITY, quality)
            .apply()
    }

    suspend fun getJson(fullUrl: String, bearerToken: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val conn = URL(fullUrl).openConnection() as HttpURLConnection
        conn.requestMethod = "GET"
        if (!bearerToken.isNullOrBlank()) {
            conn.setRequestProperty("Authorization", "Bearer $bearerToken")
        }
        conn.connectTimeout = 10000
        conn.readTimeout = 15000
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
            JSONObject(body)
        } finally {
            conn.disconnect()
        }
    }

    suspend fun postJson(fullUrl: String, payload: JSONObject, bearerToken: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val conn = URL(fullUrl).openConnection() as HttpURLConnection
        conn.requestMethod = "POST"
        conn.doOutput = true
        conn.setRequestProperty("Content-Type", "application/json")
        if (!bearerToken.isNullOrBlank()) {
            conn.setRequestProperty("Authorization", "Bearer $bearerToken")
        }
        conn.connectTimeout = 10000
        conn.readTimeout = 20000
        try {
            OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
            JSONObject(body)
        } finally {
            conn.disconnect()
        }
    }

    fun encode(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    fun formatBytes(bytes: Long): String {
        if (bytes <= 0) return "0 B"
        val units = arrayOf("B", "KB", "MB", "GB", "TB")
        var v = bytes.toDouble()
        var i = 0
        while (v >= 1024 && i < units.size - 1) {
            v /= 1024.0
            i++
        }
        return String.format("%.1f %s", v, units[i])
    }
}
