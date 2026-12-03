import Foundation
import NIOConcurrencyHelpers
import Testing

@testable import Homeswift

/// Polls `condition` until it holds or `timeout` passes.
private func eventually(timeout: Duration = .seconds(30), _ condition: @Sendable () async -> Bool) async -> Bool {
    let deadline = ContinuousClock.now + timeout
    while ContinuousClock.now < deadline {
        if await condition() { return true }
        try? await Task.sleep(for: .milliseconds(10))
    }
    return await condition()
}

/// Vectors from HAP-NodeJS 2.2.2's AdaptiveLightingController (scratch script al.js): brightness iid 10, colour
/// temperature iid 11, a schedule that started ten minutes before `now` on a controller ten minutes behind.
@Suite(.timeLimit(.minutes(1)))
struct AdaptiveLightingTests {
    static let now = 1_700_000_000_000
    static let write = "AqkBpwEBCwIgARAPf1wmjI9NepuOPCodDp+LAghADDUIqAAAAAMCqrsDAQEFcwEVAQQAAAA/AgQAABZDAwEABASA7jYAAAABFQEEAACAPgIEAABIQwMEQHcbAAQBAAAAARgBBAAAAAACBAAAlkMDBIDuNgAEBEB3GwAAAAESAQQAAIC+AgQAAK9DAwQA3W0AAgEKAwwBBAoAAAACBGQAAAAGAmDqCATAJwkA"
    static let response = "AioBKAEBCwIgARAPf1wmjI9NepuOPCodDp+LAghADDUIqAAAAAMCqrsDAQA="
    static let readWrite = "AQMBAQs="
    static let readResponse = "AacBAQsCIAEQD39cJoyPTXqbjjwqHQ6fiwIIQAw1CKgAAAADAqq7AwEBBXMBEgEEAAAAPwIEAAAWQwMBAAQBAAAAARUBBAAAgD4CBAAASEMDBEB3GwAEAQAAAAEYAQQAAAAAAgQAAJZDAwSA7jYABARAdxsAAAABFQEEAACAvgIEAACvQwMEAN1tAAQBAAIBCgMMAQQKAAAAAgRkAAAABgJg6ggEwCcJAA=="
    static let controlValue = "ASgBAQsCIAEQD39cJoyPTXqbjjwqHQ6fiwIIQAw1CKgAAAADAqq7AwEA"
    static let serialized = #"{"activeTransition":{"iid":11,"transitionStartMillis":1699999400000,"timeMillisOffset":600000,"transitionId":"0f7f5c26-8c8f-4d7a-9b8e-3c2a1d0e9f8b","transitionStartBuffer":"400c3508a8000000","id3":"aabb","brightnessCharacteristicIID":10,"brightnessAdjustmentRange":{"minBrightnessValue":10,"maxBrightnessValue":100},"transitionCurve":[{"temperature":150,"brightnessAdjustmentFactor":0.5,"transitionTime":0,"duration":0},{"temperature":200,"brightnessAdjustmentFactor":0.25,"transitionTime":1800000,"duration":1800000},{"temperature":300,"brightnessAdjustmentFactor":0,"transitionTime":3600000},{"temperature":350,"brightnessAdjustmentFactor":-0.25,"transitionTime":7200000}],"updateInterval":60000,"notifyIntervalThreshold":600000}}"#

    final class Clock: @unchecked Sendable {
        let box = NIOLockedValueBox(AdaptiveLightingTests.now)
        var now: Int {
            get { box.withLockedValue { $0 } }
            set { box.withLockedValue { $0 = newValue } }
        }
    }

    static func lightbulb(hueAndSaturation: Bool = false) -> Service {
        let lightbulb = Service(
            .lightbulb, name: "Lamp", optional: [.brightness, .colorTemperature] + (hueAndSaturation ? [.hue, .saturation] : []))
        lightbulb.characteristic(.brightness).state.withLockedValue { $0.iid = 10 }
        lightbulb.characteristic(.colorTemperature).state.withLockedValue { $0.iid = 11 }
        return lightbulb
    }

