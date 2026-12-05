import Foundation
import Homeswift
import HomeswiftFFmpeg
import HomeswiftNetwork
import HomeswiftPlugin
import Logging

/// IMOU (Dahua's consumer brand) cameras in HomeKit, local first: each camera channel is a camera accessory of its own
/// (`context.publishExternal`) whose video and snapshots come from its RTSP stream and CGI on the LAN, signed in with the
/// safety code on its label; motion and doorbell presses from its Dahua event stream. The IMOU Open Platform (a developer
/// app's App Id and App Secret, optional) lists the account's cameras for Setup and adds privacy mode, the siren, the
/// spotlight and the camera's own motion detection, cloud live video and snapshots when the LAN cannot, and the cloud's
/// alarms for a camera whose local event stream is down. No Homebridge plugin exists for IMOU; docs/clean-room/Imou.md is
/// the functional specification this was written from. See README.md.
public actor ImouPlugin: HomeswiftPlugin {
    /// What the plugin reaches the world with; tests swap them.
    struct Dependencies: Sendable {
        var cloudTransport: any HTTPSending = HTTPClient()
        /// Cloud snapshots: an HTTPS object-storage address, 8 MiB at most (section 4.7).
        var download: any HTTPSending = HTTPClient(maximumBodySize: 8 * 1024 * 1024)
        var local: any DahuaTransport = HTTPClient()
        var now: @Sendable () -> Date = { Date() }
        var nonce: (@Sendable () -> String)?
        /// Multiplies every timer and wait (polls, holds, retries): tests shorten them.
        var timeScale: Double = 1
        var ffmpeg: @Sendable (_ executable: String, _ logger: Logger) -> RTSPCameraFFmpeg = { RTSPCameraFFmpeg(executable: $0, name: "IMOU", logger: $1, debug: false) }
        var ports = RtpPortAllocator()
        /// A local event stream that sends nothing (not even its heartbeat) this long is dead (section 5.3).
        var eventSilence: Duration = .seconds(30)
        /// The plugin's log, the context's when nil: tests read what it says.
        var logger: Logger?
        /// Two-way talk's raw connections to a camera (ImouTalk.md, sections 3 and 4).
        var talkConnect: TalkConnector = { host, port, timeout in try await TCPStream.connect(host: host, port: port, timeout: timeout) }
        /// Replaces FFmpeg's decoding of HomeKit's return audio (tests).
        var returnAudioDecoder: ReturnAudioDecoderFactory?
        /// How long a poll that disagrees with a switch written leaves the written state shown.
        var writeHold: Duration = WriteHold<String, Bool>.cloud
        /// The clock `writeHold` is measured on; tests move it.
        var holdClock: @Sendable () -> ContinuousClock.Instant = { .now }
    }

    public static let platform = "Imou"
    public static let name = "IMOU"
    public static let icon: String? = "camera"
    public static let summary: String? = "IMOU cameras and doorbells on the local network, with the IMOU cloud's privacy mode and siren"
    // `configurationSchemaJSON` is in ConfigurationSchema.swift, generated from ../config.schema.json.

    /// Every device is a camera.
    static let cameraKind = "camera"
    /// The cloud's device list is read again this often (section 7.1).
    static let rediscoveryInterval: Double = 600
    /// The cloud's alarms, when they stand in for a camera's local events and no interval is set.
    static let defaultAlarmPollInterval = 60
    /// A device's SD card is read on a poll at most this often (addendum, section 4.1).
    static let storageInterval: Double = 3600

    /// The sizes HomeKit may ask for.
    static let resolutions = RTSPCameraStreamer.standardResolutions

    let configuration: Configuration
    let context: PluginContext
    let dependencies: Dependencies
    private let tasks = TaskBag()
    /// The cameras by accessory id.
    private(set) var cameras: [String: ImouCamera] = [:]
    /// The cloud's camera devices, by Device Id, from its last listing.
    private(set) var cloudDevices: [String: ImouDevice] = [:]
    private var queues: [String: SerialQueue] = [:]
    /// Whether each camera talks, as last detected (ImouTalk.md, section 2), by what it was asked with.
    private var talkDetected: [String: Bool] = [:]
    private var eventStreams: [String: Task<Void, Never>] = [:]
    private var ffmpeg: RTSPCameraFFmpeg?
    private(set) var cloud: ImouCloud?
    private var cloudOutage = false
    /// The error each device's `deviceOnline` last answered, so a lasting one is logged once.
    private var deviceProblems: [String: String] = [:]
    /// enableTypes each accessory's camera lacks (`DV1019`), kept in `unsupported.json`: their switches are left out.
    private lazy var unsupported = context.persistedDictionary("unsupported.json", of: [String].self)
    /// Each device's SD card, when it was last read.
    private(set) var storage: [String: (value: ImouStorage, at: ContinuousClock.Instant)] = [:]
    private var polls = 0
    /// The quota governor: the switches beyond the first ones are read every this many polls, so the day's calls stay
    /// under `ImouUsage.warnAbove`.
    private(set) var extrasEvery = 1
    var logger: Logger { dependencies.logger ?? context.logger }

    public init(configuration: Configuration, context: PluginContext) {
        self.init(configuration: configuration, context: context, dependencies: Dependencies())
    }

    init(configuration: Configuration, context: PluginContext, dependencies: Dependencies) {
        self.configuration = configuration
        self.context = context
        self.dependencies = dependencies
    }

    static func accessoryID(deviceID: String, channel: String) -> String { "\(platform):\(deviceID):\(channel)" }

    private func scaled(_ seconds: Double) -> Duration { ImouCamera.Timing(scale: dependencies.timeScale).duration(seconds) }

    // MARK: Lifecycle

    public func start() async throws {
        cloud = makeCloud()
        // Nothing configured costs nothing: no task, no socket, no timer.
        guard cloud != nil || !localCameras().isEmpty else { return }
        tasks.add { [weak self] in await self?.run() }
    }

    public func stop() async {
        tasks.cancelAll()
        for task in eventStreams.values { task.cancel() }
        eventStreams = [:]
        for camera in cameras.values { await camera.shutdown() }
    }

    /// The cloud client, when the block has an App Id and a secret is known (Setup's in the vault, or the block's).
    func makeCloud() -> ImouCloud? {
        guard let appID = configuration.appID, let secret = appSecret else { return nil }
        return makeCloud(appID: appID, appSecret: secret, region: configuration.cloudRegion)
    }

    func makeCloud(appID: String, appSecret: String, region: ImouRegion) -> ImouCloud {
        var environment = ImouCloud.Environment(transport: dependencies.cloudTransport, now: dependencies.now)
        if let nonce = dependencies.nonce { environment.nonce = nonce }
        return ImouCloud(appID: appID, appSecret: appSecret, region: region, apiURL: configuration.apiURL, environment: environment, logger: logger)
    }

    var appSecret: String? {
        context.credentials(as: ImouAccountCredentials.self)?.appSecret ?? configuration.appSecret
    }

    private func run() async {
        if let cloud {
            var attempt = 0
            let backoff = Backoff(initial: .seconds(30), maximum: .seconds(900), jitter: .proportional(0.2))
            while !Task.isCancelled {
                do {
                    await sync(try await cloud.listDevices())
                    break
                } catch let error as ImouError where error.isAuthRefused {
                    context.accountRefused("the IMOU cloud refused the App Id and App Secret (\(error))")
                    self.cloud = nil
                    break
                } catch {
                    if Task.isCancelled { return }
                    if attempt == 0 {
                        logger.warning("Cannot list the IMOU account's cameras: \(error). Trying again.")
                        // The cameras with a local address run meanwhile.
                        await publishLocalCameras()
                        startEventStreams()
                    }
                    try? await Task.sleep(for: backoff.delay(attempt: attempt) * dependencies.timeScale)
                    attempt += 1
                }
            }
        }
        guard !Task.isCancelled else { return }
        // Without a cloud account, the cameras of the LAN are all there is; a refused account keeps its cameras (No Response)
        // until it is set up again.
        await publishLocalCameras()
        if context.accountRefusal == nil, self.cloud == nil {
            await context.removeAccessories(keeping: Set(cameras.keys))
        }
        startEventStreams()
        for camera in cameras.values where await !camera.needsAlarmPolling(interval: configuration.alarmPollInterval) && camera.local == nil {
            await camera.noteSilentSensor()
        }
        guard self.cloud != nil else { return }
        await estimateCalls()
        tasks.add { [weak self] in await self?.pollLoop() }
        tasks.add { [weak self] in await self?.alarmLoop() }
        tasks.add { [weak self] in await self?.rediscoveryLoop() }
    }

    // MARK: Cameras

    /// The cameras set up without the cloud: Accessory Settings with an address and a safety code in the vault, and the
    /// block's `devices` entries with a Device Id and an address. Those the cloud lists are left to it.
    func localCameras() -> [(deviceID: String, name: String?)] {
        var found: [String: String?] = [:]
        for (deviceID, settings) in context.allAccessorySettings where !settings.excluded && settings.plugin["host"]?.stringValue != nil {
            if context.credentials(for: deviceID, as: ImouCameraCredentials.self)?.password != nil { found[deviceID] = settings.name }
        }
        for entry in configuration.devices {
            guard let deviceID = entry.deviceID, entry.host != nil, entry.password != nil, !context.isExcluded(deviceID), found[deviceID] == nil else { continue }
            found[deviceID] = entry.name
        }
        return found.filter { cloudDevices[$0.key] == nil }.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }
    }

    /// A camera's options: its Accessory Settings over its `devices` entry, its safety code from the vault.
    func cameraSettings(deviceID: String) -> CameraSettings {
        let entry = configuration.devices.first { $0.deviceID == deviceID }
        var fields = entry?.options ?? [:]
        if let host = entry?.host { fields["host"] = .string(host) }
        for (key, value) in context.accessorySettings(for: deviceID).plugin where CameraSettings.keys.contains(key) && !value.isNull { fields[key] = value }
        let credentials = context.credentials(for: deviceID, as: ImouCameraCredentials.self)
        return CameraSettings(fields: fields, password: credentials?.password ?? entry?.password, defaults: configuration)
    }

    /// Follows the cloud's listing: a camera for each channel of each new device, the cameras of devices gone removed.
    func sync(_ devices: [ImouDevice]) async {
        var listed: [String: ImouDevice] = [:]
        for device in devices {
            guard device.productID == nil else {
                logger.debug("Skipping \(device.name): IoT devices are not supported")
                continue
            }
            listed[device.deviceID] = device
        }
        let previous = cloudDevices
        cloudDevices = listed
        for device in listed.values.sorted(by: { $0.deviceID < $1.deviceID }) where !context.isExcluded(device.deviceID) {
            let changed = previous[device.deviceID] != device
            for channel in device.cameraChannels {
                let id = Self.accessoryID(deviceID: device.deviceID, channel: channel.id)
                guard cameras[id] == nil || changed, !context.isExcluded(accessoryID: id) else { continue }
                var events: Bool?
                if let old = cameras.removeValue(forKey: id) {
                    events = await old.localEventsUp
                    await old.shutdown()
                }
                await publish(device: device, channel: channel)
                // The event stream goes on: the new camera knows where it stands.
                if let events { await cameras[id]?.localEvents(up: events) }
            }
        }
        var keep = Set(localCameras().map { Self.accessoryID(deviceID: $0.deviceID, channel: "0") })
        for device in listed.values { for channel in device.cameraChannels { keep.insert(Self.accessoryID(deviceID: device.deviceID, channel: channel.id)) } }
        // A camera gone, and one the cloud no longer lists that is set up on the LAN: published again without the cloud.
        var republished: [String: Bool?] = [:]
        for (id, camera) in cameras where !keep.contains(id) || (camera.cloud != nil && listed[camera.deviceID] == nil) {
            if keep.contains(id) { republished[id] = .some(await camera.localEventsUp) }
            await camera.shutdown()
            cameras.removeValue(forKey: id)
        }
        await context.removeAccessories(keeping: keep)
        if !republished.isEmpty {
            await publishLocalCameras()
            for case let (id, up?) in republished { await cameras[id]?.localEvents(up: up) }
        }
    }

    private func queue(for deviceID: String) -> SerialQueue {
        if let queue = queues[deviceID] { return queue }
        let queue = SerialQueue()
        queues[deviceID] = queue
        return queue
    }

    private func sharedFFmpeg() -> RTSPCameraFFmpeg {
        if let ffmpeg { return ffmpeg }
        let made = dependencies.ffmpeg(configuration.videoProcessor ?? "ffmpeg", logger)
        ffmpeg = made
        return made
    }

    /// The cameras set up on the LAN alone that are not published yet.
    private func publishLocalCameras() async {
        for (deviceID, name) in localCameras() where cameras[Self.accessoryID(deviceID: deviceID, channel: "0")] == nil {
            let device = ImouDevice(deviceID: deviceID, name: name ?? "IMOU \(deviceID)")
            await publish(device: device, channel: device.cameraChannels[0])
        }
    }

    /// Builds a channel's camera accessory (section 6) and publishes it on its own server.
    private func publish(device: ImouDevice, channel: ImouChannel) async {
        guard !tasks.isStopped else { return }
        let settings = cameraSettings(deviceID: device.deviceID)
        let features = ImouFeatures(abilities: device.abilities(of: channel))
        let name = channel.id == "0" || device.isIPC ? device.name : channel.name
        let id = Self.accessoryID(deviceID: device.deviceID, channel: channel.id)
        let cameraCloud = cloudDevices[device.deviceID] != nil ? cloud : nil
        // HomeKit Secure Video from the local stream only (section 6.2).
        let records = settings.isLocal && settings.recording
        var presets: [String] = []
        if let cameraCloud, settings.presetSwitches, features.presets {
            do { presets = try await cameraCloud.presets(device.deviceID, channel: channel.id) } catch { logger.warning("\(name): no presets from the cloud: \(error)") }
        }
        let local = settings.isLocal ? settings.host.flatMap {
            DahuaClient(host: $0, port: settings.httpPort, username: settings.username, password: settings.password ?? "", transport: dependencies.local)
        } : nil
        let ffmpeg = sharedFFmpeg()
        let talk = await talk(for: device, channel: channel, settings: settings, local: local, ffmpeg: ffmpeg, name: name)
        let camera = ImouCamera(
            accessoryID: id, deviceID: device.deviceID, channel: channel, name: name, features: features, settings: settings,
            multiChannel: !device.isIPC, cloud: cameraCloud, local: local, queue: queue(for: device.deviceID),
            download: dependencies.download, ffmpeg: ffmpeg, streamID: configuration.streamID,
            timing: ImouCamera.Timing(scale: dependencies.timeScale, snapshotWait: configuration.snapshotWaitSeconds, wakeWait: configuration.wakeWaitSeconds,
                                      dormantRetryWait: Double(configuration.dormantRetrySeconds), writeHold: dependencies.writeHold, now: dependencies.holdClock),
            log: logger, unsupported: Set(unsupported[id] ?? []), recording: records, presets: presets)
        let options = RTSPCameraOptions(encoder: (settings.encoder ?? "").split(whereSeparator: \.isWhitespace).map(String.init), rtspOverTCP: true)
        let open: RTSPSourceOpener = { [weak camera] purpose in
            guard let camera else { throw HAPStatusError(.serviceCommunicationFailure) }
            return try await camera.source(for: purpose)
        }
        let streamer = RTSPCameraStreamer(
            name: name, options: options, ffmpeg: ffmpeg, ports: dependencies.ports, open: open,
            snapshot: { [weak camera] _ in
                guard let camera else { throw HAPStatusError(.serviceCommunicationFailure) }
                return try await camera.snapshotImage()
            }, log: logger, timeScale: dependencies.timeScale,
            returnAudio: talk.map { talk in ReturnAudioOptions(format: talk.settings.codec.format) { await talk.handle($0) } },
            returnAudioDecoder: dependencies.returnAudioDecoder)
        let recorder = records ? RTSPCameraRecorder(name: name, options: options, ffmpeg: ffmpeg, open: open, log: logger) : nil
        do {
            let controllerOptions = CameraControllerOptions(
                cameraStreamCount: 2, delegate: streamer,
                streamingOptions: CameraStreamingOptions(
                    supportedCryptoSuites: [.aesCM128HMACSHA1_80],
                    video: VideoStreamingOptions(
                        codec: H264CodecParameters(profiles: [.baseline, .main, .high], levels: [.level3_1, .level3_2, .level4_0]), resolutions: Self.resolutions),
                    audio: AudioStreamingOptions(codecs: [AudioStreamingCodec(type: .aacELD, samplerate: [.khz16])], twoWayAudio: talk != nil)),
                recording: recorder.map {
                    CameraRecordingSetup(options: RTSPCameraRecorder.options(resolutions: Self.resolutions, triggers: features.doorbell ? [.motion, .doorbell] : [.motion]),
                                         delegate: $0)
                },
                sensors: CameraSensorOptions(motion: .service(camera.services.motion)))
            let controller: CameraController = features.doorbell
                ? try DoorbellController(controllerOptions, name: name, logger: logger)
                : try CameraController(controllerOptions, logger: logger)
            await streamer.attach(controller)
            if let operatingMode = controller.services.first(where: { $0.type.uuid == ServiceType.cameraOperatingMode.uuid }) {
                await camera.attach(operatingMode: operatingMode)
            }
            let services = camera.services
            let accessory = Accessory(
                id: id, name: name, manufacturer: "Imou", model: device.model, serialNumber: device.deviceID,
                firmwareRevision: Self.firmwareRevision(device.firmware), category: features.doorbell ? .videoDoorbell : .ipCamera,
                services: [services.motion, services.privacy, services.motionDetection, services.siren, services.light, services.battery, services.nightVision]
                    .compactMap { $0 } + services.toggles.map(\.service) + services.presets.map(\.service))
            camera.bindWrites()
            accessory.configureController(controller)
            context.configureController(controller, accessoryID: id)
            await camera.attach(accessory: accessory, controller: controller, streamer: streamer, recorder: recorder, talk: talk)
            try await context.publishExternal(accessory)
            cameras[id] = camera
            logger.info("Added \(name) (\(device.model), \(device.deviceID))\(local == nil ? "" : ", on the local network at \(local?.host ?? "")")")
        } catch {
            logger.error("Could not publish \(name): \(error)")
        }
    }

    // MARK: Two-way talk

    /// The PCM a camera with a speaker takes from the web UI's microphone, as HomeKit's Talks.
    public func talkFormat(accessoryID: String) async -> ReturnAudioFormat? {
        await cameras[accessoryID]?.talk?.settings.codec.format
    }

    /// Plays the web UI's microphone on a camera's speaker.
    public func talk(accessoryID: String, _ talk: Talk) async throws {
        guard let speaker = await cameras[accessoryID]?.talk else { throw CameraControlError("no camera with a speaker with that id") }
        await speaker.handle(talk)
    }

    /// The camera's talk (ImouTalk.md, sections 2 and 6), when its `twoWayAudio` setting allows it, it is reached on the LAN
    /// and it has a speaker (`on` takes that for granted): `devAudioOutput` says so, or, when it cannot, a backchannel track
    /// in its stream. Asked before the camera is published, since only a camera published with two-way audio has a Speaker.
    private func talk(for device: ImouDevice, channel: ImouChannel, settings: CameraSettings, local: DahuaClient?, ffmpeg: RTSPCameraFFmpeg,
                      name: String) async -> ImouTalk? {
        guard settings.twoWayAudio != .off, let local, let host = settings.host else { return nil }
        let talk = ImouTalk(
            settings: .init(host: host, httpPort: settings.httpPort, rtspPort: settings.rtspPort, channel: channel.localChannel, codec: settings.talkCodec,
                            method: settings.talkMethod, zeroTimestamps: settings.talkZeroTimestamps),
            client: local, connect: dependencies.talkConnect, ffmpeg: ffmpeg, name: name, log: logger, scale: dependencies.timeScale)
        guard settings.twoWayAudio == .auto else { return talk }
        let key = "\(device.deviceID)|\(channel.id)|\(host)|\(settings.httpPort)|\(settings.rtspPort)|\(settings.talkMethod.rawValue)"
        if let known = talkDetected[key] { return known ? talk : nil }
        var speaker: Bool?
        if settings.talkMethod != .rtsp, let outputs = await local.audioOutputs() { speaker = outputs > 0 }
        if speaker == nil, settings.talkMethod != .http { speaker = await talk.probeBackchannel() }
        // A camera that could not be asked is asked again with the next publication (the next restart).
        guard let speaker else {
            logger.info("\(name): could not tell whether the camera has a speaker: no two-way audio for now")
            return nil
        }
        talkDetected[key] = speaker
        if !speaker { logger.info("\(name): camera has no speaker") }
        return speaker ? talk : nil
    }

    /// The leading numbers of a firmware version, as HomeKit takes them (`2.840.0000000.12.R` is `2.840.0`).
    static func firmwareRevision(_ text: String?) -> String {
        // `V2.1` is 2.1: a part's letters before its digits are left out.
        let numbers = (text ?? "").split(separator: ".").prefix(3).map { part in
            Int(part.drop { !$0.isNumber }.prefix { $0.isASCII && $0.isNumber }.prefix(9)).map(String.init) ?? "0"
        }
        guard let first = numbers.first, first != "0" || numbers.count > 1 else { return "1.0.0" }
        return (numbers + Array(repeating: "0", count: max(0, 3 - numbers.count))).joined(separator: ".")
    }

    // MARK: Local events

    /// One event stream per camera address (an NVR's channels share it), told to the channels by `index`.
    private func startEventStreams() {
        var byHost: [String: (client: DahuaClient, deviceID: String, doorbell: Bool)] = [:]
        for camera in cameras.values {
            guard let client = camera.local, camera.settings.localEvents else { continue }
            let key = "\(client.host):\(client.port)"
            var entry = byHost[key] ?? (client, camera.deviceID, false)
            entry.doorbell = entry.doorbell || camera.features.doorbell
            byHost[key] = entry
        }
        // A camera gone, or moved to another address: its stream stops.
        for (key, task) in eventStreams where byHost[key] == nil {
            task.cancel()
            eventStreams[key] = nil
        }
        for (key, entry) in byHost where eventStreams[key] == nil {
            let codes = ImouEvents.localCodes + (entry.doorbell ? ImouEvents.localDoorbellCodes : [])
            let silence = dependencies.eventSilence
            let scale = dependencies.timeScale
            let logger = logger
            let deviceID = entry.deviceID
            // The device's cameras as they are now: one published again (the cloud listed it) takes the old one's place.
            let lookup: @Sendable () async -> [String: ImouCamera] = { [weak self] in await self?.cameras(of: deviceID) ?? [:] }
            // In the bag, so `stop()` ends it even when it starts after (a listing still in flight then).
            eventStreams[key] = tasks.add {
                await Self.runEvents(client: entry.client, cameras: lookup, codes: codes, silence: silence, timeScale: scale, logger: logger)
            }
        }
    }

    /// A device's cameras, by channel.
    private func cameras(of deviceID: String) -> [String: ImouCamera] {
        var found: [String: ImouCamera] = [:]
        for camera in cameras.values where camera.deviceID == deviceID { found[camera.channel.id] = camera }
        return found
    }

    /// Reads a camera's event stream for as long as the plugin runs: reconnected with backoff (1 s to 60 s), logged once
    /// per outage; a refused safety code or a camera without the CGI stops it, and the cloud's alarms stand in. A
    /// connection counts as back once it has stayed up for `silence`: one the camera drops at once keeps backing off,
    /// unlogged.
    static func runEvents(client: DahuaClient, cameras: @escaping @Sendable () async -> [String: ImouCamera], codes: [String], silence: Duration,
                          timeScale: Double, logger: Logger) async {
        let backoff = Backoff(initial: .seconds(1), maximum: .seconds(60), jitter: .proportional(0.2))
        let outage = EventStreamOutage()
        var everything = false
        let host = client.host
        @Sendable func report(_ up: Bool) async { for camera in await cameras().values { await camera.localEvents(up: up) } }
        while !Task.isCancelled {
            do {
                let response = try await client.events(codes: everything ? ["All"] : codes)
                // Up once it has stayed up: a camera that drops the stream at once leaves the cloud's alarms standing in.
                try await read(response, cameras: cameras, silence: silence) {
                    if await outage.steady() { logger.info("The event stream of \(host) is back") }
                    await report(true)
                }
                throw DahuaError.silent
            } catch is CancellationError {
                return
            } catch DahuaError.wrongPassword {
                logger.warning("The camera at \(client.host) refused the safety code: its events come from the cloud, if at all. Set it up again.")
                await report(false)
                return
            } catch DahuaError.unsupported(let status) {
                logger.info("The camera at \(client.host) has no event stream (HTTP \(status)): its events come from the cloud, if at all")
                await report(false)
                return
            } catch DahuaError.http(400) where !everything {
                // The camera refused the list of codes: all of them, then.
                everything = true
                continue
            } catch {
                if Task.isCancelled { return }
                if await outage.failed() { logger.warning("The event stream of \(host) stopped: \(error). Reconnecting.") }
                await report(false)
            }
            try? await Task.sleep(for: backoff.delay(attempt: await outage.nextAttempt()) * timeScale)
        }
    }

    /// The parts of one connection, until it ends or goes silent; `steady` is called once it has been up for `silence`.
    static func read(_ response: HTTPStreamingResponse, cameras: @escaping @Sendable () async -> [String: ImouCamera], silence: Duration,
                     steady: @escaping @Sendable () async -> Void = {}) async throws {
        let last = LastActivity()
        try await withThrowingTaskGroup(of: Void.self) { group in
            group.addTask {
                var parser = DahuaMultipartParser(contentType: response.header("Content-Type"))
                for try await chunk in response.body {
                    await last.touch()
                    for text in parser.feed(chunk) {
                        guard let event = DahuaEvent(text: text), let camera = await cameras()[String(event.index)] else { continue }
                        await camera.handle(local: event)
                    }
                }
            }
            group.addTask {
                let opened = ContinuousClock.now
                var announced = false
                while !Task.isCancelled {
                    try await Task.sleep(for: silence / 3)
                    if await last.idle() > silence { throw DahuaError.silent }
                    if !announced, ContinuousClock.now - opened >= silence {
                        announced = true
                        await steady()
                    }
                }
            }
            try await group.next()
            group.cancelAll()
        }
    }

    // MARK: Cloud polling

    /// The cameras of each cloud device, by Device Id.
    private func camerasByDevice() -> [String: [ImouCamera]] {
        var grouped: [String: [ImouCamera]] = [:]
        for camera in cameras.values where cloudDevices[camera.deviceID] != nil { grouped[camera.deviceID, default: []].append(camera) }
        return grouped
    }

    /// Every `pollingInterval`, twice that once the day's calls pass 18,000: `deviceOnline` per device, then the switches of
    /// those online (section 7.1).
    private func pollLoop() async {
        while !Task.isCancelled {
            await poll()
            let slow = await cloud?.isOverBudget() ?? false
            try? await Task.sleep(for: scaled(Double(configuration.pollSeconds * (slow ? 2 : 1))))
        }
    }

    func poll() async {
        guard let cloud else { return }
        // The quota governor: the extra switches on one poll in `extrasEvery`, and none once the day's calls slow polling.
        let extras = polls % extrasEvery == 0
        polls += 1
        for (deviceID, cameras) in camerasByDevice().sorted(by: { $0.key < $1.key }) where !context.isExcluded(deviceID) {
            do {
                let state = try await cloud.online(deviceID, polling: true)
                let spare = await !cloud.isOverBudget()
                // The battery is the device's: read once for all its channels.
                var battery: Int?
                if state.device == .online, cameras.contains(where: { $0.services.battery != nil }) { battery = try? await cloud.batteryLevel(deviceID) }
                for camera in cameras {
                    let channel = state.channels.isEmpty ? state.device : state.channels[camera.channel.id] ?? .offline
                    await camera.refresh(channel, battery: battery, extras: extras && spare)
                    await keepUnsupported(of: camera)
                }
                if state.device == .online, spare, cameras.contains(where: { $0.features.storage }), storageDue(deviceID) { await readStorage(deviceID, cloud: cloud) }
                if cloudOutage { logger.info("The IMOU cloud answers again") }
                cloudOutage = false
                deviceProblems[deviceID] = nil
            } catch ImouError.overBudget {
                return
            } catch let error as ImouError where error.isAuthRefused {
                context.accountRefused("the IMOU cloud refused the App Id and App Secret (\(error))")
                // As at the start: no more calls with refused credentials until it is set up again.
                self.cloud = nil
                return
            } catch let error as ImouError where error.code == "OP1014" {
                // `deviceOnline` is spent for the day (logged by the cloud client): the next devices would answer the same.
                return
            } catch let error as ImouError where error.code != nil {
                // This device's answer (offline, unbound, shared without permission…): the others are still polled.
                if error.code == "OP1009" || error.code == "FL1001" { for camera in cameras { await camera.refresh(.offline) } }
                if deviceProblems.updateValue("\(error)", forKey: deviceID) != "\(error)" { logger.warning("\(deviceID): \(error)") }
                continue
            } catch {
                if !cloudOutage { logger.warning("Cannot reach the IMOU cloud: \(error)") }
                cloudOutage = true
                return
            }
        }
    }

    /// The cloud's alarms for the cameras whose local events are down, or that have none when an interval is set.
    private func alarmLoop() async {
        let interval = configuration.alarmPollInterval.map { max($0, 30) } ?? Self.defaultAlarmPollInterval
        guard configuration.alarmPollInterval != 0 else { return }
        while !Task.isCancelled {
            try? await Task.sleep(for: scaled(Double(interval)))
            await pollAlarms()
        }
    }

    func pollAlarms() async {
        guard let cloud else { return }
        for camera in cameras.values.sorted(by: { $0.accessoryID < $1.accessoryID }) where await camera.needsAlarmPolling(interval: configuration.alarmPollInterval) {
            do {
                if let alarm = try await cloud.latestAlarm(camera.deviceID, channel: camera.channel.id, now: dependencies.now()) { await camera.handle(alarm: alarm) }
            } catch {
                logger.debug("\(camera.name): no alarms from the cloud: \(error)")
                if case ImouError.overBudget = error { return }
            }
        }
    }

    private func rediscoveryLoop() async {
        while !Task.isCancelled {
            try? await Task.sleep(for: scaled(Self.rediscoveryInterval))
            guard let cloud else { return }
            if let devices = try? await cloud.listDevices(), !Task.isCancelled {
                await sync(devices)
                startEventStreams()
                await estimateCalls(quiet: true)
            }
        }
    }

    private func storageDue(_ deviceID: String) -> Bool {
        storage[deviceID].map { ContinuousClock.now - $0.at >= scaled(Self.storageInterval) } ?? true
    }

    /// The SD card's state (addendum, section 4.1), its use recorded for the Status page.
    private func readStorage(_ deviceID: String, cloud: ImouCloud) async {
        do {
            let value = try await cloud.storage(deviceID)
            storage[deviceID] = (value, .now)
            if let used = value.usedPercent { context.recordValue(Double(used), series: "sdcard:\(deviceID)") }
        } catch let error as ImouError where ["DV1049", "NO_SD_CARD"].contains(error.code ?? "") {
            storage[deviceID] = (ImouStorage(status: "none"), .now)
        } catch let error as ImouError where error.code == "DEVICE_SD_EXCEPTION" {
            storage[deviceID] = (ImouStorage(status: "abnormal"), .now)
        } catch {
            // Tried again in an hour, not every poll.
            storage[deviceID] = (storage[deviceID]?.value ?? ImouStorage(status: "unknown"), .now)
            logger.debug("\(deviceID): no SD card status from the cloud: \(error)")
        }
    }

    /// Keeps the enableTypes a camera found missing, so its next start leaves their switches out.
    private func keepUnsupported(of camera: ImouCamera) async {
        let found = await camera.takeUnsupported()
        guard !found.isEmpty else { return }
        _ = unsupported.update(camera.accessoryID) { $0 = Set(($0 ?? []) + found).sorted() }
    }

    /// What the polls will cost a day, warned of above 15,000 (section 7.2), and the quota governor's spacing of the extra
    /// switches: read on every poll while the day stays under 15,000, else on one poll in `extrasEvery`.
    func estimateCalls(quiet: Bool = false) async {
        var base = 0, extras = 0, storageDevices = 0
        for cameras in camerasByDevice().values {
            base += 1 + (cameras.contains { $0.services.battery != nil } ? 1 : 0)
            for camera in cameras {
                let reads = await camera.pollReads()
                base += reads.base
                extras += reads.extras
            }
            if cameras.contains(where: { $0.features.storage }) { storageDevices += 1 }
        }
        let polls = 86_400 / configuration.pollSeconds
        var daily = base * polls + 144 + storageDevices * 2 * 24
        if let interval = configuration.alarmPollInterval, interval > 0 { daily += cameras.count * 86_400 / max(interval, 30) }
        let room = ImouUsage.warnAbove - daily
        if extras == 0 || extras * polls <= room {
            extrasEvery = 1
        } else {
            // Within the room left, else once an hour.
            extrasEvery = room > 0 ? (extras * polls + room - 1) / room : max(1, polls / 24)
        }
        daily += extras * polls / extrasEvery
        if daily > ImouUsage.warnAbove {
            logger.warning("These cameras and intervals cost about \(daily) IMOU cloud calls a day; the account's limit is 20,000: raise pollingInterval")
        } else if extrasEvery > 1, !quiet {
            logger.info("About \(daily) IMOU cloud calls a day: the extra switches are read on one poll in \(extrasEvery), to stay under 15,000")
        } else {
            logger.debug("About \(daily) IMOU cloud calls a day")
        }
    }

    // MARK: For tests

    func camera(_ accessoryID: String) -> ImouCamera? { cameras[accessoryID] }
}

/// An event stream's outage: logged once, over when a connection stays up; the backoff's attempt.
actor EventStreamOutage {
    private var down = false
    private var attempt = 0

    /// A connection stayed up: true when an outage was logged and is over.
    func steady() -> Bool {
        attempt = 0
        defer { down = false }
        return down
    }

    /// A connection failed: true when this starts an outage to log.
    func failed() -> Bool {
        defer { down = true }
        return !down
    }

    func nextAttempt() -> Int {
        defer { attempt += 1 }
        return attempt
    }
}

/// When a stream last sent something.
actor LastActivity {
    private var last = ContinuousClock.now
    func touch() { last = .now }
    func idle() -> Duration { .now - last }
}
