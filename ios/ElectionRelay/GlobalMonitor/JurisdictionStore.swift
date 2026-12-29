import Foundation
import SQLite3

struct StateRow: Identifiable, Equatable {
    var id: String { code }
    let code: String
    let name: String
}

struct LgaRow: Identifiable, Equatable {
    var id: String { "\(stateCode)/\(code)" }
    let code: String
    let stateCode: String
    let name: String
}

struct WardRow: Identifiable, Equatable {
    var id: String { wardId }
    let wardId: String
    let lgaCode: String
    let name: String
    var wardCode: String { wardId.split(separator: "/").last.map(String.init) ?? wardId }
}

struct UnitRow: Identifiable, Equatable {
    var id: String { puCode }
    let puCode: String
    let wardId: String
    let number: String
    let name: String
    let delimitation: String
    let latitude: Double
    let longitude: Double
}

enum StoreError: Error, LocalizedError {
    case open(String)
    case sql(String)
    case empty
    var errorDescription: String? {
        switch self {
        case .open(let message), .sql(let message): return message
        case .empty: return "State file contained no polling units."
        }
    }
}

/// One SQLite file. A state replace runs inside a single transaction so a
/// failed parse or a killed process never leaves half a state on disk.
final class JurisdictionStore {
    private var db: OpaquePointer?
    private let queue = DispatchQueue(label: "gov.election.relay.jurisdictions")

    init(path: String) throws {
        var handle: OpaquePointer?
        if sqlite3_open(path, &handle) != SQLITE_OK {
            throw StoreError.open("Could not open \(path).")
        }
        db = handle
        try exec("PRAGMA journal_mode=WAL;")
        try exec(
            """
            CREATE TABLE IF NOT EXISTS states (state_code TEXT PRIMARY KEY, state_name TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS lgas (
              state_code TEXT NOT NULL, lga_code TEXT NOT NULL, lga_name TEXT NOT NULL,
              PRIMARY KEY (state_code, lga_code));
            CREATE TABLE IF NOT EXISTS wards (
              ward_id TEXT PRIMARY KEY, lga_code TEXT NOT NULL, ward_name TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS polling_units (
              pu_code TEXT PRIMARY KEY, ward_id TEXT NOT NULL, pu_number TEXT NOT NULL,
              pu_name TEXT NOT NULL, delimitation TEXT NOT NULL,
              latitude REAL NOT NULL, longitude REAL NOT NULL);
            CREATE INDEX IF NOT EXISTS idx_lgas_state ON lgas(state_code);
            CREATE INDEX IF NOT EXISTS idx_wards_lga ON wards(lga_code);
            CREATE INDEX IF NOT EXISTS idx_units_ward ON polling_units(ward_id);
            """
        )
    }

    func hasState(_ code: String) -> Bool {
        queue.sync { count("SELECT COUNT(*) FROM lgas WHERE state_code = ?;", bindings: [code]) > 0 }
    }

    func lgas(for stateCode: String) -> [LgaRow] {
        queue.sync { queryLgas(stateCode) }
    }

    func wards(for lgaCode: String, stateCode: String) -> [WardRow] {
        queue.sync {
            queryWards(lgaCode).filter { $0.wardId.hasPrefix("\(stateCode)/\(lgaCode)/") }
        }
    }

    func units(for wardId: String) -> [UnitRow] {
        queue.sync { queryUnits(wardId) }
    }

    func replace(state: StateRow, lgas: [LgaRow], wards: [WardRow], units: [UnitRow]) throws {
        if units.isEmpty { throw StoreError.empty }
        var caught: Error?
        queue.sync {
            do {
                try exec("BEGIN IMMEDIATE;")
                try exec("DELETE FROM polling_units WHERE ward_id LIKE ?;", bindings: ["\(state.code)/%"])
                try exec("DELETE FROM wards WHERE ward_id LIKE ?;", bindings: ["\(state.code)/%"])
                try exec("DELETE FROM lgas WHERE state_code = ?;", bindings: [state.code])
                try exec("DELETE FROM states WHERE state_code = ?;", bindings: [state.code])
                try exec("INSERT INTO states(state_code, state_name) VALUES(?, ?);", bindings: [state.code, state.name])
                for row in lgas {
                    try exec(
                        "INSERT INTO lgas(state_code, lga_code, lga_name) VALUES(?, ?, ?);",
                        bindings: [row.stateCode, row.code, row.name]
                    )
                }
                for row in wards {
                    try exec(
                        "INSERT INTO wards(ward_id, lga_code, ward_name) VALUES(?, ?, ?);",
                        bindings: [row.wardId, row.lgaCode, row.name]
                    )
                }
                var offset = 0
                while offset < units.count {
                    let end = min(offset + 5_000, units.count)
                    for row in units[offset..<end] {
                        try exec(
                            """
                            INSERT INTO polling_units(pu_code, ward_id, pu_number, pu_name, delimitation, latitude, longitude)
                            VALUES(?, ?, ?, ?, ?, ?, ?);
                            """,
                            bindings: [
                                row.puCode, row.wardId, row.number, row.name, row.delimitation,
                                String(row.latitude), String(row.longitude),
                            ]
                        )
                    }
                    offset = end
                }
                try exec("COMMIT;")
            } catch {
                sqlite3_exec(db, "ROLLBACK;", nil, nil, nil)
                caught = error
            }
        }
        if let caught { throw caught }
    }

