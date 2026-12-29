import Combine
import Foundation

struct LiveCamera: Equatable, Identifiable {
    var id: String { deviceId }
    let deviceId: String
    let updatedAt: TimeInterval
}

struct StreamTarget: Equatable {
    let delimitation: String
    let puName: String
    let cameraId: String
    let secondCameraId: String
    let primaryURL: URL?
    let secondaryURL: URL?
    let chatURL: URL?
}

enum MonitorError: Error, LocalizedError {
    case index
    case http(Int)
    case mismatch(String)
    case registry
    var errorDescription: String? {
        switch self {
        case .index: return "The state index could not be read."
        case .http(let code): return "State download failed (\(code))."
        case .mismatch(let code): return "The file was not state \(code)."
        case .registry: return "JURISDICTION_REGISTRY_BASE_URL is not set."
        }
    }
}

@MainActor
final class GlobalViewerModel: ObservableObject {
    @Published private(set) var states: [StateRow] = []
    @Published private(set) var lgas: [LgaRow] = []
    @Published private(set) var wards: [WardRow] = []
    @Published private(set) var units: [UnitRow] = []
    @Published private(set) var cameras: [LiveCamera] = []
    @Published private(set) var cameraId = ""
    @Published private(set) var secondCameraId = ""
    @Published private(set) var stateCode = ""
    @Published private(set) var lgaCode = ""
    @Published private(set) var wardCode = ""
    @Published private(set) var loading = false
    @Published private(set) var unlocked = false
    @Published private(set) var status = ""
    @Published private(set) var target: StreamTarget?
    let player = RelayPlayerController()

    private let store: JurisdictionStore
    private let registryBase: String
    private let primaryBase: String
    private let secondaryBase: String
    private let chatBase: String
    private var bag = Set<AnyCancellable>()
    private var wardWatch: AnyCancellable?
    private var unitWatch: AnyCancellable?
    private var rosterTask: Task<Void, Never>?
    private let changes = PassthroughSubject<Void, Never>()

    init(store: JurisdictionStore, registryBase: String, primaryBase: String, secondaryBase: String, chatBase: String) {
        self.store = store
        self.registryBase = registryBase
        self.primaryBase = primaryBase
        self.secondaryBase = secondaryBase
        self.chatBase = chatBase
        states = Self.loadIndex()
    }

    func locateBroadcastUnit() {
        status = "Finding the polling unit from GPS."
        Task {
            let fix = await BroadcastLocator().locate()
            guard let fix else {
                status = "GPS did not return a fix."
                return
            }
            guard let unit = store.nearestUnit(latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude) else {
                status = "No polling unit within 200 m."
                return
            }
            let allowed = await BroadcastLocation.gpsRequired(wardId: unit.wardId)
            if !allowed {
                status = "GPS location is off for this area. Choose the polling unit from the list."
                return
            }
            units = [unit]
            onPollingUnitSelected(unit.puCode)
            status = "GPS located \(unit.name)."
        }
    }

    func onStateSelected(_ rawCode: String) {
        let code = pad(rawCode, 2)
        stateCode = code
        lgaCode = ""
        wardCode = ""
        lgas = []
        wards = []
        units = []
        cameras = []
        cameraId = ""
        secondCameraId = ""
        unlocked = false
        target = nil
        player.stop()
        bag.removeAll()
        wardWatch = nil
        unitWatch = nil
        rosterTask?.cancel()
        loading = true
        status = store.hasState(code) ? "State \(code) is already on this phone." : "Downloading state \(code)."
        Task { await fetchIfMissing(code) }
    }

    func onLgaSelected(_ code: String) {
        lgaCode = code
        wardCode = ""
        units = []
        cameras = []
        cameraId = ""
        secondCameraId = ""
        target = nil
        player.stop()
        rosterTask?.cancel()
        let state = stateCode
        wardWatch = changes
            .prepend(())
            .map { [store] in store.wards(for: code, stateCode: state) }
            .receive(on: DispatchQueue.main)
            .sink { [weak self] rows in self?.wards = rows }
    }

    func onWardSelected(_ code: String) {
        wardCode = code
        let wardId = "\(stateCode)/\(lgaCode)/\(code)"
        cameras = []
        cameraId = ""
        secondCameraId = ""
        target = nil
        player.stop()
        rosterTask?.cancel()
        unitWatch = changes
            .prepend(())
            .map { [store] in store.units(for: wardId) }
            .receive(on: DispatchQueue.main)
            .sink { [weak self] rows in self?.units = rows }
    }

