import Foundation
import NIOConcurrencyHelpers

/// Keeps what a plugin sent to a device in place while its reads may not show it yet. A cloud answers reads with the
/// old value for a while after a command (longer for a unit that has just come back online, or one a hub relays), and
/// a plugin that shows every read as it comes undoes the change in HomeKit: a scene turns a unit on, and the next read
/// shows it off. A read that agrees ends the hold; one that disagrees is set aside until `hold` has passed since the
/// device took the write, then wins, as the device did not take the change. The device's own report of a change (a
/// push the plugin knows is fresh, such as a webhook the device fires) ends the hold: `reported`.
///
/// ```swift
/// let held = WriteHold<String, Bool>(hold: WriteHold<String, Bool>.cloud)
/// try await held.sending(true, for: output) { try await api.set(output, on: true) }
/// // On each read:
/// outlet.on = held.shown(reported, for: output) { written, read in
///     logger.warning("\(name) did not take a change: \(output) is still \(read), not \(written)")
/// }
/// ```
public final class WriteHold<Key: Hashable & Sendable, Value: Equatable & Sendable>: Sendable {
    /// What a read comes to.
    public enum Reading: Sendable, Equatable {
        /// Nothing written lately, or the read shows the write: the read stands.
        case read(Value)
        /// The read disagrees with a recent write: the written value stands.
        case held(Value)
        /// The read still disagrees once the hold is over: the device did not take the write, and the read stands.
        case notTaken(written: Value, read: Value)

        /// The value to show.
        public var value: Value {
            switch self {
            case .read(let value), .held(let value): value
            case .notTaken(_, let read): read
            }
        }
    }

    /// A cloud's hold: Onecta, ThinQ and the like show a command back within a minute, most often seconds.
    public static var cloud: Duration { .seconds(90) }

    /// How long after the hold a read that still disagrees says the device did not take the write. A write no read
    /// looked at for longer (the device stopped reporting that value, a mode change hid it) is dropped without a
    /// word: a read hours later says nothing about it.
    public static var notTakenWindow: Duration { .seconds(600) }

    public let hold: Duration
    private let matches: @Sendable (_ written: Value, _ read: Value) -> Bool
    private let now: @Sendable () -> ContinuousClock.Instant
    private let writes = NIOLockedValueBox<[Key: Write]>([:])
    private let sequence = NIOLockedValueBox<UInt64>(0)

    private struct Write {
        var value: Value
        var at: ContinuousClock.Instant
        var id: UInt64
    }

    /// `now` is the clock the hold is measured on, which tests move; `matches` says when a read shows a written value
    /// (a device that rounds a setpoint, or reports a number as text, gives it back changed).
    public init(
        hold: Duration,
        now: @escaping @Sendable () -> ContinuousClock.Instant = { .now },
        matches: @escaping @Sendable (_ written: Value, _ read: Value) -> Bool = { $0 == $1 }
    ) {
        self.hold = hold
        self.matches = matches
        self.now = now
    }

    /// The device took a write (or the plugin sent it and shows it): reads that disagree are set aside for `hold`.
    public func wrote(_ value: Value, for key: Key) {
        _ = record(value, for: key)
    }

    /// Sends `value` with `send`, holding it from before the send, so a read that lands while it is on its way does
    /// not undo it, and again for `hold` from when the send returns. A send that fails forgets it, unless a newer
    /// write to `key` replaced it meanwhile.
    public func sending<T>(_ value: Value, for key: Key, _ send: () async throws -> T) async rethrows -> T {
        let id = record(value, for: key)
        do {
            let result = try await send()
            let at = now()
            writes.withLockedValue { writes in
                if writes[key]?.id == id { writes[key]?.at = at }
            }
            return result
        } catch {
            writes.withLockedValue { writes in
                if writes[key]?.id == id { writes[key] = nil }
            }
            throw error
        }
    }

    /// Forgets a write: its send failed, or something authoritative (the device's own push) said otherwise.
    public func forget(_ key: Key) {
        _ = writes.withLockedValue { $0.removeValue(forKey: key) }
    }

    /// The device's own report of `key`, one the plugin knows is fresh: it ends the hold and stands.
    @discardableResult
    public func reported(_ value: Value, for key: Key) -> Value {
        forget(key)
        return value
    }

    /// What a read of `key` comes to; a read that agrees, or one after the hold, ends the hold.
    public func reading(_ read: Value, for key: Key) -> Reading {
        let now = now()
        return writes.withLockedValue { writes in
            guard let write = writes[key] else { return .read(read) }
            if matches(write.value, read) {
                writes[key] = nil
                return .read(read)
            }
            let age = now - write.at
            if age < hold { return .held(write.value) }
            writes[key] = nil
            return age < hold + Self.notTakenWindow ? .notTaken(written: write.value, read: read) : .read(read)
        }
    }

    /// The value to show for a read of `key`: the read, or a write it does not show yet. `notTaken` is called once,
    /// when the hold is over and the read still disagrees, for the plugin's warning.
    public func shown(_ read: Value, for key: Key, notTaken: (_ written: Value, _ read: Value) -> Void) -> Value {
        let reading = reading(read, for: key)
        if case .notTaken(let written, let read) = reading { notTaken(written, read) }
        return reading.value
    }

    /// Whether a write to `key` waits for a read to settle it: one that shows it, or says it was not taken once the
    /// hold is over. A plugin that skips reads it saw already (a version it applied) reads `key` again while true.
    public func isHolding(_ key: Key) -> Bool { writes.withLockedValue { $0[key] != nil } }

    /// Whether any write waits for a read to settle it.
    public var isHoldingAny: Bool { writes.withLockedValue { !$0.isEmpty } }

    /// The value written to `key` that stands, while its hold runs: what to show of `key` without a read.
    public func written(_ key: Key) -> Value? {
        let now = now()
        return writes.withLockedValue { writes in
            guard let write = writes[key], now - write.at < hold else { return nil }
            return write.value
        }
    }

    /// The keys with a write reads have not shown yet.
    public var keys: [Key] { writes.withLockedValue { Array($0.keys) } }

    private func record(_ value: Value, for key: Key) -> UInt64 {
        let id = sequence.withLockedValue { $0 += 1; return $0 }
        let at = now()
        writes.withLockedValue { $0[key] = Write(value: value, at: at, id: id) }
        return id
    }
}
