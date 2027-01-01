package gov.election.relay.data.jurisdiction

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [StateEntity::class, LgaEntity::class, WardEntity::class, PollingUnitEntity::class],
    version = 3,
    exportSchema = false,
)
abstract class JurisdictionDatabase : RoomDatabase() {
    abstract fun jurisdiction(): JurisdictionDao

    companion object {
        @Volatile
        private var instance: JurisdictionDatabase? = null

        fun get(context: Context): JurisdictionDatabase {
            val existing = instance
            if (existing != null) return existing
            return synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    JurisdictionDatabase::class.java,
                    "jurisdictions.db",
                )
                    .fallbackToDestructiveMigration()
                    .build()
                    .also { instance = it }
            }
        }
    }
}
