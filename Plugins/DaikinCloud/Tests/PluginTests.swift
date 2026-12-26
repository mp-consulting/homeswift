import Foundation
import Homeswift
import HomeswiftNetwork
import HomeswiftNetworkTestSupport
import HomeswiftPlugin
import NIOConcurrencyHelpers
import Testing

@testable import HomeswiftDaikinCloud

/// The Onecta cloud in memory: the devices it lists, the writes it takes, the tokens it hands out.
final class FakeCloud: @unchecked Sendable {
    let devices: NIOLockedValueBox<[JSONValue]>
    let gets = NIOLockedValueBox(0)
    let writes = NIOLockedValueBox<[(path: String, body: JSONValue?)]>([])
    /// What the device list answers instead, once.
    let failure = NIOLockedValueBox<HTTPResponse?>(nil)
    let quota = NIOLockedValueBox<Int?>(nil)
    lazy var http = FakeHTTP { [unowned self] request, _ in try await self.answer(request) }

    init(devices: [JSONValue]) {
        self.devices = NIOLockedValueBox(devices)
    }

    func answer(_ request: HTTPRequest) async throws -> HTTPResponse {
        let url = request.url.absoluteString
        if url.hasPrefix("https://api.onecta.daikineurope.com/v1/gateway-devices") {
            if request.method == "GET" {
                gets.withLockedValue { $0 += 1 }
                if let failure = failure.withLockedValue({ value -> HTTPResponse? in defer { value = nil }; return value }) { return failure }
                var headers: [(name: String, value: String)] = []
                if let quota = quota.withLockedValue({ $0 }) { headers = [("x-ratelimit-remaining-day", String(quota)), ("x-ratelimit-limit-day", "200")] }
                return .json(.array(devices.withLockedValue { $0 }), headers: headers)
            }
            writes.withLockedValue { $0.append((request.url.path, request.bodyJSON)) }
            return .text("", status: 204)
        }
        if url.hasPrefix(DeveloperPortalOAuth.tokenEndpoint.absoluteString) {
            switch request.form["grant_type"] {
            case "authorization_code" where ["good-code", "mobile-code"].contains(request.form["code"] ?? ""):
                return .json(["access_token": "dev-access", "refresh_token": "dev-refresh", "token_type": "Bearer", "expires_in": 3600])
            case "authorization_code":
                return .json(["error": "invalid_grant", "error_description": "Bad code"], status: 400)
            case "refresh_token":
                return .json(["access_token": "refreshed", "token_type": "Bearer", "expires_in": 3600])
            default:
                return .text("", status: 400)
            }
        }
        if url.hasPrefix(DeveloperPortalOAuth.revokeEndpoint.absoluteString) { return .text("", status: 200) }
        if url.contains("/authorize/continue") { return HTTPResponse(status: 302, headers: [("location", "daikinunified://login?code=mobile-code")]) }
        if url.contains("/oidc/op/v1.0/") { return HTTPResponse(status: 302, headers: [("location", "https://id.daikin.eu/?context=ctx&mode=login")]) }
        if url.contains("accounts.webSdkBootstrap") { return .json([:], headers: [("set-cookie", "gig=1; Path=/")]) }
        if url.contains("accounts.login") {
            if request.form["password"] == "pending" { return .json(["errorCode": 206001, "errorMessage": "Account Pending Registration"]) }
            return request.form["password"] == "right" ? .json(["errorCode": 0, "sessionInfo": ["login_token": "lt"]]) : .json(["errorCode": 403042, "errorMessage": "Invalid LoginID"])
        }
        return .text("Unexpected \(url)", status: 500)
    }
}

/// A host with one DaikinCloud block whose plugin talks to the fake cloud.
final class DaikinEnvironment: @unchecked Sendable {
    let directory = temporaryDirectory()
    let cloud: FakeCloud
    let sockets: FakeSockets?
    let log = LogRecorder()
    private let plugins = NIOLockedValueBox<[DaikinCloudPlugin]>([])
    private let storageBox = NIOLockedValueBox<URL?>(nil)
    var timing = DaikinSession.Timing()
    var tokens: (AuthMode, TokenSet)?

    init(devices: [JSONValue] = [Fixture.json("dx4Airco"), Fixture.json("althermaHeatPump")], sockets: FakeSockets? = nil) {
        cloud = FakeCloud(devices: devices)
        self.sockets = sockets
    }

    var plugin: DaikinCloudPlugin? { plugins.withLockedValue { $0.last } }

    static let validToken = TokenSet(access_token: "token", refresh_token: "refresh", token_type: "Bearer", expires_in: 3600, expires_at: Date().timeIntervalSince1970 + 3600)

    func host(_ settings: [String: Any]) throws -> PluginHost {
        var registry = PluginRegistry()
        let cloud = cloud, sockets = sockets, timing = timing, tokens = tokens
        registry.register(platform: DaikinCloudPlugin.platform, name: DaikinCloudPlugin.name, webFiles: DaikinCloudPlugin.webFiles) { json, context in
            self.storageBox.withLockedValue { $0 = context.storageDirectory }; self.contextBox.withLockedValue { $0 = context }
            if let (mode, set) = tokens { try TokenFile.save(set, to: context.secretFile(mode.tokenFileName, as: JSONValue.self)) }
            var dependencies = DaikinCloudPlugin.Dependencies()
            dependencies.transport = { _ in cloud.http }
            dependencies.webSocket = sockets?.connect
            dependencies.addresses = { ["192.168.1.20", "10.0.0.2"] }
            dependencies.sessionTiming = timing
            dependencies.apiDependencies.sleep = { _ in }
            dependencies.logger = self.log.logger
            let plugin = DaikinCloudPlugin(configuration: try JSONDecoder().decode(DaikinCloudPlugin.Configuration.self, from: json), context: context, dependencies: dependencies)
            self.plugins.withLockedValue { $0.append(plugin) }
            return plugin
        }
        let block = try HomeswiftConfiguration.Platform(platform: DaikinCloudPlugin.platform, name: "Daikin Cloud", settings: settings)
        let options = PluginHost.Options(advertise: false, logger: log.logger) { _ in MemoryStorage() }
        return try PluginHost(configuration: HomeswiftConfiguration(bridge: .init(port: 0), platforms: [block]), registry: registry, storageDirectory: directory, options: options)
    }

    func start(_ settings: [String: Any]) async throws -> PluginHost {
        let host = try host(settings)
        try await host.start()
        await plugin?.settle()
        return host
    }