    private func queryLgas(_ stateCode: String) -> [LgaRow] {
        var statement: OpaquePointer?
        defer { sqlite3_finalize(statement) }
        guard sqlite3_prepare_v2(db, "SELECT lga_code, state_code, lga_name FROM lgas WHERE state_code = ? ORDER BY lga_code;", -1, &statement, nil) == SQLITE_OK else {
            return []
        }
        bind(statement, [stateCode])
        var rows: [LgaRow] = []
        while sqlite3_step(statement) == SQLITE_ROW {
            rows.append(LgaRow(code: text(statement, 0), stateCode: text(statement, 1), name: text(statement, 2)))
        }
        return rows
    }

    func nearestUnit(latitude: Double, longitude: Double, radius: Double = 200) -> UnitRow? {
        var statement: OpaquePointer?
        defer { sqlite3_finalize(statement) }
        let sql = "SELECT pu_code, ward_id, pu_number, pu_name, delimitation, latitude, longitude FROM polling_units WHERE latitude != 0 OR longitude != 0;"
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return nil }
        var best: (UnitRow, Double)?
        while sqlite3_step(statement) == SQLITE_ROW {
            let row = UnitRow(
                puCode: text(statement, 0),
                wardId: text(statement, 1),
                number: text(statement, 2),
                name: text(statement, 3),
                delimitation: text(statement, 4),
                latitude: sqlite3_column_double(statement, 5),
                longitude: sqlite3_column_double(statement, 6)
            )
            let distance = Self.meters(latitude, longitude, row.latitude, row.longitude)
            if distance <= radius && (best == nil || distance < best!.1) {
                best = (row, distance)
            }
        }
        return best?.0
    }

    private static func meters(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
        let earth = 6_371_000.0
        let dLat = (lat2 - lat1) * .pi / 180
        let dLon = (lon2 - lon1) * .pi / 180
        let a = pow(sin(dLat / 2), 2) + cos(lat1 * .pi / 180) * cos(lat2 * .pi / 180) * pow(sin(dLon / 2), 2)
        return 2 * earth * asin(min(1, sqrt(a)))
    }

    private func queryWards(_ lgaCode: String) -> [WardRow] {
        var statement: OpaquePointer?
        defer { sqlite3_finalize(statement) }
        guard sqlite3_prepare_v2(db, "SELECT ward_id, lga_code, ward_name FROM wards WHERE lga_code = ? ORDER BY ward_id;", -1, &statement, nil) == SQLITE_OK else {
            return []
        }
        bind(statement, [lgaCode])
        var rows: [WardRow] = []
        while sqlite3_step(statement) == SQLITE_ROW {
            rows.append(WardRow(wardId: text(statement, 0), lgaCode: text(statement, 1), name: text(statement, 2)))
        }
        return rows
    }

    private func queryUnits(_ wardId: String) -> [UnitRow] {
        var statement: OpaquePointer?
        defer { sqlite3_finalize(statement) }
        guard sqlite3_prepare_v2(db, "SELECT pu_code, ward_id, pu_number, pu_name, delimitation, latitude, longitude FROM polling_units WHERE ward_id = ? ORDER BY pu_number;", -1, &statement, nil) == SQLITE_OK else {
            return []
        }
        bind(statement, [wardId])
        var rows: [UnitRow] = []
        while sqlite3_step(statement) == SQLITE_ROW {
            rows.append(
                UnitRow(
                    puCode: text(statement, 0),
                    wardId: text(statement, 1),
                    number: text(statement, 2),
                    name: text(statement, 3),
                    delimitation: text(statement, 4),
                    latitude: sqlite3_column_double(statement, 5),
                    longitude: sqlite3_column_double(statement, 6)
                )
            )
        }
        return rows
    }

    private func count(_ sql: String, bindings: [String]) -> Int {
        var statement: OpaquePointer?
        defer { sqlite3_finalize(statement) }
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return 0 }
        bind(statement, bindings)
        guard sqlite3_step(statement) == SQLITE_ROW else { return 0 }
        return Int(sqlite3_column_int(statement, 0))
    }

    private func exec(_ sql: String, bindings: [String] = []) throws {
        if bindings.isEmpty {
            if sqlite3_exec(db, sql, nil, nil, nil) != SQLITE_OK {
                throw StoreError.sql(String(cString: sqlite3_errmsg(db)))
            }
            return
        }
        var statement: OpaquePointer?
        defer { sqlite3_finalize(statement) }
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else {
            throw StoreError.sql(String(cString: sqlite3_errmsg(db)))
        }
        bind(statement, bindings)
        if sqlite3_step(statement) != SQLITE_DONE {
            throw StoreError.sql(String(cString: sqlite3_errmsg(db)))
        }
    }

    private func bind(_ statement: OpaquePointer?, _ values: [String]) {
        for (index, value) in values.enumerated() {
            sqlite3_bind_text(statement, Int32(index + 1), value, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self))
        }
    }

    private func text(_ statement: OpaquePointer?, _ index: Int32) -> String {
        guard let pointer = sqlite3_column_text(statement, index) else { return "" }
        return String(cString: pointer)
    }

    deinit { sqlite3_close(db) }
}
