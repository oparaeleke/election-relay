package gov.election.relay

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import gov.election.relay.data.auth.AccountStart
import gov.election.relay.data.auth.AuthFailure
import gov.election.relay.data.auth.DeviceRole
import gov.election.relay.ui.broadcaster.CameraBroadcastService
import gov.election.relay.ui.broadcaster.CameraSource
import gov.election.relay.ui.broadcaster.CameraSources
import gov.election.relay.ui.viewer.GlobalViewerScreen
import gov.election.relay.data.desk.DeskClient
import gov.election.relay.ui.field.AccountDesk
import gov.election.relay.ui.field.ReceiveSearch
import gov.election.relay.ui.field.INEC_PARTIES
import gov.election.relay.ui.field.JobsDesk
import gov.election.relay.ui.field.SendDesk
import gov.election.relay.ui.signup.JurisdictionPicker
import gov.election.relay.ui.signup.SignupViewModel
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

class MainActivity : ComponentActivity() {
    private var pendingGoLive: (() -> Unit)? = null
    private var chosenQuality = "480"
    private var chosenSource = "rear"

    private val permissions = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { granted ->
        val camera = granted[Manifest.permission.CAMERA] == true
        val location = granted[Manifest.permission.ACCESS_FINE_LOCATION] == true
        if (camera && location) pendingGoLive?.invoke() else Log.e(TAG, "camera or location permission denied")
        pendingGoLive = null
    }

    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = RelayColors) {
                RelayRoot(
                    onGoLive = { quality, source -> launchIngest(quality, source) },
                    onStopLive = { stopIngest() },
                    onSwitchSource = { source -> switchSource(source) },
                    onBatteryExemption = { requestUnrestrictedBattery() },
                )
            }
        }
    }

    private fun launchIngest(quality: String, source: String) {
        chosenQuality = quality
        chosenSource = source
        val needs = mutableListOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) needs.add(Manifest.permission.POST_NOTIFICATIONS)
        needs.add(Manifest.permission.ACCESS_FINE_LOCATION)
        needs.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        val missing = needs.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            startIngestService()
        } else {
            pendingGoLive = { startIngestService() }
            permissions.launch(missing.toTypedArray())
        }
    }

    private fun startIngestService() {
        val intent = Intent(this, CameraBroadcastService::class.java)
            .setAction(CameraBroadcastService.ACTION_START)
            .putExtra(CameraBroadcastService.EXTRA_QUALITY, chosenQuality)
            .putExtra(CameraBroadcastService.EXTRA_SOURCE, chosenSource)
        ContextCompat.startForegroundService(this, intent)
    }

    private fun switchSource(source: String) {
        val intent = Intent(this, CameraBroadcastService::class.java)
            .setAction(CameraBroadcastService.ACTION_SWITCH)
            .putExtra(CameraBroadcastService.EXTRA_SOURCE, source)
        startService(intent)
    }

    private fun stopIngest() {
        val intent = Intent(this, CameraBroadcastService::class.java).setAction(CameraBroadcastService.ACTION_STOP)
        startService(intent)
    }

    private fun requestUnrestrictedBattery() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:$packageName")
        }
        try {
            startActivity(intent)
        } catch (t: Throwable) {
            Log.e(TAG, "battery exemption intent failed", t)
        }
    }

    private companion object {
        const val TAG = "MainActivity"
    }
}

private val Ink = Color(0xFF101410)
private val Panel = Color(0xFF181E19)
private val Amber = Color(0xFFE0A23A)
private val Paper = Color(0xFFE7EFE8)
private val Muted = Color(0xFF93A197)
private val Fault = Color(0xFFD45B4A)

private val RelayColors = darkColorScheme(
    primary = Amber,
    onPrimary = Color(0xFF1A1408),
    background = Ink,
    onBackground = Paper,
    surface = Panel,
    onSurface = Paper,
    error = Fault,
    onError = Paper,
)

private enum class Desk { Choose, SignIn, Code, Frame, Live, Watch, Monitor, Account, Send, Jobs }

private enum class CodePhase { ConfirmEmail, Auth }

