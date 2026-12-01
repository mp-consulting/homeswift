import Foundation
import HomeswiftNetwork
import HomeswiftPlugin
import Logging
import NIOConcurrencyHelpers
import Testing

@testable import Homeswift
@testable import HomeswiftDirigera

/// The log in tests: set HOMESWIFT_TEST_LOG to a level (trace, debug, ...) to see it.
let testLogger: Logger = {
    var logger = Logger(label: "homeswift")
    logger.logLevel = ProcessInfo.processInfo.environment["HOMESWIFT_TEST_LOG"].flatMap(Logger.Level.init(rawValue:)) ?? .warning
    return logger
}()

/// A DIRIGERA hub in memory: pairing (403 until `pressButton`), devices, scenes, the requests it was sent, and an
/// event stream the test feeds.
/// The hub as a transport, recording each certificate it answers with (as the real pinning transport does).
struct PinnedHub: HomeswiftNetwork.HTTPSending {
    let hub: FakeHub
    let trust: HomeswiftNetwork.HTTPClient.TrustOnFirstUse

    func send(_ request: HomeswiftNetwork.HTTPRequest) async throws -> HomeswiftNetwork.HTTPResponse {
        let response = try await hub.send(request)
        _ = trust.observe(response.certificateFingerprint)
        return response
    }
}

struct HubTimeout: Error {}

/// A tenth of the plugin's settle time: tests wait it out after each command.
let dirigeraSettleTime = DirigeraLightCommands.settleTime / 10

final class FakeHub: HTTPSending, @unchecked Sendable {
    struct Sent: Equatable {
        var method: String
        var path: String
        var body: String
    }

    private let state = NIOLockedValueBox<(button: Bool, challenge: String?, sent: [Sent], refuse: Bool, devices: JSONValue)>((false, nil, [], false, FakeHub.devices))
    let events = AsyncThrowingStream<JSONValue, any Error>.makeStream()
    static let token = "hub-token-1"

    var sent: [Sent] { state.withLockedValue { $0.sent } }
    var patches: [Sent] { sent.filter { $0.method == "PATCH" } }
    func pressButton() { state.withLockedValue { $0.button = true } }
    func refuse() { state.withLockedValue { $0.refuse = true } }
    /// Its REST requests fail (a timeout, say) while its events keep coming.
    let failing = NIOLockedValueBox(false)
    var challenge: String? { state.withLockedValue { $0.challenge } }

    func send(_ request: HomeswiftNetwork.HTTPRequest) async throws -> HomeswiftNetwork.HTTPResponse {
        let path = request.url.path
        let body = request.body.map { String(decoding: $0, as: UTF8.self) } ?? ""
        let snapshot = state.withLockedValue { state in
            state.sent.append(Sent(method: request.method, path: path, body: body))
            return state
        }
        func json(_ value: JSONValue, status: Int = 200) -> HomeswiftNetwork.HTTPResponse { .init(status: status, body: value.encoded(), certificateFingerprint: String(repeating: "cc", count: 32)) }
        switch (request.method, path) {
        case ("GET", "/v1/oauth/authorize"):
            let challenge = URLComponents(url: request.url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "code_challenge" }?.value
            state.withLockedValue { $0.challenge = challenge }
            return json(["code": "code-1"])
        case ("POST", "/v1/oauth/token"):
            guard snapshot.button else { return json(["error": "button not pressed"], status: 403) }
            // The verifier must hash to the challenge of the authorize request.
            let verifier = body.split(separator: "&").first { $0.hasPrefix("code_verifier=") }.map { String($0.dropFirst(14)) } ?? ""
            guard DirigeraClient.challenge(for: verifier) == snapshot.challenge, body.contains("grant_type=authorization_code"), body.contains("code=code-1") else {
                return json(["error": "bad verifier"], status: 400)
            }
            return json(["access_token": .string(Self.token)])
        default:
            guard request.header("Authorization") == "Bearer \(Self.token)", !snapshot.refuse else { return json(["error": "unauthorized"], status: 401) }
            if failing.withLockedValue({ $0 }) { throw HubTimeout() }
        }
        switch (request.method, path) {
        case ("GET", "/v1/devices"): return json(snapshot.devices)
        case ("PATCH", let path) where path.hasPrefix("/v1/devices/"):
            // As the hub does, a write is what it then reports: a read after it, a refresh after a reconnection, sees it.
            apply(body, to: String(path.dropFirst("/v1/devices/".count)))
            return json([:], status: 202)
        case ("GET", "/v1/scenes"): return json(Self.scenes)
        case ("GET", "/v1/rooms"): return json(Self.rooms)
        case ("POST", "/v1/scenes"): return json(["id": "scene-new"], status: 201)
        default: return json([:], status: 202)
        }
    }

    /// A PATCH's attributes on the device it names; a white sets the colour mode to temperature, a hue to colour.
    private func apply(_ body: String, to id: String) {
        guard let writes = (try? JSONValue(data: Data(body.utf8)))?.arrayValue else { return }
        state.withLockedValue { state in
            guard var list = state.devices.arrayValue, let index = list.firstIndex(where: { $0["id"]?.stringValue == id }),
                  var device = list[index].objectValue, var attributes = device["attributes"]?.objectValue else { return }
            for write in writes {
                for (key, value) in write["attributes"]?.objectValue ?? [:] { attributes[key] = value }
                if write["attributes"]?["colorTemperature"] != nil { attributes["colorMode"] = "temperature" }
                if write["attributes"]?["colorHue"] != nil { attributes["colorMode"] = "color" }
            }
            device["attributes"] = .object(attributes)
            list[index] = .object(device)
            state.devices = .array(list)
        }
    }

