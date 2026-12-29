package gov.election.relay.ui.field

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import android.Manifest
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import androidx.compose.ui.platform.LocalContext
import gov.election.relay.RelayConfig
import gov.election.relay.data.auth.AuthFailure
import gov.election.relay.data.desk.DeskClient
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private val Amber = Color(0xFFE0A23A)
private val Panel = Color(0xFF181E19)
private val Paper = Color(0xFFE7EFE8)
private val Muted = Color(0xFF93A197)
private val Fault = Color(0xFFD45B4A)
private val Ink = Color(0xFF1A1408)

val INEC_PARTIES = listOf(
    "A" to "Accord",
    "AA" to "Action Alliance",
    "ADP" to "Action Democratic Party",
    "APP" to "Action Peoples Party",
    "AAC" to "African Action Congress",
    "ADC" to "African Democratic Congress",
    "APC" to "All Progressives Congress",
    "APGA" to "All Progressives Grand Alliance",
    "APM" to "Allied Peoples Movement",
    "BP" to "Boot Party",
    "DLA" to "Democratic Leadership Alliance",
    "LP" to "Labour Party",
    "NDP" to "National Democratic Party",
    "NRM" to "National Rescue Movement",
    "NNPP" to "New Nigeria Peoples Party",
    "NDC" to "Nigeria Democratic Congress",
    "PDP" to "Peoples Democratic Party",
    "PRP" to "Peoples Redemption Party",
    "SDP" to "Social Democratic Party",
    "YPP" to "Young Progressives Party",
    "YP" to "Youth Party",
    "ZLP" to "Zenith Labour Party",
)

