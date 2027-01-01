package gov.election.relay.data.auth

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.amazonaws.AmazonClientException
import com.amazonaws.AmazonServiceException
import com.amazonaws.ClientConfiguration
import com.amazonaws.auth.AnonymousAWSCredentials
import com.amazonaws.regions.Region
import com.amazonaws.regions.Regions
import com.amazonaws.services.cognitoidentityprovider.AmazonCognitoIdentityProviderClient
import com.amazonaws.services.cognitoidentityprovider.model.AttributeType
import com.amazonaws.services.cognitoidentityprovider.model.AuthFlowType
import com.amazonaws.services.cognitoidentityprovider.model.ChallengeNameType
import com.amazonaws.services.cognitoidentityprovider.model.ConfirmSignUpRequest
import com.amazonaws.services.cognitoidentityprovider.model.InitiateAuthRequest
import com.amazonaws.services.cognitoidentityprovider.model.RespondToAuthChallengeRequest
import com.amazonaws.services.cognitoidentityprovider.model.SignUpRequest
import com.amazonaws.services.cognitoidentityprovider.model.UsernameExistsException
import gov.election.relay.RelayConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.ECGenParameterSpec

class AuthFailure(message: String, cause: Throwable? = null) : Exception(message, cause)

data class ChallengeIssued(val deliveryHint: String)

sealed class AccountStart {
    data class ConfirmationRequired(val email: String, val hint: String) : AccountStart()
    data class SignInCodeRequired(val hint: String) : AccountStart()
}

data class SignedIn(
    val subject: String,
    val expiresAtEpochMs: Long,
)

/**
 * Passwordless Cognito custom-auth (OTP) client.
 * Define/Create/Verify auth challenge triggers live on the user pool.
 * The app only starts CUSTOM_AUTH and answers CUSTOM_CHALLENGE.
 */
class CognitoAuthManager(context: Context) {
    private val appContext = context.applicationContext
    private val mutex = Mutex()
    private val deviceLock = Any()
    private val prefsLock = Any()

    @Volatile
    private var cachedDeviceId: String? = null

    @Volatile
    private var pendingIdentifier: String? = null

    @Volatile
    private var pendingSession: String? = null

    @Volatile
    private var pendingConfirmation: Boolean = false

    private val provider: AmazonCognitoIdentityProviderClient by lazy {
        val configuration = ClientConfiguration().apply {
            connectionTimeout = 30_000
            socketTimeout = 30_000
            maxErrorRetry = 4
        }
        AmazonCognitoIdentityProviderClient(AnonymousAWSCredentials(), configuration).apply {
            setRegion(Region.getRegion(resolveRegion(RelayConfig.region)))
        }
    }

    private val securePrefs by lazy { openEncryptedPrefs() }

    suspend fun beginPasswordless(identifier: String): ChallengeIssued = mutex.withLock {
        val username = identifier.trim().let { raw ->
            if (raw.contains("@")) raw.lowercase() else raw
        }
        if (username.isEmpty()) {
            throw AuthFailure("Enter the phone number or email.")
        }
        if (!RelayConfig.configured(RelayConfig.clientId)) {
            throw AuthFailure("Cognito app client id is not set in the build config.")
        }
        withContext(Dispatchers.IO) {
            try {
                issueChallenge(username)
            } catch (failure: AuthFailure) {
                throw failure
            } catch (service: AmazonServiceException) {
                Log.e(TAG, "initiateAuth rejected ${service.errorCode}", service)
                throw AuthFailure(service.errorMessage ?: "Cognito rejected the sign-in start.", service)
            } catch (client: AmazonClientException) {
                Log.e(TAG, "initiateAuth transport failure", client)
                throw AuthFailure("Could not reach Cognito. The code was not sent.", client)
            }
        }
    }

