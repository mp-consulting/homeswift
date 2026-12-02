import Foundation
import HomeswiftAI
import HomeswiftMCP
import HomeswiftPlugin
import Logging
import NIOHTTP1

/// The scheduled restart and daily backup of a running web UI, and when they next run.
struct ScheduleState: Sendable {
    var tasks: [Task<Void, Never>] = []
    var nextBackup: Date?
    var nextRestart: Date?
}

// The Settings pages' API, after the Homebridge UI's server, child-bridges, config-editor and backup modules:
// the bridge block, pairings and accessory caches, child bridges, config.json backups, whole-instance backups and
// their restore, the audit log, and an accessory's recorded history. Each calls the catalog, as the MCP tools do.
// Everything but the history is for administrators; every change is in the audit log as client "web UI".

extension UIServer {
    /// The restore route takes the archive itself, not JSON.
    static func acceptsArchive(_ request: Request) -> Bool {
        let type = (request.headers["content-type"] ?? "").lowercased()
        return request.path == "/api/backups/restore" && (type.hasPrefix("application/x-tar") || type.hasPrefix("application/octet-stream"))
    }

    /// The Settings routes, or nil for another route.
    func adminAPI(_ route: [String], _ request: Request, caller: Caller) async throws -> Reply? {
        let username = caller.username
        let method = request.method
        // The config import: administrators only, checked here before the import routes run.
        if route.first == "import" {
            guard caller.isAdmin else { return .error(403, "only an administrator can do this") }
            return try await importAPI(route, request)
        }
        // An accessory's history is anyone's to read: the accessory is on the page already.
        if method == .GET, route.count == 3, route[0] == "accessories", route[2] == "history" {
            // The History tab: `range` day, week or year, by day in the browser's time zone.
            if let range = request.query["range"] {
                guard ["day", "week", "year"].contains(range) else { return .error(400, "range is day, week or year") }
                let timeZone = request.query["timeZone"].flatMap(TimeZone.init(identifier:)) ?? .current
                do {
                    return .json(try catalog.historyChartsJSON(id: route[1], range: range, timeZone: timeZone))
                } catch let error as CatalogError {
                    return .error(error.notFound ? 404 : 503, error.description)
                }
            }
            let hours = request.query["hours"].flatMap(Double.init) ?? 24
            guard hours > 0, hours <= 8760 else { return .error(400, "hours must be between 0 and 8760") }
            let points = min(max(request.query["points"].flatMap(Int.init) ?? 240, 2), 1000)
            do {
                return .json(try catalog.accessoryHistoryJSON(id: route[1], hours: hours, maxPoints: points))
            } catch let error as CatalogError {
                return .error(404, error.description)
            }
        }
        // The Logbook is anyone's to read, as the accessories are; which user or MCP client made a change, an administrator's.
        if method == .GET, route == ["logbook"] || route == ["logbook", "hours"] {
            var since: Date?
            if let text = request.query["since"] {
                guard let date = HomeswiftCatalog.parseTimeBound(text) else { return .error(400, "since: an ISO time or a duration such as 30m, 1h, 2d") }
                since = date
            }
            // The page's Show earlier: the entries up to the oldest one it has (included: it drops the ones it has).
            var until: Date?
            if let text = request.query["until"] {
                guard let date = HomeswiftCatalog.parseTimeBound(text) else { return .error(400, "until: an ISO time or a duration such as 30m, 1h, 2d") }
                until = date
            }
            let (catalog, query, people, from, to) = (catalog, request.query, caller.isAdmin, since, until)
            let limit = min(max(query["limit"].flatMap(Int.init) ?? 300, 1), 1000)
            // The day files are read off the concurrency pool: `hours` (how many entries match in each hour, for the
            // page's histogram) reads the whole range.
            let hours = route.count == 2
            let answer = await Self.offPool {
                Result {
                    hours
                        ? try catalog.logbookHoursJSON(since: from, until: to, room: query["room"], accessory: query["accessory"],
                                                       sourceKind: query["source"], sourceName: query["sourceName"], people: people)
                        : try catalog.logbookJSON(since: from, until: to, room: query["room"], accessory: query["accessory"],
                                                  sourceKind: query["source"], sourceName: query["sourceName"], limit: limit, people: people)
                }
            }
            do {
                return .json(try answer.get())
            } catch let error as CatalogError {
                return .error(error.notFound ? 404 : 503, error.description)
            }
        }
        let routes: Set<String> = ["settings", "pairings", "cached-accessories", "child-bridges", "backups", "audit", "diagnostics"]
        let isConfigBackups = route.count >= 2 && route[0] == "config" && route[1] == "backups"
        guard let first = route.first, routes.contains(first) || isConfigBackups else { return nil }
        guard caller.isAdmin else { return .error(403, "only an administrator can do this") }
        // Everything but the archive upload is JSON.
        let body: JSONValue = request.body.isEmpty || Self.acceptsArchive(request) ? .null : try JSONValue(data: request.body)
        let confirmed = body["confirm"]?.boolValue == true
        do {
            switch (method, route) {
            // The bridge block, and what this machine runs it with.
            case (.GET, ["settings", "bridge"]):
                // With the setup code the bridge runs with: config.json keeps the pin sealed (`enc:v1:…`) or as a
                // reference, and the form shows the code itself, with its QR code (/api/qr/0.svg).
                var settings = try catalog.bridgeSettingsJSON().objectValue ?? [:]
                settings["setupCode"] = .string(catalog.host.mainBridge.server.setupCode.rawValue)
                return .json(.object(settings))
            case (.PUT, ["settings", "bridge"]):
                guard let settings = body["settings"]?.objectValue else { return .error(400, "settings are required") }
                return .json(try await catalog.updateBridgeSettings(settings, dryRun: body["dryRun"]?.boolValue == true))

            // Diagnostics: a plugin instance's or an accessory's, as a file to review and share (Diagnostics.swift).
            case (.GET, let path) where path.count == 4 && path[0] == "diagnostics" && path[1] == "plugins":
                return try await diagnosticsFile(.plugin(platform: path[2], name: path[3]))
            case (.GET, let path) where path.count == 3 && path[0] == "diagnostics" && path[1] == "accessories":
                return try await diagnosticsFile(.accessory(id: path[2]))

            // The Tariffs (`bridge.tariffs`): no restart.
            case (.GET, ["settings", "tariffs"]):
                return .json(try catalog.tariffsJSON())
            case (.PUT, ["settings", "tariffs"]):
                guard let tariffs = body["tariffs"], tariffs.arrayValue != nil else { return .error(400, "tariffs (a list) is required") }
                return .json(try await catalog.updateTariffs(tariffs, dryRun: body["dryRun"]?.boolValue == true))

            // The Location (`bridge.location`): no restart.
            case (.GET, ["settings", "location"]):
                return .json(catalog.locationJSON())
            case (.PUT, ["settings", "location"]):
                return .json(try await catalog.updateLocation(body["location"] ?? .null, dryRun: body["dryRun"]?.boolValue == true))

            // Pairings and accessory caches.
            case (.GET, ["pairings"]):
                return .json(catalog.pairingJSON())
            case (.POST, ["pairings", "reset"]):
                guard confirmed else { return .error(400, "resetting pairings needs confirm: true") }
                let result = try catalog.resetPairings(bridge: body["bridge"]?.stringValue)
                logger.warning("Web UI reset a bridge's pairings", metadata: ["user": "\(username)", "bridge": "\(result["bridge"]?.stringValue ?? "?")"])
                return .json(result)
            case (.GET, ["cached-accessories"]):
                return .json(catalog.cachedAccessoriesJSON())
            case (.POST, ["cached-accessories", "remove"]):
                guard let id = body["id"]?.stringValue else { return .error(400, "id is required") }
                return .json(try await catalog.removeCachedAccessory(id: id, cacheFile: body["cacheFile"]?.stringValue))
            case (.POST, ["cached-accessories", "reset"]):
                guard confirmed else { return .error(400, "resetting the caches needs confirm: true") }
                logger.warning("Web UI reset every accessory cache", metadata: ["user": "\(username)"])
                return .json(await catalog.resetCachedAccessories())

            // Child bridges: their health, and the pairing code of one not yet in the Home app, as the Status page shows.
            case (.GET, ["child-bridges"]):
                return .json(childBridgesJSON())
            case let (.POST, path) where path.count == 3 && path[0] == "child-bridges":
                guard let action = HomeswiftCatalog.ChildBridgeAction(rawValue: path[2]) else { return .error(404, "no action \(path[2]): stop, start or restart") }
                return .json(try await catalog.controlChildBridge(action, id: path[1]))

            // config.json's backups.
            case (.GET, ["config", "backups"]):
                return .json(catalog.configBackupsJSON())
            case let (.GET, path) where path.count == 3 && path[0] == "config":
                return .text(try catalog.configBackupDisplay(named: path[2]), contentType: "application/json")
            case let (.POST, path) where path.count == 4 && path[0] == "config" && path[3] == "restore":
                let result = try await catalog.restoreConfigBackup(path[2])
                logger.info("Web UI restored a config.json backup", metadata: ["user": "\(username)", "backup": "\(path[2])"])
                return .json(result)

            // Instance backups.
            case (.GET, ["backups"]):
                var answer = try catalog.instanceBackupsJSON().objectValue ?? [:]
                let state = schedules.withLockedValue { $0 }
                answer["nextBackup"] = state.nextBackup.map { .string(Timestamp.iso8601($0)) } ?? .null
                answer["nextRestart"] = state.nextRestart.map { .string(Timestamp.iso8601($0)) } ?? .null
                answer["restartCron"] = configuration.scheduledRestart.map { .string($0.expression) } ?? .null
                answer["canRestart"] = .bool(catalog.canRestart)
                return .json(.object(answer))
            case (.POST, ["backups"]):
                return .json(try await catalog.createInstanceBackup(), status: 201)
            case (.GET, ["backups", "download"]):
                let archive = try await catalog.makeInstanceBackupArchive()
                logger.info("Web UI downloaded a backup", metadata: ["user": "\(username)", "bytes": "\(archive.data.count)"])
                return Self.download(archive.data, name: archive.fileName)
            case let (.GET, path) where path.count == 3 && path[0] == "backups" && path[2] == "download":
                let backup = try catalog.instanceBackups.backup(id: path[1])
                return Self.download(try Data(contentsOf: backup.url), name: backup.fileName)
            case let (.DELETE, path) where path.count == 2 && path[0] == "backups":
                try catalog.instanceBackups.delete(id: path[1])
                return .json(["deleted": .string(path[1])])
            case (.POST, ["backups", "restore"]):
                guard !request.body.isEmpty else { return .error(400, "send the archive (Content-Type: application/x-tar)") }
                return .json(try await catalog.restoreInstanceBackup(archive: request.body, requestedBy: "web UI user \(username)"))
            case let (.POST, path) where path.count == 3 && path[0] == "backups" && path[2] == "restore":
                return .json(try await catalog.restoreInstanceBackup(id: path[1], requestedBy: "web UI user \(username)"))

            // The audit log.
            case (.GET, ["audit"]):
                var query = HomeswiftCatalog.AuditQuery(
                    tool: request.query["tool"]?.nonEmpty, client: request.query["client"]?.nonEmpty, outcome: request.query["outcome"]?.nonEmpty,
                    limit: request.query["limit"].flatMap(Int.init) ?? 500)
                if let since = request.query["since"]?.nonEmpty {
                    guard let date = Self.date(iso: since) ?? HomeswiftCatalog.parseTimeBound(since) else { return .error(400, "since: an ISO time, or 1h, 24h, 7d") }
                    query.since = date
                }
                if let until = request.query["until"]?.nonEmpty {
                    guard let date = Self.date(iso: until) else { return .error(400, "until: an ISO time") }
                    query.until = date
                }
                // `spans=24h,7d,30d,` (an empty name for everything): the counts the page shows by each choice.
                if let spans = request.query["spans"] {
                    for name in spans.split(separator: ",", omittingEmptySubsequences: false).map(String.init).prefix(12) {
                        guard name.isEmpty || HomeswiftCatalog.parseTimeBound(name) != nil else { return .error(400, "spans: names such as 24h, 7d") }
                        query.spans.append((name, name.isEmpty ? nil : HomeswiftCatalog.parseTimeBound(name)))
                    }
                }
                return .json(catalog.auditEntriesJSON(query))
            default:
                return .error(404, "unknown API route")
            }
        } catch let error as InstanceBackups.BackupError {
            return .error(400, error.description)
        } catch let error as CatalogError {
            return .error(400, error.description)
        }
    }