    func request(_ method: String, _ path: String, query: [String: String] = [:], body: JSONValue = .null) async throws -> PluginWebResponse {
        try await plugin!.handleWebRequest(PluginWebRequest(method: method, path: path, query: query, body: body, user: "admin"))
    }

    var storage: URL { storageBox.withLockedValue { $0! } }
    var context: PluginContext { contextBox.withLockedValue { $0! } }
    private let contextBox = NIOLockedValueBox<PluginContext?>(nil)

    /// The instance's token set in the vault, by the Homebridge file's name it is kept under.
    func tokenFile(named name: String) -> TokenLocation {
        contextBox.withLockedValue { $0! }.secretFile(name, as: JSONValue.self)
    }
}

var developerBlock: [String: Any] {
    [
        "authMode": "developer_portal", "clientId": "client", "clientSecret": "secret", "callbackServerExternalAddress": "127.0.0.1", "callbackServerPort": 8582,
    ]
}
let dx4ID = "DaikinCloud:ca043bde-8db6-488b-a69e-f43949a24020"

@Suite(.timeLimit(.minutes(1)))
struct PluginTests {
    @Test func waitsForCredentials() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(["authMode": "mobile_app"])
        defer { Task { await host.stop() } }
        #expect(host.mainBridge.server.accessories.count == 1)
        #expect(environment.log.contains("Mobile App mode expects the config keys \"daikinEmail\" and \"daikinPassword\"."))
        let status = try await environment.request("GET", "auth/status")
        #expect(status.json["authenticated"] == false)
        #expect(environment.cloud.gets.withLockedValue { $0 } == 0)
    }

    @Test func notAuthenticatedYet() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        #expect(host.mainBridge.server.accessories.count == 1)
        #expect(environment.log.contains("[Auth] Not authenticated."))
        #expect(environment.log.contains("--------------- End Daikin info for debugging reasons"))
    }

    @Test func putsTheDevicesInHomeKit() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        let host = try await environment.start(developerBlock.merging(["showPowerfulMode": true]) { $1 })
        defer { Task { await host.stop() } }
        let accessories = host.mainBridge.server.accessories.dropFirst()
        #expect(accessories.map(\.id) == [dx4ID, "DaikinCloud:10b029e7-484c-4519-b22e-c14be4b7a71c"])
        let dx4 = try #require(accessories.first)
        #expect(dx4.name == "Zolder")
        #expect(dx4.information[.manufacturer]?.value == "Daikin")
        #expect(dx4.information[.model]?.value == "BRP069C4x")
        #expect(dx4.information[.serialNumber]?.value == "0000000002410756")
        #expect(dx4.information[.firmwareRevision]?.value == "1.12.51")
        #expect(dx4.category == .airConditioner)
        #expect(dx4.service(.heaterCooler) != nil)
        #expect(dx4.service(.switch, subtype: "climateControl:powerful_mode") != nil)
        let altherma = try #require(accessories.last)
        #expect(altherma.name == "Altherma")
        #expect(altherma.service(.thermostat, subtype: "hot_water_tank") != nil)
        #expect(altherma.service(.switch, subtype: "domesticHotWaterTank:powerful_mode") != nil)
        #expect(environment.log.contains("[Platform] Device found with id: ca043bde-8db6-488b-a69e-f43949a24020"))
        #expect(environment.log.contains("[Platform]     capabilities: powerful, econo, streamer"))
        // A write from HomeKit reaches the cloud.
        try await dx4.service(.heaterCooler)?.characteristic(.active).write(0)
        #expect(environment.cloud.writes.withLockedValue { $0.map(\.path) } == ["/v1/gateway-devices/ca043bde-8db6-488b-a69e-f43949a24020/management-points/climateControl/characteristics/onOffMode"])
        #expect(environment.cloud.writes.withLockedValue { $0.last?.body } == ["value": "off"])
        // The page lists them from the instance, without a call.
        let gets = environment.cloud.gets.withLockedValue { $0 }
        let list = try await environment.request("GET", "devices/list", query: ["mode": "developer_portal"])
        #expect(list.json["success"] == true)
        #expect(list.json["cached"] == true)
        #expect(list.json["devices"]?[0]?["name"] == "Zolder")
        #expect(list.json["devices"]?[0]?["model"] == "BRP069C4x")
        #expect(list.json["devices"]?[0]?["roomTemp"] == "25°C")
        #expect(list.json["devices"]?[0]?["features"] == ["Power", "Temperature", "Mode", "Fan", "Sensors"])
        #expect(list.json["devices"]?[1]?["type"] == "Hot Water Tank" || list.json["devices"]?[1]?["type"] == "Climate Control")
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets)
        // Refresh asks the cloud, then the next five minutes reuse it.
        _ = try await environment.request("GET", "devices/list", query: ["mode": "developer_portal", "refresh": "1"])
        let cached = try await environment.request("GET", "devices/list", query: ["mode": "developer_portal"])
        #expect(cached.json["cached"] == true)
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets + 1)
        let status = try await environment.request("GET", "auth/status")
        #expect(status.json["authenticated"] == true)
        #expect(status.json["authMode"] == "developer_portal")
        #expect(status.json["session"]?["running"] == true)
        #expect(status.json["session"]?["devices"] == 2)
    }

    @Test func excludedDevicesLeave() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        let first = try await environment.start(developerBlock)
        #expect(first.mainBridge.server.accessories.count == 3)
        await first.stop()
        let second = try await environment.start(developerBlock.merging(["excludedDevicesByDeviceId": ["ca043bde-8db6-488b-a69e-f43949a24020"]]) { $1 })
        defer { Task { await second.stop() } }
        #expect(await eventually { second.mainBridge.server.accessories.count == 2 })
        #expect(!second.mainBridge.server.accessories.contains { $0.id == dx4ID })
        #expect(environment.log.contains("is excluded, don't add accessory"))
    }

    /// A device Excluded in its Accessory Settings leaves too; its own feature switch shows on its accessory alone.
    @Test func accessorySettingsExcludeAndTuneDevices() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        let host = try await environment.start(developerBlock.merging([
            "_accessories": ["10b029e7-484c-4519-b22e-c14be4b7a71c": ["excluded": true], "ca043bde-8db6-488b-a69e-f43949a24020": ["showEconoMode": true]],
        ]) { $1 })
        defer { Task { await host.stop() } }
        #expect(await eventually { host.mainBridge.server.accessories.map(\.id) == ["bridge", dx4ID] })
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        #expect(dx4.services.contains { $0.subtype?.hasSuffix(":econo_mode") == true })
        #expect(!dx4.services.contains { $0.subtype?.hasSuffix(":powerful_mode") == true })
        // Device Kinds: an air conditioner, an Altherma with its tank.
        let devices = try await host.discover(platform: DaikinCloudPlugin.platform, name: "Daikin Cloud").devices
        #expect(devices.first { $0.deviceID == "ca043bde-8db6-488b-a69e-f43949a24020" }?.kind == "climateControl")
        let altherma = try #require(devices.first { $0.deviceID == "10b029e7-484c-4519-b22e-c14be4b7a71c" })
        #expect(altherma.kind == "domesticHotWaterTank" && !altherma.excludedBySettings && altherma.isExcluded)
        #expect(await host.deviceKind(platform: DaikinCloudPlugin.platform, name: "Daikin Cloud", deviceID: "ca043bde-8db6-488b-a69e-f43949a24020") == "climateControl")
        let list = try await environment.request("GET", "devices/list")
        #expect(list.json["devices"]?.arrayValue?.first { $0["id"] == "10b029e7-484c-4519-b22e-c14be4b7a71c" }?["excluded"] == true)
    }

    /// The running instance moves a Homebridge block's credentials into the vault and out of the block, and a plugin with
    /// them only in the vault signs in with them.
    @Test func canonicalSettingsMoveTheCredentialsIntoTheVault() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        let first = try await environment.start(developerBlock)
        var block = try JSONValue(any: developerBlock).objectValue ?? [:]
        block["platform"] = "DaikinCloud"
        block["name"] = "Daikin Cloud"
        // Nothing moves until the block is written (a dry run asks for it too); the block is answered as if it had.
        let (canonical, whenWritten): (block: JSONValue, whenWritten: SettingsWrite.Effects) =
            await first.canonicalSettings(platform: DaikinCloudPlugin.platform, name: "Daikin Cloud", block: .object(block))
        #expect(canonical["clientId"] == nil && canonical["clientSecret"] == nil && canonical["callbackServerExternalAddress"] == "127.0.0.1")
        #expect(environment.context.credentials() == nil)
        try await whenWritten.run()
        #expect(environment.context.credentials() == ["clientId": "client", "clientSecret": "secret"])
        await first.stop()
        let second = try await environment.start(developerBlock.filter { $0.key != "clientId" && $0.key != "clientSecret" })
        defer { Task { await second.stop() } }
        #expect(await eventually { second.mainBridge.server.accessories.count == 3 })
    }

    @Test func invalidGrantRemovesTheTokenFile() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, TokenSet(access_token: "old", refresh_token: "dead", token_type: "Bearer", expires_at: 1))
        environment.cloud.http.set { request, _ in
            request.url.absoluteString.hasPrefix(DeveloperPortalOAuth.tokenEndpoint.absoluteString)
                ? .json(["error": "invalid_grant", "error_description": "expired"], status: 400) : .json([])
        }
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        #expect(environment.log.contains("TokenSet is invalid, removing it"))
        #expect(TokenFile.load(environment.tokenFile(named: ".daikin-controller-cloud-tokenset")) == nil)
        #expect(host.mainBridge.server.accessories.count == 1)
        // It waits for a sign-in on the page: trying again cannot help.
        #expect(!environment.log.contains("retrying in"))
    }

    // MARK: Starting again

    /// The cloud unreachable at boot: discovery is tried again, and the devices come.
    @Test func discoveryIsTriedAgainAfterAFailure() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.discoveryRetry = .milliseconds(20)
        environment.cloud.failure.withLockedValue { $0 = .text("boom", status: 500) }
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        #expect(environment.log.contains("Failed to get cloud devices from Daikin Cloud: Unexpected API error (500): boom"))
        #expect(environment.log.contains("[API Syncing] Device discovery failed, retrying in"))
        #expect(await eventually { host.mainBridge.server.accessories.count == 3 })
        #expect(environment.log.contains("[API Syncing] Device discovery succeeded after a retry"))
    }

    @Test func anAccountWithoutDevicesIsNotTriedAgain() async throws {
        let environment = DaikinEnvironment(devices: [])
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.discoveryRetry = .milliseconds(10)
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        #expect(environment.log.contains("No devices found in the Daikin Cloud account"))
        // Nothing is meant to happen: give a retry the time it would take.
        try await Task.sleep(for: .milliseconds(100))
        #expect(environment.cloud.gets.withLockedValue { $0 } == 1)
        #expect(!environment.log.contains("retrying in"))
    }

    @Test func refusedCredentialsAreNotTriedAgain() async throws {
        let environment = DaikinEnvironment()
        environment.timing.discoveryRetry = .milliseconds(10)
        let host = try await environment.start(["authMode": "mobile_app", "daikinEmail": "me@example.com", "daikinPassword": "wrong"])
        defer { Task { await host.stop() } }
        #expect(environment.log.contains("[Auth] Daikin rejected the configured email or password."))
        try await Task.sleep(for: .milliseconds(100))
        #expect(environment.cloud.http.all.filter { $0.url.absoluteString.contains("accounts.login") }.count == 1)
        #expect(!environment.log.contains("retrying in"))
    }

    /// A registration Daikin keeps pending needs the Onecta app: the start does not send the password again.
    @Test func aPendingRegistrationIsNotTriedAgain() async throws {
        let environment = DaikinEnvironment()
        environment.timing.discoveryRetry = .milliseconds(10)
        let host = try await environment.start(["authMode": "mobile_app", "daikinEmail": "me@example.com", "daikinPassword": "pending"])
        defer { Task { await host.stop() } }
        #expect(environment.log.contains(
            "[Auth] Authentication failed: Login failed (206001): Daikin reports that the registration of this account is still pending and Homeswift could "
                + "not complete it. Finish the registration in the Daikin Onecta app (sign in and accept the terms), then restart Homeswift."))
        #expect(!environment.log.contains("Daikin rejected the configured email or password"))
        try await Task.sleep(for: .milliseconds(100))
        #expect(environment.cloud.http.all.filter { $0.url.absoluteString.contains("accounts.login") }.count == 1)
        #expect(!environment.log.contains("retrying in"))
    }

    @Test func aFailedLoginAtTheStartIsTriedAgain() async throws {
        let environment = DaikinEnvironment()
        environment.timing.discoveryRetry = .milliseconds(20)
        let cloud = environment.cloud
        let logins = NIOLockedValueBox(0)
        environment.cloud.http.set { request, _ in
            if request.url.absoluteString.contains("accounts.login"), logins.withLockedValue({ value -> Int in value += 1; return value }) == 1 {
                return .text("<html>busy</html>", status: 503)
            }
            return try await cloud.answer(request)
        }
        let host = try await environment.start(["authMode": "mobile_app", "daikinEmail": "me@example.com", "daikinPassword": "right"])
        defer { Task { await host.stop() } }
        #expect(environment.log.contains("[Auth] Authentication failed:"))
        #expect(await eventually { host.mainBridge.server.accessories.count == 3 })
        #expect(logins.withLockedValue { $0 } == 2)
    }

    /// A refresh token Daikin no longer takes, in Mobile App mode: the plugin logs in again with the configured
    /// credentials instead of asking for a sign-in.
    @Test func mobileAppLogsInAgainWhenTheRefreshTokenIsRefused() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.mobileApp, TokenSet(access_token: "old", refresh_token: "dead", token_type: "Bearer", expires_at: 1))
        let cloud = environment.cloud
        environment.cloud.http.set { request, _ in
            request.form["grant_type"] == "refresh_token" ? .json(["error": "invalid_grant", "error_description": "expired"], status: 400) : try await cloud.answer(request)
        }
        let host = try await environment.start(["authMode": "mobile_app", "daikinEmail": "me@example.com", "daikinPassword": "right"])
        defer { Task { await host.stop() } }
        #expect(host.mainBridge.server.accessories.count == 3)
        #expect(environment.log.contains("Refresh token rejected (invalid_grant), logging in again with the configured credentials..."))
        #expect(!environment.log.contains("TokenSet is invalid"))
        #expect(TokenFile.load(environment.tokenFile(named: ".daikin-mobile-tokenset"))?.access_token == "dev-access")
    }

    /// Seen live: once the saved token had expired, the page's connection test sent it as it was and failed. It goes
    /// through the running instance's token client, which refreshes first.
    @Test func theConnectionTestRefreshesAnExpiredToken() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, TokenSet(access_token: "old", refresh_token: "r", token_type: "Bearer", expires_at: 1))
        let cloud = environment.cloud
        environment.cloud.http.set { request, _ in
            let url = request.url.absoluteString
            if url.hasPrefix(DeveloperPortalOAuth.tokenEndpoint.absoluteString) {
                return .json(["access_token": "refreshed", "token_type": "Bearer", "expires_in": 3600])
            }
            if request.header("Authorization") == "Bearer old" { return .json(["message": "Unauthorized"], status: 401) }
            return try await cloud.answer(request)
        }
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        #expect(await eventually { host.mainBridge.server.accessories.count > 1 })
        // The file says expired, as it does on disk until the instance's next call refreshes it.
        try TokenFile.save(TokenSet(access_token: "old", refresh_token: "r", token_type: "Bearer", expires_at: 1),
                       to: environment.tokenFile(named: ".daikin-controller-cloud-tokenset"))
        let test = try await environment.request("POST", "auth/test")
        #expect(test.json["success"] == true)
    }

    @Test func mobileAppLogsInByItself() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(["authMode": "mobile_app", "daikinEmail": "me@example.com", "daikinPassword": "right"])
        defer { Task { await host.stop() } }
        #expect(environment.log.contains("[Auth] Authentication successful!"))
        #expect(host.mainBridge.server.accessories.count == 3)
        #expect(TokenFile.load(environment.tokenFile(named: ".daikin-mobile-tokenset"))?.access_token == "dev-access")
        // Without a WebSocket client, it polls.
        #expect(environment.log.contains("[WebSocket] No WebSocket client: polling only"))
    }

    @Test func recordsTheQuota() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.rateLimitWriteInterval = .milliseconds(10)
        environment.cloud.quota.withLockedValue { $0 = 10 }
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        #expect(await eventually { environment.log.contains("Rate limit almost reached, you only have 10 calls left today") })
        let file = environment.storage.appendingPathComponent(".daikin-rate-limit.json")
        #expect(await eventually { FileManager.default.fileExists(atPath: file.path) })
        let saved = try JSONValue(data: Data(contentsOf: file))
        #expect(saved["remainingDay"] == 10)
        #expect(saved["limitDay"] == 200)
        #expect(saved["mode"] == "developer_portal")
        let answer = try await environment.request("GET", "rate-limit")
        #expect(answer.json["success"] == true)
        #expect(answer.json["rateLimit"] == ["limitDay": 200, "remainingDay": 10])
        #expect(answer.json["mode"] == "developer_portal")
        #expect(answer.json["ageMs"]?.doubleValue != nil)
        // A low quota stretches polling to an hour.
        #expect(await environment.plugin!.session!.currentPollInterval == .seconds(3600))
    }

    @Test func pollsAndBacksOff() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.pollInterval = .milliseconds(80)
        environment.timing.forceUpdateDelay = .milliseconds(40)
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let session = try #require(await environment.plugin?.session)
        let start = environment.cloud.gets.withLockedValue { $0 }
        #expect(await eventually { environment.cloud.gets.withLockedValue { $0 } >= start + 2 })
        // A change made in the Onecta app reaches HomeKit on the next poll.
        environment.cloud.devices.withLockedValue { devices in
            devices[0] = Fixture.json("dx4Airco", managementPoint: "climateControl") { $0["onOffMode"] = ["value": "off"] }
        }
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        #expect(await eventually { dx4.service(.heaterCooler)?.characteristic(.active).value == 0 })
        // Failures back off.
        environment.cloud.failure.withLockedValue { $0 = .text("Gateway", status: 502) }
        #expect(await eventually { await session.consecutiveFailures == 1 })
        #expect(await session.currentPollInterval == .milliseconds(160))
        #expect(await eventually { await session.consecutiveFailures == 0 })
        #expect(environment.log.contains("[API Syncing] Failed to update devices data: Bad Gateway (502)"))
        #expect(DaikinSession.pollInterval(configured: .seconds(900), webSocketConnected: false, consecutiveFailures: 10, remainingDay: nil) == .seconds(3600))
        #expect(DaikinSession.pollInterval(configured: .seconds(900), webSocketConnected: true, consecutiveFailures: 0, remainingDay: nil) == .seconds(3600))
        #expect(DaikinSession.pollInterval(configured: .seconds(7200), webSocketConnected: true, consecutiveFailures: 0, remainingDay: nil) == .seconds(7200))
        #expect(DaikinSession.pollInterval(configured: .seconds(900), webSocketConnected: false, consecutiveFailures: 1, remainingDay: nil) == .seconds(1800))
        #expect(DaikinSession.pollInterval(configured: .seconds(900), webSocketConnected: false, consecutiveFailures: 0, remainingDay: 0) == .seconds(3600))
        #expect(DaikinSession.pollInterval(configured: .seconds(900), webSocketConnected: false, consecutiveFailures: 0, remainingDay: 500) == .seconds(900))
    }

    @Test func aWriteForcesOneDebouncedPoll() async throws {
        let environment = DaikinEnvironment()
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.pollInterval = .seconds(3600)
        // The delay on a clock only the test moves: the two writes fall in one delay however busy the machine is (on the
        // real clock, a stalled runner made two polls).
        let clock = ManualClock()
        environment.timing.forceUpdateDelay = .milliseconds(150)
        environment.timing.clock = clock.timerClock
        // The fake cloud does not show writes back: no read after a hold.
        environment.timing.writeHold = .zero
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        let before = environment.cloud.gets.withLockedValue { $0 }
        try await dx4.service(.heaterCooler)?.characteristic(.active).write(0)
        try await dx4.service(.heaterCooler)?.characteristic(.targetHeaterCoolerState).write(2)
        // Each write's update is set from an event, after the write: the second's cancelled the first's, one waits, and
        // nothing was read yet.
        #expect(await eventually { clock.sleepsBegun == 2 && clock.sleepers == 1 })
        #expect(environment.cloud.gets.withLockedValue { $0 } == before)
        clock.advance(by: .milliseconds(149))
        #expect(clock.sleepers == 1)
        clock.advance(by: .milliseconds(1))
        #expect(await eventually { environment.cloud.gets.withLockedValue { $0 } == before + 1 })
        // Nothing else waits for the clock: no second poll comes.
        #expect(clock.sleepers == 0)
    }

    /// A unit the last poll saw offline is read again before a write is refused: pushes never bring it back online, and
    /// polls are an hour apart while the WebSocket is up.
    @Test func aWriteToAUnitSeenOfflineChecksItAgain() async throws {
        let offline = Fixture.json("dx4Airco").replacing("isCloudConnectionUp", with: ["value": false])
        let environment = DaikinEnvironment(devices: [offline])
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.pollInterval = .seconds(3600)
        environment.timing.forceUpdateDelay = .seconds(3600)
        environment.timing.offlineRecheck = .zero
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        let gets = environment.cloud.gets.withLockedValue { $0 }
        // Back online in the cloud since the poll: the write reads the devices once and goes through.
        environment.cloud.devices.withLockedValue { $0 = [Fixture.json("dx4Airco")] }
        try await dx4.service(.heaterCooler)?.characteristic(.active).write(0)
        #expect(await eventually { environment.cloud.writes.withLockedValue { $0.count } == 1 })
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets + 1)
        #expect(environment.log.contains("A write to a unit last seen offline"))
    }

    /// A read right after a write that still shows the old value (Onecta lags, more so for a unit back online) leaves
    /// the write in HomeKit; a read once the hold is over tells whether the unit took it.
    @Test func aStaleReadAfterAWriteDoesNotUndoIt() async throws {
        let off: (inout [String: JSONValue]) -> Void = { $0["onOffMode"] = ["value": "off"] }
        let offline = Fixture.json("dx4Airco", managementPoint: "climateControl", off).replacing("isCloudConnectionUp", with: ["value": false])
        let environment = DaikinEnvironment(devices: [offline])
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.pollInterval = .seconds(3600)
        environment.timing.forceUpdateDelay = .seconds(3600)
        environment.timing.offlineRecheck = .zero
        environment.timing.writeHold = .seconds(90)
        let now = NIOLockedValueBox(Date())
        environment.timing.now = { now.withLockedValue { $0 } }
        let clock = ManualClock()
        environment.timing.clock = clock.timerClock
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let session = try #require(await environment.plugin?.session)
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        let active = try #require(dx4.service(.heaterCooler)?.characteristic(.active))
        #expect(active.value == 0)

        // Back online, still off: the scene turns it on (a second on, so the start's read is behind).
        now.withLockedValue { $0 += 1 }
        environment.cloud.devices.withLockedValue { $0 = [Fixture.json("dx4Airco", managementPoint: "climateControl", off)] }
        try await active.write(1)
        #expect(environment.cloud.writes.withLockedValue { $0.contains { $0.path.hasSuffix("/onOffMode") && $0.body?["value"] == "on" } })
        #expect(active.value == 1)

        // Half a minute on, a read still says off: the write stands, and a read is set for when the hold is over.
        now.withLockedValue { $0 += 27 }
        await session.pollNow()
        #expect(active.value == 1)
        let gets = environment.cloud.gets.withLockedValue { $0 }
        // Two wait on the clock: the forced update the write set (an hour) and the read after the hold.
        #expect(await eventually { clock.sleepers == 2 })

        // The hold over, the cloud still says off: the unit did not take it, HomeKit shows off and the log says so.
        now.withLockedValue { $0 += 64 }
        clock.advance(by: .seconds(64))
        #expect(await eventually { environment.cloud.gets.withLockedValue { $0 } == gets + 1 })
        #expect(await eventually { active.value == 0 })
        #expect(environment.log.contains("The unit did not take a change: onOffMode is still not \"on\" after 90 seconds"))
    }

    /// A read that shows the write ends the hold: a later change made elsewhere is shown at once.
    @Test func aReadShowingTheWriteEndsTheHold() async throws {
        let environment = DaikinEnvironment(devices: [Fixture.json("dx4Airco")])
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.pollInterval = .seconds(3600)
        environment.timing.forceUpdateDelay = .seconds(3600)
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let session = try #require(await environment.plugin?.session)
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        let active = try #require(dx4.service(.heaterCooler)?.characteristic(.active))
        try await active.write(0)
        environment.cloud.devices.withLockedValue { $0 = [Fixture.json("dx4Airco", managementPoint: "climateControl") { $0["onOffMode"] = ["value": "off"] }] }
        await session.pollNow()
        #expect(active.value == 0)
        // Turned on in the Onecta app.
        environment.cloud.devices.withLockedValue { $0 = [Fixture.json("dx4Airco")] }
        await session.pollNow()
        #expect(active.value == 1)
    }

    /// Still offline: the write is refused, and a write soon after does not read the devices again, even when that read
    /// failed; with little quota left, the next poll is left to tell.
    @Test func aUnitStillOfflineIsReadAgainAtMostOncePerInterval() async throws {
        let offline = Fixture.json("dx4Airco").replacing("isCloudConnectionUp", with: ["value": false])
        let environment = DaikinEnvironment(devices: [offline])
        environment.tokens = (.developerPortal, DaikinEnvironment.validToken)
        environment.timing.pollInterval = .seconds(3600)
        environment.timing.forceUpdateDelay = .seconds(3600)
        let now = NIOLockedValueBox(Date())
        environment.timing.now = { now.withLockedValue { $0 } }
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let session = try #require(await environment.plugin?.session)
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        let active = try #require(dx4.service(.heaterCooler)?.characteristic(.active))
        let gets = environment.cloud.gets.withLockedValue { $0 }
        let refusal = "write failed: Device ca043bde-8db6-488b-a69e-f43949a24020 is offline"
        @Sendable func refusals() -> Int { environment.log.messages.filter { $0.contains(refusal) }.count }

        // The start's read is recent: refused without reading again.
        try? await active.write(0)
        #expect(await eventually { refusals() == 1 })
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets)

        // A minute on, a write reads again, which fails; a write right after does not read again.
        now.withLockedValue { $0 += 61 }
        environment.cloud.failure.withLockedValue { $0 = .text("", status: 503) }
        try? await active.write(0)
        #expect(await eventually { refusals() == 2 })
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets + 1)
        try? await active.write(0)
        #expect(await eventually { refusals() == 3 })
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets + 1)

        // A minute on, a read says little quota is left; from then on, no read, even a minute on.
        environment.cloud.quota.withLockedValue { $0 = 10 }
        now.withLockedValue { $0 += 61 }
        try? await active.write(0)
        #expect(await eventually { refusals() == 4 })
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets + 2)
        #expect(await eventually { await session.remainingDay == 10 })
        now.withLockedValue { $0 += 61 }
        try? await active.write(0)
        #expect(await eventually { refusals() == 5 })
        #expect(environment.cloud.gets.withLockedValue { $0 } == gets + 2)
        #expect(environment.cloud.writes.withLockedValue { $0.isEmpty })
    }

    @Test func webSocketPushesAndStretchesPolling() async throws {
        let sockets = FakeSockets()
        let environment = DaikinEnvironment(sockets: sockets)
        environment.tokens = (.mobileApp, DaikinEnvironment.validToken)
        environment.timing.pollInterval = .milliseconds(100)
        environment.timing.webSocketSafetyPoll = .seconds(3600)
        environment.timing.reconnectCatchUp = .milliseconds(200)
        let host = try await environment.start(["authMode": "mobile_app", "daikinEmail": "me@example.com", "daikinPassword": "right"])
        defer { Task { await host.stop() } }
        let session = try #require(await environment.plugin?.session)
        #expect(await eventually { await session.webSocketConnected })
        #expect(await session.currentPollInterval == .seconds(3600))
        let socket = try #require(sockets.last)
        socket.receive(text: #"{"event":"gateway:managementpoint:characteristic","embeddedId":"climateControl","gatewayDeviceId":"ca043bde-8db6-488b-a69e-f43949a24020","data":{"name":"onOffMode","value":"off"}}"#)
        let dx4 = try #require(host.mainBridge.server.accessories.first { $0.id == dx4ID })
        #expect(await eventually { dx4.service(.heaterCooler)?.characteristic(.active).value == 0 })
        // While pushes flow, a write does not poll.
        let gets = environment.cloud.gets.withLockedValue { $0 }
        try await dx4.service(.heaterCooler)?.characteristic(.active).write(1)
        #expect(await eventually { environment.log.contains("WebSocket connected, skipping forced update") })
        // A drop goes back to the configured interval, and the reconnection catches up.
        socket.drop()
        #expect(await eventually { sockets.count == 2 })
        #expect(await eventually { environment.cloud.gets.withLockedValue { $0 } > gets })
        #expect(environment.log.contains("[WebSocket] Connected - receiving real-time updates"))
    }

    /// A group frame names no device: the devices are fetched, even with the WebSocket connected.
    @Test func aGroupUpdateFetchesTheDevices() async throws {
        let sockets = FakeSockets()
        let environment = DaikinEnvironment(sockets: sockets)
        environment.tokens = (.mobileApp, DaikinEnvironment.validToken)
        environment.timing.forceUpdateDelay = .milliseconds(20)
        let host = try await environment.start(["authMode": "mobile_app", "daikinEmail": "me@example.com", "daikinPassword": "right"])
        defer { Task { await host.stop() } }
        let session = try #require(await environment.plugin?.session)
        #expect(await eventually { await session.webSocketConnected })
        let gets = environment.cloud.gets.withLockedValue { $0 }
        let socket = try #require(sockets.last)
        socket.receive(text: #"{"event":"group:characteristic","groupId":"g","siteId":"s","data":{"name":"onOffMode","value":"off"}}"#)
        #expect(await eventually { environment.cloud.gets.withLockedValue { $0 } == gets + 1 })
        #expect(environment.log.contains("[WebSocket] Group update: g - onOffMode, refreshing devices"))
    }

    // MARK: The page

    @Test func pageRoutes() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        #expect(try await environment.request("GET", "rate-limit").json["noData"] == true)
        #expect(try await environment.request("POST", "auth/test").json["message"] == "Not authenticated. Please authenticate first.")
        #expect(try await environment.request("GET", "devices/list").json["message"] == "Not authenticated. Please authenticate first.")
        #expect(try await environment.request("POST", "auth/revoke", body: [:]).json["message"] == "No tokens to revoke")
        #expect(try await environment.request("GET", "nope").status == 404)
        // Signing in is Setup's: the page has no route for it.
        for (method, path) in [("POST", "auth/start"), ("POST", "auth/callback"), ("GET", "auth/poll"), ("POST", "auth/stop-server"), ("POST", "auth/mobile-test"),
                               ("POST", "config/validate"), ("GET", "server/info")] {
            #expect(try await environment.request(method, path, body: [:]).status == 404)
        }
    }

    /// The Developer Portal login Setup starts needs the client, and refuses a loopback bind for a LAN address.
    @Test func startingTheDeveloperPortalLogin() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        await #expect(throws: DaikinError("Client ID and Client Secret are required")) { _ = try await plugin.startAuthorization(["clientId": "a"]) }
        do {
            _ = try await plugin.startAuthorization([
                "clientId": "a", "clientSecret": "b", "callbackServerExternalAddress": "192.168.1.20", "oidcCallbackServerBindAddr": "127.0.0.1",
            ])
            Issue.record("expected the loopback bind to be refused")
        } catch {
            #expect("\(error)".contains("Daikin's redirect could never reach it"))
        }
    }

    /// Setup's client prompt says the redirect URI to register; an address it is given is checked as the block's is.
    @Test func setupAsksForTheClientWithItsRedirectURI() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(["authMode": "developer_portal"])
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        guard case .ask(let prompt, _) = try await plugin.authorize(SetupRequest(target: .account, answers: ["authMode": "developer_portal"])) else {
            Issue.record("expected the client"); return
        }
        #expect(prompt.fields.map(\.key) == ["clientId", "clientSecret", "callbackServerExternalAddress", "callbackServerPort"])
        #expect(prompt.values["redirectURI"] == "https://192.168.1.20:8582")
        await #expect(throws: SetupError("Callback address cannot be localhost. Use your external IP or domain.")) {
            _ = try await plugin.authorize(SetupRequest(target: .account, answers: [
                "authMode": "developer_portal", "clientId": "client", "clientSecret": "secret", "callbackServerExternalAddress": "localhost",
            ]))
        }
        await #expect(throws: SetupError("Invalid port number: 99999. Must be between 1 and 65535.")) {
            _ = try await plugin.authorize(SetupRequest(target: .account, answers: [
                "authMode": "developer_portal", "clientId": "client", "clientSecret": "secret", "callbackServerPort": "99999",
            ]))
        }
    }

    /// The Onecta app's login through Setup: a wrong password is Daikin's refusal; the right one keeps the token, with the
    /// app's polling since the block was on the Developer Portal; the page's status, test and sign-out follow.
    @Test func mobileLoginThroughSetup() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        await #expect(throws: SetupError("Login failed (403042): Invalid LoginID")) {
            _ = try await plugin.authorize(SetupRequest(target: .account, answers: ["authMode": "mobile_app", "email": "me@example.com", "password": "wrong"]))
        }
        // A pending registration says what to do, and that the next step here is another try.
        await #expect(throws: SetupError(
            "Login failed (206001): Daikin reports that the registration of this account is still pending and Homeswift could not complete it. "
                + "Finish the registration in the Daikin Onecta app (sign in and accept the terms), then try again.")) {
            _ = try await plugin.authorize(SetupRequest(target: .account, answers: ["authMode": "mobile_app", "email": "me@example.com", "password": "pending"]))
        }
        guard case .done(let outcome) = try await plugin.authorize(SetupRequest(target: .account, answers: [
            "authMode": "mobile_app", "email": "me@example.com", "password": "right",
        ])) else { Issue.record("expected done"); return }
        // The login goes to the vault; the block's keys for it go.
        #expect(outcome.credentials == ["email": "me@example.com", "password": "right"])
        #expect(outcome.settings["authMode"] == "mobile_app" && outcome.settings["daikinEmail"] == .null && outcome.settings["daikinPassword"] == .null)
        #expect(outcome.settings["updateIntervalInMinutes"] == 5 && outcome.settings["enableWebSocket"] == true)
        let status = try await environment.request("GET", "auth/status")
        #expect(status.json["authMode"] == "mobile_app")
        #expect(status.json["isExpired"] == false)
        let test = try await environment.request("POST", "auth/test")
        #expect(test.json["message"] == "Connection successful! Found 2 device(s).")
        // Revoking deletes both token files.
        #expect(try await environment.request("POST", "auth/revoke", body: [:]).json["success"] == true)
        #expect(TokenFile.load(environment.tokenFile(named: ".daikin-mobile-tokenset")) == nil)
        #expect(try await environment.request("GET", "auth/status").json["authenticated"] == false)
    }

    @Test func developerPortalLoginThroughTheCallbackServer() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        let port = try await freePort()
        let started = try await plugin.startAuthorization([
            "clientId": "client", "clientSecret": "secret", "callbackServerExternalAddress": "127.0.0.1", "callbackServerPort": .string(String(port)),
            "oidcCallbackServerBindAddr": "127.0.0.1",
        ])
        #expect(started["callbackServerRunning"] == true)
        #expect(started["redirectUri"] == .string("https://127.0.0.1:\(port)"))
        let authURL = try #require(started["authUrl"]?.stringValue)
        let state = try #require(URLQuery.parameter("state", in: authURL))
        #expect(URLQuery.parameter("client_id", in: authURL) == "client")
        #expect(await plugin.pollAuthorization()["pending"] == true)

        let browser = HTTPClient(tls: .any)
        // Not our state: refused, and the login carries on.
        let stranger = try await browser.send(HTTPRequest(url: URL(string: "https://127.0.0.1:\(port)/?code=x&state=other")!))
        #expect(stranger.status == 400)
        #expect(await plugin.pollAuthorization()["pending"] == true)
        // Daikin's redirect.
        let redirect = try await browser.send(HTTPRequest(url: URL(string: "https://127.0.0.1:\(port)/?code=good-code&state=\(state)")!))
        #expect(redirect.status == 200)
        #expect(redirect.text.contains("Authentication successful!"))
        #expect(await plugin.pollAuthorization()["success"] == true)
        #expect(TokenFile.load(environment.tokenFile(named: ".daikin-controller-cloud-tokenset"))?.access_token == "dev-access")
        // The instance connects without a restart.
        #expect(await eventually { host.mainBridge.server.accessories.count == 3 })
    }

    @Test func pastedCallbackURL() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        await #expect(throws: DaikinError("No pending authorization. Please start the auth flow again.")) {
            _ = try await plugin.completeAuthorization(["callbackUrl": "https://127.0.0.1:8582/?code=good-code&state=s"])
        }
        let port = try await freePort()
        let started = try await plugin.startAuthorization([
            "clientId": "client", "clientSecret": "secret", "callbackServerExternalAddress": "127.0.0.1", "callbackServerPort": .number(Double(port)),
        ])
        let state = try #require(URLQuery.parameter("state", in: started["authUrl"]?.stringValue ?? ""))
        await #expect(throws: DaikinError("Invalid or missing state parameter. Please paste the full callback URL or start again.")) {
            _ = try await plugin.completeAuthorization(["callbackUrl": .string("https://127.0.0.1:\(port)/?code=good-code&state=wrong")])
        }
        await #expect(throws: DaikinError("Token exchange failed: Authorization code exchange failed: invalid_grant - Bad code (HTTP 400)")) {
            _ = try await plugin.completeAuthorization(["callbackUrl": .string("https://127.0.0.1:\(port)/?code=bad&state=\(state)")])
        }
        let done = try await plugin.completeAuthorization(["callbackUrl": .string("https://127.0.0.1:\(port)/?code=good-code&state=\(state)")])
        #expect(done["success"] == true)
    }

    /// Setup: the Developer Portal login is a Browser Redirect whose page and paste field come with a wait; the callback
    /// server's catch ends it on the next retry, with the tokens where the plugin keeps them.
    @Test func setsUpTheDeveloperPortalLoginThroughSetup() async throws {
        let environment = DaikinEnvironment()
        let port = try await freePort()
        var block = developerBlock
        block["callbackServerPort"] = port
        block["oidcCallbackServerBindAddr"] = "127.0.0.1"
        let host = try await environment.start(block)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        // How to sign in first, the block's picked; the client is the block's, so Daikin's page comes next.
        guard case .ask(let method, _) = try await plugin.authorize(SetupRequest(target: .account)) else { Issue.record("expected the method"); return }
        #expect(method.fields.first?.options.map(\.value) == ["developer_portal", "mobile_app"] && method.fields.first?.value == "developer_portal")
        guard case .ask(let prompt, let state) = try await plugin.authorize(SetupRequest(target: .account, answers: ["authMode": "developer_portal"])) else {
            Issue.record("expected the sign-in page"); return
        }
        let url = try #require(prompt.url)
        #expect(prompt.waitSeconds == 600 && prompt.fields.map(\.key) == ["callbackUrl"] && prompt.fields.first?.optional == true)
        // Not signed in yet: the same prompt again.
        guard case .ask = try await plugin.authorize(SetupRequest(target: .account, state: state)) else { Issue.record("expected the wait"); return }
        let code = try #require(URLQuery.parameter("state", in: url))
        #expect(await plugin.callbackRequest("/?code=good-code&state=\(code)").status == 200)
        guard case .done(let outcome) = try await plugin.authorize(SetupRequest(target: .account, state: state)) else { Issue.record("expected done"); return }
        #expect(outcome.credentials == ["clientId": "client", "clientSecret": "secret"])
        #expect(outcome.settings == ["authMode": "developer_portal", "clientId": .null, "clientSecret": .null])
        #expect(await plugin.accountAuthorized() == true)
    }

    /// A block on the Developer Portal can pick the Onecta app's login when Setup asks how: its email and password
    /// come next, and the choice is kept for every step after.
    @Test func setupPicksTheOnectaLoginOverTheBlocksMode() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        // An answer that is none of the options asks again.
        guard case .ask(let again, _) = try await plugin.authorize(SetupRequest(target: .account, answers: ["authMode": "other"])) else { Issue.record("expected the method"); return }
        #expect(again.fields.first?.kind == .choice)
        guard case .ask(let prompt, let state) = try await plugin.authorize(SetupRequest(target: .account, answers: ["authMode": "mobile_app"])) else {
            Issue.record("expected the account"); return
        }
        #expect(prompt.fields.map(\.key) == ["email", "password"])
        #expect(state["authMode"] == "mobile_app")
    }

    /// Two requests with the pending state at once (a browser retry, the URL pasted as well): one exchange.
    @Test func theSameCallbackTwiceExchangesTheCodeOnce() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        let port = try await freePort()
        let started = try await plugin.startAuthorization([
            "clientId": "client", "clientSecret": "secret", "callbackServerExternalAddress": "127.0.0.1", "callbackServerPort": .number(Double(port)),
            "oidcCallbackServerBindAddr": "127.0.0.1",
        ])
        let state = try #require(URLQuery.parameter("state", in: started["authUrl"]?.stringValue ?? ""))
        let cloud = environment.cloud
        let release = Signal()
        let exchanges = NIOLockedValueBox(0)
        cloud.http.set { request, _ in
            if request.url == DeveloperPortalOAuth.tokenEndpoint {
                exchanges.withLockedValue { $0 += 1 }
                await release.wait()
            }
            return try await cloud.answer(request)
        }
        let url = JSONValue.string("https://127.0.0.1:\(port)/?code=good-code&state=\(state)")
        let pasted = Task { try await plugin.completeAuthorization(["callbackUrl": url]) }
        #expect(await eventually { exchanges.withLockedValue { $0 } == 1 })
        // The redirect arriving meanwhile is refused, without a second exchange.
        let redirect = await plugin.callbackRequest("/?code=good-code&state=\(state)")
        #expect(redirect.status == 400)
        await #expect(throws: DaikinError("No pending authorization. Please start the auth flow again.")) {
            _ = try await plugin.completeAuthorization(["callbackUrl": url])
        }
        release.fire()
        #expect(try await pasted.value["success"] == true)
        #expect(exchanges.withLockedValue { $0 } == 1)
    }

    /// A failed exchange keeps the login pending for a paste, unless another one started meanwhile: that one stays.
    @Test func aLoginStartedMeanwhileStays() async throws {
        let environment = DaikinEnvironment()
        let host = try await environment.start(developerBlock)
        defer { Task { await host.stop() } }
        let plugin = try #require(environment.plugin)
        let body: [String: JSONValue] = [
            "clientId": "client", "clientSecret": "secret", "callbackServerExternalAddress": "127.0.0.1",
            "callbackServerPort": .number(Double(try await freePort())), "oidcCallbackServerBindAddr": "127.0.0.1",
        ]
        let started = try await plugin.startAuthorization(body)
        let state = try #require(URLQuery.parameter("state", in: started["authUrl"]?.stringValue ?? ""))
        let cloud = environment.cloud
        let release = Signal()
        let exchanges = NIOLockedValueBox(0)
        cloud.http.set { request, _ in
            if request.url == DeveloperPortalOAuth.tokenEndpoint {
                exchanges.withLockedValue { $0 += 1 }
                await release.wait()
            }
            return try await cloud.answer(request)
        }
        let failing = Task { await plugin.callbackRequest("/?code=bad&state=\(state)") }
        #expect(await eventually { exchanges.withLockedValue { $0 } == 1 })
        let again = try await plugin.startAuthorization(body)
        let newer = try #require(URLQuery.parameter("state", in: again["authUrl"]?.stringValue ?? ""))
        release.fire()
        _ = await failing.value
        #expect(await plugin.pendingAuth?.state == newer)
    }

    @Test func callbackPorts() throws {
        #expect(try DaikinCloudPlugin.callbackPort(nil) == 8582)
        #expect(try DaikinCloudPlugin.callbackPort(8600) == 8600)
        #expect(try DaikinCloudPlugin.callbackPort("8600 ") == 8600)
        #expect(try DaikinCloudPlugin.callbackPort("8600abc") == 8600)
        #expect(try DaikinCloudPlugin.callbackPort("abc") == 8582)
        #expect(try DaikinCloudPlugin.callbackPort(0) == 8582)
        #expect(try DaikinCloudPlugin.callbackPort("½") == 8582)
        // A port no socket can have would trap in the bind: refused instead.
        #expect(throws: DaikinError("Callback Server Port must be between 1 and 65535")) { try DaikinCloudPlugin.callbackPort("99999") }
        #expect(throws: DaikinError.self) { try DaikinCloudPlugin.callbackPort("99999999999999999999999") }
    }

}

