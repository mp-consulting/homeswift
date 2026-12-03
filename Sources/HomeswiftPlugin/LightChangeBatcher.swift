import Foundation
import NIOConcurrencyHelpers

/// Gathers a light's changes for a moment and hands them over together: the Home app writes a light's brightness,
/// hue and saturation of one change at the same time, and a bridge or hub takes them best as one command. Each write
/// waits for the command that carries it, so its error reaches HomeKit. Commands go one at a time, in order: changes made
/// while one is on its way gather into the next.
///
/// ```swift
/// let writer = LightChangeBatcher { changes in try await bridge.put(light, body(for: changes)) }
/// bulb[.hue]?.onWrite { value in try await writer.set(.hue(value.doubleValue ?? 0)) }
/// ```
public actor LightChangeBatcher {
    /// What HomeKit asks a light to change.
    public enum Change: Sendable, Equatable {
        case on(Bool)
        case brightness(Double)
        case hue(Double)
        case saturation(Double)
        case mirek(Int)
    }

    /// A moment's changes: a colour (hue, saturation) and a white (mirek) replace each other.
    public struct Changes: Sendable, Equatable {
        public var on: Bool?
        public var brightness: Double?
        public var hue: Double?
        public var saturation: Double?
        public var mirek: Int?

        public init(on: Bool? = nil, brightness: Double? = nil, hue: Double? = nil, saturation: Double? = nil, mirek: Int? = nil) {
            self.on = on
            self.brightness = brightness
            self.hue = hue
            self.saturation = saturation
            self.mirek = mirek
        }

        public var isEmpty: Bool { self == Changes() }

        public mutating func add(_ change: Change) {
            switch change {
            case .on(let value): on = value
            case .brightness(let value): brightness = value
            case .hue(let value): hue = value; mirek = nil
            case .saturation(let value): saturation = value; mirek = nil
            case .mirek(let value): mirek = value; hue = nil; saturation = nil
            }
        }
    }

    /// How long changes are gathered: the Home app's writes of one change arrive within a few milliseconds.
    public static let defaultWindow = Duration.milliseconds(30)

    private let window: Duration
    private let send: @Sendable (Changes) async throws -> Void
    private var pending = Changes()
    private var batch: Task<Void, any Error>?
    /// The command on its way, if any: the next one waits for it.
    private var inFlight: (id: Int, done: Task<Void, Never>)?
    private var commands = 0
    /// When the last command went, or came back if it has since: a poll or an event right after it may still carry the
    /// old values.
    public var lastSent: ContinuousClock.Instant? { sent.withLockedValue { $0 } }
    /// Behind a lock, so a state update can ask without a hop to the actor (`settling(within:)`).
    private nonisolated let sent = NIOLockedValueBox<ContinuousClock.Instant?>(nil)

    /// Whether a command went, or came back, within `window`: a poll or an event right after it may still carry the old
    /// values, so a plugin leaves those alone for that long. It counts from both ends because a command can wait its turn
    /// at a busy bridge longer than the window, and the device only starts to change once it is taken.
    public func isSettling(within window: Duration) -> Bool { settling(within: window) }

    /// `isSettling`, synchronously: for a state update that must decide in order, as the reports come.
    public nonisolated func settling(within window: Duration) -> Bool {
        sent.withLockedValue { $0 }.map { ContinuousClock.now - $0 < window } ?? false
    }

    public init(window: Duration = defaultWindow, send: @escaping @Sendable (Changes) async throws -> Void) {
        self.window = window
        self.send = send
    }

    /// Adds a change to the next command and waits for it to be sent.
    public func set(_ change: Change) async throws {
        pending.add(change)
        let task: Task<Void, any Error>
        if let batch {
            task = batch
        } else {
            task = Task {
                try await Task.sleep(for: window)
                try await self.flush()
            }
            batch = task
        }
        try await task.value
    }

    private func flush() async throws {
        // One command at a time, in order: wait for the one on its way, or a busy bridge could take the older one last
        // (the Home app's colour after Adaptive Lighting's white). Changes made meanwhile join this one.
        if let previous = inFlight { await previous.done.value }
        let changes = pending
        pending = Changes()
        batch = nil
        guard !changes.isEmpty else { return }
        commands += 1
        let id = commands
        let send = send
        let command = Task { try await send(changes) }
        inFlight = (id, Task { _ = try? await command.value })
        sent.withLockedValue { $0 = .now }
        defer {
            // Again once it comes back, failed or not (a timeout may still have reached the device).
            sent.withLockedValue { $0 = .now }
            if inFlight?.id == id { inFlight = nil }
        }
        try await command.value
    }
}
