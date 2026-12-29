package gov.election.relay.ui.viewer

import android.app.Application
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import gov.election.relay.ElectionRelayApp
import gov.election.relay.data.jurisdiction.JurisdictionIndex
import gov.election.relay.data.jurisdiction.NamedCode
import gov.election.relay.data.jurisdiction.PollingUnitEntity
import gov.election.relay.data.jurisdiction.StateFetch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import gov.election.relay.data.network.SatelliteHttp
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import okhttp3.Request
import org.json.JSONObject

class GlobalViewerViewModel(app: Application) : AndroidViewModel(app) {
    private val repository = (app as ElectionRelayApp).jurisdictions
    private var wardJob: Job? = null
    private var unitJob: Job? = null
    private var lgaJob: Job? = null
    private var rosterJob: Job? = null

    var fetch by mutableStateOf(StateFetch())
        private set
    var states by mutableStateOf<List<NamedCode>>(emptyList())
        private set
    var lgas by mutableStateOf<List<NamedCode>>(emptyList())
        private set
    var wards by mutableStateOf<List<NamedCode>>(emptyList())
        private set
    var units by mutableStateOf<List<PollingUnitEntity>>(emptyList())
        private set
    var stateCode by mutableStateOf("")
        private set
    var lgaCode by mutableStateOf("")
        private set
    var wardCode by mutableStateOf("")
        private set
    var unit by mutableStateOf<PollingUnitEntity?>(null)
        private set
    var cameras by mutableStateOf<List<LiveCamera>>(emptyList())
        private set
    var cameraId by mutableStateOf("")
        private set
    var secondCameraId by mutableStateOf("")
        private set
    var target by mutableStateOf<StreamTarget?>(null)
        private set

    val downstreamOpen: Boolean
        get() = stateCode.isNotEmpty() && fetch.cachedCode == stateCode && !fetch.loading

    init {
        viewModelScope.launch {
            repository.index.collect { states = it }
        }
        viewModelScope.launch {
            repository.fetch.collect { fetch = it }
        }
    }

    fun onStateSelected(stateCode: String) {
        val code = JurisdictionIndex.pad(stateCode, 2)
        this.stateCode = code
        lgaCode = ""
        wardCode = ""
        unit = null
        clearCameras()
        target = null
        lgas = emptyList()
        wards = emptyList()
        units = emptyList()
        wardJob?.cancel()
        unitJob?.cancel()
        lgaJob?.cancel()
        rosterJob?.cancel()
        lgaJob = viewModelScope.launch {
            val present = withContext(Dispatchers.IO) {
                try {
                    repository.isStatePersisted(code)
                } catch (t: Throwable) {
                    Log.e(TAG, "presence check failed", t)
                    false
                }
            }
            if (!present) {
                Log.i(TAG, "state $code is not cached; requesting $code")
            }
            repository.requestState(code)
            repository.getLgasForState(code).collect { rows ->
                lgas = rows.map { NamedCode(it.lgaCode, it.lgaName) }
            }
        }
    }

    fun onLgaSelected(code: String) {
        lgaCode = code
        wardCode = ""
        unit = null
        clearCameras()
        target = null
        units = emptyList()
        unitJob?.cancel()
        wardJob?.cancel()
        val state = stateCode
        wardJob = viewModelScope.launch {
            repository.getWardsForLga(code).collect { rows ->
                wards = rows
                    .filter { it.wardId.startsWith("$state/$code/") }
                    .map { NamedCode(it.wardId.substringAfterLast('/'), it.wardName) }
            }
        }
    }

    fun onWardSelected(code: String) {
        wardCode = code
        unit = null
        clearCameras()
        target = null
        val wardId = "$stateCode/$lgaCode/$code"
        unitJob?.cancel()
        unitJob = viewModelScope.launch {
            repository.getPollingUnitsForWard(wardId).collect { units = it }
        }
    }

    fun onPollingUnitSelected(puCode: String) {
        val selected = units.find { it.puCode == puCode } ?: return
        val delimitation = selected.delimitation.ifBlank { selected.puCode }
        unit = selected
        clearCameras()
        target = null
        watchRoster(delimitation)
    }

    fun onCameraSelected(deviceId: String) {
        cameraId = deviceId
        if (secondCameraId == deviceId) secondCameraId = ""
        publishTarget()
    }

    fun onSecondCameraSelected(deviceId: String) {
        secondCameraId = if (deviceId == cameraId) "" else deviceId
        publishTarget()
    }

    private fun clearCameras() {
        rosterJob?.cancel()
        cameras = emptyList()
        cameraId = ""
        secondCameraId = ""
    }

    private fun publishTarget() {
        val selected = unit ?: return
        val camera = cameraId
        if (camera.isBlank()) {
            target = null
            return
        }
        val delimitation = selected.delimitation.ifBlank { selected.puCode }
        target = StreamTarget.forCameras(delimitation, selected.puName, camera, secondCameraId)
    }

    private fun watchRoster(delimitation: String) {
        rosterJob?.cancel()
        rosterJob = viewModelScope.launch {
            while (isActive) {
                val rows = withContext(Dispatchers.IO) { fetchRoster(delimitation) }
                if (rows != null) {
                    cameras = rows
                    if (cameraId.isNotEmpty() && rows.none { it.deviceId == cameraId }) {
                        cameraId = ""
                        secondCameraId = ""
                        target = null
                    } else if (secondCameraId.isNotEmpty() && rows.none { it.deviceId == secondCameraId }) {
                        secondCameraId = ""
                        publishTarget()
                    }
                }
                delay(2_000)
            }
        }
    }

    private fun fetchRoster(delimitation: String): List<LiveCamera>? {
        val url = StreamTarget.rosterUrl(delimitation)
        if (url.isBlank()) return emptyList()
        return try {
            val request = Request.Builder().url(url).get().build()
            SatelliteHttp.client.newCall(request).execute().use { response ->
                val text = response.body?.string().orEmpty()
                if (response.code != 200) {
                    Log.e(TAG, "roster HTTP ${response.code} for $delimitation")
                    return null
                }
                val array = JSONObject(text).optJSONArray("cameras") ?: return emptyList()
                buildList {
                    for (index in 0 until array.length()) {
                        val row = array.optJSONObject(index) ?: continue
                        val id = row.optString("deviceId")
                        if (id.isNotBlank()) add(LiveCamera(id, row.optLong("updatedAt")))
                    }
                }
            }
        } catch (t: Throwable) {
            Log.e(TAG, "roster poll failed", t)
            null
        }
    }

    private companion object {
        const val TAG = "GlobalViewer"
    }
}
