package gov.election.relay.data.jurisdiction

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "states")
data class StateEntity(
    @PrimaryKey
    @ColumnInfo(name = "state_code")
    val stateCode: String,
    @ColumnInfo(name = "state_name")
    val stateName: String,
)

/**
 * LGA abbreviations repeat across states, so the row identity is
 * (state_code, lga_code). `lga_code` is the segment used in delimitation.
 */
@Entity(
    tableName = "lgas",
    primaryKeys = ["stateCode", "lgaCode"],
    indices = [Index("state_code"), Index("lga_code")],
)
data class LgaEntity(
    @ColumnInfo(name = "lga_code")
    val lgaCode: String,
    @ColumnInfo(name = "state_code")
    val stateCode: String,
    @ColumnInfo(name = "lga_name")
    val lgaName: String,
)

@Entity(
    tableName = "wards",
    indices = [Index("lga_code")],
)
data class WardEntity(
    @PrimaryKey
    @ColumnInfo(name = "ward_id")
    val wardId: String,
    @ColumnInfo(name = "lga_code")
    val lgaCode: String,
    @ColumnInfo(name = "ward_name")
    val wardName: String,
)

@Entity(
    tableName = "polling_units",
    indices = [Index("ward_id")],
)
data class PollingUnitEntity(
    @PrimaryKey
    @ColumnInfo(name = "pu_code")
    val puCode: String,
    @ColumnInfo(name = "ward_id")
    val wardId: String,
    @ColumnInfo(name = "pu_number")
    val puNumber: String,
    @ColumnInfo(name = "pu_name")
    val puName: String,
    @ColumnInfo(name = "delimitation")
    val delimitation: String,
    val latitude: Double,
    val longitude: Double,
)

data class NamedCode(
    val code: String,
    val name: String,
)

fun PollingUnitEntity.hasFix(): Boolean = latitude != 0.0 || longitude != 0.0