    static func controller(_ lightbulb: Service, mode: AdaptiveLightingController.Mode, clock: Clock, shift: Int = 0) -> AdaptiveLightingController {
        AdaptiveLightingController(lightbulb, mode: mode, customTemperatureAdjustment: shift, logger: nil) { clock.now }
    }

    @Test func addsTheTransitionCharacteristicsAndDescribesThem() throws {
        let lightbulb = Self.lightbulb()
        let controller = Self.controller(lightbulb, mode: .manual, clock: Clock())
        #expect(lightbulb[.supportedCharacteristicValueTransitionConfiguration] != nil)
        #expect(lightbulb[.characteristicValueTransitionControl]?.value == .string(""))
        #expect(lightbulb[.characteristicValueActiveTransitionCount]?.value == .int(0))
        #expect(controller.supportedTransitionConfigurationTLV().base64EncodedString() == "AQYBAQoCAQEAAAEGAQELAgEC")
        #expect(controller.controllerID == "characteristic-transition-00000043-0000-1000-8000-0026BB765291")
    }

    @Test func manualModeTakesTheScheduleAndAnswersLikeHAPNodeJS() async throws {
        let lightbulb = Self.lightbulb()
        let clock = Clock()
        let controller = Self.controller(lightbulb, mode: .manual, clock: clock)
        let updates = NIOLockedValueBox<[AdaptiveLightingController.Update]>([])
        let saves = NIOLockedValueBox(0)
        controller.onUpdate { update in updates.withLockedValue { $0.append(update) } }
        controller.setupStateChangeDelegate { saves.withLockedValue { $0 += 1 } }

        // Through the characteristic, as a controller's write with "r": true: the response is the value.
        let control = try #require(lightbulb[.characteristicValueTransitionControl])
        let stored = try await control.write(.string(Self.write), origin: nil)
        #expect(stored == .string(Self.response))
        #expect(control.value == .string(Self.response))
        #expect(controller.isAdaptiveLightingActive)
        #expect(lightbulb[.characteristicValueActiveTransitionCount]?.value == .int(1))
        #expect(saves.withLockedValue { $0 } == 1)

        let expected = try JSONDecoder().decode([String: AdaptiveLightingController.Transition].self, from: Data(Self.serialized.utf8))["activeTransition"]
        #expect(controller.activeTransition == expected)
        let update = try #require(updates.withLockedValue { $0.first })
        #expect(update.transitionStartMillis == 1_699_999_400_000)
        #expect(update.timeMillisOffset == 600_000)
        #expect(update.transitionCurve.count == 4)
        #expect(update.notifyIntervalThreshold == 600_000)

        #expect(try controller.handleTransitionControlWrite(.string(Self.readWrite)) == Self.readResponse)
        #expect(controller.transitionControlResponse().base64EncodedString() == Self.controlValue)
        // A serialized state reads back the same.
        let restored = Self.controller(Self.lightbulb(), mode: .manual, clock: clock)
        try restored.deserialize(try #require(controller.serialize()))
        #expect(restored.activeTransition == expected)

        let disabled = NIOLockedValueBox(false)
        controller.onDisable { disabled.withLockedValue { $0 = true } }
        #expect(try controller.handleTransitionControlWrite(.string("AgUBAwEBCw==")) == "AgA=")
        #expect(disabled.withLockedValue { $0 })
        #expect(!controller.isAdaptiveLightingActive)
        #expect(lightbulb[.characteristicValueActiveTransitionCount]?.value == .int(0))
    }

    @Test func rejectsAnUnknownIIDAndTurnsOff() async throws {
        let lightbulb = Self.lightbulb()
        let controller = Self.controller(lightbulb, mode: .manual, clock: Clock())
        _ = try controller.handleTransitionControlWrite(.string(Self.write))
        let control = try #require(lightbulb[.characteristicValueTransitionControl])
        // Read the transition of iid 12, which is not the active one.
        let wrong = HAPTLV.encode((1, .data(HAPTLV.encode((1, .data(HAPTLV.variableUInt(12)))))))
        await #expect(throws: HAPStatusError(.serviceCommunicationFailure)) {
            try await control.write(.string(wrong.base64EncodedString()), origin: nil)
        }
        #expect(!controller.isAdaptiveLightingActive)
    }

