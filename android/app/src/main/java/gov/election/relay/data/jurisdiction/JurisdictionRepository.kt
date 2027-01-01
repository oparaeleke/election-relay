package gov.election.relay.data.jurisdiction

import android.content.Context
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import gov.election.relay.RelayConfig
import gov.election.relay.data.network.SatelliteHttp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromStream
import okhttp3.Request
import java.io.IOException
import java.io.InputStream

data class StateFetch(
    val loading: Boolean = false,
    val cachedCode: String = "",
    val written: Int = 0,
    val error: String? = null,
)

@Serializable
private data class StateIndexEntry(
    val code: String,
    val name: String,
)

/**
 * Assets hold only the state index. Choosing a state downloads that one shard
 * from the CDN and commits it in a single Room transaction. A dropped stream
 * throws, the transaction rolls back, and the in-memory buffers are dropped.
 */
class JurisdictionRepository(
    context: Context,
    private val scope: CoroutineScope,
) {
    private val appContext = context.applicationContext
    private val database = JurisdictionDatabase.get(appContext)
    private val dao = database.jurisdiction()
    private val prefs by lazy { openPrefs() }
    private val json = Json { ignoreUnknownKeys = true }
    private val gate = Mutex()
    private val _index = MutableStateFlow<List<NamedCode>>(emptyList())
    val index: StateFlow<List<NamedCode>> = _index.asStateFlow()
    private val _fetch = MutableStateFlow(StateFetch())
    val fetch: StateFlow<StateFetch> = _fetch.asStateFlow()

    @Volatile
    private var requestedCode: String = ""

    fun loadIndex() {
        scope.launch {
            try {
                val text = appContext.assets.open("$ASSET_DIR/$INDEX_FILE").bufferedReader().use { it.readText() }
                val rows = json.decodeFromString<List<StateIndexEntry>>(text)
                _index.value = rows.map { NamedCode(JurisdictionIndex.pad(it.code, 2), it.name.trim()) }
                    .filter { it.code.isNotBlank() && it.name.isNotBlank() }
            } catch (t: Throwable) {
                Log.e(TAG, "state index failed", t)
                _fetch.value = StateFetch(error = "The state index could not be read.")
            }
        }
    }

    fun isStatePersisted(code: String): Boolean {
        val padded = JurisdictionIndex.pad(code, 2)
        return try {
            isCached(padded) && dao.countLgas(padded) > 0
        } catch (t: Throwable) {
            Log.e(TAG, "state presence check failed for $padded", t)
            false
        }
    }

    fun requestState(code: String) {
        val padded = JurisdictionIndex.pad(code, 2)
        requestedCode = padded
        scope.launch {
            gate.withLock {
                val active = requestedCode
                if (active != padded) return@withLock
                try {
                    if (isCached(active) && dao.countLgas(active) > 0) {
                        _fetch.value = StateFetch(cachedCode = active, written = dao.countPollingUnitsFor("$active/%"))
                        return@withLock
                    }
                    _fetch.value = StateFetch(loading = true)
                    val written = download(active)
                    if (!prefs.edit().putBoolean(cacheKey(active), true).commit()) {
                        throw IllegalStateException("Could not store ${cacheKey(active)}.")
                    }
                    if (requestedCode == active) {
                        _fetch.value = StateFetch(cachedCode = active, written = written)
                    }
                    Log.i(TAG, "cached state $active ($written polling units)")
                } catch (t: Throwable) {
                    Log.e(TAG, "state $active download failed", t)
                    if (requestedCode == active) {
                        _fetch.value = StateFetch(error = "State $active did not finish. Nothing new was saved.")
                    }
                }
            }
        }
    }

    fun getStates(): Flow<List<StateEntity>> = dao.getStates()

    fun getLgasForState(stateCode: String): Flow<List<LgaEntity>> = dao.getLgasForState(stateCode)

    fun getWardsForLga(lgaCode: String): Flow<List<WardEntity>> = dao.getWardsForLga(lgaCode)

    fun getPollingUnitsForWard(wardId: String): Flow<List<PollingUnitEntity>> = dao.getPollingUnitsForWard(wardId)

    fun pollingUnitsForWardNow(wardId: String): List<PollingUnitEntity> = dao.pollingUnitsForWardNow(wardId)

    fun updateCoordinates(puCode: String, latitude: Double, longitude: Double) {
        dao.updateCoordinates(puCode, latitude, longitude)
    }

    @OptIn(ExperimentalSerializationApi::class)
    private fun download(stateCode: String): Int {
        val base = RelayConfig.jurisdictionRegistryBaseUrl.trim().trimEnd('/')
        if (base.isBlank()) {
            throw IOException("JURISDICTION_REGISTRY_BASE_URL is not set.")
        }
        val url = "$base/state_$stateCode.json"
        val request = Request.Builder().url(url).header("Accept", "application/json").build()
        SatelliteHttp.client.newCall(request).execute().use { response ->
            if (response.code != 200) {
                val snippet = response.body?.string()?.take(180).orEmpty()
                throw IOException("State HTTP ${response.code}: $snippet")
            }
            val body = response.body ?: throw IOException("State $stateCode returned an empty body.")
            val parsed = body.byteStream().use { raw -> parseState(stateCode, raw) }
            try {
                commit(stateCode, parsed)
            } finally {
                parsed.lgas.clear()
                parsed.wards.clear()
                parsed.units.clear()
            }
            return parsed.written
        }
    }

    @OptIn(ExperimentalSerializationApi::class)
    private fun parseState(expected: String, raw: InputStream): ParsedState {
        val file = json.decodeFromStream<JurisdictionFile>(raw.buffered(STREAM_BUFFER))
        val node = file.state
        val stateNum = node.code.toIntOrNull() ?: expected.toIntOrNull() ?: 0
        val stateCode = JurisdictionIndex.stateCode(node)
        if (stateCode != expected) {
            throw IOException("Shard state $stateCode does not match requested $expected.")
        }
        val parsed = ParsedState(StateEntity(stateCode, node.name.trim()))
        val seenLgas = HashSet<String>()
        val seenWards = HashSet<String>()
        for (lga in node.lgas) {
            for (ward in lga.wards) {
                for (pu in ward.pollingUnits) {
                    val indexed = JurisdictionIndex.indexedUnit(
                        stateCode = stateCode,
                        stateNum = stateNum,
                        stateName = node.name,
                        lga = lga,
                        ward = ward,
                        pu = pu,
                    )
                    if (indexed.unit.wardId.substringBefore('/') != expected) {
                        throw IOException("Polling unit ${indexed.unit.puCode} is outside state $expected.")
                    }
                    if (seenLgas.add(indexed.lga.lgaCode)) parsed.lgas += indexed.lga
                    if (seenWards.add(indexed.ward.wardId)) parsed.wards += indexed.ward
                    parsed.units += indexed.unit
                }
            }
        }
        if (parsed.units.isEmpty()) {
            throw IOException("State $expected contained no polling units.")
        }
        parsed.written = parsed.units.size
        return parsed
    }

    private fun commit(stateCode: String, parsed: ParsedState) {
        database.runInTransaction {
            val prefix = "$stateCode/%"
            dao.deletePollingUnits(prefix)
            dao.deleteWards(prefix)
            dao.deleteLgas(stateCode)
            dao.deleteState(stateCode)
            var offset = 0
            while (offset < parsed.units.size) {
                val end = minOf(offset + BATCH, parsed.units.size)
                val chunk = parsed.units.subList(offset, end)
                dao.insertBatch(
                    states = if (offset == 0) listOf(parsed.state) else emptyList(),
                    lgas = if (offset == 0) parsed.lgas.toList() else emptyList(),
                    wards = if (offset == 0) parsed.wards.toList() else emptyList(),
                    units = chunk.toList(),
                )
                offset = end
                if (requestedCode == stateCode) {
                    _fetch.value = StateFetch(loading = true, written = offset)
                }
            }
        }
    }

    private fun isCached(stateCode: String): Boolean =
        try {
            prefs.getBoolean(cacheKey(stateCode), false)
        } catch (t: Throwable) {
            Log.e(TAG, "cache flag unreadable", t)
            false
        }

    private fun cacheKey(stateCode: String) = "is_state_${stateCode}_cached"

    private fun openPrefs() = try {
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            appContext,
            PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    } catch (t: Throwable) {
        Log.e(TAG, "jurisdiction prefs unavailable", t)
        throw IllegalStateException("Encrypted jurisdiction storage could not be opened.", t)
    }

    private class ParsedState(val state: StateEntity) {
        val lgas = ArrayList<LgaEntity>()
        val wards = ArrayList<WardEntity>()
        val units = ArrayList<PollingUnitEntity>()
        var written: Int = 0
    }

    private companion object {
        const val TAG = "Jurisdictions"
        const val ASSET_DIR = "jurisdictions"
        const val INDEX_FILE = "state_index.json"
        const val PREFS_NAME = "election_relay_jurisdiction"
        const val BATCH = 5_000
        const val STREAM_BUFFER = 8_192
    }
}
