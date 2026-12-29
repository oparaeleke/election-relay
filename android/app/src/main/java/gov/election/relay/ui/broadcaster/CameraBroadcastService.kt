package gov.election.relay.ui.broadcaster

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureRequest
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.util.Range
import androidx.camera.camera2.interop.Camera2CameraControl
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.CaptureRequestOptions
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import com.amazonaws.auth.CognitoCachingCredentialsProvider
import com.amazonaws.mobileconnectors.iot.AWSIotMqttClientStatusCallback
import com.amazonaws.mobileconnectors.iot.AWSIotMqttManager
import com.amazonaws.mobileconnectors.iot.AWSIotMqttQos
import com.amazonaws.regions.Regions
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.common.util.concurrent.ListenableFuture
import gov.election.relay.ElectionRelayApp
import gov.election.relay.R
import gov.election.relay.RelayConfig
import gov.election.relay.data.auth.DeviceRole
import gov.election.relay.data.jurisdiction.JurisdictionDatabase
import gov.election.relay.data.jurisdiction.PollingUnitEntity
import gov.election.relay.data.jurisdiction.GpsPolicy
import gov.election.relay.data.jurisdiction.WardFence
import gov.election.relay.data.telemetry.DeviceVitals
import gov.election.relay.data.telemetry.readDeviceVitals
import gov.election.relay.domain.broadcaster.MpegTsTransmuxer
import gov.election.relay.domain.broadcaster.SliceSeal
import gov.election.relay.domain.broadcaster.VideoChunkUploader
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class BroadcastSnapshot(
    val live: Boolean = false,
    val sequence: Long = 0,
    val queued: Int = 0,
    val held: Int = 0,
    val acked: Long = 0,
    val lastLatencyMs: Long? = null,
    val lastError: String? = null,
    val batteryPercent: Int = -1,
    val batteryTempC: Float? = null,
    val thermalZoneC: Float? = null,
    val thermalHold: Boolean = false,
    val geoLocked: Boolean = true,
    val pollingUnitId: String = "",
    val wardId: String = "",
    val mqtt: String = "idle",
    val profile: String = "",
    val source: String = "rear",
    val stampLat: Double = 0.0,
    val stampLng: Double = 0.0,
    val stampAt: Long = 0,
)

@OptIn(ExperimentalCamera2Interop::class)
class CameraBroadcastService : LifecycleService() {
    private val serviceJob = SupervisorJob()
    private val serviceScope = CoroutineScope(serviceJob + Dispatchers.Main.immediate)
    private val cameraExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val sequence = AtomicLong(0)

    private var wakeLock: PowerManager.WakeLock? = null
    private var chunkDir: File? = null
    private var sliceSessionId = ""
    private var uploader: VideoChunkUploader? = null
    private var videoCapture: VideoCapture<Recorder>? = null
    private var activeRecording: Recording? = null
    private var activeSeq: Long = -1
    private var cameraProvider: ProcessCameraProvider? = null
    private var mqtt: AWSIotMqttManager? = null
    private var mqttConnected = false
    @Volatile private var live = false
    @Volatile private var thermalHold = false
    @Volatile private var geoLocked = true
    @Volatile private var gpsPicksUnit = true
    @Volatile private var pollingUnitId = ""
    @Volatile private var cameraReady = false
    @Volatile private var serviceError: String? = null
    private var profileLabel = ""
    private var requestedQuality = "480"
    private var requestedSource = CameraSource.REAR
    private var wardId = ""
    private var wardUnits: List<PollingUnitEntity> = emptyList()
    private var fused: FusedLocationProviderClient? = null
    private var stampLat = 0.0
    private var stampLng = 0.0
    private var locationCallback: LocationCallback? = null
    private var generation = 0
    private var sliceJob: Job? = null
    private var heartbeatJob: Job? = null
    private var lastVitals = DeviceVitals(-1, null, null, false)
    private var deviceId: String = ""

    override fun onCreate() {
        super.onCreate()
        createChannel()
    }