    /// Temperatures HAP-NodeJS computes for the same schedule (scratch script al2.js), minutes after the start.
    @Test(arguments: [
        (0, 50, 0, 175, 35.0, 4.0), (10, 50, 0, 188, 31, 7), (30, 50, 0, 213, 28, 13), (45, 100, 0, 225, 27, 16),
        (60, 5, 0, 203, 29, 11), (90, 50, 0, 256, 27, 22), (150, 50, 10, 319, 27, 34), (200, 70, 0, 322, 27, 34),
    ])
    func automaticModeFollowsTheCurve(minutes: Int, brightness: Int, shift: Int, temperature: Int, hue: Double, saturation: Double) async throws {
        let lightbulb = Self.lightbulb(hueAndSaturation: true)
        lightbulb.characteristic(.brightness).value = .int(brightness)
        let written = NIOLockedValueBox<[HAPValue]>([])
        lightbulb.characteristic(.colorTemperature).onWrite { value in written.withLockedValue { $0.append(value) } }
        let clock = Clock()
        let controller = Self.controller(lightbulb, mode: .automatic, clock: clock, shift: shift)
        // The clock first: restoring runs a step at once.
        clock.now = 1_699_999_400_000 + 600_000 + minutes * 60_000
        try controller.deserialize(Data(Self.serialized.utf8))
        await controller.scheduleNextUpdate(dryRun: true)
        #expect(written.withLockedValue { $0.last } == .int(temperature))
        #expect(lightbulb.characteristic(.colorTemperature).value == .int(temperature))
        #expect(lightbulb.characteristic(.hue).value == .double(hue))
        #expect(lightbulb.characteristic(.saturation).value == .double(saturation))
        controller.disableAdaptiveLighting()
    }

    @Test func automaticModeEndsWithTheCurveAndOnManualWrites() async throws {
        let lightbulb = Self.lightbulb(hueAndSaturation: true)
        lightbulb.characteristic(.brightness).value = .int(50)
        let clock = Clock()
        let controller = Self.controller(lightbulb, mode: .automatic, clock: clock)
        clock.now = 1_699_999_400_000 + 600_000 + 400 * 60_000
        let ended = AsyncStream<Void>.makeStream()
        controller.setupStateChangeDelegate { ended.continuation.yield(()) }
        try controller.deserialize(Data(Self.serialized.utf8))
        // Deserialization already enqueues the automatic step. Wait for its end
        // instead of racing a second, direct step against the next restored curve.
        var events = ended.stream.makeAsyncIterator()
        _ = await events.next()
        ended.continuation.finish()
        controller.setupStateChangeDelegate(nil)
        #expect(!controller.isAdaptiveLightingActive)

        clock.now = 1_699_999_400_000 + 600_000 + 30 * 60_000
        try controller.deserialize(Data(Self.serialized.utf8))
        await controller.scheduleNextUpdate(dryRun: true)
        #expect(controller.isAdaptiveLightingActive)
        // The controller's own writes do not count; a write from HomeKit does.
        lightbulb.characteristic(.hue).value = .double(120)
        #expect(controller.isAdaptiveLightingActive)
        try await lightbulb.characteristic(.hue).write(.double(120), origin: nil)
        #expect(!controller.isAdaptiveLightingActive)
    }

