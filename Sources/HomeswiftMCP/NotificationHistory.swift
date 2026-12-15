import Foundation
import Homeswift
import HomeswiftAI
import HomeswiftPlugin
import Logging
import NIOConcurrencyHelpers

/// The Notification History (GLOSSARY.md): what the bridge had to say and what became of it, one JSON object per
/// line in `<directory>/<UTC day>.jsonl`, owner-only. A notification that went out has each channel's result; one
/// that did not says why (its limits, no channel to send to). Days past the Logbook's retention are deleted.
///
/// The text is kept once, in the Home Language: a browser may have read it in its user's own.
public final class NotificationHistory: Sendable {
    /// What became of a notification.
    public enum Outcome: String, Sendable, CaseIterable {
        /// Every channel it was sent to took it.
        case sent
        /// A channel took it and another refused it.
        case partlySent
        /// Every channel it was sent to refused it.
        case failed
        /// The same event about the same thing went out less than 15 minutes before.
        case cooldown
        /// 12 notifications had gone out within the hour.
        case hourlyLimit
        /// No channel is on and set up.
        case noChannel
    }

    public struct Entry: Sendable {
        public var date: Date
        public var event: NotificationEvent
        public var title: String
        public var message: String
        /// What it is about, when the event has several (an accessory's id, a plugin's label).
        public var subject: String
        /// The Automation whose Notify Step wrote it.
        public var automation: String?
        /// That Automation's id, for a link to it.
        public var automationId: String?
        /// When the one before it went out, for one its cooldown held back.
        public var earlier: Date?
        public var outcome: Outcome
        /// `sendAll`'s answer: `{"channel", "ok", "error"?}` each, the errors already redacted.
        public var channels: [JSONValue]

        public init(date: Date = Date(), event: NotificationEvent, title: String, message: String, subject: String = "", automation: String? = nil, automationId: String? = nil, earlier: Date? = nil, outcome: Outcome, channels: [JSONValue] = []) {
            self.automationId = automationId
            self.earlier = earlier
            self.date = date
            self.event = event
            self.title = title
            self.message = message
            self.subject = subject
            self.automation = automation
            self.outcome = outcome
            self.channels = channels
        }

        var json: JSONValue {
            var object: [String: JSONValue] = [
                "ts": .string(ISO8601DateFormatter().string(from: date)),
                "event": .string(event.rawValue),
                "title": .string(Redaction.redactText(title)),
                // Masked before it is cut: a secret cut in two no longer looks like one.
                "message": .string(NotificationRules.truncate(Redaction.redactText(message), NotificationHistory.messageMax)),
                "outcome": .string(outcome.rawValue),
            ]
            if !subject.isEmpty { object["subject"] = .string(subject) }
            if let automation { object["automation"] = .string(automation) }
            if let automationId { object["automationId"] = .string(automationId) }
            if let earlier { object["earlier"] = .string(ISO8601DateFormatter().string(from: earlier)) }
            if !channels.isEmpty { object["channels"] = .array(channels) }
            return .object(object)
        }
    }

    public struct Query: Sendable {
        public var event: String?
        /// An `Outcome`, `heldBack` for the two limits, or `notSent` for every one that did not reach every channel.
        public var outcome: String?
        public var since: Date?
        public var until: Date?
        public var limit: Int

        public init(event: String? = nil, outcome: String? = nil, since: Date? = nil, until: Date? = nil, limit: Int = 100) {
            self.event = event
            self.outcome = outcome
            self.since = since
            self.until = until
            self.limit = limit
        }
    }

    /// A message is kept up to this many characters: the digest is long.
    static let messageMax = 2000
    public static let outcomeFilters = Outcome.allCases.map(\.rawValue) + ["heldBack", "notSent"]

    /// What became of one sent to its channels, from `sendAll`'s answer.
    public static func outcome(of results: [JSONValue]) -> Outcome {
        let taken = results.filter { $0["ok"] == true }.count
        return taken == 0 ? .failed : taken == results.count ? .sent : .partlySent
    }

    public let directory: URL
    private let lock = NIOLock()
    /// The last day days past the retention were looked for.
    private let pruned = NIOLockedValueBox<String?>(nil)
    private let logger: Logger

