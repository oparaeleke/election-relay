package gov.election.relay.data.jurisdiction

import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

data class FenceHit(
    val pollingUnitId: String,
    val distanceMeters: Double,
)

/**
 * A phone may broadcast from any polling unit in its registered ward, and
 * from nowhere else. 200 metres around a stored centroid counts as inside.
 */
object WardFence {
    const val RADIUS_METERS = 200.0

    fun nearestInside(
        units: List<PollingUnitEntity>,
        latitude: Double,
        longitude: Double,
        radiusMeters: Double = RADIUS_METERS,
    ): FenceHit? {
        var best: FenceHit? = null
        for (unit in units) {
            val unitLat = unit.latitude
            val unitLng = unit.longitude
            if (unitLat == 0.0 && unitLng == 0.0) continue
            val distance = distanceMeters(latitude, longitude, unitLat, unitLng)
            if (distance <= radiusMeters && (best == null || distance < best.distanceMeters)) {
                best = FenceHit(unit.puCode, distance)
            }
        }
        return best
    }

    fun distanceMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val earth = 6_371_000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2).pow(2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2).pow(2)
        return 2 * earth * asin(sqrt(a))
    }
}