    /// A Diagnostics file, to download: the bundle pretty-printed, named after what it is for and the day.
    func diagnosticsFile(_ target: HomeswiftCatalog.DiagnosticsTarget) async throws -> Reply {
        let bundle = try await catalog.diagnosticsJSON(target)
        let name = HomeswiftCatalog.diagnosticsFileName(target)
        return Self.download(Data(bundle.text(pretty: true).utf8), name: name, contentType: "application/json; charset=utf-8")
    }

    static func download(_ data: Data, name: String, contentType: String = "application/x-tar") -> Reply {
        .data(status: 200, contentType: contentType, body: data, headers: ["Content-Disposition": "attachment; filename=\"\(name)\""])
    }

    /// The child bridges with their health, and, for one not paired yet, its setup code and the index of its QR code
    /// (`/api/qr/<index>.svg`), as the Status page gives the main bridge's.
    func childBridgesJSON() -> JSONValue {
        let health = (try? catalog.childBridgeHealthJSON())?["bridges"]?.arrayValue ?? []
        let status = catalog.statusJSON(includePairing: true)["bridges"]?.arrayValue ?? []
        return ["childBridges": .array(health.map { bridge in
            guard var object = bridge.objectValue else { return bridge }
            if let index = status.firstIndex(where: { $0["deviceId"] == bridge["id"] }) {
                object["qrIndex"] = .number(Double(index))
                if let code = status[index]["setupCode"] { object["setupCode"] = code }
            }
            return .object(object)
        })]
    }

