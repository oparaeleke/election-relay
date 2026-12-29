package gov.election.relay.domain.broadcaster

import android.content.Context
import android.os.SystemClock
import android.util.Log
import gov.election.relay.data.network.SatelliteHttp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.ArrayDeque
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Disk is the source of truth. A 2-second .ts segment is deleted only after
 * the S3 PUT returns HTTP 200. Failures back off 2s, 4s, 8s, 16s across 5
 * attempts, then the file stays on disk and is offered again once a minute.
 */
class VideoChunkUploader(
    private val presignEndpoint: String,
    private val deviceId: String,
    private val tokenProvider: suspend () -> String?,
    private val deviceRegistered: () -> Boolean,
    private val scope: CoroutineScope,
    private val client: OkHttpClient = SatelliteHttp.client,
) {
    private val pollingUnitId = AtomicReference("")
    private val queue = ConcurrentLinkedQueue<ChunkTask>()
    private val inflight = ConcurrentHashMap.newKeySet<String>()
    private val held = ArrayDeque<ChunkTask>()
    private val gate = Any()
    private val sessionId = AtomicReference("")
    private val appContext = AtomicReference<Context?>(null)
    private val creditOpen = AtomicBoolean(true)
    private val archiveDir = AtomicReference<File?>(null)
    private var sweepJob: Job? = null

    private val _queued = MutableStateFlow(0)
    val queued: StateFlow<Int> = _queued.asStateFlow()

    private val _acked = MutableStateFlow(0L)
    val acked: StateFlow<Long> = _acked.asStateFlow()

    private val _heldCount = MutableStateFlow(0)
    val heldCount: StateFlow<Int> = _heldCount.asStateFlow()

    private val _lastLatencyMs = MutableStateFlow<Long?>(null)
    val lastLatencyMs: StateFlow<Long?> = _lastLatencyMs.asStateFlow()

    private val _recentLatenciesMs = MutableStateFlow<List<Long>>(emptyList())
    val recentLatenciesMs: StateFlow<List<Long>> = _recentLatenciesMs.asStateFlow()

    private val _lastError = MutableStateFlow<String?>(null)
    val lastError: StateFlow<String?> = _lastError.asStateFlow()

    fun setPollingUnitId(id: String) {
        pollingUnitId.set(id)
    }

    fun setSession(context: Context, id: String) {
        appContext.set(context.applicationContext)
        sessionId.set(id)
    }

    fun setArchiveDirectory(dir: File) {
        dir.mkdirs()
        archiveDir.set(dir)
    }

    /** Stop paying for upload. Unsent slices stay in the archive folder on this device. */
    fun holdForCredit() {
        creditOpen.set(false)
        _lastError.value = "Upload credit is exhausted. The recording stays on this device."
        val pending = ArrayList<ChunkTask>()
        while (true) {
            val task = queue.poll() ?: break
            pending.add(task)
        }
        val parked = synchronized(gate) {
            val copy = held.toList()
            held.clear()
            _heldCount.value = 0
            copy
        }
        (pending + parked).forEach { archiveOnDevice(it) }
        publishDepth()
    }

    fun enqueue(file: File, sequence: Long) {
        if (!file.exists() || file.length() <= 0L) {
            Log.w(TAG, "refusing empty segment ${file.name}")
            return
        }
        if (!admitted(file)) return
        if (!inflight.add(file.absolutePath)) return
        val task = ChunkTask(file, sequence, pollingUnitId.get())
        if (!creditOpen.get()) {
            archiveOnDevice(task)
            return
        }
        queue.add(task)
        publishDepth()
    }

    fun recoverFinishedSegments(directory: File) {
        val files = directory.listFiles() ?: return
        files.filter { it.isFile && it.extension == "ts" }
            .sortedBy { it.name }
            .forEach { file ->
                if (!admitted(file)) return@forEach
                val sequence = sequenceOf(file) ?: 0L
                enqueue(file, sequence)
            }
    }

    fun start() {
        if (!started.compareAndSet(false, true)) return
        repeat(WORKER_COUNT) { index ->
            scope.launch(Dispatchers.IO) { worker(index) }
        }
        sweepJob = scope.launch(Dispatchers.IO) { sweepHeld() }
    }

    fun stop() {
        started.set(false)
        sweepJob?.cancel()
    }

    private fun admitted(file: File): Boolean {
        val context = appContext.get()
        val id = sessionId.get()
        if (context == null || id.isBlank() || !SliceSeal.accept(context, id, file)) {
            _lastError.value = "Rejected ${file.name}. It is not an unmodified slice of this session."
            Log.w(TAG, "rejected ${file.name}")
            return false
        }
        return true
    }

    private suspend fun worker(index: Int) {
        while (scope.isActive && started.get()) {
            val task = queue.poll()
            if (task == null) {
                publishDepth()
                delay(40)
                continue
            }
            publishDepth()
            if (!creditOpen.get()) {
                archiveOnDevice(task)
                continue
            }
            try {
                uploadWithRetry(task)
            } catch (cancelled: CancellationException) {
                queue.add(task)
                throw cancelled
            } catch (t: Throwable) {
                Log.e(TAG, "worker $index crashed on ${task.file.name}", t)
                hold(task, t.message ?: "worker failure")
            }
        }
    }

    private suspend fun uploadWithRetry(task: ChunkTask) {
        var attempt = 1
        while (attempt <= MAX_ATTEMPTS) {
            if (!creditOpen.get()) {
                archiveOnDevice(task)
                return
            }
            if (!admitted(task.file)) {
                synchronized(gate) { inflight.remove(task.file.absolutePath) }
                return
            }
            try {
                if (putOnce(task)) {
                    if (!task.file.delete()) {
                        Log.e(TAG, "HTTP 200 but delete failed for ${task.file.absolutePath}")
                        _lastError.value = "Acked ${task.file.name} but the file is still on disk."
                    } else {
                        Log.i(TAG, "deleted ${task.file.name} after HTTP 200")
                    }
                    synchronized(gate) { inflight.remove(task.file.absolutePath) }
                    _acked.value = _acked.value + 1
                    _lastError.value = null
                    publishDepth()
                    return
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (t: Throwable) {
                Log.e(TAG, "segment ${task.sequence} attempt $attempt failed", t)
                _lastError.value = "seg ${task.sequence} attempt $attempt: ${t.message ?: t.javaClass.simpleName}"
            }
            if (attempt == MAX_ATTEMPTS) break
            val wait = BACKOFF_MS[attempt - 1]
            Log.w(TAG, "segment ${task.sequence} backing off ${wait}ms before attempt ${attempt + 1}")
            delay(wait)
            attempt++
        }
        hold(task, "five attempts exhausted")
    }

    private fun archiveOnDevice(task: ChunkTask) {
        val source = task.file
        if (!admitted(source)) {
            synchronized(gate) { inflight.remove(source.absolutePath) }
            return
        }
        val dir = archiveDir.get() ?: source.parentFile?.let { File(it, "archive") }
        if (dir == null) {
            Log.w(TAG, "no archive directory; leaving ${source.name} where it is")
            synchronized(gate) { inflight.remove(source.absolutePath) }
            return
        }
        dir.mkdirs()
        val dest = File(dir, source.name)
        val moved = if (source.absolutePath == dest.absolutePath) true else source.renameTo(dest)
        if (!moved && source.exists()) {
            source.copyTo(dest, overwrite = true)
            if (!source.delete()) Log.w(TAG, "archive copy kept but source remains ${source.name}")
        }
        File(dir, "index.jsonl").appendText(
            JSONObject()
                .put("file", dest.name)
                .put("sequence", task.sequence)
                .put("pollingUnitId", task.pollingUnitId)
                .put("keptAt", System.currentTimeMillis())
                .put("reason", "upload credit exhausted")
                .toString() + "\n"
        )
        synchronized(gate) { inflight.remove(source.absolutePath) }
        Log.i(TAG, "archived ${dest.name} on this device")
        _lastError.value = "Archived ${dest.name} on this device. Upload credit is exhausted."
    }

    private fun hold(task: ChunkTask, reason: String) {
        synchronized(gate) {
            inflight.remove(task.file.absolutePath)
            held.addLast(task)
            _heldCount.value = held.size
        }
        _lastError.value = "Holding ${task.file.name} on disk ($reason)."
        Log.w(TAG, "holding ${task.file.name}: $reason")
        publishDepth()
    }

    private suspend fun sweepHeld() {
        while (scope.isActive && started.get()) {
            delay(HELD_RETRY_MS)
            val due = synchronized(gate) {
                if (held.isEmpty()) emptyList() else held.toList().also { held.clear() }
            }
            if (due.isEmpty()) continue
            Log.i(TAG, "requeueing ${due.size} held segments")
            due.forEach { task ->
                if (task.file.exists()) enqueue(task.file, task.sequence) else {
                    Log.w(TAG, "held segment disappeared: ${task.file.name}")
                }
            }
            synchronized(gate) { _heldCount.value = held.size }
            publishDepth()
        }
    }

    private suspend fun putOnce(task: ChunkTask): Boolean {
        if (!task.file.exists()) {
            Log.w(TAG, "segment vanished before upload: ${task.file.name}")
            synchronized(gate) { inflight.remove(task.file.absolutePath) }
            return true
        }
        val uploadUrl = requestPresignedUrl(task)
        val body = task.file.asRequestBody(TS_MEDIA)
        val put = Request.Builder()
            .url(uploadUrl)
            .header("Content-Type", "video/mp2t")
            .put(body)
            .build()
        val startedAt = SystemClock.elapsedRealtime()
        val response = execute(client.newCall(put))
        response.use { resp ->
            val latency = SystemClock.elapsedRealtime() - startedAt
            recordLatency(latency)
            val snippet = try {
                resp.body?.string()?.take(180).orEmpty()
            } catch (t: Throwable) {
                Log.w(TAG, "could not read PUT body", t)
                ""
            }
            if (resp.code == 200) {
                Log.i(TAG, "PUT 200 ${task.file.name} in ${latency}ms etag=${resp.header("ETag")}")
                return true
            }
            Log.e(TAG, "PUT ${resp.code} for ${task.file.name}: $snippet")
            _lastError.value = "S3 ${resp.code} on ${task.file.name}"
            return false
        }
    }

    private suspend fun requestPresignedUrl(task: ChunkTask): String {
        if (!deviceRegistered()) {
            throw IOException("Presign refused. This hardware has not completed POST /register-device.")
        }
        if (presignEndpoint.isBlank()) {
            throw IOException("Presign endpoint is not configured.")
        }
        val token = tokenProvider()
        val payload = JSONObject()
            .put("objectKey", task.file.name)
            .put("contentType", "video/mp2t")
            .put("sequence", task.sequence)
            .put("bytes", task.file.length())
            .put("deviceId", deviceId)
            .put("pollingUnitId", task.pollingUnitId)
            .toString()
        val builder = Request.Builder()
            .url(presignEndpoint)
            .header("Content-Type", "application/json")
            .header("X-Device-Id", deviceId)
            .post(payload.toRequestBody(JSON_MEDIA))
        if (!token.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $token")
        }
        val response = execute(client.newCall(builder.build()))
        response.use { resp ->
            val text = resp.body?.string().orEmpty()
            if (resp.code != 200) {
                throw IOException("Presign HTTP ${resp.code}: ${text.take(180)}")
            }
            val json = try {
                JSONObject(text)
            } catch (t: Throwable) {
                throw IOException("Presign body was not JSON.", t)
            }
            val url = when {
                json.has("url") -> json.optString("url")
                json.has("uploadUrl") -> json.optString("uploadUrl")
                else -> ""
            }
            if (url.isBlank()) throw IOException("Presign JSON did not include url.")
            return url
        }
    }

    private fun recordLatency(latencyMs: Long) {
        _lastLatencyMs.value = latencyMs
        val next = (_recentLatenciesMs.value + latencyMs).takeLast(12)
        _recentLatenciesMs.value = next
    }

    private fun publishDepth() {
        val heldSize = synchronized(gate) { held.size }
        _heldCount.value = heldSize
        _queued.value = queue.size + heldSize
    }

    private suspend fun execute(call: Call): Response = suspendCancellableCoroutine { cont ->
        cont.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (cont.isActive) cont.resumeWithException(e)
            }

            override fun onResponse(call: Call, response: Response) {
                if (cont.isActive) cont.resume(response) else response.close()
            }
        })
    }

    private data class ChunkTask(val file: File, val sequence: Long, val pollingUnitId: String)

    private companion object {
        const val TAG = "ChunkUploader"
        const val WORKER_COUNT = 3
        const val MAX_ATTEMPTS = 5
        const val HELD_RETRY_MS = 60_000L
        val BACKOFF_MS = longArrayOf(2_000L, 4_000L, 8_000L, 16_000L)
        val TS_MEDIA = "video/mp2t".toMediaType()
        val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

        fun sequenceOf(file: File): Long? =
            Regex("seg_(\\d+)").find(file.name)?.groupValues?.get(1)?.toLongOrNull()
    }
}
