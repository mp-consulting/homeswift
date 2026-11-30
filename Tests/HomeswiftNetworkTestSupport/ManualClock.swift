import Foundation
import HomeswiftPlugin
import NIOConcurrencyHelpers

/// A clock that moves only when the test says: a sleeper wakes when `advance(by:)` reaches its time, and throws
/// `CancellationError` when its task is cancelled. A plugin's debounce or gathering on it lets through what the order of
/// writes and advances says, however busy the machine is.
///
/// ```swift
/// let clock = ManualClock()
/// let climate = ClimateController(..., window: .milliseconds(60), clock: clock.timerClock) { ... }
/// clock.advance(by: .milliseconds(60))
/// ```
public final class ManualClock: Sendable {
    private struct Sleeper {
        var id: Int
        var until: Duration
        var wake: CheckedContinuation<Void, any Error>
    }

    private struct State {
        var now: Duration = .zero
        /// Sleeps begun, cancelled ones too: the last one's id.
        var nextID = 0
        var sleepers: [Sleeper] = []
        /// Sleeps cancelled before they were registered.
        var cancelled: Set<Int> = []
    }

    private let state = NIOLockedValueBox(State())

    public init() {}

    /// How long the clock has been moved.
    public var now: Duration { state.withLockedValue { $0.now } }

    /// How many sleeps are waiting for the clock.
    public var sleepers: Int { state.withLockedValue { $0.sleepers.count } }

    /// How many sleeps were begun, cancelled ones too: a test knows by it that a timer it cannot see was set (a task
    /// started for an event, a debounce rescheduled).
    public var sleepsBegun: Int { state.withLockedValue { $0.nextID } }

    public var timerClock: TimerClock {
        TimerClock(now: { [self] in now }, sleep: { [self] duration in try await sleep(duration) })
    }

    public func sleep(_ duration: Duration) async throws {
        let id = state.withLockedValue { state in
            state.nextID += 1
            return state.nextID
        }
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (wake: CheckedContinuation<Void, any Error>) in
                enum Outcome { case wait, wake, cancel }
                let outcome = state.withLockedValue { state -> Outcome in
                    if state.cancelled.remove(id) != nil { return .cancel }
                    guard duration > .zero else { return .wake }
                    state.sleepers.append(Sleeper(id: id, until: state.now + duration, wake: wake))
                    return .wait
                }
                switch outcome {
                case .wait: break
                case .wake: wake.resume()
                case .cancel: wake.resume(throwing: CancellationError())
                }
            }
        } onCancel: {
            let sleeper = state.withLockedValue { state -> Sleeper? in
                guard let index = state.sleepers.firstIndex(where: { $0.id == id }) else {
                    state.cancelled.insert(id)
                    return nil
                }
                return state.sleepers.remove(at: index)
            }
            sleeper?.wake.resume(throwing: CancellationError())
        }
    }

    /// Moves the clock on: every sleep whose time it reaches wakes, the earliest first.
    public func advance(by duration: Duration) {
        let woken = state.withLockedValue { state -> [CheckedContinuation<Void, any Error>] in
            state.now += duration
            let due = state.sleepers.filter { $0.until <= state.now }.sorted { $0.until < $1.until }
            state.sleepers.removeAll { $0.until <= state.now }
            return due.map(\.wake)
        }
        for wake in woken { wake.resume() }
    }
}