@Composable
private fun RelayRoot(
    onGoLive: (String, String) -> Unit,
    onStopLive: () -> Unit,
    onSwitchSource: (String) -> Unit,
    onBatteryExemption: () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as ElectionRelayApp
    var desk by remember { mutableStateOf(Desk.Choose) }
    var gate by remember { mutableStateOf("sign-in") }
    var role by remember { mutableStateOf(DeviceRole.BROADCAST) }
    var phase by remember { mutableStateOf(CodePhase.Auth) }
    var identifier by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var declareParty by remember { mutableStateOf(false) }
    var partyCode by remember { mutableStateOf("") }
    var partyAgent by remember { mutableStateOf(false) }
    var areaKind by remember { mutableStateOf("city") }
    var homeUnit by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var hint by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val handedOff = remember { AtomicBoolean(false) }
    val scope = rememberCoroutineScope()
    val signup: SignupViewModel = viewModel()
    val snapshot by CameraBroadcastService.snapshot.collectAsStateWithLifecycle()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Ink)
            .padding(16.dp),
    ) {
        Text("FIELD KIT", color = Amber, style = MaterialTheme.typography.labelMedium)
        Text("Election Relay", color = Paper, style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(12.dp))
        error?.let {
            Text(it, color = Fault, style = MaterialTheme.typography.bodyMedium)
            Spacer(Modifier.height(8.dp))
        }
        when (desk) {
            Desk.Choose -> ChooseDesk(
                onBroadcast = {
                    role = DeviceRole.BROADCAST
                    desk = if (app.auth.isDeviceBound(DeviceRole.BROADCAST)) Desk.Frame else Desk.SignIn
                },
                onReceive = {
                    role = DeviceRole.RECEIVE
                    desk = if (app.auth.isDeviceBound(DeviceRole.RECEIVE)) Desk.Watch else Desk.SignIn
                },
                onMonitor = { desk = Desk.Monitor },
                onAccount = { desk = if (app.auth.signedInSubject() == null) Desk.SignIn else Desk.Account },
                onSend = { desk = if (app.auth.signedInSubject() == null) Desk.SignIn else Desk.Send },
                onJobs = { desk = if (app.auth.signedInSubject() == null) Desk.SignIn else Desk.Jobs },
            )
            Desk.SignIn -> Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(onClick = { gate = "sign-in" }, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = if (gate != "register") Amber else Panel, contentColor = if (gate != "register") Color(0xFF1A1408) else Paper)) { Text("Sign in") }
                    Button(onClick = { gate = "register" }, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = if (gate == "register") Amber else Panel, contentColor = if (gate == "register") Color(0xFF1A1408) else Paper)) { Text("Register") }
                }
                if (gate == "forgot") {
                    Text("Forgot your password?", color = Paper, style = MaterialTheme.typography.headlineSmall)
                    Text("This phone signs in with a code, not a saved password. A new code is sent to the email.", color = Muted)
                    OutlinedTextField(identifier, { identifier = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    Button(
                        onClick = {
                            busy = true
                            error = null
                            scope.launch {
                                try {
                                    hint = app.auth.beginPasswordless(identifier).deliveryHint
                                    phase = CodePhase.Auth
                                    desk = Desk.Code
                                } catch (failure: AuthFailure) {
                                    error = failure.message
                                } finally {
                                    busy = false
                                }
                            }
                        },
                        enabled = !busy && identifier.contains("@"),
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1408)),
                    ) { Text(if (busy) "Sending" else "Send a new sign-in code") }
                } else if (gate == "sign-in") {
                    Text("Sign in", color = Paper, style = MaterialTheme.typography.headlineSmall)
                    Text("Use the email on the account. The party question is only on Register.", color = Muted)
                    if (!app.auth.isDeviceBound(role)) {
                        Text("This phone is not registered yet. Pick the unit, then sign in.", color = Muted)
                        JurisdictionPicker(signup)
                    }
                    OutlinedTextField(identifier, { identifier = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    Button(
                        onClick = {
                            busy = true
                            error = null
                            scope.launch {
                                try {
                                    hint = app.auth.beginPasswordless(identifier).deliveryHint
                                    phase = CodePhase.Auth
                                    desk = Desk.Code
                                } catch (failure: AuthFailure) {
                                    error = failure.message
                                } finally {
                                    busy = false
                                }
                            }
                        },
                        enabled = !busy && identifier.contains("@") && (app.auth.isDeviceBound(role) || (signup.ready && !signup.geocoding)),
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1408)),
                    ) { Text(if (busy) "Sending" else "Sign in with a code") }
                    Button(onClick = { gate = "forgot"; error = null }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Amber)) { Text("Forgot your password?") }
                } else {
                    Text("Create an account", color = Paper, style = MaterialTheme.typography.headlineSmall)
                    Text("REGISTRATION", color = Amber, style = MaterialTheme.typography.labelMedium)
                    Text("The name, unit, and party question are under this title.", color = Muted)
                    JurisdictionPicker(signup)
                    OutlinedTextField(displayName, { displayName = it }, label = { Text("Name") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(identifier, { identifier = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    Text("Do you want to indicate your party affiliation?", color = Paper)
                    Button(onClick = { declareParty = true }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = if (declareParty) Amber else Panel, contentColor = if (declareParty) Color(0xFF1A1408) else Paper)) { Text("Yes") }
                    Button(onClick = { declareParty = false; partyCode = ""; partyAgent = false }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = if (!declareParty) Amber else Panel, contentColor = if (!declareParty) Color(0xFF1A1408) else Paper)) { Text("No") }
                    if (declareParty) {
                        INEC_PARTIES.forEach { (code, name) ->
                            Button(onClick = { partyCode = code }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = if (partyCode == code) Amber else Panel, contentColor = if (partyCode == code) Color(0xFF1A1408) else Paper)) { Text("$code · $name") }
                        }
                        Text("Are you a party Agent on ground?", color = Paper)
                        Button(onClick = { partyAgent = true }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = if (partyAgent) Amber else Panel, contentColor = if (partyAgent) Color(0xFF1A1408) else Paper)) { Text("Yes") }
                        Button(onClick = { partyAgent = false }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = if (!partyAgent) Amber else Panel, contentColor = if (!partyAgent) Color(0xFF1A1408) else Paper)) { Text("No") }
                    }
                    Text("Where the unit sits", color = Paper)
                    Button(onClick = { areaKind = "city" }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = if (areaKind == "city") Amber else Panel, contentColor = Paper)) { Text("Big city") }
                    Button(onClick = { areaKind = "remote" }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = if (areaKind == "remote") Amber else Panel, contentColor = Paper)) { Text("Remote") }
                    Button(
                        onClick = {
                            busy = true
                            error = null
                            scope.launch {
                                try {
                                    when (val started = app.auth.createUser(identifier, role)) {
                                        is AccountStart.ConfirmationRequired -> {
                                            hint = started.hint
                                            phase = CodePhase.ConfirmEmail
                                            desk = Desk.Code
                                        }
                                        is AccountStart.SignInCodeRequired -> {
                                            hint = started.hint
                                            phase = CodePhase.Auth
                                            desk = Desk.Code
                                        }
                                    }
                                } catch (failure: AuthFailure) {
                                    error = failure.message
                                } finally {
                                    busy = false
                                }
                            }
                        },
                        enabled = !busy && signup.ready && !signup.geocoding && displayName.trim().length >= 2 && (!declareParty || partyCode.isNotEmpty()),
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1408)),
                    ) { Text(if (busy) "Creating" else "Create account") }
                }
                TextButtonBack { desk = Desk.Choose }
            }
            Desk.Code -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(hint, color = Paper)
                OutlinedTextField(
                    value = code,
                    onValueChange = { if (it.length <= 6) code = it.filter { ch -> ch.isDigit() } },
                    label = { Text(if (phase == CodePhase.ConfirmEmail) "Email code" else "Sign-in code") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
                Button(
                    onClick = {
                        busy = true
                        error = null
                        scope.launch {
                            try {
                                if (phase == CodePhase.ConfirmEmail) {
                                    hint = app.auth.confirmEmail(code).hint
                                    code = ""
                                    phase = CodePhase.Auth
                                } else {
                                    if (app.auth.signedInSubject() == null) {
                                        app.auth.verifyOtp(code)
                                    }
                                    if (gate != "register" && app.auth.isDeviceBound(role)) {
                                        desk = if (role == DeviceRole.BROADCAST) Desk.Frame else Desk.Watch
                                        return@launch
                                    }
                                    val assigned = signup.unit
                                    val latitude = assigned?.latitude
                                    val longitude = assigned?.longitude
                                    val ward = assigned?.wardId
                                    if (assigned == null || latitude == null || longitude == null || ward.isNullOrBlank() ||
                                        (latitude == 0.0 && longitude == 0.0)
                                    ) {
                                        throw AuthFailure("Select a polling unit and wait for its coordinates.")
                                    }
                                    app.auth.registerDevice(role, ward, assigned.puCode, latitude, longitude)
                                    homeUnit = assigned.puCode
                                    DeskClient(app.auth::validIdToken).call(
                                        "profile",
                                        org.json.JSONObject()
                                            .put("displayName", displayName.trim())
                                            .put("email", identifier.trim())
                                            .put("wardId", ward)
                                            .put("pollingUnitId", assigned.puCode)
                                            .put("areaKind", areaKind)
                                            .put("partyCode", if (declareParty) partyCode else "")
                                            .put("partyAgent", declareParty && partyAgent),
                                    )
                                    desk = if (role == DeviceRole.BROADCAST) Desk.Frame else Desk.Watch
                                }
                            } catch (failure: AuthFailure) {
                                error = failure.message
                            } finally {
                                busy = false
                            }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1408)),
                ) {
                    Text(
                        when {
                            busy -> "Working"
                            phase == CodePhase.ConfirmEmail -> "Confirm email"
                            app.auth.signedInSubject() != null -> "Register this phone"
                            else -> "Verify and register"
                        },
                    )
                }
                TextButtonBack { desk = Desk.SignIn }
            }
            Desk.Frame -> FrameDesk(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                handedOff = handedOff,
                onLive = { quality, source ->
                    if (app.auth.isDeviceBound(DeviceRole.BROADCAST)) {
                        handedOff.set(true)
                        onGoLive(quality, source)
                        desk = Desk.Live
                    } else {
                        error = "This phone is not on the device registry."
                    }
                },
                onBattery = onBatteryExemption,
                onBack = { desk = Desk.Choose },
            )
            Desk.Live -> LiveDesk(
                onStop = {
                    onStopLive()
                    desk = Desk.Choose
                },
                onSwitch = onSwitchSource,
                snapshot = snapshot,
            )
            Desk.Watch -> Column(modifier = Modifier.weight(1f).fillMaxWidth()) {
                TextButtonBack { desk = Desk.Choose }
                ReceiveSearch(remember { DeskClient(app.auth::validIdToken) })
                GlobalViewerScreen(
                    deviceId = remember { app.auth.hardwareBackedDeviceId() },
                    modifier = Modifier.fillMaxSize(),
                )
            }
            Desk.Monitor -> Column(modifier = Modifier.weight(1f).fillMaxWidth()) {
                TextButtonBack { desk = Desk.Choose }
                GlobalViewerScreen(
                    deviceId = remember { app.auth.hardwareBackedDeviceId() },
                    modifier = Modifier.fillMaxSize(),
                )
            }
            Desk.Account -> AccountDesk(remember { DeskClient(app.auth::validIdToken) }) { desk = Desk.Choose }
            Desk.Send -> SendDesk(remember { DeskClient(app.auth::validIdToken) }, homeUnit.ifBlank { signup.unit?.puCode.orEmpty() }) { desk = Desk.Choose }
            Desk.Jobs -> JobsDesk(remember { DeskClient(app.auth::validIdToken) }) { desk = Desk.Choose }
        }
    }
}

