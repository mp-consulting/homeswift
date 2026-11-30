import Foundation
import HomeswiftNetwork
import HomeswiftWebRTC
import Logging

/// The audio's RTP on its way from FFmpeg to HomeKit, made what an iPhone plays without cuts:
///
/// - paced. FFmpeg reads raw PCM in blocks of 64 ms or more (its PCM demuxer has no option for less), so it sends three
///   or four 20 ms packets at once and then nothing for up to 100 ms. Each packet goes on at `delay` after the first
///   plus its timestamp's distance from the first's; RTCP goes on at once.
/// - for Opus, restamped (`TapoRTPRestamp`): FFmpeg counts its timestamps at 48 kHz, as RFC 7587 says, and HomeKit at
///   the sample rate it asked for. On FFmpeg's clock an iPhone took the audio for twice as fast as it was and cut it
///   every moment (a steady tone came out chopped, with no packet lost). FFmpeg then sends plain RTP on the loopback
///   and the relay encrypts it; otherwise FFmpeg's SRTP passes as it is.
///
/// The relay sends from the stream's audio port, the one HomeKit was given for it, and logs HomeKit's receiver reports
/// at debug level.
final class TapoAudioRelay: Sendable {
    static let delay: Duration = .milliseconds(120)

    private let input: UDPSocket
    private let output: UDPSocket
    private let task: Task<Void, Never>

    /// The port FFmpeg sends its SRTP and SRTCP to.
    let inputPort: Int

    /// `clockRate` is the RTP clock of the codec (48000 for Opus, the sample rate for AAC-ELD). A packet that waited more
    /// than `delay + slack` in the relay is dropped (tests give a stalled runner room).
    static func start(target: (address: String, isIPv6: Bool, port: Int), sourcePort: Int, clockRate: Int, key: Data? = nil, restampTo: Int? = nil,
                      delay: Duration = TapoAudioRelay.delay, slack: Duration = TapoRTPSchedule.defaultSlack, name: String = "Audio",
                      log: Logger) async throws -> TapoAudioRelay {
        // Restamped packets are encrypted here: without a key for that, no relay (FFmpeg then sends its own SRTP),
        // never plain audio on the network.
        var restamp: TapoRTPRestamp?
        if let restampTo {
            guard let key, let made = TapoRTPRestamp(key: key, from: clockRate, to: restampTo) else { throw RelayError(description: "no SRTP key to encrypt the restamped audio with") }
            restamp = made
        }
        let input = try await UDPSocket.bind(host: "127.0.0.1", port: 0, bufferSize: 512)
        let output: UDPSocket
        do {
            output = try await UDPSocket.bind(host: target.isIPv6 ? "::" : "0.0.0.0", port: sourcePort, bufferSize: 8)
        } catch {
            await input.close()
            throw error
        }
        guard let inputPort = input.localPort else {
            await input.close()
            await output.close()
            throw RelayError(description: "the audio relay has no local port")
        }
        return TapoAudioRelay(input: input, output: output, inputPort: inputPort, target: target, clockRate: clockRate, key: key, restamp: restamp,
                              reportClock: restampTo ?? clockRate, delay: delay, slack: slack, name: name, log: log)
    }

    struct RelayError: Error, CustomStringConvertible {
        var description: String
    }

