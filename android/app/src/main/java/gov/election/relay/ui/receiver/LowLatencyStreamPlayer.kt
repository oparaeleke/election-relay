package gov.election.relay.ui.receiver

import android.util.Log
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import gov.election.relay.data.network.SatelliteHttp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger

private const val TAG = "LowLatencyPlayer"
private val Ink = Color(0xFF101410)
private val Panel = Color(0xFF181E19)
private val Amber = Color(0xFFE0A23A)
private val Paper = Color(0xFFE7EFE8)
private val Muted = Color(0xFF93A197)

data class ChatLine(
    val id: String,
    val author: String,
    val text: String,
    val at: Long,
)

@OptIn(UnstableApi::class)
@Composable
fun LowLatencyStreamPlayer(
    primaryPlaylistUrl: String,
    secondaryPlaylistUrl: String,
    chatFeedUrl: String,
    deviceId: String,
    modifier: Modifier = Modifier,
) {
    val visibleWindows = remember { AtomicInteger(0) }
    var messages by remember { mutableStateOf<List<ChatLine>>(emptyList()) }
    var chatError by remember { mutableStateOf<String?>(null) }
    val listState = rememberLazyListState()

    LaunchedEffect(chatFeedUrl, deviceId) {
        if (chatFeedUrl.isBlank()) {
            chatError = "Chat feed URL is not configured."
            return@LaunchedEffect
        }
        val http = SatelliteHttp.client
        while (isActive) {
            try {
                val body = withContext(Dispatchers.IO) {
                    val request = Request.Builder()
                        .url(chatFeedUrl)
                        .header("X-Device-Id", deviceId)
                        .header("X-Active-Streams", visibleWindows.get().toString())
                        .get()
                        .build()
                    http.newCall(request).execute().use { response ->
                        val text = response.body?.string().orEmpty()
                        if (response.code != 200) {
                            error("chat HTTP ${response.code}")
                        }
                        text
                    }
                }
                messages = parseChat(body)
                chatError = null
            } catch (t: Throwable) {
                Log.e(TAG, "chat poll failed", t)
                chatError = t.message ?: "Chat poll failed."
            }
            delay(2_000)
        }
    }

    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) {
            listState.animateScrollToItem(messages.lastIndex)
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(Ink)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = "Windows ${visibleWindowsLabel(visibleWindows)} · device header attached",
            color = Muted,
            style = MaterialTheme.typography.labelMedium,
        )
        StreamSurface(
            title = "Feed A",
            url = primaryPlaylistUrl,
            deviceId = deviceId,
            visibleWindows = visibleWindows,
            muted = false,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        )
        StreamSurface(
            title = "Feed B",
            url = secondaryPlaylistUrl,
            deviceId = deviceId,
            visibleWindows = visibleWindows,
            muted = true,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        )
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .height(180.dp)
                .background(Panel)
                .padding(10.dp),
        ) {
            Text("Moderated chat · 2.0s poll", color = Amber, style = MaterialTheme.typography.labelMedium)
            if (chatError != null) {
                Text(chatError ?: "", color = Color(0xFFD45B4A), style = MaterialTheme.typography.bodySmall)
            }
            LazyColumn(state = listState, modifier = Modifier.weight(1f)) {
                items(messages, key = { it.id }) { line ->
                    Row(modifier = Modifier.padding(vertical = 3.dp)) {
                        Text(line.author, color = Amber, style = MaterialTheme.typography.labelMedium)
                        Text(
                            "  ${line.text}",
                            color = Paper,
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun visibleWindowsLabel(counter: AtomicInteger): Int {
    var displayed by remember { mutableIntStateOf(counter.get()) }
    LaunchedEffect(Unit) {
        while (isActive) {
            displayed = counter.get()
            delay(250)
        }
    }
    return displayed
}

@OptIn(UnstableApi::class)
@Composable
private fun StreamSurface(
    title: String,
    url: String,
    deviceId: String,
    visibleWindows: AtomicInteger,
    muted: Boolean,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var errorText by remember(url) { mutableStateOf<String?>(null) }
    val player = remember(url, deviceId) {
        if (url.isBlank()) null else buildPlayer(context, url, deviceId, visibleWindows).also {
            it.volume = if (muted) 0f else 1f
        }
    }

    DisposableEffect(player) {
        if (player == null) {
            onDispose { }
        } else {
            visibleWindows.incrementAndGet()
            val listener = object : Player.Listener {
                override fun onPlayerError(error: PlaybackException) {
                    Log.e(TAG, "$title playback error", error)
                    errorText = error.errorCodeName + ": " + (error.message ?: "playback failed")
                }
            }
            player.addListener(listener)
            onDispose {
                player.removeListener(listener)
                player.release()
                visibleWindows.decrementAndGet()
            }
        }
    }

    Column(modifier = modifier.background(Panel)) {
        Text(
            text = if (muted) "$title · muted" else "$title · program",
            color = Amber,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
            style = MaterialTheme.typography.labelMedium,
        )
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .background(Color.Black),
        ) {
            if (player == null) {
                Text(
                    "No playlist configured for $title.",
                    color = Muted,
                    modifier = Modifier.padding(12.dp),
                )
            } else {
                AndroidView(
                    factory = { ctx ->
                        PlayerView(ctx).apply {
                            this.player = player
                            useController = true
                            setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
                            layoutParams = FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT,
                            )
                        }
                    },
                    update = { view -> view.player = player },
                    modifier = Modifier.fillMaxSize(),
                )
                if (errorText != null) {
                    Text(
                        errorText ?: "",
                        color = Color(0xFFD45B4A),
                        modifier = Modifier
                            .background(Ink.copy(alpha = 0.8f))
                            .padding(8.dp),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        }
    }
}

@OptIn(UnstableApi::class)
private fun buildPlayer(
    context: android.content.Context,
    url: String,
    deviceId: String,
    visibleWindows: AtomicInteger,
): ExoPlayer {
    val loadControl = DefaultLoadControl.Builder()
        .setBufferDurationsMs(
            2_500,
            5_000,
            1_000,
            1_500,
        )
        .setPrioritizeTimeOverSizeThresholds(true)
        .build()
    val dataSourceFactory = EdgeHeaderDataSourceFactory(
        upstream = DefaultHttpDataSource.Factory()
            .setConnectTimeoutMs(30_000)
            .setReadTimeoutMs(30_000)
            .setAllowCrossProtocolRedirects(true),
        deviceId = deviceId,
        activeStreams = { visibleWindows.get().coerceAtLeast(0) },
    )
    val player = ExoPlayer.Builder(context)
        .setLoadControl(loadControl)
        .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
        .build()
    val item = MediaItem.Builder()
        .setUri(url)
        .setLiveConfiguration(
            MediaItem.LiveConfiguration.Builder()
                .setTargetOffsetMs(2_500)
                .setMinOffsetMs(1_000)
                .setMaxOffsetMs(5_000)
                .build(),
        )
        .build()
    player.setMediaItem(item)
    player.playWhenReady = true
    player.prepare()
    return player
}

@OptIn(UnstableApi::class)
private class EdgeHeaderDataSourceFactory(
    private val upstream: HttpDataSource.Factory,
    private val deviceId: String,
    private val activeStreams: () -> Int,
) : HttpDataSource.Factory {
    override fun createDataSource(): HttpDataSource {
        val source = upstream.createDataSource()
        source.setRequestProperty("X-Device-Id", deviceId)
        source.setRequestProperty("X-Active-Streams", activeStreams().toString())
        return source
    }

    override fun setDefaultRequestProperties(defaultRequestProperties: Map<String, String>): HttpDataSource.Factory {
        upstream.setDefaultRequestProperties(defaultRequestProperties)
        return this
    }
}

private fun parseChat(raw: String): List<ChatLine> {
    if (raw.isBlank()) return emptyList()
    val json = JSONObject(raw)
    val array = json.optJSONArray("messages") ?: return emptyList()
    val out = ArrayList<ChatLine>(array.length())
    for (index in 0 until array.length()) {
        val item = array.optJSONObject(index) ?: continue
        val text = item.optString("text").trim()
        if (text.isEmpty()) continue
        out.add(
            ChatLine(
                id = item.optString("id").ifBlank { "$index-$text".hashCode().toString() },
                author = item.optString("author").ifBlank { "desk" },
                text = text,
                at = item.optLong("at"),
            ),
        )
    }
    return out
}
