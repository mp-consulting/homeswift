# Homeswift

The HomeKit Accessory Protocol (accessory side, over IP) in Swift, and a Homebridge in Swift on top of it.
Library `Homeswift`, plugin API and runtime `HomeswiftPlugin`, the `homeswift` bridge (target
`HomeswiftCLI`), plugins under `Plugins/`, demo `homeswift-demo`. macOS 14+ and Linux.

## Layout

The short map; docs/layout.md says what each file holds. Read it before looking for where something lives.

| Path | What it is |
|---|---|
| `Sources/Homeswift` | HAP: `Model` (`Definitions.swift` generated), `Crypto` (TLV8, SRP-6a), `Pairing`, `Server` (HAP server, Bonjour, `MDNSResponder`), `Camera`, `DataStream`, `Controllers` (Adaptive Lighting) |
| `Sources/HomeswiftPlugin` | The plugin API and runtime: `PluginContext`, `PluginHost`, config, cache, logs, metrics, energy and meters, tariffs, Home Time, the vault and secrets, Setup, Accessory Settings, Eve history, climate, presence, Remotes |
| `Sources/HomeswiftCLI` | The `homeswift` binary; `Plugins.swift` lists the plugins compiled in |
| `Sources/HomeswiftUI` | The web UI: `UIServer`, auth, cameras, settings and setup routes, OAuth for claude.ai; `Web/` the pages (`WebAssets.swift` generated) |
| `Sources/HomeswiftMCP` | The MCP server: `HomeswiftCatalog` (tools, also the web UI's control surface), scopes, audit log, setup and settings tools |
| `Sources/HomeswiftAI` | The Assistant: providers, `Redaction`, `Prompts/*.md` (`PromptFiles.swift` generated), usage |
| `Sources/HomeswiftMatter` | The Matter bridge (docs/matter.md) |
| `Sources/HomeswiftNetwork` | Transports for plugins: HTTP, WebSocket, MQTT, mDNS, SSDP, CoAP, BLE, `ChildProcess` (never `Process.run()`) |
| `Sources/HomeswiftFFmpeg`, `HomeswiftWebRTC` | Camera plugins' FFmpeg and WebRTC |
| `Sources/CHAPMath`, `CDNSSD` | C Montgomery multiplication for SRP; Avahi's dns_sd on Linux |
| `Plugins/<Name>` | One plugin (`Sources`, `Tests`, `config.schema.json`, optional `Web/`). `ElgatoKeyLights` is the reference, `PhilipsAmbilightTV` the one with external accessories |
| `Tests/` | One target per library; `HomeswiftNetworkTestSupport` has the MQTT, WebSocket and BLE fakes |
| `Scripts/` | `test.sh`, `embed-assets.swift`, `new-plugin.swift`, screenshot and site scripts |
| `docs/` | `plugins.md`, `ui.md`, `mcp.md`, `ai.md`, `matter.md`, `translations.md`, `widgets.md`, `adr/`, `clean-room/` (specs of clean-room plugins) |
| `site/` | homeswift.dev, plain HTML in four languages |
| `Benchmarks/`, `Synology/`, `Dockerfile` | `hap-bench` against HAP-NodeJS; the Synology package; the container image |
| `.claude/skills/homeswift-plugin` | The skill for writing or porting a plugin |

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
node Scripts/site-version.mjs     # after adding a plugin or an MCP tool: the site's and README's counts follow the source (CI's --check)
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
