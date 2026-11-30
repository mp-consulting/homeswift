// swift-tools-version:6.1

import PackageDescription

let package = Package(
    name: "homeswift",
    platforms: [.macOS(.v14)],
    products: [
        .library(name: "Homeswift", targets: ["Homeswift"]),
        .library(name: "HomeswiftPlugin", targets: ["HomeswiftPlugin"]),
        .library(name: "HomeswiftAI", targets: ["HomeswiftAI"]),
        .library(name: "HomeswiftMCP", targets: ["HomeswiftMCP"]),
        .library(name: "HomeswiftUI", targets: ["HomeswiftUI"]),
        .library(name: "HomeswiftMatter", targets: ["HomeswiftMatter"]),
        .library(name: "HomeswiftNetwork", targets: ["HomeswiftNetwork"]),
        .library(name: "HomeswiftWebRTC", targets: ["HomeswiftWebRTC"]),
        .library(name: "HomeswiftFFmpeg", targets: ["HomeswiftFFmpeg"]),
        .library(name: "HomeswiftElgatoKeyLights", targets: ["HomeswiftElgatoKeyLights"]),
        .library(name: "HomeswiftPhilipsAmbilightTV", targets: ["HomeswiftPhilipsAmbilightTV"]),
        .library(name: "HomeswiftDolphinPoolCleaner", targets: ["HomeswiftDolphinPoolCleaner"]),
        .library(name: "HomeswiftDysonPureCool", targets: ["HomeswiftDysonPureCool"]),
        .library(name: "HomeswiftUniFiAccess", targets: ["HomeswiftUniFiAccess"]),
        .library(name: "HomeswiftDaikinCloud", targets: ["HomeswiftDaikinCloud"]),
        .library(name: "HomeswiftEWeLink", targets: ["HomeswiftEWeLink"]),
        .library(name: "HomeswiftLGThinQ", targets: ["HomeswiftLGThinQ"]),
        .library(name: "HomeswiftGovee", targets: ["HomeswiftGovee"]),
        .library(name: "HomeswiftUniFiProtect", targets: ["HomeswiftUniFiProtect"]),
        .library(name: "HomeswiftWingman", targets: ["HomeswiftWingman"]),
        .library(name: "HomeswiftPhilipsHue", targets: ["HomeswiftPhilipsHue"]),
        .library(name: "HomeswiftDirigera", targets: ["HomeswiftDirigera"]),
        .library(name: "HomeswiftEcoFlow", targets: ["HomeswiftEcoFlow"]),
        .library(name: "HomeswiftZigbee2MQTT", targets: ["HomeswiftZigbee2MQTT"]),
        .library(name: "HomeswiftTapo", targets: ["HomeswiftTapo"]),
        .library(name: "HomeswiftHTTPWebhooks", targets: ["HomeswiftHTTPWebhooks"]),
        .library(name: "HomeswiftTPLinkSmarthome", targets: ["HomeswiftTPLinkSmarthome"]),
        .library(name: "HomeswiftShelly", targets: ["HomeswiftShelly"]),
        .library(name: "HomeswiftESPHome", targets: ["HomeswiftESPHome"]),
        .library(name: "HomeswiftMQTTThing", targets: ["HomeswiftMQTTThing"]),
        .library(name: "HomeswiftDummy", targets: ["HomeswiftDummy"]),
        .library(name: "HomeswiftGoogleNestSDM", targets: ["HomeswiftGoogleNestSDM"]),
        .library(name: "HomeswiftRoborock", targets: ["HomeswiftRoborock"]),
        .library(name: "HomeswiftTado", targets: ["HomeswiftTado"]),
        .library(name: "HomeswiftSwitchBot", targets: ["HomeswiftSwitchBot"]),
        .library(name: "HomeswiftTuya", targets: ["HomeswiftTuya"]),
        .library(name: "HomeswiftSonos", targets: ["HomeswiftSonos"]),
        .library(name: "HomeswiftIPCameras", targets: ["HomeswiftIPCameras"]),
        .library(name: "HomeswiftRing", targets: ["HomeswiftRing"]),
        .library(name: "HomeswiftHueSyncBox", targets: ["HomeswiftHueSyncBox"]),
        .library(name: "HomeswiftTahoma", targets: ["HomeswiftTahoma"]),
        .library(name: "HomeswiftV2CTrydan", targets: ["HomeswiftV2CTrydan"]),
        .library(name: "HomeswiftAPsystemsECU", targets: ["HomeswiftAPsystemsECU"]),
        .library(name: "HomeswiftMagicHome", targets: ["HomeswiftMagicHome"]),
        .library(name: "HomeswiftRenault", targets: ["HomeswiftRenault"]),
        .library(name: "HomeswiftImou", targets: ["HomeswiftImou"]),
        .library(name: "HomeswiftReolink", targets: ["HomeswiftReolink"]),
        .library(name: "HomeswiftPresence", targets: ["HomeswiftPresence"]),
        .library(name: "HomeswiftHelpers", targets: ["HomeswiftHelpers"]),
        .library(name: "HomeswiftWeather", targets: ["HomeswiftWeather"]),
        .library(name: "HomeswiftZWaveJS", targets: ["HomeswiftZWaveJS"]),
        .library(name: "HomeswiftXiaomiMiot", targets: ["HomeswiftXiaomiMiot"]),
        .library(name: "HomeswiftSmartThings", targets: ["HomeswiftSmartThings"]),
        .library(name: "HomeswiftHomeAssistant", targets: ["HomeswiftHomeAssistant"]),
        .library(name: "HomeswiftMatterDevices", targets: ["HomeswiftMatterDevices"]),
        .executable(name: "homeswift", targets: ["HomeswiftCLI"]),
        .executable(name: "homeswift-demo", targets: ["homeswift-demo"]),
    ],
    dependencies: [
        .package(url: "https://github.com/apple/swift-nio.git", from: "2.65.0"),
        .package(url: "https://github.com/apple/swift-crypto.git", "3.0.0"..<"6.0.0"),
        .package(url: "https://github.com/apple/swift-log.git", from: "1.11.0"),
        .package(url: "https://github.com/apple/swift-nio-ssl.git", from: "2.37.0"),
        // The Matter protocol (HomeswiftMatter).
        .package(url: "https://github.com/mp-consulting/swift-matter.git", from: "0.6.0"),
    ],
    targets: [
        // Bonjour on Linux goes through Avahi's dns_sd compatibility layer; macOS has dns_sd built in.
        // No pkgConfig: SwiftPM looks it up on every platform and warns on macOS. shim.h finds the header.
        .systemLibrary(name: "CDNSSD", providers: [.apt(["libavahi-compat-libdnssd-dev"])]),
        // Montgomery multiplication for SRP; C keeps it fast even in debug builds.
        .target(name: "CHAPMath"),
        .target(
            name: "Homeswift",
            dependencies: [
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
                "CHAPMath",
                .target(name: "CDNSSD", condition: .when(platforms: [.linux])),
            ]
        ),
        // The Assistant: chat providers over plain HTTP (Claude, OpenAI, Gemini, OpenAI-compatible) and Apple's
        // on-device model, redaction, prompts, schema-checked JSON. No dependency beyond Foundation and swift-log.
        .target(
            name: "HomeswiftAI",
            dependencies: [.product(name: "Logging", package: "swift-log")],
            // The prompts' Markdown, embedded into PromptFiles.swift by Scripts/embed-assets.swift.
            exclude: ["Prompts"]
        ),
        // The plugin API and the runtime that hosts plugins: config.json, cached accessories, child bridges.
        .target(
            name: "HomeswiftPlugin",
            dependencies: [
                "Homeswift", "HomeswiftAI",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        // The MCP server: Streamable HTTP inside the bridge, tools over its accessories, plugins, config and logs,
        // scopes, confirmations and an audit log; `homeswift mcp` proxies stdio to it.
        .target(
            name: "HomeswiftMCP",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftAI", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        // The web UI: a NIO HTTP server inside the bridge with a form login, pages for status, accessories, plugin
        // settings (forms from each plugin's config.schema.json), config.json and the log. Web/ is embedded into
        // WebAssets.swift by Scripts/embed-assets.swift.
        .target(
            name: "HomeswiftUI",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftAI", "HomeswiftMCP", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOWebSocket", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            exclude: ["Web"]
        ),
        // The Matter bridge: the plugins' accessories as Matter bridged devices, both ways, for Google Home, Alexa,
        // SmartThings and Home Assistant. A system platform the CLI starts, like the web UI.
        .target(
            name: "HomeswiftMatter",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftAI", "HomeswiftMCP",
                .product(name: "Matter", package: "swift-matter"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        // What plugins need to reach devices and clouds: an HTTP client that can trust a self-signed certificate and
        // pin it, HTTP Digest authentication, Wake-on-LAN, a WebSocket client, an MQTT 3.1.1 client (TCP, TLS with a
        // client certificate, WebSocket) and AWS Signature Version 4. On NIO and NIOSSL so it works the same on Linux, where
        // URLSession cannot accept a certificate the system does not trust.
        .target(
            name: "HomeswiftNetwork",
            dependencies: [
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOWebSocket", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        // WebRTC for camera plugins whose clouds stream that way (Ring, Google Nest): STUN and ICE, DTLS 1.2 with DTLS-SRTP
        // (both roles, in Swift: swift-nio-ssl does not expose DTLS), SRTP and SRTCP, the SDP offer; vector-tested against
        // RFC 5769, RFC 3711, libsrtp's reference packets and the TLS 1.2 PRF vector, and DTLS against OpenSSL's s_server
        // and s_client when OpenSSL is installed.
        .target(
            name: "HomeswiftWebRTC",
            dependencies: [
                "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "CryptoExtras", package: "swift-crypto"),
            ]
        ),
        // FFmpeg for camera plugins (a port of homebridge-plugin-utils' ffmpeg library): capability probing, encoder arguments per
        // host and hardware accelerator, the process wrapper, RTP ports and demuxing, live streams and HKSV recordings in fMP4.
        .target(
            name: "HomeswiftFFmpeg",
            dependencies: [
                "Homeswift", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        // Plugins live under Plugins/<Name>/ with their own Sources and Tests, the layout of a standalone
        // package, so moving one into its own repository is a directory move plus a Package.swift.
        .target(
            name: "HomeswiftElgatoKeyLights",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/ElgatoKeyLights/Sources"
        ),
        .target(
            name: "HomeswiftPhilipsAmbilightTV",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/PhilipsAmbilightTV/Sources"
        ),
        .target(
            name: "HomeswiftDolphinPoolCleaner",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/DolphinPoolCleaner/Sources"
        ),
        .target(
            name: "HomeswiftDysonPureCool",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/DysonPureCool/Sources"
        ),
        .target(
            name: "HomeswiftUniFiAccess",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/UniFiAccess/Sources"
        ),
        .target(
            name: "HomeswiftDaikinCloud",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/DaikinCloud/Sources"
        ),
        .target(
            name: "HomeswiftEWeLink",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/EWeLink/Sources"
        ),
        .target(
            name: "HomeswiftLGThinQ",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/LGThinQ/Sources"
        ),
        .target(
            name: "HomeswiftGovee",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Govee/Sources"
        ),
        .target(
            name: "HomeswiftUniFiProtect",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftFFmpeg",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/UniFiProtect/Sources"
        ),
        .target(
            name: "HomeswiftWingman",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
            ],
            path: "Plugins/Wingman/Sources"
        ),
        .target(
            name: "HomeswiftPhilipsHue",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/PhilipsHue/Sources"
        ),
        .target(
            name: "HomeswiftDirigera",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"), .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Dirigera/Sources"
        ),
        .target(
            name: "HomeswiftEcoFlow",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/EcoFlow/Sources"
        ),
        .target(
            name: "HomeswiftZigbee2MQTT",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "NIOConcurrencyHelpers", package: "swift-nio"), .product(name: "Logging", package: "swift-log")],
            path: "Plugins/Zigbee2MQTT/Sources"
        ),
        .target(
            name: "HomeswiftTapo",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftAI", "HomeswiftFFmpeg", "HomeswiftWebRTC",
                .product(name: "Crypto", package: "swift-crypto"),
                // AES-CBC and RSA with PKCS#1 v1.5, which the devices' protocols use.
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Tapo/Sources"
        ),
        .target(
            name: "HomeswiftHTTPWebhooks",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/HTTPWebhooks/Sources"
        ),
        .target(
            name: "HomeswiftTPLinkSmarthome",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/TPLinkSmarthome/Sources"
        ),
        .target(
            name: "HomeswiftShelly",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftAI", .product(name: "Logging", package: "swift-log"),
                .product(name: "Crypto", package: "swift-crypto"), .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
            ],
            path: "Plugins/Shelly/Sources"
        ),
        .target(
            name: "HomeswiftESPHome",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/ESPHome/Sources"
        ),
        .target(
            name: "HomeswiftMQTTThing",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/MQTTThing/Sources"
        ),
        .target(
            name: "HomeswiftDummy",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Dummy/Sources"
        ),
        .target(
            name: "HomeswiftGoogleNestSDM",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftFFmpeg",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/GoogleNestSDM/Sources"
        ),
        .target(
            name: "HomeswiftRoborock",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Roborock/Sources"
        ),
        .target(
            name: "HomeswiftTado",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/Tado/Sources"
        ),
        .target(
            name: "HomeswiftSwitchBot",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/SwitchBot/Sources"
        ),
        .target(
            name: "HomeswiftTuya",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftAI", "HomeswiftFFmpeg",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Tuya/Sources"
        ),
        .target(
            name: "HomeswiftSonos",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Sonos/Sources"
        ),
        .target(
            name: "HomeswiftRing",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/Ring/Sources"
        ),
        .target(
            name: "HomeswiftIPCameras",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftFFmpeg",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/IPCameras/Sources"
        ),
        .target(
            name: "HomeswiftHueSyncBox",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/HueSyncBox/Sources"
        ),
        .target(
            name: "HomeswiftTahoma",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"), .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Tahoma/Sources"
        ),
        .target(
            name: "HomeswiftV2CTrydan",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/V2CTrydan/Sources"
        ),
        .target(
            name: "HomeswiftAPsystemsECU",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/APsystemsECU/Sources"
        ),
        .target(
            name: "HomeswiftMagicHome",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/MagicHome/Sources"
        ),
        .target(
            name: "HomeswiftRenault",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/Renault/Sources"
        ),
        .target(
            name: "HomeswiftImou",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftAI", "HomeswiftNetwork", "HomeswiftFFmpeg",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Imou/Sources"
        ),
        .target(
            name: "HomeswiftReolink",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftFFmpeg",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Reolink/Sources"
        ),
        .target(
            name: "HomeswiftPresence",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"), .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Presence/Sources"
        ),
        .target(
            name: "HomeswiftHelpers",
            dependencies: ["Homeswift", "HomeswiftPlugin", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/Helpers/Sources"
        ),
        .target(
            name: "HomeswiftWeather",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/Weather/Sources"
        ),
        .target(
            name: "HomeswiftZWaveJS",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/ZWaveJS/Sources"
        ),
        .target(
            name: "HomeswiftXiaomiMiot",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/XiaomiMiot/Sources"
        ),
        .target(
            name: "HomeswiftSmartThings",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/SmartThings/Sources"
        ),
        .target(
            name: "HomeswiftHomeAssistant",
            dependencies: ["Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Logging", package: "swift-log")],
            path: "Plugins/HomeAssistant/Sources"
        ),
        // Matter devices Homeswift commissions as a controller of its own (docs/matter.md, "Matter devices").
        .target(
            name: "HomeswiftMatterDevices",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", .product(name: "Matter", package: "swift-matter"),
                .product(name: "NIOCore", package: "swift-nio"), .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/MatterDevices/Sources"
        ),
        // The `homeswift` bridge: reads config.json and runs the plugins compiled in (Plugins.swift lists them).
        // The target is not named "homeswift": that is "Homeswift" on a case-insensitive file system.
        .executableTarget(
            name: "HomeswiftCLI",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftAI", "HomeswiftMCP", "HomeswiftUI", "HomeswiftMatter", "HomeswiftNetwork", "HomeswiftElgatoKeyLights", "HomeswiftPhilipsAmbilightTV", "HomeswiftDolphinPoolCleaner", "HomeswiftDysonPureCool", "HomeswiftUniFiAccess", "HomeswiftDaikinCloud", "HomeswiftEWeLink", "HomeswiftLGThinQ", "HomeswiftGovee", "HomeswiftUniFiProtect", "HomeswiftWingman", "HomeswiftPhilipsHue", "HomeswiftDirigera", "HomeswiftEcoFlow", "HomeswiftZigbee2MQTT", "HomeswiftTapo", "HomeswiftHTTPWebhooks", "HomeswiftTPLinkSmarthome", "HomeswiftShelly", "HomeswiftESPHome", "HomeswiftMQTTThing", "HomeswiftDummy", "HomeswiftGoogleNestSDM", "HomeswiftRoborock", "HomeswiftTado", "HomeswiftSwitchBot", "HomeswiftTuya", "HomeswiftSonos", "HomeswiftIPCameras", "HomeswiftRing", "HomeswiftHueSyncBox", "HomeswiftTahoma", "HomeswiftV2CTrydan", "HomeswiftAPsystemsECU", "HomeswiftMagicHome", "HomeswiftRenault", "HomeswiftImou", "HomeswiftReolink", "HomeswiftHelpers", "HomeswiftPresence", "HomeswiftWeather", "HomeswiftZWaveJS", "HomeswiftXiaomiMiot", "HomeswiftSmartThings", "HomeswiftHomeAssistant", "HomeswiftMatterDevices",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            exclude: ["Info.plist"],
            // macOS reads a command-line tool's Info.plist from its __TEXT,__info_plist section. CoreBluetooth stops a
            // process whose Info.plist has no NSBluetoothAlwaysUsageDescription, so the Govee plugin's Bluetooth
            // needs it. Unsafe flags are allowed in the root package only; nothing depends on this target.
            linkerSettings: [
                .unsafeFlags(
                    ["-Xlinker", "-sectcreate", "-Xlinker", "__TEXT", "-Xlinker", "__info_plist", "-Xlinker", Context.packageDirectory + "/Sources/HomeswiftCLI/Info.plist"],
                    .when(platforms: [.macOS])),
            ]
        ),
        .executableTarget(
            name: "homeswift-demo",
            dependencies: ["Homeswift", "HomeswiftMatter", .product(name: "NIOConcurrencyHelpers", package: "swift-nio")]
        ),
        .testTarget(
            name: "RingTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftRing",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Ring/Tests"
        ),
        .testTarget(
            name: "HomeswiftTests",
            dependencies: ["Homeswift", "HomeswiftPlugin", .product(name: "Logging", package: "swift-log")]
        ),
        .testTarget(
            name: "HomeswiftAITests",
            dependencies: ["HomeswiftAI", .product(name: "Logging", package: "swift-log")]
        ),
        .testTarget(
            name: "HomeswiftUITests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftAI", "HomeswiftMCP", "HomeswiftUI", "HomeswiftMatter", "HomeswiftElgatoKeyLights", "HomeswiftNetwork",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        .testTarget(
            name: "HomeswiftMatterTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftMatter",
                .product(name: "Matter", package: "swift-matter"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        .testTarget(
            name: "HomeswiftMCPTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftAI", "HomeswiftMCP", "HomeswiftNetwork",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        .testTarget(
            name: "HomeswiftPluginTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        .testTarget(
            name: "ElgatoKeyLightsTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftElgatoKeyLights",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/ElgatoKeyLights/Tests"
        ),
        // In-memory fakes of the network clients (an MQTT broker, a WebSocket) for plugin tests, and a manual clock.
        .target(
            name: "HomeswiftNetworkTestSupport",
            dependencies: ["HomeswiftNetwork", "HomeswiftPlugin", .product(name: "NIOConcurrencyHelpers", package: "swift-nio")],
            path: "Tests/HomeswiftNetworkTestSupport"
        ),
        .testTarget(
            name: "HomeswiftWebRTCTests",
            dependencies: ["HomeswiftWebRTC", "HomeswiftNetwork"]
        ),
        .testTarget(
            name: "HomeswiftNetworkTests",
            dependencies: [
                "HomeswiftNetwork", "HomeswiftNetworkTestSupport",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOWebSocket", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ]
        ),
        .testTarget(
            name: "PhilipsAmbilightTVTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftPhilipsAmbilightTV",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/PhilipsAmbilightTV/Tests"
        ),
        .testTarget(
            name: "HomeswiftFFmpegTests",
            dependencies: [
                "HomeswiftFFmpeg", "Homeswift",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOEmbedded", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            resources: [.copy("Fixtures")]
        ),
        .testTarget(
            name: "DolphinPoolCleanerTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftDolphinPoolCleaner",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/DolphinPoolCleaner/Tests"
        ),
        .testTarget(
            name: "DysonPureCoolTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftDysonPureCool",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/DysonPureCool/Tests"
        ),
        .testTarget(
            name: "UniFiAccessTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftUniFiAccess", "HomeswiftNetworkTestSupport",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/UniFiAccess/Tests"
        ),
        .testTarget(
            name: "DaikinCloudTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftDaikinCloud",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "NIOSSL", package: "swift-nio-ssl"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "NIOWebSocket", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/DaikinCloud/Tests",
            exclude: ["Fixtures"]
        ),
        .testTarget(
            name: "EWeLinkTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftEWeLink", "HomeswiftNetwork", "HomeswiftNetworkTestSupport",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/EWeLink/Tests"
        ),
        .testTarget(
            name: "LGThinQTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftLGThinQ",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/LGThinQ/Tests",
            exclude: ["Fixtures"]
        ),
        .testTarget(
            name: "GoveeTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftGovee",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Govee/Tests"
        ),
        .testTarget(
            name: "UniFiProtectTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftFFmpeg", "HomeswiftUniFiProtect",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/UniFiProtect/Tests"
        ),
        .testTarget(
            name: "WingmanTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftWingman",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Wingman/Tests"
        ),
        .testTarget(
            name: "PhilipsHueTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftPhilipsHue",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/PhilipsHue/Tests"
        ),
        .testTarget(
            name: "DirigeraTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftDirigera",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Dirigera/Tests"
        ),
        .testTarget(
            name: "EcoFlowTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftEcoFlow",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/EcoFlow/Tests"
        ),
        .testTarget(
            name: "Zigbee2MQTTTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftZigbee2MQTT",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Zigbee2MQTT/Tests"
        ),
        .testTarget(
            name: "TapoTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftAI", "HomeswiftTapo", "HomeswiftFFmpeg", "HomeswiftWebRTC",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Tapo/Tests"
        ),
        .testTarget(
            name: "HTTPWebhooksTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftHTTPWebhooks",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/HTTPWebhooks/Tests"
        ),
        .testTarget(
            name: "TPLinkSmarthomeTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftTPLinkSmarthome",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/TPLinkSmarthome/Tests"
        ),
        .testTarget(
            name: "ShellyTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftShelly", "HomeswiftAI",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Shelly/Tests"
        ),
        .testTarget(
            name: "ESPHomeTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftESPHome",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/ESPHome/Tests"
        ),
        .testTarget(
            name: "MQTTThingTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftMQTTThing",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/MQTTThing/Tests"
        ),
        .testTarget(
            name: "DummyTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftDummy",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "NIOHTTP1", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Dummy/Tests"
        ),
        .testTarget(
            name: "GoogleNestSDMTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftFFmpeg", "HomeswiftGoogleNestSDM",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/GoogleNestSDM/Tests"
        ),
        .testTarget(
            name: "RoborockTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftRoborock",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Roborock/Tests"
        ),
        .testTarget(
            name: "TadoTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftTado",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Tado/Tests"
        ),
        .testTarget(
            name: "SwitchBotTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftSwitchBot",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/SwitchBot/Tests"
        ),
        .testTarget(
            name: "TuyaTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftTuya", "HomeswiftAI", "HomeswiftFFmpeg",
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "_CryptoExtras", package: "swift-crypto"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Tuya/Tests"
        ),
        .testTarget(
            name: "SonosTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftSonos",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Sonos/Tests"
        ),
        .testTarget(
            name: "IPCamerasTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftIPCameras", "HomeswiftFFmpeg",
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/IPCameras/Tests"
        ),
        .testTarget(
            name: "HueSyncBoxTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftHueSyncBox",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/HueSyncBox/Tests"
        ),
        .testTarget(
            name: "TahomaTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftTahoma",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Tahoma/Tests"
        ),
        .testTarget(
            name: "V2CTrydanTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftV2CTrydan",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/V2CTrydan/Tests"
        ),
        .testTarget(
            name: "APsystemsECUTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftAPsystemsECU",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/APsystemsECU/Tests"
        ),
        .testTarget(
            name: "MagicHomeTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftMagicHome",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/MagicHome/Tests"
        ),
        .testTarget(
            name: "RenaultTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftRenault",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Renault/Tests"
        ),
        .testTarget(
            name: "ImouTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftImou", "HomeswiftFFmpeg",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Imou/Tests"
        ),
        .testTarget(
            name: "ReolinkTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftReolink", "HomeswiftFFmpeg",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Reolink/Tests"
        ),
        .testTarget(
            name: "PresenceTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftPresence",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Presence/Tests"
        ),
        .testTarget(
            name: "HelpersTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftHelpers",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Helpers/Tests"
        ),
        .testTarget(
            name: "WeatherTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftWeather",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/Weather/Tests"
        ),
        .testTarget(
            name: "ZWaveJSTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftZWaveJS",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/ZWaveJS/Tests",
            exclude: ["Fixtures"]
        ),
        .testTarget(
            name: "XiaomiMiotTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftXiaomiMiot",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/XiaomiMiot/Tests",
            exclude: ["Fixtures"]
        ),
        .testTarget(
            name: "SmartThingsTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftSmartThings",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Crypto", package: "swift-crypto"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/SmartThings/Tests"
        ),
        .testTarget(
            name: "HomeAssistantTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftHomeAssistant",
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/HomeAssistant/Tests"
        ),
        .testTarget(
            name: "MatterDevicesTests",
            dependencies: [
                "Homeswift", "HomeswiftPlugin", "HomeswiftNetwork", "HomeswiftNetworkTestSupport", "HomeswiftMatterDevices", .product(name: "Matter", package: "swift-matter"),
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOConcurrencyHelpers", package: "swift-nio"),
                .product(name: "Logging", package: "swift-log"),
            ],
            path: "Plugins/MatterDevices/Tests"
        ),
    ]
)
