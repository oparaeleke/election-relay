import AVFoundation
import Foundation

/// Drops both AVPlayer items before a new delimitation is attached.
final class RelayPlayerController: ObservableObject {
    @Published private(set) var primary: AVPlayer?
    @Published private(set) var secondary: AVPlayer?

    func retarget(primary primaryURL: URL?, secondary secondaryURL: URL?) {
        stop()
        if let primaryURL {
            let player = AVPlayer(url: primaryURL)
            player.automaticallyWaitsToMinimizeStalling = false
            player.play()
            primary = player
        }
        if let secondaryURL {
            let player = AVPlayer(url: secondaryURL)
            player.isMuted = true
            player.automaticallyWaitsToMinimizeStalling = false
            player.play()
            secondary = player
        }
    }

    func stop() {
        primary?.pause()
        secondary?.pause()
        primary?.replaceCurrentItem(with: nil)
        secondary?.replaceCurrentItem(with: nil)
        primary = nil
        secondary = nil
    }
}