    static let devices: JSONValue = [
        ["id": "bulb-1", "type": "light", "deviceType": "light", "isReachable": true,
         "attributes": ["customName": "Sofa Lamp", "model": "TRADFRI bulb E27 CWS 806lm", "manufacturer": "IKEA of Sweden", "firmwareVersion": "1.0.021",
                        "serialNumber": "ABC", "isOn": true, "lightLevel": 60, "colorHue": 30.0, "colorSaturation": 0.5, "colorTemperature": 2801,
                        "colorTemperatureMin": 4000, "colorTemperatureMax": 2202, "colorMode": "color"],
         "capabilities": ["canSend": [], "canReceive": ["customName", "isOn", "lightLevel", "colorTemperature", "colorHue", "colorSaturation"]],
         "room": ["id": "r1", "name": "Living Room"]],
        ["id": "bulb-2", "type": "light", "deviceType": "light", "isReachable": true,
         "attributes": ["customName": "Hallway", "model": "TRADFRI bulb E14 W 470lm", "isOn": false, "lightLevel": 100],
         "capabilities": ["canReceive": ["customName", "isOn", "lightLevel"]]],
        ["id": "plug-1", "type": "outlet", "deviceType": "outlet", "isReachable": true,
         "attributes": ["customName": "Coffee Machine", "model": "TRETAKT", "isOn": false], "capabilities": ["canReceive": ["isOn"]]],
        ["id": "remote-1", "type": "controller", "deviceType": "lightController", "attributes": ["customName": "Remote"]],
        ["id": "door-1", "type": "sensor", "deviceType": "openCloseSensor", "isReachable": true,
         "attributes": ["customName": "Front Door", "model": "PARASOLL Door/Window Sensor", "isOpen": false, "batteryPercentage": 8],
         "capabilities": ["canReceive": ["customName"]]],
        // A VALLHORN (a motion and a light sensor, one product), a VINDSTYRKA, a BADRING, a FYRTUR, a STARKVIND and a
        // STYRBAR's two buttons.
        ["id": "vallhorn-motion", "relationId": "vallhorn-1", "type": "sensor", "deviceType": "motionSensor", "isReachable": true,
         "attributes": ["customName": "Hall Motion", "model": "VALLHORN Wireless Motion Sensor", "isDetected": false, "isOn": false, "batteryPercentage": 64]],
        ["id": "vallhorn-light", "relationId": "vallhorn-1", "type": "unknown", "deviceType": "lightSensor", "isReachable": true,
         "attributes": ["customName": "Hall Motion", "model": "VALLHORN Wireless Motion Sensor", "illuminance": 120]],
        ["id": "air-1", "type": "sensor", "deviceType": "environmentSensor", "isReachable": true,
         "attributes": ["customName": "Office Air", "model": "VINDSTYRKA", "currentTemperature": 22.5, "currentRH": 41, "currentPM25": 18, "vocIndex": 210]],
        ["id": "leak-1", "type": "sensor", "deviceType": "waterSensor", "isReachable": true,
         "attributes": ["customName": "Sink", "model": "BADRING Water Leakage Sensor", "waterLeakDetected": false, "batteryPercentage": 90]],
        ["id": "blind-1", "type": "blinds", "deviceType": "blinds", "isReachable": true,
         "attributes": ["customName": "Bedroom Blind", "model": "FYRTUR block-out roller blind", "blindsCurrentLevel": 30, "blindsTargetLevel": 30, "blindsState": "stopped", "batteryPercentage": 55]],
        ["id": "purifier-1", "type": "airPurifier", "deviceType": "airPurifier", "isReachable": true,
         "attributes": ["customName": "Air Purifier", "model": "STARKVIND Air purifier", "fanMode": "auto", "motorState": 10, "filterAlarmStatus": false,
                        "filterElapsedTime": 129600, "filterLifetime": 259200, "childLock": false, "statusLight": true, "currentPM25": 4]],
        ["id": "styrbar-up", "relationId": "styrbar-1", "type": "controller", "deviceType": "lightController", "isReachable": true,
         "attributes": ["customName": "Kitchen Remote", "model": "STYRBAR remote control", "batteryPercentage": 70]],
        ["id": "styrbar-down", "relationId": "styrbar-1", "type": "controller", "deviceType": "lightController", "isReachable": true,
         "attributes": ["customName": "Kitchen Remote", "model": "STYRBAR remote control"]],
    ]

    static let rooms: JSONValue = [
        ["id": "r1", "name": "Living Room", "icon": "rooms_sofa", "color": "ikea_green_no_65"],
        ["id": "r2", "name": "Kitchen", "icon": "rooms_kitchen", "color": "ikea_yellow_no_24"],
    ]

    static let scenes: JSONValue = [
        ["id": "scene-1", "info": ["name": "Movie night", "icon": "scenes_tv"], "type": "userScene", "triggers": [], "actions": []],
        ["id": "scene-2", "info": ["name": "Wake up", "icon": "scenes_sun"], "type": "wakeUpScene"],
    ]
}

final class TestEnvironment: Sendable {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("homeswift-Dirigera-tests-\(UUID().uuidString)")
    let hub = FakeHub()
    private let plugins = NIOLockedValueBox<[DirigeraPlugin]>([])

    var plugin: DirigeraPlugin? { plugins.withLockedValue { $0.last } }

    func start(settings: [String: Any] = ["hubs": [["host": "192.0.2.20", "token": FakeHub.token]]]) async throws -> PluginHost {
        var registry = PluginRegistry()
        let hub = hub
        registry.register(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name) { json, context in
            let configuration = try JSONDecoder().decode(DirigeraPlugin.Configuration.self, from: json)
            let dependencies = DirigeraPlugin.Dependencies(
                transport: { trust in PinnedHub(hub: hub, trust: trust) }, events: { _, _, _ in hub.events.stream }, discover: { ["192.0.2.20"] }, reconnectDelay: .milliseconds(50),
                settleTime: dirigeraSettleTime)
            let plugin = DirigeraPlugin(configuration: configuration, context: context, dependencies: dependencies)
            self.plugins.withLockedValue { $0.append(plugin) }
            return plugin
        }
        let block = try HomeswiftConfiguration.Platform(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name, settings: settings)
        let configuration = HomeswiftConfiguration(bridge: .init(port: 0), platforms: [block])
        let options = PluginHost.Options(advertise: false, logger: testLogger) { _ in MemoryStorage() }
        let host = try PluginHost(configuration: configuration, registry: registry, storageDirectory: directory, options: options)
        try await host.start()
        return host
    }
}

func eventually(timeout: Duration = .seconds(5), _ condition: @Sendable () async -> Bool) async -> Bool {
    let deadline = ContinuousClock.now + timeout
    while ContinuousClock.now < deadline {
        if await condition() { return true }
        try? await Task.sleep(for: .milliseconds(50))
    }
    return await condition()
}

@Suite(.timeLimit(.minutes(1)))
struct DirigeraTests {
    let environment = TestEnvironment()
    let sofaID = DirigeraPlugin.accessoryID(deviceID: "bulb-1")
    let hallID = DirigeraPlugin.accessoryID(deviceID: "bulb-2")
    let plugID = DirigeraPlugin.accessoryID(deviceID: "plug-1")
    let scenesID = DirigeraPlugin.sceneAccessoryID(host: "192.0.2.20")

    func accessory(_ host: PluginHost, _ id: String) async throws -> Accessory {
        #expect(await eventually { host.mainBridge.server.accessories.contains { $0.id == id } })
        return try #require(host.mainBridge.server.accessories.first { $0.id == id })
    }

    /// homebridge-dirigera's block decodes as it is.
    @Test func aHomebridgeBlockDecodes() throws {
        let json = #"{"platform":"Dirigera","hubs":[{"host":"192.168.1.30","token":"abc","name":"Home"}]}"#
        let configuration = try JSONDecoder().decode(DirigeraPlugin.Configuration.self, from: Data(json.utf8))
        #expect(configuration.hubs?.first?.host == "192.168.1.30")
        #expect(configuration.hubs?.first?.token == "abc")
    }

