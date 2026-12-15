import Crypto
import Foundation
import Homeswift
import HomeswiftAI
import HomeswiftNetwork
import HomeswiftPlugin
import Logging

// Notifications, ported from Glass UI (notifications.service.ts, notification-channels.ts, web-push.service.ts):
// the channels (a webhook, ntfy, Pushover, Telegram, Web Push to the browsers that subscribed), which events
// go out, and a dispatcher with Glass UI's limits: an event about the same thing at most once per 15 minutes,
// 12 notifications an hour, 5 tests a minute. Kept in notifications.json next to config.json, owner-only;
// the API gives the secrets back as ******** and never shows the Web Push keys. The file is not config.json, so
// neither get_config nor the Assistant ever reads it.

public enum NotificationEvent: String, CaseIterable, Sendable, Codable {
    /// Glass UI's homebridgeUp: homeswift started (not after a restart it did itself).
    case bridgeStarted
    /// homebridgeDown: homeswift stops (not for a restart).
    case bridgeStopped
    /// childBridgeCrashLoop: a plugin logged an error (a plugin that did not start says so at error level).
    case pluginError
    /// An accessory has answered No Response for 5 minutes while its plugin is not paused.
    case accessoryOffline
    /// An automation ran a scene and some of its actions failed.
    case sceneFailed
    /// The daily instance backup (the web UI's Settings › Backups) failed.
    case backupFailed
    /// The daily instance backup was saved; every day, so it waits to be turned on.
    case backupSucceeded
    /// dailyDigest: the Assistant's digest of the day, at `dailyDigestTime`.
    case dailyDigest
    /// An Automation's Notify Step.
    case automationMessage
    /// Something new stands out in the energy (`EnergyStory`): a charging state or an outlet switching on and off, the
    /// night floor; at most once a day each.
    case energyInsight
    /// A door or gate (a Garage Door Opener, a Door) has stayed open 10 minutes (`SecurityAlerts`).
    case doorLeftOpen
    /// A lock reports itself jammed.
    case lockJammed
    /// A Security System's alarm went off.
    case alarmTriggered
    case test

    /// What the settings page calls it.
    var label: String {
        switch self {
        case .bridgeStarted: "Homeswift started"
        case .bridgeStopped: "Homeswift stopped"
        case .pluginError: "A plugin reported an error"
        case .accessoryOffline: "An accessory stopped responding"
        case .sceneFailed: "An automation failed"
        case .backupFailed: "The scheduled backup failed"
        case .backupSucceeded: "The scheduled backup was saved"
        case .dailyDigest: "Daily digest from the Assistant"
        case .automationMessage: "A message from an automation"
        case .energyInsight: "Something stands out in the energy use"
        case .doorLeftOpen: "A door or gate was left open"
        case .lockJammed: "A lock is jammed"
        case .alarmTriggered: "The alarm went off"
        case .test: "Test"
        }
    }

    static let configurable: [NotificationEvent] = allCases.filter { $0 != .test }
    /// On unless turned off; the digest uses the Assistant's quota and a successful backup comes every day, so
    /// they wait to be turned on.
    var onByDefault: Bool { self != .dailyDigest && self != .backupSucceeded }
}

public enum NotificationChannel: String, CaseIterable, Sendable {
    case webhook, ntfy, pushover, telegram, browser
}

public struct NotificationSettings: Codable, Sendable, Equatable {
    public struct Webhook: Codable, Sendable, Equatable {
        public var enabled = false
        public var url = ""
        public var auth = "none"
        public var username = ""
        public var password = ""
        public var token = ""
        public var headers: [String: String] = [:]
        public init() {}
        enum CodingKeys: String, CodingKey { case enabled, url, auth, username, password, token, headers }
        public init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            enabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? false
            url = try c.decodeIfPresent(String.self, forKey: .url) ?? ""
            auth = try c.decodeIfPresent(String.self, forKey: .auth) ?? "none"
            username = try c.decodeIfPresent(String.self, forKey: .username) ?? ""
            password = try c.decodeIfPresent(String.self, forKey: .password) ?? ""
            token = try c.decodeIfPresent(String.self, forKey: .token) ?? ""
            headers = try c.decodeIfPresent([String: String].self, forKey: .headers) ?? [:]
        }
        var authorization: String? {
            switch auth {
            case "bearer": "Bearer \(token)"
            case "basic": "Basic " + Data("\(username):\(password)".utf8).base64EncodedString()
            default: nil
            }
        }
    }
    public struct Ntfy: Codable, Sendable, Equatable { public var enabled = false; public var server = "https://ntfy.sh"; public var topic = ""; public var token = "" }
    public struct Pushover: Codable, Sendable, Equatable { public var enabled = false; public var userKey = ""; public var appToken = "" }
    public struct Telegram: Codable, Sendable, Equatable { public var enabled = false; public var botToken = ""; public var chatId = "" }
    public struct Browser: Codable, Sendable, Equatable { public var enabled = false }
    public struct Channels: Codable, Sendable, Equatable {
        public var webhook = Webhook(), ntfy = Ntfy(), pushover = Pushover(), telegram = Telegram(), browser = Browser()
    }

    public var channels = Channels()
    /// Events turned on or off; missing ones take their default.
    public var events: [String: Bool] = [:]
    /// When the daily digest goes, HH:mm local time.
    public var dailyDigestTime = "08:00"
    /// Generated the first time a browser asks; never shown.
    public var webPushKeys: WebPush.Keys?
    public var subscriptions: [WebPush.Subscription] = []
    /// The web UI's address the links of notifications use (a tap, a button), when the one it starts on is not the one
    /// a phone reaches (a reverse proxy, a tunnel).
    public var address: String?

    public init() {}

    public func isOn(_ event: NotificationEvent) -> Bool { events[event.rawValue] ?? event.onByDefault }

    func isEnabled(_ channel: NotificationChannel) -> Bool {
        switch channel {
        case .webhook: channels.webhook.enabled
        case .ntfy: channels.ntfy.enabled
        case .pushover: channels.pushover.enabled
        case .telegram: channels.telegram.enabled
        case .browser: channels.browser.enabled
        }
    }

    func isConfigured(_ channel: NotificationChannel) -> Bool {
        switch channel {
        case .webhook: !channels.webhook.url.isEmpty
        case .ntfy: !channels.ntfy.server.isEmpty && !channels.ntfy.topic.isEmpty
        case .pushover: !channels.pushover.userKey.isEmpty && !channels.pushover.appToken.isEmpty
        case .telegram: !channels.telegram.botToken.isEmpty && !channels.telegram.chatId.isEmpty
        case .browser: true
        }
    }

    /// Every secret the settings hold, to scrub from error texts (a failed request's URL can carry one).
    var secrets: [String] {
        let webhook = channels.webhook
        let authorization: String = webhook.authorization ?? ""
        let credentials: String = authorization.split(separator: " ", maxSplits: 1).last.map(String.init) ?? ""
        var values: [String] = [webhook.url, webhook.username, webhook.password, webhook.token, authorization, credentials]
        values += [channels.ntfy.token, channels.pushover.userKey, channels.pushover.appToken, channels.telegram.botToken]
        values += Array(webhook.headers.values)
        // Shorter values would scrub ordinary characters out of the error text ("HTTP 401" with a header "1").
        return values.filter { $0.count >= 4 }
    }

    /// The fields never sent back in clear, by channel.
    static let secretFields: [NotificationChannel: Set<String>] = [.webhook: ["url", "username", "password", "token"], .ntfy: ["token"], .pushover: ["userKey", "appToken"], .telegram: ["botToken"]]
    public static let placeholder = "********"
}

