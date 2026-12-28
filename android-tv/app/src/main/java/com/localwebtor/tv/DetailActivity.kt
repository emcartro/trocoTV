package com.localwebtor.tv

import android.app.AlertDialog
import android.content.Intent
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import coil.load
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

class DetailActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_detail)

        val type = intent.getStringExtra("type") ?: "movie"
        val id = intent.getStringExtra("id") ?: ""
        val name = intent.getStringExtra("name") ?: ""
        val poster = intent.getStringExtra("poster") ?: ""

        val imgPoster = findViewById<ImageView>(R.id.imgDetailPoster)
        val tvTitle = findViewById<TextView>(R.id.tvDetailTitle)
        val tvMeta = findViewById<TextView>(R.id.tvDetailMeta)
        val tvDesc = findViewById<TextView>(R.id.tvDetailDesc)

        tvTitle.text = name
        if (poster.isNotEmpty()) imgPoster.load(poster)

        findViewById<Button>(R.id.btnDetailBack).setOnClickListener { finish() }
        findViewById<Button>(R.id.btnPlayMagnetDetail).setOnClickListener {
            val input = EditText(this)
            input.hint = "magnet:?xt=urn:btih:... o InfoHash"
            AlertDialog.Builder(this)
                .setTitle("Reproducir $name")
                .setView(input)
                .setPositiveButton("Reproducir") { _, _ ->
                    val src = input.text.toString().trim()
                    if (src.isNotEmpty()) playTorrent(src, name)
                }
                .setNegativeButton("Cancelar", null)
                .show()
        }

        val base = ApiClient.getServerUrl(this)
        lifecycleScope.launch {
            try {
                val res = ApiClient.getJson("$base/api/meta/$type/${ApiClient.encode(id)}")
                val meta = res.optJSONObject("meta") ?: return@launch
                tvTitle.text = meta.optString("name", name)
                val year = meta.optString("releaseInfo", meta.optString("year", ""))
                val runtime = meta.optString("runtime", "")
                val rating = meta.optString("imdbRating", "")
                tvMeta.text = listOfNotNull(
                    year.takeIf { it.isNotEmpty() },
                    runtime.takeIf { it.isNotEmpty() },
                    rating.takeIf { it.isNotEmpty() }?.let { "★ $it IMDb" }
                ).joinToString("  •  ")
                tvDesc.text = meta.optString("description", "Sin descripción disponible.")
                val p = meta.optString("poster", poster)
                if (p.isNotEmpty()) imgPoster.load(p)
            } catch (_: Exception) {
                tvDesc.text = "No se pudieron cargar más detalles."
            }
        }
    }

    private fun playTorrent(source: String, title: String) {
        val base = ApiClient.getServerUrl(this)
        Toast.makeText(this, "Preparando stream en el servidor...", Toast.LENGTH_SHORT).show()
        lifecycleScope.launch {
            try {
                val added = ApiClient.postJson("$base/api/torrents", JSONObject().put("source", source))
                val hash = added.optString("infoHash")
                if (hash.isEmpty()) throw Exception(added.optString("error", "Error cargando torrent"))

                var ready = added.optBoolean("ready", false)
                var bestIdx = 0
                var tries = 0
                while (!ready && tries < 15) {
                    delay(1200)
                    val st = ApiClient.getJson("$base/api/torrents/$hash")
                    ready = st.optBoolean("ready", false)
                    val files = st.optJSONArray("files")
                    if (ready && files != null) {
                        var maxLen = -1L
                        for (i in 0 until files.length()) {
                            val f = files.getJSONObject(i)
                            if (f.optString("type") == "video" && f.optLong("length") > maxLen) {
                                maxLen = f.optLong("length")
                                bestIdx = f.optInt("index", i)
                            }
                        }
                    }
                    tries++
                }
                val intent = Intent(this@DetailActivity, PlayerActivity::class.java)
                intent.putExtra("title", title)
                intent.putExtra("directUrl", "$base/api/torrents/$hash/stream/$bestIdx")
                intent.putExtra("transcodeUrl", "$base/api/torrents/$hash/transcode/$bestIdx?audioTrack=0&start=0")
                startActivity(intent)
            } catch (e: Exception) {
                Toast.makeText(this@DetailActivity, "Error: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }
}