    /// Holds the controller's writes of the colour temperature until the test lets them through.
    final class HeldWrites: @unchecked Sendable {
        let written = NIOLockedValueBox<[HAPValue]>([])
        let open = NIOLockedValueBox(false)
        var count: Int { written.withLockedValue { $0.count } }

        func install(on characteristic: Characteristic) {
            characteristic.onWrite { [self] value in
                written.withLockedValue { $0.append(value) }
                while !open.withLockedValue({ $0 }) { try await Task.sleep(for: .milliseconds(5)) }
            }
        }
    }

    /// Until its first white is written, what the light reports is the white it had: not one set elsewhere. Once
    /// written, a white the light reports from elsewhere stops it again.
    @Test func aWhiteOnItsWayIsNotTakenForAChangeElsewhere() async throws {
        let lightbulb = Self.lightbulb()
        lightbulb.characteristic(.brightness).value = .int(50)
        lightbulb.characteristic(.colorTemperature).value = .int(454)
        let writes = HeldWrites()
        writes.install(on: lightbulb.characteristic(.colorTemperature))
        let clock = Clock()
        clock.now = 1_699_999_400_000 + 600_000 + 30 * 60_000
        let controller = Self.controller(lightbulb, mode: .automatic, clock: clock)
        try controller.deserialize(Data(Self.serialized.utf8))
        #expect(await eventually { writes.count == 1 })
        #expect(!controller.disableIfChangedElsewhere(mireds: 454))
        #expect(controller.isAdaptiveLightingActive)
        writes.open.withLockedValue { $0 = true }
        #expect(await eventually { controller.disableIfChangedElsewhere(mireds: 454) })
        #expect(!controller.isAdaptiveLightingActive)
    }

    /// A light that came on (a power cut ended) takes the white for now at once, and keeps Adaptive Lighting whatever
    /// it came on in until that white is written; in manual mode, where the device keeps the schedule, nothing happens.
    @Test func aLightThatComesOnTakesTheWhiteForNowAtOnce() async throws {
        let lightbulb = Self.lightbulb()
        lightbulb.characteristic(.brightness).value = .int(50)
        let writes = HeldWrites()
        writes.open.withLockedValue { $0 = true }
        writes.install(on: lightbulb.characteristic(.colorTemperature))
        let clock = Clock()
        clock.now = 1_699_999_400_000 + 600_000 + 30 * 60_000
        let controller = Self.controller(lightbulb, mode: .automatic, clock: clock)
        try controller.deserialize(Data(Self.serialized.utf8))
        #expect(await eventually { writes.count == 1 })
        let first = try #require(writes.written.withLockedValue { $0.first })

        // It comes back from its power cut in its power-up white: the controller's white goes out at once.
        writes.open.withLockedValue { $0 = false }
        lightbulb.characteristic(.colorTemperature).value = .int(454)
        controller.lightTurnedOn()
        #expect(!controller.disableIfChangedElsewhere(mireds: 454))
        #expect(await eventually { writes.count == 2 })
        #expect(writes.written.withLockedValue { $0.last } == first)
        writes.open.withLockedValue { $0 = true }
        #expect(await eventually { lightbulb.characteristic(.colorTemperature).value == first })
        #expect(controller.isAdaptiveLightingActive)
        controller.disableAdaptiveLighting()

        let manual = Self.lightbulb()
        let manualWrites = HeldWrites()
        manualWrites.open.withLockedValue { $0 = true }
        manualWrites.install(on: manual.characteristic(.colorTemperature))
        let device = Self.controller(manual, mode: .manual, clock: clock)
        try device.deserialize(Data(Self.serialized.utf8))
        device.lightTurnedOn()
        #expect(manualWrites.count == 0)
        #expect(device.disableIfChangedElsewhere(mireds: 454))
    }