    @Test func pkceMatchesRFC7636() {
        // RFC 7636, appendix B.
        #expect(DirigeraClient.challenge(for: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk") == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
        let verifier = DirigeraClient.makeVerifier()
        #expect(verifier.count == 128 && verifier.allSatisfy { $0.isLetter || $0.isNumber })
    }

    /// Pairs the hub through Setup with its button already pressed, then starts the plugin again, as a finished Setup
    /// does: answers the new host, whose plugin runs the hub with the token kept in the vault.
    func pairThroughSetup(_ host: PluginHost, settings: [String: Any]) async throws -> PluginHost {
        let plugin = try #require(environment.plugin)
        environment.hub.pressButton()
        guard case .done = try await plugin.authorize(SetupRequest(target: .account)) else { Issue.record("expected done"); return host }
        await host.stop()
        return try await environment.start(settings: settings)
    }

    /// A hub Setup paired runs once the plugin starts again: its token sealed in the vault, under the instance's
    /// namespace, never in the vault's file in clear, nor in config.json.
    @Test func aHubSetUpRunsWithTheTokenFromTheVault() async throws {
        let settings: [String: Any] = ["hubs": [["host": "192.0.2.20"]]]
        let host = try await pairThroughSetup(try await environment.start(settings: settings), settings: settings)
        _ = try await accessory(host, sofaID)
        let vault = CredentialVault(storage: environment.directory)
        let entry = try #require(try vault.names().first { $0.hasPrefix("plugin.") && $0.hasSuffix(".hubs.json") })
        #expect(try vault.entry(named: entry)?.fields["token"]?.contains(FakeHub.token) == true)
        #expect(try !String(contentsOf: vault.url, encoding: .utf8).contains(FakeHub.token))
        await host.stop()
    }

    /// The page leads to Setup: it has no pairing of its own.
    @Test func thePageDoesNotPair() async throws {
        let host = try await environment.start(settings: ["hubs": [["host": "192.0.2.20"]]])
        let plugin = try #require(environment.plugin)
        for path in ["pair", "unpair", "discover"] {
            let answer = try await plugin.handleWebRequest(PluginWebRequest(method: path == "discover" ? "GET" : "POST", path: path, body: ["host": "192.0.2.20"], user: "admin"))
            #expect(answer.status == 404)
        }
        await host.stop()
    }

    @Test func devicesAndScenesBecomeAccessories() async throws {
        let host = try await environment.start()
        let sofa = try await accessory(host, sofaID)
        let bulb = try #require(sofa.service(.lightbulb))
        #expect(bulb[.brightness]?.value == .int(60))
        #expect(bulb[.hue]?.value == .double(30))
        #expect(bulb[.saturation]?.value == .double(50))
        #expect(bulb[.colorTemperature]?.value == .int(357))
        #expect(bulb[.colorTemperature]?.type.minValue == 250)
        #expect(bulb[.colorTemperature]?.type.maxValue == 454)
        #expect(sofa.suggestedRoom == "Living Room")
        let hall = try await accessory(host, hallID)
        #expect(hall.service(.lightbulb)?[.hue] == nil)
        #expect(try await accessory(host, plugID).service(.outlet) != nil)
        // A remote is a programmable switch now; the hub itself, and speakers, stay out.
        #expect(try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "remote-1")).category == .programmableSwitch)
        let scenes = try await accessory(host, scenesID)
        #expect(scenes.service(.switch, subtype: "scene:scene-1") != nil)
        #expect(scenes.service(.switch, subtype: "scene:scene-2") == nil)
        await host.stop()
    }

    @Test func tradfriDriverDoesNotExposeColourFromPlaceholderAttributes() throws {
        var json = try #require(FakeHub.devices.arrayValue?.first?.objectValue)
        var attributes = try #require(json["attributes"]?.objectValue)
        attributes["model"] = "TRADFRI Driver 30W"
        attributes["colorHue"] = 0
        attributes["colorSaturation"] = 0
        json["attributes"] = .object(attributes)
        let driver = try #require(DirigeraDevice(.object(json)))
        #expect(driver.brightness == 60)
        #expect(!driver.hasColour)
        #expect(driver.hue == nil)
        #expect(driver.saturation == nil)
        #expect(driver.mirekRange == nil)
    }

    /// A change of brightness and colour goes out in the hub's order: On, the level, then hue and saturation together.
    @Test func writesGoOutInOrder() async throws {
        let host = try await environment.start(settings: ["hubs": [["host": "192.0.2.20", "token": FakeHub.token]], "transitionMs": 0])
        let bulb = try #require(try await accessory(host, sofaID).service(.lightbulb))
        bulb.characteristic(.on).value = .bool(false)
        async let on: Void = bulb[.on]!.write(.bool(true))
        async let level: Void = bulb[.brightness]!.write(.int(80))
        async let saturation: Void = bulb[.saturation]!.write(.double(100))
        async let hue: Void = bulb[.hue]!.write(.double(120))
        _ = try await (on, level, saturation, hue)
        let bodies = environment.hub.patches.filter { $0.path == "/v1/devices/bulb-1" }.map(\.body)
        #expect(bodies.count == 3)
        #expect(bodies.first == #"[{"attributes":{"isOn":true}}]"#)
        #expect(bodies.dropFirst().first?.contains(#""lightLevel":80"#) == true)
        #expect(bodies.last?.contains(#""colorHue":120"#) == true && bodies.last?.contains(#""colorSaturation":1"#) == true)
        #expect(bodies.last?.contains(#""transitionTime":0"#) == true)
        await host.stop()
    }

