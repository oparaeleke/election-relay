package gov.election.relay.data.jurisdiction

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.floorMod

/**
 * Accepts a JSON string or number. Official dumps are not consistent about
 * which one they use for ids and abbreviations.
 */
object FlexStringSerializer : KSerializer<String> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("FlexString", PrimitiveKind.STRING)

    override fun serialize(encoder: Encoder, value: String) {
        encoder.encodeString(value)
    }

    override fun deserialize(decoder: Decoder): String {
        val json = decoder as? JsonDecoder ?: return decoder.decodeString()
        return when (val element = json.decodeJsonElement()) {
            is JsonNull -> ""
            is JsonPrimitive -> element.content
            else -> ""
        }
    }
}

@Serializable
data class JurisdictionFile(
    val state: StateNode,
)

@Serializable
data class StateNode(
    @Serializable(with = FlexStringSerializer::class)
    val code: String = "",
    val name: String = "",
    val lgas: List<LgaNode> = emptyList(),
)

@Serializable
data class LgaNode(
    @Serializable(with = FlexStringSerializer::class)
    val id: String = "",
    val name: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val abbreviation: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val state_id: String = "",
    val wards: List<WardNode> = emptyList(),
)

@Serializable
data class WardNode(
    @Serializable(with = FlexStringSerializer::class)
    val id: String = "",
    val name: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val abbreviation: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val local_government_id: String = "",
    val pollingUnits: List<PollingUnitNode> = emptyList(),
)

@Serializable
data class PollingUnitNode(
    @Serializable(with = FlexStringSerializer::class)
    val id: String = "",
    val name: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val abbreviation: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val state: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val lga: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val ward: String = "",
    @Serializable(with = FlexStringSerializer::class)
    val units: String = "",
    val delimitation: String? = null,
    val remark: String? = null,
    val precise_location: JsonElement? = null,
)

/**
 * Nigeria anchor (9.0820, 8.6753) plus a small step per state, LGA, ward, and
 * unit number. The result stays inside the country so a test fix is usable
 * before a Geocoder pass overwrites it.
 */
object JurisdictionIndex {
    const val ANCHOR_LAT = 9.0820
    const val ANCHOR_LNG = 8.6753

    fun geocodeQuery(puName: String, wardName: String, lgaName: String, stateName: String): String =
        "$puName, $wardName Ward, $lgaName, $stateName State, Nigeria"

    fun pad(raw: String?, width: Int): String {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return "0".repeat(width)
        return if (trimmed.all { it.isDigit() }) trimmed.padStart(width, '0') else trimmed
    }

    fun synthetic(stateNum: Int, lgaNum: Int, wardNum: Int, puNum: Int): Pair<Double, Double> {
        val lat = ANCHOR_LAT +
            (stateNum - 19) * 0.11 +
            (lgaNum % 40) * 0.007 +
            (wardNum % 20) * 0.0012 +
            (puNum % 300) * 0.00007
        val lng = ANCHOR_LNG +
            (stateNum - 19) * 0.14 +
            (lgaNum % 40) * 0.008 +
            (wardNum % 20) * 0.0014 +
            (puNum % 300) * 0.00008
        return lat.coerceIn(4.2, 13.9) to lng.coerceIn(2.7, 14.7)
    }

    fun stateCode(node: StateNode): String {
        val sample = node.lgas.firstNotNullOfOrNull { lga ->
            lga.wards.firstNotNullOfOrNull { ward ->
                ward.pollingUnits.firstOrNull { !it.delimitation.isNullOrBlank() || it.state.isNotBlank() }
            }
        }
        val head = sample?.delimitation?.substringBefore('/')?.takeIf { it.isNotBlank() }
        return pad(head ?: sample?.state?.takeIf { it.isNotBlank() } ?: node.code, 2)
    }

    fun indexedUnit(
        stateCode: String,
        stateNum: Int,
        stateName: String,
        lga: LgaNode,
        ward: WardNode,
        pu: PollingUnitNode,
    ): IndexedUnit {
        val lgaCode = pad(lga.abbreviation.ifBlank { pu.lga.ifBlank { lga.id } }, 2)
        val wardCode = pad(ward.abbreviation.ifBlank { pu.ward.ifBlank { ward.id } }, 2)
        val puNumber = pad(pu.units.ifBlank { pu.abbreviation.ifBlank { pu.id } }, 3)
        val wardId = "$stateCode/$lgaCode/$wardCode"
        val composed = "$wardId/$puNumber"
        val delimitation = pu.delimitation?.trim()?.takeIf { it.isNotEmpty() } ?: composed
        val puCode = if (delimitation.startsWith("$wardId/")) delimitation else composed
        val point = synthetic(
            stateNum = stateNum,
            lgaNum = lga.id.toIntOrNull() ?: lgaCode.toIntOrNull() ?: 0,
            wardNum = ward.id.toIntOrNull() ?: wardCode.toIntOrNull() ?: 0,
            puNum = puNumber.toIntOrNull() ?: floorMod(puNumber.hashCode(), 300),
        )
        return IndexedUnit(
            state = StateEntity(stateCode, stateName.trim()),
            lga = LgaEntity(lgaCode = lgaCode, stateCode = stateCode, lgaName = lga.name.trim()),
            ward = WardEntity(wardId = wardId, lgaCode = lgaCode, wardName = ward.name.trim()),
            unit = PollingUnitEntity(
                puCode = puCode,
                wardId = wardId,
                puNumber = puNumber,
                puName = pu.name.trim().ifBlank { puCode },
                delimitation = delimitation,
                latitude = point.first,
                longitude = point.second,
            ),
            geocodeQuery = geocodeQuery(pu.name.trim(), ward.name.trim(), lga.name.trim(), stateName.trim()),
        )
    }
}

data class IndexedUnit(
    val state: StateEntity,
    val lga: LgaEntity,
    val ward: WardEntity,
    val unit: PollingUnitEntity,
    val geocodeQuery: String,
)