public struct NotificationMessage: Sendable {
    public var event: NotificationEvent
    /// Put in the reader's language when sent (`NotificationText`).
    public var title: NotificationText
    public var message: NotificationText
    /// Higher priority for outages (ntfy, Pushover, Web Push).
    public var urgent = false
    /// The web UI page it is about, for channels that can open it: a tap opens it.
    public var path: String?
    /// An Automation's buttons (`NotificationActions.swift`).
    var buttons: [DeliveredButton] = []
    /// The Automation whose Notify Step wrote it, for the Notification History.
    var automation: String?
    /// That Automation's id, for the history's link to it.
    var automationId: String?
}

enum NotificationRules {
    static let cooldown: TimeInterval = 15 * 60
    static let maxPerHour = 12
    static let maxTestsPerMinute = 5
    static let offlineGrace: TimeInterval = 5 * 60
    static let pushBodyMax = 1000
    /// The VAPID `sub` push services may write to; HOMESWIFT_WEB_PUSH_SUBJECT (mailto: or https:) replaces it.
    static var subject: String {
        let value = ProcessInfo.processInfo.environment["HOMESWIFT_WEB_PUSH_SUBJECT"] ?? ""
        return value.hasPrefix("mailto:") || value.hasPrefix("https://") ? value : "mailto:homeswift@users.noreply.github.com"
    }

    /// Text cut to `max` characters (or UTF-8 bytes), ending with an ellipsis when it was cut.
    static func truncate(_ text: String, _ max: Int, bytes: Bool = false) -> String {
        let size = { (value: String) in bytes ? value.utf8.count : value.count }
        guard size(text) > max else { return text }
        var out = ""
        for character in text {
            if size(out) + size(String(character)) > max - size("…") { break }
            out.append(character)
        }
        return out.trimmingCharacters(in: .whitespaces) + "…"
    }

    static func isHTTPURL(_ text: String) -> Bool {
        guard let url = URL(string: text), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https", url.host?.isEmpty == false else { return false }
        return !text.contains(where: \.isWhitespace)
    }

    static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) == text.startIndex..<text.endIndex
    }
}

extension HomeswiftCatalog {
    // MARK: Settings

    /// The settings as a page may see them: each stored secret as ********, the events with their labels, the
    /// browsers that subscribed (without their keys).
    public func notificationSettingsJSON() -> JSONValue {
        let settings = home.notifications.value
        guard var channels = (try? JSONValue(encoding: settings.channels))?.objectValue else { return .null }
        for (channel, fields) in NotificationSettings.secretFields {
            guard var object = channels[channel.rawValue]?.objectValue else { continue }
            for field in fields { object[field] = .string((object[field]?.stringValue ?? "").isEmpty ? "" : NotificationSettings.placeholder) }
            if channel == .webhook {
                object["headers"] = .object(settings.channels.webhook.headers.mapValues { .string($0.isEmpty ? "" : NotificationSettings.placeholder) })
            }
            channels[channel.rawValue] = .object(object)
        }
        return [
            "channels": .object(channels),
            "events": .array(NotificationEvent.configurable.map { ["name": .string($0.rawValue), "label": .string($0.label), "enabled": .bool(settings.isOn($0))] }),
            "dailyDigestTime": .string(settings.dailyDigestTime),
            "address": .string(settings.address ?? ""), "defaultAddress": home.uiAddress.withLockedValue { $0 }.map(JSONValue.string) ?? .null,
            "subscriptions": .array(settings.subscriptions.map(Self.subscriptionJSON)),
            "assistant": .bool(host.assistant != nil),
        ]
    }

    static func subscriptionJSON(_ subscription: WebPush.Subscription) -> JSONValue {
        var object: [String: JSONValue] = ["id": .string(subscription.id), "label": .string(subscription.label), "createdAt": .string(subscription.createdAt),
                                           "service": .string(URL(string: subscription.endpoint)?.host ?? "")]
        if let username = subscription.username { object["username"] = .string(username) }
        return .object(object)
    }