    /**
     * New email. Cognito SignUp creates the user and mails a confirmation code.
     * An address that already exists falls through to the sign-in OTP.
     */
    suspend fun createUser(email: String, role: DeviceRole): AccountStart = mutex.withLock {
        val username = email.trim().lowercase()
        if (!EMAIL.matches(username)) {
            throw AuthFailure("Enter a valid email address.")
        }
        if (!RelayConfig.configured(RelayConfig.clientId)) {
            throw AuthFailure("Cognito app client id is not set in the build config.")
        }
        withContext(Dispatchers.IO) {
            try {
                val deviceId = hardwareBackedDeviceId()
                val request = SignUpRequest()
                    .withClientId(RelayConfig.clientId)
                    .withUsername(username)
                    .withPassword(generatedPassword())
                    .withUserAttributes(AttributeType().withName("email").withValue(username))
                    .withClientMetadata(
                        mapOf(
                            "deviceId" to deviceId,
                            "role" to role.name,
                        ),
                    )
                val result = provider.signUp(request)
                if (result.getUserConfirmed() == true) {
                    AccountStart.SignInCodeRequired(issueChallenge(username).deliveryHint)
                } else {
                    pendingIdentifier = username
                    pendingSession = null
                    pendingConfirmation = true
                    val destination = result.codeDeliveryDetails?.destination ?: username
                    AccountStart.ConfirmationRequired(
                        email = username,
                        hint = "Enter the 6-digit code sent to $destination.",
                    )
                }
            } catch (exists: UsernameExistsException) {
                Log.i(TAG, "email already in the pool, switching to sign-in OTP")
                try {
                    AccountStart.SignInCodeRequired(issueChallenge(username).deliveryHint)
                } catch (service: AmazonServiceException) {
                    Log.e(TAG, "initiateAuth after existing user rejected ${service.errorCode}", service)
                    throw AuthFailure(service.errorMessage ?: "Cognito rejected the sign-in start.", service)
                } catch (client: AmazonClientException) {
                    Log.e(TAG, "initiateAuth after existing user failed", client)
                    throw AuthFailure("Could not reach Cognito. The code was not sent.", client)
                }
            } catch (failure: AuthFailure) {
                throw failure
            } catch (service: AmazonServiceException) {
                Log.e(TAG, "signUp rejected ${service.errorCode}", service)
                throw AuthFailure(service.errorMessage ?: "Cognito rejected the new user.", service)
            } catch (client: AmazonClientException) {
                Log.e(TAG, "signUp transport failure", client)
                throw AuthFailure("Could not reach Cognito to create the user.", client)
            }
        }
    }

    /** Confirms the email OTP, then starts the custom-auth sign-in challenge. */
    suspend fun confirmEmail(code: String): AccountStart.SignInCodeRequired = mutex.withLock {
        val otp = code.trim()
        if (!OTP.matches(otp)) {
            throw AuthFailure("Enter the 6-digit code.")
        }
        val username = pendingIdentifier
        if (username.isNullOrBlank() || !pendingConfirmation) {
            throw AuthFailure("Create the account before confirming the email.")
        }
        withContext(Dispatchers.IO) {
            try {
                val request = ConfirmSignUpRequest()
                    .withClientId(RelayConfig.clientId)
                    .withUsername(username)
                    .withConfirmationCode(otp)
                    .withClientMetadata(mapOf("deviceId" to hardwareBackedDeviceId()))
                provider.confirmSignUp(request)
                pendingConfirmation = false
                AccountStart.SignInCodeRequired(issueChallenge(username).deliveryHint)
            } catch (failure: AuthFailure) {
                throw failure
            } catch (service: AmazonServiceException) {
                Log.e(TAG, "confirmSignUp rejected ${service.errorCode}", service)
                throw AuthFailure(service.errorMessage ?: "That email code was not accepted.", service)
            } catch (client: AmazonClientException) {
                Log.e(TAG, "confirmSignUp transport failure", client)
                throw AuthFailure("Could not reach Cognito to confirm the email.", client)
            }
        }
    }

