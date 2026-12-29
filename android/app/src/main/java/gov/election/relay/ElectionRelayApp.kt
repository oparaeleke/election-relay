package gov.election.relay

import android.app.Application
import gov.election.relay.data.auth.CognitoAuthManager
import gov.election.relay.data.jurisdiction.JurisdictionRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class ElectionRelayApp : Application() {
    lateinit var auth: CognitoAuthManager
        private set
    lateinit var jurisdictions: JurisdictionRepository
        private set

    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onCreate() {
        super.onCreate()
        auth = CognitoAuthManager(this)
        jurisdictions = JurisdictionRepository(this, ioScope)
        jurisdictions.loadIndex()
    }
}
