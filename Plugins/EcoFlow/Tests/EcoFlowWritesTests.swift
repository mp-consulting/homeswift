import Foundation
import HomeswiftNetwork
import HomeswiftNetworkTestSupport
import HomeswiftPlugin
import NIOConcurrencyHelpers
import Testing

@testable import Homeswift
@testable import HomeswiftEcoFlow

// The writes (docs/clean-room/EcoFlowWrites.md): the spec's vectors byte for byte, both routes against the fakes, and
// the plugin's Outlets, limits and gating. The serial numbers are the spec's fakes.

private func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }
private func hex(_ bytes: [UInt8]) -> String { hex(Data(bytes)) }
private func bytes(_ hex: String) -> Data {
    Data(stride(from: 0, to: hex.count, by: 2).map { UInt8(hex.dropFirst($0).prefix(2), radix: 16)! })
}

private let appSignIn: [String: String] = [
    "/auth/login": #"{"code":"0","message":"Success","data":{"token":"session-token","user":{"userId":42}}}"#,
    "/iot-auth/app/certification": #"{"code":"0","message":"Success","data":{"url":"mqtt.example.test","port":8883,"certificateAccount":"broker-account","certificatePassword":"broker-password"}}"#,
]

private func device(_ serial: String, online: Bool = true) -> EcoFlowDevice {
    var device = EcoFlowDevice(id: serial, name: EcoFlowModel.describe(serial: serial), online: online, model: EcoFlowModel.model(serial: serial))
    device.state = EcoFlowState(soc: 60, power: EcoFlowState.Power())
    return device
}

/// Answers the first write published to `serial` with `reply` on its `set_reply`.
private func answer(_ broker: FakeMQTTConnection, serial: String, with reply: Data) -> Task<Void, Never> {
    Task {
        _ = await eventually { broker.published.contains { $0.topic == "/app/42/\(serial)/thing/property/set" } }
        broker.receive("/app/42/\(serial)/thing/property/set_reply", payload: reply)
    }
}

/// A ConfigWriteAck (254/18) with `config_ok`.
private func ack(_ ok: UInt64) -> Data {
    EcoFlowWrites.message(pdata: EcoFlowProtobuf.varintField(1, 5) + EcoFlowProtobuf.varintField(2, ok),
                          header: EcoFlowWrites.Header(cmdID: 18, seq: 1, version: 19))
}

@Suite(.timeLimit(.minutes(1)))
struct EcoFlowWritesTests {
    // MARK: - The spec's vectors (section 6)