    /// A light with brightness and white temperature has Adaptive Lighting: the controller sets the white through the
    /// hub, the hub reporting that white keeps it, a white or a colour set in the IKEA app stops it.
    @Test func adaptiveLightingFollowsTheHubAndStopsOnChangesElsewhere() async throws {
        let host = try await environment.start(settings: ["hubs": [["host": "192.0.2.20", "token": FakeHub.token]], "transitionMs": 0])
        #expect(try await accessory(host, hallID).service(.lightbulb)?.adaptiveLighting == nil)
        let bulb = try #require(try await accessory(host, sofaID).service(.lightbulb))
        let controller = try #require(bulb.adaptiveLighting)
        try await controller.activateForTesting()
        #expect(await eventually { environment.hub.patches.contains { $0.path == "/v1/devices/bulb-1" && $0.body.contains(#""colorTemperature":3333"#) } })
        try await Task.sleep(for: dirigeraSettleTime + .milliseconds(100))
        let event = { (attributes: JSONValue) in
            _ = environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "bulb-1", "attributes": attributes]])
        }
        event(["colorTemperature": 3333, "lightLevel": 60])
        event(["isOn": true])
        #expect(await eventually { bulb[.colorTemperature]?.value == .int(300) })
        #expect(controller.isAdaptiveLightingActive)
        event(["colorTemperature": 2202])
        #expect(await eventually { !controller.isAdaptiveLightingActive && bulb[.colorTemperature]?.value == .int(454) })

        // Its white reaches the hub, then the settle time passes: a colour set in the IKEA app during it is ignored.
        let patches = environment.hub.patches.count
        try await controller.activateForTesting()
        #expect(await eventually { environment.hub.patches.count > patches })
        try await Task.sleep(for: dirigeraSettleTime + .milliseconds(100))
        event(["colorMode": "color", "colorHue": 120])
        #expect(await eventually { !controller.isAdaptiveLightingActive })
        await host.stop()
    }

    @Test func scenesTriggerAndUndo() async throws {
        let host = try await environment.start()
        let scene = try #require(try await accessory(host, scenesID).service(.switch, subtype: "scene:scene-1"))
        try await scene[.on]!.write(.bool(true))
        #expect(environment.hub.sent.last == .init(method: "POST", path: "/v1/scenes/scene-1/trigger", body: ""))
        try await scene[.on]!.write(.bool(false))
        #expect(environment.hub.sent.last == .init(method: "POST", path: "/v1/scenes/scene-1/undo", body: ""))
        #expect(await eventually { scene[.on]?.value == .bool(false) })
        await host.stop()
    }

    /// A PARASOLL sensor is a contact sensor with its battery; opening it reaches HomeKit at once.
    @Test func doorSensors() async throws {
        let host = try await environment.start()
        let door = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "door-1"))
        let contact = try #require(door.service(.contactSensor))
        #expect(contact[.contactSensorState]?.value == .int(0))
        #expect(door.service(.battery)?[.batteryLevel]?.value == .int(8))
        #expect(door.service(.battery)?[.statusLowBattery]?.value == .int(1))
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "door-1", "attributes": ["isOpen": true]]])
        #expect(await eventually { contact[.contactSensorState]?.value == .int(1) })
        await host.stop()
    }

    /// The hub's events reach HomeKit at once.
    @Test func eventsReachHomeKit() async throws {
        let host = try await environment.start()
        let plug = try #require(try await accessory(host, plugID).service(.outlet))
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "plug-1", "attributes": ["isOn": true]]])
        #expect(await eventually { plug[.on]?.value == .bool(true) })
        await host.stop()
    }

    /// A plug's No Response follows the hub's events both ways, not only the next full read of the hub.
    @Test func reachabilityEventsReachHomeKit() async throws {
        let host = try await environment.start()
        let plug = try await accessory(host, plugID)
        #expect(!plug.isUnavailable)
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "plug-1", "isReachable": false]])
        #expect(await eventually { plug.isUnavailable })
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "plug-1", "isReachable": true]])
        #expect(await eventually { !plug.isUnavailable })
        // A light too, even while a write of the bridge's own is settling (its values wait; No Response does not).
        let sofa = try await accessory(host, sofaID)
        try await #require(sofa.service(.lightbulb))[.on]!.write(.bool(false))
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "bulb-1", "isReachable": false]])
        #expect(await eventually { sofa.isUnavailable })
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "bulb-1", "isReachable": true]])
        #expect(await eventually { !sofa.isUnavailable })
        await host.stop()
    }

    /// While the hub's requests fail, every device stays No Response: an event saying one answers again does not
    /// clear it before the hub does; one saying it does not answer still counts.
    @Test func reachabilityEventsWaitForAFailingHub() async throws {
        let host = try await environment.start()
        let plugin = try #require(environment.plugin)
        let plug = try await accessory(host, plugID)
        environment.hub.failing.withLockedValue { $0 = true }
        await plugin.refreshAll()
        #expect(plug.isUnavailable)
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "plug-1", "isReachable": true]])
        environment.hub.events.continuation.yield(["type": "deviceStateChanged", "data": ["id": "plug-1", "attributes": ["isOn": true]]])
        let outlet = try #require(plug.service(.outlet))
        #expect(await eventually { outlet[.on]?.value == .bool(true) })
        #expect(plug.isUnavailable)
        environment.hub.failing.withLockedValue { $0 = false }
        await plugin.refreshAll()
        #expect(!plug.isUnavailable)
        await host.stop()
    }

    @Test func aRefusedTokenShowsNoResponse() async throws {
        // Paired through Setup once: the token in the plugin's vault entry.
        let settings: [String: Any] = ["hubs": [["host": "192.0.2.20"]]]
        let host = try await pairThroughSetup(try await environment.start(settings: settings), settings: settings)
        let plugin = try #require(environment.plugin)
        let sofa = try await accessory(host, sofaID)
        environment.hub.refuse()
        await plugin.refreshAll()
        #expect(sofa.isUnavailable)
        let hubs = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "hubs", user: "admin"))
        #expect(hubs.json["hubs"]?[0]?["paired"] == false)
        await host.stop()
    }

    static var root: URL { URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent() }

    @Test func webFilesAreCurrent() throws {
        let directory = Self.root.appendingPathComponent("Web")
        let names = try FileManager.default.contentsOfDirectory(atPath: directory.path).filter { !$0.hasPrefix(".") }.sorted()
        #expect(names == DirigeraPlugin.webFiles.keys.sorted())
        for name in names {
            let content = try String(contentsOf: directory.appendingPathComponent(name), encoding: .utf8)
            #expect(DirigeraPlugin.webFiles[name]?.body == content, "\(name) is stale: run swift Scripts/embed-assets.swift web Plugins/Dirigera/Web Plugins/Dirigera/Sources/WebFiles.swift DirigeraPlugin")
        }
    }

    /// The page's routes answer what it draws.
    @Test func thePageSeesTheHub() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let plugin = try #require(environment.plugin)
        let hubs = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "hubs", user: "admin"))
        #expect(hubs.json["hubs"]?[0]?["paired"] == true)
        // 13 devices on the hub, a VALLHORN's two sensors and a STYRBAR's two buttons each counted once, as the page draws them.
        #expect(hubs.json["hubs"]?[0]?["devices"] == 11)
        let devices = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "devices", user: "admin"))
        let sofa = try #require(devices.json["devices"]?.arrayValue?.first { $0["id"] == "bulb-1" })
        #expect(sofa["room"] == "Living Room")
        #expect(sofa["type"] == "colour")
        let scenes = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "scenes", user: "admin"))
        // A wake-up scene is listed for the page, marked as one nobody runs.
        #expect(scenes.json["scenes"]?.arrayValue?.map { $0["name"] } == ["Movie night", "Wake up"])
        #expect(scenes.json["scenes"]?.arrayValue?.map { $0["runnable"] } == [true, false])
        #expect(scenes.json["scenes"]?[1]?["type"] == "wakeUpScene")
        _ = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "trigger", body: ["host": "192.0.2.20", "id": "scene-1"], user: "admin"))
        #expect(environment.hub.sent.contains { $0.path == "/v1/scenes/scene-1/trigger" })
        // Only a runnable scene the hub listed reaches it, its id as one path segment.
        let sentBefore = environment.hub.sent.count
        let wakeUp = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "trigger", body: ["host": "192.0.2.20", "id": "scene-2"], user: "admin"))
        #expect(wakeUp.status == 409)
        for id in ["scene-9", "../devices/bulb-1", "scene-1/../x?y"] {
            await #expect(throws: (any Error).self) {
                _ = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "trigger", body: ["host": "192.0.2.20", "id": .string(id)], user: "admin"))
            }
        }
        await #expect(throws: (any Error).self) {
            _ = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "identify", body: ["host": "192.0.2.20", "id": "../scenes"], user: "admin"))
        }
        #expect(environment.hub.sent.count == sentBefore)
        #expect(DirigeraClient.segment("a/../b?c#d%e.f") == "a%2F%2E%2E%2Fb%3Fc%23d%25e%2Ef")
        let sofaAccessory = try await accessory(host, sofaID)
        try await sofaAccessory.information.characteristic(.identify).write(.bool(true))
        #expect(environment.hub.sent.last == .init(method: "PUT", path: "/v1/devices/bulb-1/identify", body: #"{"period":5}"#))
        await host.stop()
    }

    @Test func scenesTakePictures() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let plugin = try #require(environment.plugin)
        let picture = "data:image/png;base64," + (Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) + Data(repeating: 3, count: 32)).base64EncodedString()
        let saved = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "scene-picture", body: ["id": "scene-1", "data": .string(picture)], user: "admin"))
        #expect(saved.status == 200)
        let scenes = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "scenes", user: "admin"))
        #expect(scenes.json["scenes"]?[0]?["picture"] == saved.json["version"])
        await host.stop()
    }

    /// The Assistant lists the scenes and runs the one it picked, through the actions.
    /// Homeswift's Scenes page lists the hub's user scenes, by the hub's id, and triggers them.
    @Test func scenesReachHomeswiftsScenesPage() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let plugin = try #require(environment.plugin)
        let scenes = await plugin.scenes()
        let movie = try #require(scenes.first { $0.name == "Movie night" })
        #expect(movie.id == "scene-1")
        #expect(movie.active == nil)
        #expect(!scenes.contains { $0.id == "scene-2" })
        try await plugin.recallScene(id: movie.id)
        #expect(environment.hub.sent.last?.path == "/v1/scenes/scene-1/trigger")
        await #expect(throws: (any Error).self) { try await plugin.recallScene(id: "nope") }
        await host.stop()
    }

    /// Homeswift writes scenes to the hub as lpgera/dirigera does: a new user scene of the hub's lights, a rename that
    /// sends its actions back unchanged, new values, a removal; a wake-up scene is left alone.
    @Test func scenesAreWrittenToTheHub() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let plugin = try #require(environment.plugin)
        let sofa = DirigeraPlugin.accessoryID(deviceID: "bulb-1"), hallway = DirigeraPlugin.accessoryID(deviceID: "bulb-2")
        #expect(await plugin.sceneTarget(accessoryIDs: [sofa, hallway]) == "DIRIGERA 192.0.2.20")
        #expect(await plugin.sceneTarget(accessoryIDs: [sofa, DirigeraPlugin.accessoryID(deviceID: "plug-1")]) == nil)

        let id = try await plugin.createScene(name: "Evening", lights: [
            PluginSceneLight(accessoryID: sofa, on: true, brightness: 0, hue: 30, saturation: 50),
            PluginSceneLight(accessoryID: hallway, on: true, brightness: 40, colorTemperature: 370),
        ])
        #expect(id == "scene-new")
        let created = try #require(environment.hub.sent.last { $0.method == "POST" && $0.path == "/v1/scenes" })
        let body = try JSONValue(data: Data(created.body.utf8))
        #expect(body["type"] == "userScene")
        #expect(body["info"] == ["name": "Evening", "icon": "scenes_heart"])
        #expect(body["triggers"] == [["type": "app"]])
        #expect(body["actions"]?[0] == ["type": "device", "deviceId": "bulb-1", "attributes": ["isOn": true, "lightLevel": 1, "colorHue": 30, "colorSaturation": 0.5]])
        #expect(body["actions"]?[1]?["attributes"]?["colorTemperature"] == 2703)

        try await plugin.updateScene(id: "scene-1", name: "Film night", lights: nil)
        let renamed = try JSONValue(data: Data(try #require(environment.hub.sent.last { $0.method == "PUT" }).body.utf8))
        #expect(renamed["info"] == ["name": "Film night", "icon": "scenes_tv"])
        #expect(renamed["actions"] == [])
        await #expect(throws: (any Error).self) { try await plugin.updateScene(id: "scene-2", name: "No", lights: nil) }
        await #expect(throws: (any Error).self) { try await plugin.deleteScene(id: "scene-2") }

        try await plugin.deleteScene(id: "scene-1")
        #expect(environment.hub.sent.contains { $0.method == "DELETE" && $0.path == "/v1/scenes/scene-1" })
        await host.stop()
    }

    /// Homeswift renames the hub's rooms with `PUT /v1/rooms/<id>`, keeping each room's icon and colour
    /// (lpgera/dirigera's `rooms.update`).
    @Test func roomsAreRenamedOnTheHub() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let plugin = try #require(environment.plugin)
        let rooms = await plugin.rooms()
        #expect(rooms == [PluginRoom(id: "r1@192.0.2.20", name: "Living Room"), PluginRoom(id: "r2@192.0.2.20", name: "Kitchen")])

        try await plugin.renameRoom(id: "r1@192.0.2.20", name: "Lounge")
        let renamed = try #require(environment.hub.sent.last { $0.method == "PUT" })
        #expect(renamed.path == "/v1/rooms/r1")
        #expect(try JSONValue(data: Data(renamed.body.utf8)) == ["name": "Lounge", "icon": "rooms_sofa", "color": "ikea_green_no_65"])
        await #expect(throws: PluginRoomError.self) { try await plugin.renameRoom(id: "r9@192.0.2.20", name: "Attic") }
        await #expect(throws: PluginRoomError.self) { try await plugin.renameRoom(id: "r1@192.0.2.99", name: "Attic") }
        await host.stop()
    }

    /// A sunrise is one long fade the hub runs, from the lowest level; other styles are left to Homeswift.
    @Test func sunriseIsALongFade() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let plugin = try #require(environment.plugin)
        let bulb = DirigeraPlugin.accessoryID(deviceID: "bulb-1")
        #expect(await plugin.animate(LightEffect(style: .fire), accessoryIDs: [bulb]).isEmpty)
        #expect(await plugin.animate(LightEffect(style: .sunrise, durationSeconds: 600), accessoryIDs: [bulb]) == [bulb])
        let patches = environment.hub.patches.filter { $0.path == "/v1/devices/bulb-1" }.map(\.body)
        #expect(patches.contains { $0.contains("\"lightLevel\":1") })
        #expect(patches.last?.contains("\"lightLevel\":100") == true)
        #expect(patches.last?.contains("\"transitionTime\":600000") == true)
        await host.stop()
    }

    @Test func theAssistantRunsAScene() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let plugin = try #require(environment.plugin)
        let actions = Dictionary(uniqueKeysWithValues: DirigeraPlugin.assistantActions.map { ($0.name, $0) })
        let scenes = try await plugin.handleWebRequest(try #require(actions["list_scenes"]).request(arguments: [:], user: "admin")).json["scenes"]?.arrayValue ?? []
        let movie = try #require(scenes.first { $0["name"] == "Movie night" })
        #expect(movie["icon"] == "scenes_tv")
        let run = try #require(actions["run_scene"]).request(arguments: ["host": movie["host"]!, "id": movie["id"]!], user: "admin")
        #expect(try await plugin.handleWebRequest(run).status == 200)
        #expect(environment.hub.sent.last?.path == "/v1/scenes/scene-1/trigger")
        await host.stop()
    }

    @Test func schemaIsCurrent() throws {
        let file = try String(contentsOf: Self.root.appendingPathComponent("config.schema.json"), encoding: .utf8)
        #expect(DirigeraPlugin.configurationSchemaJSON == file.trimmingCharacters(in: .whitespacesAndNewlines),
            "run: swift Scripts/embed-assets.swift plugin Plugins/Dirigera DirigeraPlugin")
        let schema = try JSONValue(string: try #require(DirigeraPlugin.configurationSchemaJSON))
        #expect(schema["pluginAlias"] == "Dirigera")
    }
}

