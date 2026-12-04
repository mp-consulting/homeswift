import Foundation
import HomeswiftNetwork
import HomeswiftPlugin
import NIOConcurrencyHelpers
import Testing

@testable import Homeswift
@testable import HomeswiftSwitchBot

/// The plugin on a bridge, against a fake cloud.
@Suite(.timeLimit(.minutes(1)))
struct SwitchBotPluginTests {
    let environment = TestEnvironment()

    static let meter = "SwitchBot:C271111EC0AB-Meter"
    static let curtain = "SwitchBot:E2F6032048AB-Curtain"
    static let bot = "SwitchBot:D1A2B3C4D5E6-Bot"
    static let plug = "SwitchBot:6055F92F0A1B-Plug Mini (US)"
    static let hub = "SwitchBot:FA7310762361-Hub 2"

    func statuses() {
        environment.cloud.setStatus("C271111EC0AB", #"{"deviceId":"C271111EC0AB","deviceType":"Meter","hubDeviceId":"FA7310762361","humidity":52,"temperature":26.1,"battery":87,"version":"V3.1"}"#)
        environment.cloud.setStatus("E2F6032048AB", #"{"deviceId":"E2F6032048AB","deviceType":"Curtain","calibrate":true,"group":false,"moving":false,"slidePosition":30,"battery":9,"lightLevel":"dim"}"#)
        environment.cloud.setStatus("D1A2B3C4D5E6", #"{"deviceId":"D1A2B3C4D5E6","deviceType":"Bot","power":"on","battery":100}"#)
        environment.cloud.setStatus("6055F92F0A1B", #"{"deviceId":"6055F92F0A1B","deviceType":"Plug Mini (US)","power":"off","voltage":120.1,"weight":0,"electricityOfDay":3,"electricCurrent":0}"#)
    }

    @Test func everyListedDeviceBecomesAnAccessory() async throws {
        let host = try await environment.start()
        #expect(await eventually { [Self.meter, Self.curtain, Self.bot, Self.plug, Self.hub].allSatisfy { host.accessory($0) != nil } })
        let meter = try #require(host.accessory(Self.meter))
        #expect(meter.information.characteristic(.manufacturer).value == "SwitchBot")
        #expect(meter.information.characteristic(.model).value == "SwitchBot MeterTH S1")
        #expect(meter.information.characteristic(.serialNumber).value == "C271111EC0AB")
        #expect(meter.service(.temperatureSensor) != nil && meter.service(.humiditySensor) != nil && meter.service(.battery) != nil)
        #expect(host.accessory(Self.bot)?.service(.switch)?.isPrimary == true)
        #expect(host.accessory(Self.plug)?.service(.outlet) != nil)
        let hub = try #require(host.accessory(Self.hub))
        #expect(hub.service(.lightSensor) != nil && hub.service(.battery) == nil)
        // The remotes: the TV on its own server, the air conditioner on the bridge.
        let plugin = try #require(environment.plugin)
        #expect(await eventually { await plugin.entries["02-202008110034-13-TV"] != nil })
        let tv = try #require(await plugin.entries["02-202008110034-13-TV"]?.hap)
        #expect(tv.service(.television) != nil && tv.service(.televisionSpeaker) != nil)
        #expect(host.accessory("SwitchBot:02-202102220012-55-Air Conditioner")?.service(.heaterCooler) != nil)
        await host.stop()
    }

    @Test func aListExposesOnlyWhatItNames() async throws {
        var settings = TestEnvironment.keys
        settings["options"] = ["devices": [
            ["deviceId": "C271111EC0AB", "configDeviceType": "Meter", "webhook": true, "hide_humidity": true],
            ["deviceId": "E2F6032048AB", "configDeviceType": "Curtain", "setOpenMode": "1", "set_minStep": 5],
            ["deviceId": "D1A2B3C4D5E6", "configDeviceType": "Bot", "type": "outlet", "mode": "press"],
        ]]
        let host = try await environment.start(settings)
        #expect(await eventually { [Self.meter, Self.curtain, Self.bot].allSatisfy { host.accessory($0) != nil } })
        #expect(await eventually { host.accessory("SwitchBot:02-202102220012-55-Air Conditioner") != nil })
        #expect(host.accessory(Self.plug) == nil && host.accessory(Self.hub) == nil)
        #expect(host.accessory(Self.meter)?.service(.humiditySensor) == nil)
        #expect(host.accessory(Self.bot)?.service(.outlet) != nil)
        await host.stop()
    }

    @Test func statusesReachHomeKit() async throws {
        statuses()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(Self.meter)?.service(.temperatureSensor)?[.currentTemperature]?.value.near(26.1) == true })
        let meter = try #require(host.accessory(Self.meter))
        #expect(meter.service(.humiditySensor)?[.currentRelativeHumidity]?.value.near(52) == true)
        #expect(meter.service(.battery)?[.batteryLevel]?.value == .int(87))
        #expect(meter.service(.battery)?[.statusLowBattery]?.value == .int(0))
        // The firmware comes with the status, set after the readings: waited for too.
        #expect(await eventually { meter.information.characteristic(.firmwareRevision).value == "3.1" })
        #expect(await eventually { host.accessory(Self.curtain)?.service(.windowCovering)?[.currentPosition]?.value == .int(70) })
        let curtain = try #require(host.accessory(Self.curtain))
        #expect(curtain.service(.windowCovering)?[.targetPosition]?.value == .int(70))
        #expect(curtain.service(.windowCovering)?[.positionState]?.value == .int(2))
        #expect(curtain.service(.battery)?[.statusLowBattery]?.value == .int(1))
        #expect(curtain.service(.lightSensor)?[.currentAmbientLightLevel]?.value.near(1) == true)
        #expect(await eventually { host.accessory(Self.bot)?.service(.switch)?[.on]?.value == .bool(true) })
        #expect(host.accessory(Self.plug)?.service(.outlet)?[.on]?.value == .bool(false))
        await host.stop()
    }

    @Test func curtainWritesSendItsPositions() async throws {
        statuses()
        var settings = TestEnvironment.keys
        settings["options"] = ["deviceConfig": ["Curtain": ["setOpenMode": "1"]]]
        let host = try await environment.start(settings)
        #expect(await eventually { host.accessory(Self.curtain)?.service(.windowCovering)?[.currentPosition]?.value == .int(70) })
        let target = try #require(host.accessory(Self.curtain)?.service(.windowCovering)?[.targetPosition])
        try await target.write(.int(100))
        #expect(await eventually { environment.cloud.commands(to: "E2F6032048AB").contains(Command(command: "setPosition", parameter: "0,1,0")) })
        try await target.write(.int(20))
        #expect(await eventually { environment.cloud.commands(to: "E2F6032048AB").contains(Command(command: "setPosition", parameter: "0,ff,80")) })
        await host.stop()
    }

    @Test func botAndPlugCommands() async throws {
        statuses()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(Self.plug)?.service(.outlet) != nil && host.accessory(Self.bot) != nil })
        try await host.accessory(Self.plug)!.service(.outlet)![.on]!.write(.bool(true))
        #expect(await eventually { environment.cloud.commands(to: "6055F92F0A1B") == [Command(command: "turnOn")] })
        #expect(await eventually { host.accessory(Self.bot)?.service(.switch)?[.on]?.value == .bool(true) })
        try await host.accessory(Self.bot)!.service(.switch)![.on]!.write(.bool(false))
        #expect(await eventually { environment.cloud.commands(to: "D1A2B3C4D5E6") == [Command(command: "turnOff")] })
        await host.stop()
    }

