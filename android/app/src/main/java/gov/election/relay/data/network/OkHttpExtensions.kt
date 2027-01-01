package gov.election.relay.data.network

import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.OkHttpClient
import okhttp3.Protocol
import java.util.concurrent.TimeUnit

/**
 * Shared client for satellite and congested cellular paths.
 * Idle pool of 50 sockets; dispatcher allows 50 concurrent calls per host
 * so presign and S3 PUT bursts can multiplex without opening unbounded sockets.
 */
fun buildSatelliteOkHttpClient(): OkHttpClient {
    val dispatcher = Dispatcher().apply {
        maxRequests = 64
        maxRequestsPerHost = 50
    }
    return OkHttpClient.Builder()
        .dispatcher(dispatcher)
        .connectionPool(ConnectionPool(50, 5, TimeUnit.MINUTES))
        .connectTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .protocols(listOf(Protocol.HTTP_2, Protocol.HTTP_1_1))
        .build()
}

object SatelliteHttp {
    val client: OkHttpClient by lazy { buildSatelliteOkHttpClient() }
}