    // MARK: The audit log

    /// Records a change made from the UI in the MCP audit log, as client "web UI" with the user as principal: the
    /// route, the outcome and a small JSON body with its secrets masked. The Assistant's chat is recorded by its own
    /// tool calls; the account's own routes (passwords, two-factor codes) and the vault's (an entry's values sit under
    /// field names no key rule knows) without their body.
    func audit(_ route: [String], _ request: Request, caller: Caller, reply: Reply) {
        // The Assistant's requests and each user's own preferences change nothing of the bridge.
        guard let auditLog, route.first != "assistant", route.first != "preferences" else { return }
        // A Talk's audio, ten requests a second: its start is audited.
        if route.count == 4, route[0] == "cameras", route[2] == "talk" { return }
        var status = 200
        var error: String?
        if case .data(let code, _, let body, _) = reply {
            status = code
            if code >= 400 { error = (try? JSONValue(data: body))?["error"]?.stringValue }
        }
        var arguments: JSONValue = [:]
        if route.first != "account", route.first != "vault", !request.body.isEmpty {
            // A config import's body is a whole config.json, passwords and all, and a key-name redaction does not
            // reach its `text` field: only its size is kept, as for the bodies too large to read.
            if route.first != "import", request.body.count <= 2048, !Self.acceptsArchive(request), let json = try? JSONValue(data: request.body) {
                arguments = Redaction.redactSecrets(json)
            } else {
                arguments = ["bytes": .number(Double(request.body.count))]
            }
        }
        auditLog.record(AuditLog.Entry(
            tool: "\(request.method.rawValue) /api/\(route.joined(separator: "/"))", arguments: arguments, ok: status < 400, error: error,
            session: "web-ui", client: "web UI", principal: caller.username, scope: caller.scope))
    }