    /// The rules of docs/adr/0015-one-report-decides-adaptive-lighting.md, row by row.
    @Test func oneReportDecidesForEveryPlugin() async throws {
        let lightbulb = Self.lightbulb()
        lightbulb.characteristic(.brightness).value = .int(50)
        let writes = HeldWrites()
        writes.open.withLockedValue { $0 = true }
        writes.install(on: lightbulb.characteristic(.colorTemperature))
        let clock = Clock()
        clock.now = 1_699_999_400_000 + 600_000 + 30 * 60_000
        let controller = Self.controller(lightbulb, mode: .automatic, clock: clock)
        #expect(!controller.lightReported(on: true, reachable: true, colour: nil))
        try controller.deserialize(Data(Self.serialized.utf8))
        #expect(await eventually { writes.count == 1 })
        #expect(await eventually { !controller.isApplyingWhite })
        let white = try #require(lightbulb.characteristic(.colorTemperature).value.intValue)

        // On, a white within 5 mired: nothing. Off or No Response, whatever it shows: nothing.
        #expect(!controller.lightReported(on: true, colour: .white(white + 4)))
        #expect(!controller.lightReported(on: false, colour: .colour))
        #expect(!controller.lightReported(on: nil, reachable: false, colour: .white(454)))

        // Back from No Response (its On never shown off), in its power-up white: stays, and its white goes out now.
        #expect(!controller.lightReported(on: true, reachable: true, colour: .white(454)))
        #expect(controller.isApplyingWhite)
        #expect(!controller.lightReported(on: true, colour: .white(454)))
        #expect(await eventually { writes.count == 2 && !controller.isApplyingWhite })
        #expect(controller.isAdaptiveLightingActive)

        // Turned off, then on in a white: stays, and its white goes out now.
        #expect(!controller.lightReported(on: false, colour: nil))
        #expect(!controller.lightReported(on: true, colour: .white(454)))
        #expect(await eventually { writes.count == 3 && !controller.isApplyingWhite })
        #expect(controller.isAdaptiveLightingActive)

        // On, in the white of its Power On (a wall switch flicked faster than No Response shows): stays, and its white
        // goes out now.
        #expect(!controller.lightReported(on: true, colour: .white(454), powerOnWhite: 454))
        #expect(await eventually { writes.count == 4 && !controller.isApplyingWhite })
        #expect(controller.isAdaptiveLightingActive)

        // Within a few seconds of coming on, another white: the white it came on in, said late. Its white goes out again.
        clock.now += AdaptiveLightingController.powerUpGrace - 1_000
        #expect(!controller.lightReported(on: true, colour: .white(white + 50)))
        #expect(await eventually { writes.count == 5 && !controller.isApplyingWhite })
        #expect(controller.isAdaptiveLightingActive)

        // On, another white once that time has passed: set elsewhere.
        clock.now += 1_000
        #expect(controller.lightReported(on: true, colour: .white(white + 50)))
        #expect(!controller.isAdaptiveLightingActive)

        // Turned on in a colour: set elsewhere.
        try controller.deserialize(Data(Self.serialized.utf8))
        #expect(await eventually { writes.count == 6 && !controller.isApplyingWhite })
        #expect(!controller.lightReported(on: false, colour: nil))
        #expect(controller.lightReported(on: true, colour: .colour))
        #expect(!controller.isAdaptiveLightingActive)
    }

    /// A curve's temperature and factor `offset` milliseconds after its start, as `scheduleNextUpdate` computes them.
    static func value(_ curve: [AdaptiveLightingController.TransitionCurveEntry], at offset: Int) -> (Double, Double)? {
        var reached = 0
        for index in 0..<curve.count - 1 {
            let lower = curve[index], upper = curve[index + 1]
            reached += lower.transitionTime
            let hold = lower.duration ?? 0
            if offset <= reached + hold + upper.transitionTime, offset >= reached {
                if offset - reached <= hold { return (lower.temperature, lower.brightnessAdjustmentFactor) }
                let fraction = upper.transitionTime == 0 ? 1 : Double(offset - reached - hold) / Double(upper.transitionTime)
                return (lower.temperature + (upper.temperature - lower.temperature) * fraction,
                        lower.brightnessAdjustmentFactor + (upper.brightnessAdjustmentFactor - lower.brightnessAdjustmentFactor) * fraction)
            }
            reached += hold
        }
        return nil
    }

