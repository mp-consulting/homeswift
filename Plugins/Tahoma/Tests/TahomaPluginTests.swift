import Foundation
import HomeswiftAI
import HomeswiftNetwork
import HomeswiftPlugin
import Testing

@testable import Homeswift
@testable import HomeswiftTahoma

@Suite(.timeLimit(.minutes(1)))
struct TahomaPluginTests {
    @Test func theSetupBecomesAccessories() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(heater) != nil })
        let accessory = try #require(host.accessory(shutter))
        let covering = try #require(accessory.service(.windowCovering))
        #expect(covering.isPrimary)
        #expect(covering.characteristic(.currentPosition).value == 70)
        #expect(covering.characteristic(.targetPosition).value == 70)
        #expect(covering[.obstructionDetected] != nil)
        #expect(covering[TahomaCharacteristics.my] == nil)
        #expect(accessory.information.characteristic(.serialNumber).value == "io:7654321")
        #expect(accessory.information.characteristic(.manufacturer).value == "Somfy")
        #expect(accessory.information.characteristic(.model).value == "RollerShutter")

        let blind = try #require(host.accessory(kitchenBlind)?.service(.windowCovering))
        #expect(blind[TahomaCharacteristics.my] != nil)
        #expect(blind[.obstructionDetected] == nil)

        let thermostat = try #require(host.accessory(heater)?.service(.thermostat))
        #expect(thermostat.characteristic(.targetHeatingCoolingState).value == .int(HAP.heat))
        #expect(thermostat.characteristic(.currentHeatingCoolingState).value == .int(HAP.heat))
        #expect(thermostat[TahomaCharacteristics.prog]?.value == true)
        #expect(thermostat.characteristic(.targetTemperature).value.doubleValue == 20.5)
        #expect(abs((thermostat.characteristic(.currentTemperature).value.doubleValue ?? 0) - 20.5) < 0.01)
        #expect(thermostat.characteristic(.targetHeatingCoolingState).type.validValues == [HAP.off, HAP.heat, HAP.auto])
        #expect(host.accessory(heaterSensor) == nil)
        await host.stop()
    }

    @Test func aWriteBecomesTheSpecsExecution() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(shutter) != nil })
        let target = try #require(host.accessory(shutter)?.service(.windowCovering)?[.targetPosition])
        try await target.writeFromHomeKit(60)
        let apply = try #require(environment.server.applies.first)
        let expected = try JSONValue(string: #"""
        { "label": "Living room shutter - Close 40% - HomeKit",
          "actions": [ { "deviceURL": "io://1234-5678-9012/7654321", "commands": [ { "type": 1, "name": "setClosure", "parameters": [40] } ] } ],
          "metadata": null }
        """#)
        #expect(apply.body == expected)
        #expect(apply.path.hasSuffix("/exec/apply"))
        await host.stop()
    }

    @Test func slidersAndDevicesAreCoalesced() async throws {
        // At full scale: 500 ms of quiet before a slider's command, 100 ms to gather devices: room enough on a loaded
        // machine for a 10 ms drag to stay one command and two writes made together to stay one execution.
        let environment = TestEnvironment(timeScale: 1)
        let host = try await environment.start()
        #expect(await eventually { host.accessory(kitchenBlind) != nil })
        let shutterTarget = try #require(host.accessory(shutter)?.service(.windowCovering)?[.targetPosition])
        let blindTarget = try #require(host.accessory(kitchenBlind)?.service(.windowCovering)?[.targetPosition])
        // A drag: many writes, one command.
        await writeInOrder([10, 20, 30, 40, 55].map { (shutterTarget, .int($0)) }, spacing: .milliseconds(2))
        #expect(environment.server.applies.count == 1)
        #expect(environment.server.applies.first?.body?["actions"]?[0]?["commands"]?[0]?["parameters"] == [45])
        // Two devices together: one execution.
        await writeInOrder([(shutterTarget, 100), (blindTarget, 100)], spacing: .zero)
        let scene = try #require(environment.server.applies.last?.body)
        #expect(scene["label"] == "Execute scene (2 devices) - HomeKit")
        #expect(scene["actions"]?.arrayValue?.count == 2)
        #expect(environment.server.applies.count == 2)
        await host.stop()
    }

    @Test func pollingAsksOncePerCycle() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        // pollingPeriod 10 s at a hundredth: a fetch every 0.1 s.
        #expect(await eventually { environment.server.requests("/fetch").count >= 5 })
        #expect(environment.server.requests("/events/register").count == 1)
        #expect(environment.server.requests("/setup/devices", method: "GET").count == 1)
        #expect(environment.server.tokenRequests.count == 1)
        #expect(environment.server.requests("/login").isEmpty)
        let fetches = environment.server.requests("/fetch").count
        let others = environment.server.requests.count - fetches
        #expect(others == 4, "login, devices, location, register and nothing else: \(environment.server.requests.map(\.path))")
        await host.stop()
    }

    @Test func executionEventsReachHomeKit() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(shutter) != nil })
        let covering = try #require(host.accessory(shutter)?.service(.windowCovering))
        try await covering.characteristic(.targetPosition).writeFromHomeKit(60)
        // The id the gateway gave this command, once it went out (it is debounced): not assumed to be the first.
        #expect(await eventually { environment.server.execID(for: shutter) != nil })
        let execID = try #require(environment.server.execID(for: shutter))
        environment.server.queue([["name": "ExecutionStateChangedEvent", "execId": .string(execID), "newState": "IN_PROGRESS", "timeToNextState": 0]])
        #expect(await eventually { covering.characteristic(.positionState).value == .int(HAP.decreasing) })
        environment.server.queue([
            ["name": "DeviceStateChangedEvent", "deviceURL": .string(shutter), "deviceStates": [["name": "core:ClosureState", "type": 1, "value": 40]]],
            ["name": "ExecutionStateChangedEvent", "execId": .string(execID), "newState": "COMPLETED", "timeToNextState": -1],
        ])
        #expect(await eventually { covering.characteristic(.positionState).value == .int(HAP.stopped) })
        // The batch's position may land a moment after its stop on a loaded runner.
        #expect(await eventually { covering.characteristic(.currentPosition).value == 60 })
        #expect(covering.characteristic(.targetPosition).value == 60)
        #expect(covering.characteristic(.obstructionDetected).value == false)
        #expect(await environment.plugin?.executions.inFlight == 0)

        try await covering.characteristic(.targetPosition).writeFromHomeKit(20)
        environment.server.queue([[
            "name": "ExecutionStateChangedEvent", "execId": "exec-2", "newState": "FAILED", "timeToNextState": -1,
            "failureType": "WHILEEXEC_BLOCKED_BY_HAZARD", "failedCommands": [["deviceURL": .string(shutter), "command": ["name": "setClosure"]]],
        ]])
        #expect(await eventually { covering.characteristic(.obstructionDetected).value == true })
        #expect(covering.characteristic(.positionState).value == .int(HAP.stopped))
        await host.stop()
    }

    @Test func aStatelessTimedMoveStopsItself() async throws {
        let environment = TestEnvironment()
        var settings = TestEnvironment.account
        settings["devicesConfig"] = [["key": "Kitchen blind", "movementDuration": 20]]
        let host = try await environment.start(settings: settings)
        #expect(await eventually { host.accessory(kitchenBlind) != nil })
        let blind = try #require(host.accessory(kitchenBlind)?.service(.windowCovering))
        try await blind.characteristic(.targetPosition).writeFromHomeKit(100)
        #expect(environment.server.applies.last?.body?["actions"]?[0]?["commands"]?[0]?["name"] == "open")
        try await blind.characteristic(.targetPosition).writeFromHomeKit(0)
        #expect(environment.server.applies.last?.body?["actions"]?[0]?["commands"]?[0]?["name"] == "close")
        blind.characteristic(.currentPosition).value = 0
        try await blind.characteristic(.targetPosition).writeFromHomeKit(40)
        let move = try #require(environment.server.applies.last?.body)
        #expect(move["actions"]?[0]?["commands"]?[0]?["name"] == "open")
        environment.server.queue([
            ["name": "ExecutionStateChangedEvent", "execId": "exec-1", "newState": "COMPLETED", "timeToNextState": -1],
            ["name": "ExecutionStateChangedEvent", "execId": "exec-2", "newState": "COMPLETED", "timeToNextState": -1],
            ["name": "ExecutionStateChangedEvent", "execId": "exec-3", "newState": "IN_PROGRESS", "timeToNextState": 0],
            ["name": "ExecutionStateChangedEvent", "execId": "exec-3", "newState": "COMPLETED", "timeToNextState": -1],
        ])
        // 8000 ms at a hundredth, then `stop` alone (the move had ended).
        #expect(await eventually { environment.server.applies.last?.body?["actions"]?[0]?["commands"]?[0]?["name"] == "stop" })
        #expect(blind.characteristic(.currentPosition).value == 40)
        await host.stop()
    }

    @Test func venetianAlarmAndWaterHeaterCommands() async throws {
        let server = FakeOverkiz(devices: [
            FakeOverkiz.device(
                "io://1234-5678-9012/100", label: "Blind", uiClass: "ExteriorVenetianBlind", widget: "PositionableExteriorVenetianBlind",
                commands: ["setClosureAndOrientation", "setClosure", "setOrientation"],
                states: [("core:ClosureState", 1, 50), ("core:SlateOrientationState", 1, 30)]),
            FakeOverkiz.device(
                "internal://1234-5678-9012/alarm/0", label: "Alarm", uiClass: "Alarm", widget: "TSKAlarmController_unused", commands: ["alarmZoneOn"],
                states: [("core:ActiveZonesState", 3, "")]),
            FakeOverkiz.device(
                "io://1234-5678-9012/200", label: "Water", uiClass: "WaterHeatingSystem", widget: "DomesticHotWaterProduction",
                controllable: "io:AtlanticDomesticHotWaterProductionV2_SPLIT_IOComponent", commands: ["setCurrentOperatingMode", "setDHWMode"],
                states: [("core:OperatingModeState", 11, ["relaunch": "off", "absence": "off"]), ("io:DHWModeState", 3, "autoMode")]),
        ])
        let environment = TestEnvironment(server: server)
        let host = try await environment.start()
        #expect(await eventually { host.accessory("io://1234-5678-9012/200") != nil })

        let blind = try #require(host.accessory("io://1234-5678-9012/100")?.service(.windowCovering))
        #expect(blind.characteristic(.currentHorizontalTiltAngle).value == -36)
        try await blind.characteristic(.targetHorizontalTiltAngle).writeFromHomeKit(0)
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "setClosureAndOrientation", "parameters": [50, 50]]])
        try await blind.characteristic(.targetPosition).writeFromHomeKit(100)
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "setClosureAndOrientation", "parameters": [0, 50]]])

        let alarm = try #require(host.accessory("internal://1234-5678-9012/alarm/0")?.service(.securitySystem))
        #expect(alarm.characteristic(.securitySystemTargetState).isSecurityControl)
        try await alarm.characteristic(.securitySystemTargetState).writeFromHomeKit(.int(HAP.night))
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "alarmZoneOn", "parameters": ["B"]]])

        let water = try #require(host.accessory("io://1234-5678-9012/200")?.service(.thermostat))
        #expect(water.characteristic(.targetHeatingCoolingState).value == .int(HAP.auto))
        try await water.characteristic(.targetHeatingCoolingState).writeFromHomeKit(.int(HAP.off))
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "setCurrentOperatingMode", "parameters": [["relaunch": "off", "absence": "on"]]]])
        // An object state changes too.
        server.queue([["name": "DeviceStateChangedEvent", "deviceURL": "io://1234-5678-9012/200",
                       "deviceStates": [["name": "core:OperatingModeState", "type": 11, "value": ["relaunch": "off", "absence": "on"]]]]])
        #expect(await eventually { water.characteristic(.currentHeatingCoolingState).value == .int(HAP.off) })
        await host.stop()
    }

    @Test func thermostatsAreMappedByTheClimateController() async throws {
        let radiatorURL = "io://1234-5678-9012/400", heatPumpURL = "io://1234-5678-9012/401"
        let server = FakeOverkiz(devices: [
            FakeOverkiz.device(
                radiatorURL, label: "Radiator", uiClass: "HeatingSystem", widget: "AtlanticElectricalHeater", commands: ["setHeatingLevel"],
                states: [("io:TargetHeatingLevelState", 3, "comfort")]),
            FakeOverkiz.device(
                heatPumpURL, label: "Heat pump", uiClass: "HitachiHeatingSystem", widget: "HitachiAirToAirHeatPump", commands: ["globalControl"],
                states: [("ovp:MainOperationState", 3, "on"), ("ovp:ModeChangeState", 3, "heating"), ("core:TargetTemperatureState", 2, 21),
                         ("ovp:RoomTemperatureState", 2, 19)]),
        ])
        // At full scale: 500 ms of gathering, room enough on a loaded machine for a mode and a target written 1 ms apart
        // to stay one globalControl (at 0.01, a 5 ms stall between them made two).
        let environment = TestEnvironment(server: server, timeScale: 1)
        let host = try await environment.start()
        #expect(await eventually { host.accessory(heatPumpURL) != nil })

        // A pilot wire heater's target snaps to a level, shown with the level's mode.
        let radiator = try #require(host.accessory(radiatorURL)?.service(.thermostat))
        #expect(radiator.characteristic(.targetHeatingCoolingState).value == .int(HAP.heat))
        #expect(radiator.characteristic(.targetTemperature).value.doubleValue == 19)
        try await radiator.characteristic(.targetTemperature).writeFromHomeKit(.double(16))
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "setHeatingLevel", "parameters": ["eco"]]])
        #expect(await eventually {
            radiator.characteristic(.targetTemperature).value.doubleValue == 17 && radiator.characteristic(.targetHeatingCoolingState).value == .int(HAP.cool)
        })
        try await radiator.characteristic(.targetHeatingCoolingState).writeFromHomeKit(.int(HAP.off))
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "setHeatingLevel", "parameters": ["off"]]])
        #expect(radiator.characteristic(.targetHeatingCoolingState).value == .int(HAP.off))

        // A Hitachi heat pump sends a mode and a target written together as one globalControl.
        let heatPump = try #require(host.accessory(heatPumpURL)?.service(.thermostat))
        #expect(heatPump.characteristic(.targetHeatingCoolingState).value == .int(HAP.heat))
        #expect(heatPump.characteristic(.currentHeatingCoolingState).value == .int(HAP.heat))
        let applies = server.applies.count
        await writeInOrder([(heatPump.characteristic(.targetHeatingCoolingState), .int(HAP.cool)),
                            (heatPump.characteristic(.targetTemperature), .double(24))], spacing: .milliseconds(1))
        #expect(await eventually { server.applies.count == applies + 1 })
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"]
            == [["type": 1, "name": "globalControl", "parameters": ["on", 24, "auto", "cooling", "manu"]]])
        await host.stop()
    }

    /// A HeatingSystem's states never name its mode: a completed execution is its mode and power until they do, so a
    /// state shown afterwards keeps Auto, and Off is sent. After a restart, the cached mode is the device's.
    @Test func aHeatingSystemKeepsTheModeItWasSent() async throws {
        let url = "io://1234-5678-9012/410"
        let server = FakeOverkiz(devices: [
            FakeOverkiz.device(url, label: "Floor", uiClass: "HeatingSystem", widget: "SomeHeatingSystem", commands: ["auto", "off", "setTargetTemperature"],
                               states: [("core:TargetTemperatureState", 2, 20), ("core:TemperatureState", 2, 19)]),
        ])
        let environment = TestEnvironment(server: server)
        let host = try await environment.start()
        #expect(await eventually { host.accessory(url) != nil })
        let thermostat = try #require(host.accessory(url)?.service(.thermostat))
        let state = thermostat.characteristic(.targetHeatingCoolingState)
        try await state.writeFromHomeKit(.int(HAP.auto))
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "auto", "parameters": []]])
        let execID = try #require(server.execID(for: url))
        server.queue([
            ["name": "ExecutionStateChangedEvent", "execId": .string(execID), "newState": "COMPLETED", "timeToNextState": -1],
            ["name": "DeviceStateChangedEvent", "deviceURL": .string(url), "deviceStates": [["name": "core:TemperatureState", "type": 2, "value": 18]]],
        ])
        #expect(await eventually { thermostat.characteristic(.currentTemperature).value.doubleValue == 18 })
        #expect(state.value == .int(HAP.auto))
        try await state.writeFromHomeKit(.int(HAP.off))
        #expect(server.applies.last?.body?["actions"]?[0]?["commands"] == [["type": 1, "name": "off", "parameters": []]])
        let offID = try #require(server.execID(for: url))
        server.queue([["name": "ExecutionStateChangedEvent", "execId": .string(offID), "newState": "COMPLETED", "timeToNextState": -1]])
        #expect(await eventually { await environment.plugin?.executions.inFlight == 0 })
        try await state.writeFromHomeKit(.int(HAP.auto))
        let onID = try #require(server.execID(for: url))
        server.queue([["name": "ExecutionStateChangedEvent", "execId": .string(onID), "newState": "COMPLETED", "timeToNextState": -1]])
        #expect(await eventually { await environment.plugin?.executions.inFlight == 0 })
        await host.stop()

        // Restarted: the cached Auto stands through the states, and Off is sent.
        let again = try await environment.start()
        // The cached accessory is there at once: the plugin's, built on it, once the devices are listed.
        #expect(await eventually { await environment.plugin?.mappers[url] != nil })
        let restarted = try #require(again.accessory(url)?.service(.thermostat))
        #expect(restarted.characteristic(.targetHeatingCoolingState).value == .int(HAP.auto))
        let applies = server.applies.count
        try await restarted.characteristic(.targetHeatingCoolingState).writeFromHomeKit(.int(HAP.off))
        #expect(server.applies.count == applies + 1)
        await again.stop()
    }

    /// A stateless thermostat shows what it was sent once the execution completed, heating in auto.
    @Test func aStatelessThermostatHeatsWhenSentAuto() async throws {
        let url = "io://1234-5678-9012/411"
        let server = FakeOverkiz(devices: [
            FakeOverkiz.device(url, label: "Panel", uiClass: "HeatingSystem", widget: "SomeHeatingSystem", commands: ["auto", "off", "setTargetTemperature"]),
        ])
        let environment = TestEnvironment(server: server)
        let host = try await environment.start()
        #expect(await eventually { host.accessory(url) != nil })
        let thermostat = try #require(host.accessory(url)?.service(.thermostat))
        try await thermostat.characteristic(.targetHeatingCoolingState).writeFromHomeKit(.int(HAP.auto))
        let execID = try #require(server.execID(for: url))
        server.queue([["name": "ExecutionStateChangedEvent", "execId": .string(execID), "newState": "COMPLETED", "timeToNextState": -1]])
        #expect(await eventually { thermostat.characteristic(.currentHeatingCoolingState).value == .int(HAP.heat) })
        #expect(thermostat.characteristic(.targetHeatingCoolingState).value == .int(HAP.auto))
        await host.stop()
    }

    /// A pilot wire heater's snapped target is shown, not taken for the device's: a failed execution shows the device's
    /// level again.
    @Test func aFailedSnapShowsThePilotWireLevelAgain() async throws {
        let url = "io://1234-5678-9012/412"
        let server = FakeOverkiz(devices: [
            FakeOverkiz.device(url, label: "Radiator", uiClass: "HeatingSystem", widget: "AtlanticElectricalHeater", commands: ["setHeatingLevel"],
                               states: [("io:TargetHeatingLevelState", 3, "comfort")]),
        ])
        let environment = TestEnvironment(server: server)
        let host = try await environment.start()
        #expect(await eventually { host.accessory(url) != nil })
        let radiator = try #require(host.accessory(url)?.service(.thermostat))
        try await radiator.characteristic(.targetTemperature).writeFromHomeKit(.double(16))
        #expect(await eventually {
            radiator.characteristic(.targetTemperature).value.doubleValue == 17 && radiator.characteristic(.targetHeatingCoolingState).value == .int(HAP.cool)
        })
        let execID = try #require(server.execID(for: url))
        server.queue([["name": "ExecutionStateChangedEvent", "execId": .string(execID), "newState": "FAILED", "timeToNextState": -1,
                       "failureType": "CMDCANCELLED", "failedCommands": [["deviceURL": .string(url), "command": ["name": "setHeatingLevel"]]]]])
        #expect(await eventually {
            radiator.characteristic(.targetTemperature).value.doubleValue == 19 && radiator.characteristic(.targetHeatingCoolingState).value == .int(HAP.heat)
        })
        await host.stop()
    }

    @Test func exclusionsAndUnsupportedDevicesAreLeftOut() async throws {
        let server = FakeOverkiz(devices: .array((FakeOverkiz.setupExcerpt.arrayValue ?? []) + [
            FakeOverkiz.device("internal://1234-5678-9012/pod/0", label: "Box", uiClass: "Pod", widget: "Pod"),
            FakeOverkiz.device("io://1234-5678-9012/300", label: "Thing", uiClass: "SomethingNew", widget: "NewWidget"),
        ]))
        let environment = TestEnvironment(server: server)
        var settings = TestEnvironment.account
        settings["exclude"] = ["rts", "Bathroom heater"]
        let host = try await environment.start(settings: settings)
        #expect(await eventually { host.accessory(shutter) != nil })
        #expect(host.accessory(kitchenBlind) == nil)
        #expect(host.accessory(heater) == nil)
        #expect(host.accessory("internal://1234-5678-9012/pod/0") == nil)
        #expect(host.accessory("io://1234-5678-9012/300") == nil)
        await host.stop()
    }

    @Test func optionsMergeInTheirOrder() async throws {
        let environment = TestEnvironment()
        var settings = TestEnvironment.account
        settings["devicesConfig"] = [
            ["key": "Living room shutter", "defaultPosition": 30], ["key": "RollerShutter", "defaultPosition": 10, "reverse": true],
            ["key": "PositionableRollerShutter", "defaultPosition": 20], ["key": "3892b52a-cffc-5c6b-92ed-821149e1148c", "cycleDuration": 9],
        ]
        settings["_accessories"] = [shutter: ["defaultPosition": 40]]
        let host = try await environment.start(settings: settings)
        #expect(await eventually { host.accessory(shutter) != nil })
        let device = OverkizDevice.list(FakeOverkiz.setupExcerpt)[0]
        let options = try #require(await environment.plugin?.options(for: device))
        #expect(options.reverse)
        #expect(options.defaultPosition == 40)
        await host.stop()
    }

    @Test func aScenarioRunsAndTurnsOff() async throws {
        let server = FakeOverkiz()
        server.setScenarios([["oid": "s-1", "label": "Good night"], ["oid": "s-2", "label": "internal:x"], ["oid": "s-3", "label": ""]])
        let environment = TestEnvironment(server: server)
        var settings = TestEnvironment.account
        settings["exposeScenarios"] = true
        let host = try await environment.start(settings: settings)
        #expect(await eventually { host.accessory("scene:s-1") != nil })
        #expect(host.accessory("scene:s-2") == nil)
        let power = try #require(host.accessory("scene:s-1")?.service(.switch)?[.on])
        try await power.writeFromHomeKit(true)
        #expect(server.requests("/exec/s-1", method: "POST").count == 1)
        server.queue([["name": "ExecutionStateChangedEvent", "execId": "scene-exec-1", "newState": "COMPLETED", "timeToNextState": -1]])
        #expect(await eventually { power.value == false })
        await host.stop()
    }

    /// An Excluded scenario, or one `exclude` names, is still listed: the person includes it again from Add accessories.
    @Test func anExcludedScenarioIsStillListed() async throws {
        let server = FakeOverkiz()
        server.setScenarios([["oid": "s-1", "label": "Good night"], ["oid": "s-2", "label": "Morning"]])
        let environment = TestEnvironment(server: server)
        var settings = TestEnvironment.account
        settings["exposeScenarios"] = true
        settings["exclude"] = ["Morning"]
        settings["_accessories"] = ["scene:s-1": ["excluded": true]]
        let host = try await environment.start(settings: settings)
        #expect(await eventually { host.accessory(heater) != nil })
        #expect(host.accessory("scene:s-1") == nil && host.accessory("scene:s-2") == nil)
        let found = try await environment.plugin?.discover() ?? []
        #expect(found.filter { $0.kind == "scenario" }.map(\.deviceID) == ["scene:s-1", "scene:s-2"])
        #expect(found.first { $0.deviceID == "scene:s-2" }?.excludedBySettings == true)
        // `exclude` naming a scenario moves to its Accessory Settings.
        let block = await environment.plugin?.canonicalSettings(["platform": "Tahoma", "exclude": ["Morning"]])
        #expect(block?["_accessories"]?["scene:s-2"]?["excluded"] == true)
        await host.stop()
    }

    @Test func anExecutionWithoutEventsTimesOut() async throws {
        // The plugin's 120 s at the time scale: 1.2 s.
        let environment = TestEnvironment(executionTimeout: nil)
        let host = try await environment.start()
        #expect(await eventually { host.accessory(shutter) != nil })
        let covering = try #require(host.accessory(shutter)?.service(.windowCovering))
        try await covering.characteristic(.targetPosition).writeFromHomeKit(50)
        #expect(await environment.plugin?.executions.inFlight == 1)
        // 2 minutes at a hundredth.
        #expect(await eventually { await environment.plugin?.executions.inFlight == 0 })
        await host.stop()
    }

    @Test func aFullQueueIsTriedAgain() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(shutter) != nil })
        await environment.plugin?.executions.setLanguage(nil)
        environment.server.failApplies([400])
        let covering = try #require(host.accessory(shutter)?.service(.windowCovering))
        try await covering.characteristic(.targetPosition).writeFromHomeKit(100)
        #expect(environment.server.applies.count == 2)
        await host.stop()
    }

    @Test func anUnconfiguredBlockCostsNothing() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start(settings: [:])
        try await Task.sleep(for: .milliseconds(100))
        #expect(environment.server.requests.isEmpty)
        await host.stop()
    }

    @Test func aRefusedPasswordNeedsAuthorization() async throws {
        let environment = TestEnvironment()
        environment.server.setPassword("changed")
        let host = try await environment.start()
        #expect(await eventually { await environment.plugin?.context.accountRefusal != nil })
        #expect(environment.server.tokenRequests.count == 1)
        await host.stop()
    }

    @Test func theLocalAPIFindsTheGatewayByItsPIN() async throws {
        let environment = TestEnvironment(gateways: [
            GatewayAnnouncement(name: "gateway-9999-9999-9999", pin: "9999-9999-9999", address: "192.168.1.9"),
            GatewayAnnouncement(name: "TaHoma", pin: "1234-5678-9012", address: "192.168.1.50"),
        ])
        let host = try await environment.start(settings: ["service": "local", "user": "1234-5678-9012", "password": "0123456789abcdef0123"])
        #expect(await eventually { host.accessory(shutter) != nil })
        let version = try #require(environment.server.requests("/apiVersion").first)
        #expect(version.url.host == "192.168.1.50")
        #expect(version.url.port == 8443)
        #expect(environment.localPins.withLockedValue { $0 } == ["1234-5678-9012"])
        #expect(environment.server.requests("/login").isEmpty)
        #expect(environment.server.tokenRequests.isEmpty)
        #expect(environment.server.requests("/setup/location").isEmpty)
        await host.stop()
    }

    @Test func aSomfyAccountMovesToTheLocalAPI() async throws {
        let environment = TestEnvironment(gateways: [GatewayAnnouncement(name: "TaHoma", pin: "1234-5678-9012", address: "192.168.1.50")])
        var settings = TestEnvironment.account
        settings["preferLocalAPI"] = true
        let host = try await environment.start(settings: settings)
        #expect(await eventually { host.accessory(shutter) != nil })
        #expect(environment.server.mintedTokens.count == 1)
        // Over the OAuth session: Developer Mode turned on, a token generated, then activated with exactly three keys.
        #expect(environment.server.requests("/setup/gateways/1234-5678-9012/developerMode", method: "GET").first?.headers["authorization"]?.hasPrefix("Bearer ") == true)
        #expect(environment.server.developerMode)
        let activation = try #require(environment.server.requests("/config/1234-5678-9012/local/tokens", method: "POST").first)
        #expect(activation.body == ["label": "Homeswift", "token": "minted-token-1", "scope": "devmode"])
        #expect(activation.headers["cookie"] == nil)
        #expect(environment.server.requests("/setup/devices").first?.url.host == "192.168.1.50")
        await host.stop()

        // The next start uses the kept token.
        let again = try await environment.start(settings: settings)
        #expect(await eventually { environment.server.requests("/setup/devices").count >= 2 })
        #expect(environment.server.mintedTokens.count == 1)
        await again.stop()
    }

    @Test func aRefusedTokenIsRevokedAndOnlyThatOne() async throws {
        let environment = TestEnvironment(gateways: [GatewayAnnouncement(name: "TaHoma", pin: "1234-5678-9012", address: "192.168.1.50")])
        // Another bridge's token on the same gateway.
        environment.server.addActiveToken(label: "Homeswift")
        var settings = TestEnvironment.account
        settings["preferLocalAPI"] = true
        let host = try await environment.start(settings: settings)
        #expect(await eventually { host.accessory(shutter) != nil })
        #expect(environment.server.activeTokenLabels == ["Homeswift", "Homeswift"])
        await host.stop()

        environment.server.refuseLocalToken()
        let again = try await environment.start(settings: settings)
        #expect(await eventually { environment.server.activeTokenLabels.count == 1 })
        #expect(environment.server.mintedTokens.count == 1)
        await again.stop()
    }

    @Test func theRefreshTokenIsKeptBetweenRuns() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(shutter) != nil })
        await host.stop()
        environment.server.expireAccessTokens()
        let again = try await environment.start()
        // The accessories come back from the cache at once: wait for the sign-in itself.
        #expect(await eventually { environment.server.tokenRequests.count == 2 })
        #expect(environment.server.tokenRequests.map { $0.form["grant_type"] } == ["password", "refresh_token"])
        await again.stop()
    }

    @Test func setupChecksTheAccount() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start(settings: [:])
        let plugin = try #require(environment.plugin)
        let first = try await plugin.authorize(SetupRequest(target: .account))
        guard case .ask(let prompt, _) = first else { Issue.record("no prompt"); return }
        #expect(prompt.fields.map(\.key) == ["service", "user", "password"])
        await #expect(throws: SetupError.self) {
            try await plugin.authorize(SetupRequest(target: .account, answers: ["service": "somfy_europe", "user": "user@example.com", "password": "wrong"]))
        }
        let done = try await plugin.authorize(SetupRequest(target: .account, answers: ["service": "somfy_europe", "user": "user@example.com", "password": "secret"]))
        guard case .done(let outcome) = done else { Issue.record("not done"); return }
        #expect(outcome.credentials?["password"] == "secret")
        #expect(outcome.settings["service"] == "somfy_europe")
        #expect(outcome.settings["password"] == .null)
        await host.stop()
    }

    /// Setup's sign-in checks pause after three refusals in a row, as the instance's own do after one. A user of its own:
    /// the pauses are the process's.
    @Test func setupPausesAfterRepeatedRefusals() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start(settings: [:])
        let plugin = try #require(environment.plugin)
        let wrong = SetupRequest(target: .account, answers: ["service": "somfy_europe", "user": "paused@example.com", "password": "wrong"])
        for _ in 0..<3 {
            await #expect(throws: SetupError("The account refused this user and password.")) { try await plugin.authorize(wrong) }
        }
        let attempts = environment.server.tokenRequests.count
        let paused = await #expect(throws: SetupError.self) {
            try await plugin.authorize(SetupRequest(target: .account, answers: ["service": "somfy_europe", "user": "paused@example.com", "password": "secret"]))
        }
        #expect(paused?.description.hasPrefix("Sign-in is paused") == true)
        #expect(environment.server.tokenRequests.count == attempts)
        await host.stop()
    }

    /// A user and password typed into the block go to the vault, those of the running configuration no longer.
    @Test func typedCredentialsMoveToTheVault() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(heater) != nil })
        let plugin = try #require(environment.plugin)
        let block = await plugin.canonicalSettings(["platform": "Tahoma", "user": "new@example.com", "password": "changed"])
        #expect(block["user"] == nil && block["password"] == nil)
        let context = try #require(host.context(platform: TahomaPlugin.platform, name: TahomaPlugin.name))
        #expect(await eventually { context.credentials(as: TahomaAccount.self)?.password == "changed" })
        #expect(context.credentials(as: TahomaAccount.self)?.user == "new@example.com")
        await host.stop()
    }

    @Test func discoverListsTheDevices() async throws {
        let environment = TestEnvironment()
        let host = try await environment.start()
        #expect(await eventually { host.accessory(heater) != nil })
        let found = try #require(try await environment.plugin?.discover())
        #expect(found.map(\.deviceID) == [shutter, kitchenBlind, heater])
        #expect(found.first?.kind == "cover")
        #expect(await environment.plugin?.deviceKind(of: heater) == "heating")
        await host.stop()
    }
}
