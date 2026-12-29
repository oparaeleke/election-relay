package gov.election.relay.ui.viewer

import gov.election.relay.RelayConfig
import java.net.URLEncoder

/**
 * A polling unit hosts many cameras. Each camera owns
 * live/<unit>/<device>/primary.m3u8. The roster at /roster/<unit> lists who
 * uploaded in the last 20 seconds.
 */
data class LiveCamera(
    val deviceId: String,
    val updatedAt: Long,
)

data class StreamTarget(
    val delimitation: String,
    val puName: String,
    val cameraId: String,
    val secondCameraId: String,
    val primaryUrl: String,
    val secondaryUrl: String,
    val chatUrl: String,
) {
    companion object {
        fun forCameras(
            delimitation: String,
            puName: String,
            cameraId: String,
            secondCameraId: String = "",
        ): StreamTarget {
            val unit = delimitation.trim().trim('/')
            return StreamTarget(
                delimitation = delimitation,
                puName = puName,
                cameraId = cameraId,
                secondCameraId = secondCameraId,
                primaryUrl = cameraPlaylist(unit, cameraId),
                secondaryUrl = if (secondCameraId.isBlank() || secondCameraId == cameraId) {
                    ""
                } else {
                    cameraPlaylist(unit, secondCameraId)
                },
                chatUrl = unitChat(unit),
            )
        }

        fun rosterUrl(delimitation: String): String {
            val origin = originOf(RelayConfig.primaryHls)
            val unit = delimitation.trim().trim('/')
            if (origin.isEmpty() || unit.isEmpty()) return ""
            return "$origin/roster/$unit"
        }

        private fun cameraPlaylist(unit: String, deviceId: String): String {
            val root = directoryOf(RelayConfig.primaryHls)
            if (root.isEmpty() || unit.isEmpty() || deviceId.isBlank()) return ""
            return "$root/$unit/${encodePath(deviceId)}/primary.m3u8"
        }

        private fun unitChat(unit: String): String {
            val root = directoryOf(RelayConfig.chatFeedUrl)
            if (root.isEmpty() || unit.isEmpty()) return ""
            return "$root/$unit/chat.json"
        }

        private fun directoryOf(configured: String): String {
            val path = configured.trim().substringBefore("?").trimEnd('/')
            if (path.isEmpty()) return ""
            return if (path.endsWith(".m3u8") || path.endsWith(".json")) {
                path.substringBeforeLast("/")
            } else {
                path
            }
        }

        private fun originOf(configured: String): String {
            val path = configured.trim().substringBefore("?")
            val scheme = path.substringBefore("://", "")
            if (scheme.isEmpty()) return ""
            val host = path.substringAfter("://").substringBefore("/")
            if (host.isEmpty()) return ""
            return "$scheme://$host"
        }

        private fun encodePath(value: String): String =
            URLEncoder.encode(value, Charsets.UTF_8.name()).replace("+", "%20")
    }
}