    func onPollingUnitSelected(_ puCode: String) {
        guard let unit = units.first(where: { $0.puCode == puCode }) else { return }
        let delimitation = unit.delimitation.isEmpty ? unit.puCode : unit.delimitation
        selectedUnitCode = puCode
        cameras = []
        cameraId = ""
        secondCameraId = ""
        target = nil
        player.stop()
        watchRoster(delimitation)
    }

    func onCameraSelected(_ deviceId: String) {
        cameraId = deviceId
        if secondCameraId == deviceId { secondCameraId = "" }
        publishTarget()
    }

    func onSecondCameraSelected(_ deviceId: String) {
        secondCameraId = deviceId == cameraId ? "" : deviceId
        publishTarget()
    }

    private func publishTarget() {
        guard let unit = units.first(where: { $0.puCode == selectedUnitCode }) ?? units.first(where: { delimitationOf($0) == lastDelimitation }) else {
            return
        }
        let delimitation = delimitationOf(unit)
        guard !cameraId.isEmpty else {
            target = nil
            player.stop()
            return
        }
        let second = secondCameraId == cameraId ? "" : secondCameraId
        let next = StreamTarget(
            delimitation: delimitation,
            puName: unit.name,
            cameraId: cameraId,
            secondCameraId: second,
            primaryURL: Self.cameraFeed(primaryBase, delimitation, cameraId),
            secondaryURL: second.isEmpty ? nil : Self.cameraFeed(primaryBase, delimitation, second),
            chatURL: Self.feed(chatBase, delimitation, "chat.json")
        )
        target = next
        player.retarget(primary: next.primaryURL, secondary: next.secondaryURL)
    }

    private var selectedUnitCode = ""
    private var lastDelimitation = ""

    private func delimitationOf(_ unit: UnitRow) -> String {
        unit.delimitation.isEmpty ? unit.puCode : unit.delimitation
    }

    private func watchRoster(_ delimitation: String) {
        lastDelimitation = delimitation
        rosterTask?.cancel()
        rosterTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.loadRoster(delimitation)
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
        }
    }

    private func loadRoster(_ delimitation: String) async {
        guard let url = Self.rosterURL(primaryBase, delimitation) else { return }
        do {
            let (data, response) = try await URLSession.shared.data(from: url)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard status == 200,
                  let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let rows = root["cameras"] as? [[String: Any]] else {
                return
            }
            let parsed = rows.compactMap { row -> LiveCamera? in
                let id = string(row["deviceId"])
                guard !id.isEmpty else { return nil }
                return LiveCamera(deviceId: id, updatedAt: (row["updatedAt"] as? NSNumber)?.doubleValue ?? 0)
            }
            cameras = parsed
            if !cameraId.isEmpty && !parsed.contains(where: { $0.deviceId == cameraId }) {
                cameraId = ""
                secondCameraId = ""
                target = nil
                player.stop()
            } else if !secondCameraId.isEmpty && !parsed.contains(where: { $0.deviceId == secondCameraId }) {
                secondCameraId = ""
                publishTarget()
            }
        } catch {
            status = error.localizedDescription
        }
    }

    private func fetchIfMissing(_ code: String) async {
        do {
            if !store.hasState(code) {
                let parsed = try await Self.download(registryBase: registryBase, code: code)
                try store.replace(state: parsed.state, lgas: parsed.lgas, wards: parsed.wards, units: parsed.units)
            }
            let rows = store.lgas(for: code)
            lgas = rows
            unlocked = true
            loading = false
            status = "\(rows.count) LGAs"
            changes.send(())
        } catch {
            loading = false
            unlocked = false
            status = error.localizedDescription
        }
    }

    private static func loadIndex() -> [StateRow] {
        guard let url = Bundle.main.url(forResource: "state_index", withExtension: "json", subdirectory: "jurisdictions")
            ?? Bundle.main.url(forResource: "state_index", withExtension: "json") else {
            return []
        }
        guard let data = try? Data(contentsOf: url),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return rows.compactMap { row in
            let code = pad(string(row["code"]), 2)
            let name = string(row["name"]).trimmingCharacters(in: .whitespaces)
            guard !code.isEmpty, !name.isEmpty else { return nil }
            return StateRow(code: code, name: name)
        }
    }

    private static func download(registryBase: String, code: String) async throws -> ParsedState {
        let base = registryBase.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !base.isEmpty, let url = URL(string: "\(base)/state_\(code).json") else {
            throw MonitorError.registry
        }
        let (temp, response) = try await URLSession.shared.download(from: url)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw MonitorError.http(status) }
        let data = try Data(contentsOf: temp)
        let parsed = try parse(data, expected: code)
        try? FileManager.default.removeItem(at: temp)
        return parsed
    }

    private static func cameraFeed(_ configured: String, _ delimitation: String, _ deviceId: String) -> URL? {
        guard let root = directory(configured) else { return nil }
        let unit = delimitation.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !unit.isEmpty, !deviceId.isEmpty,
              let camera = deviceId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            return nil
        }
        return URL(string: "\(root)/\(unit)/\(camera)/primary.m3u8")
    }

    private static func rosterURL(_ configured: String, _ delimitation: String) -> URL? {
        let trimmed = configured.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let schemeRange = trimmed.range(of: "://") else { return nil }
        let host = trimmed[schemeRange.upperBound...].prefix { $0 != "/" }
        let unit = delimitation.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !host.isEmpty, !unit.isEmpty else { return nil }
        return URL(string: "\(trimmed[..<schemeRange.upperBound])\(host)/roster/\(unit)")
    }

    private static func directory(_ configured: String) -> String? {
        var path = configured.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !path.isEmpty else { return nil }
        if let query = path.firstIndex(of: "?") { path = String(path[..<query]) }
        if path.hasSuffix("/") { path.removeLast() }
        if path.hasSuffix(".m3u8") || path.hasSuffix(".json") {
            path = (path as NSString).deletingLastPathComponent
        }
        return path
    }

    private static func feed(_ configured: String, _ delimitation: String, _ file: String) -> URL? {
        guard let root = directory(configured) else { return nil }
        let unit = delimitation.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !unit.isEmpty else { return nil }
        return URL(string: "\(root)/\(unit)/\(file)")
    }
}

