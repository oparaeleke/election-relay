package gov.election.relay.data.telemetry

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.util.Log
import java.io.File

data class DeviceVitals(
    val batteryPercent: Int,
    val batteryTempC: Float?,
    val thermalZoneC: Float?,
    val charging: Boolean,
)

private const val TAG = "DeviceVitals"

fun readDeviceVitals(context: Context): DeviceVitals {
    val sticky = try {
        context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    } catch (t: Throwable) {
        Log.e(TAG, "battery sticky read failed", t)
        null
    }
    val level = sticky?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
    val scale = sticky?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
    val percent = if (level >= 0 && scale > 0) (level * 100) / scale else -1
    val tenth = sticky?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
    val batteryTemp = if (tenth == Int.MIN_VALUE) null else tenth / 10f
    val status = sticky?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
    val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
        status == BatteryManager.BATTERY_STATUS_FULL
    return DeviceVitals(
        batteryPercent = percent,
        batteryTempC = batteryTemp,
        thermalZoneC = readCpuOrZoneTempC(),
        charging = charging,
    )
}

private fun readCpuOrZoneTempC(): Float? {
    val root = File("/sys/class/thermal")
    val zones = try {
        root.listFiles()
    } catch (t: Throwable) {
        Log.w(TAG, "thermal zones unreadable", t)
        null
    } ?: return null
    var cpu: Float? = null
    var fallback: Float? = null
    for (zone in zones) {
        if (!zone.name.startsWith("thermal_zone")) continue
        val type = readSmall(File(zone, "type"))?.lowercase() ?: continue
        val raw = readSmall(File(zone, "temp"))?.toFloatOrNull() ?: continue
        val celsius = if (raw > 200f) raw / 1000f else raw
        if (celsius < -20f || celsius > 150f) continue
        if (fallback == null) fallback = celsius
        if (type.contains("cpu") || type.contains("soc")) {
            cpu = maxOf(cpu ?: celsius, celsius)
        }
    }
    return cpu ?: fallback
}

private fun readSmall(file: File): String? {
    return try {
        if (!file.exists() || !file.canRead()) null else file.readText().trim()
    } catch (t: Throwable) {
        null
    }
}
