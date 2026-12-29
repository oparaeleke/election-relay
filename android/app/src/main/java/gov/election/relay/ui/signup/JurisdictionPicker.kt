package gov.election.relay.ui.signup

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import gov.election.relay.data.jurisdiction.NamedCode

@Composable
fun JurisdictionPicker(model: SignupViewModel, modifier: Modifier = Modifier) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (model.fetch.loading) {
            LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            Text(
                "Downloading state ${model.stateCode.ifBlank { "—" }} · ${model.fetch.written} polling units",
                color = Color(0xFF93A197),
            )
        }
        model.fetch.error?.let { Text(it, color = Color(0xFFD45B4A)) }
        CodeMenu(
            label = "State",
            options = model.states,
            selectedCode = model.stateCode,
            enabled = model.states.isNotEmpty() && !model.geocoding,
            onSelect = model::selectState,
        )
        CodeMenu(
            label = "LGA",
            options = model.lgas,
            selectedCode = model.lgaCode,
            enabled = model.downstreamOpen && model.lgas.isNotEmpty(),
            onSelect = model::selectLga,
        )
        CodeMenu(
            label = "Ward",
            options = model.wards,
            selectedCode = model.wardCode,
            enabled = model.downstreamOpen && model.wards.isNotEmpty(),
            onSelect = model::selectWard,
        )
        CodeMenu(
            label = "Polling unit",
            options = model.units.map { NamedCode(it.puNumber, it.puName) },
            selectedCode = model.unit?.puNumber.orEmpty(),
            enabled = model.downstreamOpen && model.units.isNotEmpty(),
            onSelect = { number ->
                val match = model.units.find { it.puNumber == number } ?: return@CodeMenu
                model.selectUnit(match.puCode)
            },
        )
        model.geocodeNote?.let { Text(it, color = Color(0xFF93A197)) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CodeMenu(
    label: String,
    options: List<NamedCode>,
    selectedCode: String,
    enabled: Boolean,
    onSelect: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val selected = options.find { it.code == selectedCode }
    val shown = selected?.let { "${it.code} · ${it.name}" }.orEmpty()
    ExposedDropdownMenuBox(
        expanded = open,
        onExpandedChange = { if (enabled) open = it },
        modifier = Modifier.fillMaxWidth(),
    ) {
        OutlinedTextField(
            value = shown,
            onValueChange = {},
            readOnly = true,
            enabled = enabled,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = open) },
            modifier = Modifier.menuAnchor().fillMaxWidth(),
            singleLine = true,
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { option ->
                DropdownMenuItem(
                    text = { Text("${option.code} · ${option.name}") },
                    onClick = {
                        open = false
                        onSelect(option.code)
                    },
                )
            }
        }
    }
}