    suspend fun verifyOtp(code: String): SignedIn = mutex.withLock {
        val otp = code.trim()
        if (!OTP.matches(otp)) {
            throw AuthFailure("Enter the 6-digit code.")
        }
        val username = pendingIdentifier
        val session = pendingSession
        if (username.isNullOrBlank() || session.isNullOrBlank()) {
            throw AuthFailure("Request a code before verifying it.")
        }
        withContext(Dispatchers.IO) {
            try {
                val request = RespondToAuthChallengeRequest()
                    .withChallengeName(ChallengeNameType.CUSTOM_CHALLENGE)
                    .withClientId(RelayConfig.clientId)
                    .withSession(session)
                    .withChallengeResponses(
                        mapOf(
                            "USERNAME" to username,
                            "ANSWER" to otp,
                        ),
                    )
                    .withClientMetadata(mapOf("deviceId" to hardwareBackedDeviceId()))
                val result = provider.respondToAuthChallenge(request)
                val tokens = result.authenticationResult
                if (tokens == null) {
                    val next = result.challengeName
                    if (!result.session.isNullOrBlank()) {
                        pendingSession = result.session
                    }
                    if (next == ChallengeNameType.CUSTOM_CHALLENGE.toString()) {
                        throw AuthFailure("That code was not accepted. Check the digits and try again.")
                    }
                    throw AuthFailure("Cognito returned another challenge (${next ?: "none"}) instead of tokens.")
                }
                val idToken = tokens.idToken
                val accessToken = tokens.accessToken
                val refresh = tokens.refreshToken
                if (idToken.isNullOrBlank() || accessToken.isNullOrBlank()) {
                    throw AuthFailure("Cognito returned an empty token.")
                }
                val expiresIn = (tokens.expiresIn ?: 3600).toLong()
                val expiresAt = System.currentTimeMillis() + expiresIn * 1000L
                persistTokens(
                    username = username,
                    idToken = idToken,
                    accessToken = accessToken,
                    refreshToken = refresh ?: currentRefreshToken(),
                    expiresAtEpochMs = expiresAt,
                )
                pendingIdentifier = null
                pendingSession = null
                SignedIn(subject = username, expiresAtEpochMs = expiresAt)
            } catch (failure: AuthFailure) {
                throw failure
            } catch (service: AmazonServiceException) {
                Log.e(TAG, "verify OTP rejected ${service.errorCode}", service)
                throw AuthFailure(service.errorMessage ?: "The code was rejected.", service)
            } catch (client: AmazonClientException) {
                Log.e(TAG, "verify OTP transport failure", client)
                throw AuthFailure("Could not reach Cognito to verify the code.", client)
            }
        }
    }

    fun cachedIdToken(): String? = synchronized(prefsLock) {
        securePrefs.getString(KEY_ID, null)?.takeIf { it.isNotBlank() }
    }

    fun signedInSubject(): String? = synchronized(prefsLock) {
        securePrefs.getString(KEY_USER, null)
    }

    suspend fun validIdToken(): String? = mutex.withLock {
        withContext(Dispatchers.IO) {
            val expiresAt = synchronized(prefsLock) { securePrefs.getLong(KEY_EXPIRES, 0L) }
            val current = cachedIdToken()
            if (!current.isNullOrBlank() && System.currentTimeMillis() + EXPIRY_SKEW_MS < expiresAt) {
                return@withContext current
            }
            val refresh = currentRefreshToken()
            if (refresh.isNullOrBlank() || !RelayConfig.configured(RelayConfig.clientId)) {
                return@withContext null
            }
            try {
                val request = InitiateAuthRequest()
                    .withAuthFlow(AuthFlowType.REFRESH_TOKEN_AUTH)
                    .withClientId(RelayConfig.clientId)
                    .withAuthParameters(mapOf("REFRESH_TOKEN" to refresh))
                val result = provider.initiateAuth(request)
                val tokens = result.authenticationResult ?: return@withContext null
                val idToken = tokens.idToken
                val accessToken = tokens.accessToken
                if (idToken.isNullOrBlank() || accessToken.isNullOrBlank()) return@withContext null
                val expiresIn = (tokens.expiresIn ?: 3600).toLong()
                val expires = System.currentTimeMillis() + expiresIn * 1000L
                persistTokens(
                    username = signedInSubject().orEmpty(),
                    idToken = idToken,
                    accessToken = accessToken,
                    refreshToken = tokens.refreshToken ?: refresh,
                    expiresAtEpochMs = expires,
                )
                idToken
            } catch (t: Throwable) {
                Log.e(TAG, "token refresh failed", t)
                null
            }
        }
    }

    fun signOut() {
        pendingIdentifier = null
        pendingSession = null
        pendingConfirmation = false
        synchronized(prefsLock) {
            securePrefs.edit().clear().commit()
        }
    }

    fun isDeviceBound(role: DeviceRole): Boolean {
        val currentId = try {
            hardwareBackedDeviceId()
        } catch (t: Throwable) {
            Log.e(TAG, "device id unavailable", t)
            return false
        }
        synchronized(prefsLock) {
            return securePrefs.getString(KEY_BOUND_DEVICE, null) == currentId &&
                securePrefs.getString(KEY_BOUND_ROLE, null) == role.name
        }
    }