    @Test func lightsCoalesceAndConvert() async throws {
        environment.cloud.state.withLockedValue {
            $0.list = ["statusCode": 100, "body": ["deviceList": [["deviceId": "A1B2C3D4E5F6", "deviceName": "Bulb", "deviceType": "Color Bulb", "hubDeviceId": "000000000000"]]]]
        }
        environment.cloud.setStatus("A1B2C3D4E5F6", #"{"deviceId":"A1B2C3D4E5F6","deviceType":"Color Bulb","power":"on","brightness":80,"color":"255:0:0","colorTemperature":4000}"#)
        var settings = TestEnvironment.keys
        // A debounce long enough (0.5 s) for the three writes below to land in it on a slow machine.
        settings["options"] = ["pushRate": 50]
        let host = try await environment.start(settings, timeScale: 0.01)
        let id = "SwitchBot:A1B2C3D4E5F6-Color Bulb"
        #expect(await eventually { host.accessory(id)?.service(.lightbulb)?[.brightness]?.value == .int(80) })
        let light = try #require(host.accessory(id)?.service(.lightbulb))
        #expect(light[.on]?.value == .bool(true) && light[.hue]?.value.near(0) == true && light[.saturation]?.value.near(100) == true)
        #expect(light[.colorTemperature]?.value == .int(250))
        #expect(light.adaptiveLighting != nil)
        // A drag: one command, the last value's (which of the three lands last is the scheduler's).
        async let a: Void = light[.brightness]!.write(.int(30))
        async let b: Void = light[.brightness]!.write(.int(40))
        async let c: Void = light[.brightness]!.write(.int(50))
        _ = try await (a, b, c)
        let brightness: @Sendable () -> [Command] = { [environment] in environment.cloud.commands(to: "A1B2C3D4E5F6").filter { $0.command == "setBrightness" } }
        #expect(await eventually { brightness().count == 1 })
        #expect(["30", "40", "50"].contains(brightness().first?.parameter ?? ""))
        async let hue: Void = light[.hue]!.write(.int(120))
        async let saturation: Void = light[.saturation]!.write(.int(100))
        _ = try await (hue, saturation)
        #expect(await eventually { environment.cloud.commands(to: "A1B2C3D4E5F6").contains(Command(command: "setColor", parameter: "0:255:0")) })
        try await light[.colorTemperature]!.write(.int(370))
        #expect(await eventually { environment.cloud.commands(to: "A1B2C3D4E5F6").contains(Command(command: "setColorTemperature", parameter: "2703")) })
        await host.stop()
    }

    @Test func adaptiveLightingTurnsOffOnAWhiteSetElsewhere() async throws {
        environment.cloud.state.withLockedValue {
            $0.list = ["statusCode": 100, "body": ["deviceList": [["deviceId": "C0FFEE000001", "deviceName": "Ceiling", "deviceType": "Ceiling Light", "hubDeviceId": "000000000000"]]]]
        }
        environment.cloud.setStatus("C0FFEE000001", #"{"power":"on","brightness":60,"colorTemperature":4000}"#)
        let host = try await environment.start()
        let id = "SwitchBot:C0FFEE000001-Ceiling Light"
        #expect(await eventually { host.accessory(id)?.service(.lightbulb)?[.on]?.value == .bool(true) })
        let light = try #require(host.accessory(id)?.service(.lightbulb))
        #expect(light[.hue] == nil)
        let controller = try #require(light.adaptiveLighting)
        try await controller.activateForTesting()
        #expect(controller.isAdaptiveLightingActive)
        environment.cloud.setStatus("C0FFEE000001", #"{"power":"on","brightness":60,"colorTemperature":2700}"#)
        #expect(await eventually { !controller.isAdaptiveLightingActive })
        await host.stop()
    }

    @Test func anUnreachableDeviceShowsNoResponse() async throws {
        statuses()
        environment.cloud.state.withLockedValue { $0.unreachable = ["6055F92F0A1B"] }
        let host = try await environment.start()
        #expect(await eventually { host.accessory(Self.plug)?.isUnreachable == true })
        environment.cloud.state.withLockedValue { $0.unreachable = [] }
        #expect(await eventually { host.accessory(Self.plug)?.isUnreachable == false })
        await host.stop()
    }

    @Test func webhookEventsReachTheDevicesThatTakeThem() async throws {
        var settings = TestEnvironment.keys
        settings["options"] = [
            "webhookURL": "http://192.168.1.10:8790/switchbot",
            "deviceConfig": ["Meter": ["webhook": true], "Curtain": ["webhook": true]],
        ]
        let host = try await environment.start(settings, timeScale: 1)
        let plugin = try #require(environment.plugin)
        #expect(await eventually { await plugin.webhookListeningPort != nil })
        #expect(await eventually { environment.cloud.state.withLockedValue { $0.webhookActions == ["setupWebhook"] } })
        let port = try #require(await plugin.webhookListeningPort)
        let path = await plugin.webhookAddress(URL(string: "http://192.168.1.10:8790/switchbot")!).path
        #expect(path.hasPrefix("/switchbot/") && path.count > 40)
        let http = HTTPClient()
        func post(_ path: String, _ body: String, method: String = "POST") async throws -> NetResponse {
            try await http.send(NetRequest(method: method, url: URL(string: "http://127.0.0.1:\(port)\(path)")!, body: Data(body.utf8)))
        }
        #expect(try await post("/switchbot", "{}").status == 403)
        #expect(try await post(path, "{}", method: "GET").status == 403)
        let meterEvent = #"{"eventType":"changeReport","eventVersion":"1","context":{"deviceType":"WoMeter","deviceMac":"C271111EC0AB","temperature":78.8,"scale":"FAHRENHEIT","humidity":50,"battery":90,"timeOfSample":1730700000000}}"#
        let answer = try await post(path, meterEvent)
        #expect(answer.status == 200 && String(decoding: answer.body, as: UTF8.self) == "OK")
        #expect(await eventually { host.accessory(Self.meter)?.service(.temperatureSensor)?[.currentTemperature]?.value.near(26) == true })
        _ = try await post(path, #"{"eventType":"changeReport","context":{"deviceType":"WoCurtain","deviceMac":"E2F6032048AB","slidePosition":50,"battery":100}}"#)
        #expect(await eventually { host.accessory(Self.curtain)?.service(.windowCovering)?[.currentPosition]?.value == .int(50) })
        // The plug does not take webhooks.
        _ = try await post(path, #"{"eventType":"changeReport","context":{"deviceType":"WoPlugUS","deviceMac":"6055F92F0A1B","powerState":"ON"}}"#)
        #expect(try await post(path, String(repeating: "x", count: 70 * 1024)).status == 413)
        #expect(host.accessory(Self.plug)?.service(.outlet)?[.on]?.value == .bool(false))
        await host.stop()
        #expect(environment.cloud.state.withLockedValue { $0.webhookActions } == ["setupWebhook", "deleteWebhook"])
    }

    @Test func sensorWebhookContexts() async throws {
        let entry = DeviceInfo(id: "D8C1A2B3C4D5", deviceID: "D8C1A2B3C4D5-Contact Sensor", type: "Contact Sensor", name: "Door", options: DeviceOptions(), isRemote: false, firmware: "1.0")
        let contact = SensorAccessory(info: entry, family: .contact, co2Threshold: 1000, link: DeviceLink { _ in true }, debounce: .zero, logger: testLogger)
        let fields = try JSONValue(string: #"{"deviceType":"WoContact","deviceMac":"D8C1A2B3C4D5","detectionState":"DETECTED","doorMode":"IN_DOOR","brightness":"bright","openState":"timeOutNotClose","battery":80}"#)
        contact.show(fields.objectValue!, webhook: true)
        #expect(contact.contact?[.contactSensorState]?.value == .int(1))
        #expect(contact.motion?[.motionDetected]?.value == .bool(true))
        #expect(contact.lightSensor?[.currentAmbientLightLevel]?.value.near(6001) == true)
        let lockInfo = DeviceInfo(id: "F1E2D3C4B5A6", deviceID: "F1E2D3C4B5A6-Smart Lock", type: "Smart Lock", name: "Front", options: DeviceOptions(), isRemote: false, firmware: "1.0")
        let lock = LockAccessory(info: lockInfo, link: DeviceLink { _ in true }, debounce: .zero, logger: testLogger)
        lock.show(["lockState": "locked", "doorState": "closed", "battery": 64], webhook: false)
        #expect(lock.mechanism[.lockCurrentState]?.value == .int(1) && lock.mechanism[.lockTargetState]?.value == .int(1))
        #expect(lock.contact?[.contactSensorState]?.value == .int(0))
        lock.show(["lockState": "JAMMED", "battery": 50], webhook: true)
        #expect(lock.mechanism[.lockCurrentState]?.value == .int(2))
        #expect(lock.latch?[.on]?.isSecurityControl == true)
    }

    @Test func humidifierAndBlindTiltStatuses() async throws {
        let humidifier = HumidifierAccessory(
            info: DeviceInfo(id: "500291B269BE", deviceID: "500291B269BE-Humidifier", type: "Humidifier", name: "Humidifier", options: DeviceOptions(), isRemote: false, firmware: "1"),
            link: DeviceLink { _ in true }, debounce: .zero, logger: testLogger)
        humidifier.show(try JSONValue(string: #"{"power":"on","humidity":45,"temperature":22.5,"nebulizationEfficiency":60,"auto":false,"childLock":false,"sound":true,"lackWater":false}"#).objectValue!, webhook: false)
        #expect(humidifier.humidifier[.active]?.value == .int(1))
        #expect(humidifier.humidifier[.targetHumidifierDehumidifierState]?.value == .int(1))
        #expect(humidifier.humidifier[.relativeHumidityHumidifierThreshold]?.value.near(60) == true)
        #expect(humidifier.humidifier[.currentHumidifierDehumidifierState]?.value == .int(2))
        #expect(humidifier.humidifier[.waterLevel]?.value.near(100) == true)

        let sent = SentCommands()
        let blind = CoveringAccessory(
            info: DeviceInfo(id: "B0E9FE11A2C3", deviceID: "B0E9FE11A2C3-Blind Tilt", type: "Blind Tilt", name: "Blind", options: DeviceOptions(), isRemote: false, firmware: "1"),
            family: .blindTilt, link: DeviceLink { sent.append($0); return true }, debounce: .zero, updateRate: .seconds(5), logger: testLogger)
        blind.show(try JSONValue(string: #"{"calibrate":true,"battery":75,"direction":"up","slidePosition":75,"version":"V2.1"}"#).objectValue!, webhook: false)
        #expect(blind.covering[.currentPosition]?.value == .int(50))
        for (position, command) in [(100, Command(command: "fullyOpen")), (40, Command(command: "setPosition", parameter: "up;40")), (0, Command(command: "closeUp"))] {
            try await blind.covering[.targetPosition]!.write(.int(position))
            #expect(sent.all.last == command)
        }
    }
}

extension SwitchBotPluginTests {
    @Test func aBotThatOpensIsASecurityControl() {
        for (type, characteristic, secured) in [
            ("door", CharacteristicType.targetPosition, true), ("window", .targetPosition, true), ("windowcovering", .targetPosition, true),
            ("garagedoor", .targetDoorState, true), ("lock", .lockTargetState, true), ("switch", .on, false),
        ] {
            let info = DeviceInfo(id: "D1A2B3C4D5E6", deviceID: "D1A2B3C4D5E6-Bot", type: "Bot", name: "Bot", options: DeviceOptions(["type": .string(type)]), isRemote: false, firmware: "1")
            let bot = SwitchAccessory(info: info, family: .bot, link: DeviceLink { _ in true }, debounce: .zero, logger: testLogger)
            #expect(bot.control[characteristic]?.isSecurityControl == secured, "\(type)")
        }
    }

    /// The IR air conditioner through ClimateController: a turn-on goes alone, a mode and target go as one `setAll`, auto
    /// stays Auto with its range around the target, and the meter gives the room.
    @Test func anIRAirConditionerSendsWhatHomeKitAsks() async throws {
        let sent = SentCommands()
        let info = DeviceInfo(id: "02-1", deviceID: "02-1-Air Conditioner", type: "Air Conditioner", name: "AC", options: DeviceOptions(), isRemote: true, firmware: "1")
        let remote = RemoteAccessory(info: info, family: .airConditioner, link: DeviceLink { sent.append($0); return true }, settle: .milliseconds(10),
                                     meterTemperature: { 27 }, logger: testLogger)
        let service = remote.primary
        #expect(service[.targetHeaterCoolerState]?.type.validValues == [0, 1, 2])
        #expect(service[.active]?.value == .int(0) && service[.currentTemperature]?.value.near(27) == true)
        try await service.characteristic(.active).write(.int(1))
        #expect(sent.all == [Command(command: "turnOn")])
        async let mode: Void = service.characteristic(.targetHeaterCoolerState).write(.int(0))
        async let low: Void = service.characteristic(.heatingThresholdTemperature).write(.double(21))
        async let high: Void = service.characteristic(.coolingThresholdTemperature).write(.double(25))
        _ = try await (mode, low, high)
        #expect(sent.all.last == Command(command: "setAll", parameter: "25,1,1,on"))
        #expect(sent.all.count == 2)
        #expect(service[.targetHeaterCoolerState]?.value == .int(0))
        #expect(service[.heatingThresholdTemperature]?.value.near(21) == true && service[.coolingThresholdTemperature]?.value.near(25) == true)
        try await service.characteristic(.targetHeaterCoolerState).write(.int(1))
        #expect(sent.all.last == Command(command: "setAll", parameter: "23,5,1,on"))
        #expect(service[.currentHeaterCoolerState]?.value == .int(1))
    }

    /// After a restart the cached values are the air conditioner's state: Off is sent while it runs, not dropped as the
    /// default (off) it had before.
    @Test func anIRAirConditionerRestartsWithItsCachedState() async throws {
        let id = "SwitchBot:02-202102220012-55-Air Conditioner", device = "02-202102220012-55"
        let host = try await environment.start()
        #expect(await eventually { host.accessory(id) != nil })
        let plugin = try #require(environment.plugin)
        #expect(await eventually { await plugin.entries["02-202102220012-55-Air Conditioner"] != nil })
        let service = try #require(host.accessory(id)?.service(.heaterCooler))
        try await service.characteristic(.active).write(.int(1))
        try await service.characteristic(.targetHeaterCoolerState).write(.int(1))
        #expect(environment.cloud.commands(to: device).map(\.command) == ["turnOn", "setAll"])
        await host.stop()

        let again = try await environment.start()
        let restarted = try #require(environment.plugin)
        #expect(await eventually { await restarted.entries["02-202102220012-55-Air Conditioner"] != nil })
        let air = try #require(again.accessory(id)?.service(.heaterCooler))
        #expect(air[.active]?.value == .int(1) && air[.targetHeaterCoolerState]?.value == .int(1))
        try await air.characteristic(.active).write(.int(0))
        #expect(environment.cloud.commands(to: device).last == Command(command: "turnOff"))
        await again.stop()
    }

    @Test func aBotInPressModePressesAndReturnsToOff() async throws {
        let sent = SentCommands()
        let info = DeviceInfo(id: "D1A2B3C4D5E6", deviceID: "D1A2B3C4D5E6-Bot", type: "Bot", name: "Bot", options: DeviceOptions(["mode": "press"]), isRemote: false, firmware: "1")
        let bot = SwitchAccessory(info: info, family: .bot, link: DeviceLink { sent.append($0); return true }, debounce: .zero, logger: testLogger)
        let on = try #require(bot.control[.on])
        try await on.write(.bool(true))
        #expect(sent.all == [Command(command: "press")])
        #expect(await eventually { on.value == .bool(false) })
        // A stateful switch presses on a change, not with every status.
        let stateful = SwitchAccessory(
            info: DeviceInfo(id: "X", deviceID: "X-Bot", type: "Bot", name: "S", options: DeviceOptions(["type": "stateful"]), isRemote: false, firmware: "1"),
            family: .bot, link: DeviceLink { _ in true }, debounce: .zero, logger: testLogger)
        let presses = NIOLockedValueBox(0)
        stateful.control.characteristic(.programmableSwitchEvent).observe { _ in presses.withLockedValue { $0 += 1 } }
        for _ in 0..<3 { stateful.show(["power": "on"], webhook: false) }
        #expect(presses.withLockedValue { $0 } == 1)
    }

    @Test func aSentValueStaysWhileStatusesDoNotShowIt() async throws {
        let start = ContinuousClock.now, elapsed = NIOLockedValueBox(Duration.zero), log = LogRecorder()
        let held = WriteHold<String, Int>(hold: WriteHold<String, Int>.cloud) { start + elapsed.withLockedValue { $0 } }
        let info = DeviceInfo(id: "6055F92F0A1B", deviceID: "6055F92F0A1B-Plug Mini (US)", type: "Plug Mini (US)", name: "Desk Plug", options: DeviceOptions(), isRemote: false, firmware: "1")
        let plug = SwitchAccessory(info: info, family: .plug, link: DeviceLink(send: { _ in true }, held: held), debounce: .zero, logger: log.logger)
        let on = try #require(plug.control[.on])
        plug.show(["power": "off"], webhook: false)
        try await on.write(.bool(true))
        // The cloud still says off: what was sent stands while the hold lasts.
        elapsed.withLockedValue { $0 += .seconds(60) }
        plug.show(["power": "off"], webhook: false)
        #expect(on.value == .bool(true))
        // Over: the status wins, and the log says the plug did not take it.
        elapsed.withLockedValue { $0 += .seconds(31) }
        plug.show(["power": "off"], webhook: false)
        #expect(on.value == .bool(false))
        #expect(log.contains("Plug Mini (US) Desk Plug: did not take power on, it still reports off", level: .warning))
        // A status that shows it ends the hold: a change made elsewhere right after shows at once.
        try await on.write(.bool(true))
        plug.show(["power": "on"], webhook: false)
        plug.show(["power": "off"], webhook: false)
        #expect(on.value == .bool(false))

        // A light's brightness and a lock's state, the same way.
        let light = LightAccessory(
            info: DeviceInfo(id: "A1B2C3D4E5F6", deviceID: "A1B2C3D4E5F6-Color Bulb", type: "Color Bulb", name: "Bulb", options: DeviceOptions(), isRemote: false, firmware: "1"),
            link: DeviceLink(send: { _ in true }), debounce: .zero, logger: log.logger)
        light.show(["power": "on", "brightness": 80], webhook: false)
        try await light.lightbulb[.brightness]!.write(.int(30))
        light.show(["power": "on", "brightness": 80], webhook: false)
        #expect(light.lightbulb[.brightness]?.value == .int(30))
        let lock = LockAccessory(
            info: DeviceInfo(id: "F1E2D3C4B5A6", deviceID: "F1E2D3C4B5A6-Smart Lock", type: "Smart Lock", name: "Front", options: DeviceOptions(), isRemote: false, firmware: "1"),
            link: DeviceLink(send: { _ in true }), debounce: .zero, logger: log.logger)
        lock.show(["lockState": "locked"], webhook: false)
        try await lock.mechanism[.lockTargetState]!.write(.int(0))
        lock.show(["lockState": "locked"], webhook: false)
        #expect(lock.mechanism[.lockTargetState]?.value == .int(0))
    }

    @Test func aLockShowsWhatItReportsWhileItsTargetIsHeld() async throws {
        let sent = SentCommands()
        let lock = LockAccessory(
            info: DeviceInfo(id: "F1E2D3C4B5A6", deviceID: "F1E2D3C4B5A6-Smart Lock", type: "Smart Lock", name: "Front", options: DeviceOptions(), isRemote: false, firmware: "1"),
            link: DeviceLink { sent.append($0); return true }, debounce: .zero, logger: testLogger)
        lock.show(["lockState": "unlocked"], webhook: false)
        try await lock.mechanism[.lockTargetState]!.write(.int(1))
        #expect(sent.all == [Command(command: "lock")])
        // The cloud still says unlocked: the target stays locked, but Home is never told the door is locked before the
        // lock says so.
        lock.show(["lockState": "unlocked"], webhook: false)
        #expect(lock.mechanism[.lockTargetState]?.value == .int(1))
        #expect(lock.mechanism[.lockCurrentState]?.value == .int(0))
        // Jammed shows as jammed, the target still held.
        lock.show(["lockState": "jammed"], webhook: false)
        #expect(lock.mechanism[.lockCurrentState]?.value == .int(2) && lock.mechanism[.lockTargetState]?.value == .int(1))
        lock.show(["lockState": "locked"], webhook: false)
        #expect(lock.mechanism[.lockCurrentState]?.value == .int(1) && lock.mechanism[.lockTargetState]?.value == .int(1))
    }

    @Test func aWebhookEndsTheHold() async throws {
        let start = ContinuousClock.now
        let held = WriteHold<String, Int>(hold: WriteHold<String, Int>.cloud) { start }
        let link = DeviceLink(send: { _ in true }, held: held)
        let info = DeviceInfo(id: "6055F92F0A1B", deviceID: "6055F92F0A1B-Plug Mini (US)", type: "Plug Mini (US)", name: "Desk Plug", options: DeviceOptions(), isRemote: false, firmware: "1")
        let plug = SwitchAccessory(info: info, family: .plug, link: link, debounce: .zero, logger: testLogger)
        let on = try #require(plug.control[.on])
        plug.show(["power": "off"], webhook: false)
        try await on.write(.bool(true))
        plug.show(["power": "off"], webhook: false)
        #expect(on.value == .bool(true) && held.isHolding("power"))
        // The plug's own webhook says off (turned off at the plug): it shows at once, and later statuses are not held.
        plug.show(["power": "off"], webhook: true)
        #expect(on.value == .bool(false) && !held.isHoldingAny)
        plug.show(["power": "off"], webhook: false)
        #expect(on.value == .bool(false))

        // A lock's webhook the same way.
        let lockHeld = WriteHold<String, Int>(hold: WriteHold<String, Int>.cloud) { start }
        let lock = LockAccessory(
            info: DeviceInfo(id: "F1E2D3C4B5A6", deviceID: "F1E2D3C4B5A6-Smart Lock", type: "Smart Lock", name: "Front", options: DeviceOptions(), isRemote: false, firmware: "1"),
            link: DeviceLink(send: { _ in true }, held: lockHeld), debounce: .zero, logger: testLogger)
        lock.show(["lockState": "locked"], webhook: false)
        try await lock.mechanism[.lockTargetState]!.write(.int(0))
        #expect(lockHeld.isHolding("state"))
        lock.show(["lockState": "locked"], webhook: true)
        #expect(lock.mechanism[.lockTargetState]?.value == .int(1) && !lockHeld.isHoldingAny)
    }

    @Test func aStatusLandingDuringASlowSendDoesNotUndoIt() async throws {
        let (gate, open) = AsyncStream.makeStream(of: Void.self)
        let started = NIOLockedValueBox(false)
        let held = WriteHold<String, Int>(hold: WriteHold<String, Int>.cloud)
        let info = DeviceInfo(id: "6055F92F0A1B", deviceID: "6055F92F0A1B-Plug Mini (US)", type: "Plug Mini (US)", name: "Desk Plug", options: DeviceOptions(), isRemote: false, firmware: "1")
        let plug = SwitchAccessory(info: info, family: .plug, link: DeviceLink(send: { _ in
            started.withLockedValue { $0 = true }
            for await _ in gate { break }
            return true
        }, held: held), debounce: .zero, logger: testLogger)
        let on = try #require(plug.control[.on])
        plug.show(["power": "off"], webhook: false)
        let writing = Task { try await on.write(.bool(true)) }
        #expect(await eventually { started.withLockedValue { $0 } })
        // The cloud's answer is on its way; a poll lands meanwhile, still saying off.
        plug.show(["power": "off"], webhook: false)
        #expect(on.value == .bool(true))
        open.yield()
        try await writing.value
        plug.show(["power": "off"], webhook: false)
        #expect(on.value == .bool(true) && held.isHolding("power"))
    }

    @Test func aPollAfterACommandDoesNotUndoIt() async throws {
        statuses()
        let host = try await environment.start()
        let plugin = try #require(environment.plugin)
        let id = "6055F92F0A1B-Plug Mini (US)"
        #expect(await eventually { host.accessory(Self.plug)?.service(.outlet) != nil })
        let on = try #require(host.accessory(Self.plug)?.service(.outlet)?[.on])
        try await on.write(.bool(true))
        #expect(environment.cloud.commands(to: "6055F92F0A1B") == [Command(command: "turnOn")])
        // The cloud's status still says off.
        _ = await plugin.poll(id)
        #expect(on.value == .bool(true))
        environment.holdShift.withLockedValue { $0 += .seconds(91) }
        _ = await plugin.poll(id)
        // Over (its warning is aSentValueStaysWhileStatusesDoNotShowIt's): the status wins.
        #expect(on.value == .bool(false))
        await host.stop()
    }

    @Test func theWebhookSegmentMovesIntoTheVault() async throws {
        // An earlier build's plain file, in the instance's storage directory.
        let storage = environment.directory.appendingPathComponent("plugins/SwitchBot-SwitchBot")
        try FileManager.default.createDirectory(at: storage, withIntermediateDirectories: true)
        let segment = String(repeating: "a", count: 43)
        try Data(#"{"segment":"\#(segment)"}"#.utf8).write(to: storage.appendingPathComponent("webhook.json"))
        let host = try await environment.start()
        let plugin = try #require(environment.plugin)
        let path = await plugin.webhookAddress(URL(string: "http://h:1/switchbot/")!).path
        #expect(path == "/switchbot/\(segment)")
        #expect(!FileManager.default.fileExists(atPath: storage.appendingPathComponent("webhook.json").path))
        let again = await plugin.webhookAddress(URL(string: "http://h:1/switchbot")!).path
        #expect(again == path)
        await host.stop()
    }
}

/// The commands an accessory sent, for tests without a host.
final class SentCommands: Sendable {
    private let box = NIOLockedValueBox<[Command]>([])
    func append(_ commands: [Command]) { box.withLockedValue { $0 += commands } }
    var all: [Command] { box.withLockedValue { $0 } }
}
