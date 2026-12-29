package gov.election.relay

object RelayConfig {
    val region: String = BuildConfig.COGNITO_REGION
    val userPoolId: String = BuildConfig.COGNITO_USER_POOL_ID
    val clientId: String = BuildConfig.COGNITO_CLIENT_ID
    val identityPoolId: String = BuildConfig.COGNITO_IDENTITY_POOL_ID
    val iotEndpoint: String = BuildConfig.IOT_ENDPOINT
    val presignUrl: String = BuildConfig.PRESIGN_URL
    val registerDeviceUrl: String = BuildConfig.REGISTER_DEVICE_URL
    val primaryHls: String = BuildConfig.PRIMARY_HLS
    val secondaryHls: String = BuildConfig.SECONDARY_HLS
    val chatFeedUrl: String = BuildConfig.CHAT_FEED_URL
    val jurisdictionRegistryBaseUrl: String = BuildConfig.JURISDICTION_REGISTRY_BASE_URL
    val deskUrl: String = BuildConfig.DESK_URL
    const val TELEMETRY_TOPIC_PREFIX = "election/relay"

    fun configured(value: String): Boolean = value.isNotBlank()
}