@Suite(.timeLimit(.minutes(1)))
struct DirigeraSensorTests {
    let environment = TestEnvironment()

    func accessory(_ host: PluginHost, _ id: String) async throws -> Accessory {
        #expect(await eventually { host.mainBridge.server.accessories.contains { $0.id == id } })
        return try #require(host.mainBridge.server.accessories.first { $0.id == id })
    }

    @Test func readsAirQualityAndClicks() {
        #expect(DirigeraPlugin.airQuality(pm25: 4, vocIndex: nil) == 1)
        #expect(DirigeraPlugin.airQuality(pm25: 18, vocIndex: 210) == 3)
        #expect(DirigeraPlugin.airQuality(pm25: nil, vocIndex: nil) == 0)
        #expect(DirigeraPlugin.switchEvent("singlePress") == 0 && DirigeraPlugin.switchEvent("doublePress") == 1 && DirigeraPlugin.switchEvent("longPress") == 2)
        #expect(DirigeraPlugin.position(level: 0) == 100 && DirigeraPlugin.position(level: 100) == 0)
        // A product's parts are one group, a remote's buttons in order.
        let devices = (FakeHub.devices.arrayValue ?? []).compactMap(DirigeraDevice.init)
        let groups = DirigeraPlugin.groups(of: devices)
        #expect(groups.first { $0.id == "vallhorn-1" }?.devices.map(\.kind) == [.motion, .lightSensor])
        #expect(groups.first { $0.id == "styrbar-1" }?.devices.count == 2)
    }

