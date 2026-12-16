import Foundation
import HomeswiftAI
import HomeswiftMCP
import HomeswiftPlugin
import NIOHTTP1

// The API of the Accessories page's rooms, the Quick Controls, the Scenes page and the Notifications page:
// each route calls the catalog method the MCP tools use too.
//
//   GET    /api/rooms                        rooms with their accessories
//   PUT    /api/rooms                        rooms, hidden, display names, Quick Controls (HomeswiftCatalog.updateLayout)
//   POST   /api/rooms/suggest                the Assistant's rooms and names, to review
//   GET    /api/home-link                    the Home Link: state, link, Pending Changes, the first link's comparison
//   POST   /api/home-link/confirm            links the bridge to its home as the comparison says (HomeswiftCatalog.confirmHomeLink)
//   GET    /api/zones                        the Zones with their Rooms
//   PUT    /api/zones                        create, change, remove or order zones (HomeswiftCatalog.updateZones)
//   GET    /api/scenes                        scenes, the plugins' hubs' scenes, location, next sunrise and sunset
//   POST   /api/scenes                        a new scene
//   POST   /api/scenes/targets            {"ids"}: the hubs that could keep a scene of these lights
//   POST   /api/scenes/hub                {"hub", "name", "actions"}: a new scene kept on that hub
//   PUT    /api/scenes/<id>/hub           {"name"?, "fromCurrent"?}: a hub's scene renamed, or its lights kept as they are
//   PUT    /api/scenes/<id>                   a scene changed
//   DELETE /api/scenes/<id>                   a hub's scene too, from its hub
//   POST   /api/scenes/<id>/run               {"confirmSecurity": true} once the person agreed to its locks and doors; a
//                                             plugin scene's id (`<platform>:<instance>:<hub id>`) recalls it
//   GET    /api/scenes/<id>/picture?v=<version> the picture a person gave a scene (Homeswift's or a hub's), as an image
//   PUT    /api/scenes/<id>/picture           {"data": a JPEG, PNG or WebP data: URL}; answers its version
//   DELETE /api/scenes/<id>/picture
//   GET    /api/scenes/templates              the templates, the plans tried that can be stopped, whether the Assistant writes
//   POST   /api/scenes/try                    {"template" | "description" | "plan", "room" | "ids"}: runs it now, unsaved
//   GET    /api/notifications                 settings, secrets as ********
//   PUT    /api/notifications
//   POST   /api/notifications/test            {"channel"?}
//   GET    /api/notifications/history         ?event=&outcome=&since=&until=&limit=: the Notification History
//   GET    /api/notifications/push            the VAPID public key and the subscribed browsers
//   POST   /api/notifications/push/subscribe  this browser's PushSubscription.toJSON() and a label
//   GET    /api/automations                   the Automations, and the plugins' actions a Step may call
//   POST   /api/automations                   a new Automation (administrators)
//   PUT    /api/automations/<id>              an Automation changed (administrators)
//   DELETE /api/automations/<id>              (administrators)
//   PUT    /api/remotes/<id>/automations      {"part", "starts": {"press"|"double"|"long": [ids]}, "dryRun"?, "controls"?}: the
//                                             Automations a Button's presses start, as their press Triggers, checked against
//                                             `controls` when a save is about to write them (administrators)
//   POST   /api/automations/<id>/run          its Steps now, whatever its triggers and conditions
//   POST   /api/automations/draft             {"sentence"}: the Assistant's draft, not saved
//   GET    /api/notifications/actions/<id>    a notification's buttons, for its confirmation page
//   POST   /api/notifications/actions/<id>/<n> {"confirmSecurity"?}: presses one, once
//   POST   /api/notifications/push/unsubscribe {"endpoint"}
//   POST   /api/notifications/push/test       {"endpoint"?}
//   DELETE /api/notifications/push/subscriptions/<id>
extension UIServer {
    func homeAPI(_ route: [String], _ method: HTTPMethod, body: JSONValue, query: [String: String] = [:], username: String, language: String? = nil) async throws -> Reply? {
        guard let first = route.first, ["rooms", "home-link", "zones", "scenes", "automations", "remotes", "notifications"].contains(first) else { return nil }
        do {
            return try await homeRoute(route, method, body: body, query: query, username: username, language: language)
        } catch let error as CatalogError {
            return .error(error.notFound ? 404 : 400, error.description)
        } catch let error as JSONGenerationError {
            return .error(502, "the Assistant did not answer with a scene: \(error.message)")
        }
    }