@Composable
private fun ChooseDesk(
    onBroadcast: () -> Unit,
    onReceive: () -> Unit,
    onMonitor: () -> Unit,
    onAccount: () -> Unit,
    onSend: () -> Unit,
    onJobs: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            "This account can film and watch. Broadcast, receive, and the global viewer are what this phone is doing now. Party, bank, wallet, and sponsorships are on the same desk as the website.",
            color = Muted,
        )
        Button(
            onClick = onBroadcast,
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1408)),
        ) { Text("Broadcast mode") }
        Button(
            onClick = onReceive,
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Paper),
        ) { Text("Receiver mode") }
        Button(
            onClick = onMonitor,
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Paper),
        ) { Text("Global viewer") }
        Button(onClick = onAccount, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Paper)) { Text("Account and wallet") }
        Button(onClick = onSend, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Paper)) { Text("Send somebody") }
        Button(onClick = onJobs, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Paper)) { Text("Grab a job") }
    }
}

@Composable
private fun FrameDesk(
    modifier: Modifier = Modifier,
    handedOff: AtomicBoolean,
    onLive: (String, String) -> Unit,
    onBattery: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val activity = context as ComponentActivity
    var quality by remember { mutableStateOf("480") }
    var source by remember { mutableStateOf("rear") }
    var cameraError by remember { mutableStateOf<String?>(null) }
    val providerRef = remember { AtomicReference<ProcessCameraProvider?>(null) }
    val previewView = remember {
        PreviewView(context).apply {
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
    }
    DisposableEffect(source) {
        val future = ProcessCameraProvider.getInstance(context)
        val executor = ContextCompat.getMainExecutor(context)
        var provider: ProcessCameraProvider? = null
        future.addListener(
            {
                try {
                    provider = future.get()
                    providerRef.set(provider)
                    val ready = provider ?: return@addListener
                    val preview = androidx.camera.core.Preview.Builder().build().also {
                        it.setSurfaceProvider(previewView.surfaceProvider)
                    }
                    val selector = CameraSources.selector(ready, CameraSource.fromId(source))
                    if (selector == null) {
                        cameraError = CameraSources.missingMessage(CameraSource.fromId(source))
                        return@addListener
                    }
                    cameraError = null
                    ready.unbindAll()
                    ready.bindToLifecycle(activity, selector, preview)
                } catch (t: Throwable) {
                    Log.e("FrameDesk", "pre-roll failed", t)
                    cameraError = t.message
                }
            },
            executor,
        )
        onDispose {
            if (!handedOff.get()) {
                try {
                    (providerRef.get() ?: provider)?.unbindAll()
                } catch (t: Throwable) {
                    Log.w("FrameDesk", "pre-roll release failed", t)
                }
            }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = modifier.fillMaxSize()) {
        Text("Frame the shot. Going live releases this preview and the service owns the camera.", color = Muted)
        AndroidView(factory = { previewView }, modifier = Modifier.fillMaxWidth().weight(1f).background(Color.Black))
        cameraError?.let { Text(it, color = Fault) }
        Text("Camera", color = Muted)
        listOf("rear" to "Rear", "front" to "Front", "body" to "Body camera", "drone" to "Drone").forEach { (id, label) ->
            Button(
                onClick = { source = id },
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (source == id) Amber else Panel,
                    contentColor = if (source == id) Color(0xFF1A1408) else Paper,
                ),
            ) { Text(label) }
        }
        Text("Video quality", color = Muted)
        listOf("480", "540", "720", "1080").forEach { option ->
            Button(
                onClick = { quality = option },
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (quality == option) Amber else Panel,
                    contentColor = if (quality == option) Color(0xFF1A1408) else Paper,
                ),
            ) { Text("${option}p") }
        }
        Button(
            onClick = {
                handedOff.set(true)
                try {
                    providerRef.get()?.unbindAll()
                } catch (t: Throwable) {
                    Log.w("FrameDesk", "pre-roll handoff failed", t)
                }
                onLive(quality, source)
            },
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Color(0xFF1A1408)),
        ) { Text("Go live") }
        Button(onClick = onBattery, modifier = Modifier.fillMaxWidth()) {
            Text("Allow unrestricted battery")
        }
        TextButtonBack(onBack)
    }
}