    @Test func sensorsBlindsPurifiersAndRemotesBecomeAccessories() async throws {
        let host = try await environment.start()
        let vallhorn = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "vallhorn-1"))
        #expect(vallhorn.service(.motionSensor)?[.motionDetected]?.value == false)
        #expect(vallhorn.service(.lightSensor)?[.currentAmbientLightLevel]?.value.doubleValue == 120)
        #expect(vallhorn.service(.battery)?[.batteryLevel]?.value == 64)
        let air = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "air-1"))
        #expect(air.service(.temperatureSensor)?[.currentTemperature]?.value == 22.5)
        #expect(air.service(.humiditySensor)?[.currentRelativeHumidity]?.value.doubleValue == 41)
        #expect(air.service(.airQualitySensor)?[.airQuality]?.value == 3)
        #expect(air.service(.airQualitySensor)?[.pm2_5Density]?.value.doubleValue == 18)
        #expect(air.service(.battery) == nil)
        let leak = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "leak-1"))
        #expect(leak.service(.leakSensor)?[.leakDetected]?.value == 0)
        let blind = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "blind-1"))
        #expect(blind.category == .windowCovering)
        #expect(blind.service(.windowCovering)?[.currentPosition]?.value == 70)
        #expect(blind.service(.windowCovering)?[.positionState]?.value == 2)
        let purifier = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "purifier-1"))
        #expect(purifier.service(.airPurifier)?[.active]?.value == 1)
        #expect(purifier.service(.airPurifier)?[.targetAirPurifierState]?.value == 1)
        #expect(purifier.service(.airPurifier)?[.rotationSpeed]?.value.doubleValue == 20)
        #expect(purifier.service(.filterMaintenance)?[.filterLifeLevel]?.value.doubleValue == 50)
        let remote = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "styrbar-1"))
        #expect(remote.category == .programmableSwitch)
        #expect(remote.services.filter { $0.type == .statelessProgrammableSwitch }.map { $0[.serviceLabelIndex]?.value } == [1, 2])
        #expect(remote.service(.battery)?[.batteryLevel]?.value == 70)
        await host.stop()
    }

    @Test func blindsAndPurifiersTakeWrites() async throws {
        let host = try await environment.start()
        let blind = try #require(try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "blind-1")).service(.windowCovering))
        try await blind.characteristic(.targetPosition).write(.int(100))
        #expect(environment.hub.patches.last?.path == "/v1/devices/blind-1")
        #expect(environment.hub.patches.last?.body.contains(#""blindsTargetLevel":0"#) == true)
        let purifier = try #require(try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "purifier-1")).service(.airPurifier))
        try await purifier.characteristic(.rotationSpeed).write(.double(50))
        #expect(environment.hub.patches.last?.body.contains(#""motorState":25"#) == true)
        try await purifier.characteristic(.active).write(.int(0))
        #expect(environment.hub.patches.last?.body.contains(#""fanMode":"off""#) == true)
        await host.stop()
    }

    @Test func eventsFireButtonsAndShowSensors() async throws {
        let host = try await environment.start()
        let remote = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "styrbar-1"))
        let vallhorn = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "vallhorn-1"))
        // Buttons are numbered by their place on the remote, then by id: styrbar-down is the first.
        let second = try #require(remote.services.first { $0.subtype == "button:styrbar-down" })
        #expect(second[.serviceLabelIndex]?.value == 1)
        let presses = NIOLockedValueBox<[HAPValue]>([])
        _ = second.characteristic(.programmableSwitchEvent).observe { change in
            if change.reason == .event { presses.withLockedValue { $0.append(change.newValue) } }
        }
        let events = environment.hub.events.continuation
        events.yield(["type": "remotePressEvent", "data": ["id": "styrbar-down", "clickPattern": "singlePress"]])
        events.yield(["type": "remotePressEvent", "data": ["id": "styrbar-down", "clickPattern": "singlePress"]])
        events.yield(["type": "remotePressEvent", "data": ["id": "styrbar-down", "clickPattern": "longPress"]])
        #expect(await eventually { presses.withLockedValue { $0 } == [0, 0, 2] })
        events.yield(["type": "deviceStateChanged", "data": ["id": "vallhorn-motion", "attributes": ["isDetected": true]]])
        #expect(await eventually { vallhorn.service(.motionSensor)?[.motionDetected]?.value == true })
        await host.stop()
    }

    @Test func anExcludedRemoteStaysOut() async throws {
        let host = try await environment.start(settings: ["hubs": [["host": "192.0.2.20", "token": FakeHub.token]], "excludeDevices": ["Kitchen Remote"]])
        _ = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "vallhorn-1"))
        #expect(!host.mainBridge.server.accessories.contains { $0.id == DirigeraPlugin.accessoryID(deviceID: "styrbar-1") })
        await host.stop()
    }

}

