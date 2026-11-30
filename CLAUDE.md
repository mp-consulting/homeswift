# Homeswift

The HomeKit Accessory Protocol (accessory side, over IP) in Swift, and a Homebridge in Swift on top of it.
Library `Homeswift`, plugin API and runtime `HomeswiftPlugin`, the `homeswift` bridge (target
`HomeswiftCLI`), plugins under `Plugins/`, demo `homeswift-demo`. macOS 14+ and Linux.

## Layout

| Path | What it is |
|---|---|
| `Sources/Homeswift/Model` | `Accessory`, `Service`, `Characteristic`, `HAPValue`, `CharacteristicType`; `Definitions.swift` is generated |
| `Sources/Homeswift/Crypto` | TLV8, `ModularField` (Montgomery arithmetic), SRP-6a, HKDF/ChaCha20 helpers, `Secrets` (random tokens, constant-time compares) |
| `Sources/Homeswift/Pairing` | Setup code and URI, pair setup, pair verify, pairings |
| `Sources/Homeswift/Server` | `HAPServer`, `HAPConnection` (one task per connection), HTTP, sessions, endpoints, storage, Bonjour advertiser and `BonjourBrowser`, `MDNSResponder` (the built-in responder, ciao's counterpart; `MDNSMessage` is the wire format) |
| `Sources/Homeswift/Camera` | `CameraController`/`DoorbellController` (HAP-NodeJS's API), `RTPStreamManagement` (setup endpoints, SRTP, selected stream), `RecordingManagement` (HomeKit Secure Video, `dataSend` streams), `CameraTypes` (options, requests, delegates) |
| `Sources/Homeswift/DataStream` | HomeKit Data Stream: `HDSCodec` (HAP-NodeJS's DataStreamParser), `HDSFrame` (keys, ChaCha20 frames), `DataStreamServer`/`DataStreamConnection` (TCP on NIO), `DataStreamManagement` (the service) |
| `Sources/Homeswift/Controllers` | `AdaptiveLightingController`, `ColorUtils` (also hue and saturation to and from RGB), `SerializableController` (state saved by `PluginContext.configureController`) |
| `Sources/HomeswiftFFmpeg` | FFmpeg for camera plugins (port of homebridge-unifi-protect's `lib/ffmpeg`): codecs and hardware acceleration, encoder arguments, the process, RTP ports and demuxer, fMP4 recordings and livestreams |
| `Sources/HomeswiftPlugin` | `HomeswiftPlugin` protocol, `PluginContext` (`removeAccessories(keeping:)`, `jsonFile`), `PluginRegistry`, `HomeswiftConfiguration` (Homebridge-shaped config.json), `AccessoryCache`, `PluginHost` (bridges, child bridges, plugin lifecycle), `LogBuffer` and `LogArchive` (the log on disk, rotated), `LogDetails` (JSON payloads taken out of log lines, secrets masked), `Metrics` (the Status page's memory, CPU and latency history, a record per minute under `metrics/`), `Energy` (`EnergyRole`, `EnergyTag`: readings plugins tag for the Status page's Energy section; the kWh per day), `EnergyArchive` (each hour's energy for years: the bridge's minutes and plugins' imports, `importEnergy`), `MeterArchive` (each Meter's Consumption and Returned by the hour for years under `metrics/meters/`; `Metrics+Meters` follows every Total Consumption and Current Consumption), `PluginMeter` (`context.meter(...)`, `context.meter(of:...)`: a Meter a plugin declares or takes over, `importHours`), `EnergyHistoryImport` (`context.energyHistory(...)`: every plugin's energy history import, run by the runtime, docs/adr/0009-one-energy-history-import.md), `Tariff` (`Tariff`/`TariffSchedule`: `bridge.tariffs`, the price of each hour), `HomeTime` (Home Time: `bridge.timeZone` made the process's zone at start, docs/adr/0008-rules-are-written-in-home-time.md), `HomeLanguage` (the bridge's four languages, the Home Language), `EnergyHistory` (the Eve energy history the runtime gives a metered accessory), `SecretBox` (secrets sealed in config.json under `secrets.key`), `CredentialVault` (`Vault.swift`: the vault's entries in `vault.json`, docs/vault-design.md), `SecretFile` (`context.secretFile`: a plugin's token in its namespace of the vault), `SecretReferences` (`vault:`, `env:`, `file:` references; `ConfigurationSecrets.opening` opens and resolves a config's secrets), `SecretWalk` (the values under secret-named keys, with their paths), `VaultHealth` (what needs attention in the vault: missing, failing, expired, expiring), `Slug` (the UI's paths and the vault's suggested names), `Setup` (`AuthorizationMethod`, `DiscoveredDevice`, prompts and steps), `SetupHost` (the plugin a step runs on, discovery), `AccessorySettings` (`_accessories` by Device Id: the Core Accessory Settings, the live ones never reaching the plugin, `context.credentials`), `AccessoryEntries` (`_accessories` as a `canonicalSettings` migration edits them), `ControllerStorage`, `EveHistory` (fakegato-history; `EveService`, `EveCharacteristic`: the Eve app's types), `PersistedDictionary`, `TaskBag`, `LatestCallGuard`, `TimerClock` and `withTimeout` (`Tasks.swift`), `CameraControls` (a camera's pan, tilt and presets for the web UI's live view: `cameraControls`/`controlCamera`), `ClimateController` (a thermostat or air conditioner's Thermostat or Heater Cooler, mapped once: `ClimateCapabilities`, `ClimateCommand`, `ClimateReport`; docs/adr/0013-climate-is-mapped-once.md), `Presence` (`PresenceBoard`: who of the Persons is home, `PluginHost.presence`, for the web UI, Automations and notifications; `WebUser`), `Remotes` (`RemoteLayout`, `RemoteMoment`: what plugins declare and report of a Remote, `PluginContext.declareRemote`/`remoteMoment`), `RemoteControl` (a Remote's Controls, the `controls` Core Accessory Setting), `RemoteControls` and `RemoteDimmer` (the bridge running them: a writer per light or shutter, a runner per set of targets; docs/adr/0009-remote-controls-are-not-automations.md) |
| `Sources/HomeswiftCLI` | The `homeswift` binary: arguments, log format, `Plugins.swift` lists the plugins compiled in, `AssistantCommands.swift` the `ask`/`explain`/`diagnose`/`digest`/`organize`/`usage`/`test-ai` commands |
| `Sources/HomeswiftWebRTC` | WebRTC for camera plugins (Ring, Nest), in Swift: `STUN` (RFC 5389), `ICEAgent` (full ICE, controlling), `SRTPContext` (AES_CM_128_HMAC_SHA1_80, RFC 3711), `DTLSTransport` (DTLS 1.2 client and server, use_srtp, the peer checked by its SDP fingerprint, the SRTP keys exported; tested against OpenSSL when it is installed), `ICEDemultiplexer` (RFC 7983), `SDPOffer`/`SDPAnswer`. Never logs keys, secrets or handshake bodies |
| `Sources/HomeswiftAI` | The Assistant: `Provider` adapters (`Providers/`), `AIConfiguration` (the `HomeswiftAiKit` block), `Redaction`, `Prompts` (the words in `Prompts/*.md`, embedded as `PromptFiles.swift`), `JSONGeneration`, `Pricing`/`UsageTracker` (usage on disk, budgets), `RateLimit`, `Features` (digest, organiser, connection test), `AssistantService` |
| `Sources/HomeswiftMCP` | The MCP server: `JSONRPC`, `MCPServer`/`MCPSession` (methods, elicitation), `Scopes` (`MCPConfiguration`, tokens), `AuditLog`, `NotificationTexts` (`NotificationText`: notifications' words in the reader's language, the Home Language on shared channels), `HomeswiftCatalog` (the tools, resources and prompts over a `PluginHost`; also the web UI's control surface; `AssistantTools`: usage, connection test, the daily digest, log export and truncation; `ConsumptionTools`: `get_consumption`, `get_tariffs`, `update_tariffs`), `HTTPServer` (Streamable HTTP on NIO), `StdioProxy` (`homeswift mcp`), `ChatToolbox` (the tools for the web UI's chat, an in-process session), `SetupTools` (Setup Sessions, `discover_devices`/`start_setup`/`continue_setup`/`cancel_setup`), `Settings` (the settings writers `updateAccessorySettings`/`updatePluginSettings`, `accessorySchema` checks, `get_settings`/`update_settings`), `Remotes` (the Remotes page's listing, `list_remotes`, `set_remote_controls`), `PowerOnTools` (a light's Power On, `power_on`, `set_power_on`), `AccessoryLayout` (the Arrangement in `accessory-layout.json`: rooms' order, Quick Controls; legacy rooms read), `HostName` and `FailureThrottle` (shared with the web UI) |
| `Sources/HomeswiftUI` | The web UI: `UIConfiguration` (the `HomeswiftUI` block), `Auth` (users, PBKDF2, sessions, login throttle), `UIServer` (NIO HTTP, the JSON API, the event stream), `Cameras` (camera snapshots and live fMP4 streams), `CameraTalk` and `CameraTalkSocket` (the microphone button: the browser's audio as a `Talk` for the camera's speaker, over the UI's only WebSocket or requests), `AssistantChat` (the chat's conversations, kept in `ui-chats.json`), `AccessoryLayout` (the Accessories wall's order and sizes, `ui-layout.json`), `AssistantRoutes` (the pages' streamed, cancellable Assistant requests), `SetupRoutes` (`/api/setup/…` for the Add accessories page, `Web/setup.js`), `SettingsRoutes` (`/api/settings/accessories/…` and `/api/settings/plugins/…`), `Preferences` (each user's appearance and Status layout), `Certificate` (HTTPS, self-signed), `OAuth`/`OAuthRoutes` (the MCP server at the UI's `/mcp` for claude.ai: discovery, client registration, PKCE codes and rotated refresh tokens in `ui-oauth.json`, the `/oauth/authorize` sign-in page, Account's connected apps), `Web/` (the pages, `widgets.js` the accessory widgets; `WebAssets.swift` is generated from it) |
| `Sources/HomeswiftMatter` | The Matter bridge (docs/matter.md): `MatterConfiguration` (the `HomeswiftMatter` block, include/exclude, `exposeSecurity`), `ServiceMapping` (a HAP service as a Matter device kind, its states and the writes a command makes), `HomeswiftMatterBridge` (a `MatterNode` and `MatterBridge` from the swift-matter package, kept in step with the host's accessories both ways; the catalog's `MatterControl`, set by the CLI) |
| `Sources/HomeswiftNetwork` | For plugins reaching devices and clouds: `NetworkInterfaces`, `HTTPClient` (NIO and NIOSSL; `hostAndPort` reads a typed address; trusts or pins a self-signed certificate, the same on Linux; `TrustOnFirstUse`; `stream` for a body that keeps coming, `ServerSentEvents` for an event stream, in `HTTPStreaming.swift`), `DigestAuthentication`, `WakeOnLAN`, `UDPSocket` and `localIPv4Networks`, `WebSocket`, `MQTTClient` (`MQTTPacket`, `MQTTTransport`; MQTT 3.1.1 and 5), `TLSOptions` (roots such as Amazon Root CA 1, client certificates, ALPN, cipher lists), `MDNSQuery` (a one-shot mDNS query whose answers carry the sender's address), `AWSSignatureV4`, `URLEncoding`, `Backoff`, `TCPStream` and `TCPSocket` (plain TCP), `Protobuf` and `Noise` (ESPHome's API), `SSDP`, `CoAP` (CoIoT), `FCMReceiver` (FCM web push, `FCMProtocol`, `WebPushDecryption`), `ARPTable` and `MACAddress`, `Reachability` (`TCPReachabilityProbe`: a host answers a TCP connection, without ICMP), `ChildProcess` (every tool the bridge runs, through `posix_spawn`: Foundation's `Process.run()` crashes on Linux through Swift 6.2), `Bluetooth/` (`BLECentral` and `BLEConnection`: CoreBluetooth on macOS, a raw HCI socket and L2CAP on Linux; `Bluetooth.systemCentral` gives every plugin a handle on one adapter whose scan `BLEScanHub` shares; macOS grants Bluetooth to the *responsible* app, so it stays off, logged, when that app declares no use) |
| `Scripts/test.sh` | Builds the tests and runs a bounded pool of test bundles through SwiftPM's testing helper (`swift test` on Linux); `Scripts/ci-test.sh` is CI's, with a watchdog, at most 8 tests at once, and one retry of a few failed tests alone (flaky when they pass, a warning) |
| `Scripts/embed-assets.swift` | Embeds a plugin's `config.schema.json`, a `Web/` directory or the Assistant's `Prompts/` into Swift source; tests fail when the generated files are stale |
| `Scripts/docs-screenshots.mjs` | Retakes the docs' web UI screenshots from a throwaway bridge with headless Chrome (docs/widgets.md, "Screenshots") |
| `Scripts/ui-screenshots.mjs` | Retakes docs/ui.md's page screenshots (`docs/images/ui`) from a throwaway bridge of paused demonstration blocks, made and removed by the script (docs/ui.md, "Screenshots") |
| `Scripts/energy-house.py`, `Scripts/energy-house-artwork.txt` | The Energy flow card's houses: the realistic artwork and its prompts (`energy-house*.webp`), and the Blender model of the Simple style, which renders to a scratch folder (`blender -b -P … -- --out <dir>`), never over the production images; each picture's layout file says where its conduits land, which `Web/energy-flow.js` draws on |
| `Scripts/plugin-screenshots.mjs` | Retakes the Philips Hue and IKEA DIRIGERA pages' screenshots (`docs/images/plugins`) from a throwaway bridge against a fake Hue Bridge and a fake DIRIGERA hub with demonstration names |
| `Scripts/site-languages.mjs` | Writes `site/fr/`, `es/` and `pt/index.html` from `site/index.html` (its `data-i18n` and `data-i18n-html` text) and the site's catalogs; fails on a missing translation, `--check` on a stale page |
| `Scripts/site-version.mjs` | Writes `PluginHost.version` into the bridge page's version and Package.swift snippet (all four languages) and the README's snippet; `--check` fails when one is stale |
| `Scripts/restore-mtimes.swift` | Dates each file by its last commit: CI restores `.build` from its cache (`.github/workflows/ci.yml`), and a checkout dated now would rebuild all of the package's own code |
| `Scripts/forget-changed-targets.sh` | Drops the cached build of the targets changed since the commit the restored cache was built from (its key's last part), so CI compiles them whole rather than trusting dates |
| `Scripts/new-plugin.swift` | Creates `Plugins/<Name>/` (a skeleton on a fake API that builds and passes its tests; `--service` picks the HAP services and characteristics from `Definitions.swift`, `--list` shows them), its targets in `Package.swift` and its registration in `Plugins.swift` |
| `CONTRIBUTING.md`, `.github/` | How to propose a plugin and what it needs (the checklist), the plugin proposal issue form, the pull request template, `CODEOWNERS` |
| `docs/clean-room` | The specs of the clean-room plugins (one per plugin or shared piece): written from the original by one author, implemented by another who never read it; no code from the original |
| `THIRD-PARTY-NOTICES.md` | The copyright and permission notices of the projects code was ported from, and which paths come from each; a new port adds its own. `Scripts/collect-licenses.sh` puts it, `LICENSES/` and the compiled-in packages' licence files in the container image and the Synology package |
| `.claude/skills/homeswift-plugin` | The skill for writing or porting a plugin (`references/porting.md`: Node.js to Swift; `scripts/check-on-bridge.sh`: a throwaway bridge queried over MCP). `.agents/skills` links it for Codex; `AGENTS.md` links this file |
| `Plugins/<Name>` | One plugin: `Sources` (target `Homeswift<Name>`), `Tests`, `README.md`, `config.schema.json`, optionally `Web/` (its own UI page; `Sources/WebFiles.swift` is generated). `ElgatoKeyLights` is the reference, `PhilipsAmbilightTV` the one with external accessories, a shared transport and pairing |
| `Sources/CHAPMath` | C Montgomery multiplication for SRP |
| `Sources/CDNSSD` | Avahi's dns_sd on Linux (macOS imports `dnssd`) |
| `Tests/HomeswiftTests` | Primitives (SRP vectors from fast-srp-hap) and a real controller (`TestController`) against the server |
| `Tests/HomeswiftPluginTests` | Config decoding, `PluginHost` with a recording plugin: cache, child bridges, id conflicts; controller storage, Eve history against fakegato's output |
| `docs/plugins.md` | How to write a plugin, the runtime's files, porting from Homebridge, where plugins live |
| `docs/ai.md` | The Assistant: configuration, providers, command line, use from a plugin, what reaches a provider |
| `docs/matter.md` | The Matter bridge: configuration, adding it to an ecosystem, the mapping table, security |
| `docs/mcp.md` | The MCP server: configuration, claude.ai over OAuth, scopes, confirmations, resources, prompts, security |
| `docs/ui.md` | The web UI: configuration, pages, security, what plugin authors ship |
| `docs/zigbee-zwave.md` | Zigbee2MQTT, its broker and zwave-js-server beside the bridge (docker-compose.yml's `zigbee` and `zwave` profiles), and adding their devices from Add accessories (Join) |
| `docs/translations.md` | The web UI's languages (English, French, Spanish, Portuguese): `i18n.js`, the catalogs `i18n-<lang>.js`, `t()`/`tn()`, plugins' `Web/i18n.js`, the style and the glossary |
| `docs/widgets.md` | The Accessories page's widgets: sizes, the wall, Adaptive Lighting, paused plugins, what a plugin does to get good widgets; screenshots in `docs/images/widgets` |
| `Tests/HomeswiftUITests` | Users and sessions, embedded assets are current, the server end to end with a cookie-keeping client |
| `Tests/HomeswiftMCPTests` | The protocol on a direct session (scopes, elicitation, config tools, resources), the HTTP transport and the stdio proxy against a real server on port 0 |
| `Tests/HomeswiftMatterTests` | The block, the conversions, and the bridge end to end: a plugin's accessories commissioned and driven by swift-matter's `Commissioner` over a memory network |
| `Tests/HomeswiftAITests` | Providers against a fake transport (request shapes, parsing, streaming, retries), redaction, schema checks, the Assistant on a fake provider |
| `Tests/HomeswiftNetworkTests` | The HTTP client against a NIO server, plain and with a self-signed certificate (trust, pin, mismatch), the RFC 2617 Digest vector, Wake-on-LAN packets over UDP, WebSocket and MQTT against a NIO server (`TestSocketServer`), AWS Signature V4 vectors, URL encodings byte for byte, the fakes |
| `Tests/HomeswiftNetworkTestSupport` | A library target for plugin tests: `FakeMQTTConnection`, `FakeWebSocket` and `FakeBLECentral`, in memory, no broker or radio |
| `Tests/HomeswiftFFmpegTests` | FFmpeg options and codecs per host, the process wrapper against a shell, RTP, fMP4 parsing on fixtures |
| `Dockerfile`, `docker-compose.yml` | The container image (bridge, Avahi, FFmpeg; `Scripts/docker-entrypoint.sh` starts Avahi, seeds config.json, drops to `PUID:PGID`), published to GHCR by `.github/workflows/docker.yml`; `docs/synology.md` |
| `Synology` | The Synology package: `build.sh` makes an `.spk` per architecture with Docker (`Dockerfile`: the binary on Amazon Linux 2, glibc 2.26 as on DSM 7.0; `bundle-libraries.sh` puts Avahi's dns_sd beside it), `conf/` (privilege, resources, the systemd unit), `scripts/`, the install wizard, `package/` (the `homeswift` command, `start.sh`); `.github/workflows/synology.yml` attaches them to releases |
| `site` | The homeswift.dev website, plain HTML, CSS and JavaScript (no build step, no dependencies), its icons and `CNAME`: `index.html` the home page (AI agents and the Assistant, a live demo in `home.js`), `bridge.html` the bridge (benchmarks, features, plugins, install), `privacy.html`. `fr/`, `es/` and `pt/` hold them translated: `index.html` generated by `Scripts/site-languages.mjs` from the English page and the catalogs `i18n-<lang>.js` (which `i18n.js` also loads for the demo's `t()` strings), `bridge.html` and `privacy.html` translated by hand. `.github/workflows/pages.yml` publishes it to GitHub Pages when it changes on main, every `.css` and `.js` address versioned by commit for Cloudflare's cache. Its benchmark numbers come from `Benchmarks/README.md` and its plugin list from `Plugins/`: update them together |
| `Benchmarks` | A separate package: `hap-bench`, a HomeKit controller that measures a server (pairing, requests, events, load, memory), `hap-bench-server` (a Homeswift bridge with N lightbulbs) and the same bridge on HAP-NodeJS under `hap-nodejs/`; `run.sh` compares them, `README.md` has the numbers |

## Commands

```sh
# Files under ~/Documents carry Finder metadata that codesign rejects: build and test outside the repo.
swift build --scratch-path ~/Library/Caches/homeswift-build
swift test  --scratch-path ~/Library/Caches/homeswift-build
Scripts/test.sh --scratch-path ~/Library/Caches/homeswift-build   # all tests; --target GoveeTests selects one macOS bundle; --skip-build reuses binaries; -- --filter X
swift run   --scratch-path ~/Library/Caches/homeswift-build homeswift -U /tmp/homeswift-dev   # a throwaway config dir
swift run   --scratch-path ~/Library/Caches/homeswift-build homeswift plugins
swift Scripts/embed-assets.swift web Sources/HomeswiftUI/Web Sources/HomeswiftUI/WebAssets.swift   # after editing a page
swift Scripts/embed-assets.swift prompts Sources/HomeswiftAI/Prompts Sources/HomeswiftAI/PromptFiles.swift   # after editing a prompt
node Scripts/site-languages.mjs   # after editing site/index.html or its catalogs (--check says when the copies are stale)
node Scripts/design-system.mjs    # after editing the web UI's style.css, common.js or catalogs: site/design/runtime copies them (CI's --check)
swift Scripts/embed-assets.swift plugin Plugins/ElgatoKeyLights ElgatoKeyLightsPlugin          # after editing a schema
swift Scripts/new-plugin.swift Lights Lights "Lights" --service lightbulb:brightness --service battery   # a new plugin; --list shows the services
swift Scripts/embed-assets.swift web Plugins/ElgatoKeyLights/Web Plugins/ElgatoKeyLights/Sources/WebFiles.swift ElgatoKeyLightsPlugin   # after editing a plugin page
swift run   --scratch-path ~/Library/Caches/homeswift-build homeswift-demo   # HAP_DEBUG=1 logs every request
# Working on the web pages: serve them from the checkout; a CSS save swaps in place, a JS or HTML save reloads.
HOMESWIFT_WEB_ROOT=$PWD swift run --scratch-path ~/Library/Caches/homeswift-build homeswift -U ~/.homeswift-tvtest
# Then, before committing, embed them again (UITests.webFilesAreCurrent checks):
swift Scripts/embed-assets.swift web Sources/HomeswiftUI/Web Sources/HomeswiftUI/WebAssets.swift

# After a HAP-NodeJS update (needs a built checkout of homebridge/HAP-NodeJS):
node Scripts/generate-definitions.js <hap-nodejs> > Sources/Homeswift/Model/Definitions.swift 2>/dev/null
```

## Rules

- **No Claude attribution in git.** Commit messages and pull request descriptions carry no `Co-Authored-By: Claude`
  trailer and no "Generated with Claude Code" line.
- **Conventional Commits.** Commit messages and pull request titles follow https://www.conventionalcommits.org:
  `<type>(<scope>): <summary>`, the type one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`,
  `chore`, `style`, `revert`; the scope the plugin or area, lowercase (`ecoflow`, `ui`, `mcp`, `hap`, `site`); the
  summary in the imperative, without a final period. A breaking change gets a `!` after the scope and a
  `BREAKING CHANGE:` footer.
- **Pull requests are assigned and labelled.** Open one with `--assignee @me` and at least one of the repository's
  labels (`gh label list`): `bug` for a fix, `enhancement` for a feature or an improvement, `documentation` for docs;
  a pull request opened without them gets them with `gh pr edit`.
- Apple does not publish the HAP spec outside MFi. Follow HAP-NodeJS's behaviour and check crypto against known
  vectors; never guess byte layouts.
- SRP stays on `CHAPMath`: a pure Swift big-integer library took minutes per pair setup in debug builds, which
  made the server tests time out.
- Never log setup codes, keys, tokens or pair-setup/pair-verify bodies (the trace log prints only their size).
- Aids and iids must stay stable for an accessory `id` (keys `aid/serviceUUID/subtype[/charUUID]`), or HomeKit
  loses rooms, scenes and automations. Plugins prefix ids with their platform name (`ElgatoKeyLights:<MAC>`).
- Accessory Information's Serial Number is the device's MAC address whenever the plugin can learn it (from the device,
  its hub or its cloud, never by waking a battery device for it), as uppercase hex without separators; a device shown as
  several accessories (a camera's lenses) adds `-<part>` to each (`105A952FAD17-wide`, `-tele`). Without a MAC, the
  device's own serial, else its id. The serial is display only: changing it never changes the accessory `id`.
- Run one demo or bridge per identity at a time: two processes advertising the same device ID make the Home
  app drop pairings.
- Tests use `MemoryStorage` and `advertise: false`; they never touch `~/.homeswift`. They wait for what they check
  (`eventually`), never a fixed sleep for something to happen, and take a plugin's real timings from its dependencies
  (a `timeScale`, a shorter delay) rather than waiting them out: the suite runs in seconds, every target at once. Plugin tests inject fake
  transports through a `PluginRegistry` closure (see `Plugins/ElgatoKeyLights/Tests`); MQTT, WebSocket and Bluetooth fakes are in
  `HomeswiftNetworkTestSupport`. A test of what a debounce or a gathering lets through runs it on a `TimerClock` its
  `ManualClock` moves (`ClimateControllerTests.aDragIsOneCommandWhenItStops`): on the real clock a stalled runner fails it.
- Keep Linux building: Darwin-only APIs go behind `#if canImport(...)`; `URLSession` needs
  `#if canImport(FoundationNetworking)`. CI runs the tests on Linux. dns_sd code must work with Avahi's
  compatibility layer (no `DNSServiceSetDispatchQueue`, shared connections or `DNSServiceGetAddrInfo`).
- Plugins live in `Plugins/<Name>/` with the layout of a standalone package, keep the platform name of the Homebridge
  plugin they port and load its blocks as they are (its option names are read; what the bridge writes is the canonical
  shape: Accessory Settings in `_accessories` by Device Id, docs/adr/0001-canonical-accessory-settings.md), and are
  registered in `Sources/HomeswiftCLI/Plugins.swift`. A device gets into the bridge through Setup (GLOSSARY.md,
  docs/plugins.md "Setup"): `discover`, `accountAuthorization` and `authorize`, never a pairing or login flow of the
  plugin's own page alone.
  Plugins depend on `Homeswift`, `HomeswiftPlugin` and shared transport targets of this package (`HomeswiftNetwork`), never
  on a new package. An accessory HomeKit wants on its own (a television, a camera) goes through
  `context.publishExternal`, which gives it a HAP server of its own under `external/`. A token a plugin stores goes
  in `context.secretFile` (sealed in the vault), never `jsonFile`; a secret in its configuration sits under a
  secret-named key (`Redaction.secretKeyPattern`), which the runtime seals, resolves and masks (docs/plugins.md, "Secrets").
- Words: GLOSSARY.md is the domain's vocabulary (Setup, Device Id, Accessory Settings, Excluded, Not in Home): use its
  terms in code, docs and the UI, and add a term there when one is settled; decisions hard to reverse go in `docs/adr/`.
- The executable target is `HomeswiftCLI`, not `homeswift`: that name is `Homeswift` on a case-insensitive
  file system.
- The Assistant: providers talk to the APIs over plain HTTP (no SDKs), through `HTTPTransport` so tests use
  canned replies; every input goes through `Redaction` before a request; the prompts' words live in Markdown in
  `Sources/HomeswiftAI/Prompts/` (one file per feature, `## name` per text, `{{value}}` placeholders; its README says how
  a file reads), embedded into `PromptFiles.swift` by `Scripts/embed-assets.swift prompts` (`PromptTests` fails when it
  is stale), and `Prompts.swift` fills in the values and wraps data in `<untrusted-data>`;
  plugins never depend on a provider (`context.assistant` is optional). Claude requests send no `thinking`
  settings, prefills or forced tool choices. Darwin-only `FoundationModels` stays behind `#if canImport`.
- The MCP server: every tool declares its scope and whether it is destructive; destructive tools go through
  `ToolCall.confirm` (elicitation, else a one-time code from the bridge's log that `HomeswiftCatalog.safe` hides) and every write is audited; locks, garage doors
  and alarms are written only by `set_security_accessory`; tool text from logs or devices is wrapped in
  `<untrusted-data>`. The protocol is implemented directly (no SDK): `MCPServer.protocolVersion` is the
  version to bump. `homeswift mcp` logs to stderr because stdout carries the protocol.
- Translations: every text a person reads on a page goes through `t()`/`tn()` (or `data-i18n` in HTML), with its
  French, Spanish and Portuguese in `Web/i18n-<lang>.js`, or a plugin's `Web/i18n.js` (`TranslationTests` fails
  otherwise); follow docs/translations.md's style and glossary. A change to homeswift.dev's text is made in its
  `fr/`, `es/` and `pt/` pages too.
- Screenshots follow the UI: a change to how the web UI looks retakes, in the same change, the screenshots that show
  it (`docs/images`, the README) and brings `site/` (homeswift.dev, which draws widgets in its own HTML) in step.
  `Scripts/docs-screenshots.mjs` retakes the wall, phone and paused shots (docs/widgets.md, "Screenshots": a
  throwaway bridge, plugins paused, light mode, 2x); names are demonstration names, never the user's real ones,
  and the name map stays out of the repository.
- Every button carries an icon beside its text: `actionIcon` in `el()`, `data-action-icon` in HTML (the names are
  common.js's `icons`), tabs and plugin pages included; a button with only an icon has an `aria-label`.
- A round button (icon only) is a circle: width, height and `min-height` all set to the same size, which matches its
  neighbours in the row (36px in a toolbar, 40px at phone width, where every button grows to 40px). `button, a.button` get `min-height: 40px` on touch screens, so a 36px
  circle without its own `min-height` becomes an oval. Check every changed toolbar at phone width (375px) as well as
  desktop width, and compare each round button's computed width and height with its neighbours'.
- The web UI: pages are plain HTML, CSS and JavaScript without dependencies or a build step; they are
  embedded, so edit `Web/` and rerun the embed script (the tests say when it is stale). The API is the
  `HomeswiftCatalog` surface; mutations need JSON bodies and a same-origin `Origin`. The OAuth endpoints outside
  `/api` (`/oauth/token`, `/oauth/register`, `/oauth/revoke`) are the exception the protocol requires: form bodies
  from claude.ai's servers, no `Origin`, no cookie; their tokens reach `/mcp` only. So is `POST /notify/act/<token>`, a
  notification's button (ntfy's http action, a Web Push action): its single-use token is its only credential, and it never
  sets a lock, a garage door or an alarm. An app a user who is not an
  administrator connects gets `HomeswiftCatalog.administratorOnly` hidden, as the UI's chat does. `HomeswiftUI`,
  `HomeswiftAiKit` and `HomeswiftMatter` are system platforms: the CLI starts them, `PluginHost` skips them. The first account
  needs the set-up code the banner prints (`UIServer.setupCode`), never logged; requests are answered only
  for the server's own `Host` names (`allowedHosts`). The UI's views are paths (`/plugins/<slug>/settings`,
  `/logs/<slug>?since=24h`; `Slug` and common.js's `slug` agree); a plugin instance's page is served at
  `/plugins/<slug>` with a `<base>` and a `<meta name="homeswift-plugin">`, and talks to its instance through `/api/plugins/<platform>/<name>/…` (`HomeswiftPlugin.webFiles`,
  `handleWebRequest`). A restart goes through `HomeswiftCatalog.scheduleRestart`, whose hook the CLI sets to
  stop everything and `execv` itself (`Restart.swift`); libraries and tests have none. Files the bridge
  keeps are written with `OwnerOnlyFile.write`.

## Releases

A release is a tag: SwiftPM resolves versions from `vX.Y.Z` tags. Bump `PluginHost.version` (shown by
`homeswift --version` and as the bridge's firmware revision), run `node Scripts/site-version.mjs` (the bridge page's
version and its and the README's Package.swift snippets follow it; CI's `--check` fails otherwise), move the `[Unreleased]` section of CHANGELOG.md
under the new version, commit, then `gh release create vX.Y.Z --title X.Y.Z --notes-file <section>` (the title is the bare version) and push the tag. There
are no binaries to sign yet. The Homebrew formula (`mp-consulting/homebrew-tap`, `Formula/homeswift.rb`) builds
`homeswift` and `homeswift-demo` from the release tarball and installs `THIRD-PARTY-NOTICES.md` and `LICENSES`.
The tap's workflow moves it to the latest release within 6 hours. Pushing the tag runs `.github/workflows/docker.yml`, which pushes
`ghcr.io/mp-consulting/homeswift:X.Y.Z`, `X.Y` and `latest` for amd64 and arm64 (each on a native runner); a
new GHCR package is private until its visibility is set to public in the package's settings.