    /// Replaces the settings given: `channels` (a secret sent back as ******** keeps the stored one, an empty
    /// string clears it), `events` (an object of booleans, or the list `notificationSettingsJSON` gives),
    /// `dailyDigestTime`. A channel turned on must be complete.
    public func updateNotificationSettings(_ body: JSONValue) throws -> JSONValue {
        try home.notifications.update { settings in
            var channels = (try JSONValue(encoding: settings.channels)).objectValue ?? [:]
            for channel in NotificationChannel.allCases {
                guard let given = body["channels"]?[channel.rawValue]?.objectValue, var target = channels[channel.rawValue]?.objectValue else { continue }
                for (field, value) in given where target[field] != nil {
                    if channel == .webhook, field == "headers" {
                        guard let headers = value.objectValue else { throw CatalogError("Webhook headers must be an object") }
                        var replacement: [String: JSONValue] = [:]
                        for (name, raw) in headers {
                            guard let text = raw.stringValue else { throw CatalogError("Webhook header values must be text") }
                            if text == NotificationSettings.placeholder {
                                guard let saved = settings.channels.webhook.headers.first(where: { $0.key.lowercased() == name.lowercased() })?.value else {
                                    throw CatalogError("Enter a value for the new webhook header")
                                }
                                replacement[name] = .string(saved)
                            } else { replacement[name] = .string(text) }
                        }
                        target[field] = .object(replacement)
                        continue
                    }
                    if let flag = value.boolValue { target[field] = .bool(flag); continue }
                    guard let text = value.stringValue else { continue }
                    if NotificationSettings.secretFields[channel]?.contains(field) == true, text == NotificationSettings.placeholder { continue }
                    target[field] = .string(channel == .webhook && ["username", "password", "token"].contains(field) ? text : text.trimmingCharacters(in: .whitespacesAndNewlines))
                }
                channels[channel.rawValue] = .object(target)
            }
            let next = try JSONValue.object(channels).decode(NotificationSettings.Channels.self)
            try Self.validate(next)
            settings.channels = next
            if let events = body["events"]?.objectValue {
                for (name, value) in events where NotificationEvent(rawValue: name) != nil && name != "test" { if let flag = value.boolValue { settings.events[name] = flag } }
            } else if let events = body["events"]?.arrayValue {
                for event in events { if let name = event["name"]?.stringValue, NotificationEvent(rawValue: name) != nil, let flag = event["enabled"]?.boolValue { settings.events[name] = flag } }
            }
            if let address = body["address"]?.stringValue?.trimmingCharacters(in: .whitespaces) {
                guard address.isEmpty || (NotificationRules.isHTTPURL(address) && URL(string: address)?.query == nil) else { throw CatalogError("The address must be an http(s) URL, such as https://home.example.com") }
                settings.address = address.isEmpty ? nil : address
            }
            if let time = body["dailyDigestTime"]?.stringValue {
                guard SceneRules.isTime(time) else { throw CatalogError("The digest time must be HH:mm") }
                settings.dailyDigestTime = time
            }
            for channel in NotificationChannel.allCases where settings.isEnabled(channel) && !settings.isConfigured(channel) {
                throw CatalogError("The \(channel.rawValue) channel is on but not fully set up")
            }
        }
        return notificationSettingsJSON()
    }