    fun boundWardId(): String? = synchronized(prefsLock) {
        securePrefs.getString(KEY_WARD, null)?.takeIf { it.isNotBlank() }
    }

    /**
     * Writes DEVICE#<deviceId> under USER#<sub>. Called only after the email
     * OTP has produced an id token. Presign stays closed until this succeeds.
     */
    suspend fun registerDevice(
        role: DeviceRole,
        targetWardId: String,
        latitude: Double,
        longitude: Double,
    ): DeviceRegistration {
        val token = validIdToken() ?: throw AuthFailure("Sign in before registering this phone.")
        val deviceId = hardwareBackedDeviceId()
        val username = signedInSubject()?.trim().orEmpty()
        if (username.isEmpty()) throw AuthFailure("No signed-in user to attach this phone to.")
        val hardware = listOf(Build.MANUFACTURER, Build.MODEL)
            .filter { it.isNotBlank() }
            .joinToString(" ")
            .ifBlank { "unknown" }
        return withContext(Dispatchers.IO) {
            val registration = DeviceRegistrar(RelayConfig.registerDeviceUrl).register(
                idToken = token,
                deviceId = deviceId,
                role = role,
                username = username,
                deviceHardware = hardware,
                targetWardId = targetWardId,
                latitude = latitude,
                longitude = longitude,
            )
            synchronized(prefsLock) {
                val stored = securePrefs.edit()
                    .putString(KEY_BOUND_DEVICE, deviceId)
                    .putString(KEY_BOUND_ROLE, role.name)
                    .putString(KEY_WARD, targetWardId)
                    .putLong(KEY_BOUND_AT, registration.registeredAtEpochMs)
                    .commit()
                if (!stored) {
                    throw AuthFailure("The device registration could not be stored on this phone.")
                }
            }
            registration
        }
    }

    private fun issueChallenge(username: String): ChallengeIssued {
        val deviceId = hardwareBackedDeviceId()
        val request = InitiateAuthRequest()
            .withAuthFlow(AuthFlowType.CUSTOM_AUTH)
            .withClientId(RelayConfig.clientId)
            .withAuthParameters(mapOf("USERNAME" to username))
            .withClientMetadata(
                mapOf(
                    "deviceId" to deviceId,
                    "userPoolId" to RelayConfig.userPoolId,
                ),
            )
        val result = provider.initiateAuth(request)
        val challenge = result.challengeName
        if (challenge != ChallengeNameType.CUSTOM_CHALLENGE.toString()) {
            throw AuthFailure("Expected CUSTOM_CHALLENGE but the pool returned ${challenge ?: "tokens"}.")
        }
        val session = result.session
        if (session.isNullOrBlank()) {
            throw AuthFailure("Cognito did not return a challenge session.")
        }
        pendingIdentifier = username
        pendingSession = session
        pendingConfirmation = false
        val hint = result.challengeParameters?.get("message")
            ?: result.challengeParameters?.get("delivery")
            ?: "Enter the 6-digit code sent to $username."
        return ChallengeIssued(hint)
    }

    private fun generatedPassword(): String {
        val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
        val random = SecureRandom()
        val body = CharArray(24) { alphabet[random.nextInt(alphabet.length)] }
        return "Aa1!" + String(body)
    }

    /**
     * Stable device id signed by a hardware-backed EC key in AndroidKeyStore.
     * Format: ed1.<base64url(spki)>.<base64url(signature)>
     * Payload is SPKI || androidId || package, so the signature binds the key
     * to this install. The private key is not exportable.
     */
    fun hardwareBackedDeviceId(): String {
        cachedDeviceId?.let { return it }
        synchronized(deviceLock) {
            cachedDeviceId?.let { return it }
            val minted = try {
                mintHardwareDeviceId()
            } catch (t: Throwable) {
                Log.e(TAG, "hardware device key failed; using a software digest", t)
                softDeviceId()
            }
            cachedDeviceId = minted
            return minted
        }
    }