    private init(input: UDPSocket, output: UDPSocket, inputPort: Int, target: (address: String, isIPv6: Bool, port: Int), clockRate: Int, key: Data?,
                 restamp initialRestamp: TapoRTPRestamp?, reportClock: Int, delay: Duration, slack: Duration, name: String, log: Logger) {
        self.input = input
        self.output = output
        self.inputPort = inputPort
        let host = target.address, port = target.port
        task = Task {
            var schedule = TapoRTPSchedule(clockRate: clockRate, delay: delay)
            schedule.slack = slack
            // With a restamp, FFmpeg sends plain RTP: its timestamps are brought to HomeKit's clock and the packets
            // encrypted here (SRTP's tag covers the header, so FFmpeg's own SRTP could not be restamped).
            var restamp = initialRestamp
            // HomeKit's RTCP to this port: its receiver reports say how the audio arrives (debug log), on the clock
            // the viewer counts in.
            let reports = TapoReceiverReports(key: key, clockRate: reportClock)
            // Each packet with the time it came, so one that waited behind the others is known for it.
            let (arrivals, arrived) = AsyncStream.makeStream(of: (Data, ContinuousClock.Instant).self, bufferingPolicy: .bufferingNewest(512))
            let reader = Task {
                for await (data, _) in input.datagrams { arrived.yield((data, .now)) }
                arrived.finish()
            }
            defer { reader.cancel() }
            let drain = Task {
                for await (data, _) in output.datagrams {
                    if let line = reports.describe(data) { log.debug("\(name): the viewer reports its audio \(line).") }
                }
            }
            defer { drain.cancel() }
            var sent = 0, worstLate = Duration.zero, worstGap = Duration.zero
            var last: ContinuousClock.Instant?, reported = ContinuousClock.now
            for await (data, arrival) in arrivals {
                let bytes = [UInt8](data)
                // Audio that waited too long behind a burst (FFmpeg stalled, then sent it all) is dropped: sent late,
                // it would keep every packet after it as late.
                if ContinuousClock.now - arrival > delay + schedule.slack { continue }
                let due = schedule.sendTime(for: bytes, arrival: arrival)
                if let due { try? await Task.sleep(until: due, tolerance: .milliseconds(2), clock: .continuous) }
                guard !Task.isCancelled else { break }
                var data = data
                if restamp != nil {
                    guard let secured = restamp?.secure(bytes) else { continue }
                    data = Data(secured)
                }
                do { try await output.send(data, to: host, port: port) } catch {
                    log.debug("Audio relay: a packet could not be sent: \(error)")
                }
                guard let due else { continue }
                let now = ContinuousClock.now
                sent += 1
                worstLate = max(worstLate, now - due)
                if let last { worstGap = max(worstGap, now - last) }
                last = now
                if now - reported >= .seconds(10) {
                    log.debug("\(name): audio relay sent \(sent) packets; at most \(worstLate) late, \(worstGap) apart.")
                    (sent, worstLate, worstGap, reported) = (0, .zero, .zero, now)
                }
            }
        }
    }

    func stop() async {
        task.cancel()
        await input.close()
        await output.close()
    }
}

/// When each RTP packet goes: `delay` after the first came, plus its timestamp's distance from the first's on
/// `clockRate`. RTCP (types 200 to 204) goes at once. A packet whose time is far before it came (FFmpeg stalled), or
/// more than `delay + slack` after (a backlog pushed the times out, or the timestamps jumped), sets a new start from
/// its own arrival, so the relay never piles up lateness nor waits for nothing.
struct TapoRTPSchedule {
    let clockRate: Int
    let delay: Duration
    /// How far before its arrival a packet's time may be before the schedule starts again.
    var behind: Duration = .milliseconds(300)
    /// How much later than `delay` after its arrival a packet may be sent.
    var slack: Duration = defaultSlack
    static let defaultSlack: Duration = .milliseconds(200)

    private var anchor: (time: ContinuousClock.Instant, timestamp: UInt32)?

    init(clockRate: Int, delay: Duration) {
        self.clockRate = clockRate
        self.delay = delay
    }

    /// The time to send `packet`, which came at `arrival`; nil to send it now.
    mutating func sendTime(for packet: [UInt8], arrival: ContinuousClock.Instant) -> ContinuousClock.Instant? {
        guard packet.count >= 12, packet[0] >> 6 == 2 else { return nil }
        // RTCP shares the port: its packet types are 200 to 204 where RTP has a marker bit and a payload type.
        if (200...204).contains(packet[1]) { return nil }
        let timestamp = UInt32(packet[4]) << 24 | UInt32(packet[5]) << 16 | UInt32(packet[6]) << 8 | UInt32(packet[7])
        if let anchor {
            // The distance on the RTP clock, across a wrap of the 32-bit timestamp.
            let ticks = Int(Int32(bitPattern: timestamp &- anchor.timestamp))
            let at = anchor.time + .nanoseconds(Int64(ticks) * 1_000_000_000 / Int64(clockRate))
            if at >= arrival - behind, at <= arrival + delay + slack {
                // Far from the anchor, the next packet becomes it: the 32-bit distance never overflows on a long stream.
                if abs(ticks) > 1 << 28 { self.anchor = (at, timestamp) }
                return at
            }
        }
        anchor = (arrival + delay, timestamp)
        return arrival + delay
    }
}

/// HomeKit's SRTCP receiver reports for a stream, read with the stream's SRTP key: what share of its packets the viewer
/// lost since its last report, and the jitter it measured.
struct TapoReceiverReports: Sendable {
    private let context: SRTPContext?
    let clockRate: Int