private struct ParsedState {
    let state: StateRow
    let lgas: [LgaRow]
    let wards: [WardRow]
    let units: [UnitRow]
}

private func parse(_ data: Data, expected: String) throws -> ParsedState {
    guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
          let state = root["state"] as? [String: Any] else {
        throw MonitorError.mismatch(expected)
    }
    let stateName = string(state["name"])
    var lgas: [LgaRow] = []
    var wards: [WardRow] = []
    var units: [UnitRow] = []
    let lgaNodes = state["lgas"] as? [[String: Any]] ?? []
    for lga in lgaNodes {
        let lgaCode = pad(string(lga["abbreviation"]).isEmpty ? string(lga["id"]) : string(lga["abbreviation"]), 2)
        let lgaName = string(lga["name"])
        lgas.append(LgaRow(code: lgaCode, stateCode: expected, name: lgaName))
        let wardNodes = lga["wards"] as? [[String: Any]] ?? []
        for ward in wardNodes {
            let wardCode = pad(string(ward["abbreviation"]).isEmpty ? string(ward["id"]) : string(ward["abbreviation"]), 2)
            let wardId = "\(expected)/\(lgaCode)/\(wardCode)"
            wards.append(WardRow(wardId: wardId, lgaCode: lgaCode, name: string(ward["name"])))
            let puNodes = ward["pollingUnits"] as? [[String: Any]] ?? []
            for pu in puNodes {
                let number = pad(string(pu["units"]).isEmpty ? string(pu["abbreviation"]) : string(pu["units"]), 3)
                let delimitation = string(pu["delimitation"]).isEmpty ? "\(wardId)/\(number)" : string(pu["delimitation"])
                let puCode = delimitation.hasPrefix("\(wardId)/") ? delimitation : "\(wardId)/\(number)"
                if !puCode.hasPrefix("\(expected)/") { throw MonitorError.mismatch(expected) }
                units.append(
                    UnitRow(
                        puCode: puCode,
                        wardId: wardId,
                        number: number,
                        name: string(pu["name"]),
                        delimitation: delimitation,
                        latitude: 0,
                        longitude: 0
                    )
                )
            }
        }
    }
    if units.isEmpty { throw StoreError.empty }
    return ParsedState(state: StateRow(code: expected, name: stateName), lgas: lgas, wards: wards, units: units)
}

private func string(_ value: Any?) -> String {
    switch value {
    case let text as String: return text
    case let number as NSNumber: return number.stringValue
    default: return ""
    }
}

private func pad(_ raw: String, _ width: Int) -> String {
    let trimmed = raw.trimmingCharacters(in: .whitespaces)
    guard !trimmed.isEmpty else { return String(repeating: "0", count: width) }
    if trimmed.allSatisfy(\.isNumber) { return String(repeating: "0", count: max(0, width - trimmed.count)) + trimmed }
    return trimmed
}
