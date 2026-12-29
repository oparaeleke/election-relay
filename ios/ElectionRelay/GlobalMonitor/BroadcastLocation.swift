import CoreLocation
import Foundation

enum BroadcastLocation {
    /// Website origin, no trailing slash. Empty means GPS stays on.
    static var deskURL = ""

    static func gpsRequired(wardId: String) async -> Bool {
        let base = deskURL.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !base.isEmpty else { return true }
        let ward = wardId.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? wardId
        guard let url = URL(string: "\(base)/api/gps-policy?ward=\(ward)") else { return true }
        do {
            let (data, _) = try await URLSession.shared.data(from: url)
            let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            return json?["gps"] as? Bool ?? true
        } catch {
            return true
        }
    }
}

final class BroadcastLocator: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var continuation: CheckedContinuation<CLLocation?, Never>?

    func locate() async -> CLLocation? {
        manager.delegate = self
        manager.requestWhenInUseAuthorization()
        return await withCheckedContinuation { continuation in
            self.continuation = continuation
            manager.requestLocation()
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        continuation?.resume(returning: locations.last)
        continuation = nil
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        continuation?.resume(returning: nil)
        continuation = nil
    }
}