    /// A day's curve that ends where it begins (the Home app's) starts again at any time of day as the Home app
    /// sends it: the same id, the new start time, a curve that still covers a day and gives the same values at the
    /// same times, in a ramp or in a hold.
    @Test func rotatesADaysCurveToStartNow() throws {
        let hour = 3_600_000
        let curve: [AdaptiveLightingController.TransitionCurveEntry] = [
            .init(temperature: 360, brightnessAdjustmentFactor: -0.6, transitionTime: 0),
            .init(temperature: 350, brightnessAdjustmentFactor: -1.4, transitionTime: 4 * hour, duration: 2 * hour),
            .init(temperature: 500, brightnessAdjustmentFactor: -0.6, transitionTime: 8 * hour, duration: 3 * hour),
            .init(temperature: 360, brightnessAdjustmentFactor: -0.6, transitionTime: 7 * hour),
        ]
        let start = 1_700_000_000_000
        let transition = AdaptiveLightingController.Transition(
            iid: 11, transitionStartMillis: start, timeMillisOffset: 0, transitionId: "0f7f5c26-8c8f-4d7a-9b8e-3c2a1d0e9f8b",
            transitionStartBuffer: "00", id3: "aabb", brightnessCharacteristicIID: 10,
            brightnessAdjustmentRange: .init(minBrightnessValue: 10, maxBrightnessValue: 100), transitionCurve: curve,
            updateInterval: 60_000, notifyIntervalThreshold: 600_000)
        // Two days and some hours later: in the first ramp, in a hold, at a point, in the last ramp.
        for shift in [hour, 5 * hour, 4 * hour, 12 * hour + 30 * 60_000, 15 * hour, 23 * hour] {
            let now = start + 2 * AdaptiveLightingController.dayMillis + shift
            let rotated = try #require(AdaptiveLightingController.rotated(transition, toStartAt: now))
            #expect(rotated.transitionStartMillis == now)
            #expect(rotated.transitionId == transition.transitionId && rotated.id3 == "aabb")
            #expect(rotated.transitionStartBuffer == HAPTLV.hexString(HAPTLV.uint64(UInt64(now - AdaptiveLightingController.epoch2001Millis))))
            let length = rotated.transitionCurve.reduce(0) { $0 + $1.transitionTime + ($1.duration ?? 0) }
            #expect(length == AdaptiveLightingController.dayMillis)
            #expect(rotated.transitionCurve.first?.transitionTime == 0)
            for offset in stride(from: 0, through: AdaptiveLightingController.dayMillis, by: 15 * 60_000) {
                let original = try #require(Self.value(curve, at: (shift + offset) % AdaptiveLightingController.dayMillis))
                let moved = try #require(Self.value(rotated.transitionCurve, at: offset))
                #expect(abs(original.0 - moved.0) < 1e-9 && abs(original.1 - moved.1) < 1e-9, "shift \(shift) offset \(offset)")
            }
        }
    }