    init(key: Data?, clockRate: Int) {
        self.clockRate = clockRate
        if let key, key.count == 30 {
            context = try? SRTPContext(masterKey: Array(key.prefix(16)), masterSalt: Array(key.suffix(14)))
        } else {
            context = nil
        }
    }

    /// "lost 2 % of its packets (5 in all), jitter 12 ms", or nil for anything but a report with a block.
    func describe(_ packet: Data) -> String? {
        guard let context, let plain = try? context.unprotect(rtcp: [UInt8](packet)) else { return nil }
        var offset = 0
        while offset + 8 <= plain.count {
            let count = Int(plain[offset] & 0x1F), type = plain[offset + 1]
            let length = (Int(plain[offset + 2]) << 8 | Int(plain[offset + 3]) + 1) * 4
            let block = offset + (type == 200 ? 28 : 8)
            if type == 200 || type == 201, count > 0, block + 24 <= plain.count {
                let fraction = Double(plain[block + 4]) / 256
                let total = Int(plain[block + 5]) << 16 | Int(plain[block + 6]) << 8 | Int(plain[block + 7])
                let jitter = Int(plain[block + 12]) << 24 | Int(plain[block + 13]) << 16 | Int(plain[block + 14]) << 8 | Int(plain[block + 15])
                return "lost \(Int((fraction * 100).rounded())) % of its packets (\(total) in all), jitter \(jitter * 1000 / max(clockRate, 1)) ms"
            }
            offset += max(length, 4)
        }
        return nil
    }
}

/// RTP and RTCP from FFmpeg, plain, made HomeKit's: timestamps counted on the clock HomeKit expects (for Opus, the
/// sample rate it asked for, where FFmpeg and RFC 7587 count at 48 kHz), then SRTP with the stream's key.
struct TapoRTPRestamp {
    private var context: SRTPContext
    let from: Int
    let to: Int
    /// A timestamp from FFmpeg and what it became: the others are counted from it.
    private var first: UInt32?
    private var firstScaled: UInt32 = 0

    init?(key: Data, from: Int, to: Int) {
        guard key.count == 30, let context = try? SRTPContext(masterKey: Array(key.prefix(16)), masterSalt: Array(key.suffix(14))) else { return nil }
        self.context = context
        self.from = from
        self.to = to
    }

    /// The timestamp on the new clock: the distance from the first one, scaled.
    mutating func scaled(_ timestamp: UInt32) -> UInt32 {
        guard let first else {
            self.first = timestamp
            firstScaled = timestamp
            return timestamp
        }
        let ticks = Int64(Int32(bitPattern: timestamp &- first))
        let scaled = firstScaled &+ UInt32(truncatingIfNeeded: ticks * Int64(to) / Int64(from))
        // Far from the first, and where the scaling is exact, this one becomes the first: the 32-bit distance would
        // overflow after 12 hours of a stream at 48 kHz.
        if ticks > 1 << 28, ticks * Int64(to) % Int64(from) == 0 {
            self.first = timestamp
            firstScaled = scaled
        }
        return scaled
    }

    /// The packet restamped and encrypted; nil when it is neither RTP nor RTCP, or cannot be encrypted.
    mutating func secure(_ packet: [UInt8]) -> [UInt8]? {
        guard packet.count >= 12, packet[0] >> 6 == 2 else { return nil }
        var packet = packet
        func write(_ value: UInt32, at offset: Int) {
            packet[offset] = UInt8(value >> 24)
            packet[offset + 1] = UInt8(value >> 16 & 0xFF)
            packet[offset + 2] = UInt8(value >> 8 & 0xFF)
            packet[offset + 3] = UInt8(value & 0xFF)
        }
        func read(_ offset: Int) -> UInt32 {
            UInt32(packet[offset]) << 24 | UInt32(packet[offset + 1]) << 16 | UInt32(packet[offset + 2]) << 8 | UInt32(packet[offset + 3])
        }
        if (200...204).contains(packet[1]) {
            // A sender report carries the RTP timestamp of its NTP time, after the SSRC and the NTP time.
            if packet[1] == 200, packet.count >= 20 { write(scaled(read(16)), at: 16) }
            return try? context.protect(rtcp: packet)
        }
        write(scaled(read(4)), at: 4)
        return try? context.protect(rtp: packet)
    }
}