@Composable
private fun LiveDesk(
    snapshot: gov.election.relay.ui.broadcaster.BroadcastSnapshot,
    onStop: () -> Unit,
    onSwitch: (String) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(if (snapshot.live) "Ingest is live" else "Service starting", color = Amber)
        if (snapshot.geoLocked) {
            Text("LOCKED", color = Fault, style = MaterialTheme.typography.headlineMedium)
            Text(
                "GPS finds the polling unit. Broadcast is held until the phone is within 200 m of one in ward ${snapshot.wardId.ifBlank { "—" }}.",
                color = Paper,
            )
        } else {
            Text("Polling unit ${snapshot.pollingUnitId.ifBlank { "—" }}", color = Paper)
            Text("Ward ${snapshot.wardId.ifBlank { "—" }}", color = Paper)
        }
        Text("Source ${snapshot.source.ifBlank { "rear" }} · Profile ${snapshot.profile.ifBlank { "—" }}", color = Paper)
        listOf("rear" to "Rear", "front" to "Front", "body" to "Body camera", "drone" to "Drone").forEach { (id, label) ->
            Button(
                onClick = { onSwitch(id) },
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (snapshot.source == id) Amber else Panel,
                    contentColor = if (snapshot.source == id) Color(0xFF1A1408) else Paper,
                ),
            ) { Text(label) }
        }
        Text(
            "Stamp ${"%.5f".format(snapshot.stampLat)}, ${"%.5f".format(snapshot.stampLng)} · ${snapshot.stampAt}",
            color = Amber,
        )
        Text("Segment ${snapshot.sequence}", color = Paper)
        Text("On disk ${snapshot.queued} · held ${snapshot.held} · acked ${snapshot.acked}", color = Paper)
        Text("Last S3 write ${snapshot.lastLatencyMs?.let { "${it} ms" } ?: "—"}", color = Paper)
        Text("Battery ${snapshot.batteryPercent}% · ${snapshot.batteryTempC ?: "—"}°C", color = Paper)
        Text("Thermal zone ${snapshot.thermalZoneC ?: "—"}°C · hold ${snapshot.thermalHold}", color = Paper)
        Text("MQTT ${snapshot.mqtt}", color = Paper)
        snapshot.lastError?.let { Text(it, color = Fault) }
        Text("Screen can sleep. The foreground service keeps the 2-second slicer running.", color = Muted)
        Button(
            onClick = onStop,
            modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(containerColor = Fault, contentColor = Paper),
        ) { Text("Stop ingest") }
    }
}

@Composable
private fun TextButtonBack(onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        colors = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Paper),
    ) { Text("Back") }
}