    /// Off, the last schedule stays (saved too) and resumes starting now, at the point for this time of day; at a
    /// time a curve shorter than a day does not reach, it does not.
    @Test func resumesTheLastScheduleStartingNow() async throws {
        let lightbulb = Self.lightbulb(hueAndSaturation: true)
        lightbulb.characteristic(.brightness).value = .int(50)
        lightbulb.characteristic(.colorTemperature).onWrite { _ in }
        let clock = Clock()
        let controller = Self.controller(lightbulb, mode: .automatic, clock: clock)
        #expect(lightbulb.adaptiveLighting === controller)
        #expect(!controller.canResumeAdaptiveLighting)
        #expect(!controller.resumeAdaptiveLighting())

        let start = 1_699_999_400_000 + 600_000
        clock.now = start + 30 * 60_000
        try controller.deserialize(Data(Self.serialized.utf8))
        controller.disableAdaptiveLighting()
        #expect(controller.canResumeAdaptiveLighting)
        // Saved while off, the schedule is kept for later.
        let restored = Self.controller(Self.lightbulb(), mode: .automatic, clock: clock)
        try restored.deserialize(try #require(controller.serialize()))
        #expect(!restored.isAdaptiveLightingActive)
        #expect(restored.canResumeAdaptiveLighting)

        // Three days later, five hours in: past the four hours of the curve.
        clock.now = start + 3 * 86_400_000 + 5 * 3_600_000
        #expect(!controller.resumeAdaptiveLighting())
        // Three days later, thirty minutes in: the temperature of thirty minutes in, and a save.
        clock.now = start + 3 * 86_400_000 + 30 * 60_000
        let saves = NIOLockedValueBox(0)
        controller.setupStateChangeDelegate { saves.withLockedValue { $0 += 1 } }
        #expect(controller.resumeAdaptiveLighting())
        #expect(controller.isAdaptiveLightingActive)
        #expect(!controller.canResumeAdaptiveLighting)
        #expect(controller.timeOffset == 600_000)
        #expect(controller.startTimeOfTransition == clock.now - 600_000)
        #expect(lightbulb[.characteristicValueActiveTransitionCount]?.value == .int(1))
        #expect(saves.withLockedValue { $0 } == 1)
        await controller.scheduleNextUpdate(dryRun: true)
        #expect(lightbulb.characteristic(.colorTemperature).value == .int(213))
        controller.disableAdaptiveLighting()
    }

    /// A day's curve the home hub could not renew (the bulb without power behind its wall switch for more than a day,
    /// No Response turning the hub's writes away) goes round again at its end rather than turning Adaptive Lighting off,
    /// and is saved; the light gets the white for that time of day when its power comes back. A curve shorter than a
    /// day still ends.
    @Test func aDaysCurveGoesRoundAgainAtItsEnd() async throws {
        let hour = 3_600_000
        let curve: [AdaptiveLightingController.TransitionCurveEntry] = [
            .init(temperature: 360, brightnessAdjustmentFactor: -0.6, transitionTime: 0),
            .init(temperature: 350, brightnessAdjustmentFactor: -1.4, transitionTime: 4 * hour, duration: 2 * hour),
            .init(temperature: 500, brightnessAdjustmentFactor: -0.6, transitionTime: 8 * hour, duration: 3 * hour),
            .init(temperature: 360, brightnessAdjustmentFactor: -0.6, transitionTime: 7 * hour),
        ]
        let lightbulb = Self.lightbulb()
        lightbulb.characteristic(.brightness).value = .int(50)
        let written = NIOLockedValueBox<[Int]>([])
        let colorTemperature = lightbulb.characteristic(.colorTemperature)
        colorTemperature.onWrite { value in written.withLockedValue { $0.append(value.intValue ?? 0) } }
        let clock = Clock()
        let start = clock.now
        let transition = AdaptiveLightingController.Transition(
            iid: 11, transitionStartMillis: start, timeMillisOffset: 0, transitionId: "0f7f5c26-8c8f-4d7a-9b8e-3c2a1d0e9f8b",
            transitionStartBuffer: "00", id3: "aabb", brightnessCharacteristicIID: 10,
            brightnessAdjustmentRange: .init(minBrightnessValue: 10, maxBrightnessValue: 100), transitionCurve: curve,
            updateInterval: 60_000, notifyIntervalThreshold: 600_000)
        let controller = Self.controller(lightbulb, mode: .automatic, clock: clock)
        try controller.deserialize(JSONEncoder().encode(["activeTransition": transition]))
        #expect(await eventually { written.withLockedValue { $0.count } == 1 })
        let saves = NIOLockedValueBox(0)
        controller.setupStateChangeDelegate { saves.withLockedValue { $0 += 1 } }

        // The wall switch is off: No Response through the end of the day, two hours past it.
        colorTemperature.isUnavailable = true
        clock.now = start + AdaptiveLightingController.dayMillis + 2 * hour
        await controller.scheduleNextUpdate(dryRun: false)
        #expect(controller.isAdaptiveLightingActive)
        #expect(controller.startTimeOfTransition == clock.now)
        #expect(saves.withLockedValue { $0 } == 1)
        #expect(written.withLockedValue { $0.count } == 1)

        // The power comes back a minute later: the white for that time of day.
        colorTemperature.isUnavailable = false
        clock.now += 60_000
        await controller.scheduleNextUpdate(dryRun: false)
        let (temperature, factor) = try #require(Self.value(curve, at: 2 * hour + 60_000))
        #expect(written.withLockedValue { $0.last } == Int((temperature + factor * 50 + 0.5).rounded(.down)))

        // The next day runs out too, and the light comes on before the timer's next step: its white goes out at once.
        let count = written.withLockedValue { $0.count }
        clock.now += AdaptiveLightingController.dayMillis
        await controller.scheduleNextUpdate(dryRun: true)
        #expect(controller.isAdaptiveLightingActive)
        #expect(written.withLockedValue { $0.count } == count + 1)

        // A week going round without the home hub: it ends, as with no hub left to renew it.
        clock.now = start + (AdaptiveLightingController.daysGoingRound + 1) * AdaptiveLightingController.dayMillis + 2 * hour
        await controller.scheduleNextUpdate(dryRun: false)
        #expect(!controller.isAdaptiveLightingActive)
        // Turned on again, as by the Home app: a week of its own.
        #expect(controller.resumeAdaptiveLighting())
        #expect(controller.activeTransition?.goingRoundSince == nil)
        controller.disableAdaptiveLighting()

        // Four and a half hours of curve, six hours on: it ends.
        let short = Self.controller(Self.lightbulb(), mode: .automatic, clock: clock)
        clock.now = 1_699_999_400_000 + 600_000
        try short.deserialize(Data(Self.serialized.utf8))
        clock.now += 6 * hour
        await short.scheduleNextUpdate(dryRun: false)
        #expect(!short.isAdaptiveLightingActive)
    }

    @Test func colorUtilsMatchesTheLookupTable() {
        #expect(ColorUtils.colorTemperatureToHueAndSaturation(140) == (hue: 237, saturation: 6))
        #expect(ColorUtils.colorTemperatureToHueAndSaturation(500) == (hue: 28, saturation: 64))
        #expect(ColorUtils.colorTemperatureToHueAndSaturation(50) == (hue: 222, saturation: 19))
        #expect(ColorUtils.colorTemperatureToHueAndSaturation(153.5, rounded: false) == (hue: 283.6, saturation: 2.8))
    }

    @Test func colorUtilsConvertsHueAndSaturationToAndFromRGB() {
        #expect(ColorUtils.rgb(hue: 0, saturation: 100) == (1, 0, 0))
        #expect(ColorUtils.rgb(hue: 240, saturation: 100) == (0, 0, 1))
        #expect(ColorUtils.rgb(hue: -120, saturation: 150) == (0, 0, 1))
        #expect(ColorUtils.rgb(hue: 60, saturation: 0) == (1, 1, 1))
        let (hue, saturation) = ColorUtils.hueSaturation(red: 0, green: 255, blue: 0)
        #expect(hue == 120 && saturation == 100)
        #expect(ColorUtils.hueSaturation(red: 1, green: 0, blue: 0.5).hue == 330)
        let grey = ColorUtils.hueSaturation(red: 0.5, green: 0.5, blue: 0.5)
        #expect(grey.hue == nil && grey.saturation == 0)
    }
}
