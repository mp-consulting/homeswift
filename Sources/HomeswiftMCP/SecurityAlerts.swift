import Foundation
import Homeswift

/// The security states a notification is about, read from an accessory's services each minute: a lock that reports
/// itself jammed, an alarm (a Security System) that went off, and a door or gate (a Garage Door Opener, a Door) left
/// open. A jam and an alarm go out at the next look; an open door only once it has stayed open `openGrace`. Each one
/// is notified once while it lasts: it goes out again only after the state cleared and came back.
enum SecurityAlerts {
    /// How long a door or gate stays open before it was "left open".
    static let openGrace: TimeInterval = 10 * 60

    struct Alert: Equatable, Sendable {
        var event: NotificationEvent
        /// The accessory's id and the service's iid: one alert per lock, alarm or door.
        var key: String
        /// The service's own name when it has one ("Garage"), else nil (the accessory's name says it).
        var serviceName: String?
    }

    /// What `accessory` reports now.
    static func current(_ accessory: Accessory) -> [Alert] {
        accessory.services.compactMap { service -> Alert? in
            let key = "\(accessory.id)#\(service.iid)"
            let name = (service[.configuredName]?.value.stringValue ?? service[.name]?.value.stringValue).flatMap { $0.isEmpty ? nil : $0 }
            let uuid = service.type.uuid
            if uuid == ServiceType.lockMechanism.uuid || uuid == ServiceType.garageDoorOpener.uuid,
               service[.lockCurrentState]?.value.intValue == HAPConstants.LockCurrentState.jammed {
                return Alert(event: .lockJammed, key: key, serviceName: name)
            }
            if uuid == ServiceType.securitySystem.uuid,
               service[.securitySystemCurrentState]?.value.intValue == HAPConstants.SecuritySystemCurrentState.alarmTriggered {
                return Alert(event: .alarmTriggered, key: key, serviceName: name)
            }
            if uuid == ServiceType.garageDoorOpener.uuid, service[.currentDoorState]?.value.intValue == HAPConstants.CurrentDoorState.open {
                return Alert(event: .doorLeftOpen, key: key, serviceName: name)
            }
            if uuid == ServiceType.door.uuid, let position = service[.currentPosition]?.value.intValue, position > 0 {
                return Alert(event: .doorLeftOpen, key: key, serviceName: name)
            }
            return nil
        }
    }

    /// How long a state lasts before it is notified.
    static func grace(_ event: NotificationEvent) -> TimeInterval { event == .doorLeftOpen ? openGrace : 0 }

    /// The alerts due now among `alerts` (what the accessories report), keeping in `seen` since when each was seen
    /// and whether it went out. One no longer reported is forgotten, so its return is notified again.
    static func due(_ alerts: [Alert], seen: inout [String: (since: Date, notified: Bool)], now: Date) -> [Alert] {
        let keys = Set(alerts.map { "\($0.event.rawValue):\($0.key)" })
        seen = seen.filter { keys.contains($0.key) }
        var due: [Alert] = []
        for alert in alerts {
            let key = "\(alert.event.rawValue):\(alert.key)"
            let entry = seen[key] ?? (now, false)
            if !entry.notified, now.timeIntervalSince(entry.since) >= grace(alert.event) {
                seen[key] = (entry.since, true)
                due.append(alert)
            } else {
                seen[key] = entry
            }
        }
        return due
    }
}