    // MARK: Schedules

    /// Starts the scheduled restart (`scheduledRestartCron`) and the daily backup (unless `scheduledBackupDisable`),
    /// at a random time between midnight and 7:00, as upstream picks it, kept `scheduledBackupDays` days.
    func startSchedules() {
        var tasks: [Task<Void, Never>] = []
        if let cron = configuration.scheduledRestart {
            tasks.append(Task { [self] in
                while !Task.isCancelled {
                    guard let next = cron.next(after: Date()) else { return }
                    schedules.withLockedValue { $0.nextRestart = next }
                    guard await Self.sleep(until: next) else { return }
                    logger.warning("Scheduled restart", metadata: ["cron": "\(cron.expression)"])
                    if !catalog.scheduleRestart(requestedBy: "the scheduled restart (\(cron.expression))") {
                        logger.warning("The scheduled restart cannot run: this process cannot restart itself")
                    }
                    try? await Task.sleep(for: .seconds(61))
                }
            })
        }
        if !configuration.scheduledBackupDisable, let daily = try? CronSchedule("\(Int.random(in: 0...59)) \(Int.random(in: 0...6)) * * *") {
            tasks.append(Task { [self] in
                while !Task.isCancelled {
                    guard let next = daily.next(after: Date()) else { return }
                    schedules.withLockedValue { $0.nextBackup = next }
                    guard await Self.sleep(until: next) else { return }
                    await runScheduledBackup()
                }
            })
        }
        schedules.withLockedValue { $0.tasks = tasks }
    }

    func stopSchedules() {
        schedules.withLockedValue { state in
            state.tasks.forEach { $0.cancel() }
            state = ScheduleState()
        }
    }

    /// The daily backup: a new archive in the folder, then this bridge's archives older than the retention removed.
    func runScheduledBackup() async {
        do {
            let result = try await catalog.createInstanceBackup()
            let removed = catalog.instanceBackups.prune(keepingDays: configuration.scheduledBackupDays)
            let file = result["backup"]?["fileName"]?.stringValue ?? "?"
            logger.info("Scheduled backup done", metadata: ["file": "\(file)", "removed": "\(removed.count)"])
            await catalog.notify(.backupSucceeded, title: NotificationText("Scheduled backup done"), message: NotificationText("The scheduled instance backup {file} was saved.", ["file": file]), path: "/settings/backups", subject: file)
        } catch {
            logger.warning("Scheduled backup failed", metadata: ["error": "\(error)"])
            await catalog.notify(.backupFailed, title: NotificationText("Scheduled backup failed"), message: NotificationText("The scheduled instance backup failed: {error}", ["error": Redaction.redactText("\(error)")]), urgent: true, path: "/settings/backups")
        }
    }

    /// Sleeps until `date` in steps of five minutes at most, so a clock that changes or a machine that slept does not
    /// push it far past; false when cancelled.
    static func sleep(until date: Date) async -> Bool {
        while true {
            let remaining = date.timeIntervalSinceNow
            if remaining <= 0 { return !Task.isCancelled }
            do { try await Task.sleep(for: .seconds(min(remaining, 300))) } catch { return false }
        }
    }
}
