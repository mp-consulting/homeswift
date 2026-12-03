import Foundation
import Homeswift
import HomeswiftNetwork
import HomeswiftPlugin
import Logging

/// Philips Hue lights, scenes and effects through a Hue Bridge's local API v2 (CLIP v2), without the cloud.
///
/// Each light is an accessory: its lightbulb, a switch for each effect it plays (candle, fire…), optionally a
/// Flash switch (Hue's signaling) and, on gradient lights, a lightbulb for each colour point. Each room and zone
/// with scenes is an accessory with a switch per scene: On recalls it, it shows on while the scene is active, and
/// Off switches the room off. A light's changes of one moment go in one command with the transition of
/// `transitionMs`, so moods and the Home app change colour and brightness together, as fast as the bridge allows.
///
/// The bridge is the instance's account (Setup, `HueSetup.swift`): a Button Press on its link button, from the
/// Add accessories page (or an AI agent's `start_setup`) or the log at first start; its application key is kept in the vault, never
/// in config.json. Changes made elsewhere (the
/// Hue app, a dimmer switch) are read every `pollingInterval` seconds in one request. See README.md in this directory.
public actor PhilipsHuePlugin: HomeswiftPlugin {
    public struct Configuration: Decodable, Sendable {
        public var name: String?
        /// The bridge's address; found on the network when unset.
        public var host: String?
        /// Milliseconds a light takes to reach a new value; 100 by default.
        public var transitionMs: Int?
        /// Seconds between polls; 1 at least, 2 by default.
        public var pollingInterval: Int?
        public var scenes: Bool?
        /// A lightbulb per room and zone, its lights' on and brightness as one command; off by default.
        public var roomLights: Bool?
        /// Homebridge-shaped: scene names, "Room/Scene" or ids left out (`canonicalSettings` moves them).
        public var excludeScenes: [String]?
        /// Homebridge-shaped: scenes with a transition of their own, by "Room/Scene" (or a scene's name, in any room).
        public var sceneTransitions: [SceneTransition]?
        public var dynamicScenes: Bool?
        public var effects: Bool?
        public var flashSwitch: Bool?
        public var gradientPoints: Bool?
        /// Homebridge-shaped: light names or ids left out.
        public var excludeLights: [String]?
        /// Motion, temperature, light level and contact sensors, and the buttons of switches and remotes; on by default.
        public var sensors: Bool?
        /// Homebridge-shaped: sensor and switch names or device ids left out.
        public var excludeSensors: [String]?
    }

    /// A scene's own transition, in place of `transitionMs` when it is recalled.
    public struct SceneTransition: Decodable, Sendable {
        public var scene: String
        public var transitionMs: Int
    }

    /// What the plugin keeps of its bridge: the account's credentials in the vault (`bridge.json` before).
    struct StoredBridge: Codable, Sendable, Equatable {
        var host: String?
        var bridgeID: String?
        var applicationKey: String?
    }

    /// What the plugin uses to reach the bridge; tests swap them for fakes.
    struct Dependencies: Sendable {
        /// A client trusting what `HueCertificate.tls` says.
        var transport: @Sendable (HTTPClient.TLS) -> any HueTransport = { HTTPClient(tls: $0) }
        /// Bridges on the network: addresses from mDNS (`_hue._tcp`), else Philips' discovery service.
        var discover: @Sendable () async -> [String] = HueDiscovery.find
        /// How long after a command a light's own values are left alone (`settleTime`).
        var settleTime: Duration = PhilipsHuePlugin.settleTime
    }

    public static let platform = "PhilipsHue"

    public static let icon: String? = "logo-hue"
    public static let summary: String? = "Lights, scenes, effects and sensors from a Hue Bridge, locally"
    public static let name = "Philips Hue"
    // `configurationSchemaJSON` is in ConfigurationSchema.swift, generated from ../config.schema.json.

    static let defaultPollingInterval = 2
    static let defaultTransition = 100
    /// How long a poll leaves alone a light just written: the bridge may still report the old values.
    static let settleTime = Duration.seconds(2)
    /// How long Setup waits for the link button.
    static let pairingWindow = Duration.seconds(60)
    static let flashDuration = 5000
    /// How often the bridge is read while its event stream is open: the stream brings changes, the read only what an
    /// event could have missed.
    static let streamingPollInterval = Duration.seconds(30)

    let configuration: Configuration
    /// `excludeLights` and `excludeScenes`, lowercased once: every poll checks each light and scene against them.
    private let excludedLights: Set<String>
    private let excludedScenes: Set<String>
    let excludedSensors: Set<String>
    let context: PluginContext
    let dependencies: Dependencies
    private let tasks = TaskBag()
    var logger: Logger { context.logger }
    /// The pictures people gave scenes on the page, by scene id.
    let pictures: PluginPictures
    var stored: StoredBridge
    private(set) var client: HueClient?
    var snapshot = HueSnapshot()
    private(set) var lastError: String?
    /// The task that finds the bridge and polls it.
    private var poller: Task<Void, Never>?
    /// Counts reads of the bridge: a read that finishes after a later one began (the poll's, overtaken by the one after
    /// a recall) is not applied, so the older state never comes back.
    private var refreshes = 0
    /// Whether the last read landed stale (a later read, or an event, overtook it) and was not applied.
    private(set) var lastReadDropped = false
    private var lights: [String: LightServices] = [:]
    /// The white each light comes on in when its power comes back, as it last took it (`HuePowerUp.configured`): Natural
    /// Light's new white waits on the bridge while the bulb has no power, and the bulb comes back in the one it had.
    private var powerOnWhites: [String: Int] = [:]
    /// Whether the light's accessory is in the Home app: the page reads the accessories again when this changes.
    func isPublished(lightID: String) -> Bool { lights[lightID] != nil }
    var sceneAccessories: [String: SceneServices] = [:]
    /// The sensor devices' accessories, by device id (HueSensors.swift).
    var sensorAccessories: [String: SensorServices] = [:]
    /// Each button's last report (its `updated` time), so a press fires once, from the event stream or a read.
    var buttonReports: [String: String] = [:]
    /// Each Tap dial ring's turn whose long press fired, by its direction (true clockwise): until the next turn starts.
    var longTurns: [String: Bool] = [:]
    /// Each motion sensor's motion last put in its Eve history, by device id: a read that finds it unchanged adds nothing.
    var recordedMotion: [String: Bool] = [:]
    /// Each sensor's temperature and light level last put in its Eve history, by device id.
    var recordedReadings: [String: RecordedReading] = [:]
    struct RecordedReading: Equatable { var temperature: Double?; var lux: Double? }
    /// Whether the event stream is open: while it is, polls are a safety net (`streamingPollInterval`).
    var streaming = false
    /// A read of the bridge asked for by an event, not yet run.
    var pendingRefresh: Task<Void, Never>?

    /// A light's services on its accessory.
    struct LightServices {
        let accessory: Accessory
        let lightbulb: Service
        let writer: LightChangeBatcher
        let command: HueLightCommand
        var effects: [String: Service]
        let flash: Service?
        let points: [Service]
        /// A light with brightness and white temperature: its Adaptive Lighting, kept as long as it is shown.
        var adaptiveLighting: AdaptiveLightingController? = nil
        /// The shape it was built for: a light that changes shape is rebuilt.
        let shape: String
    }

    /// A room's or zone's accessory: a switch per scene and, with `roomLights`, a lightbulb for its lights together.
    struct SceneServices {
        let accessory: Accessory
        var switches: [String: Service]
        let room: Service?
        let roomWriter: LightChangeBatcher?
        let shape: String
    }

    public init(configuration: Configuration, context: PluginContext) {
        self.init(configuration: configuration, context: context, dependencies: Dependencies())
    }

    init(configuration: Configuration, context: PluginContext, dependencies: Dependencies) {
        self.configuration = configuration
        excludedLights = Set((configuration.excludeLights ?? []).map { $0.lowercased() })
        excludedScenes = Set((configuration.excludeScenes ?? []).map { $0.lowercased() })
        excludedSensors = Set((configuration.excludeSensors ?? []).map { $0.lowercased() })
        self.context = context
        self.dependencies = dependencies
        pictures = context.scenePictures()
        var stored = context.credentials(as: StoredBridge.self, legacyFile: "bridge.json") ?? StoredBridge()
        if stored.applicationKey == nil {
            // A bridge.json from before pairing: no key, so no credentials (the account Needs Authorization).
            context.removeCredentials()
            stored = StoredBridge()
        }
        self.stored = stored
    }

    var transitionMs: Int { min(max(configuration.transitionMs ?? Self.defaultTransition, 0), 10000) }

    /// A scene's own transition: its Accessory Settings', else the one `sceneTransitions` gives a scene of the room
    /// `room`, by "Room/Scene" first, then by its name.
    func ownTransition(_ scene: HueScene, room: String) -> Int? {
        if let own = sceneTransition(scene.id) { return min(max(own, 0), 10000) }
        let entries = configuration.sceneTransitions ?? []
        let entry = entries.first { $0.scene.lowercased() == "\(room)/\(scene.name)".lowercased() } ?? entries.first { $0.scene.lowercased() == scene.name.lowercased() }
        return entry.map { min(max($0.transitionMs, 0), 10000) }
    }

    /// How long a scene's recall takes: its own transition, else `transitionMs`.
    func transitionMs(for scene: HueScene) -> Int {
        let room = snapshot.groups.first { $0.id == scene.groupID }?.name ?? ""
        return ownTransition(scene, room: room) ?? transitionMs
    }
    var pollingInterval: Duration { .seconds(max(configuration.pollingInterval ?? Self.defaultPollingInterval, 1)) }

    static func accessoryID(lightID: String) -> String { "\(platform):\(lightID)" }
    static func sceneAccessoryID(groupID: String) -> String { "\(platform):scenes:\(groupID)" }

    public func start() async throws {
        restart()
    }

    /// Starts the poll again (another address, a new key). The bag keeps it so `stop` cancels it; the bag itself is not
    /// cancelled here, as a cancelled bag starts nothing again.
    private func restart() {
        poller?.cancel()
        let task = Task<Void, Never> { [weak self] in await self?.run() }
        poller = task
        tasks.add(task)
    }

    public func stop() async {
        poller?.cancel()
        tasks.cancelAll()
    }

    /// Finds the bridge and polls it; without a key it waits for Setup, which pairs and starts the plugin again.
    private func run() async {
        guard let host = await bridgeHost() else {
            lastError = "No Hue Bridge found on the network: set it up on Add accessories."
            logger.warning("No Hue Bridge found on the network; set it up on Add accessories, or set host in the PhilipsHue block")
            return
        }
        connect(host: host)
        guard stored.applicationKey != nil else {
            lastError = "The Hue Bridge is not paired: set it up on Add accessories."
            logger.info("The Hue Bridge at \(host) is not paired yet: set it up on Add accessories")
            return
        }
        // The event stream beside the polls: button presses, and every change at once.
        let listener = Task { [weak self] in await self?.listen() }
        defer { listener.cancel() }
        while !Task.isCancelled {
            await refresh()
            try? await Task.sleep(for: streaming ? max(pollingInterval, Self.streamingPollInterval) : pollingInterval)
        }
    }

    func bridgeHost() async -> String? {
        if let host = configuration.host?.trimmingCharacters(in: .whitespaces), !host.isEmpty { return host }
        if let host = stored.host { return host }
        return await dependencies.discover().first
    }

    private func connect(host: String) {
        // The key goes only to a bridge whose certificate names its ID, which only that bridge's own key can show
        // (`HueCertificate`): the same bridge at a new address keeps it. A key kept without its bridge's ID (`bridge.json`,
        // a pairing whose ID was never read) could go to any Hue Bridge at the address: it is dropped, and the bridge
        // set up again (Setup).
        if stored.applicationKey != nil, stored.bridgeID == nil {
            stored.applicationKey = nil
            logger.warning("The Hue Bridge's key was kept without its bridge ID: set it up again on Add accessories")
            lastError = "The Hue Bridge must be set up again on Add accessories."
        }
        stored.host = host
        save()
        client = HueClient(host: host, applicationKey: stored.applicationKey, transport: dependencies.transport(HueCertificate.tls(bridgeID: stored.bridgeID)))
    }

    func save() {
        // Credentials only once paired: without a key, the bridge Needs Authorization and nothing is kept.
        guard stored.applicationKey != nil else {
            context.removeCredentials()
            return
        }
        do { try context.saveCredentials(stored) } catch { logger.warning("Could not save the Hue Bridge's key: \(error)") }
    }

    // MARK: Pairing

    /// Asks the bridge for a key once: `linkButtonNotPressed` until its button is pressed. Setup (`HueSetup.swift`) pairs
    /// through it.
    static func requestKey(_ client: HueClient) async throws -> (key: String, bridgeID: String?) {
        let key = try await client.pair(deviceType: "homeswift#\(ProcessInfo.processInfo.hostName.prefix(19))")
        return (key, (try? await client.configuration())?["bridgeid"]?.stringValue)
    }

    // MARK: Polling

    /// Reads every resource in one request, adds the lights and scenes that are new, shows the values of the others
    /// and drops what is gone.
    /// Reads the bridge until a read is applied, a few times at most: a read the plugin's own poll or an event overtook is
    /// dropped as stale, and returns before the newer one is applied. What a write waits for, so its caller (the Home
    /// app's, a scene editor's) sees what it wrote.
    func refreshApplied() async {
        for _ in 0..<3 {
            await refresh()
            if !lastReadDropped { return }
        }
    }

    func refresh() async {
        guard let client, stored.applicationKey != nil else { return }
        refreshes += 1
        let read = refreshes
        let resources: [JSONValue]
        do {
            resources = try await client.resources()
            lastReadDropped = read != refreshes
            guard !lastReadDropped else { return }
        } catch HueClient.Failure.unauthorized {
            lastError = "The Hue Bridge refused the application key: set it up again on Add accessories."
            logger.warning("The Hue Bridge refused the application key; set it up again on Add accessories")
            stored.applicationKey = nil
            await client.setApplicationKey(nil)
            save()
            for services in lights.values { services.accessory.isUnavailable = true }
            for services in sensorAccessories.values { services.accessory.isUnavailable = true }
            return
        } catch {
            guard read == refreshes else { return }
            if HTTPClient.isCertificateRefusal(error) {
                // It answers, but is not this bridge: replaced, reset, or another device on its address.
                let message = "The Hue Bridge at \(stored.host ?? "its address") is not the bridge \(stored.bridgeID?.uppercased() ?? "") paired here "
                    + "(its certificate does not name it): set it up again on Add accessories"
                if lastError != message { logger.warning("\(message)") }
                lastError = message
            } else {
                if lastError == nil { logger.warning("Could not reach the Hue Bridge: \(error)") }
                lastError = "\(error)"
            }
            for services in lights.values { services.accessory.isUnavailable = true }
            for services in sensorAccessories.values { services.accessory.isUnavailable = true }
            return
        }
        if lastError != nil { logger.info("The Hue Bridge answers again") }
        lastError = nil
        let snapshot = HueSnapshot(resources: resources)
        self.snapshot = snapshot
        var keep: Set<String> = []
        for light in snapshot.lights where !isExcluded(light) {
            keep.insert(Self.accessoryID(lightID: light.id))
            await show(light)
        }
        // A room or zone has an accessory for its scenes, its lights together (`roomLights`), or both.
        for group in snapshot.groups {
            let scenes = configuration.scenes ?? true ? visibleScenes(of: group) : []
            let roomLight = configuration.roomLights == true && group.groupedLightID != nil
            guard !scenes.isEmpty || roomLight else { continue }
            keep.insert(Self.sceneAccessoryID(groupID: group.id))
            await showRoom(group, scenes, roomLight: roomLight)
        }
        if configuration.sensors ?? true {
            for sensor in snapshot.sensors where !isExcluded(sensor) {
                keep.insert(Self.sensorAccessoryID(deviceID: sensor.id))
                show(sensor)
            }
        }
        sensorAccessories = sensorAccessories.filter { keep.contains(Self.sensorAccessoryID(deviceID: $0.key)) }
        lights = lights.filter { keep.contains(Self.accessoryID(lightID: $0.key)) }
        sceneAccessories = sceneAccessories.filter { keep.contains(Self.sceneAccessoryID(groupID: $0.key)) }
        _ = await context.removeAccessories(keeping: keep, message: "Removing a Hue light, sensor or scene the bridge no longer has")
    }

    /// Excluded by its Accessory Settings, or left out by `excludeLights`.
    func isExcluded(_ light: HueLight) -> Bool {
        context.isExcluded(light.id) || isListed(light)
    }

    /// Left out by the Homebridge-shaped `excludeLights`, by name or id.
    func isListed(_ light: HueLight) -> Bool {
        excludedLights.contains(light.name.lowercased()) || excludedLights.contains(light.id.lowercased())
    }

    /// The scenes of a room or zone that are not Excluded (by their Accessory Settings, or `excludeScenes`).
    func visibleScenes(of group: HueGroup) -> [HueScene] {
        snapshot.scenes.filter { scene in scene.groupID == group.id && !context.isExcluded(scene.id) && !isListed(scene, room: group.name) }
    }

    /// Left out by the Homebridge-shaped `excludeScenes`: by name, "Room/Scene" or id.
    func isListed(_ scene: HueScene, room: String) -> Bool {
        let excluded = excludedScenes
        return excluded.contains(scene.name.lowercased()) || excluded.contains("\(room)/\(scene.name)".lowercased()) || excluded.contains(scene.id.lowercased())
    }

    // MARK: Lights

    private func shape(of light: HueLight) -> String {
        var parts = [light.dims ? "d" : "", light.hasColour ? "c" : "", light.mirekRange.map { "t\($0.lowerBound)-\($0.upperBound)" } ?? ""]
        let shown = extras(light)
        if shown.effects { parts.append("e" + light.effects.joined(separator: ",")) }
        if shown.flash, light.canFlash { parts.append("f") }
        if shown.gradientPoints, light.gradientCapacity > 1 { parts.append("g\(light.gradientCapacity)") }
        return parts.joined(separator: "|")
    }

    func show(_ light: HueLight) async {
        if let powerUp = light.powerUp, powerUp.configured { powerOnWhites[light.id] = powerUp.white }
        let shape = shape(of: light)
        if let services = lights[light.id], services.shape == shape {
            // What the light shows, for Adaptive Lighting: a light coming on (back from No Response after a power cut,
            // its On as it was) keeps it and takes the white for now; a colour or another white set elsewhere (the Hue
            // app, a switch, a scene) stops it, unless it is the white the light comes on in (the powerup it took, Natural
            // Light's): a wall switch flicked off and on again faster than the bridge marks the bulb unreachable. Not the
            // colour of a report that may still be a fade of the bridge's own.
            // No mirek is a colour, off the white curve. Before the settle check: a light coming on says so once.
            if let adaptive = services.adaptiveLighting {
                let settling = await services.writer.isSettling(within: .milliseconds(transitionMs) + dependencies.settleTime)
                let colour: AdaptiveLightingController.ReportedColour? = settling ? nil : light.mirek.map { .white($0) } ?? .colour
                if adaptive.lightReported(on: light.on, reachable: light.reachable, colour: colour, powerOnWhite: powerOnWhites[light.id]) {
                    logger.info("\(light.name): colour changed outside HomeKit, Adaptive Lighting off")
                }
            }
            services.accessory.isUnavailable = !light.reachable
            if await services.writer.isSettling(within: dependencies.settleTime) { return }
            Self.showValues(light, on: services, keeping: services.command.lastColour)
            return
        }
        do {
            try add(light, shape: shape)
        } catch {
            logger.error("Could not add \(light.name): \(error)")
        }
    }

    /// Sets each characteristic from the light; HomeKit hears of the values that changed.
    static func showValues(_ light: HueLight, on services: LightServices, keeping sent: (xy: HueXY, hue: Double, saturation: Double)? = nil) {
        let bulb = services.lightbulb
        bulb.characteristic(.on).value = .bool(light.on)
        if let brightness = light.brightness { bulb[.brightness]?.value = .int(Int(brightness.rounded())) }
        if let point = light.xy, bulb[.hue] != nil {
            var colour = HueColor.hueSaturation(point, gamut: light.gamut ?? .c)
            if let sent, HueColor.distance(sent.xy, point) < 0.003 { colour = (sent.hue, sent.saturation) }
            bulb[.hue]?.value = .double(colour.hue.rounded())
            bulb[.saturation]?.value = .double(colour.saturation.rounded())
        }
        if let mirek = light.mirek, let characteristic = bulb[.colorTemperature] {
            characteristic.value = .int(Self.clampMirek(mirek, characteristic))
        }
        for (name, service) in services.effects { service.characteristic(.on).value = .bool(light.effect == name) }
        for (index, service) in services.points.enumerated() {
            service.characteristic(.on).value = .bool(light.on)
            if index < light.gradientPoints.count {
                let colour = HueColor.hueSaturation(light.gradientPoints[index], gamut: light.gamut ?? .c)
                service[.hue]?.value = .double(colour.hue.rounded())
                service[.saturation]?.value = .double(colour.saturation.rounded())
            }
        }
    }

    static func clampMirek(_ mirek: Int, _ characteristic: Characteristic) -> Int {
        let low = Int(characteristic.type.minValue ?? 140), high = Int(characteristic.type.maxValue ?? 500)
        return min(max(mirek, low), high)
    }

    private func add(_ light: HueLight, shape: String) throws {
        guard let client else { return }
        var optional: [CharacteristicType] = []
        if light.dims { optional.append(.brightness) }
        if light.hasColour { optional += [.hue, .saturation] }
        if let range = light.mirekRange {
            optional.append(.colorTemperature.with(minValue: Double(max(140, range.lowerBound)), maxValue: Double(min(500, range.upperBound))))
        }
        let lightbulb = Service(.lightbulb, name: light.name, optional: optional, isPrimary: true)
        let lightID = light.id
        let gamut = light.gamut ?? .c
        let command = HueLightCommand(
            lightID: lightID, gamut: gamut, transitionMs: transitionMs,
            currentColour: { [lightbulb] in (lightbulb[.hue]?.value.doubleValue ?? 0, lightbulb[.saturation]?.value.doubleValue ?? 0) })
        let writer = LightChangeBatcher { changes in try await client.put("light", id: lightID, command.body(for: changes)) }
        let fail: @Sendable (any Error) -> HAPStatusError = { _ in HAPStatusError(.serviceCommunicationFailure) }
        lightbulb.characteristic(.on).onWrite { value in
            do { try await writer.set(.on(value.boolValue ?? false)) } catch { throw fail(error) }
        }
        lightbulb[.brightness]?.onWrite { value in
            do { try await writer.set(.brightness(max(1, value.doubleValue ?? 100))) } catch { throw fail(error) }
        }
        lightbulb[.hue]?.onWrite { value in
            do { try await writer.set(.hue(value.doubleValue ?? 0)) } catch { throw fail(error) }
        }
        lightbulb[.saturation]?.onWrite { value in
            do { try await writer.set(.saturation(value.doubleValue ?? 0)) } catch { throw fail(error) }
        }
        lightbulb[.colorTemperature]?.onWrite { value in
            do { try await writer.set(.mirek(value.intValue ?? 300)) } catch { throw fail(error) }
        }

        // Adaptive Lighting, once turned on in the Home app: the controller sets the white through the handler above.
        let adaptiveLighting = context.adaptiveLighting(for: lightbulb, accessoryID: Self.accessoryID(lightID: light.id))

        var services = [lightbulb]
        var effects: [String: Service] = [:]
        let shown = extras(light)
        if shown.effects {
            for effect in light.effects {
                let service = Self.switchService(Self.effectName(effect), subtype: "effect:\(effect)")
                let v2 = light.effectsV2
                service.characteristic(.on).onWrite { value in
                    let name = value.boolValue == true ? effect : "no_effect"
                    let body: JSONValue = v2 ? ["effects_v2": ["action": ["effect": .string(name)]]] : ["effects": ["effect": .string(name)]]
                    do { try await client.put("light", id: lightID, body) } catch { throw fail(error) }
                }
                effects[effect] = service
                services.append(service)
            }
        }
        var flash: Service?
        if shown.flash, light.canFlash {
            let service = Self.switchService("Flash", subtype: "flash")
            let signal = light.signals.contains("on_off") ? "on_off" : "on_off_color"
            service.characteristic(.on).onWrite { [service] value in
                let on = value.boolValue == true
                let body: JSONValue = on
                    ? ["signaling": ["signal": .string(signal), "duration": .number(Double(Self.flashDuration))]]
                    : ["signaling": ["signal": "no_signal"]]
                do { try await client.put("light", id: lightID, body) } catch { throw fail(error) }
                if on {
                    Task {
                        try? await Task.sleep(for: .milliseconds(Self.flashDuration))
                        service.characteristic(.on).value = .bool(false)
                    }
                }
            }
            flash = service
            services.append(service)
        }
        var points: [Service] = []
        if shown.gradientPoints, light.gradientCapacity > 1 {
            let count = min(light.gradientCapacity, 5)
            for index in 0..<count {
                let point = Service(.lightbulb, name: "\(light.name) \(index + 1)", subtype: "point:\(index)", optional: [.hue, .saturation])
                points.append(point)
            }
            for (index, point) in points.enumerated() {
                point.characteristic(.on).onWrite { value in
                    do { try await writer.set(.on(value.boolValue ?? false)) } catch { throw fail(error) }
                }
                let write: @Sendable (Double?, Double?) async throws -> Void = { [points] hue, saturation in
                    let body = Self.gradientBody(points: points, changing: index, hue: hue, saturation: saturation, gamut: gamut)
                    do { try await client.put("light", id: lightID, body) } catch { throw fail(error) }
                }
                point[.hue]?.onWrite { value in try await write(value.doubleValue, nil) }
                point[.saturation]?.onWrite { value in try await write(nil, value.doubleValue) }
            }
            services += points
        }
        lightbulb.linked = Array(services.dropFirst())

        let accessory = Accessory(
            id: Self.accessoryID(lightID: light.id), name: light.name, manufacturer: light.manufacturer, model: light.model,
            serialNumber: light.serialNumber ?? light.id, firmwareRevision: light.firmware.isEmpty ? "1.0.0" : light.firmware, category: .lightbulb, services: services,
            // Identify is the device's, not the light service's (`PUT /resource/device/<id>`).
            onIdentify: { [deviceID = light.deviceID] in try? await client.identify(deviceID: deviceID) })
        let built = LightServices(accessory: accessory, lightbulb: lightbulb, writer: writer, command: command, effects: effects, flash: flash, points: points, adaptiveLighting: adaptiveLighting, shape: shape)
        Self.showValues(light, on: built)
        accessory.isUnavailable = !light.reachable
        try context.add(accessory)
        lights[light.id] = built
    }

    /// Every point of a gradient, with one changed: the bridge takes the whole list.
    static func gradientBody(points: [Service], changing index: Int, hue: Double?, saturation: Double?, gamut: HueGamut) -> JSONValue {
        let list: [JSONValue] = points.enumerated().map { position, service in
            var h = service[.hue]?.value.doubleValue ?? 0, s = service[.saturation]?.value.doubleValue ?? 0
            if position == index { h = hue ?? h; s = saturation ?? s }
            let point = HueColor.xy(hue: h, saturation: s, gamut: gamut)
            return ["color": ["xy": ["x": .number(HueLightCommand.round(point.x)), "y": .number(HueLightCommand.round(point.y))]]]
        }
        return ["gradient": ["points": .array(list)]]
    }

    static func switchService(_ name: String, subtype: String, isPrimary: Bool = false) -> Service {
        let service = Service(.switch, name: name, subtype: subtype, optional: [.configuredName], isPrimary: isPrimary)
        service[.configuredName]?.value = .string(name)
        return service
    }

    /// `candle` as Candle, `glisten` as Glisten.
    static func effectName(_ effect: String) -> String {
        effect.split(separator: "_").map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: " ")
    }

    // MARK: Scenes

    private func showRoom(_ group: HueGroup, _ scenes: [HueScene], roomLight: Bool) async {
        let shape = (roomLight ? "room|" : "") + scenes.map { "\($0.id)=\($0.name)" }.joined(separator: "|")
        if let services = sceneAccessories[group.id], services.shape == shape {
            for scene in scenes { services.switches[scene.id]?.characteristic(.on).value = .bool(scene.active) }
            if let room = services.room, let writer = services.roomWriter { await Self.showRoomValues(group, on: room, writer: writer, settleTime: dependencies.settleTime) }
            return
        }
        guard let client else { return }
        let dynamic: Bool? = configuration.dynamicScenes == true ? true : nil
        let transition = transitionMs
        var switches: [String: Service] = [:]
        var services: [Service] = []
        // The room's lights as one lightbulb, the grouped_light the Hue app's room controls write: one command for all.
        var room: Service?
        var roomWriter: LightChangeBatcher?
        if roomLight, let groupedLight = group.groupedLightID {
            let bulb = Service(.lightbulb, name: group.name, subtype: "room", optional: [.brightness], isPrimary: true)
            let command = HueLightCommand(lightID: groupedLight, gamut: .c, transitionMs: transition, currentColour: { (0, 0) })
            let writer = LightChangeBatcher { changes in try await client.put("grouped_light", id: groupedLight, command.body(for: changes)) }
            bulb.characteristic(.on).onWrite { value in
                do { try await writer.set(.on(value.boolValue ?? false)) } catch { throw HAPStatusError(.serviceCommunicationFailure) }
            }
            bulb[.brightness]?.onWrite { value in
                do { try await writer.set(.brightness(max(1, value.doubleValue ?? 100))) } catch { throw HAPStatusError(.serviceCommunicationFailure) }
            }
            await Self.showRoomValues(group, on: bulb, writer: writer, settleTime: dependencies.settleTime)
            services.append(bulb)
            (room, roomWriter) = (bulb, writer)
        }
        for (index, scene) in scenes.enumerated() {
            let service = Self.switchService(scene.name, subtype: "scene:\(scene.id)", isPrimary: room == nil && index == 0)
            let groupedLight = group.groupedLightID
            let sceneTransition = ownTransition(scene, room: group.name) ?? transition
            service.characteristic(.on).onWrite { value in
                do {
                    if value.boolValue == true {
                        try await client.put(scene.smart ? "smart_scene" : "scene", id: scene.id, Self.recallBody(scene, dynamic: dynamic, transitionMs: sceneTransition))
                    } else {
                        try await Self.switchOff(scene, groupedLight: groupedLight, client: client)
                    }
                } catch {
                    throw HAPStatusError(.serviceCommunicationFailure)
                }
            }
            service.characteristic(.on).value = .bool(scene.active)
            switches[scene.id] = service
            services.append(service)
        }
        let zone = group.kind == "zone"
        let accessory = Accessory(
            id: Self.sceneAccessoryID(groupID: group.id), name: room == nil ? "\(group.name) Scenes" : group.name, manufacturer: "Signify",
            model: room == nil ? (zone ? "Zone scenes" : "Room scenes") : (zone ? "Zone" : "Room"),
            serialNumber: group.id, category: room == nil ? .switch : .lightbulb, services: services)
        do {
            try context.add(accessory)
            sceneAccessories[group.id] = SceneServices(accessory: accessory, switches: switches, room: room, roomWriter: roomWriter, shape: shape)
        } catch {
            logger.error("Could not add the accessory of \(group.name): \(error)")
        }
    }

    /// A room's lightbulb (`roomLights`) from an event's brightness.
    func showRoomLight(_ group: HueGroup) async {
        guard let services = sceneAccessories[group.id], let room = services.room, let writer = services.roomWriter else { return }
        await Self.showRoomValues(group, on: room, writer: writer, settleTime: dependencies.settleTime)
    }

    /// Makes a read of the bridge already on its way stale: it is not applied when it lands.
    func invalidateReads() { refreshes += 1 }

    /// The room's on and brightness as the bridge sums them up; left alone just after a command, as a light's are.
    static func showRoomValues(_ group: HueGroup, on bulb: Service, writer: LightChangeBatcher, settleTime: Duration) async {
        if await writer.isSettling(within: settleTime) { return }
        bulb.characteristic(.on).value = .bool(group.on)
        // A room switched off may say 0: the brightness it comes back on at stays.
        if let brightness = group.brightness, brightness >= 1 { bulb[.brightness]?.value = .int(Int(brightness.rounded())) }
    }

    /// Switches a scene off, as its switch in the Home app does: a smart scene stops following the time of day, any
    /// other switches its room or zone off.
    static func switchOff(_ scene: HueScene, groupedLight: String?, client: HueClient) async throws {
        if scene.smart {
            try await client.put("smart_scene", id: scene.id, ["recall": ["action": "deactivate"]])
        } else if let groupedLight {
            try await client.put("grouped_light", id: groupedLight, ["on": ["on": false]])
        }
    }

    /// A scene's recall: playing (`dynamic` true), still (false, whatever its Autoplay), or as its Autoplay says (nil).
    static func recallBody(_ scene: HueScene, dynamic: Bool?, transitionMs: Int) -> JSONValue {
        if scene.smart { return ["recall": ["action": "activate"]] }
        let action = switch dynamic {
        case true?: "dynamic_palette"
        case false?: "static"
        case nil: "active"
        }
        return ["recall": ["action": .string(action), "duration": .number(Double(transitionMs))]]
    }

    /// Recalls a scene by id (the page's tiles): playing (its colours moving) or still when `dynamic` says, else as
    /// `dynamicScenes` does (every scene plays), else as the scene's Autoplay does.
    func recall(sceneID: String, dynamic: Bool? = nil) async throws {
        guard let client, let scene = snapshot.scenes.first(where: { $0.id == sceneID }) else { throw HueClient.Failure.status(404, "no such scene") }
        try await client.put(scene.smart ? "smart_scene" : "scene", id: scene.id, Self.recallBody(scene, dynamic: dynamic ?? (configuration.dynamicScenes == true ? true : nil), transitionMs: transitionMs(for: scene)))
        await refreshApplied()
    }

    /// Turns a scene's Autoplay on or off on the bridge (`auto_dynamic`): it then plays, or stays still, whenever it
    /// is recalled, from the Hue app too.
    func setAutoplay(sceneID: String, _ on: Bool) async throws {
        guard let client, let scene = snapshot.scenes.first(where: { $0.id == sceneID }), !scene.smart else { throw HueClient.Failure.status(404, "no such scene") }
        try await client.put("scene", id: scene.id, ["auto_dynamic": .bool(on)])
        await refreshApplied()
    }

    /// Switches a scene off by id (an active tile tapped again).
    func switchOff(sceneID: String) async throws {
        guard let client, let scene = snapshot.scenes.first(where: { $0.id == sceneID }) else { throw HueClient.Failure.status(404, "no such scene") }
        try await Self.switchOff(scene, groupedLight: snapshot.groups.first { $0.id == scene.groupID }?.groupedLightID, client: client)
        await refreshApplied()
    }

    // MARK: State for the page

    var storedBridge: StoredBridge { stored }

    /// Makes a light or a sensor show itself (a light blinks, a sensor's LED flashes): its device's identify. `id` is
    /// a light's id or a sensor device's.
    func identify(id: String) async throws {
        let device = snapshot.lights.first { $0.id == id }?.deviceID ?? snapshot.sensors.first { $0.id == id }?.id
        guard let client, let device else { throw HueClient.Failure.status(404, "no light or sensor with that id") }
        try await client.identify(deviceID: device)
    }

    func lightAction(id: String, _ body: JSONValue) async throws {
        guard let client else { throw HueClient.Failure.unauthorized }
        try await client.put("light", id: id, body)
        await refreshApplied()
    }
}
