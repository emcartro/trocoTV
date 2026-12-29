package com.localwebtor.tv

import android.app.AlertDialog
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import android.text.InputType
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import coil.load
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var tvSectionTitle: TextView
    private lateinit var recyclerGrid: RecyclerView
    private lateinit var btnServer: Button
    private lateinit var btnAccount: Button
    private val items = mutableListOf<CatalogItem>()
    private lateinit var adapter: PosterAdapter

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        tvSectionTitle = findViewById(R.id.tvSectionTitle)
        recyclerGrid = findViewById(R.id.recyclerGrid)
        btnServer = findViewById(R.id.btnServer)
        btnAccount = findViewById(R.id.btnAccount)

        recyclerGrid.layoutManager = GridLayoutManager(this, computeGridColumns(resources.configuration))
        adapter = PosterAdapter(items) { item -> onItemClicked(item) }
        recyclerGrid.adapter = adapter

        findViewById<Button>(R.id.btnMovies).setOnClickListener { loadCatalog("movie", "top", "Películas populares") }
        findViewById<Button>(R.id.btnSeries).setOnClickListener { loadCatalog("series", "top", "Series populares") }
        findViewById<Button>(R.id.btnFavorites).setOnClickListener { loadSyncedLists() }
        findViewById<Button>(R.id.btnLibrary).setOnClickListener { loadLocalLibrary() }
        findViewById<Button>(R.id.btnMagnet).setOnClickListener { showMagnetDialog() }
        findViewById<Button>(R.id.btnSearch).setOnClickListener { showSearchDialog() }
        btnAccount.setOnClickListener { showAccountDialog() }
        btnServer.setOnClickListener { showServerDialog() }

        updateServerButtonLabel()
        updateAccountButtonLabel()
        loadCatalog("movie", "top", "Películas populares")
    }

    private fun computeGridColumns(config: Configuration): Int {
        return if (config.orientation == Configuration.ORIENTATION_PORTRAIT) 2 else 5
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        (recyclerGrid.layoutManager as? GridLayoutManager)?.spanCount = computeGridColumns(newConfig)
    }

    private fun updateServerButtonLabel() {
        val url = ApiClient.getServerUrl(this).removePrefix("http://").removePrefix("https://")
        btnServer.text = "⚙ $url"
    }

    private fun updateAccountButtonLabel() {
        val name = ApiClient.getUserName(this)
        btnAccount.text = if (!name.isNullOrBlank()) "👤 ${name.split(" ").first()}" else "👤 Cuenta"
    }

    private fun showAccountDialog() {
        val token = ApiClient.getAuthToken(this)
        if (!token.isNullOrBlank()) {
            val name = ApiClient.getUserName(this) ?: "Usuario"
            val defQual = ApiClient.getDefaultQuality(this)
            AlertDialog.Builder(this)
                .setTitle("👤 $name")
                .setMessage("Sesión sincronizada con el servidor.\nCalidad predeterminada: $defQual")
                .setPositiveButton("🔄 Sincronizar listas") { _, _ -> loadSyncedLists() }
                .setNegativeButton("Cerrar sesión") { _, _ ->
                    ApiClient.setAuthSession(this, null, null)
                    updateAccountButtonLabel()
                    Toast.makeText(this, "Sesión cerrada", Toast.LENGTH_SHORT).show()
                }
                .setNeutralButton("Cerrar", null)
                .show()
            return
        }

        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 24, 48, 8)
        }
        val emailInput = EditText(this).apply {
            hint = "Correo electrónico"
            inputType = InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
        }
        val passInput = EditText(this).apply {
            hint = "Contraseña"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        layout.addView(emailInput)
        layout.addView(passInput)

        AlertDialog.Builder(this)
            .setTitle("Iniciar sesión y sincronizar")
            .setView(layout)
            .setPositiveButton("Entrar") { _, _ ->
                val email = emailInput.text.toString().trim()
                val pass = passInput.text.toString()
                if (email.isNotEmpty() && pass.isNotEmpty()) {
                    loginAndSync(email, pass)
                }
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun loginAndSync(email: String, password: String) {
        val base = ApiClient.getServerUrl(this)
        lifecycleScope.launch {
            try {
                val payload = JSONObject().put("email", email).put("password", password)
                val resp = ApiClient.postJson("$base/api/auth/login", payload)
                val token = resp.optString("token", "")
                val user = resp.optJSONObject("user")
                if (token.isEmpty() || user == null) {
                    val err = resp.optString("error", "Credenciales incorrectas")
                    Toast.makeText(this@MainActivity, err, Toast.LENGTH_LONG).show()
                    return@launch
                }
                val name = user.optString("name", email)
                ApiClient.setAuthSession(this@MainActivity, token, name)
                updateAccountButtonLabel()
                Toast.makeText(this@MainActivity, "✅ Sesión iniciada: $name", Toast.LENGTH_SHORT).show()
                loadSyncedLists()
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "Error: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun loadSyncedLists() {
        val token = ApiClient.getAuthToken(this)
        if (token.isNullOrBlank()) {
            Toast.makeText(this, "Inicia sesión en 👤 Cuenta para sincronizar tus favoritos y listas", Toast.LENGTH_LONG).show()
            showAccountDialog()
            return
        }
        tvSectionTitle.text = "Sincronizando tus listas..."
        val base = ApiClient.getServerUrl(this)
        lifecycleScope.launch {
            try {
                val data = ApiClient.getJson("$base/api/user/sync", token)
                val prefs = data.optJSONObject("prefs")
                val defQual = prefs?.optString("defaultQuality", "1080p") ?: "1080p"
                if (defQual.isNotBlank()) ApiClient.setDefaultQuality(this@MainActivity, defQual)

                items.clear()
                val seen = HashSet<String>()
                fun appendList(arrName: String, badge: String) {
                    val arr = data.optJSONArray(arrName) ?: return
                    for (i in 0 until arr.length()) {
                        val m = arr.getJSONObject(i)
                        val id = m.optString("id")
                        val type = m.optString("type", "movie")
                        if (id.isEmpty() || !seen.add("$type:$id")) continue
                        items.add(
                            CatalogItem(
                                id = id,
                                type = type,
                                name = m.optString("name"),
                                poster = m.optString("poster"),
                                subtitle = "$badge ${m.optString("year", "")}".trim()
                            )
                        )
                    }
                }
                appendList("favorites", "⭐")
                appendList("watchlist", "📌")
                adapter.notifyDataSetChanged()
                tvSectionTitle.text = if (items.isEmpty()) {
                    "Tus listas sincronizadas están vacías (calidad: $defQual)"
                } else {
                    "Mis Favoritos y Para ver (${items.size}) · Calidad: $defQual"
                }
            } catch (e: Exception) {
                tvSectionTitle.text = "No se pudo sincronizar"
                Toast.makeText(this@MainActivity, "Error sync: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun loadCatalog(type: String, catalogId: String, title: String) {
        tvSectionTitle.text = "$title (cargando...)"
        val base = ApiClient.getServerUrl(this)
        lifecycleScope.launch {
            try {
                val json = ApiClient.getJson("$base/api/catalog/$type/$catalogId")
                val arr = json.optJSONArray("metas")
                items.clear()
                if (arr != null) {
                    val count = minOf(arr.length(), 40)
                    for (i in 0 until count) {
                        val m = arr.getJSONObject(i)
                        val year = m.optString("releaseInfo", m.optString("year", ""))
                        val rating = m.optString("imdbRating", "")
                        val sub = listOfNotNull(
                            year.takeIf { it.isNotEmpty() },
                            rating.takeIf { it.isNotEmpty() }?.let { "★ $it" }
                        ).joinToString(" • ")
                        items.add(
                            CatalogItem(
                                id = m.optString("id"),
                                type = type,
                                name = m.optString("name"),
                                poster = m.optString("poster"),
                                subtitle = sub
                            )
                        )
                    }
                }
                adapter.notifyDataSetChanged()
                tvSectionTitle.text = title
            } catch (e: Exception) {
                tvSectionTitle.text = "No se pudo conectar con $base"
                Toast.makeText(this@MainActivity, "Error: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun loadLocalLibrary() {
        tvSectionTitle.text = "Descargas locales en servidor (cargando...)"
        val base = ApiClient.getServerUrl(this)
        lifecycleScope.launch {
            try {
                val libJson = ApiClient.getJson("$base/api/library")
                val files = libJson.optJSONArray("files")
                items.clear()
                if (files != null) {
                    for (i in 0 until files.length()) {
                        val f = files.getJSONObject(i)
                        val name = f.optString("name")
                        val size = f.optLong("size", 0)
                        items.add(
                            CatalogItem(
                                id = name,
                                type = "local",
                                name = name,
                                poster = "",
                                subtitle = "💾 ${ApiClient.formatBytes(size)}",
                                localFilename = name
                            )
                        )
                    }
                }
                // Also include active torrents
                val torJson = ApiClient.getJson("$base/api/torrents")
                val torrents = torJson.optJSONArray("torrents")
                if (torrents != null) {
                    for (i in 0 until torrents.length()) {
                        val t = torrents.getJSONObject(i)
                        val hash = t.optString("infoHash")
                        val name = t.optString("name")
                        val pct = (t.optDouble("progress", 0.0) * 100).toInt()
                        items.add(
                            CatalogItem(
                                id = hash,
                                type = "torrent",
                                name = "🧲 $name",
                                poster = "",
                                subtitle = "Activo ($pct%)",
                                infoHash = hash,
                                fileIndex = 0
                            )
                        )
                    }
                }
                adapter.notifyDataSetChanged()
                tvSectionTitle.text = if (items.isEmpty()) {
                    "Sin descargas locales ni torrents activos"
                } else {
                    "Descargas locales y torrents activos (${items.size})"
                }
            } catch (e: Exception) {
                tvSectionTitle.text = "Error leyendo biblioteca"
                Toast.makeText(this@MainActivity, "Error: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun onItemClicked(item: CatalogItem) {
        val base = ApiClient.getServerUrl(this)
        when (item.type) {
            "local" -> {
                val enc = ApiClient.encode(item.localFilename ?: item.name)
                launchPlayer(
                    title = item.name,
                    directUrl = "$base/api/library/stream/$enc",
                    transcodeUrl = "$base/api/library/transcode/$enc?audioTrack=0&start=0"
                )
            }
            "torrent" -> {
                val hash = item.infoHash ?: item.id
                launchPlayer(
                    title = item.name,
                    directUrl = "$base/api/torrents/$hash/stream/${item.fileIndex}",
                    transcodeUrl = "$base/api/torrents/$hash/transcode/${item.fileIndex}?audioTrack=0&start=0"
                )
            }
            else -> {
                val intent = Intent(this, DetailActivity::class.java)
                intent.putExtra("type", item.type)
                intent.putExtra("id", item.id)
                intent.putExtra("name", item.name)
                intent.putExtra("poster", item.poster)
                startActivity(intent)
            }
        }
    }

    private fun launchPlayer(title: String, directUrl: String, transcodeUrl: String) {
        val intent = Intent(this, PlayerActivity::class.java)
        intent.putExtra("title", title)
        intent.putExtra("directUrl", directUrl)
        intent.putExtra("transcodeUrl", transcodeUrl)
        startActivity(intent)
    }

    private fun showServerDialog() {
        val input = EditText(this)
        input.setText(ApiClient.getServerUrl(this))
        input.hint = "http://192.168.0.189:3000"
        AlertDialog.Builder(this)
            .setTitle("URL del servidor trocoTV")
            .setView(input)
            .setPositiveButton("Guardar") { _, _ ->
                ApiClient.setServerUrl(this, input.text.toString())
                updateServerButtonLabel()
                loadCatalog("movie", "top", "Películas populares")
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun showSearchDialog() {
        val input = EditText(this)
        input.hint = "Nombre de película o serie..."
        AlertDialog.Builder(this)
            .setTitle("Buscar en catálogo")
            .setView(input)
            .setPositiveButton("Buscar") { _, _ ->
                val q = input.text.toString().trim()
                if (q.isNotEmpty()) runSearch(q)
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun runSearch(query: String) {
        tvSectionTitle.text = "Buscando \"$query\"..."
        val base = ApiClient.getServerUrl(this)
        lifecycleScope.launch {
            try {
                val json = ApiClient.getJson("$base/api/discover?search=${ApiClient.encode(query)}")
                val arr = json.optJSONArray("metas")
                items.clear()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val m = arr.getJSONObject(i)
                        items.add(
                            CatalogItem(
                                id = m.optString("id"),
                                type = m.optString("type", "movie"),
                                name = m.optString("name"),
                                poster = m.optString("poster"),
                                subtitle = m.optString("releaseInfo", m.optString("year", ""))
                            )
                        )
                    }
                }
                adapter.notifyDataSetChanged()
                tvSectionTitle.text = "Resultados para \"$query\" (${items.size})"
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "Error: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun showMagnetDialog() {
        val input = EditText(this)
        input.hint = "magnet:?xt=urn:btih:... o InfoHash (40 chars)"
        AlertDialog.Builder(this)
            .setTitle("Reproducir Magnet / InfoHash en el servidor")
            .setView(input)
            .setPositiveButton("Reproducir") { _, _ ->
                val src = input.text.toString().trim()
                if (src.isNotEmpty()) openTorrentOnServer(src)
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun openTorrentOnServer(source: String) {
        val base = ApiClient.getServerUrl(this)
        Toast.makeText(this, "Cargando torrent en servidor...", Toast.LENGTH_SHORT).show()
        lifecycleScope.launch {
            try {
                val added = ApiClient.postJson("$base/api/torrents", JSONObject().put("source", source))
                val hash = added.optString("infoHash")
                if (hash.isEmpty()) throw Exception(added.optString("error", "Hash inválido"))

                // Wait for metadata up to 20s
                var ready = added.optBoolean("ready", false)
                var title = added.optString("name", hash)
                var bestFileIdx = 0
                var attempts = 0
                while (!ready && attempts < 15) {
                    delay(1200)
                    val st = ApiClient.getJson("$base/api/torrents/$hash")
                    ready = st.optBoolean("ready", false)
                    title = st.optString("name", title)
                    val files = st.optJSONArray("files")
                    if (ready && files != null) {
                        var maxLen = -1L
                        for (i in 0 until files.length()) {
                            val f = files.getJSONObject(i)
                            if (f.optString("type") == "video" && f.optLong("length") > maxLen) {
                                maxLen = f.optLong("length")
                                bestFileIdx = f.optInt("index", i)
                            }
                        }
                    }
                    attempts++
                }
                launchPlayer(
                    title = title,
                    directUrl = "$base/api/torrents/$hash/stream/$bestFileIdx",
                    transcodeUrl = "$base/api/torrents/$hash/transcode/$bestFileIdx?audioTrack=0&start=0"
                )
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "Error: ${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    class PosterAdapter(
        private val data: List<CatalogItem>,
        private val onClick: (CatalogItem) -> Unit
    ) : RecyclerView.Adapter<PosterAdapter.VH>() {

        class VH(v: View) : RecyclerView.ViewHolder(v) {
            val img: ImageView = v.findViewById(R.id.imgPoster)
            val title: TextView = v.findViewById(R.id.tvTitle)
            val sub: TextView = v.findViewById(R.id.tvSubtitle)
        }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
            val v = LayoutInflater.from(parent.context).inflate(R.layout.item_poster, parent, false)
            return VH(v)
        }

        override fun onBindViewHolder(holder: VH, position: Int) {
            val item = data[position]
            holder.title.text = item.name
            holder.sub.text = item.subtitle
            if (item.poster.isNotEmpty()) {
                holder.img.load(item.poster) { crossfade(true) }
            } else {
                holder.img.setImageDrawable(null)
            }
            holder.itemView.setOnClickListener { onClick(item) }
        }

        override fun getItemCount(): Int = data.size
    }
}
