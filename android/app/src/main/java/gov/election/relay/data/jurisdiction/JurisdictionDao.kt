package gov.election.relay.data.jurisdiction

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

@Dao
interface JurisdictionDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertStates(rows: List<StateEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertLgas(rows: List<LgaEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertWards(rows: List<WardEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun insertPollingUnits(rows: List<PollingUnitEntity>)

    @Transaction
    fun insertBatch(
        states: List<StateEntity>,
        lgas: List<LgaEntity>,
        wards: List<WardEntity>,
        units: List<PollingUnitEntity>,
    ) {
        if (states.isNotEmpty()) insertStates(states)
        if (lgas.isNotEmpty()) insertLgas(lgas)
        if (wards.isNotEmpty()) insertWards(wards)
        if (units.isNotEmpty()) insertPollingUnits(units)
    }

    @Query("SELECT COUNT(*) FROM lgas WHERE state_code = :stateCode")
    fun countLgas(stateCode: String): Int

    @Query("DELETE FROM polling_units WHERE ward_id LIKE :prefix")
    fun deletePollingUnits(prefix: String)

    @Query("DELETE FROM wards WHERE ward_id LIKE :prefix")
    fun deleteWards(prefix: String)

    @Query("DELETE FROM lgas WHERE state_code = :stateCode")
    fun deleteLgas(stateCode: String)

    @Query("DELETE FROM states WHERE state_code = :stateCode")
    fun deleteState(stateCode: String)

    @Query("SELECT COUNT(*) FROM polling_units")
    fun countPollingUnits(): Int

    @Query("SELECT COUNT(*) FROM polling_units WHERE ward_id LIKE :prefix")
    fun countPollingUnitsFor(prefix: String): Int

    @Query("SELECT * FROM states ORDER BY state_code")
    fun getStates(): Flow<List<StateEntity>>

    @Query("SELECT * FROM lgas WHERE state_code = :stateCode ORDER BY lga_code")
    fun getLgasForState(stateCode: String): Flow<List<LgaEntity>>

    @Query("SELECT * FROM wards WHERE lga_code = :lgaCode ORDER BY ward_id")
    fun getWardsForLga(lgaCode: String): Flow<List<WardEntity>>

    @Query("SELECT * FROM polling_units WHERE ward_id = :wardId ORDER BY pu_number")
    fun getPollingUnitsForWard(wardId: String): Flow<List<PollingUnitEntity>>

    @Query("SELECT * FROM polling_units WHERE ward_id = :wardId ORDER BY pu_number")
    fun pollingUnitsForWardNow(wardId: String): List<PollingUnitEntity>

    @Query("UPDATE polling_units SET latitude = :latitude, longitude = :longitude WHERE pu_code = :puCode")
    fun updateCoordinates(puCode: String, latitude: Double, longitude: Double)
}
