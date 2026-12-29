import Foundation

/// The same desk the website uses. Staff screens are not on this client.
struct DeskClient {
    var deskURL: String
    var idToken: () async -> String?

    func call(action: String, data: [String: Any] = [:]) async throws -> Any {
        let base = deskURL.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let root = URL(string: base + "/api/phone") else {
            throw DeskError.notConfigured
        }
        guard let token = await idToken() else { throw DeskError.signedOut }
        var request = URLRequest(url: root)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["action": action, "data": data])
        let (body, response) = try await URLSession.shared.data(for: request)
        let parsed = try JSONSerialization.jsonObject(with: body)
        if let http = response as? HTTPURLResponse, http.statusCode >= 400 {
            let message = (parsed as? [String: Any])?["error"] as? String ?? "The desk refused this request."
            throw DeskError.refused(message)
        }
        return parsed
    }
}

enum DeskError: Error, LocalizedError {
    case notConfigured
    case signedOut
    case refused(String)
    var errorDescription: String? {
        switch self {
        case .notConfigured: return "Set the desk URL before using the wallet."
        case .signedOut: return "Sign in before using the wallet."
        case .refused(let message): return message
        }
    }
}

let inecParties: [(String, String)] = [
    ("A", "Accord"), ("AA", "Action Alliance"), ("ADP", "Action Democratic Party"),
    ("APP", "Action Peoples Party"), ("AAC", "African Action Congress"),
    ("ADC", "African Democratic Congress"), ("APC", "All Progressives Congress"),
    ("APGA", "All Progressives Grand Alliance"), ("APM", "Allied Peoples Movement"),
    ("BP", "Boot Party"), ("DLA", "Democratic Leadership Alliance"), ("LP", "Labour Party"),
    ("NDP", "National Democratic Party"), ("NRM", "National Rescue Movement"),
    ("NNPP", "New Nigeria Peoples Party"), ("NDC", "Nigeria Democratic Congress"),
    ("PDP", "Peoples Democratic Party"), ("PRP", "Peoples Redemption Party"),
    ("SDP", "Social Democratic Party"), ("YPP", "Young Progressives Party"),
    ("YP", "Youth Party"), ("ZLP", "Zenith Labour Party"),
]