    private func homeRoute(_ route: [String], _ method: HTTPMethod, body: JSONValue, query parameters: [String: String], username: String, language: String?) async throws -> Reply? {
        switch (method, route) {
        case (.GET, ["rooms"]):
            return .json(catalog.layoutJSON())
        case (.PUT, ["rooms"]):
            let result = try await catalog.updateLayout(body, by: "web UI \(username)")
            logger.info("Web UI changed the accessory layout", metadata: ["user": "\(username)"])
            return .json(result)
        case (.GET, ["home-link"]):
            return .json(await catalog.homeLinkJSON())
        case (.POST, ["home-link", "confirm"]):
            let result = try await catalog.confirmHomeLink(by: "web UI \(username)")
            logger.info("Web UI linked the bridge to Apple Home", metadata: ["user": "\(username)"])
            return .json(result)
        case (.GET, ["zones"]):
            return .json(catalog.zonesJSON())
        case (.PUT, ["zones"]):
            return .json(try await catalog.updateZones(body, by: "web UI \(username)"))
        case (.POST, ["rooms", "suggest"]):
            guard catalog.host.assistant != nil else { return .error(404, "the Assistant is off: add a HomeswiftAiKit block") }
            do {
                return .json(try await catalog.suggestRooms(language: language))
            } catch let error as CatalogError {
                throw error
            } catch {
                return .error(502, "the Assistant did not answer: \(error)")
            }

        case (.GET, let path) where path.count == 3 && path[0] == "notifications" && path[1] == "actions":
            return .json(try catalog.notificationActionsJSON(path[2]))
        case (.POST, let path) where path.count == 4 && path[0] == "notifications" && path[1] == "actions":
            guard let index = Int(path[3]) else { return .error(400, "no such button") }
            let result = try await catalog.pressNotificationButton(path[2], index: index, by: username, confirmSecurity: body["confirmSecurity"]?.boolValue == true)
            logger.info("Web UI pressed a notification's button", metadata: ["user": "\(username)", "button": "\(result["done"]?.stringValue ?? "")"])
            return .json(result)
        case (.GET, ["remotes"]):
            return .json(await catalog.remotesPageJSON())
        case (.PUT, let path) where path.count == 3 && path[0] == "remotes" && path[2] == "automations":
            // The Automations a Button's presses start, as their press Triggers: { part, starts: { press: [ids], double, long } }.
            guard let part = body["part"]?.stringValue else { return .error(400, "part is the Button") }
            let starts = try HomeswiftCatalog.remoteStarts(body["starts"])
            let dryRun = body["dryRun"]?.boolValue == true
            // The Controls the same save writes next (a hold given with a long press's Automations): checked against them.
            let controls = try body["controls"].map { json in
                guard let list = RemoteControl.list(from: json) else { throw CatalogError("controls is a list of Controls") }
                return list
            }
            let changed = try catalog.setRemoteAutomations(starts, part: part, of: path[1], controls: controls, dryRun: dryRun)
            if dryRun { return .json(["changed": .array(changed.map(JSONValue.string)), "dryRun": true]) }
            logger.info("Web UI set the automations a remote's button starts", metadata: ["user": "\(username)", "remote": "\(path[1])", "changed": "\(changed.count)"])
            return .json(["changed": .array(changed.map(JSONValue.string))])
        case (.GET, ["automations"]):
            var answer = catalog.automationsJSON().objectValue ?? [:]
            answer["tools"] = catalog.automationToolsJSON()["tools"]
            answer["assistant"] = .bool(catalog.host.assistant != nil)
            // The editor's scenes: Homeswift's own, without asking every hub for its own.
            answer["scenes"] = .array(catalog.home.scenes.value.scenes.map { ["id": .string($0.id), "name": .string($0.name)] })
            return .json(.object(answer))
        case (.POST, ["automations", "draft"]):
            guard catalog.host.assistant != nil else { return .error(404, "the Assistant is off: add a HomeswiftAiKit block") }
            let draft = try await catalog.draftAutomation(body["sentence"]?.stringValue ?? "", language: language)
            logger.info("Web UI asked the Assistant for an automation", metadata: ["user": "\(username)"])
            return .json(draft)
        case (.POST, ["automations"]):
            var fields = body.objectValue ?? [:]
            fields.removeValue(forKey: "id")
            let saved = try catalog.saveAutomation(.object(fields))
            logger.info("Web UI created an automation", metadata: ["user": "\(username)", "automation": "\(saved["name"]?.stringValue ?? "")"])
            return .json(saved, status: 201)
        case (.PUT, let path) where path.count == 2 && path[0] == "automations":
            guard catalog.savedAutomation(reference: path[1])?.id == path[1] else { return .error(404, "no automation \(path[1])") }
            var fields = body.objectValue ?? [:]
            fields["id"] = .string(path[1])
            let saved = try catalog.saveAutomation(.object(fields))
            logger.info("Web UI changed an automation", metadata: ["user": "\(username)", "automation": "\(saved["name"]?.stringValue ?? "")"])
            return .json(saved)
        case (.DELETE, let path) where path.count == 2 && path[0] == "automations":
            let removed = try catalog.deleteAutomation(path[1])
            logger.info("Web UI deleted an automation", metadata: ["user": "\(username)", "automation": "\(removed["name"]?.stringValue ?? "")"])
            return .json(removed)
        case (.POST, let path) where path.count == 3 && path[0] == "automations" && path[2] == "run":
            let result = try await catalog.runAutomation(path[1])
            logger.info("Web UI ran an automation", metadata: ["user": "\(username)", "automation": "\(result["name"]?.stringValue ?? "")"])
            return .json(result)

        case (.GET, ["scenes"]):
            return .json(await catalog.allScenesJSON())
        case (.GET, ["scenes", "templates"]):
            return .json(catalog.sceneTemplatesJSON())
        case (.POST, ["scenes", "try"]):
            guard body["description"] == nil || catalog.host.assistant != nil else { return .error(404, "the Assistant is off: add a HomeswiftAiKit block, or pick a template") }
            let result = try await catalog.tryScene(body, language: language)
            logger.info("Web UI tried a scene", metadata: ["user": "\(username)", "scene": "\(result["name"]?.stringValue ?? "")"])
            return .json(result)
        case (.POST, ["scenes"]):
            let scene = try catalog.createScene(body)
            logger.info("Web UI created a scene", metadata: ["user": "\(username)", "scene": "\(scene["name"]?.stringValue ?? "")"])
            return .json(scene, status: 201)
        case (.POST, ["scenes", "targets"]):
            let ids = body["ids"]?.arrayValue?.compactMap(\.stringValue) ?? []
            return .json(["targets": .array(await catalog.hubTargets(accessoryIDs: ids))])
        case (.POST, ["scenes", "hub"]):
            guard let hub = body["hub"]?.stringValue, let name = body["name"]?.stringValue?.trimmingCharacters(in: .whitespaces), !name.isEmpty else {
                return .error(400, "a hub and a name are required")
            }
            let result = try await catalog.saveHubScene(["actions": body["actions"] ?? []], name: name, hub: hub, dryRun: false)
            logger.info("Web UI saved a scene to a hub", metadata: ["user": "\(username)", "scene": "\(name)", "hub": "\(hub)"])
            return .json(result, status: 201)
        case (.PUT, let path) where path.count == 3 && path[0] == "scenes" && path[2] == "hub":
            let result = try await catalog.updateHubScene(path[1], name: body["name"]?.stringValue, plan: nil, fromCurrent: body["fromCurrent"]?.boolValue == true, dryRun: false)
            logger.info("Web UI changed a hub's scene", metadata: ["user": "\(username)", "scene": "\(path[1])"])
            return .json(result)
        case (.PUT, let path) where path.count == 2 && path[0] == "scenes":
            let scene = try catalog.updateScene(id: path[1], body)
            logger.info("Web UI changed a scene", metadata: ["user": "\(username)", "scene": "\(scene["name"]?.stringValue ?? "")"])
            return .json(scene)
        case (.DELETE, let path) where path.count == 2 && path[0] == "scenes":
            guard catalog.isSavedScene(path[1]) else {
                // A hub's scene: the page asked the person first.
                let removed = try await catalog.deleteHubScene(path[1])
                logger.notice("Web UI removed a scene from its hub", metadata: ["user": "\(username)", "scene": "\(removed["name"]?.stringValue ?? "")"])
                return .json(removed)
            }
            try catalog.deleteScene(id: path[1])
            logger.info("Web UI deleted a scene", metadata: ["user": "\(username)", "scene": "\(path[1])"])
            return .json(JSONValue.object([:]))
        case (.POST, let path) where path.count == 3 && path[0] == "scenes" && path[2] == "run":
            // A scene with a lock, a door or an alarm runs them only once the person confirmed on the page, as
            // a card's own control asks before it changes one.
            let confirmed = body["confirmSecurity"]?.boolValue == true
            guard let scene = catalog.savedScene(path[1]) else {
                // A scene of a plugin's hub: one that opens a gate or unlocks a door (an Apple Home scene's) is refused
                // until the person confirmed, as a saved scene is.
                let result = try await catalog.runScene(path[1], trigger: .manual, allowSecurity: confirmed)
                logger.info("Web UI recalled a scene", metadata: ["user": "\(username)", "scene": "\(result["name"]?.stringValue ?? "")"])
                return .json(result)
            }
            if scene.security, !confirmed {
                return .error(409, "This scene changes a lock, a door or an alarm: confirm to run it")
            }
            let result = try await catalog.runScene(path[1], trigger: .manual, allowSecurity: confirmed)
            logger.info("Web UI ran a scene", metadata: ["user": "\(username)", "scene": "\(scene.name)", "ok": "\(result["ok"]?.boolValue ?? false)"])
            return .json(result)

        case (.GET, let path) where path.count == 3 && path[0] == "scenes" && path[2] == "picture":
            guard let picture = catalog.scenePicture(path[1]) else { return .error(404, "no picture for that scene") }
            // The page asks for it by version (`?v=`), so a browser keeps it until it changes.
            return .data(status: 200, contentType: picture.type, body: picture.data, headers: ["Cache-Control": "private, max-age=31536000, immutable"])
        case (.PUT, let path) where path.count == 3 && path[0] == "scenes" && path[2] == "picture":
            guard let data = body["data"]?.stringValue else { return .error(400, "a picture is required") }
            let result = try await catalog.setScenePicture(path[1], dataURL: data)
            logger.info("Web UI gave a scene a picture", metadata: ["user": "\(username)", "scene": "\(path[1])"])
            return .json(result)
        case (.DELETE, let path) where path.count == 3 && path[0] == "scenes" && path[2] == "picture":
            try await catalog.removeScenePicture(path[1])
            logger.info("Web UI removed a scene's picture", metadata: ["user": "\(username)", "scene": "\(path[1])"])
            return .json(JSONValue.object([:]))
        case (.POST, let path) where path.count == 3 && path[0] == "scenes" && path[2] == "stop":
            let result = try await catalog.stopScene(path[1], allowSecurity: body["confirmSecurity"]?.boolValue == true)
            logger.info("Web UI stopped a scene", metadata: ["user": "\(username)", "scene": "\(path[1])"])
            return .json(result)

        case (.GET, ["notifications"]):
            return .json(catalog.notificationSettingsJSON())
        case (.PUT, ["notifications"]):
            let result = try catalog.updateNotificationSettings(body)
            logger.info("Web UI changed the notification settings", metadata: ["user": "\(username)"])
            return .json(result)
        case (.POST, ["notifications", "test"]):
            let channel = body["channel"]?.stringValue.flatMap(NotificationChannel.init(rawValue:))
            return .json(try await catalog.sendTestNotification(channel: channel))
        case (.GET, ["notifications", "history"]):
            var query = NotificationHistory.Query(event: parameters["event"]?.nonEmpty, outcome: parameters["outcome"]?.nonEmpty, limit: parameters["limit"].flatMap(Int.init) ?? 100)
            // A filter that names nothing is an error, not an empty history.
            if let event = query.event, NotificationEvent(rawValue: event) == nil { return .error(400, "event: no such event") }
            if let outcome = query.outcome, !NotificationHistory.outcomeFilters.contains(outcome) { return .error(400, "outcome: one of \(NotificationHistory.outcomeFilters.joined(separator: ", "))") }
            for (name, path) in [("since", \NotificationHistory.Query.since), ("until", \NotificationHistory.Query.until)] {
                guard let text = parameters[name]?.nonEmpty else { continue }
                guard let date = HomeswiftCatalog.parseTimeBound(text) else { return .error(400, "\(name): use an ISO time or a duration such as 30m, 1h, 2d") }
                query[keyPath: path] = date
            }
            return .json(catalog.notificationHistoryJSON(query))
        case (.GET, ["notifications", "push"]):
            return .json(["publicKey": .string(try catalog.webPushPublicKey()), "subscriptions": catalog.notificationSettingsJSON()["subscriptions"] ?? []])
        case (.POST, ["notifications", "push", "subscribe"]):
            let subscription = try catalog.subscribeToPush(body, username: username, language: language)
            logger.info("Web UI: a browser subscribed to notifications", metadata: ["user": "\(username)", "label": "\(subscription["label"]?.stringValue ?? "")"])
            return .json(subscription)
        case (.POST, ["notifications", "push", "unsubscribe"]):
            guard let endpoint = body["endpoint"]?.stringValue else { return .error(400, "the endpoint is required") }
            return .json(["removed": .bool(try catalog.unsubscribeFromPush(endpoint: endpoint))])
        case (.POST, ["notifications", "push", "test"]):
            return .json(try await catalog.sendTestNotification(channel: .browser, endpoint: body["endpoint"]?.stringValue))
        case (.DELETE, let path) where path.count == 4 && path[0] == "notifications" && path[1] == "push" && path[2] == "subscriptions":
            guard try catalog.unsubscribeFromPush(id: path[3]) else { return .error(404, "unknown subscription") }
            return .json(["removed": true])
        default:
            return nil
        }
    }
}