@Suite(.timeLimit(.minutes(1)))
struct DirigeraSetupTests {
    let environment = TestEnvironment()
    let sofaID = DirigeraPlugin.accessoryID(deviceID: "bulb-1")
    let plugID = DirigeraPlugin.accessoryID(deviceID: "plug-1")
    let scenesID = DirigeraPlugin.sceneAccessoryID(host: "192.0.2.20")

    func accessory(_ host: PluginHost, _ id: String) async throws -> Accessory {
        #expect(await eventually { host.mainBridge.server.accessories.contains { $0.id == id } })
        return try #require(host.mainBridge.server.accessories.first { $0.id == id })
    }

    /// Setup finds the hub, asks for its action button until it is pressed, keeps the token in the plugin's vault entry
    /// (nothing for the bridge to keep), then says the account is Authorized and lists the hub's devices and scenes.
    @Test func setUpPairsTheHubWithItsButtonThenListsItsDevices() async throws {
        let host = try await environment.start(settings: ["hubs": [["host": "192.0.2.20"]]])
        #expect(try await host.discover(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name).accountAuthorized == false)
        let plugin = try #require(environment.plugin)
        guard case .ask(let prompt, let state) = try await plugin.authorize(SetupRequest(target: .account)) else { Issue.record("expected the button"); return }
        #expect(prompt.waitSeconds == 60 && prompt.retryAfter == 2 && prompt.fields.isEmpty)
        #expect(state["host"] == "192.0.2.20" && state["fingerprint"]?.stringValue?.isEmpty == false)
        // Not pressed yet: asked again, the same code kept.
        guard case .ask(_, let again) = try await plugin.authorize(SetupRequest(target: .account, state: state)) else { Issue.record("expected the button again"); return }
        #expect(again["code"] == state["code"] && again["verifier"] == state["verifier"])
        #expect(environment.hub.sent.filter { $0.path == "/v1/oauth/authorize" }.count == 1)
        environment.hub.pressButton()
        guard case .done(let outcome) = try await plugin.authorize(SetupRequest(target: .account, state: again)) else { Issue.record("expected done"); return }
        #expect(outcome.credentials == nil && outcome.settings.isEmpty)
        let vault = CredentialVault(storage: environment.directory)
        let entry = try #require(try vault.names().first { $0.hasPrefix("plugin.") && $0.hasSuffix(".hubs.json") })
        #expect(try vault.entry(named: entry)?.fields["token"]?.contains(FakeHub.token) == true)
        #expect(try await host.discover(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name).accountAuthorized == true)
        // The running plugin had not read the hub: discovery reads it with the token Setup kept.
        let devices = try await host.discover(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name).devices
        #expect(devices.contains { $0.deviceID == "bulb-1" && $0.name == "Sofa Lamp" && $0.isSetUp && $0.authorization == .none })
        #expect(devices.contains { $0.deviceID == "vallhorn-1" && $0.model == "VALLHORN Wireless Motion Sensor" })
        // Each scene is a device of its own; a wake-up scene, on the hub's schedule, has no switch and is not one.
        #expect(devices.contains { $0.deviceID == "scene-1" && $0.name == "Movie night" && $0.kind == "scene" && $0.address == "192.0.2.20" && $0.isSetUp })
        #expect(!devices.contains { $0.deviceID == "scene-2" || $0.deviceID == "scenes:192.0.2.20" })
        #expect(!devices.contains { $0.deviceID == "vallhorn-motion" })
        await host.stop()
    }

    /// A step that does not work leaves the Setup where it was, for people to answer again.
    @Test func setUpRefusesWhatDoesNotWork() async throws {
        let host = try await environment.start(settings: ["hubs": [["host": "192.0.2.20"]]])
        let plugin = try #require(environment.plugin)
        environment.hub.pressButton()
        // A verifier the hub's code was not made for.
        let wrong: JSONValue = ["host": "192.0.2.20", "code": "code-1", "verifier": "not-the-verifier", "fingerprint": .null]
        await #expect(throws: SetupError.self) { _ = try await plugin.authorize(SetupRequest(target: .account, state: wrong)) }
        let device = DiscoveredDevice(deviceID: "bulb-1", name: "Sofa Lamp")
        await #expect(throws: SetupError.self) { _ = try await plugin.authorize(SetupRequest(target: .device(device))) }
        #expect(try await host.discover(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name).accountAuthorized == false)
        await host.stop()
    }

    /// `excludeDevices` and `excludeScenes` show as left out by the settings; the devices need nothing to be set up.
    @Test func setUpShowsWhatTheExcludeListsLeaveOut() async throws {
        let host = try await environment.start(settings: [
            "hubs": [["host": "192.0.2.20", "token": FakeHub.token, "name": "Home"]], "excludeDevices": ["Hallway", "Kitchen Remote"], "excludeScenes": ["Movie night"],
        ])
        _ = try await accessory(host, sofaID)
        let devices = try await host.discover(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name).devices
        let hallway = try #require(devices.first { $0.deviceID == "bulb-2" })
        #expect(hallway.excludedBySettings && !hallway.isSetUp)
        #expect(devices.first { $0.deviceID == "styrbar-1" }?.excludedBySettings == true)
        let scene = try #require(devices.first { $0.deviceID == "scene-1" })
        #expect(scene.excludedBySettings && scene.kind == "scene")
        #expect(devices.first { $0.deviceID == "bulb-1" }?.isSetUp == true)
        await host.stop()
    }

