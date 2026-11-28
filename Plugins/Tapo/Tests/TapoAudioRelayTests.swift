import Foundation
import HomeswiftNetwork
import HomeswiftWebRTC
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
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 1000), now: now) == now + .milliseconds(120))
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 1960), now: now) == now + .milliseconds(140))
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 2920), now: now) == now + .milliseconds(160))
        // The next burst, 64 ms later, follows on.
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 3880), now: now + .milliseconds(64)) == now + .milliseconds(180))
    }

    @Test func theTimestampWraps() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        let now = ContinuousClock.now
        _ = schedule.sendTime(for: Self.rtp(timestamp: UInt32.max - 479), now: now)
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 480), now: now) == now + .milliseconds(140))
    }

    @Test func rtcpGoesAtOnce() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        var report = Self.rtp(timestamp: 0)
        report[1] = 200
        #expect(schedule.sendTime(for: report, now: .now) == nil)
        #expect(schedule.sendTime(for: [1, 2, 3], now: .now) == nil)
    }

    @Test func aStallOrAJumpStartsAgain() {
        var schedule = TapoRTPSchedule(clockRate: 48_000, delay: .milliseconds(120))
        let now = ContinuousClock.now
        _ = schedule.sendTime(for: Self.rtp(timestamp: 0), now: now)
        // FFmpeg stalled a second: the packet's time is long past, so the schedule starts again from now.
        let late = now + .seconds(1)
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 960), now: late) == late + .milliseconds(120))
        // A jump of a minute in the timestamps: no minute's wait.
        #expect(schedule.sendTime(for: Self.rtp(timestamp: 960 + 48_000 * 60), now: late) == late + .milliseconds(120))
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

    /// Bursts of three packets every 60 ms through a real relay come out one every 20 ms.
    @Test func theRelaySpacesABurst() async throws {
        let receiver = try await UDPSocket.bind(host: "127.0.0.1", port: 0, bufferSize: 64)
        let sender = try await UDPSocket.bind(host: "127.0.0.1", port: 0)
        let relay = try await TapoAudioRelay.start(
            target: ("127.0.0.1", false, try #require(receiver.localPort)), sourcePort: 0, clockRate: 48_000, log: testLogger)
        let collector = Task { () -> [ContinuousClock.Instant] in
            var times: [ContinuousClock.Instant] = []
            for await _ in receiver.datagrams {
                times.append(.now)
                if times.count == 12 { break }
            }
            return times
        }
        for burst in 0..<4 {
            for index in 0..<3 {
                let number = burst * 3 + index
                try await sender.send(Data(Self.rtp(timestamp: UInt32(number * 960), sequence: UInt16(number))), to: "127.0.0.1", port: relay.inputPort)
            }
            try await Task.sleep(for: .milliseconds(60))
        }
        let times = await collector.value
        #expect(times.count == 12)
        let gaps = zip(times, times.dropFirst()).map { $1 - $0 }
        // Each about 20 ms; none sent with its neighbour, none 60 ms after it (a loaded machine gets some slack).
        #expect(gaps.allSatisfy { $0 > .milliseconds(5) && $0 < .milliseconds(50) }, "\(gaps)")
        await relay.stop()
        await receiver.close()
        await sender.close()
    }
}
