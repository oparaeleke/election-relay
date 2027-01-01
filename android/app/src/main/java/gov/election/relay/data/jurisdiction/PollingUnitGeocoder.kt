package gov.election.relay.data.jurisdiction

import android.content.Context
import android.location.Geocoder
import android.os.Build
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.util.Locale
import kotlin.coroutines.resume

class GeocodeFailure(message: String, cause: Throwable? = null) : Exception(message, cause)

/**
 * The jurisdiction shards have no coordinates. Play Services resolves
 * [android.location.Geocoder] queries on GMS devices.
 */
class PollingUnitGeocoder(context: Context) {
    private val appContext = context.applicationContext

    suspend fun resolve(
        puName: String,
        wardName: String,
        lgaName: String,
        stateName: String,
    ): Pair<Double, Double> = withContext(Dispatchers.IO) {
        val query = JurisdictionIndex.geocodeQuery(puName, wardName, lgaName, stateName)
        if (!Geocoder.isPresent()) {
            throw GeocodeFailure("Geocoder is not available on this phone.")
        }
        val geocoder = Geocoder(appContext, Locale.ENGLISH)
        val address = try {
            withTimeout(20_000) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    suspendCancellableCoroutine { cont ->
                        geocoder.getFromLocationName(query, 1) { addresses ->
                            if (cont.isActive) cont.resume(addresses.firstOrNull())
                        }
                    }
                } else {
                    @Suppress("DEPRECATION")
                    geocoder.getFromLocationName(query, 1)?.firstOrNull()
                }
            }
        } catch (t: Throwable) {
            Log.e(TAG, "geocode failed for $query", t)
            throw GeocodeFailure("Geocoder failed for $query.", t)
        }
        val point = address ?: throw GeocodeFailure("No coordinates for $query.")
        Log.i(TAG, "$query -> ${point.latitude},${point.longitude}")
        point.latitude to point.longitude
    }

    private companion object {
        const val TAG = "PuGeocoder"
    }
}
