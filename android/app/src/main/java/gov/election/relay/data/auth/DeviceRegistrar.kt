package gov.election.relay.data.auth

import android.util.Base64
import android.util.Log
import gov.election.relay.data.network.SatelliteHttp
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

enum class DeviceRole {
    BROADCAST,
    RECEIVE,
}

data class DeviceRegistration(
    val partitionKey: String,
    val sortKey: String,
    val deviceId: String,
    val role: DeviceRole,
    val registeredAtEpochMs: Long,
)

/**
 * Authenticated control-plane write. API Gateway forwards this to Lambda,
 * which appends `DEVICE#<deviceId>` under the user's DynamoDB partition.
 * A presign call is refused until this returns success.
 */
class DeviceRegistrar(
    private val endpoint: String,
    private val client: OkHttpClient = SatelliteHttp.client,
) {
    fun register(
        idToken: String,
        deviceId: String,
        role: DeviceRole,
        username: String,
        deviceHardware: String,
        targetWardId: String,
        latitude: Double,
        longitude: Double,
    ): DeviceRegistration {
        if (endpoint.isBlank()) {
            throw AuthFailure("REGISTER_DEVICE_URL is not set. This phone cannot be paired.")
        }
        if (!targetWardId.matches(WARD_ID)) {
            throw AuthFailure("Target ward id must be State/LGA/Ward.")
        }
        if (latitude !in -90.0..90.0 || longitude !in -180.0..180.0) {
            throw AuthFailure("Polling unit coordinates are missing.")
        }
        val subject = jwtSubject(idToken)
        val partitionKey = "USER#$subject"
        val sortKey = "DEVICE#$deviceId"
        val requestedMode = if (role == DeviceRole.BROADCAST) "BROADCAST" else "RECEIVER"
        val payload = JSONObject()
            .put("pk", partitionKey)
            .put("sk", sortKey)
            .put("userId", username)
            .put("deviceId", deviceId)
            .put("deviceHardware", deviceHardware)
            .put("requestedMode", requestedMode)
            .put("targetWardId", targetWardId)
            .put("latitude", latitude)
            .put("longitude", longitude)
            .toString()
        val request = Request.Builder()
            .url(endpoint)
            .header("Authorization", "Bearer $idToken")
            .header("Content-Type", "application/json")
            .header("X-Device-Id", deviceId)
            .post(payload.toRequestBody(JSON))
            .build()
        try {
            client.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (response.code != 200 && response.code != 201 && response.code != 204 && response.code != 409) {
                    Log.e(TAG, "register-device HTTP ${response.code}: ${body.take(180)}")
                    throw AuthFailure("Device registry rejected this phone (HTTP ${response.code}).")
                }
                Log.i(TAG, "registered $sortKey under $partitionKey mode=$requestedMode ward=$targetWardId http=${response.code}")
                return DeviceRegistration(
                    partitionKey = partitionKey,
                    sortKey = sortKey,
                    deviceId = deviceId,
                    role = role,
                    registeredAtEpochMs = System.currentTimeMillis(),
                )
            }
        } catch (failure: AuthFailure) {
            throw failure
        } catch (io: IOException) {
            Log.e(TAG, "register-device transport failure", io)
            throw AuthFailure("Could not reach the device registry.", io)
        }
    }

    private fun jwtSubject(idToken: String): String {
        val parts = idToken.split('.')
        if (parts.size < 2) throw AuthFailure("Id token was not a JWT.")
        val payload = try {
            Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        } catch (t: IllegalArgumentException) {
            throw AuthFailure("Id token payload could not be decoded.", t)
        }
        val subject = try {
            JSONObject(String(payload, Charsets.UTF_8)).optString("sub")
        } catch (t: Throwable) {
            throw AuthFailure("Id token payload was not JSON.", t)
        }
        if (subject.isBlank()) throw AuthFailure("Id token has no sub claim.")
        return subject
    }

    private companion object {
        const val TAG = "DeviceRegistrar"
        val JSON = "application/json; charset=utf-8".toMediaType()
        val WARD_ID = Regex("^[^/]+/[^/]+/[^/]+$")
    }
}
