package gov.election.relay.ui.viewer

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import gov.election.relay.data.jurisdiction.NamedCode
import gov.election.relay.ui.receiver.LowLatencyStreamPlayer

private val Muted = Color(0xFF93A197)
private val Fault = Color(0xFFD45B4A)

@Composable
fun GlobalViewerScreen(
    deviceId: String,
    modifier: Modifier = Modifier,
    model: GlobalViewerViewModel = viewModel(),
) {
    Column(modifier = modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Global viewer", color = Muted)
            if (model.fetch.loading) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                Text("Loading state ${model.stateCode} · ${model.fetch.written}", color = Muted)
            }
            model.fetch.error?.let { Text(it, color = Fault) }
            ViewerMenu(
                label = "State",
                options = model.states,
                selectedCode = model.stateCode,
                enabled = model.states.isNotEmpty() && !model.fetch.loading,
                onSelect = model::onStateSelected,
            )
            ViewerMenu(
                label = "LGA",
                options = model.lgas,
                selectedCode = model.lgaCode,
                enabled = model.downstreamOpen && model.lgas.isNotEmpty(),
                onSelect = model::onLgaSelected,
            )
            ViewerMenu(
                label = "Ward",
                options = model.wards,
                selectedCode = model.wardCode,
                enabled = model.downstreamOpen && model.wards.isNotEmpty(),
                onSelect = model::onWardSelected,
            )
            ViewerMenu(
                label = "Polling unit",
                options = model.units.map { NamedCode(it.puCode, it.puName) },
                selectedCode = model.unit?.puCode.orEmpty(),
                enabled = model.downstreamOpen && model.units.isNotEmpty(),
                onSelect = model::onPollingUnitSelected,
            )
            ViewerMenu(
                label = "Camera",
                options = model.cameras.map { NamedCode(it.deviceId, "live") },
                selectedCode = model.cameraId,
                enabled = model.unit != null,
                onSelect = model::onCameraSelected,
            )
            ViewerMenu(
                label = "Second camera",
                options = model.cameras
                    .filter { it.deviceId != model.cameraId }
                    .map { NamedCode(it.deviceId, "live") },
                selectedCode = model.secondCameraId,
                enabled = model.cameraId.isNotEmpty() && model.cameras.size > 1,
                onSelect = model::onSecondCameraSelected,
            )
            model.target?.let { Text("${it.puName} · ${it.delimitation} · ${it.cameraId}", color = Muted) }
        }
        val playing = model.target
        if (playing == null) {
            Text("Select a polling unit, then a live camera.", color = Muted)
        } else {
            key(playing.delimitation + "/" + playing.cameraId + "/" + playing.secondCameraId) {
                LowLatencyStreamPlayer(
                    primaryPlaylistUrl = playing.primaryUrl,
                    secondaryPlaylistUrl = playing.secondaryUrl,
                    chatFeedUrl = playing.chatUrl,
                    deviceId = deviceId,
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ViewerMenu(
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