@Composable
fun AccountDesk(client: DeskClient, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var note by remember { mutableStateOf("Loading the wallet…") }
    var fault by remember { mutableStateOf<String?>(null) }
    var amount by remember { mutableStateOf("1000") }
    var bankQuery by remember { mutableStateOf("") }
    var bankCode by remember { mutableStateOf("") }
    var account by remember { mutableStateOf("") }
    var banks by remember { mutableStateOf(emptyList<Pair<String, String>>()) }
    var myGroups by remember { mutableStateOf(emptyList<Pair<Int, String>>()) }
    var boardGroup by remember { mutableStateOf(0) }
    var notes by remember { mutableStateOf(emptyList<JSONObject>()) }
    var busy by remember { mutableStateOf(false) }
    var plan by remember { mutableStateOf("basic") }
    var secondZone by remember { mutableStateOf("south-west") }
    var discount by remember { mutableStateOf("") }
    var issued by remember { mutableStateOf("") }
    var codeStats by remember { mutableStateOf(emptyList<String>()) }
    var memberPlan by remember { mutableStateOf("") }
    val plans = listOf(
        "basic" to "Basic Activation · ₦3,000 · your LGA",
        "state" to "Next Level · ₦10,000 · your state",
        "zone" to "Elevated Unicorn · ₦25,000 · your geo-zone",
        "zones" to "People's Favorite · ₦50,000 · two geo-zones",
        "country" to "Tier 1 · ₦100,000 · whole country · 25% reseller code",
        "extra" to "Tier 1 Citizens Extra · ₦500,000 · priority support · 25% reseller code",
        "presidential" to "Presidential, PAs and Levels · ₦1,000,000 · highest priority support · 25% reseller code",
    )
    val zones = listOf(
        "north-west" to "North West",
        "north-east" to "North East",
        "north-central" to "North Central",
        "south-west" to "South West",
        "south-east" to "South East",
        "south-south" to "South South",
    )
    fun reload() {
        scope.launch {
            try {
                val home = client.call("home")
                val member = home.optJSONObject("member")
                val kobo = member?.optLong("wallet_kobo") ?: 0L
                val until = member?.optString("membership_until").orEmpty()
                val level = member?.optString("plan").orEmpty()
                memberPlan = level
                note = "Wallet ₦${kobo / 100}. ${if (level.isNotBlank() && until.isNotBlank()) "Membership $level until $until." else "No 2-year membership yet."}"
                if (level == "country" || level == "extra" || level == "presidential") {
                    val listed = client.call("my-codes").optJSONArray("codes") ?: JSONArray()
                    codeStats = buildList {
                        for (i in 0 until listed.length()) {
                            val row = listed.optJSONObject(i) ?: continue
                            val people = row.optInt("people")
                            add("${row.optString("code")} · $people subscribed · ₦${row.optInt("earned_kobo") / 100} credited · ${row.optString("status")}")
                        }
                    }
                } else {
                    codeStats = emptyList()
                }
                val listed = client.call("banks").optJSONArray("banks") ?: JSONArray()
                banks = buildList {
                    for (i in 0 until listed.length()) {
                        val row = listed.optJSONObject(i) ?: continue
                        add(row.optString("code") to row.optString("name"))
                    }
                }
                val groups = home.optJSONArray("userGroups") ?: JSONArray()
                myGroups = buildList {
                    for (i in 0 until groups.length()) {
                        val row = groups.optJSONObject(i) ?: continue
                        add(row.optInt("id") to row.optString("name"))
                    }
                }
                if (boardGroup == 0 && myGroups.isNotEmpty()) boardGroup = myGroups.first().first
                notes = client.rows("group-board")
            } catch (failure: AuthFailure) {
                fault = failure.message
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(Unit) { reload() }
    Column(
        modifier = Modifier.verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("Everyone is a broadcaster and a receiver. This screen is the wallet and the bank.", color = Muted)
        Text(note, color = Paper)
        fault?.let { Text(it, color = Fault) }
        OutlinedTextField(amount, { amount = it.filter { ch -> ch.isDigit() } }, label = { Text("Naira") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
        Text("Onboarding is a 2-year membership. Paying again replaces the level and adds two years.", color = Muted)
        plans.forEach { (id, label) ->
            Button(onClick = { plan = id }, modifier = Modifier.fillMaxWidth(), colors = if (plan == id) amber() else panel()) { Text(label) }
        }
        if (plan == "zones") {
            Text("People's Favorite needs your own zone plus one more. The server keeps your registered zone.", color = Muted)
            zones.forEach { (id, label) ->
                Button(onClick = { secondZone = id }, modifier = Modifier.fillMaxWidth(), colors = if (secondZone == id) amber() else panel()) { Text(label) }
            }
        }
        OutlinedTextField(discount, { discount = it.uppercase().filter { ch -> ch.isLetterOrDigit() }.take(12) }, label = { Text("Discount code, optional") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            busy = true
            scope.launch {
                try {
                    val body = JSONObject().put("purpose", "onboard").put("origin", origin()).put("plan", plan)
                    if (plan == "zones") body.put("zones", secondZone)
                    if (discount.isNotBlank()) body.put("code", discount)
                    val pay = client.call("pay", body)
                    note = "Open Paystack: ${pay.optString("url")}"
                } catch (failure: AuthFailure) {
                    fault = failure.message
                } finally { busy = false }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text("Pay this 2-year membership") }
        if (memberPlan == "country" || memberPlan == "extra" || memberPlan == "presidential") {
            Text("The platform sets aside 25%. Choose how much of that the buyer keeps. The rest is credited to your wallet.", color = Muted)
            OutlinedTextField(buyerShare, { buyerShare = it.filter { ch -> ch.isDigit() }.take(2) }, label = { Text("Buyer keeps, 0 to 25") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(issued, { issued = it.uppercase().filter { ch -> ch.isLetterOrDigit() }.take(12) }, label = { Text("New reseller code") }, modifier = Modifier.fillMaxWidth())
            Button(onClick = {
                scope.launch {
                    try {
                        val share = buyerShare.toIntOrNull()?.coerceIn(0, 25) ?: 25
                        val made = client.call("issue-code", JSONObject().put("code", issued).put("buyerPercent", share))
                        note = "Code ${made.optString("code")} is live. Buyer ${made.optInt("buyerPercent")}%. You ${made.optInt("ownerPercent")}%."
                        issued = ""
                        val listed = client.call("my-codes").optJSONArray("codes") ?: JSONArray()
                        codeStats = buildList {
                            for (i in 0 until listed.length()) {
                                val row = listed.optJSONObject(i) ?: continue
                                add("${row.optString("code")} · ${row.optInt("people")} subscribed · ₦${row.optInt("earned_kobo") / 100} credited · ${row.optString("status")}")
                            }
                        }
                    } catch (failure: AuthFailure) { fault = failure.message }
                }
            }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Issue code") }
            if (codeStats.isEmpty()) {
                Text("No one has subscribed with your codes yet.", color = Muted)
            } else {
                codeStats.forEach { Text(it, color = Paper) }
            }
        }
        Button(onClick = {
            scope.launch {
                try {
                    val pay = client.call("pay", JSONObject().put("purpose", "wallet").put("amountKobo", amount.toIntOrZero() * 100).put("origin", origin()))
                    note = "Open Paystack: ${pay.optString("url")}. Reference ${pay.optString("reference")}"
                } catch (failure: AuthFailure) {
                    fault = failure.message
                }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Top up wallet") }
        OutlinedTextField(bankQuery, { bankQuery = it }, label = { Text("Find a bank") }, modifier = Modifier.fillMaxWidth())
        banks.filter { it.second.contains(bankQuery, true) }.take(6).forEach { (code, name) ->
            Button(onClick = { bankCode = code; bankQuery = name }, modifier = Modifier.fillMaxWidth(), colors = if (bankCode == code) amber() else panel()) {
                Text("$name ($code)")
            }
        }
        OutlinedTextField(account, { if (it.length <= 10) account = it.filter { ch -> ch.isDigit() } }, label = { Text("Account number") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            scope.launch {
                try {
                    val found = client.call("resolve", JSONObject().put("bankCode", bankCode).put("accountNumber", account))
                    note = "Account name: ${found.optString("accountName")}"
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Check the account") }
        Button(onClick = {
            scope.launch {
                try {
                    val out = client.call("cashout", JSONObject().put("amountKobo", amount.toIntOrZero() * 100).put("bankCode", bankCode).put("accountNumber", account))
                    note = "Cash out ${out.optString("status")} to ${out.optString("accountName")}"
                    reload()
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, enabled = !busy, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text("Cash out") }
        Text("User groups. Create takes ₦3,000 from the wallet. Join takes ₦500 if the secret word is right.", color = Muted)
        var groupName by remember { mutableStateOf("") }
        var groupSecret by remember { mutableStateOf("") }
        OutlinedTextField(groupName, { groupName = it }, label = { Text("Group name") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(groupSecret, { groupSecret = it }, label = { Text("Secret word") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            scope.launch {
                try {
                    val check = client.call("group-name", JSONObject().put("name", groupName))
                    if (check.optBoolean("taken")) {
                        fault = "That name is already in use. Change the name."
                        return@launch
                    }
                    client.call("create-group", JSONObject().put("name", groupName).put("secret", groupSecret))
                    note = "Group created. ₦3,000 left the wallet."
                    reload()
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text("Create for ₦3,000") }
        Button(onClick = {
            scope.launch {
                try {
                    client.call("join-group", JSONObject().put("name", groupName).put("secret", groupSecret))
                    note = "Joined. ₦500 left the wallet."
                    reload()
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Join for ₦500") }
        Text("Text board. Any member of the selected group can post text only. ₦5. No video.", color = Muted)
        myGroups.forEach { (id, name) ->
            Button(onClick = { boardGroup = id }, modifier = Modifier.fillMaxWidth(), colors = if (boardGroup == id) amber() else panel()) { Text(name) }
        }
        var broadcastBody by remember { mutableStateOf("") }
        OutlinedTextField(broadcastBody, { broadcastBody = it }, label = { Text("Text only") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            scope.launch {
                try {
                    client.call("group-text", JSONObject().put("groupId", boardGroup).put("body", broadcastBody))
                    note = "Sent. ₦50 left the wallet. Only the creator can do this."
                    broadcastBody = ""
                    reload()
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text("Creator text for ₦50") }
        Button(onClick = {
            scope.launch {
                try {
                    client.call("group-note", JSONObject().put("groupId", boardGroup).put("body", broadcastBody))
                    note = "Posted. ₦5 left the wallet."
                    broadcastBody = ""
                    reload()
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Post on the text board for ₦5") }
        notes.forEach { row ->
            Text("${row.optString("name")} · ${row.optString("display_name")}", color = Paper)
            Text(row.optString("body"), color = Muted)
        }
        Text("Share a recording. The link asks people to download the app. It does not play the video.", color = Muted)
        var shareId by remember { mutableStateOf("") }
        var holdDays by remember { mutableStateOf(365) }
        var holdQuote by remember { mutableStateOf("") }
        val context = LocalContext.current
        OutlinedTextField(shareId, { shareId = it.filter { ch -> ch.isDigit() } }, label = { Text("Video id") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            scope.launch {
                try {
                    val shared = client.call("share-video", JSONObject().put("videoId", shareId.toIntOrZero()).put("origin", RelayConfig.deskUrl))
                    val url = shared.optString("url")
                    note = url
                    val send = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(android.content.Intent.EXTRA_TEXT, "Election video on Election Relay. Download the app to watch. $url")
                    }
                    context.startActivity(android.content.Intent.createChooser(send, "Share election video"))
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Share video") }
        Text("Extend the lock. Only the uploader, or someone who has watched this video, can pay. The price is the keep-longer multiplier times the upload. Staff set that multiplier on the website. The default is 3.", color = Muted)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(90 to "90 days", 180 to "180 days", 365 to "1 year").forEach { (days, label) ->
                Button(onClick = { holdDays = days; holdQuote = "" }, colors = if (holdDays == days) amber() else panel()) { Text(label) }
            }
        }
        Button(onClick = {
            scope.launch {
                try {
                    val quote = client.call("quote-hold", JSONObject().put("videoId", shareId.toIntOrZero()).put("days", holdDays))
                    val who = if (quote.optString("role") == "uploader") "Uploader" else "Viewer"
                    holdQuote = "$who hold until ${quote.optString("retainUntil")} costs ₦${quote.optLong("amountKobo") / 100}. That is ${quote.optInt("multiplier")}× the upload of ₦${quote.optLong("basisKobo") / 100}."
                    note = holdQuote
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Show the hold price") }
        if (holdQuote.isNotBlank()) Text(holdQuote, color = Paper)
        Button(onClick = {
            scope.launch {
                try {
                    val held = client.call("extend-hold", JSONObject().put("videoId", shareId.toIntOrZero()).put("days", holdDays))
                    note = "Held until ${held.optString("retainUntil")}. ₦${held.optLong("amountKobo") / 100} left the wallet."
                    holdQuote = note
                } catch (failure: AuthFailure) { fault = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), enabled = holdQuote.isNotBlank(), colors = amber()) { Text("Pay and extend the lock") }
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Back") }
    }
}

@Composable
fun SendDesk(client: DeskClient, pollingUnitId: String, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var mode by remember { mutableStateOf("bond") }
    var amount by remember { mutableStateOf("5000") }
    var lock by remember { mutableStateOf("2000") }
    var starts by remember { mutableStateOf("") }
    var ends by remember { mutableStateOf("") }
    var who by remember { mutableStateOf("public") }
    var groupQuery by remember { mutableStateOf("") }
    var hits by remember { mutableStateOf(emptyList<Pair<Int, String>>()) }
    var picked by remember { mutableStateOf(0) }
    var note by remember { mutableStateOf<String?>(null) }
    Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Send somebody", color = Paper)
        Text("Bond Contract locks a deposit to one person. Free Upload Credit spends a shared wallet at this unit. Ginger your Swagger is shared by whoever uploaded in the window, and comes back if nobody did.", color = Muted)
        listOf("bond" to "Bond Contract", "credit" to "Free Upload Credit", "ginger" to "Ginger your Swagger").forEach { (id, label) ->
            Button(onClick = { mode = id }, modifier = Modifier.fillMaxWidth(), colors = if (mode == id) amber() else panel()) { Text(label) }
        }
        OutlinedTextField(amount, { amount = it.filter { ch -> ch.isDigit() } }, label = { Text("Amount in naira") }, modifier = Modifier.fillMaxWidth())
        if (mode == "bond") OutlinedTextField(lock, { lock = it.filter { ch -> ch.isDigit() } }, label = { Text("Deposit the recorder must lock, in naira") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(starts, { starts = it }, label = { Text("Starts, 2026-02-16T08:00") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(ends, { ends = it }, label = { Text("Ends, 2026-02-16T16:00") }, modifier = Modifier.fillMaxWidth())
        Text("Polling unit $pollingUnitId", color = Muted)
        Text("Who can take this", color = Muted)
        Button(onClick = { who = "public"; picked = 0 }, modifier = Modifier.fillMaxWidth(), colors = if (who == "public") amber() else panel()) { Text("Public") }
        Button(onClick = { who = "group" }, modifier = Modifier.fillMaxWidth(), colors = if (who == "group") amber() else panel()) { Text("User Group") }
        if (who == "group") {
            OutlinedTextField(groupQuery, {
                groupQuery = it
                picked = 0
                scope.launch {
                    try {
                        val listed = client.rows("group-suggest", JSONObject().put("query", it.trim()))
                        hits = listed.take(6).map { row -> row.optInt("id") to row.optString("name") }
                    } catch (_: AuthFailure) { hits = emptyList() }
                }
            }, label = { Text("Type a user group") }, modifier = Modifier.fillMaxWidth())
            hits.forEach { (id, name) ->
                Button(onClick = { picked = id; groupQuery = name; hits = emptyList() }, modifier = Modifier.fillMaxWidth(), colors = if (picked == id) amber() else panel()) { Text(name) }
            }
            Text(if (picked > 0) "Selected. Only members of this group can take it." else "The six closest names stay here until you select one.", color = Muted)
        }
        note?.let { Text(it, color = Paper) }
        Button(onClick = {
            scope.launch {
                try {
                    val body = JSONObject()
                        .put("purpose", "sponsor")
                        .put("origin", origin())
                        .put("amountKobo", amount.toIntOrZero() * 100)
                        .put("pollingUnitId", pollingUnitId)
                        .put("mode", mode)
                        .put("lockKobo", if (mode == "bond") lock.toIntOrZero() * 100 else 0)
                        .put("startsAt", starts)
                        .put("endsAt", ends)
                    if (who == "group") {
                        if (picked <= 0) throw AuthFailure("Select a user group from the six names.")
                        body.put("groupId", picked)
                    }
                    val pay = client.call("pay", body)
                    note = "Open Paystack: ${pay.optString("url")}"
                } catch (failure: AuthFailure) { note = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text("Pay and post") }
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Back") }
    }
}

@Composable
fun ReceiveSearch(client: DeskClient) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var unit by remember { mutableStateOf("") }
    var from by remember { mutableStateOf("") }
    var to by remember { mutableStateOf("") }
    var quality by remember { mutableStateOf("") }
    var camera by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var rows by remember { mutableStateOf(emptyList<JSONObject>()) }
    Column(modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Receive search. Pick the polling unit, or use this location. Then a time window, a quality, and a camera.", color = Muted)
        OutlinedTextField(unit, { unit = it }, label = { Text("Polling unit") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                note = "Location permission is off."
                return@Button
            }
            LocationServices.getFusedLocationProviderClient(context)
                .getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                .addOnSuccessListener { fix ->
                    if (fix == null) {
                        note = "This location was not found."
                        return@addOnSuccessListener
                    }
                    scope.launch {
                        try {
                            val found = client.call("locate", JSONObject().put("lat", fix.latitude).put("lng", fix.longitude))
                            unit = found.optString("unit")
                            note = found.optString("note").ifBlank { unit }
                        } catch (failure: AuthFailure) { note = failure.message }
                    }
                }
        }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("This location") }
        OutlinedTextField(from, { from = it }, label = { Text("From, 2026-02-16T08:00") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(to, { to = it }, label = { Text("To, 2026-02-16T16:00") }, modifier = Modifier.fillMaxWidth())
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("" to "Any", "480" to "480p", "540" to "540p", "720" to "720p", "1080" to "1080p").forEach { (id, label) ->
                Button(onClick = { quality = id }, colors = if (quality == id) amber() else panel()) { Text(label) }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("" to "Every camera", "rear" to "Rear", "front" to "Front", "body" to "Body", "drone" to "Drone").forEach { (id, label) ->
                Button(onClick = { camera = id }, colors = if (camera == id) amber() else panel()) { Text(label) }
            }
        }
        Button(onClick = {
            scope.launch {
                try {
                    val body = JSONObject().put("pollingUnitId", unit.trim())
                    if (from.isNotBlank()) body.put("startsAt", from.trim())
                    if (to.isNotBlank()) body.put("endsAt", to.trim())
                    if (quality.isNotBlank()) body.put("quality", quality)
                    if (camera.isNotBlank()) body.put("camera", camera)
                    val result = client.call("search-videos", body)
                    val array = result.optJSONArray("videos") ?: JSONArray()
                    rows = buildList {
                        for (index in 0 until array.length()) array.optJSONObject(index)?.let { add(it) }
                    }
                    note = if (rows.isEmpty()) "No recordings in this window." else "${rows.size} recordings."
                } catch (failure: AuthFailure) { note = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text("Search") }
        if (note.isNotBlank()) Text(note, color = Paper)
        rows.forEach { video ->
            Text("${video.optString("display_name").ifBlank { "Camera" }} · ${video.optString("camera_id")} · ${video.optString("quality")}p · ${video.optString("status")}", color = Paper)
            Text("${video.optString("started_at")} · ${video.optDouble("lat")}, ${video.optDouble("lng")}", color = Muted)
            Text("Held until ${video.optString("retain_until")}. Video ${video.optInt("id")}.", color = Muted)
            Button(onClick = {
                scope.launch {
                    try {
                        val shared = client.call("share-video", JSONObject().put("videoId", video.optInt("id")).put("origin", RelayConfig.deskUrl))
                        val url = shared.optString("url")
                        note = url
                        val send = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(android.content.Intent.EXTRA_TEXT, "Election video on Election Relay. Download the app to watch. $url")
                        }
                        context.startActivity(android.content.Intent.createChooser(send, "Share election video"))
                    } catch (failure: AuthFailure) { note = failure.message }
                }
            }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Share this result") }
        }
    }
}

@Composable
fun JobsDesk(client: DeskClient, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf(emptyList<JSONObject>()) }
    var mode by remember { mutableStateOf("") }
    var note by remember { mutableStateOf<String?>(null) }
    Column(modifier = Modifier.verticalScroll(rememberScrollState()).heightIn(min = 200.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Grab a job. A bond is locked with a deposit. The other two are subscribe, and they cost nothing to join.", color = Muted)
        listOf("" to "All", "bond" to "Bond", "credit" to "Free upload", "ginger" to "Ginger").forEach { (id, label) ->
            Button(onClick = { mode = id }, modifier = Modifier.fillMaxWidth(), colors = if (mode == id) amber() else panel()) { Text(label) }
        }
        Button(onClick = {
            scope.launch {
                try {
                    val raw = client.rows("jobs", JSONObject().put("mode", mode))
                    rows = raw
                    note = if (raw.isEmpty()) "No sponsorship is open in your ward." else "${raw.size} open."
                } catch (failure: AuthFailure) { note = failure.message }
            }
        }, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text("Load jobs") }
        note?.let { Text(it, color = Paper) }
        rows.forEach { row ->
            val id = row.optInt("id")
            val kind = row.optString("mode")
            val reserved = row.optString("group_name")
            Text("#$id ${row.optString("polling_unit_id")} $kind ₦${row.optLong("amount_kobo") / 100} ${if (reserved.isBlank()) "Public" else "Reserved for $reserved"}", color = Paper)
            if (kind == "bond" || kind == "locked") {
                Button(onClick = {
                    scope.launch {
                        try {
                            client.call("lock", JSONObject().put("sponsorshipId", id))
                            note = "Bond $id is locked to this account."
                        } catch (failure: AuthFailure) { note = failure.message }
                    }
                }, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Lock bond $id") }
            } else {
                Button(onClick = {
                    scope.launch {
                        try {
                            client.call("subscribe", JSONObject().put("sponsorshipId", id))
                            note = "Subscribed to $id."
                        } catch (failure: AuthFailure) { note = failure.message }
                    }
                }, enabled = !row.optBoolean("subscribed"), modifier = Modifier.fillMaxWidth(), colors = panel()) { Text(if (row.optBoolean("subscribed")) "Already subscribed" else "Subscribe") }
            }
        }
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth(), colors = panel()) { Text("Back") }
    }
}

private fun origin(): String {
    val base = gov.election.relay.RelayConfig.deskUrl.trimEnd('/')
    return if (base.startsWith("https://")) base else "https://election.relay.invalid"
}

private fun String.toIntOrZero() = toIntOrNull() ?: 0

@Composable
private fun RowButtons(vararg actions: Pair<String, () -> Unit>) {
    actions.forEach { (label, action) ->
        Button(onClick = action, modifier = Modifier.fillMaxWidth(), colors = amber()) { Text(label) }
    }
}

private fun amber() = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Ink)
private fun panel() = ButtonDefaults.buttonColors(containerColor = Panel, contentColor = Paper)