    public init(directory: URL, logger: Logger = Logger(label: "homeswift.notifications")) {
        self.directory = directory
        self.logger = logger
    }

    static func day(_ date: Date) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    private func file(_ day: String) -> URL { directory.appendingPathComponent("\(day).jsonl") }

    /// The days kept, newest first.
    private func days() -> [String] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
        return names.filter { $0.hasSuffix(".jsonl") }.map { String($0.dropLast(6)) }.sorted(by: >)
    }

    /// Adds an entry, and once a day deletes the days older than `retentionDays`.
    public func record(_ entry: Entry, retentionDays: Int = HistoryRetention.defaultDays) {
        lock.withLock {
            do {
                let day = Self.day(entry.date)
                let url = file(day)
                let line = entry.json.encoded() + Data("\n".utf8)
                // Only a day with no file yet gets a new one: a file that cannot be opened is never written over.
                if FileManager.default.fileExists(atPath: url.path) {
                    let handle = try FileHandle(forWritingTo: url)
                    defer { try? handle.close() }
                    try handle.seekToEnd()
                    try handle.write(contentsOf: line)
                } else {
                    try OwnerOnlyFile.write(line, to: url)
                }
                let today = Self.day(Date())
                guard pruned.withLockedValue({ last in defer { last = today }; return last != today }) else { return }
                let oldest = Self.day(Date().addingTimeInterval(-Double(max(retentionDays, 1)) * 86400))
                for old in days() where old < oldest { try? FileManager.default.removeItem(at: file(old)) }
            } catch {
                logger.warning("Could not write the notification history", metadata: ["path": "\(directory.path)", "error": "\(error)"])
            }
        }
    }

    /// The entries a query matches, newest first: `{"total", "entries", "kept", "counts"}`, `total` before `limit`,
    /// `kept` every entry in the query's time range. `counts` are what the filters would find in that range:
    /// `outcomes` for the query's event, `events` for its outcome.
    public func entriesJSON(_ query: Query = Query()) -> JSONValue {
        let formatter = ISO8601DateFormatter()
        var matched: [JSONValue] = []
        var kept = 0
        var outcomes: [String: Int] = [:], events: [String: Int] = [:]
        let texts = lock.withLock { days().compactMap { try? String(contentsOf: file($0), encoding: .utf8) } }
        for text in texts {
            for line in text.split(separator: "\n").reversed() {
                guard let entry = try? JSONValue(string: String(line)), entry.objectValue != nil else { continue }
                let date = entry["ts"]?.stringValue.flatMap(formatter.date(from:))
                if let since = query.since, let date, date < since { continue }
                if let until = query.until, let date, date >= until { continue }
                kept += 1
                let ofEvent = query.event.map { entry["event"]?.stringValue == $0 } ?? true
                let ofOutcome = query.outcome.map { Self.entry(entry, hasOutcome: $0) } ?? true
                if ofEvent, let outcome = entry["outcome"]?.stringValue { outcomes[outcome, default: 0] += 1 }
                if ofOutcome, let event = entry["event"]?.stringValue { events[event, default: 0] += 1 }
                if ofEvent, ofOutcome { matched.append(entry) }
            }
        }
        // By its time, not by when it was written: one that went out is written once its channels answered.
        let time = { (entry: JSONValue) in entry["ts"]?.stringValue ?? "" }
        matched = matched.enumerated().sorted { time($0.element) != time($1.element) ? time($0.element) > time($1.element) : $0.offset < $1.offset }.map(\.element)
        let limit = min(max(query.limit, 1), 1000)
        let numbers = { (counts: [String: Int]) in JSONValue.object(counts.mapValues { .number(Double($0)) }) }
        return ["total": .number(Double(matched.count)), "entries": .array(Array(matched.prefix(limit))), "kept": .number(Double(kept)),
                "counts": ["outcomes": numbers(outcomes), "events": numbers(events)]]
    }

    static func entry(_ entry: JSONValue, hasOutcome outcome: String) -> Bool {
        let own = entry["outcome"]?.stringValue ?? ""
        switch outcome {
        case "notSent": return own != Outcome.sent.rawValue
        case "heldBack": return own == Outcome.cooldown.rawValue || own == Outcome.hourlyLimit.rawValue
        default: return own == outcome
        }
    }
}