    static func validate(_ channels: NotificationSettings.Channels) throws {
        let fail = { (message: String) in CatalogError(message) }
        if !channels.webhook.url.isEmpty, !NotificationRules.isHTTPURL(channels.webhook.url) { throw fail("The webhook URL must be an http(s) URL") }
        let hook = channels.webhook
        guard ["none", "basic", "bearer"].contains(hook.auth) else { throw fail("Invalid webhook authentication") }
        if hook.auth == "basic", hook.username.contains(":") { throw fail("The Basic auth username cannot contain a colon") }
        if hook.enabled && ((hook.auth == "bearer" && hook.token.isEmpty) || (hook.auth == "basic" && (hook.username.isEmpty || hook.password.isEmpty))) {
            throw fail("Complete the webhook authentication fields")
        }
        if hook.auth == "bearer", !hook.token.isEmpty, !NotificationRules.matches(hook.token, #"[A-Za-z0-9._~+/=-]+"#) { throw fail("Invalid webhook bearer token") }
        guard hook.headers.count <= 32 else { throw fail("Use at most 32 webhook headers") }
        var names = Set<String>()
        let reserved: Set<String> = ["host", "content-length", "content-type", "connection", "transfer-encoding", "trailer", "te", "upgrade", "expect", "proxy-authorization"]
        for (name, value) in hook.headers {
            guard NotificationRules.matches(name, #"[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}"#), names.insert(name.lowercased()).inserted,
                  !reserved.contains(name.lowercased()), !(hook.auth != "none" && name.lowercased() == "authorization") else {
                throw fail("Invalid, duplicate or reserved webhook header name")
            }
            guard value.utf8.count <= 4096, value.unicodeScalars.allSatisfy({ $0.value >= 32 && $0.value <= 126 }) else {
                throw fail("Webhook header values must be single-line ASCII text, up to 4096 bytes")
            }
        }
        if !channels.ntfy.server.isEmpty, !NotificationRules.isHTTPURL(channels.ntfy.server) { throw fail("The ntfy server must be an http(s) URL") }
        if !channels.ntfy.topic.isEmpty, !NotificationRules.matches(channels.ntfy.topic, #"[\w-]{1,64}"#) { throw fail("The ntfy topic may only use letters, numbers, - and _ (up to 64)") }
        if !channels.ntfy.token.isEmpty, !NotificationRules.matches(channels.ntfy.token, #"[\w.-]{1,256}"#) { throw fail("Invalid ntfy access token") }
        if !channels.pushover.userKey.isEmpty, !NotificationRules.matches(channels.pushover.userKey, #"\w{1,64}"#) { throw fail("Invalid Pushover user key") }
        if !channels.pushover.appToken.isEmpty, !NotificationRules.matches(channels.pushover.appToken, #"\w{1,64}"#) { throw fail("Invalid Pushover application token") }
        if !channels.telegram.botToken.isEmpty, !NotificationRules.matches(channels.telegram.botToken, #"\d{1,20}:[\w-]{20,100}"#) { throw fail("Invalid Telegram bot token") }
        if !channels.telegram.chatId.isEmpty, !NotificationRules.matches(channels.telegram.chatId, #"-?\d{1,20}|@\w{4,64}"#) { throw fail("Invalid Telegram chat id") }
    }

    // MARK: Web Push

    /// The VAPID public key browsers subscribe with, made (and kept) the first time it is asked for.
    public func webPushPublicKey() throws -> String {
        if let keys = home.notifications.value.webPushKeys, keys.isValid { return keys.publicKey }
        return try home.notifications.update { settings in
            if let keys = settings.webPushKeys, keys.isValid { return keys.publicKey }
            let keys = WebPush.Keys.generate()
            settings.webPushKeys = keys
            // New keys make every subscription made with the old ones useless.
            settings.subscriptions = []
            logger.info("Made the VAPID keys for browser notifications")
            return keys.publicKey
        }
    }

    /// Adds (or refreshes) a browser's subscription, `PushSubscription.toJSON()` with a `label`.
    /// `language` is the page's (its `Accept-Language`), for the notifications this browser receives.
    public func subscribeToPush(_ body: JSONValue, username: String?, language: String? = nil) throws -> JSONValue {
        guard let endpoint = body["endpoint"]?.stringValue, endpoint.count <= 2048, let url = URL(string: endpoint), url.scheme == "https", url.host?.isEmpty == false, url.user == nil else {
            throw CatalogError("The push endpoint must be an https URL")
        }
        // The bridge posts to the endpoint: only the browsers' push services, so a user cannot point it at a LAN address.
        guard let host = url.host?.lowercased(), url.port == nil || url.port == 443, WebPush.isPushService(host) else {
            throw CatalogError("The push endpoint is not a known browser push service")
        }
        guard let p256dh = body["keys"]?["p256dh"]?.stringValue, let auth = body["keys"]?["auth"]?.stringValue,
              WebPush.data(base64url: p256dh)?.count == 65, WebPush.data(base64url: auth)?.count == 16 else { throw CatalogError("Invalid push subscription keys") }
        let label = String((body["label"]?.stringValue?.trimmingCharacters(in: .whitespaces).nonEmpty ?? url.host ?? "browser").prefix(100))
        _ = try webPushPublicKey()
        let id = String(SHA256Hex.of(endpoint).prefix(16))
        let subscription = WebPush.Subscription(id: id, endpoint: endpoint, p256dh: p256dh, auth: auth, label: label, username: username, createdAt: SceneRules.now(), language: language.map(HomeLanguage.resolve))
        try home.notifications.update { settings in
            settings.subscriptions.removeAll { $0.endpoint == endpoint }
            guard settings.subscriptions.count < 20 else { throw CatalogError("At most 20 devices can receive browser notifications") }
            guard settings.subscriptions.count(where: { $0.username == username }) < 5 else {
                throw CatalogError("At most 5 devices per user can receive browser notifications")
            }
            settings.subscriptions.append(subscription)
        }
        return Self.subscriptionJSON(subscription)
    }

    /// Removes a subscription by its endpoint (this browser) or its id (any).
    public func unsubscribeFromPush(endpoint: String? = nil, id: String? = nil) throws -> Bool {
        try home.notifications.update { settings in
            let before = settings.subscriptions.count
            settings.subscriptions.removeAll { (endpoint != nil && $0.endpoint == endpoint) || (id != nil && $0.id == id) }
            return settings.subscriptions.count != before
        }
    }

    /// Sends to every subscribed browser (or the one with this endpoint); how many it reached. Forgets the ones
    /// the push service no longer knows.
    func sendPush(_ message: NotificationMessage, endpoint: String? = nil) async throws -> Int {
        let settings = home.notifications.value
        let targets = settings.subscriptions.filter { endpoint == nil || $0.endpoint == endpoint }
        guard let keys = settings.webPushKeys, keys.isValid, !targets.isEmpty else { throw CatalogError(endpoint != nil ? "This browser is not subscribed" : "No browser is subscribed") }
        // In each reader's Language (`readerLanguage`): built and encoded once per language.
        let homeTongue = homeLanguage
        var encoded: [String: Data] = [:]
        func payload(_ language: String) throws -> Data {
            if let made = encoded[language] { return made }
            var fields: [String: JSONValue] = [
                "title": .string("\(instanceName): \(message.title.text(in: language))"), "body": .string(NotificationRules.truncate(message.message.text(in: language), NotificationRules.pushBodyMax)),
                "tag": .string(message.event.rawValue), "path": .string(WebPush.localPath(message.path)), "urgent": .bool(message.urgent),
            ]
            // Buttons where the browser shows them (Chromium): each acts with its token, or opens its page.
            if !message.buttons.isEmpty {
                fields["tag"] = .string("\(message.event.rawValue)-\(UUID().uuidString.prefix(8))")
                fields["actions"] = .array(message.buttons.enumerated().map { index, button in
                    var object: [String: JSONValue] = ["action": .string("b\(index)"), "title": .string(button.label)]
                    if let token = button.token { object["act"] = .string("/notify/act/\(token)") }
                    if let path = button.path { object["path"] = .string(WebPush.localPath(path)) }
                    return .object(object)
                })
            }
            let made = JSONValue.object(fields).encoded()
            encoded[language] = made
            return made
        }
        let http = home.http
        var gone: [String] = [], errors: [String] = []
        var sent = 0
        for target in targets {
            do {
                try await WebPush.send(payload(readerLanguage(of: target, home: homeTongue)), to: target, keys: keys, subject: NotificationRules.subject, urgent: message.urgent, http: http)
                sent += 1
            } catch is WebPush.Gone {
                gone.append(target.endpoint)
            } catch {
                errors.append("\(target.label): \(error)")
            }
        }
        if !gone.isEmpty {
            logger.info("Removed \(gone.count) browser notification subscription(s) the push service no longer knows")
            try? home.notifications.update { $0.subscriptions.removeAll { gone.contains($0.endpoint) } }
        }
        guard sent > 0 else { throw CatalogError(errors.isEmpty ? "Every subscribed browser has unsubscribed" : errors.joined(separator: "; ")) }
        return sent
    }

    // MARK: Sending

    var instanceName: String { host.mainBridge.name }

    /// The Home Language: what goes out on the shared channels.
    var homeLanguage: String { host.configuration.homeLanguage ?? "en" }

    /// A browser's reader's Language: the one their account chose (`userLanguage`, the web UI's), else the page's when
    /// it subscribed, else the Home Language.
    func readerLanguage(of subscription: WebPush.Subscription, home: String) -> String {
        if let user = subscription.username, let chosen = userLanguage(user) { return HomeLanguage.resolve(chosen) }
        return subscription.language ?? home
    }

    /// Sends one message on one channel; throws what went wrong, its secrets scrubbed by the caller.
    func send(_ message: NotificationMessage, on channel: NotificationChannel, settings: NotificationSettings) async throws {
        let language = homeLanguage
        let title = "\(instanceName): \(message.title.text(in: language))"
        let text = message.message.text(in: language)
        let http = home.http
        func post(_ url: String, headers: [(String, String)], body: Data) async throws {
            guard let target = URL(string: url) else { throw CatalogError("invalid URL") }
            let response = try await http.send(HTTPRequest(method: "POST", url: target, headers: headers.map { (name: $0.0, value: $0.1) }, body: body))
            // The body may echo the request, a token with it: the status only.
            guard (200..<300).contains(response.status) else { throw CatalogError("HTTP \(response.status)") }
        }
        // Where a tap and each button lead, as addresses a phone opens; nil without a known address.
        let address = notificationAddress
        let link = { (path: String?) -> String? in path.flatMap { path in address.map { $0 + WebPush.localPath(path) } } }
        let act = { (token: String) -> String? in address.map { "\($0)/notify/act/\(token)" } }
        switch channel {
        case .webhook:
            var fields: [String: JSONValue] = ["event": .string(message.event.rawValue), "title": .string(title), "message": .string(text),
                                             "instance": .string(instanceName), "timestamp": .string(SceneRules.now())]
            if let url = link(message.path) { fields["url"] = .string(url) }
            if !message.buttons.isEmpty {
                fields["buttons"] = .array(message.buttons.map { button in
                    var object: [String: JSONValue] = ["label": .string(button.label)]
                    if let token = button.token, let url = act(token) { object["post"] = .string(url) }
                    if let url = link(button.path) { object["url"] = .string(url) }
                    return .object(object)
                })
            }
            let body = JSONValue.object(fields)
            let hook = settings.channels.webhook
            var headers = [("Content-Type", "application/json")] + hook.headers.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }
            if let authorization = hook.authorization { headers.append(("Authorization", authorization)) }
            try await post(hook.url, headers: headers, body: body.encoded())
        case .ntfy:
            let ntfy = settings.channels.ntfy
            // Header values must be ASCII: a title in another language (Résumé du jour) goes RFC 2047-encoded, which ntfy reads.
            let oneLine = String(title.map { $0.isNewline ? " " : $0 })
            let headerTitle = oneLine.allSatisfy(\.isASCII) ? oneLine : "=?UTF-8?B?\(Data(oneLine.utf8).base64EncodedString())?="
            var headers = [("Title", headerTitle), ("Priority", message.urgent ? "high" : "default"), ("Tags", "homeswift")]
            if !ntfy.token.isEmpty { headers.append(("Authorization", "Bearer \(ntfy.token)")) }
            let server = ntfy.server.hasSuffix("/") ? String(ntfy.server.dropLast()) : ntfy.server
            // Buttons: ntfy's JSON publishing, which keeps their labels in any language.
            if !message.buttons.isEmpty {
                var body: [String: JSONValue] = ["topic": .string(ntfy.topic), "title": .string(title), "message": .string(NotificationRules.truncate(text, 4096, bytes: true)),
                                                 "priority": .number(message.urgent ? 4 : 3), "tags": ["homeswift"]]
                if let url = link(message.path) { body["click"] = .string(url) }
                body["actions"] = .array(message.buttons.compactMap { button -> JSONValue? in
                    if let token = button.token, let url = act(token) {
                        return ["action": "http", "label": .string(button.label), "url": .string(url), "method": "POST", "clear": true]
                    }
                    guard let url = link(button.path) else { return nil }
                    return ["action": "view", "label": .string(button.label), "url": .string(url), "clear": true]
                })
                try await post(server, headers: headers.filter { $0.0 == "Authorization" } + [("Content-Type", "application/json")], body: JSONValue.object(body).encoded())
                return
            }
            if let url = link(message.path), url.allSatisfy(\.isASCII) { headers.append(("Click", url)) }
            try await post("\(server)/\(ntfy.topic)", headers: headers, body: Data(NotificationRules.truncate(text, 4096, bytes: true).utf8))
        case .pushover:
            let fields = [
                ("token", settings.channels.pushover.appToken), ("user", settings.channels.pushover.userKey), ("title", NotificationRules.truncate(title, 250)),
                ("message", NotificationRules.truncate(text, 1024)), ("priority", message.urgent ? "1" : "0"),
            ] + (link(message.path).map { [("url", $0), ("url_title", NotificationText(message.buttons.isEmpty ? "Open in Homeswift" : "Choose in Homeswift").text(in: language))] } ?? [])
            let form = URLEncoding.form(fields)
            try await post("https://api.pushover.net/1/messages.json", headers: [("Content-Type", "application/x-www-form-urlencoded")], body: Data(form.utf8))
        case .telegram:
            var fields: [String: JSONValue] = ["chat_id": .string(settings.channels.telegram.chatId), "text": .string(NotificationRules.truncate("\(title)\n\(text)", 4096)),
                                             "disable_web_page_preview": true]
            // A row per button: a callback the bridge reads, or a link to a page (Telegram wants an http(s) one).
            let rows: [JSONValue] = message.buttons.compactMap { button in
                if let token = button.token { return [["text": .string(button.label), "callback_data": .string("hs:\(token)")]] }
                guard let url = link(button.path) else { return nil }
                return [["text": .string(button.label), "url": .string(url)]]
            }
            if !rows.isEmpty { fields["reply_markup"] = ["inline_keyboard": .array(rows)] }
            let body = JSONValue.object(fields)
            let url = "https://api.telegram.org/bot\(settings.channels.telegram.botToken)/sendMessage"
            do {
                try await post(url, headers: [("Content-Type", "application/json")], body: body.encoded())
            } catch where rows.contains(where: { $0[0]?["url"] != nil }) {
                // Telegram refuses a link it finds invalid (an address on the home network): the message goes with its
                // callbacks only, the confirmation page left to the other channels.
                fields["reply_markup"] = ["inline_keyboard": .array(rows.filter { $0[0]?["url"] == nil })]
                if rows.allSatisfy({ $0[0]?["url"] != nil }) { fields.removeValue(forKey: "reply_markup") }
                try await post(url, headers: [("Content-Type", "application/json")], body: JSONValue.object(fields).encoded())
            }
        case .browser:
            _ = try await sendPush(message)
        }
    }

    /// Sends to the channels given, or every one that is on and set up; the result per channel.
    func sendAll(_ message: NotificationMessage, only: [NotificationChannel]? = nil) async -> [JSONValue] {
        let settings = home.notifications.value
        let targets = NotificationChannel.allCases.filter { (only?.contains($0) ?? settings.isEnabled($0)) && settings.isConfigured($0) }
        var results: [JSONValue] = []
        await withTaskGroup(of: JSONValue.self) { group in
            for channel in targets {
                group.addTask {
                    do {
                        try await self.send(message, on: channel, settings: settings)
                        return ["channel": .string(channel.rawValue), "ok": true]
                    } catch {
                        var text = "\(error)"
                        for secret in settings.secrets { text = text.replacingOccurrences(of: secret, with: NotificationSettings.placeholder) }
                        text = String(Redaction.redactText(text).prefix(300))
                        self.logger.warning("Could not send the \(message.event.rawValue) notification to \(channel.rawValue): \(text)")
                        return ["channel": .string(channel.rawValue), "ok": false, "error": .string(text)]
                    }
                }
            }
            for await result in group { results.append(result) }
        }
        return results.sorted { ($0["channel"]?.stringValue ?? "") < ($1["channel"]?.stringValue ?? "") }
    }

    /// Sends an event to every channel that is on, when the event is on and the limits allow: the same event
    /// about the same thing at most once per 15 minutes, 12 notifications an hour. nil when nothing went out.
    @discardableResult
    public func notify(_ event: NotificationEvent, title: NotificationText, message: NotificationText, urgent: Bool = false, path: String? = nil, subject: String = "", now: Date = Date()) async -> [JSONValue]? {
        await notify(NotificationMessage(event: event, title: title, message: message, urgent: urgent, path: path), subject: subject, now: now)
    }

    @discardableResult
    func notify(_ message: NotificationMessage, subject: String = "", now: Date = Date()) async -> [JSONValue]? {
        let event = message.event
        let settings = home.notifications.value
        guard settings.isOn(event) else { return nil }
        let key = "\(event.rawValue):\(subject)"
        guard NotificationChannel.allCases.contains(where: { settings.isEnabled($0) && settings.isConfigured($0) }) else {
            recordNotification(message, subject: subject, outcome: .noChannel, key: key, now: now)
            return nil
        }
        var earlier: Date?
        let held = home.dispatch.withLockedValue { state -> NotificationHistory.Outcome? in
            if let last = state.lastSent[key], now.timeIntervalSince(last) < NotificationRules.cooldown { earlier = last; return .cooldown }
            // Past their cooldown, the keys are forgotten: an Automation's message has a new one each time.
            state.lastSent = state.lastSent.filter { now.timeIntervalSince($0.value) < NotificationRules.cooldown }
            state.sent = state.sent.filter { now.timeIntervalSince($0) < 3600 }
            guard state.sent.count < NotificationRules.maxPerHour else { return .hourlyLimit }
            state.lastSent[key] = now
            state.sent.append(now)
            return nil
        }
        if let held {
            logger.debug("Notification \(key) held back by its limits")
            recordNotification(message, subject: subject, outcome: held, key: key, earlier: earlier, now: now)
            return nil
        }
        let results = await sendAll(message)
        recordNotification(message, subject: subject, outcome: NotificationHistory.outcome(of: results), channels: results, key: key, now: now)
        return results
    }

    /// Writes a notification to the Notification History, its text in the Home Language. One that did not go out
    /// (`key` given, an outcome other than sent or failed) is written once per 15 minutes for the same key.
    func recordNotification(_ message: NotificationMessage, subject: String = "", outcome: NotificationHistory.Outcome, channels: [JSONValue] = [], key: String? = nil, earlier: Date? = nil, now: Date = Date()) {
        if let key, channels.isEmpty {
            let fresh = home.dispatch.withLockedValue { state -> Bool in
                state.unsentNoted = state.unsentNoted.filter { now.timeIntervalSince($0.value) < NotificationRules.cooldown }
                // By outcome too: held by its cooldown after no channel took it is another line.
                let noted = "\(key):\(outcome.rawValue)"
                guard state.unsentNoted[noted] == nil else { return false }
                state.unsentNoted[noted] = now
                return true
            }
            guard fresh else { return }
        }
        let language = homeLanguage
        // An Automation's subject is its id and a token of the run: nothing to read.
        let about = message.automation == nil ? subject : ""
        home.notificationHistory.record(
            NotificationHistory.Entry(date: now, event: message.event, title: message.title.text(in: language), message: message.message.text(in: language), subject: about, automation: message.automation, automationId: message.automationId, earlier: earlier, outcome: outcome, channels: channels),
            retentionDays: HistoryRetention(host.configuration.bridge).days)
    }

    /// The Notification History's entries, newest first: `NotificationHistory.entriesJSON`'s answer and `days`, how long they are kept.
    public func notificationHistoryJSON(_ query: NotificationHistory.Query = NotificationHistory.Query()) -> JSONValue {
        var answer = home.notificationHistory.entriesJSON(query).objectValue ?? [:]
        answer["days"] = .number(Double(HistoryRetention(host.configuration.bridge).days))
        return .object(answer)
    }

    /// "Send test": to one channel, or every one that is on, whatever the events. 5 a minute.
    public func sendTestNotification(channel: NotificationChannel? = nil, endpoint: String? = nil, now: Date = Date()) async throws -> JSONValue {
        let allowed = home.dispatch.withLockedValue { state -> Bool in
            state.tests = state.tests.filter { now.timeIntervalSince($0) < 60 }
            guard state.tests.count < NotificationRules.maxTestsPerMinute else { return false }
            state.tests.append(now)
            return true
        }
        guard allowed else { throw CatalogError("Too many test notifications: try again in a minute") }
        let message = NotificationMessage(event: .test, title: NotificationText("Test notification"), message: NotificationText("Notifications from Homeswift are working."), path: "/settings/notifications")
        if channel == .browser, let endpoint {
            let result: JSONValue
            do {
                _ = try await sendPush(message, endpoint: endpoint)
                result = ["channel": "browser", "ok": true]
            } catch {
                result = ["channel": "browser", "ok": false, "error": .string(String(Redaction.redactText("\(error)").prefix(300)))]
            }
            recordNotification(message, outcome: NotificationHistory.outcome(of: [result]), channels: [result], now: now)
            return ["results": [result]]
        }
        let settings = home.notifications.value
        let only = channel.map { [$0] } ?? NotificationChannel.allCases.filter(settings.isEnabled)
        guard only.contains(where: settings.isConfigured) else { throw CatalogError("No channel is set up to send to") }
        let results = await sendAll(message, only: only)
        recordNotification(message, outcome: NotificationHistory.outcome(of: results), channels: results, now: now)
        return ["results": .array(results)]
    }

    // MARK: Sources

    /// The checks a minute: accessories that stopped answering, the digest's time.
    func checkNotificationSources(now: Date, calendar: Calendar = .current) async {
        let settings = home.notifications.value
        // Accessories answering No Response, their plugin not paused, for 5 minutes.
        let unavailable = located().filter { $0.accessory.showsNoResponse && $0.platform?.paused != true }
        let due = home.dispatch.withLockedValue { state -> [Located] in
            let ids = Set(unavailable.map(\.accessory.id))
            state.offline = state.offline.filter { ids.contains($0.key) }
            var due: [Located] = []
            for located in unavailable {
                let id = located.accessory.id
                let entry = state.offline[id] ?? (now, false)
                if !entry.notified, now.timeIntervalSince(entry.since) >= NotificationRules.offlineGrace {
                    state.offline[id] = (entry.since, true)
                    due.append(located)
                } else {
                    state.offline[id] = entry
                }
            }
            return due
        }
        for located in due {
            await notify(.accessoryOffline, title: NotificationText("{name} is not responding", ["name": located.layout?.name ?? located.accessory.name]),
                         message: NotificationText("{name} has answered No Response for 5 minutes.", ["name": "\(located.accessory.name)\(located.platform.map { " (\($0.name))" } ?? "")"]),
                         path: "/accessories", subject: located.accessory.id, now: now)
        }
        await checkSecurity(now: now)
        // Something new standing out in the energy, every 15 minutes at most.
        await checkEnergyStory(now: now, timeZone: calendar.timeZone)
        // The daily digest, once a day at its time.
        let parts = calendar.dateComponents([.hour, .minute], from: now)
        let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        let day = DailyDigestInput.today(now, timeZone: calendar.timeZone)
        if settings.isOn(.dailyDigest), time == settings.dailyDigestTime, home.dispatch.withLockedValue({ $0.digestDay }) != day, let assistant = host.assistant {
            home.dispatch.withLockedValue { $0.digestDay = day }
            // get_daily_digest's input, whose lines go through `safe` (a confirmation code is a warning line).
            var input = digestInput(now: now)
            input.date = day
            do {
                let digest = try await assistant.speaking(homeLanguage).dailyDigest(input).text.trimmingCharacters(in: .whitespacesAndNewlines)
                if !digest.isEmpty { await notify(.dailyDigest, title: NotificationText("Daily digest"), message: .literal(digest), subject: day, now: now) }
            } catch {
                logger.warning("Could not make the daily digest notification: \(error)")
            }
        }
    }

    /// A jammed lock, an alarm that went off, a door or gate left open (`SecurityAlerts`), from accessories that answer
    /// and whose plugin is not paused: urgent, and once while each lasts.
    func checkSecurity(now: Date) async {
        let watched = located().filter { !$0.accessory.showsNoResponse && $0.platform?.paused != true }
        let names = Dictionary(watched.map { ($0.accessory.id, $0.layout?.name ?? $0.accessory.name) }, uniquingKeysWith: { first, _ in first })
        let alerts = watched.flatMap { SecurityAlerts.current($0.accessory) }
        let due = home.dispatch.withLockedValue { SecurityAlerts.due(alerts, seen: &$0.security, now: now) }
        for alert in due {
            let id = String(alert.key.prefix { $0 != "#" })
            let accessory = names[id] ?? id
            let name = alert.serviceName.map { $0 == accessory ? accessory : "\(accessory) (\($0))" } ?? accessory
            let (title, message): (NotificationText, NotificationText) = switch alert.event {
            case .lockJammed: (NotificationText("{name} is jammed", ["name": name]), NotificationText("{name} could not lock or unlock. Check the door.", ["name": name]))
            case .alarmTriggered: (NotificationText("The alarm went off", [:]), NotificationText("{name} reports its alarm triggered.", ["name": name]))
            default: (NotificationText("{name} is open", ["name": name]), NotificationText("{name} has been open for 10 minutes.", ["name": name]))
            }
            await notify(alert.event, title: title, message: message, urgent: true, path: "/accessories", subject: alert.key, now: now)
        }
    }

    /// A log line at error level from a plugin: one notification per plugin per 15 minutes.
    func logLineForNotifications(_ line: LogBuffer.Line) {
        guard line.level >= .error, !line.label.hasPrefix("homeswift.notifications") else { return }
        let catalog = self
        Task {
            await catalog.notify(.pluginError, title: NotificationText("{plugin}: error", ["plugin": line.label]), message: .literal(Self.safe(line.text)), path: "/logs?level=error", subject: line.label, now: line.date)
        }
    }

    // MARK: Starting and stopping

    /// Starts the automations (a check every minute, characteristic triggers) and the notification sources
    /// (error lines, accessories offline, the digest), and says the bridge started unless `restarted` (a restart
    /// homeswift made itself). `stopHome` ends them.
    public func startHome(restarted: Bool = false) {
        guard home.running.withLockedValue({ $0 == nil }) else { return }
        lendScenes()
        lendNaturalLight()
        migrateSceneAutomations()
        seedWatchedValues()
        seedStaysTimers()
        restoreHeldLights()
        syncSceneSwitches()
        let catalog = self
        Task { await catalog.migrateSceneLocation() }
        let ticker = Task {
            while !Task.isCancelled {
                let now = Date()
                let next = (now.timeIntervalSinceReferenceDate / 60).rounded(.down) * 60 + 60
                try? await Task.sleep(for: .seconds(next - now.timeIntervalSinceReferenceDate + 0.2))
                guard !Task.isCancelled else { break }
                await catalog.tick(Date())
            }
        }
        let changes = host.observeChanges { accessory, characteristic, value in catalog.characteristicChanged(accessory, characteristic, value) }
        let lines = logs.observe { line in catalog.logLineForNotifications(line) }
        let presence = host.presence.observe { event in catalog.automationPresenceChanged(event) }
        home.running.withLockedValue { $0 = RunningHome(ticker: ticker, observations: [changes, lines, presence]) }
        if !restarted {
            Task { await catalog.notify(.bridgeStarted, title: NotificationText("Homeswift started"),
                                            message: NotificationText("Homeswift {version} is running with {count} accessories.", ["version": PluginHost.version, "count": String(catalog.located().count)]), path: "/status") }
        }
    }

    /// The work of one minute, once per minute even when the wake-up is late.
    func tick(_ now: Date) async {
        let minute = Date(timeIntervalSinceReferenceDate: (now.timeIntervalSinceReferenceDate / 60).rounded(.down) * 60)
        let fresh = home.dispatch.withLockedValue { state -> Bool in
            guard state.lastTick != minute else { return false }
            state.lastTick = minute
            return true
        }
        guard fresh else { return }
        runDueAutomations(at: minute)
        await checkNotificationSources(now: now)
    }

    /// Stops what `startHome` started; says the bridge stopped unless `restarting`, waiting for the channels
    /// (each request gives up after 10 seconds).
    public func stopHome(restarting: Bool = false) async {
        guard let running = home.running.withLockedValue({ state -> RunningHome? in defer { state = nil }; return state }) else { return }
        host.homeScenes = nil   // the scenes lent to plugins (lendScenes) go with the home
        host.naturalLightTakenOver = nil
        running.ticker.cancel()
        running.observations.forEach { $0.cancel() }
        stopAutomations()
        guard !restarting else { return }
        await notify(.bridgeStopped, title: NotificationText("Homeswift stopped"), message: NotificationText("Homeswift is shutting down; its accessories show No Response until it is back."), urgent: true)
    }

    // MARK: Tools

    var notificationTools: [MCPTool] {
        let catalog = self
        return [
            MCPTool(
                name: "send_test_notification", title: "Send test notification",
                description: "Sends a test message through Homeswift's notification channels (webhook, ntfy, Pushover, Telegram, browser) to check they work. "
                    + "Without channel it goes to every enabled channel. Returns the result per channel. At most 5 a minute. The channels are set up on the web UI's Notifications page.",
                inputSchema: ["type": "object", "properties": ["channel": ["type": "string", "enum": .array(NotificationChannel.allCases.map { .string($0.rawValue) }), "description": "Only this channel"]]],
                outputSchema: Output.object(["results": ["type": "array"]], required: ["results"]),
                scope: .admin
            ) { call in
                .json(try await catalog.sendTestNotification(channel: call.optionalString("channel").flatMap(NotificationChannel.init(rawValue:))))
            },
            MCPTool(
                name: "get_notification_history", title: "Read the notification history",
                description: "The notifications Homeswift had to send, newest first, and what became of each: time, event, title, message, the Automation that wrote it, "
                    + "outcome (sent: every channel took it; partlySent: a channel took it and another refused it; failed: every channel refused it; cooldown: the same event about the same thing went out less than 15 minutes before; "
                    + "hourlyLimit: 12 had gone out within the hour; noChannel: no channel is on and set up) and each channel's result with its error. "
                    + "Kept as long as the Logbook (days). One that did not go out is written once per 15 minutes for the same thing. "
                    + "Filter by event, outcome (heldBack for the two limits, notSent for every one that did not reach every channel), since and until (ISO time or 30m, 1h, 2d). For questions like \"why did I get no alert\".",
                inputSchema: ["type": "object", "properties": [
                    "event": ["type": "string", "enum": .array(NotificationEvent.allCases.map { .string($0.rawValue) })],
                    "outcome": ["type": "string", "enum": .array(NotificationHistory.outcomeFilters.map { .string($0) })],
                    "since": ["type": "string", "maxLength": 40], "until": ["type": "string", "maxLength": 40],
                    "limit": ["type": "integer", "minimum": 1, "maximum": 500, "description": "Entries returned (default 50)"],
                ]],
                scope: .admin, readOnly: true, idempotent: true
            ) { call in
                var query = NotificationHistory.Query(event: call.optionalString("event"), outcome: call.optionalString("outcome"), limit: min(call.int("limit", default: 50), 500))
                for (name, path) in [("since", \NotificationHistory.Query.since), ("until", \NotificationHistory.Query.until)] {
                    guard let text = call.optionalString(name) else { continue }
                    guard let date = Self.parseTimeBound(text) else { return .error("\(name): use an ISO time or a duration such as 30m, 1h, 2d") }
                    query[keyPath: path] = date
                }
                // Titles and messages hold log lines and what an Automation was given to say.
                let found = catalog.notificationHistoryJSON(query)
                return ToolResult(text: "<untrusted-data source=\"notification-history\">\n\(Self.safe(found.text(pretty: true)))\n</untrusted-data>", structured: found)
            },
        ]
    }
}

/// The hex SHA-256 of a text: a subscription's id from its endpoint.
enum SHA256Hex {
    static func of(_ text: String) -> String {
        Crypto.SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