    private fun mintHardwareDeviceId(): String {
        val alias = KEY_ALIAS
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        if (!keyStore.containsAlias(alias)) {
            generateSigningKey(alias)
        }
        val privateKey = keyStore.getKey(alias, null) as PrivateKey
        val publicKey = keyStore.getCertificate(alias).publicKey
        val spki = publicKey.encoded
        val androidId = Settings.Secure.getString(appContext.contentResolver, Settings.Secure.ANDROID_ID)
            ?: "unknown"
        val payload = ByteArray(spki.size + androidId.length + appContext.packageName.length + 2)
        var cursor = 0
        System.arraycopy(spki, 0, payload, cursor, spki.size)
        cursor += spki.size
        payload[cursor++] = 0
        val idBytes = androidId.toByteArray(Charsets.UTF_8)
        System.arraycopy(idBytes, 0, payload, cursor, idBytes.size)
        cursor += idBytes.size
        payload[cursor++] = 0
        val pkg = appContext.packageName.toByteArray(Charsets.UTF_8)
        System.arraycopy(pkg, 0, payload, cursor, pkg.size)

        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(privateKey)
        signer.update(payload)
        val signature = signer.sign()

        val verifier = Signature.getInstance("SHA256withECDSA")
        verifier.initVerify(publicKey)
        verifier.update(payload)
        if (!verifier.verify(signature)) {
            throw IllegalStateException("device key signature did not verify")
        }
        return "ed1.${b64(spki)}.${b64(signature)}"
    }

    private fun generateSigningKey(alias: String) {
        fun spec(strongBox: Boolean): KeyGenParameterSpec {
            val builder = KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY,
            )
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(false)
            if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                builder.setIsStrongBoxBacked(true)
            }
            return builder.build()
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                val strong = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE)
                strong.initialize(spec(strongBox = true))
                strong.generateKeyPair()
                return
            } catch (t: Throwable) {
                Log.w(TAG, "StrongBox key rejected, falling back to TEE", t)
            }
        }
        val tee = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE)
        tee.initialize(spec(strongBox = false))
        tee.generateKeyPair()
    }

    private fun softDeviceId(): String {
        val androidId = Settings.Secure.getString(appContext.contentResolver, Settings.Secure.ANDROID_ID)
            ?: "unknown"
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("soft|$androidId|${appContext.packageName}".toByteArray(Charsets.UTF_8))
        return "edid_soft_${b64(digest)}"
    }

    private fun openEncryptedPrefs() = try {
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
        Log.e(TAG, "encrypted prefs unavailable", t)
        throw AuthFailure("Secure token storage could not be opened.", t)
    }

    private fun persistTokens(
        username: String,
        idToken: String,
        accessToken: String,
        refreshToken: String?,
        expiresAtEpochMs: Long,
    ) {
        synchronized(prefsLock) {
            val editor = securePrefs.edit()
                .putString(KEY_USER, username)
                .putString(KEY_ID, idToken)
                .putString(KEY_ACCESS, accessToken)
                .putLong(KEY_EXPIRES, expiresAtEpochMs)
            if (!refreshToken.isNullOrBlank()) {
                editor.putString(KEY_REFRESH, refreshToken)
            }
            if (!editor.commit()) {
                throw AuthFailure("The session token could not be written to encrypted storage.")
            }
        }
    }

    private fun currentRefreshToken(): String? = synchronized(prefsLock) {
        securePrefs.getString(KEY_REFRESH, null)
    }

    private fun resolveRegion(name: String): Regions = try {
        Regions.fromName(name.ifBlank { "us-east-1" })
    } catch (t: IllegalArgumentException) {
        Log.e(TAG, "unknown region $name", t)
        Regions.US_EAST_1
    }

    private fun b64(bytes: ByteArray): String =
        Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

    private companion object {
        const val TAG = "CognitoAuth"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "election_relay_device_key"
        const val PREFS_NAME = "election_relay_auth"
        const val KEY_ID = "id_token"
        const val KEY_ACCESS = "access_token"
        const val KEY_REFRESH = "refresh_token"
        const val KEY_EXPIRES = "expires_at_epoch_ms"
        const val KEY_USER = "username"
        const val KEY_BOUND_DEVICE = "bound_device_id"
        const val KEY_BOUND_ROLE = "bound_role"
        const val KEY_WARD = "target_ward_id"
        const val KEY_BOUND_AT = "bound_at_epoch_ms"
        const val EXPIRY_SKEW_MS = 60_000L
        val OTP = Regex("^[0-9]{6}$")
        val EMAIL = Regex("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$")
    }
}
