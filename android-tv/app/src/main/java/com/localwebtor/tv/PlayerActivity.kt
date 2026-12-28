package com.localwebtor.tv

import android.os.Bundle
import android.util.TypedValue
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView

class PlayerActivity : AppCompatActivity() {

    private var player: ExoPlayer? = null
    private lateinit var playerView: PlayerView
    private lateinit var topBar: LinearLayout
    private lateinit var btnSubSize: Button
    private lateinit var btnModeToggle: Button

    private var directUrl = ""
    private var transcodeUrl = ""
    private var usingTranscode = false
    private var subSizeIndex = 1 // 0: Pequeño, 1: Normal, 2: Grande, 3: Gigante
    private val subSizesSp = floatArrayOf(16f, 22f, 30f, 40f)
    private val subSizeLabels = arrayOf("Pequeño", "Normal", "Grande", "Gigante")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_player)

        val title = intent.getStringExtra("title") ?: "trocoTV"
        directUrl = intent.getStringExtra("directUrl") ?: ""
        transcodeUrl = intent.getStringExtra("transcodeUrl") ?: directUrl

        playerView = findViewById(R.id.playerView)
        topBar = findViewById(R.id.topPlayerBar)
        btnSubSize = findViewById(R.id.btnSubSize)
        btnModeToggle = findViewById(R.id.btnModeToggle)
        findViewById<TextView>(R.id.tvPlayerTitle).text = title

        btnSubSize.setOnClickListener {
            subSizeIndex = (subSizeIndex + 1) % subSizesSp.size
            applySubtitleSize()
        }

        btnModeToggle.setOnClickListener {
            usingTranscode = !usingTranscode
            btnModeToggle.text = if (usingTranscode) "🔊 AAC FFmpeg" else "⚡ Directo"
            startPlayback()
        }

        initPlayer()
        applySubtitleSize()
        startPlayback()
    }

    private fun initPlayer() {
        player = ExoPlayer.Builder(this).build()
        playerView.player = player
        playerView.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { visibility ->
            topBar.visibility = visibility
        })
    }

    private fun applySubtitleSize() {
        btnSubSize.text = "💬 Tamaño: ${subSizeLabels[subSizeIndex]}"
        playerView.subtitleView?.setFixedTextSize(TypedValue.COMPLEX_UNIT_SP, subSizesSp[subSizeIndex])
    }

    private fun startPlayback() {
        val url = if (usingTranscode) transcodeUrl else directUrl
        val exo = player ?: return
        exo.setMediaItem(MediaItem.fromUri(url))
        exo.prepare()
        exo.playWhenReady = true
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        val exo = player
        if (exo != null) {
            when (keyCode) {
                KeyEvent.KEYCODE_DPAD_RIGHT -> {
                    exo.seekTo(exo.currentPosition + 15_000)
                    playerView.showController()
                    return true
                }
                KeyEvent.KEYCODE_DPAD_LEFT -> {
                    exo.seekTo((exo.currentPosition - 15_000).coerceAtLeast(0))
                    playerView.showController()
                    return true
                }
                KeyEvent.KEYCODE_DPAD_UP -> {
                    topBar.visibility = if (topBar.visibility == View.VISIBLE) View.GONE else View.VISIBLE
                    return true
                }
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onStop() {
        super.onStop()
        player?.pause()
    }

    override fun onDestroy() {
        super.onDestroy()
        player?.release()
        player = null
    }
}
