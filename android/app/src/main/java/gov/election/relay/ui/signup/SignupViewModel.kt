package gov.election.relay.ui.signup

import android.app.Application
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import gov.election.relay.ElectionRelayApp
import gov.election.relay.data.jurisdiction.GeocodeFailure
import gov.election.relay.data.jurisdiction.JurisdictionIndex
import gov.election.relay.data.jurisdiction.NamedCode
import gov.election.relay.data.jurisdiction.PollingUnitEntity
import gov.election.relay.data.jurisdiction.PollingUnitGeocoder
import gov.election.relay.data.jurisdiction.StateFetch
import gov.election.relay.data.jurisdiction.hasFix
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SignupViewModel(app: Application) : AndroidViewModel(app) {
    private val repository = (app as ElectionRelayApp).jurisdictions
    private val geocoder = PollingUnitGeocoder(app)
    private var lgaJob: Job? = null
    private var wardJob: Job? = null
    private var unitJob: Job? = null
    private var stateName = ""
    private var lgaName = ""
    private var wardName = ""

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
    var geocoding by mutableStateOf(false)
        private set
    var geocodeNote by mutableStateOf<String?>(null)
        private set

    val targetWardId: String?
        get() = unit?.wardId

    val ready: Boolean
        get() = unit?.hasFix() == true

    val downstreamOpen: Boolean
        get() = stateCode.isNotEmpty() && fetch.cachedCode == stateCode && !fetch.loading && !geocoding

    init {
        viewModelScope.launch {
            repository.index.collect { states = it }
        }
        viewModelScope.launch {
            repository.fetch.collect { fetch = it }
        }
    }

    fun selectState(code: String) {
        stateCode = code
        stateName = states.find { it.code == code }?.name.orEmpty()
        lgaCode = ""
        lgaName = ""
        wardCode = ""
        wardName = ""
        unit = null
        wards = emptyList()
        units = emptyList()
        geocodeNote = null
        wardJob?.cancel()
        unitJob?.cancel()
        lgaJob?.cancel()
        repository.requestState(code)
        lgaJob = viewModelScope.launch {
            repository.getLgasForState(code).collect { rows ->
                lgas = rows.map { NamedCode(it.lgaCode, it.lgaName) }
            }
        }
    }

    fun selectLga(code: String) {
        lgaCode = code
        lgaName = lgas.find { it.code == code }?.name.orEmpty()
        wardCode = ""
        wardName = ""
        unit = null
        units = emptyList()
        geocodeNote = null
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

    fun selectWard(code: String) {
        wardCode = code
        wardName = wards.find { it.code == code }?.name.orEmpty()
        unit = null
        geocodeNote = null
        val wardId = "$stateCode/$lgaCode/$code"
        unitJob?.cancel()
        unitJob = viewModelScope.launch {
            repository.getPollingUnitsForWard(wardId).collect { units = it }
        }
    }

    fun selectUnit(puCode: String) {
        val selected = units.find { it.puCode == puCode } ?: return
        unit = selected
        geocoding = true
        geocodeNote = JurisdictionIndex.geocodeQuery(selected.puName, wardName, lgaName, stateName)
        val ward = wardName
        val lga = lgaName
        val state = stateName
        viewModelScope.launch {
            try {
                val point = geocoder.resolve(selected.puName, ward, lga, state)
                withContext(Dispatchers.IO) {
                    repository.updateCoordinates(selected.puCode, point.first, point.second)
                }
                unit = selected.copy(latitude = point.first, longitude = point.second)
                geocodeNote = "${selected.puCode} · ${point.first}, ${point.second}"
            } catch (failure: GeocodeFailure) {
                geocodeNote = "Geocoder missed. Grid point kept for ${selected.puCode}."
            } catch (t: Throwable) {
                Log.e(TAG, "geocode failed", t)
                geocodeNote = "Geocoder missed. Grid point kept for ${selected.puCode}."
            } finally {
                geocoding = false
            }
        }
    }

    private companion object {
        const val TAG = "Signup"
    }
}
