package gov.election.relay.domain.broadcaster

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey

/**
 * Binds a slice to one recording session. The signature key stays in the
 * Android Keystore, so another app cannot forge a seal. A changed slice, a
 * changed seal, or a file that was never sealed for this session is rejected.
 */
object SliceSeal {
    private const val TAG = "SliceSeal"
    private const val KEY_ALIAS = "election-relay-slice-v1"
    private val NAME = Regex("seg_\\d{8}\\.ts")

    fun seal(context: Context, sessionId: String, file: File): Boolean {
        if (sessionId.isBlank() || !file.isFile || !NAME.matches(file.name)) return false
        return try {
            val digest = sha256(file)
            val mac = mac(payload(sessionId, file.name, digest))
            val dir = sealDir(context, sessionId)
            if (!dir.exists() && !dir.mkdirs()) return false
            File(dir, "${file.name}.seal").writeText(
                JSONObject()
                    .put("sessionId", sessionId)
                    .put("name", file.name)
                    .put("sha256", digest)
                    .put("mac", mac)
                    .toString(),
            )
            true
        } catch (t: Throwable) {
            Log.e(TAG, "could not seal ${file.name}", t)
            false
        }
    }

    fun accept(context: Context, sessionId: String, file: File): Boolean {
        if (sessionId.isBlank() || !file.isFile || file.length() <= 0L) return false
        if (!NAME.matches(file.name)) return false
        val seal = File(sealDir(context, sessionId), "${file.name}.seal")
        if (!seal.isFile) return false
        return try {
            val json = JSONObject(seal.readText())
            val name = json.getString("name")
            val sid = json.getString("sessionId")
            val digest = json.getString("sha256")
            val mac = json.getString("mac")
            if (name != file.name || sid != sessionId) return false
            val payload = payload(sessionId, name, digest)
            if (!constantEquals(mac, mac(payload))) return false
            constantEquals(digest, sha256(file))
        } catch (t: Throwable) {
            Log.w(TAG, "seal unreadable for ${file.name}", t)
            false
        }
    }

    private fun payload(sessionId: String, name: String, digest: String) =
        "election-relay-slice\n$sessionId\n$name\n$digest"

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(8192)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun mac(payload: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(key())
        val raw = mac.doFinal(payload.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(raw, Base64.NO_WRAP)
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_SIGN)
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build(),
        )
        return generator.generateKey()
    }

    private fun sealDir(context: Context, sessionId: String): File {
        val safe = sessionId.filter { it.isLetterOrDigit() || it == '-' }
        return File(context.filesDir, "slice-seals/$safe")
    }

    private fun constantEquals(left: String, right: String) =
        MessageDigest.isEqual(left.toByteArray(Charsets.UTF_8), right.toByteArray(Charsets.UTF_8))
}