    @Test func theStreamVectorsMatch() throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let on = try #require(EcoFlowWrites.protobufPayload(.output(.ac, true), family: .stream, serial: "BK11ZZZZ", seq: 1000, now: now))
        #expect(hex(on) == "0a310a093080e2cfaa06e01701102018022001280140fe0148115009580170e8077838800103880101ba0107416e64726f6964")
        let off = try #require(EcoFlowWrites.protobufPayload(.output(.ac, false), family: .stream, serial: "BK11ZZZZ", seq: 1000, now: now))
        #expect(hex(off) == "0a310a093080e2cfaa06e01700102018022001280140fe0148115009580170e8077838800103880101ba0107416e64726f6964")
        let ac2 = try #require(EcoFlowWrites.protobufPayload(.output(.ac2, true), family: .stream, serial: "BK11ZZZZ", seq: 1000, now: now))
        #expect(hex(ac2) == hex(on).replacingOccurrences(of: "e017", with: "e817"))
        #expect(hex(ac2).contains("0a093080e2cfaa06e81701"))
    }

    @Test func theRiver3VectorMatches() throws {
        let on = try #require(EcoFlowWrites.protobufPayload(.output(.ac, true), family: .river3, serial: "R651ZZZZ00000001", seq: 1000, now: Date()))
        #expect(hex(on) == "0a340a03e00401102018022001280140fe0148115003580170e8077801800113880101ca0110523635315a5a5a5a3030303030303031")
    }

    @Test func theSingleFieldPayloadsMatch() throws {
        func pdata(_ write: EcoFlowWrite, _ family: EcoFlowWrites.Family) throws -> String {
            let field = try #require(EcoFlowWrites.configField(write, family: family))
            return hex(EcoFlowProtobuf.varintField(field.number, field.value))
        }
        #expect(try pdata(.output(.dc12v, true), .river3) == "900101")
        #expect(try pdata(.output(.usb, true), .delta3) == "980101")
        #expect(try pdata(.chargeLimit(80), .delta3) == "880250")
        #expect(try pdata(.dischargeLimit(10), .delta3) == "90020a")
        #expect(try pdata(.output(.ac2, true), .delta3) == "c81701")
        #expect(try pdata(.output(.ac, true), .deltaPro3) == "7801")
        #expect(try pdata(.output(.ac2, true), .deltaPro3) == "800101")
        #expect(EcoFlowWrites.configField(.output(.usb, true), family: .deltaPro3) == nil, "left out (5.3)")
    }

    @Test func theReplyIsRead() {
        // action_id 5, config_ok 1, the AC echoed on; then refused, base64-encoded, and JSON.
        let body: [UInt8] = Array(bytes("08051001e00401"))
        let accepted = EcoFlowWrites.message(pdata: body, header: EcoFlowWrites.Header(cmdID: 18, seq: 7, version: 19))
        #expect(EcoFlowWrites.reply(accepted) == .accepted)
        #expect(EcoFlowWrites.reply(ack(0)) == .refused("config_ok 0"))
        #expect(EcoFlowWrites.reply(Data(ack(0).base64EncodedString().utf8)) == .refused("config_ok 0"))
        #expect(EcoFlowWrites.reply(Data(#"{"code":"0","data":{"ack":0},"id":1}"#.utf8)) == .accepted)
        #expect(EcoFlowWrites.reply(Data(#"{"code":"1","message":"bad"}"#.utf8)) == .refused("bad"))
        #expect(EcoFlowWrites.reply(Data([0xFF, 0xFF])) == nil)
    }

    // MARK: - The developer API's signature (2.2)

    @Test func thePagesSignatureVectorMatches() {
        let body = EcoFlowWrites.Body.object(["sn": .string("123456789"), "params": .object(["cmdSet": .int(11), "id": .int(24), "eps": .int(0)])])
        let joined = body.flattened().sorted { $0.name < $1.name }.map { "\($0.name)=\($0.value)" }.joined(separator: "&")
        #expect(joined == "params.cmdSet=11&params.eps=0&params.id=24&sn=123456789")
        #expect(EcoFlowCloud.signature(query: body.flattened(), accessKey: "Fp4SvIprYSDPXtYJidEtUAd1o", secretKey: "WIbFEKre0s6sLnh4ei7SPUeYnptHG6V",
                                       nonce: "345164", timestamp: 1_671_171_709_428)
                == "07c13b65e037faf3b153d51613638fa80003c4c38d2407379a7f52851af1473e")
    }

    @Test func theDelta2USBVectorMatches() throws {
        let model = try #require(EcoFlowModel.model(serial: "R331ZZZZ00000001"))
        let body = try #require(EcoFlowWrites.developerBody(.output(.usb, true), model: model, serial: "R331ZZZZ00000001", id: 123_456_789))
        let joined = body.flattened().sorted { $0.name < $1.name }.map { "\($0.name)=\($0.value)" }.joined(separator: "&")
        #expect(joined == "id=123456789&moduleType=1&operateType=dcOutCfg&params.enabled=1&sn=R331ZZZZ00000001&version=1.0")
        #expect(EcoFlowCloud.signature(query: body.flattened(), accessKey: "TESTACCESSKEY0000", secretKey: "TESTSECRETKEY0000",
                                       nonce: "123456", timestamp: 1_700_000_000_000)
                == "4a7cd3628b090a2f2041ed14d7c9a9660f079a27900a6f19cc8a6e8f480497ec")
    }

    // MARK: - The developer API

    private func cloud(_ transport: FakeTransport) -> EcoFlowCloud {
        var cloud = EcoFlowCloud(accessKey: "TESTACCESSKEY0000", secretKey: "TESTSECRETKEY0000", baseURL: URL(string: "https://api.example.test")!, transport: transport)
        cloud.nonce = { "123456" }
        cloud.timestamp = { 1_700_000_000_000 }
        cloud.writeID = { 123_456_789 }
        return cloud
    }

    @Test func theDeveloperAPIPutsASignedBody() async throws {
        let transport = FakeTransport(answers: ["/iot-open/sign/device/quota": #"{"code":"0","message":"Success"}"#])
        try await cloud(transport).set(.output(.usb, true), on: device("R331ZZZZ00000001"))
        let request = try #require(transport.requests.withLockedValue { $0 }.first)
        #expect(request.method == "PUT")
        #expect(request.url.absoluteString == "https://api.example.test/iot-open/sign/device/quota")
        #expect(request.header("sign") == "4a7cd3628b090a2f2041ed14d7c9a9660f079a27900a6f19cc8a6e8f480497ec")
        #expect(request.header("accessKey") == "TESTACCESSKEY0000")
        #expect(request.header("Content-Type") == "application/json;charset=UTF-8")
        let body = try #require(try JSONSerialization.jsonObject(with: request.body ?? Data()) as? [String: Any])
        #expect(body["operateType"] as? String == "dcOutCfg")
        #expect(body["moduleType"] as? Int == 1)
        #expect((body["params"] as? [String: Any])?["enabled"] as? Int == 1)
        #expect(String(decoding: request.body ?? Data(), as: UTF8.self).contains("TESTSECRETKEY0000") == false)
    }

    @Test func theDeveloperAPIsRefusalThrows() async throws {
        let transport = FakeTransport(answers: ["/iot-open/sign/device/quota": #"{"code":"8521","message":"device offline"}"#])
        await #expect(throws: EcoFlowCloud.Failure.api(code: "8521", message: "device offline")) {
            try await cloud(transport).set(.chargeLimit(90), on: device("R331ZZZZ00000001"))
        }
    }

    /// A STREAM's, a DELTA 3 Max's and a DELTA Pro 3's developer bodies carry booleans whose signing is not known: none
    /// is sent there. A DELTA 2's AC carries values the plugin cannot read: it goes by the app's route.
    @Test func theDeveloperAPISendsIntegerBodiesOnly() async throws {
        let transport = FakeTransport(answers: [:])
        let api = cloud(transport)
        for serial in ["BK11ZZZZ", "D3N1ZZZZ", "MR51ZZZZ"] {
            #expect(api.writes(for: device(serial)).isEmpty, "\(serial)")
            await #expect(throws: EcoFlowWriteError.self) { try await api.set(.output(.ac, true), on: device(serial)) }
        }
        #expect(api.writes(for: device("R331ZZZZ")) == EcoFlowCapabilities(outputs: [.dc12v: .developer, .usb: .developer], limits: .developer))
        #expect(transport.requests.withLockedValue { $0 }.isEmpty)
        // With the app's route beside it, the AC goes there and the rest by the developer API; a STREAM by the app's.
        let both = EcoFlowAll(apis: [api, EcoFlowAppAPI(email: "a@example.test", password: "p", serials: [], transport: transport) { _ in FakeMQTTConnection() }])
        #expect(both.writes(for: device("R331ZZZZ")) == EcoFlowCapabilities(outputs: [.ac: .app, .dc12v: .developer, .usb: .developer], limits: .developer))
        #expect(both.writes(for: device("BK11ZZZZ")) == EcoFlowCapabilities(outputs: [.ac: .app, .ac2: .app], limits: .app))
    }

    /// A STREAM's sockets are read back from its developer pushes' booleans (3.1).
    @Test func theRelaysAreReadBackFromThePushes() {
        let numbers = EcoFlowDeveloperStream.numbers(Data(#"{"relay2Onoff":true,"relay3Onoff":false,"cmsMaxChgSoc":95,"other":true}"#.utf8),
                                                     wanted: EcoFlowModel.streamDeveloper.all)
        #expect(numbers == ["relay2Onoff": 1, "relay3Onoff": 0, "cmsMaxChgSoc": 95])
        let state = EcoFlowState(readings: numbers ?? [:], keys: EcoFlowModel.streamDeveloper)
        #expect(state.outputs == [.ac: true, .ac2: false])
        #expect(state.chargeLimit == 95)
        // A DELTA 3 Max's outputs are on when not 4; a DELTA Pro Ultra's DC is bit 5 of its flags.
        #expect(EcoFlowState(readings: ["flowInfoAcOut": 2, "flowInfo12v": 4], keys: EcoFlowModel.delta3Developer).outputs == [.ac: true, .dc12v: false])
        let ultra = EcoFlowModel.model(serial: "Y711ZZZZ")?.developer ?? EcoFlowModel.Keys()
        #expect(EcoFlowState(readings: ["hs_yj751_pd_appshow_addr.showFlag": 0b100100], keys: ultra).outputs == [.dc12v: true])
    }

    // MARK: - The app's route

    private func appAPI(_ broker: FakeMQTTConnection, timeout: Duration = .seconds(5)) -> EcoFlowAppAPI {
        let options = EcoFlowAppAPI.WriteOptions(timeout: timeout, seq: { 1000 }, now: { Date(timeIntervalSince1970: 1_700_000_000) })
        return EcoFlowAppAPI(email: "owner@example.test", password: "pw", serials: ["BK11ZZZZ", "R651ZZZZ00000001", "R331ZZZZ"],
                             transport: FakeTransport(answers: appSignIn), writes: options) { _ in broker }
    }

    @Test func aStreamWriteIsPublishedAndAcknowledged() async throws {
        let broker = FakeMQTTConnection()
        let api = appAPI(broker)
        _ = try await api.devices()
        #expect(broker.subscriptions["/app/42/BK11ZZZZ/thing/property/set_reply"] != nil)
        let replying = answer(broker, serial: "BK11ZZZZ", with: ack(1))
        try await api.set(.output(.ac, true), on: device("BK11ZZZZ"))
        await replying.value
        let sent = try #require(broker.published.first { $0.topic == "/app/42/BK11ZZZZ/thing/property/set" })
        #expect(hex(sent.payload) == "0a310a093080e2cfaa06e01701102018022001280140fe0148115009580170e8077838800103880101ba0107416e64726f6964")

        // The acknowledged state stands for the readings, which have no read-back of the sockets on this route.
        broker.receive("/app/device/property/BK11ZZZZ", payload: Data(EcoFlowProtobuf.bytesField(1, EcoFlowProtobuf.bytesField(1, EcoFlowProtobuf.varintField(6, 58))
            + EcoFlowProtobuf.varintField(8, 32) + EcoFlowProtobuf.varintField(9, 50))))
        #expect(await eventually { (try? await api.devices())?.first { $0.id == "BK11ZZZZ" }?.state.outputs[.ac] == true })
    }

    @Test func aRefusedAppWriteThrows() async throws {
        let broker = FakeMQTTConnection()
        let api = appAPI(broker)
        _ = try await api.devices()
        let replying = answer(broker, serial: "R651ZZZZ00000001", with: ack(0))
        await #expect(throws: EcoFlowWriteError.refused("config_ok 0")) {
            try await api.set(.output(.dc12v, false), on: device("R651ZZZZ00000001"))
        }
        await replying.value
        let sent = try #require(broker.published.first { $0.topic == "/app/42/R651ZZZZ00000001/thing/property/set" })
        #expect(EcoFlowProtobuf.messages(sent.payload).first.map { hex($0.body) } == "900100")
    }

    @Test func anUnansweredAppWriteThrows() async throws {
        let broker = FakeMQTTConnection()
        let api = appAPI(broker, timeout: .milliseconds(200))
        _ = try await api.devices()
        await #expect(throws: EcoFlowWriteError.unanswered) {
            try await api.set(.chargeLimit(80), on: device("R651ZZZZ00000001"))
        }
    }

    /// A DELTA 2 speaks JSON (4.2): its write is done once its readings show it, which it is asked for at once.
    @Test func aJSONWriteIsConfirmedByTheReadings() async throws {
        let broker = FakeMQTTConnection()
        let api = appAPI(broker)
        _ = try await api.devices()
        let pushing = Task {
            _ = await eventually { broker.published.contains { $0.topic == "/app/42/R331ZZZZ/thing/property/set" } }
            broker.receive("/app/device/property/R331ZZZZ", payload: Data(#"{"params":{"bms_emsStatus.lcdShowSoc":71,"mppt.cfgAcEnabled":1}}"#.utf8))
        }
        try await api.set(.output(.ac, true), on: device("R331ZZZZ"))
        await pushing.value
        let sent = try #require(broker.published.first { $0.topic == "/app/42/R331ZZZZ/thing/property/set" })
        let body = try #require(try JSONSerialization.jsonObject(with: sent.payload) as? [String: Any])
        #expect(body["moduleType"] as? Int == 5)
        #expect(body["operateType"] as? String == "acOutCfg")
        #expect(body["from"] as? String == "Homeswift")
        #expect((body["params"] as? [String: Any])?.compactMapValues { $0 as? Int } == ["enabled": 1, "out_voltage": -1, "out_freq": 255, "xboost": 255])
        #expect(broker.published.filter { $0.topic == "/app/42/R331ZZZZ/thing/property/get" }.count >= 2, "asked for its readings after the write")
    }

    @Test func theLimitsAreClamped() throws {
        let table = try #require(EcoFlowWrites.table(EcoFlowModel.model(serial: "BK11ZZZZ")))
        #expect(EcoFlowWrites.clamp(charge: 120, discharge: -5, table: table) == (100, 0))
        #expect(EcoFlowWrites.clamp(charge: 40, discharge: 10, table: table) == (50, 10))
        // The charge limit stays above the device's discharge limit.
        var narrow = table
        narrow.charge = 20...100
        #expect(EcoFlowWrites.clamp(charge: 20, discharge: nil, current: (nil, 25), table: narrow) == (26, nil))
        let powerStream = try #require(EcoFlowWrites.table(EcoFlowModel.model(serial: "HW51ZZZZ")))
        #expect(EcoFlowWrites.clamp(charge: 60, discharge: 0, table: powerStream) == (70, 1))
    }

    // MARK: - The plugin

    let environment = TestEnvironment()
    let stream = "BK11-TEST-ULTRA"

    private func outlet(_ host: PluginHost, _ serial: String, _ subtype: String) -> Service? {
        host.mainBridge.server.accessories.first { $0.id == EcoFlowPlugin.accessoryID(deviceID: serial) }?.service(.outlet, subtype: subtype)
    }

    @Test func aStreamsSocketsAreOutlets() async throws {
        await environment.api.add(device(stream))
        let host = try await environment.start(configure: { $0.holdFor = .milliseconds(300) })
        #expect(await eventually { outlet(host, stream, "ac") != nil })
        let ac1 = try #require(outlet(host, stream, "ac"))
        #expect(ac1.characteristic(.name).value == .string("AC1"))
        #expect(ac1.characteristic(.outletInUse).value == .bool(true))
        #expect(outlet(host, stream, "ac2")?.characteristic(.name).value == .string("AC2"))
        #expect(outlet(host, stream, "dc12v") == nil)

        try await ac1.characteristic(.on).write(.bool(true))
        #expect(await environment.api.sent.map(\.write) == [.output(.ac, true)])
        #expect(ac1.characteristic(.on).value == .bool(true))

        // A reading from before the device caught up does not flip it back; once the hold has passed, the reading wins.
        await environment.api.update(deviceID: stream) { $0.outputs[.ac] = false }
        await environment.plugin?.refresh()
        #expect(ac1.characteristic(.on).value == .bool(true))
        #expect(await eventually {
            await environment.plugin?.refresh()
            return ac1.characteristic(.on).value == .bool(false)
        })
        await host.stop()
    }

    @Test func aRefusedWriteFailsInHomeKit() async throws {
        await environment.api.add(device(stream))
        let host = try await environment.start()
        #expect(await eventually { outlet(host, stream, "ac") != nil })
        let ac1 = try #require(outlet(host, stream, "ac"))
        await environment.api.refuse(true)
        await #expect(throws: HAPStatusError(.serviceCommunicationFailure)) {
            try await ac1.characteristic(.on).write(.bool(true))
        }
        #expect(ac1.characteristic(.on).value == .bool(false))
        await host.stop()
    }

    @Test func thePageSwitchesAnOutput() async throws {
        await environment.api.add(device(stream))
        let host = try await environment.start()
        let plugin = try #require(environment.plugin)
        #expect(await eventually { outlet(host, stream, "ac2") != nil })
        let listed = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "power", user: "admin")).json["devices"]?.arrayValue ?? []
        let card = try #require(listed.first { $0["id"]?.stringValue == stream })
        #expect(card["outputs"]?.arrayValue?.compactMap { $0["id"]?.stringValue } == ["ac", "ac2"])
        #expect(card["writesTested"] == .bool(true))
        let switched = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "output", body: ["id": .string(stream), "output": "ac2", "on": true], user: "admin"))
        #expect(switched.status == 200)
        #expect(await environment.api.sent.map(\.write) == [.output(.ac2, true)])
        #expect(outlet(host, stream, "ac2")?.characteristic(.on).value == .bool(true))
        let missing = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "output", body: ["id": .string(stream), "output": "usb", "on": true], user: "admin"))
        #expect(missing.status == 404)
        await host.stop()
    }

    /// A DELTA 2's writes were not seen working: no Outlets unless `untestedWrites` is on, and the page marks them.
    @Test func anUncheckedModelWritesOnlyWithUntestedWrites() async throws {
        await environment.api.add(device("R331-TEST-1"))
        let host = try await environment.start()
        #expect(await eventually { host.mainBridge.server.accessories.contains { $0.id == EcoFlowPlugin.accessoryID(deviceID: "R331-TEST-1") } })
        #expect(outlet(host, "R331-TEST-1", "ac") == nil)
        await host.stop()

        let untested = TestEnvironment()
        await untested.api.add(device("R331-TEST-1"))
        let second = try await untested.start(settings: ["untestedWrites": true])
        #expect(await eventually { outlet(second, "R331-TEST-1", "ac") != nil })
        #expect(outlet(second, "R331-TEST-1", "dc12v") != nil)
        #expect(outlet(second, "R331-TEST-1", "usb")?.characteristic(.name).value == .string("USB"))
        let plugin = try #require(untested.plugin)
        let listed = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "power", user: "admin")).json["devices"]?.arrayValue ?? []
        #expect(listed.first { $0["id"]?.stringValue == "R331-TEST-1" }?["writesTested"] == .bool(false))
        await second.stop()
    }

    /// The limits come from the device's Accessory Settings, clamped, and are sent once: a device that already has them
    /// is not sent them again.
    @Test func theLimitsComeFromTheAccessorySettings() async throws {
        var unit = device(stream)
        unit.state.chargeLimit = 90
        unit.state.dischargeLimit = 10
        await environment.api.add(unit)
        let host = try await environment.start(settings: ["_accessories": [self.stream: ["chargeLimit": 120, "dischargeLimit": 10]]])
        #expect(await eventually { await environment.api.sent.count == 1 })
        #expect(await environment.api.sent.map(\.write) == [.chargeLimit(100)], "clamped; the discharge limit is already the device's")
        await environment.plugin?.refresh()
        await environment.plugin?.refresh()
        #expect(await environment.api.sent.count == 1, "sent once")
        await host.stop()
    }

    // MARK: - A RIVER 3 Plus's light (section 8)

    let plus = "R631ZZZZ00000001"

    @Test func theLightVectorsMatch() throws {
        func pdata(_ mode: EcoFlowLight) throws -> String {
            let field = try #require(EcoFlowWrites.configField(.lightMode(mode), family: .river3))
            return hex(EcoFlowProtobuf.varintField(field.number, field.value))
        }
        #expect(try pdata(.off) == "c80500", "Off is an explicit 0")
        #expect(try pdata(.dim) == "c80501")
        #expect(try pdata(.bright) == "c80502")
        #expect(try pdata(.sos) == "c80503")
        #expect(EcoFlowLight(rawValue: 4) == nil, "no other value is sent")
        #expect(EcoFlowLight(rawValue: -1) == nil)
        #expect(EcoFlowWrites.configField(.lightMode(.bright), family: .delta3) == nil, "left out (8.3)")

        let model = try #require(EcoFlowModel.model(serial: plus))
        let on = try #require(EcoFlowWrites.appPayload(.lightMode(.bright), model: model, serial: plus, seq: 1000, now: Date()))
        #expect(hex(on) == "0a340a03c80502102018022001280140fe0148115003580170e8077801800113880101ca0110523633315a5a5a5a3030303030303031")
        let off = try #require(EcoFlowWrites.appPayload(.lightMode(.off), model: model, serial: plus, seq: 1000, now: Date()))
        #expect(hex(off) == "0a340a03c80500102018022001280140fe0148115003580170e8077801800113880101ca0110523633315a5a5a5a3030303030303031")

        // The plain RIVER 3 has no light; nor has the developer API.
        let river3 = try #require(EcoFlowModel.model(serial: "R651ZZZZ00000001"))
        #expect(EcoFlowWrites.appPayload(.lightMode(.bright), model: river3, serial: "R651ZZZZ00000001", seq: 1000, now: Date()) == nil)
        #expect(EcoFlowWrites.developerBody(.lightMode(.bright), model: model, serial: plus, id: 1) == nil)
        #expect(EcoFlowWrites.capabilities(model, route: .app).light == .app)
        #expect(EcoFlowWrites.capabilities(model, route: .developer).light == nil)
        #expect(EcoFlowWrites.capabilities(river3, route: .app).light == nil)
        #expect(EcoFlowWrites.isChecked(serial: plus, route: .app), "seen working on the author's RIVER 3 Plus")
        #expect(!EcoFlowWrites.isChecked(serial: plus, route: .developer))
    }

    @Test func theLightsAckIsRead() throws {
        let body = Array(bytes("08051001c80502"))
        let reply = EcoFlowWrites.message(pdata: body, header: EcoFlowWrites.Header(cmdID: 18, seq: 7, version: 19))
        #expect(EcoFlowWrites.reply(reply) == .accepted)
        let fields = try #require(EcoFlowProtobuf.fields(Data(body)))
        #expect(fields.last { $0.number == 89 }?.value == .varint(2), "the mode echoed")
    }

    @Test func theStatusCarriesTheLightsMode() throws {
        let keys = try #require(EcoFlowModel.model(serial: plus)?.app)
        #expect(EcoFlowState(readings: ["254_21.357": 2], keys: keys).lightMode == .bright)
        // The outputs as the author's devices reported them on 2026-11-08: a RIVER 3's 12 V (33: 2 on, 0 off) and its AC on
        // while it delivers power, nothing said at 0 W; a STREAM's AC1 and AC2 relays (980, 982).
        #expect(EcoFlowState(readings: ["254_21.33": 2, "254_21.368": -158], keys: keys).outputs == [.dc12v: true, .ac: true])
        #expect(EcoFlowState(readings: ["254_21.33": 0, "254_21.368": 0], keys: keys).outputs == [.dc12v: false])
        #expect(EcoFlowState(readings: ["254_21.980": 1, "254_21.982": 0], keys: EcoFlowModel.streamApp).outputs == [.ac: true, .ac2: false])
        #expect(EcoFlowState(readings: ["254_21.357": 0], keys: keys).lightMode == .off)
        #expect(EcoFlowState(readings: ["254_21.357": 7], keys: keys).lightMode == nil, "an unknown mode")
        #expect(EcoFlowState(readings: [:], keys: keys).lightMode == nil)
        let river3 = try #require(EcoFlowModel.model(serial: "R651ZZZZ00000001")?.app)
        #expect(EcoFlowState(readings: ["254_21.357": 2], keys: river3).lightMode == nil, "the plain RIVER 3's is not read")
    }

    /// The status message's field 357 on the app's stream, and the light's write and its ack there.
    @Test func theAppRouteReadsAndWritesTheLight() async throws {
        let broker = FakeMQTTConnection()
        let options = EcoFlowAppAPI.WriteOptions(seq: { 1000 }, now: { Date(timeIntervalSince1970: 1_700_000_000) })
        let api = EcoFlowAppAPI(email: "owner@example.test", password: "pw", serials: [plus], transport: FakeTransport(answers: appSignIn),
                                writes: options) { _ in broker }
        _ = try await api.devices()
        let status = EcoFlowProtobuf.varintField(262, 60) + EcoFlowProtobuf.varintField(357, 1)
        broker.receive("/app/device/property/\(plus)", payload: Data(EcoFlowProtobuf.bytesField(1, EcoFlowProtobuf.bytesField(1, status)
            + EcoFlowProtobuf.varintField(8, 254) + EcoFlowProtobuf.varintField(9, 21))))
        #expect(await eventually { (try? await api.devices())?.first { $0.id == plus }?.state.lightMode == .dim })

        let ackBody = Array(bytes("08051001c80502"))
        let replying = answer(broker, serial: plus, with: EcoFlowWrites.message(pdata: ackBody, header: EcoFlowWrites.Header(cmdID: 18, seq: 1, version: 19)))
        var unit = device(plus)
        unit.state.lightMode = .dim
        try await api.set(.lightMode(.bright), on: unit)
        await replying.value
        let sent = try #require(broker.published.first { $0.topic == "/app/42/\(plus)/thing/property/set" })
        #expect(hex(sent.payload) == "0a340a03c80502102018022001280140fe0148115003580170e8077801800113880101ca0110523633315a5a5a5a3030303030303031")
    }

    private func service(_ host: PluginHost, _ serial: String, _ type: ServiceType, _ subtype: String) -> Service? {
        host.mainBridge.server.accessories.first { $0.id == EcoFlowPlugin.accessoryID(deviceID: serial) }?.service(type, subtype: subtype)
    }

    private func lit(_ serial: String, mode: EcoFlowLight?) -> EcoFlowDevice {
        var unit = device(serial)
        unit.state.lightMode = mode
        return unit
    }

    /// The light was seen working on a RIVER 3 Plus: it comes without `untestedWrites`, marked tested.
    @Test func theLightOfAConfirmedPlusNeedsNoUntestedWrites() async throws {
        await environment.api.add(lit("R631-TEST-1", mode: .bright))
        let host = try await environment.start()
        #expect(await eventually { service(host, "R631-TEST-1", .lightbulb, "light") != nil })
        #expect(service(host, "R631-TEST-1", .switch, "light-sos") != nil)
        let listed = try await environment.plugin?.handleWebRequest(PluginWebRequest(method: "GET", path: "power", user: "admin")).json["devices"]?.arrayValue ?? []
        let card = listed.first { $0["id"]?.stringValue == "R631-TEST-1" }
        #expect(card?["light"]?["mode"] == .number(2))
        #expect(card?["writesTested"] == .bool(true), "the light's route among the writes seen working")
        await host.stop()
    }

    /// Only a RIVER 3 Plus whose status carried the mode: not the plain RIVER 3, and the Plus once 357 arrives.
    @Test func theLightComesWithItsMode() async throws {
        await environment.api.add(lit("R631-TEST-1", mode: nil))
        await environment.api.add(lit("R651-TEST-1", mode: .bright))
        let host = try await environment.start(settings: ["untestedWrites": true])
        #expect(await eventually { outlet(host, "R631-TEST-1", "ac") != nil && outlet(host, "R651-TEST-1", "ac") != nil })
        #expect(service(host, "R631-TEST-1", .lightbulb, "light") == nil)
        #expect(service(host, "R651-TEST-1", .lightbulb, "light") == nil)
        #expect(service(host, "R651-TEST-1", .switch, "light-sos") == nil)

        await environment.api.update(deviceID: "R631-TEST-1") { $0.lightMode = .sos }
        await environment.plugin?.refresh()
        #expect(await eventually { service(host, "R631-TEST-1", .lightbulb, "light") != nil })
        let accessory = try #require(host.mainBridge.server.accessories.first { $0.id == EcoFlowPlugin.accessoryID(deviceID: "R631-TEST-1") })
        #expect(accessory.services.first { $0.isPrimary }?.type == .battery, "the Battery stays primary")
        #expect(outlet(host, "R631-TEST-1", "dc12v") != nil)
        let light = try #require(service(host, "R631-TEST-1", .lightbulb, "light"))
        let sos = try #require(service(host, "R631-TEST-1", .switch, "light-sos"))
        #expect(light.characteristic(.name).value == .string("Light"))
        #expect(sos.characteristic(.name).value == .string("SOS"))
        #expect(light.characteristic(.on).value == .bool(false), "SOS is not the lamp on")
        #expect(sos.characteristic(.on).value == .bool(true))
        #expect(light.characteristic(.brightness).type.minStep == 50)
        await host.stop()
    }

    @Test func theLightsWritesAreModes() async throws {
        await environment.api.add(lit("R631-TEST-1", mode: .bright))
        let host = try await environment.start(settings: ["untestedWrites": true], configure: { $0.holdFor = .milliseconds(200) })
        #expect(await eventually { service(host, "R631-TEST-1", .lightbulb, "light") != nil })
        let light = try #require(service(host, "R631-TEST-1", .lightbulb, "light"))
        let sos = try #require(service(host, "R631-TEST-1", .switch, "light-sos"))
        #expect(light.characteristic(.on).value == .bool(true))
        #expect(light.characteristic(.brightness).value == .int(100), "Bright")

        try await light.characteristic(.brightness).write(.int(50))
        #expect(await environment.api.sent.map(\.write) == [.lightMode(.dim)])
        #expect(light.characteristic(.brightness).value == .int(50))
        try await light.characteristic(.on).write(.bool(false))
        #expect(await environment.api.sent.map(\.write).last == .lightMode(.off))
        #expect(light.characteristic(.on).value == .bool(false))
        // On again: the last Dim or Bright written.
        try await light.characteristic(.on).write(.bool(true))
        #expect(await environment.api.sent.map(\.write).last == .lightMode(.dim))
        try await sos.characteristic(.on).write(.bool(true))
        #expect(await environment.api.sent.map(\.write).last == .lightMode(.sos))
        #expect(light.characteristic(.on).value == .bool(false))
        try await sos.characteristic(.on).write(.bool(false))
        #expect(await environment.api.sent.map(\.write).last == .lightMode(.off))

        // The Home app's On and Brightness of one change: one write.
        let count = await environment.api.sent.count
        async let on: Void = light.characteristic(.on).write(.bool(true))
        async let brightness: Void = light.characteristic(.brightness).write(.int(100))
        _ = try await (on, brightness)
        #expect(await environment.api.sent.count == count + 1)
        #expect(await environment.api.sent.map(\.write).last == .lightMode(.bright))

        // A refused write fails in HomeKit.
        await environment.api.refuse(true)
        await #expect(throws: HAPStatusError(.serviceCommunicationFailure)) {
            try await light.characteristic(.brightness).write(.int(50))
        }
        await #expect(throws: HAPStatusError(.serviceCommunicationFailure)) {
            try await sos.characteristic(.on).write(.bool(true))
        }
        await host.stop()
    }

    @Test func thePageSetsTheLight() async throws {
        await environment.api.add(lit("R631-TEST-1", mode: .dim))
        let host = try await environment.start(settings: ["untestedWrites": true])
        let plugin = try #require(environment.plugin)
        #expect(await eventually { service(host, "R631-TEST-1", .lightbulb, "light") != nil })
        let listed = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "power", user: "admin")).json["devices"]?.arrayValue ?? []
        let card = try #require(listed.first { $0["id"]?.stringValue == "R631-TEST-1" })
        #expect(card["light"]?["mode"] == .number(1))
        #expect(card["writesTested"] == .bool(true))
        let set = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "light", body: ["deviceId": "R631-TEST-1", "mode": 3], user: "admin"))
        #expect(set.status == 200)
        #expect(await environment.api.sent.map(\.write) == [.lightMode(.sos)])
        #expect(service(host, "R631-TEST-1", .switch, "light-sos")?.characteristic(.on).value == .bool(true))
        let bad = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "light", body: ["deviceId": "R631-TEST-1", "mode": 4], user: "admin"))
        #expect(bad.status == 400)
        let none = try await plugin.handleWebRequest(PluginWebRequest(method: "POST", path: "light", body: ["deviceId": .string(stream), "mode": 1], user: "admin"))
        #expect(none.status == 404)
        await host.stop()
    }

    /// A light the accessory had stays when the first report after a restart lacks the mode (a partial push, an offline
    /// reading, the developer API's): HomeKit keeps the scenes and automations using it, on the same iids. Its writes
    /// wait for the mode.
    @Test func theLightStaysWhenAReportLacksItsMode() async throws {
        let serial = "R631-TEST-1"
        let id = EcoFlowPlugin.accessoryID(deviceID: serial)
        await environment.api.add(lit(serial, mode: .bright))
        let first = try await environment.start()
        #expect(await eventually { service(first, serial, .lightbulb, "light") != nil })
        let light = try #require(service(first, serial, .lightbulb, "light"))
        let sos = try #require(service(first, serial, .switch, "light-sos"))
        let aid = try #require(first.mainBridge.server.accessories.first { $0.id == id }).aid
        let iids = [light.iid, sos.iid, light.characteristic(.on).iid, light.characteristic(.brightness).iid, sos.characteristic(.on).iid]
        await first.stop()

        await environment.api.update(deviceID: serial) { $0.lightMode = nil }
        let second = try await environment.start()
        let plugin = try #require(environment.plugin)
        #expect(await eventually { await !plugin.context.isRestoredOnly(id: id) }, "the plugin's accessory, not the cached one")
        let kept = try #require(service(second, serial, .lightbulb, "light"))
        let keptSOS = try #require(service(second, serial, .switch, "light-sos"))
        #expect(second.mainBridge.server.accessories.first { $0.id == id }?.aid == aid)
        #expect([kept.iid, keptSOS.iid, kept.characteristic(.on).iid, kept.characteristic(.brightness).iid, keptSOS.characteristic(.on).iid] == iids)
        #expect(kept.characteristic(.on).value == .bool(true), "what the accessory showed")
        #expect(kept.characteristic(.brightness).value == .int(100))

        // No write while the mode is unknown; once it is reported, the light is written again.
        await #expect(throws: HAPStatusError(.serviceCommunicationFailure)) {
            try await keptSOS.characteristic(.on).write(.bool(true))
        }
        #expect(await environment.api.sent.isEmpty)
        await environment.api.update(deviceID: serial) { $0.lightMode = .dim }
        await plugin.refresh()
        #expect(kept.characteristic(.brightness).value == .int(50))
        try await keptSOS.characteristic(.on).write(.bool(true))
        #expect(await environment.api.sent.map(\.write) == [.lightMode(.sos)])
        #expect(service(second, serial, .lightbulb, "light") === kept, "not added again")
        await second.stop()
    }

    /// A reading that shows the write ends its hold: a switch made elsewhere right after shows at once, however long the
    /// hold. Before that, a reading that still shows the old state (EcoFlow's cloud lags) keeps the write.
    @Test func aReadingThatShowsTheWriteEndsItsHold() async throws {
        await environment.api.add(device(stream))
        // The hold's clock stands still: a slow machine never outlasts it.
        let begun = ContinuousClock.now
        let host = try await environment.start(configure: { $0.holdFor = .seconds(90); $0.now = { begun } })
        #expect(await eventually { outlet(host, stream, "ac") != nil })
        let ac1 = try #require(outlet(host, stream, "ac"))
        let plugin = try #require(environment.plugin)
        try await ac1.characteristic(.on).write(.bool(true))
        await environment.api.update(deviceID: stream) { $0.outputs[.ac] = false }
        await plugin.refresh()
        #expect(ac1.characteristic(.on).value == .bool(true), "held against a lagging reading")
        await environment.api.update(deviceID: stream) { $0.outputs[.ac] = true }
        await plugin.refresh()
        #expect(ac1.characteristic(.on).value == .bool(true))
        // Switched off in the EcoFlow app: shown at once.
        await environment.api.update(deviceID: stream) { $0.outputs[.ac] = false }
        await plugin.refresh()
        #expect(ac1.characteristic(.on).value == .bool(false))
        await host.stop()
    }

    /// A reading that lands while the write is on its way (the device slow to answer) still shows the old state: the
    /// write is held from before it is sent, so the reading does not flip the Outlet back.
    @Test func aReadingDuringASlowSendDoesNotFlipIt() async throws {
        await environment.api.add(device(stream))
        let skipped = NIOLockedValueBox<Duration>(.zero), begun = ContinuousClock.now
        let host = try await environment.start(configure: { $0.holdFor = .seconds(60); $0.now = { begun + skipped.withLockedValue { $0 } } })
        #expect(await eventually { outlet(host, stream, "ac") != nil })
        let ac1 = try #require(outlet(host, stream, "ac"))
        let plugin = try #require(environment.plugin)
        await environment.api.pause()
        let write = Task { try await ac1.characteristic(.on).write(.bool(true)) }
        #expect(await eventually { await !environment.api.waiting.isEmpty })
        // A reading from before the write lands while the device has not answered.
        await environment.api.update(deviceID: stream) { $0.outputs[.ac] = false }
        await plugin.refresh()
        #expect(ac1.characteristic(.on).value == .bool(true), "the reading from before the write shows the write")
        let listed = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "power", user: "admin")).json["devices"]?.arrayValue ?? []
        let card = try #require(listed.first { $0["id"]?.stringValue == stream })
        #expect(card["outputs"]?.arrayValue?.first { $0["id"]?.stringValue == "ac" }?["on"] == .bool(true), "held while the write is on its way")
        await environment.api.resume()
        try await write.value
        await plugin.refresh()
        #expect(ac1.characteristic(.on).value == .bool(true), "held against the lagging reading after the send")
        // The hold runs from the device's answer: once it is over, the reading that still disagrees wins.
        skipped.withLockedValue { $0 = .seconds(61) }
        await plugin.refresh()
        #expect(ac1.characteristic(.on).value == .bool(false))
        await host.stop()
    }

    /// An output's write and the light's are held apart (`<serial>:<output>`, `<serial>:light`): a reading from before
    /// the device caught up flips neither back, and once the holds pass the readings win for both.
    @Test func anOutputsHoldAndTheLightsAreKeptApart() async throws {
        let serial = "R631-TEST-1"
        await environment.api.add(lit(serial, mode: .bright))
        // The holds' clock moves only when the test moves it: a slow machine never outlasts them.
        let skipped = NIOLockedValueBox<Duration>(.zero), begun = ContinuousClock.now
        let host = try await environment.start(configure: { $0.holdFor = .seconds(60); $0.now = { begun + skipped.withLockedValue { $0 } } })
        let plugin = try #require(environment.plugin)
        #expect(await eventually { service(host, serial, .lightbulb, "light") != nil })
        let ac = try #require(outlet(host, serial, "ac"))
        let light = try #require(service(host, serial, .lightbulb, "light"))
        let sos = try #require(service(host, serial, .switch, "light-sos"))

        // The device takes the writes and goes on reporting the old state: a refresh between a write and the next step
        // must not see the write and end its hold.
        await environment.api.lag(true)
        try await plugin.perform(.output(.ac, true), key: EcoFlowPlugin.holdKey(serial, .ac), deviceID: serial)
        try await plugin.perform(.lightMode(.sos), key: EcoFlowPlugin.lightHoldKey(serial), deviceID: serial)
        #expect(await environment.api.sent.map(\.write) == [.output(.ac, true), .lightMode(.sos)])
        #expect(ac.characteristic(.on).value == .bool(true))
        #expect(sos.characteristic(.on).value == .bool(true))
        #expect(light.characteristic(.on).value == .bool(false))

        await environment.api.update(deviceID: serial) {
            $0.outputs[.ac] = false
            $0.lightMode = .bright
        }
        await plugin.refresh()
        #expect(ac.characteristic(.on).value == .bool(true), "held")
        #expect(sos.characteristic(.on).value == .bool(true), "held")
        let listed = try await plugin.handleWebRequest(PluginWebRequest(method: "GET", path: "power", user: "admin")).json["devices"]?.arrayValue ?? []
        let card = try #require(listed.first { $0["id"]?.stringValue == serial })
        #expect(card["light"]?["mode"] == .number(3))
        #expect(card["outputs"]?.arrayValue?.first { $0["id"]?.stringValue == "ac" }?["on"] == .bool(true))
        skipped.withLockedValue { $0 = .seconds(600) }
        #expect(await eventually {
            await plugin.refresh()
            return ac.characteristic(.on).value == .bool(false) && light.characteristic(.on).value == .bool(true)
        })
        #expect(sos.characteristic(.on).value == .bool(false))

        // A write the device has no route for is refused before it is sent.
        let count = await environment.api.sent.count
        await #expect(throws: HAPStatusError(.serviceCommunicationFailure)) {
            try await plugin.perform(.output(.usb, true), key: EcoFlowPlugin.holdKey(serial, .usb), deviceID: serial)
        }
        #expect(await environment.api.sent.count == count)
        await host.stop()
    }
}
