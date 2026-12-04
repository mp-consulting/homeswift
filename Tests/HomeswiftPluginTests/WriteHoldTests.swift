import Foundation
import NIOConcurrencyHelpers
import Testing

@testable import HomeswiftPlugin

/// What a read comes to after a write: the read, the write kept against a stale read, or the read once the hold is over.
@Suite struct WriteHoldTests {
    let start = ContinuousClock.now
    let elapsed = NIOLockedValueBox(Duration.zero)

    func hold(_ duration: Duration = .seconds(90)) -> WriteHold<String, Bool> {
        let start = start, elapsed = elapsed
        return WriteHold(hold: duration) { start + elapsed.withLockedValue { $0 } }
    }

    func wait(_ duration: Duration) { elapsed.withLockedValue { $0 += duration } }

    @Test func aReadWithoutAWriteStands() {
        let held = hold()
        #expect(held.reading(false, for: "power") == .read(false))
        #expect(held.keys.isEmpty)
    }

    @Test func aStaleReadIsSetAsideUntilTheHoldIsOver() {
        let held = hold()
        held.wrote(true, for: "power")
        wait(.seconds(30))
        #expect(held.reading(false, for: "power") == .held(true))
        #expect(held.reading(false, for: "power").value == true)
        #expect(held.written("power") == true)
        wait(.seconds(60))
        // Over: nothing stands without a read, but the write waits for one to say it was not taken.
        #expect(held.written("power") == nil)
        #expect(held.isHolding("power"))
        // Over: the device did not take it, and that is said once.
        #expect(held.reading(false, for: "power") == .notTaken(written: true, read: false))
        #expect(held.reading(false, for: "power").value == false)
        #expect(held.reading(false, for: "power") == .read(false))
    }

    @Test func aReadThatAgreesEndsTheHold() {
        let held = hold()
        held.wrote(true, for: "power")
        #expect(held.reading(true, for: "power") == .read(true))
        // A change made elsewhere right after shows at once.
        #expect(held.reading(false, for: "power") == .read(false))
    }

    @Test func keysAreHeldApartAndAWriteCanBeForgotten() {
        let held = hold()
        held.wrote(true, for: "power")
        held.wrote(false, for: "light")
        #expect(Set(held.keys) == ["power", "light"])
        #expect(held.reading(true, for: "light") == .held(false))
        held.forget("light")
        #expect(held.reading(true, for: "light") == .read(true))
        #expect(held.reading(false, for: "power") == .held(true))
    }

    @Test func aWriteNoReadLookedAtForLongIsDroppedWithoutAWord() {
        let held = hold()
        held.wrote(true, for: "threshold")
        wait(.seconds(90) + WriteHold<String, Bool>.notTakenWindow)
        #expect(held.reading(false, for: "threshold") == .read(false))
        #expect(held.keys.isEmpty)
    }

    @Test func aReadThatMatchesEndsTheHold() {
        let start = start, elapsed = elapsed
        let held = WriteHold<String, Double>(
            hold: .seconds(90), now: { start + elapsed.withLockedValue { $0 } }, matches: { abs($0 - $1) < 0.5 })
        held.wrote(71.6, for: "target")
        #expect(held.reading(72, for: "target") == .read(72))
        #expect(!held.isHolding("target"))
    }

    @Test func shownCallsNotTakenOnce() {
        let held = hold()
        held.wrote(true, for: "power")
        let warnings = NIOLockedValueBox(0)
        #expect(held.shown(false, for: "power") { _, _ in warnings.withLockedValue { $0 += 1 } } == true)
        wait(.seconds(91))
        #expect(held.shown(false, for: "power") { _, _ in warnings.withLockedValue { $0 += 1 } } == false)
        #expect(held.shown(false, for: "power") { _, _ in warnings.withLockedValue { $0 += 1 } } == false)
        #expect(warnings.withLockedValue { $0 } == 1)
    }

    @Test func theDevicesOwnReportEndsTheHold() {
        let held = hold()
        held.wrote(true, for: "lock")
        #expect(held.reported(false, for: "lock") == false)
        #expect(held.reading(false, for: "lock") == .read(false))
    }

    struct Refused: Error {}

    @Test func sendingHoldsFromBeforeTheSendAndAgainFromWhenItReturns() async throws {
        let held = hold()
        try await held.sending(true, for: "power") {
            // A read that lands while the write is on its way does not undo it.
            #expect(held.reading(false, for: "power") == .held(true))
            wait(.seconds(80))
        }
        wait(.seconds(80))
        #expect(held.reading(false, for: "power") == .held(true))
    }

    @Test func aFailedSendForgetsItsWriteButNotANewerOne() async {
        let held = hold()
        await #expect(throws: Refused.self) {
            try await held.sending(true, for: "power") { throw Refused() }
        }
        #expect(!held.isHolding("power"))
        await #expect(throws: Refused.self) {
            try await held.sending(true, for: "power") {
                held.wrote(false, for: "power")
                throw Refused()
            }
        }
        #expect(held.written("power") == false)
    }

    @Test func aNewerWriteStartsTheHoldAgain() {
        let held = hold()
        held.wrote(true, for: "power")
        wait(.seconds(80))
        held.wrote(false, for: "power")
        wait(.seconds(80))
        #expect(held.reading(true, for: "power") == .held(false))
    }
}
