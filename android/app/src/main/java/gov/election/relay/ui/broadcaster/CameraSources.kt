package gov.election.relay.ui.broadcaster

import android.hardware.camera2.CameraCharacteristics
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.lifecycle.ProcessCameraProvider

enum class CameraSource(val id: String, val label: String) {
    REAR("rear", "Rear"),
    FRONT("front", "Front"),
    BODY("body", "Body camera"),
    DRONE("drone", "Drone");

    companion object {
        fun fromId(id: String?): CameraSource = entries.firstOrNull { it.id == id } ?: REAR
    }
}

@OptIn(ExperimentalCamera2Interop::class)
object CameraSources {
    fun selector(provider: ProcessCameraProvider, source: CameraSource): CameraSelector? {
        val match = cameraFor(provider.availableCameraInfos, source) ?: return null
        val cameraId = Camera2CameraInfo.from(match).cameraId
        return CameraSelector.Builder()
            .addCameraFilter { cameras ->
                cameras.filter { Camera2CameraInfo.from(it).cameraId == cameraId }
            }
            .build()
    }

    fun missingMessage(source: CameraSource): String = when (source) {
        CameraSource.REAR -> "No rear camera on this phone."
        CameraSource.FRONT -> "No front camera on this phone."
        CameraSource.BODY -> "No body camera is plugged in. Connect it by USB."
        CameraSource.DRONE -> "No drone camera is plugged in. Connect it by USB. The phone uses the second external camera as the drone."
    }

    private fun cameraFor(cameras: List<CameraInfo>, source: CameraSource): CameraInfo? {
        val externals = cameras.filter { facing(it) == CameraCharacteristics.LENS_FACING_EXTERNAL }
        return when (source) {
            CameraSource.REAR -> cameras.firstOrNull { facing(it) == CameraCharacteristics.LENS_FACING_BACK }
            CameraSource.FRONT -> cameras.firstOrNull { facing(it) == CameraCharacteristics.LENS_FACING_FRONT }
            CameraSource.BODY -> externals.getOrNull(0)
            CameraSource.DRONE -> externals.getOrNull(1)
        }
    }

    private fun facing(info: CameraInfo): Int {
        return try {
            Camera2CameraInfo.from(info).getCameraCharacteristic(CameraCharacteristics.LENS_FACING)
                ?: CameraCharacteristics.LENS_FACING_BACK
        } catch (_: Throwable) {
            CameraCharacteristics.LENS_FACING_BACK
        }
    }
}
