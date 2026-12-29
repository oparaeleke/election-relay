import AVKit
import SwiftUI

struct GlobalViewerView: View {
    @ObservedObject var model: GlobalViewerModel

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Global viewer").font(.caption).foregroundStyle(.secondary)
            Button("Locate broadcast polling unit by GPS") { model.locateBroadcastUnit() }
            if model.loading { ProgressView(model.status) }
            if !model.status.isEmpty, !model.loading {
                Text(model.status).font(.caption).foregroundStyle(.secondary)
            }
            menu("State", rows: model.states.map { ($0.code, "\($0.code) · \($0.name)") }, enabled: !model.loading) {
                model.onStateSelected($0)
            }
            menu("LGA", rows: model.lgas.map { ($0.code, "\($0.code) · \($0.name)") }, enabled: model.unlocked) {
                model.onLgaSelected($0)
            }
            menu("Ward", rows: model.wards.map { ($0.wardCode, "\($0.wardCode) · \($0.name)") }, enabled: model.unlocked && !model.wards.isEmpty) {
                model.onWardSelected($0)
            }
            menu("Polling unit", rows: model.units.map { ($0.puCode, "\($0.number) · \($0.name)") }, enabled: model.unlocked && !model.units.isEmpty) {
                model.onPollingUnitSelected($0)
            }
            menu("Camera", rows: model.cameras.map { ($0.deviceId, $0.deviceId) }, enabled: !model.cameras.isEmpty) {
                model.onCameraSelected($0)
            }
            menu("Second camera", rows: model.cameras.filter { $0.deviceId != model.cameraId }.map { ($0.deviceId, $0.deviceId) }, enabled: !model.cameraId.isEmpty && model.cameras.count > 1) {
                model.onSecondCameraSelected($0)
            }
            if let target = model.target {
                Text("\(target.puName) · \(target.delimitation) · \(target.cameraId)").font(.caption)
                RelayPlayerView(player: model.player.primary)
                RelayPlayerView(player: model.player.secondary)
            } else {
                Text("Select a polling unit, then a live camera.").foregroundStyle(.secondary)
            }
        }
        .padding(12)
    }

    private func menu(_ title: String, rows: [(String, String)], enabled: Bool, onSelect: @escaping (String) -> Void) -> some View {
        Menu {
            ForEach(rows, id: \.0) { row in
                Button(row.1) { onSelect(row.0) }
            }
        } label: {
            Text(title).frame(maxWidth: .infinity, alignment: .leading)
        }
        .disabled(!enabled || rows.isEmpty)
    }
}

private struct RelayPlayerView: View {
    let player: AVPlayer?
    var body: some View {
        Group {
            if let player {
                VideoPlayer(player: player)
            } else {
                Color.black
            }
        }
        .frame(maxWidth: .infinity, minHeight: 160)
    }
}
