import Foundation
import HomeswiftNetwork
import HomeswiftWebRTC
import NIOConcurrencyHelpers
import Testing

@testable import HomeswiftTapo

/// The audio's packets are sent at the pace of their RTP timestamps (`TapoRTPSchedule`, `TapoAudioRelay`).
struct TapoAudioRelayTests {
    static func rtp(timestamp: UInt32, sequence: UInt16 = 0) -> [UInt8] {
        [0x80, 110, UInt8(sequence >> 8), UInt8(sequence & 0xFF),
         UInt8(timestamp >> 24), UInt8(timestamp >> 16 & 0xFF), UInt8(timestamp >> 8 & 0xFF), UInt8(timestamp & 0xFF), 0, 0, 0, 7, 1, 2, 3]
    }

    @Test func packetsGoByTheirTimestamps() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        let now = ContinuousClock.now
        // A burst of three 20 ms packets at once: 120, 140 and 160 ms from now.
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 1000), arrival: now) == now + .milliseconds(120))
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 1960), arrival: now) == now + .milliseconds(140))
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 2920), arrival: now) == now + .milliseconds(160))
        // The next burst, 64 ms later, follows on.
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 3880), arrival: now + .milliseconds(64)) == now + .milliseconds(180))
    }

    @Test func theTimestampWraps() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        let now = ContinuousClock.now
        _ = schedule.sendTime(for: Self.rtp(timestamp: UInt32.max - 479), arrival: now)
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 480), arrival: now) == now + .milliseconds(140))
    }

    @Test func rtcpGoesAtOnce() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        var report = Self.rtp(timestamp: 0)
        report[1] = 200
        #expect(schedule.sendTime(for: report, arrival: .now) == nil)
        #expect(schedule.sendTime(for: [1, 2, 3], arrival: .now) == nil)
    }

    @Test func aStallOrAJumpStartsAgain() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        let now = ContinuousClock.now
        _ = schedule.sendTime(for: Self.rtp(timestamp: 0), arrival: now)
        // FFmpeg stalled a second: the packet's time is long past, so the schedule starts again from now.
        let late = now + .seconds(1)
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 960), arrival: late) == late + .milliseconds(120))
        // A jump of a minute in the timestamps: no minute's wait.
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 960 + 48_000 * 60), arrival: late) == late + .milliseconds(120))
    }

    static let key = Data((0..<30).map { UInt8($0) })

    static func timestamp(_ packet: [UInt8], at offset: Int = 4) -> UInt32 {
        UInt32(packet[offset]) << 24 | UInt32(packet[offset + 1]) << 16 | UInt32(packet[offset + 2]) << 8 | UInt32(packet[offset + 3])
    }

    /// Opus at 24 kHz: FFmpeg's 960 ticks per 20 ms packet become HomeKit's 480, from the first timestamp on, and
    /// the packet is SRTP with the stream's key.
    @Test func opusIsRestampedToHomeKitsClock() throws {
        var restamp = try #require(TapoRTPRestamp(key: Self.key, from: 48_000, to: 24_000))
        var reader = try SRTPContext(masterKey: Array(Self.key.prefix(16)), masterSalt: Array(Self.key.suffix(14)))
        var stamps: [UInt32] = []
        for index in 0..<4 {
            let made = restamp.secure(Self.rtp(timestamp: 5000 + UInt32(index) * 960, sequence: UInt16(index)))
            let secured = try #require(made)
            let plain = try reader.unprotect(rtp: secured)
            stamps.append(Self.timestamp(plain))
            #expect(Array(plain.suffix(3)) == [1, 2, 3])
        }
        #expect(stamps == [5000, 5480, 5960, 6440])
    }

    @Test func aSenderReportIsRestampedToo() throws {
        var restamp = try #require(TapoRTPRestamp(key: Self.key, from: 48_000, to: 16_000))
        _ = restamp.secure(Self.rtp(timestamp: 9000))
        // A sender report: header, SSRC, NTP time, then the RTP timestamp of that time, 48 000 ticks (a second) on.
        var report: [UInt8] = [0x80, 200, 0, 6, 0, 0, 0, 7] + [UInt8](repeating: 0, count: 8)
        let stamp: UInt32 = 9000 + 48_000
        report += [UInt8(stamp >> 24), UInt8(stamp >> 16 & 0xFF), UInt8(stamp >> 8 & 0xFF), UInt8(stamp & 0xFF)] + [UInt8](repeating: 0, count: 8)
        let made = restamp.secure(report)
        let secured = try #require(made)
        let reader = try SRTPContext(masterKey: Array(Self.key.prefix(16)), masterSalt: Array(Self.key.suffix(14)))
        let plain = try reader.unprotect(rtcp: secured)
        #expect(Self.timestamp(plain, at: 16) == 9000 + 16_000)
        #expect(restamp.secure([1, 2, 3]) == nil)
    }

    /// HomeKit's receiver report, read with the stream's key.
    @Test func aReceiverReportIsRead() throws {
        var writer = try SRTPContext(masterKey: Array(Self.key.prefix(16)), masterSalt: Array(Self.key.suffix(14)))
        // 64/256 lost, 5 in all, a jitter of 480 ticks.
        let report: [UInt8] = [0x81, 201, 0, 7, 0, 0, 0, 9, 0, 0, 0, 7, 64, 0, 0, 5, 0, 0, 0, 100, 0, 0, 0x01, 0xE0] + [UInt8](repeating: 0, count: 8)
        let reports = TapoReceiverReports(key: Self.key, clockRate: 24_000)
        #expect(reports.describe(Data(try writer.protect(rtcp: report))) == "lost 25 % of its packets (5 in all), jitter 20 ms")
        #expect(reports.describe(Data([1, 2, 3])) == nil)
    }

    /// A backlog that pushed a packet's time more than the slack past its delay starts the schedule again from it.
    @Test func aBacklogDoesNotStayLate() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        let now = ContinuousClock.now
        _ = schedule.sendTime(for: Self.rtp(timestamp: 0), arrival: now)
        // 50 packets came at once: the 20th would go 400 ms after the delay.
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 960 * 20), arrival: now) == now + .milliseconds(120))
    }

    /// A stream of days: the distances never overflow, in the schedule or the restamping.
    @Test func aLongStreamKeepsItsPace() throws {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        var restamp = try #require(TapoRTPRestamp(key: Self.key, from: 48_000, to: 24_000))
        let start = ContinuousClock.now
        var timestamp: UInt32 = 0, expected: UInt32 = 0
        // A packet every 10 minutes of stream, for 30 hours: past 2^31 ticks and the 32-bit wrap.
        let step: UInt32 = 48_000 * 600
        for index in 0..<180 {
            let arrival = start + .seconds(600 * index)
            #expect(schedule.sendTime(for: Self.rtp(timestamp: timestamp), arrival: arrival) == arrival + .milliseconds(120))
            #expect(restamp.scaled(timestamp) == expected)
            timestamp &+= step
            expected &+= step / 2
        }
    }

    /// A burst of packets through a real relay arrives whole, in order and spread over their time, not at once. The
    /// slack is long: a runner stalled after the burst came would otherwise have the relay drop it as stale.
    @Test func theRelaySpacesABurst() async throws {
        let receiver = try await UDPSocket.bind(host: "127.0.0.1", port: 0, bufferSize: 64)
        let sender = try await UDPSocket.bind(host: "127.0.0.1", port: 0)
        let relay = try await TapoAudioRelay.start(
            target: ("127.0.0.1", false, try #require(receiver.localPort)), sourcePort: 0, clockRate: 48_000, delay: .milliseconds(10),
            slack: .seconds(30), log: testLogger)
        let received = NIOLockedValueBox<[(sequence: UInt8, at: ContinuousClock.Instant)]>([])
        let collector = Task {
            for await (data, _) in receiver.datagrams { received.withLockedValue { $0.append((data[3], .now)) } }
        }
        // Six packets at once, 10 ms of timestamps apart.
        let start = ContinuousClock.now
        for number in 0..<6 {
            try await sender.send(Data(Self.rtp(timestamp: UInt32(number * 480), sequence: UInt16(number))), to: "127.0.0.1", port: relay.inputPort)
        }
        #expect(await eventually { received.withLockedValue { $0.count } == 6 })
        let packets = received.withLockedValue { $0 }
        #expect(packets.map(\.sequence) == [0, 1, 2, 3, 4, 5])
        // Each is held until its time, the 10 ms delay plus its timestamp's 10 ms steps: none comes sooner. Bounds from the
        // burst's start, not gaps between arrivals: a stalled runner reads the socket late, all at once, so only adds.
        for (index, packet) in packets.enumerated() {
            #expect(packet.at - start >= .milliseconds(10 + 10 * index), "packet \(index)")
        }
        collector.cancel()
        await relay.stop()
        await receiver.close()
        await sender.close()
    }
}