    override fun onBind(intent: Intent): IBinder? {
        super.onBind(intent)
        return null
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent?.action == ACTION_STOP) {
            stopIngest()
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action == ACTION_SWITCH) {
            switchSource(CameraSource.fromId(intent.getStringExtra(EXTRA_SOURCE)))
            return START_STICKY
        }
        intent?.getStringExtra(EXTRA_QUALITY)?.let { requestedQuality = it }
        intent?.getStringExtra(EXTRA_SOURCE)?.let { requestedSource = CameraSource.fromId(it) }
        startInForeground()
        if (!live) {
            live = true
            serviceScope.launch {
                val recentFailure = System.currentTimeMillis() - lastCameraFailureAt
                if (recentFailure in 0..15_000) delay(15_000 - recentFailure)
                startIngest()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        stopIngest()
        cameraExecutor.shutdown()
        serviceJob.cancel()
        super.onDestroy()
    }

    private fun startInForeground() {
        val typeCamera = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            var types = ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
            if (hasMicPermission()) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            if (hasLocationPermission()) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            types
        } else {
            0
        }
        val notification = buildNotification("Arming camera")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            startForeground(NOTIF_ID, notification, typeCamera)
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private suspend fun startIngest() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            failCamera("Camera permission is missing.")
            return
        }
        acquireWakeLock()
        delay(400)
        deviceId = try {
            (application as ElectionRelayApp).auth.hardwareBackedDeviceId()
        } catch (t: Throwable) {
            Log.e(TAG, "device id failed", t)
            "unknown"
        }
        val auth = (application as ElectionRelayApp).auth
        if (!auth.isDeviceBound(DeviceRole.BROADCAST)) {
            failCamera("This phone is not registered. Presign stays closed until POST /register-device succeeds.")
            return
        }
        val registeredWard = auth.boundWardId()
        if (registeredWard.isNullOrBlank()) {
            failCamera("This registration has no target ward.")
            return
        }
        val located = try {
            withContext(Dispatchers.IO) {
                JurisdictionDatabase.get(applicationContext).jurisdiction().pollingUnitsForWardNow(registeredWard)
                    .filter { it.latitude != 0.0 || it.longitude != 0.0 }
            }
        } catch (t: Throwable) {
            Log.e(TAG, "ward query failed", t)
            failCamera("The ward graph could not be read.")
            return
        }
        wardId = registeredWard
        wardUnits = located
        gpsPicksUnit = withContext(Dispatchers.IO) { GpsPolicy.required(RelayConfig.deskUrl, registeredWard) }
        val registeredUnit = auth.boundPollingUnitId().orEmpty()
        if (gpsPicksUnit) {
            geoLocked = true
            pollingUnitId = ""
            if (located.isEmpty()) {
                failCamera("No coordinates for ward $registeredWard. Register again while online.")
                return
            }
            if (!hasLocationPermission()) {
                failCamera("Fine location is required. GPS finds the polling unit.")
                return
            }
        } else {
            geoLocked = false
            pollingUnitId = registeredUnit.ifBlank { located.firstOrNull()?.puCode.orEmpty() }
            Log.i(TAG, "GPS location is off for $registeredWard. Using $pollingUnitId")
        }
        val directory = File(filesDir, "chunk-cache").apply {
            if (!exists() && !mkdirs()) {
                failCamera("Chunk directory could not be created.")
                return
            }
        }
        chunkDir = directory
        sliceSessionId = openSliceSession(directory)
        val existingMax = directory.listFiles().orEmpty().mapNotNull { seqOf(it) }.maxOrNull() ?: 0L
        sequence.set(existingMax)
        val upload = VideoChunkUploader(
            presignEndpoint = RelayConfig.presignUrl,
            deviceId = deviceId,
            tokenProvider = { (application as ElectionRelayApp).auth.validIdToken() },
            deviceRegistered = { (application as ElectionRelayApp).auth.isDeviceBound(DeviceRole.BROADCAST) },
            scope = serviceScope,
        )
        uploader = upload
        if (!gpsPicksUnit) upload.setPollingUnitId(pollingUnitId)
        upload.setSession(applicationContext, sliceSessionId)
        upload.setArchiveDirectory(File(directory, "archive"))
        upload.start()
        upload.recoverFinishedSegments(directory)
        directory.listFiles().orEmpty().filter { it.extension == "mp4" }.forEach { mp4 ->
            val seq = seqOf(mp4) ?: return@forEach
            serviceScope.launch(Dispatchers.IO) { transmuxAndEnqueue(seq, mp4) }
        }
        directory.listFiles().orEmpty().filter { it.extension == "partial" }.forEach { partial ->
            if (!partial.delete()) Log.w(TAG, "could not delete ${partial.name}")
        }
        try {
            val provider = ProcessCameraProvider.getInstance(this).await()
            cameraProvider = provider
            bindSelected(provider)
            publish()
            connectMqtt()
            heartbeatJob = serviceScope.launch(Dispatchers.IO) { heartbeat() }
            startWardWatch()
        } catch (t: Throwable) {
            Log.e(TAG, "camera bind failed", t)
            failCamera(t.message ?: "Camera bind failed.")
        }
    }

    private data class CaptureProfile(val quality: Quality, val bitrate: Int, val label: String)

    private fun switchSource(source: CameraSource) {
        requestedSource = source
        val provider = cameraProvider
        if (!live || provider == null) {
            publish()
            return
        }
        try {
            activeRecording?.stop()
        } catch (t: Throwable) {
            Log.e(TAG, "stop before camera switch failed", t)
        }
        activeRecording = null
        cameraReady = false
        serviceScope.launch {
            try {
                provider.unbindAll()
                bindSelected(provider)
                publish()
                updateNotification()
            } catch (t: Throwable) {
                Log.e(TAG, "camera switch failed", t)
                serviceError = t.message ?: CameraSources.missingMessage(source)
                publish()
            }
        }
    }

    private fun bindSelected(provider: ProcessCameraProvider) {
        val selector = CameraSources.selector(provider, requestedSource)
            ?: throw IllegalStateException(CameraSources.missingMessage(requestedSource))
        val info = selector.filter(provider.availableCameraInfos).firstOrNull()
            ?: throw IllegalStateException(CameraSources.missingMessage(requestedSource))
        val quality = chooseQuality(info, requestedQuality)
            ?: throw IllegalStateException("This camera cannot record at ${requestedQuality}p.")
        profileLabel = "${quality.label} ${requestedSource.id}"
        val recorder = Recorder.Builder()
            .setQualitySelector(QualitySelector.from(quality.quality))
            .setTargetVideoEncodingBitRate(quality.bitrate)
            .build()
        videoCapture = VideoCapture.withOutput(recorder)
        val camera = provider.bindToLifecycle(this, selector, videoCapture)
        applyFpsCap(camera.cameraInfo, camera.cameraControl)
        cameraReady = true
        serviceError = null
        if (live && !geoLocked) {
            try {
                openNextLocked()
            } catch (t: Throwable) {
                Log.e(TAG, "resume after camera switch failed", t)
            }
        }
    }

    private fun chooseQuality(info: CameraInfo, requested: String): CaptureProfile? {
        val supported = try {
            QualitySelector.getSupportedQualities(info)
        } catch (t: Throwable) {
            Log.e(TAG, "quality query failed", t)
            emptyList()
        }
        // CameraX has no 960×540 rung. 540p uses the 720p encoder at a 540p bitrate.
        val profile = when (requested) {
            "1080" -> CaptureProfile(Quality.FHD, FHD_BITRATE, "1080p20")
            "720" -> CaptureProfile(Quality.HD, HD_BITRATE, "720p20")
            "540" -> CaptureProfile(Quality.HD, QHD_BITRATE, "540p20")
            else -> CaptureProfile(Quality.SD, SD_BITRATE, "480p20")
        }
        return if (supported.contains(profile.quality)) profile else null
    }

    private fun applyFpsCap(
        info: CameraInfo,
        control: androidx.camera.core.CameraControl,
    ) {
        val ranges = Camera2CameraInfo.from(info)
            .getCameraCharacteristic(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
            ?.toList()
            .orEmpty()
        val chosen = chooseFps(ranges)
        try {
            Camera2CameraControl.from(control).setCaptureRequestOptions(
                CaptureRequestOptions.Builder()
                    .setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, chosen)
                    .build(),
            )
            Log.i(TAG, "locked FPS to $chosen; device offered $ranges")
        } catch (t: Throwable) {
            Log.e(TAG, "FPS lock failed; encoder still capped at the selected bitrate", t)
        }
    }

    private fun openNextLocked() {
        if (!live || thermalHold || geoLocked || !cameraReady) return
        if (activeRecording != null) {
            Log.w(TAG, "slice open skipped; previous recording still active")
            return
        }
        val capture = videoCapture ?: return
        val directory = chunkDir ?: return
        generation += 1
        val gen = generation
        val seq = sequence.incrementAndGet()
        activeSeq = seq
        val mp4 = File(directory, "seg_%08d.mp4".format(seq))
        val options = FileOutputOptions.Builder(mp4).build()
        var pending = capture.output.prepareRecording(this, options)
        if (hasMicPermission()) {
            try {
                pending = pending.withAudioEnabled()
            } catch (t: SecurityException) {
                Log.e(TAG, "audio disabled for segment $seq", t)
            }
        }
        activeRecording = pending.start(cameraExecutor) { event ->
            when (event) {
                is VideoRecordEvent.Start -> {
                    Log.i(TAG, "segment $seq recording")
                    publish()
                }
                is VideoRecordEvent.Finalize -> {
                    if (seq == activeSeq) {
                        activeRecording = null
                        activeSeq = -1
                    }
                    if (event.hasError()) {
                        Log.e(TAG, "segment $seq finalize error ${event.error}", event.cause)
                        if (mp4.exists() && !mp4.delete()) Log.w(TAG, "bad mp4 left on disk ${mp4.name}")
                        serviceError = "Segment $seq failed to close (${event.error})."
                    } else {
                        serviceScope.launch(Dispatchers.IO) { transmuxAndEnqueue(seq, mp4) }
                    }
                    cameraExecutor.execute {
                        if (live && !thermalHold && !geoLocked && activeRecording == null) {
                            try {
                                openNextLocked()
                            } catch (t: Throwable) {
                                Log.e(TAG, "next slice failed", t)
                                serviceError = t.message
                            }
                        }
                    }
                }
                else -> Unit
            }
        }
        armSliceTimer()
        armWatchdog(gen)
        publish()
        updateNotification()
    }

    private fun armSliceTimer() {
        sliceJob?.cancel()
        sliceJob = serviceScope.launch(Dispatchers.Default) {
            delay(SLICE_MS)
            cameraExecutor.execute {
                if (!live) return@execute
                try {
                    activeRecording?.stop()
                } catch (t: Throwable) {
                    Log.e(TAG, "stop at slice boundary failed", t)
                }
            }
        }
    }

    private fun armWatchdog(gen: Int) {
        serviceScope.launch(Dispatchers.Default) {
            delay(SLICE_MS + 2_000)
            cameraExecutor.execute {
                if (!live || thermalHold || geoLocked || !cameraReady) return@execute
                if (generation == gen && activeRecording == null) {
                    Log.w(TAG, "recorder stall after segment boundary; reopening")
                    try {
                        openNextLocked()
                    } catch (t: Throwable) {
                        Log.e(TAG, "watchdog reopen failed", t)
                    }
                }
            }
        }
    }

    private fun transmuxAndEnqueue(seq: Long, mp4: File) {
        val directory = chunkDir ?: mp4.parentFile ?: return
        val ts = File(directory, "seg_%08d.ts".format(seq))
        try {
            if (!mp4.exists()) {
                Log.w(TAG, "mp4 missing before transmux: ${mp4.name}")
                return
            }
            val result = MpegTsTransmuxer.transmux(mp4, ts)
            if (!mp4.delete()) Log.w(TAG, "source mp4 retained after transmux ${mp4.name}")
            Log.i(TAG, "segment $seq ready ${result.bytes} bytes")
            if (!SliceSeal.seal(applicationContext, sliceSessionId, ts)) {
                serviceError = "Could not seal segment $seq. It will not be uploaded."
                publish()
                return
            }
            serviceError = null
            uploader?.enqueue(ts, seq)
            File(directory, "seg_%08d.json".format(seq)).writeText(
                JSONObject()
                    .put("lat", stampLat)
                    .put("lng", stampLng)
                    .put("capturedAt", System.currentTimeMillis())
                    .put("pollingUnitId", pollingUnitId)
                    .put("profile", profileLabel)
                    .toString()
            )
            publish()
        } catch (t: Throwable) {
            Log.e(TAG, "transmux failed for segment $seq; mp4 kept", t)
            serviceError = "Transmux ${mp4.name} failed. File kept."
        }
    }

    private suspend fun heartbeat() {
        val topic = telemetryTopic()
        while (isActive && live) {
            val vitals = try {
                readDeviceVitals(this@CameraBroadcastService)
            } catch (t: Throwable) {
                Log.e(TAG, "vitals read failed", t)
                lastVitals
            }
            lastVitals = vitals
            updateThermal(vitals)
            publishMqtt(topic, vitals)
            publish()
            updateNotification()
            delay(HEARTBEAT_MS)
        }
    }

    private fun updateThermal(vitals: DeviceVitals) {
        val battery = vitals.batteryTempC
        val zone = vitals.thermalZoneC
        val hot = (battery != null && battery >= 45f) || (zone != null && zone >= 70f)
        val cool = (battery == null || battery < 42f) && (zone == null || zone < 65f)
        cameraExecutor.execute {
            if (!thermalHold && hot) {
                thermalHold = true
                Log.w(TAG, "thermal hold battery=$battery zone=$zone")
                try {
                    activeRecording?.stop()
                } catch (t: Throwable) {
                    Log.e(TAG, "stop for thermal hold failed", t)
                }
                publish()
            } else if (thermalHold && cool) {
                thermalHold = false
                Log.i(TAG, "thermal resume")
                try {
                    openNextLocked()
                } catch (t: Throwable) {
                    Log.e(TAG, "resume after thermal hold failed", t)
                }
            }
        }
    }

    private fun connectMqtt() {
        if (!RelayConfig.configured(RelayConfig.iotEndpoint) || !RelayConfig.configured(RelayConfig.identityPoolId)) {
            _snapshot.value = _snapshot.value.copy(mqtt = "not configured")
            return
        }
        try {
            val region = try {
                Regions.fromName(RelayConfig.region)
            } catch (t: IllegalArgumentException) {
                Log.e(TAG, "bad IoT region", t)
                Regions.US_EAST_1
            }
            val credentials = CognitoCachingCredentialsProvider(
                applicationContext,
                RelayConfig.identityPoolId,
                region,
            )
            val clientId = mqttClientId(deviceId)
            val manager = AWSIotMqttManager(clientId, RelayConfig.iotEndpoint.trim())
            manager.setAutoReconnect(true)
            manager.keepAlive = 30
            manager.setMaxAutoReconnectAttempts(-1)
            manager.setOfflinePublishQueueEnabled(true)
            manager.setCleanSession(true)
            manager.connect(credentials) { status, throwable ->
                mqttConnected = status == AWSIotMqttClientStatusCallback.AWSIotMqttClientStatus.Connected
                if (throwable != null) Log.e(TAG, "mqtt status $status", throwable)
                _snapshot.value = _snapshot.value.copy(mqtt = status.name)
            }
            mqtt = manager
        } catch (t: Throwable) {
            Log.e(TAG, "mqtt connect failed", t)
            _snapshot.value = _snapshot.value.copy(mqtt = "error")
        }
    }

    private fun publishMqtt(topic: String, vitals: DeviceVitals) {
        val manager = mqtt ?: return
        if (!mqttConnected) return
        val latencies = uploader?.recentLatenciesMs?.value.orEmpty()
        val payload = JSONObject()
            .put("deviceId", deviceId)
            .put("batteryPct", vitals.batteryPercent)
            .put("batteryTempC", vitals.batteryTempC)
            .put("cpuTempC", vitals.thermalZoneC)
            .put("charging", vitals.charging)
            .put("latenciesMs", JSONArray(latencies))
            .put("queued", uploader?.queued?.value ?: 0)
            .put("acked", uploader?.acked?.value ?: 0)
            .put("thermalHold", thermalHold)
            .put("geoLocked", geoLocked)
            .put("pollingUnitId", pollingUnitId)
            .put("targetWardId", wardId)
            .put("profile", profileLabel)
            .put("sentAt", System.currentTimeMillis())
            .toString()
        try {
            manager.publishString(payload, topic, AWSIotMqttQos.QOS0)
        } catch (t: Throwable) {
            Log.e(TAG, "mqtt publish failed", t)
            _snapshot.value = _snapshot.value.copy(lastError = "Telemetry publish failed.")
        }
    }

    private fun telemetryTopic(): String {
        val safe = deviceId.replace("/", "_").take(180)
        return "${RelayConfig.TELEMETRY_TOPIC_PREFIX}/$safe/vitals"
    }

    private fun publish() {
        val upload = uploader
        _snapshot.value = BroadcastSnapshot(
            live = live && cameraReady,
            sequence = sequence.get(),
            queued = upload?.queued?.value ?: 0,
            held = upload?.heldCount?.value ?: 0,
            acked = upload?.acked?.value ?: 0,
            lastLatencyMs = upload?.lastLatencyMs?.value,
            lastError = upload?.lastError?.value ?: serviceError,
            batteryPercent = lastVitals.batteryPercent,
            batteryTempC = lastVitals.batteryTempC,
            thermalZoneC = lastVitals.thermalZoneC,
            thermalHold = thermalHold,
            geoLocked = geoLocked,
            pollingUnitId = pollingUnitId,
            wardId = wardId,
            mqtt = _snapshot.value.mqtt,
            profile = profileLabel,
            source = requestedSource.id,
            stampLat = stampLat,
            stampLng = stampLng,
            stampAt = System.currentTimeMillis(),
        )
    }

    private fun openSliceSession(directory: File): String {
        val marker = File(directory, "session.id")
        val existing = marker.takeIf { it.isFile }?.readText()?.trim().orEmpty()
        if (existing.isNotEmpty()) return existing
        val created = java.util.UUID.randomUUID().toString()
        marker.writeText(created)
        return created
    }

    private fun failCamera(message: String) {
        lastCameraFailureAt = System.currentTimeMillis()
        Log.e(TAG, message)
        live = false
        _snapshot.value = _snapshot.value.copy(live = false, lastError = message)
        updateNotification()
        stopIngest()
        stopSelf()
    }

    private fun stopIngest() {
        live = false
        cameraReady = false
        sliceJob?.cancel()
        heartbeatJob?.cancel()
        try {
            activeRecording?.stop()
        } catch (t: Throwable) {
            Log.w(TAG, "stop recording on shutdown", t)
        }
        activeRecording = null
        activeSeq = -1
        try {
            cameraProvider?.unbindAll()
        } catch (t: Throwable) {
            Log.w(TAG, "camera unbind failed", t)
        }
        cameraProvider = null
        videoCapture = null
        uploader?.stop()
        chunkDir?.let { File(it, "session.id").delete() }
        sliceSessionId = ""
        stopWardWatch()
        try {
            mqtt?.disconnect()
        } catch (t: Throwable) {
            Log.w(TAG, "mqtt disconnect failed", t)
        }
        mqtt = null
        mqttConnected = false
        releaseWakeLock()
        publish()
    }

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val power = getSystemService(POWER_SERVICE) as PowerManager
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "electionrelay:ingest").apply {
            setReferenceCounted(false)
            acquire(WINDOW_MS)
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (t: Throwable) {
            Log.w(TAG, "wakelock release failed", t)
        }
        wakeLock = null
    }

    private fun hasMicPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun hasLocationPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    @Suppress("MissingPermission")
    private fun startWardWatch() {
        if (!hasLocationPermission()) return
        val client = LocationServices.getFusedLocationProviderClient(this)
        fused = client
        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val fix = result.lastLocation ?: return
                applyFence(fix.latitude, fix.longitude)
            }
        }
        locationCallback = callback
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 5_000L)
            .setMinUpdateIntervalMillis(2_000L)
            .setWaitForAccurateLocation(false)
            .build()
        try {
            client.requestLocationUpdates(request, callback, Looper.getMainLooper())
            client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                .addOnSuccessListener { fix ->
                    if (fix != null) applyFence(fix.latitude, fix.longitude)
                }
                .addOnFailureListener { error -> Log.e(TAG, "current location failed", error) }
        } catch (t: SecurityException) {
            Log.e(TAG, "location updates denied", t)
            serviceError = "Location permission was withdrawn."
            publish()
        }
    }

    private fun stopWardWatch() {
        val callback = locationCallback
        if (callback != null) {
            try {
                fused?.removeLocationUpdates(callback)
            } catch (t: Throwable) {
                Log.w(TAG, "location updates not removed", t)
            }
        }
        locationCallback = null
        fused = null
    }

    private fun applyFence(latitude: Double, longitude: Double) {
        stampLat = latitude
        stampLng = longitude
        if (!gpsPicksUnit) {
            publish()
            updateNotification()
            return
        }
        val hit = WardFence.nearestInside(wardUnits, latitude, longitude)
        cameraExecutor.execute {
            if (!live) return@execute
            if (hit == null) {
                if (!geoLocked) {
                    geoLocked = true
                    Log.w(TAG, "outside ward $wardId")
                    try {
                        activeRecording?.stop()
                    } catch (t: Throwable) {
                        Log.e(TAG, "stop for ward lockout failed", t)
                    }
                }
            } else {
                val switched = pollingUnitId.isNotBlank() && pollingUnitId != hit.pollingUnitId
                pollingUnitId = hit.pollingUnitId
                uploader?.setPollingUnitId(hit.pollingUnitId)
                if (switched) Log.i(TAG, "polling unit now ${hit.pollingUnitId} at ${hit.distanceMeters.toInt()} m")
                if (geoLocked) {
                    geoLocked = false
                    Log.i(TAG, "inside ${hit.pollingUnitId}")
                    try {
                        openNextLocked()
                    } catch (t: Throwable) {
                        Log.e(TAG, "resume after ward entry failed", t)
                        serviceError = t.message
                    }
                }
            }
            publish()
            updateNotification()
        }
    }

    private fun createChannel() {
        val manager = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL_ID, "Election ingest", NotificationManager.IMPORTANCE_LOW)
        channel.setShowBadge(false)
        channel.description = "Ongoing 2-second camera ingest"
        manager.createNotificationChannel(channel)
    }

    private fun updateNotification() {
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIF_ID, buildNotification(notificationText()))
    }

    private fun notificationText(): String {
        val snap = _snapshot.value
        return when {
            geoLocked -> "Outside ward $wardId · broadcast locked"
            thermalHold -> "Thermal hold · uploads continue · queue ${snap.queued}"
            !snap.lastError.isNullOrBlank() && !snap.live -> snap.lastError
            else -> "${snap.profile.ifBlank { "Live" }} · seg ${snap.sequence} · disk ${snap.queued} · acked ${snap.acked}"
        }
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_status)
            .setContentTitle("Election Relay")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun seqOf(file: File): Long? =
        Regex("seg_(\\d+)").find(file.name)?.groupValues?.get(1)?.toLongOrNull()

    private suspend fun <T> ListenableFuture<T>.await(): T {
        if (isDone) {
            return try {
                get()
            } catch (t: Throwable) {
                throw (t.cause ?: t)
            }
        }
        val deferred = CompletableDeferred<T>()
        addListener(
            {
                try {
                    deferred.complete(get())
                } catch (t: Throwable) {
                    deferred.completeExceptionally(t.cause ?: t)
                }
            },
            ContextCompat.getMainExecutor(this@CameraBroadcastService),
        )
        return deferred.await()
    }

    companion object {
        const val ACTION_START = "gov.election.relay.action.START"
        const val ACTION_STOP = "gov.election.relay.action.STOP"
        const val EXTRA_QUALITY = "quality"
        const val EXTRA_SOURCE = "source"
        const val ACTION_SWITCH = "gov.election.relay.action.SWITCH"
        private const val TAG = "CameraBroadcast"
        private const val CHANNEL_ID = "election_ingest"
        private const val NOTIF_ID = 42
        private const val SLICE_MS = 2_000L
        private const val HEARTBEAT_MS = 10_000L
        private const val WINDOW_MS = 48L * 60L * 60L * 1000L
        private const val SD_BITRATE = 900_000
        private const val QHD_BITRATE = 1_140_000
        private const val HD_BITRATE = 1_600_000
        private const val FHD_BITRATE = 3_600_000

        private val _snapshot = MutableStateFlow(BroadcastSnapshot())
        val snapshot: StateFlow<BroadcastSnapshot> = _snapshot.asStateFlow()

        @Volatile
        private var lastCameraFailureAt = 0L

        private fun mqttClientId(deviceId: String): String {
            val cleaned = deviceId.replace(Regex("[^A-Za-z0-9]"), "").ifEmpty { "device" }
            return "relay$cleaned".take(128)
        }

        private fun chooseFps(ranges: List<Range<Int>>): Range<Int> {
            val atMost20 = ranges.filter { it.upper <= 20 && it.upper >= 15 }
            if (atMost20.isNotEmpty()) {
                return atMost20.maxBy { it.upper * 100 + it.lower }
            }
            val covers20 = ranges.filter { it.lower <= 20 && it.upper >= 20 && it.upper <= 24 }
            if (covers20.isNotEmpty()) return covers20.minBy { it.upper }
            return Range(20, 20)
        }
    }
}