    /// Devices Excluded in their Accessory Settings (a light, a group, the scenes) never become accessories.
    @Test func excludedDevicesStayOut() async throws {
        let host = try await environment.start(settings: [
            "hubs": [["host": "192.0.2.20", "token": FakeHub.token]],
            "_accessories": ["bulb-1": ["excluded": true], "styrbar-1": ["excluded": true], "scenes:192.0.2.20": ["excluded": true]],
        ])
        _ = try await accessory(host, plugID)
        _ = try await accessory(host, DirigeraPlugin.accessoryID(deviceID: "vallhorn-1"))
        let ids = Set(host.mainBridge.server.accessories.map(\.id))
        #expect(!ids.contains(sofaID) && !ids.contains(scenesID) && !ids.contains(DirigeraPlugin.accessoryID(deviceID: "styrbar-1")))
        let devices = try await host.discover(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name).devices
        #expect(devices.first { $0.deviceID == "bulb-1" }?.isSetUp == false)
        #expect(devices.first { $0.deviceID == "bulb-1" }?.excludedBySettings == false)
        await host.stop()
    }

    /// Each device and scene has its Device Kind, from the running instance too.
    @Test func devicesHaveTheirKinds() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, sofaID)
        let kinds = Dictionary(try await host.discover(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name).devices.map { ($0.deviceID, $0.kind) }, uniquingKeysWith: { first, _ in first })
        #expect(kinds["bulb-1"] == "light" && kinds["plug-1"] == "outlet" && kinds["door-1"] == "sensor" && kinds["vallhorn-1"] == "sensor")
        #expect(kinds["leak-1"] == "sensor" && kinds["blind-1"] == "blinds" && kinds["purifier-1"] == "airPurifier" && kinds["styrbar-1"] == "controller")
        #expect(kinds["scene-1"] == "scene")
        for (id, kind) in [("bulb-1", "light"), ("styrbar-1", "controller"), ("scene-1", "scene")] {
            #expect(await host.deviceKind(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name, deviceID: id) == kind)
        }
        await host.stop()
    }

    /// A scene Excluded in its Accessory Settings has no switch: its hub's scenes accessory, which has no other, goes.
    @Test func anExcludedSceneHasNoSwitch() async throws {
        let host = try await environment.start(settings: ["hubs": [["host": "192.0.2.20", "token": FakeHub.token]], "_accessories": ["scene-1": ["excluded": true]]])
        _ = try await accessory(host, sofaID)
        #expect(!host.mainBridge.server.accessories.contains { $0.id == scenesID })
        await host.stop()
    }

    /// The Homebridge-shaped lists move into `_accessories` by the hub's names (a part's name excludes its product), a
    /// scenes accessory Excluded as each of its scenes, and a hub's token into the vault, out of config.json.
    @Test func canonicalSettingsMovesTheListsAndTheToken() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let block = try JSONValue(any: [
            "platform": "Dirigera", "name": "IKEA DIRIGERA", "transitionMs": 0,
            "hubs": [["host": "192.0.2.20", "token": FakeHub.token, "name": "Home"]],
            "excludeDevices": ["Hallway", "styrbar-up", "Gone"], "excludeScenes": ["movie night"],
            "_accessories": ["scenes:192.0.2.20": ["excluded": true, "room": "Living Room"], "bulb-2": ["name": "Hall"]],
        ] as [String: Any])
        let canonical = await host.canonicalSettings(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name, block: block)
        #expect(canonical == (try JSONValue(any: [
            "platform": "Dirigera", "name": "IKEA DIRIGERA", "transitionMs": 0,
            "hubs": [["host": "192.0.2.20", "name": "Home"]], "excludeDevices": ["Gone"],
            "_accessories": [
                "scenes:192.0.2.20": ["room": "Living Room"], "bulb-2": ["name": "Hall", "excluded": true], "styrbar-1": ["excluded": true],
                "scene-1": ["excluded": true],
            ],
        ] as [String: Any])))
        let vault = CredentialVault(storage: environment.directory)
        let entry = try #require(try vault.names().first { $0.hasPrefix("plugin.") && $0.hasSuffix(".hubs.json") })
        #expect(try vault.entry(named: entry)?.fields["token"]?.contains(FakeHub.token) == true)
        // A token the vault does not have stays: nothing knows it but config.json.
        #expect(DirigeraPlugin.canonical(block, hubs: [:], vaultHas: [])["hubs"] == block["hubs"])
        await host.stop()
    }

    /// Asked for the canonical block (a dry run asks too), the plugin moves nothing: the token reaches the vault only once
    /// the block is written (`whenSettingsWritten`), the block answered as if it had.
    @Test func canonicalSettingsMovesTheTokenOnlyOnceWritten() async throws {
        let host = try await environment.start()
        _ = try await accessory(host, scenesID)
        let block = try JSONValue(any: ["platform": "Dirigera", "name": "IKEA DIRIGERA", "hubs": [["host": "192.0.2.20", "token": FakeHub.token]]] as [String: Any])
        let vault = CredentialVault(storage: environment.directory)
        func vaultHasToken() throws -> Bool {
            try vault.names().contains { $0.hasPrefix("plugin.") && $0.hasSuffix(".hubs.json") && (try? vault.entry(named: $0)?.fields["token"]?.contains(FakeHub.token)) == true }
        }
        let (canonical, whenWritten): (block: JSONValue, whenWritten: SettingsWrite.Effects) =
            await host.canonicalSettings(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name, block: block)
        #expect(canonical["hubs"]?.arrayValue?.first?["token"] == nil)
        #expect(try !vaultHasToken())
        try await whenWritten.run()
        #expect(try vaultHasToken())
        await host.stop()
    }

    /// The token pairing kept wins over one config.json still has. Read on a plugin made for Setup and never started: a
    /// running one would try the stale token on the hub, be refused and drop the token.
    @Test func theVaultsTokenWinsOverConfigJSONs() async throws {
        let host = try await environment.start(settings: [:])
        let block: JSONValue = ["platform": .string(DirigeraPlugin.platform), "name": .string(DirigeraPlugin.name), "hubs": [["host": "192.0.2.20", "token": "stale-token"]]]
        try await host.withSetupPlugin(platform: DirigeraPlugin.platform, name: DirigeraPlugin.name, block: block) { _, context in
            try context.secretFile("hubs.json", as: [String: DirigeraPlugin.StoredHub].self).save(["192.0.2.20": .init(token: FakeHub.token)])
        }
        await host.stop()
        let restarted = try await environment.start(settings: ["hubs": [["host": "192.0.2.20", "token": "stale-token"]]])
        #expect(await environment.plugin?.token(for: "192.0.2.20") == FakeHub.token)
        await restarted.stop()
    }
}
