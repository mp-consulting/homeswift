# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- Daikin Cloud: the Onecta app's login of an account whose registration is pending (Gigya's 206001) starts over with a
  fresh sign-in once the registration went through, rather than going on with the one that had gone stale. A registration
  Daikin keeps pending, or refuses, stops the login until it is finished in the Daikin Onecta app, rather than sending
  the password again at every retry; the message says so. An answer of Daikin's login the plugin cannot read names what
  is missing in it.

## [0.40.0] - 2026-12-16

### Added

- Notifications have a History: Settings › Notifications › History lists what the bridge had to tell you, newest first
  under its days, with what became of each: sent, partly sent (a channel took it, another refused it, with the error in
  words), failed, not sent (no channel was on and set up) or held back by a limit (the same event about the same thing
  less than 15 minutes before, or 12 within the hour). It filters by time range, event and outcome, reads again by
  itself, and links a row a channel let down to the channels. Tests are listed too. It is kept as long as the Logbook,
  in `notification-history/` next to config.json. The MCP tool `get_notification_history` and
  `GET /api/notifications/history` read it.

### Changed

- The `config.json` the first run writes has a `{ "platform": "HomeswiftUI" }` block, so a Homebrew or source install
  starts with the web UI on port 8581, as the container image and the Synology package already did. The set-up code for
  its first account is printed with the HomeKit setup code. An existing `config.json` is left as it is.

## [0.39.5] - 2026-12-05

### Fixed

- Daikin Cloud: a unit a HomeKit scene turns on no longer shows off again half a minute later. Onecta answers reads with
  the old value for a while after a write, longer for a unit that has just come back online, and the plugin took that
  value as the unit's: a scene that turned a unit on showed it off at the next read. A value being written, or written
  in the last 90 seconds, now stands against a read that does not show it yet; a read follows the hold, and when the cloud still
  disagrees then, HomeKit shows what the cloud says and the log warns that the unit did not take the change. A WebSocket
  push, the unit's own report, ends the hold at once.
- LG ThinQ: a change made in HomeKit (an air conditioner turned on or off, its mode, target, fan or swing, any LG
  appliance's command) no longer flips back at the next read from LG. The value sent stands for 90 seconds against
  states that do not show it yet (the five-minute REST read, a full MQTT state), and the log says when the appliance
  did not take it. A state that lands while the command is still being sent is held too, and a setpoint the unit rounds
  (Fahrenheit, half-degree steps) counts as showing it.
- EcoFlow: an output or light switched from HomeKit stays as switched until a reading shows it, for up to 90 seconds
  instead of 2: the cloud, and the developer API's read kept for its interval, showed the old state for longer and
  switched it back. The log says when the device did not take the change.
- SwitchBot: a command no longer flips back when the status read 15 seconds later, or one landing while the command is
  still being sent, shows the old state, as it often did for a Bot, Lock or Curtain a hub relays. The power, a light's
  brightness and colour, a lock's target, a fan's and a humidifier's settings and an air purifier's Active stand for 90
  seconds until a status shows them. A webhook, the device's own report, shows its change at once, and a lock's
  current state is always what the lock reports, so Home never shows a door locked before it is.
- Ring: a camera's siren and in-home doorbell switch, and a chime's snooze and nightlight, no longer flip back at the
  read right after the change, nor at one landing while the change is still being sent. The siren's hold is short and ends at the first read that shows it on, so a siren that
  stops by itself still shows off.
- Govee: a light's, switch's, heater's, humidifier's or purifier's power and a light's brightness no longer flip back
  at the next AWS or HTTP status, nor drop to 1% when a late "off" report reaches a light just turned on. A LAN or
  Bluetooth report, the device's own, shows its state at once. Plugs kept every report out for 60 seconds after a
  command; they now keep out only the power, until a report shows it.
- Dolphin Pool Cleaner: starting or stopping a robot no longer shows the old state again after 15 seconds, or when the
  Home app reads it right after the command: the robot's shadow lags behind the command for longer. A start the robot
  did not take shows it stopped once the hold is over, with a warning, even when the shadow does not change.
- Imou: a camera's privacy, light, motion detection, night vision and other switches no longer flip back at the next
  poll, nor when a poll lands while the change is still queued for a sleeping camera. A night vision mode change is held
  as the mode itself, so a poll still reading the old mode does not undo it.
- The log says when a device did not take a change (`WriteHold`, GLOSSARY.md's Write Hold).

## [0.39.4] - 2026-12-03

### Fixed

- Philips Hue lights behind a wall switch keep Adaptive Lighting when the switch is turned off and on again. The bulb
  comes back in its Power On white (Natural Light's white for the time of day), and the Hue Bridge often never marks it
  unreachable in between, or only says the white a few seconds after it answers again. That white differs from Adaptive
  Lighting's, so it was taken for a white set in the Hue app and Adaptive Lighting turned off. A light showing exactly its
  Power On white now counts as its power coming back: Adaptive Lighting stays and sets its white at once.
- Adaptive Lighting no longer turns itself off on a light left without power for more than a day. While a bulb behind a
  wall switch shows No Response, the home hub cannot renew the Home app's day of whites, so the day ran out and Adaptive
  Lighting went off. The day now goes round again until the hub sends the next one, for a week at most
  (docs/adr/0016-a-days-schedule-goes-round.md).
- A light that comes back from No Response and says the white it came on in a few seconds later keeps Adaptive
  Lighting: for 10 seconds after a light comes on, a white it reports is taken as that white, and Adaptive Lighting's
  goes out again. On a Hue light, the white it comes on in is the one the bulb has taken: Natural Light's new white waits
  on the bridge while the bulb has no power.
- Zigbee2MQTT and Elgato lights with a Power On white (Natural Light or Custom) keep Adaptive Lighting when a wall switch
  is flicked off and on again, as Hue lights now do.

## [0.39.3] - 2026-12-03

### Fixed

- Lights in a group no longer end up in different colours when a colour and Adaptive Lighting's white are set one
  after the other. A light's commands now go to its bridge one at a time, in order: a change made while one is on its
  way waits for it, so a busy Hue Bridge can no longer take the older colour last and leave some lights on it, with
  Adaptive Lighting off. The same holds for the other plugins that gather a light's changes into one command (IKEA
  DIRIGERA, Home Assistant, Tapo, SmartThings, TP-Link, MagicHome, Xiaomi, EcoFlow).

## [0.39.2] - 2026-12-03

### Fixed

- Adaptive Lighting no longer turns itself off when a command waits its turn at a busy Hue Bridge (an automation
  turning several lights off and on at once). A light's own reports are now left alone for the settle time after its
  command comes back, not only after it goes, so a read still showing its old white is no longer taken for a change
  made outside HomeKit. The other lights plugins that gather their changes into one command (IKEA DIRIGERA, Home
  Assistant, Tapo, SmartThings, TP-Link, MagicHome, Xiaomi, EcoFlow) settle the same way.

## [0.39.1] - 2026-12-03

### Fixed

- Dolphin Pool Cleaner: following MyDolphin Plus 3.6, which signs in with a code Maytronics emails and gives the
  accounts it creates a random password, a config block's refused email and password now says, with Cognito's reason,
  that the account may have no password and to add the robot from Add accessories. An expired refresh token says to
  sign in again from Add accessories (plugin settings have no sign-in). `getToken` no longer sends `device_type`, as
  the app.

## [0.39.0] - 2026-12-02

### Added

- Notifications: a Security group, on by default and urgent: a lock jammed, an alarm that went off, and a door or gate
  left open for 10 minutes. Each is sent once while it lasts.
- Web UI: keyboard shortcuts (/ to search, E to edit, ? for the list); Select on the Accessories wall to size, hide or
  move several accessories at once; Cancel in the wall's edit mode; a Page not found view for unknown addresses.

### Changed

- Web UI: Status opens with the bridge's setup code while the Home app has not added it, and with a plain warning
  while secrets are still in config.json. Paused plugins read Paused everywhere, apart from No Response. The scene and
  automation editors lead with what they need first. Settings pages keep one primary button, a visible Danger zone and
  a Restart needed tag on the fields that restart the bridge. Touch targets on the wall and the time ranges are 44 points.

### Fixed

- Philips Hue: a bridge whose certificate a firmware update renewed could not be reached, and could not be paired again:
  the plugin pinned the certificate it first saw, and Setup kept that pin. The bridge is now trusted by Philips' bridge
  CAs and its bridge ID, so a renewed certificate changes nothing, and the same bridge at a new address keeps its key.
  Another device answering on the bridge's address is reported as such (set the bridge up again), not as a bridge
  that cannot be reached. A key kept without its bridge ID (from `bridge.json`) is dropped: set the bridge up again.
- The Assistant: `start_setup` and `discover_devices` without a block name took the platform's name for it. A plugin
  whose only block has another name ("Philips Hue" for PhilipsHue) got a second block, with every device twice. They
  now use the platform's only block, and ask which one when it has several.
- Daikin Cloud: a unit that dropped off Daikin's cloud for a moment refused HomeKit until the next poll, up to an hour
  later while the WebSocket is connected, since the WebSocket never says a unit is back. A write to a unit last seen
  offline now reads the units again first (at most once a minute, failed reads included, and not with fewer than 20
  calls left today) and goes through when it is back.
- The Assistant's chat: a message saying something does not work ("I cannot start the heating") no longer makes it
  change the device on its own; it looks for the cause and offers the change. After setting a device, it says what the
  device was set to rather than what it is doing, which the device has not reported yet.

## [0.38.4] - 2026-12-01

### Fixed

- Dolphin Pool Cleaner: when Maytronics' MyDolphin server refuses every request (a 403 page from its load balancer
  during an outage), the log and Setup say so, with the status, rather than calling it a failed sign-in.
- IKEA DIRIGERA: an outlet, light or door sensor found unreachable when the plugin read the hub stayed No Response in
  the Home app after it came back, until a restart. Its reachability now follows the hub's events both ways.

## [0.38.3] - 2026-11-28

### Fixed

- Tapo cameras: the Home app's sound on an iPhone was cut every moment. FFmpeg counts Opus's RTP timestamps at 48 kHz
  and HomeKit at the sample rate it asked for, so an iPhone took the audio for twice as fast as it was; the plugin now
  restamps the packets, and sends them one every 20 ms where FFmpeg sent three or four at once. Opus runs in its
  speech mode, which sounds less compressed at HomeKit's 24 kbit/s, and the jitter buffer splices less often.
- A camera that offers another codec than before (a plugin update: Opus where it offered AAC-ELD) raises the bridge's
  configuration number, for controllers to read its stream configurations again. An iPhone that still asks for the
  old codec needs the camera's bridge removed from the Home app and added again.

## [0.38.2] - 2026-11-28

### Fixed

- Tapo cameras: no sound in the Home app when a home hub asked for 60 ms Opus packets at 24 kHz. Those
  packets did not fit in the 188-byte RTP packets the audio's FFmpeg made, and it ended at once; audio packets now
  go up to 1316 bytes.

## [0.38.1] - 2026-11-28

### Fixed

- Tapo cameras have sound in the Home app's live view and the web UI's. The camera's G.711, which FFmpeg misreads,
  is taken out of its stream, held in a jitter buffer that adapts to the camera's bursts (0.2 to 0.3 s on a steady
  connection), and encoded as Opus when FFmpeg has libopus, else AAC-ELD (AAC in the web UI). FFmpeg processes can
  now be given inputs beyond standard input (`FfmpegProcess(extraInputs:)`, `send(_:toInput:)`).

## [0.38.0] - 2026-11-25

### Changed

- Every thermostat and air conditioner is mapped to Apple Home the same way, by one `ClimateController`
  (docs/adr/0013-climate-is-mapped-once.md): a unit in auto stays Auto, a mode Apple Home has no name for (dry, fan
  only, eco) keeps the mode shown and an idle state rather than passing for Auto, Cool or Heat, a Heater Cooler's mode
  never turns it on, a temperature set while a unit is off is sent, or kept for its next turn-on when it refuses one
  then, and a unit with one target shows a range around it in auto (2 °C wide), the range written while its middle is
  still the target. The Home app's writes of one change reach the device as one command, one command at a time, and a
  failed one puts the tile back as the device last said. Plugin authors: CONTRIBUTING.md and docs/plugins.md.

### Fixed

- Adaptive Lighting, on every light: a light that comes on keeps it and takes the white for now at once, rather than at
  the next minute. A light behind a wall switch came back from its power cut in its power-up white (a colour bulb in a
  colour), which every plugin took for a change made outside HomeKit and turned Adaptive Lighting off until it was turned
  off and on again; a light turned on in a white from its own app or a switch did the same. One turned on in a scene's
  colour still stops it. Until the white it has just sent reaches the light (just turned on, resumed from the web UI, or
  the light just came on), what the light reports is not taken for a change made elsewhere either. Plugin authors: each
  report goes to `lightReported(on:reachable:colour:)`, which decides for every plugin alike
  (docs/adr/0015-one-report-decides-adaptive-lighting.md).
- LG ThinQ: an air conditioner in auto shows as Auto, where it showed Heat or Cool by its room's temperature, with its
  range around the target; a temperature set while it is off goes out when it is turned on (it was dropped), and a mode
  button switched off goes back to the unit's last mode, chosen in Apple Home or on the unit.
- SmartThings: an air conditioner's dry and wind modes keep its mode shown (dry showed as Cool, wind as Off), its own
  auto (`aiComfort`) counts as Auto, and a thermostat's configured heat and cool modes count as Heat and Cool; one
  change goes out as one request, 0.3 s after the last write, within SmartThings' 12 requests a minute.
- Google Nest: eco keeps the thermostat's mode shown, with eco's range, and a temperature set in eco is refused rather
  than sent; one set while it is off goes out with its turn-on, and one change is one command (SetMode, then SetHeat,
  SetCool or SetRange), gathered for 0.6 s within Google's 5 commands a minute.
- Home Assistant: a climate entity in dry or fan only keeps its mode shown (they showed as Cool), its low and high go
  out together in one `set_temperature`, and the thresholds no longer have to be 5 °C apart.
- ESPHome: dry and fan only keep a thermostat's mode shown, and one change goes out as one climate command.
- Xiaomi MIoT: an air conditioner in dry or fan keeps its mode shown and reads idle, a heater no longer turns on when
  Heat is chosen (Active does), and a unit that is off reads Inactive rather than Idle.
- Govee: the H7130, H7131 and H7132 heaters show whether they heat (it was never set), Inactive when off; fan only
  keeps the mode shown rather than passing for Heat, Heat chosen from it heats at low, and a mode never turns a heater
  on. A failed command puts the tile back at once rather than after 2 s.
- Dyson: a Hot+Cool's Thermostat no longer reads Heating just because heating is on: it shows what the heater reports,
  idle with the fan off, and a temperature set while heating is off is sent without turning it on.
- Daikin: an air conditioner in dry or fan only keeps its mode shown rather than passing for Auto, a unit offers only
  the modes it has, its state is idle once the room has reached the setpoint, and both thresholds of one change are one
  command, the auto setpoint moved to their middle only when one changed. A hot water tank whose setpoint cannot be set
  refuses it rather than taking it silently.
- tado°: a temperature set while a zone or an air conditioner is off waits for its next turn-on rather than turning it
  on, an air conditioner in fan, dry or tado's auto keeps its mode shown rather than passing for Cool, its heating
  power tells whether it heats, and an overlay tado refuses fails the write and puts the tile back (it kept the value
  written until the next poll). One change within 400 ms is still one request.
- eWeLink: an air conditioner (UIID 151) keeps Auto, and its dry and fan modes keep its mode shown; a thermostat (UIID
  127) tells whether it heats from its work state and no longer adds its temperature offset twice when the device sends
  no temperature; a simulated thermostat puts its state back and fails the write when its relay cannot follow.
- Tuya: an air conditioner in dehumidify or fan keeps its mode shown and its range around the target in auto (fixed
  thresholds that refused writes before), a thermostat's eco is a mode of its own rather than Cool, Off is offered only
  with a switch, and an infrared air conditioner's tile follows each change at once. A heater (qn) shows as Heat rather
  than Auto: an automation that set it to Auto sets it to Heat again.
- SwitchBot: an infrared air conditioner's mode and temperature of one change go as one command, at once (the 1.5 s
  wait stays for its fan speed).
- Ring: a thermostat's mode and set point chosen together are one request to the hub, a failed one shows No Response
  rather than failing unseen, and Ring's auto or eco keep the thermostat on with its last mode rather than Off.
- Somfy TaHoma: a thermostat's mode and target chosen together go out as one execution (a Hitachi heat pump's as one
  `globalControl`, built from the change rather than stale values), the target shows whatever the device is doing,
  and a failed execution puts the tile back as the device last said.
- Z-Wave JS: a thermostat's fan, eco or other modes keep the mode and target shown, and one with both setpoints has its
  heat-to and cool-to thresholds in Auto.
- Zigbee2MQTT: a thermostat without a system mode no longer always shows Heating (its room's temperature tells), a mode
  such as sleep keeps Heat and the setpoint shown, Off is offered only when the device lists it, and one change goes
  out as one `/set` message.
- Govee no longer disables itself when the bridge starts before its network: when neither the LAN nor Govee's cloud
  answers, it sets up again 30 s later, then later and later up to every 5 minutes. When only the cloud does not answer,
  the devices on the LAN and Bluetooth run, the account's others keep their accessories (they were removed before), and
  the whole setup runs again once Govee answers. A login Govee refuses is not tried again (its new-device check emails a
  code each time), and a LAN-only block whose devices do not answer gives up after 10 setups, about 37 minutes.
- Wingman: an Apple Home accessory keeps its id in Homeswift when HomeKit on the Wingman Mac gives it a new one (all of
  them changed once when a Mac moved to another network). It is recognised by its Serial Number, else by its home, room,
  name and model, so its Automations, Groups and Accessory Settings keep working; it was removed and added as a new
  accessory before. The Home Link likewise keeps Rooms, Zones and Groups that Apple Home gives new ids. Accessories that
  changed id before this release are not recovered.

## [0.37.2] - 2026-11-16

### Fixed

- The Logs page no longer crashes a phone's browser on a long range: it draws the newest 2,000 lines (500 on a phone) and
  the next ones as you scroll up, rather than every line of the range at once (7 days on a phone: 6,366 lines and a
  page 340,000 px tall before, 500 lines and 28,000 px now). On a phone its histogram stays under the header.
- The Filters badge in a phone's bar has a ring of the bar's colour, so it stays apart from the lit Filters button.

## [0.37.1] - 2026-11-16

### Fixed

- The Logbook reads a long range quickly and stays light: it holds the latest 5,000 entries at most (the histogram picks
  a span to read further back), adds older and newer entries to the list rather than drawing it again, and lays out
  only the days in view; the bridge skips the entries outside a page's range without decoding them, and counts the
  hours from their times alone. On 86,542 entries: Show all 17.2 s → 0.8 s, a scroll 297 ms → 41 ms.
- On a phone, the Logbook's Filters sheet keeps Clear filters beside the count and its time ranges whole, three a row,
  in a box with a card's corners; the Logs page's sheet starts with the time range.

## [0.37.0] - 2026-11-16

### Added

- The Logbook shows its whole range as a histogram, each hour's changes day after day, with a range slider under it:
  drag a handle or across the bars, or tap a day, and the list shows only that span. **Show all N days** reads every
  entry at once, the time range has **Custom…** for any days kept, and **Follow** keeps the newest in view at any
  width. `GET /api/logbook/hours` counts the entries.
- The Logs page has the same histogram: each hour's lines at the levels shown, errors in red; a span picked on it is read
  from the log on disk. `GET /api/logs/hours` counts the lines by level.
- The Logs page's and the Logbook's filters are a column beside the log from 900 px wide (from 1180 px before), and a side
  sheet behind Filters between a phone and 900 px, so the log starts right under its bar.

## [0.36.0] - 2026-11-16

### Added

- **The Logbook scrolls back through its whole range**: the page showed the latest 300 entries of its range and no
  more, which cameras' motion can fill in a few hours, so 7 days or Everything kept still ended that morning. Scrolling
  near the oldest entries (the list's foot, on a phone its top) reads the next ones, back to the range's start; Show
  earlier there does it by hand, and the count says when there are more. The API and
  `get_logbook` take `until` and answer `more`.

### Fixed

- **The Status page's Energy log keeps its Show less in Safari 17**: on a wide window, a half-width card was given the
  height of its row, which Safari 17 measured short, and the end of the expanded log (its Show less) was cut off.
- **The chat's dictation no longer sends half a sentence**: the browser's dictation ends at the first breath, and the
  chat sent it there ("And I don't want" without the rest). It listens on through pauses and sends after two seconds of
  silence, or on send; stop still keeps the words unsent.
- **Wingman's writes land in the order they were made**: a slow lamp mirrored from Apple Home, switched on then off in
  quick succession, could take the off before the on and stay lit, since Wingman handed each to HomeKit as it came and
  one given up on (a timeout, an Automation restarted) still went on. A write to a characteristic now waits for the one
  before it, and one that a later write overtook while it waited is not sent.
- **A stopped chat answer reads "Stopped."**, not "the stream ended without a result" as if the provider had failed;
  and a tap on the voice's stop that lands on the answer's stop, as dictation ends and sends, no longer stops the answer
  it just sent.

## [0.35.0] - 2026-11-15

### Added

- **An automation step can set a Group**: a Set a value step names a Group (`group:…`) as well as an accessory, and the
  bridge writes the value to every member's control at once; a member that is gone or refuses fails the step by name
  without holding back the others. The step's picker is a tree in a searchable menu: the rooms as headings, each Group
  with its members under it, filtered by kind, offering only the controls every member shares. `list_automations` names
  the Group, and `save_automation` takes its id.
- **Settings › Config's Go to**: a searchable menu of the bridge, each platform's block and each accessory's jumps to the
  one chosen, the others folded; a folded block shows its name (and platform) at the end of its line. On a phone it is
  in the bar's ⋯.

### Changed

- **The Assistant's button floats at the bottom right on every page**, at every width, never in the header: beside
  Edit on the Status and Energy pages, and at the foot of the full-screen wall's and graph's column of buttons. On a
  phone, a page with a bar of its own keeps its button there.
- **Notifications is a tab of Settings** (`/settings/notifications`; `/notifications` leads there), between Vault and
  Updates. Each channel has its own glyph and colour, quieter while it is off, and its settings open when it is turned
  on; the events are in groups (Homeswift, Accessories, Automations, Backups, the Assistant) with the daily digest's time
  under its switch. Save is offered once something changed and leaving then asks first; the Save bar floats in line with
  the Assistant's button, one row on a phone.
- **The chat's microphone stands out**: a tinted circle in the accent beside Send.

### Fixed

- **The Accessories toolbar's Assistant button is a phone's only again**: a desktop window showed it beside the header's.

## [0.34.1] - 2026-11-14

### Fixed

- **The Assistant's mic answers a tap on an iPhone**: iOS Safari reports the click after a finger's tap as a mouse's,
  which the mic took for a press it had already handled, so a tap started nothing; the click now goes by what pressed
  it.

## [0.34.0] - 2026-11-14

### Added

- **Voice transcription on the bridge**: a `transcription` in the HomeswiftAiKit block (an OpenAI-compatible
  `/audio/transcriptions`: OpenAI's, or a local Whisper server) has the chat's mic record the microphone and the bridge
  write down what was said (`POST /api/assistant/transcribe`), as the Claude app sends its voice to a speech service:
  the same in every browser, Firefox and iPhones without Siri dictation included. Claude reads no audio; without a
  transcription the browser's dictation stays.
- **Voice transcription on this Mac**: `"engine": "apple"` in the `transcription` (Settings: Browser, This Mac or Server) has macOS 26's on-device speech
  recognition write the words down: free, private, no key, a language's model downloaded once; on Linux or an earlier
  macOS the bridge logs it and the browser's dictation stays.

### Changed

- **Dictating to the Assistant shows your voice**, as in the Claude app: while the mic listens, the field takes the
  composer's first row and the second is a waveform of your voice across it, between × (discard what you said), ■ (stop,
  the words stay in the field) and send. On an iPhone or iPad, where dictation holds the microphone, the bars follow
  whether a voice is heard. The waveform is now shared with a camera's Talk (`HomeswiftCommon.waveform`).
- **Settings read better on a wide window**: a settings form's own fields (the Assistant's key, address and model) sit in
  columns like its sections' rather than each running the page's width; a section that is one object (Voice
  transcription, Budget) shows its description, then its fields across the section; a few choices can be a segmented
  control (`x-schema-form.type: "segmented"`), the chosen one described under it; a page's own tabs (Settings, Energy,
  Scenes) span the page's width. On a phone a page ends clear of the tab bar, the floating Assistant and the save bar.

### Fixed

- **FFmpeg asked to be quiet stays out of the log**: a command line with `-loglevel error` (a Tapo camera's live view and
  snapshots, a talk's audio) no longer has its command and every line FFmpeg writes logged at info, such as a Tapo camera's
  `Could not find ref with POC` on each live view; FFmpeg's output still shows when it ends unexpectedly, and with a raised
  level (`level+verbose`, debug).

## [0.33.0] - 2026-11-14

### Changed

- **A list entry's settings read as a settings app's**: in a plugin's list (cameras, lights, devices), switches sit in a
  list, a row each with the switch at the end, and the settings that depend on one sit indented under it, shown only
  while it is on; a number writes its unit at the end of its field; a long value takes a whole row. Schemas place
  settings in tabs with `x-section`, `x-sections` and `x-general`, and under their switch with `x-parent`
  (docs/plugins.md). IP Cameras uses them: Camera (name, stream, audio, HomeKit Secure Video, speaker), Motion and
  doorbell (with its MQTT topics only while one is on), Video, and Details (manufacturer, model, serial, firmware, their
  defaults in the empty fields).

- **The Remotes page shows what the Home app does on a press**: each Button lists Apple Home's automations on its
  presses (single, double, long), read through Wingman with what they change ("In the Home app: Portillon"), beside
  Homeswift's Controls. Apple Home keeps them: they are changed in the Home app. `list_hub_automations` names such a
  trigger as a press of a remote's Button, by Homeswift's id of the remote and the Button's number in the Home app.

### Fixed

- **The Accessories page's Filters menu filters in place**: choosing a bridge, a device type, a Zone, Online, No
  Response or Show hidden redraws the wall without loading the page again, keeps the menu open with its ticks and
  counts following, and brings a long wall back to its top. Before, the page reloaded, the menu closed and a wall
  scrolled down showed only the end of what was left.
- **Talking from the Home app reaches the camera again**: with FFmpeg 8, the return audio of UniFi Protect cameras,
  IP cameras with a `returnAudioTarget` and the other plugins on the shared return audio never started, FFmpeg failing
  to bind the iPhone's address (`bind failed: Address not available`) that the SDP gave as its connection address. It
  now gives the loopback, where the demuxer forwards HomeKit's packets.
- **A camera's buttons keep their size beside a message**: a long one ("The microphone is blocked for this page")
  wraps onto two lines instead of narrowing the buttons.
- **The camera's Talk button becomes a waveform**: while someone talks, the microphone button widens into a red pill
  with the voice's level scrolling beside its icon, as in the Home app, in place of the "Talking on" text; its scale
  follows the voice and the room, so syllables rise and pauses fall flat.
- **The Camera filter keeps doorbells**: a doorbell's camera is a Camera too, on the wall and on the Graph.
- **A search or a filter closes up the wall**: on a wall whose widgets were dragged to cells of their own, those left
  by a search or a filter are packed together in the order their cells read, rather than keeping the gaps of the ones
  left out. Edit still shows the cells, and the cells themselves never change.

## [0.32.0] - 2026-11-14

### Added

- **Talk through a camera from its card**: a camera with a speaker (UniFi Protect cameras and doorbells with two-way
  audio, Reolink, IMOU, an IP camera with a `returnAudioTarget`) has a microphone button on its view in the web UI.
  Press it to speak through the camera, again to stop; it turns red while the microphone is on, and the camera's own
  sound is muted meanwhile so it does not echo. The audio goes over a WebSocket, or over short requests behind a
  proxy that does not pass WebSockets. It needs the web UI over HTTPS, as browsers give the microphone to secure pages
  only. Plugins take it through `talkFormat(accessoryID:)` and `talk(accessoryID:_:)`, the same `Talk` as HomeKit's
  return audio.

### Changed

- **The Users page lists people in rows**: each with their initials, name, role and the day they were added, a
  Two-factor pill (amber, "No two-factor", when it is off; only its icon on a phone) and the ⋯ menu, in place of a
  card each.

### Fixed

- **The restart and update confirmation's buttons stay on one line**: "Update and restart" wrapped onto two lines in a
  half-width button; each button now takes its own width, and the two stack, the main one on top, when a translation
  leaves no room for both.

- **Removing a group Apple Home already deleted is no longer "refused"**: when a plugin moves to a child bridge, Apple
  Home deletes its groups, and the bridge's own removal of them, sent once the Home Link was back, showed as
  "Apple Home refused: no group …". It now counts as done, and such a refusal already shown goes away.

- **The Logbook's time ranges no longer wrap on a wide window**: in the filter column, "24 hours" and "Everything kept"
  broke onto two lines two a row; the four ranges now take a row each, as the levels do.

- **A talk's end is no longer logged as an FFmpeg failure**: each IMOU talk from the Home app ended with "FFmpeg process
  ended unexpectedly with an exit code of 0" and all of FFmpeg's output as errors, though the audio played; FFmpeg
  finishing once the talk's audio ends is now a normal end.

## [0.31.1] - 2026-11-13

### Changed

- **Plugins on a child bridge stand out**: a violet Child bridge pill on the Plugins page, and the violet child bridge
  tile with the pill in Settings › Child bridges' list of plugins, where those on the main bridge are grey.

### Fixed

- **A remote's Button saves again when one gesture switches a Power Switch**: the Button sheet's Power Switches are one
  list for every gesture, and each Control got all of it, so a press that toggles an outlet listed there was refused
  ("is both what it drives and its power"). A Control now leaves its own targets out of its power, and keeps its saved
  power only while it drives the same things.
- **The Home Link no longer waits on devices that are not the bridge's**: an accessory of Apple Home that does not
  respond (a Matter light showing No Response) kept the link down, and its Pending Changes waiting, while one of the
  accessories Homeswift publishes on its own was not in Apple Home. It now waits only when Apple Home's manufacturer or
  model for that accessory may be that of one of Homeswift's, or is unknown.

## [0.31.0] - 2026-11-13

### Added

- **Automations' steps at the same time**: a toggle in the editor (and `parallel` in `save_automation`) starts the
  Steps between two waits together rather than one after the other, so a set of lights changes at once; a wait still
  holds back the Steps after it. A single Step can also start with the one before it (**Starts with the step before**).
- **Automations' Overlapping and Queued modes**: a trigger during a run starts another run alongside it, or runs it
  again once the run under way ends; at most 10 runs of one Automation at a time.
- **The Assistant's automation drafts** choose the mode, the steps at the same time and the steps that start together.
- **Remotes drive Appliances**: a remote's press, double or long press turns switches, outlets, fans, air purifiers,
  TVs, heaters, humidifiers and valves on and off, beside lights and shutters (a hold or a wheel still dims lights and
  moves shutters only).
- **A remote's gestures each have their own list**: the Button sheet has a card per gesture, its action and what it
  acts on, devices, Scenes and Automations in one searchable list; a press runs Scenes and starts Automations beside
  turning its devices on or off. A Control's `scene` is now `scenes`, a list (the old key is still read).
- **Remotes open garage doors**, and lock and unlock, arm and disarm: a remote drives whatever it is given, doors and
  windows moving as shutters do. The Assistant asks before it attaches one of them to a remote.
- **One Function of an accessory as a remote's target**: a two-channel relay's channel, a power strip's outlet, a fan's
  light, picked under its accessory, without separating its Functions in Apple Home; turning Separate Functions on or
  off keeps the remote's controls on them.
- **A remote's button starts Automations from the Remotes page**: **Also starts** under a press, a double or a long
  press adds the Automation's press Trigger for that button, its Conditions still checked; `set_remote_controls` takes
  them as `automations`.
- **A plugin's list of entries opens each in a side panel** (Dummy's accessories, a TV's sources): its fields under
  General and each group of settings (a schedule, a notification) as a tab, marked when it holds a value, instead of
  every field of every entry opening in place. Dummy's form shows each setting only for the types and schedule kinds it
  applies to.

### Fixed

- **The Valve's medium tile** fits its icon, clock and name, with the clock centered; a valve with no duration shows Run
  or Stop alone rather than a 00:00 clock that never counts.
- **Joining the Functions of a device a remote drives** (Separate Functions off) asks first when the whole device holds
  a lock, a garage door, an alarm or a security control.
- **A remote's control on one Function** keeps working when Separate Functions is turned off outside the settings
  (config.json, `update_config`, a restore).
- **A Button saved with a hold and a long press's Automations at once** is refused before anything is written, rather
  than after its controls were saved.

## [0.30.1] - 2026-11-12

### Changed

- **The phone's page bars**: the Logbook (search, Filters, live follow with the newest entry at the foot), Settings ›
  Config (its menu, state and a round Save) and Scenes (search, rooms as Filters, a round New scene) get the glass bar the
  Logs and Plugins pages have; every bar's buttons are white circles, the one in use or that adds in the accent.
- **One Assistant button on a phone**: at the right end of a page's bar, beside Edit on the Status and Energy pages,
  else floating over the tab bar; no longer in the header or the More panel.

### Fixed

- **The Log Doctor on a phone**: its answer shows above the page's bar rather than behind it.
- **The Status page's Edit on a phone**: a touch scrolls the page; only a section's grip drags it.
- **The Assistant's sparkle**: its gradient is no longer covered by a dark stroke.
- **Philips Ambilight TV**: Ambilight's on and off are read from the TV's settings menu where it has one. Some models
  (2024 Google TV OLEDs such as the 77OLED848/12) report Ambilight off from `ambilight/currentconfiguration` and
  `ambilight/power` while it is lit, so a poll turned the tile back off about 10 seconds after it was switched on. Switching
  off selects the menu's Off entry on those TVs (a style OFF left the menu on its last style, and the tile came back on),
  and the brightness goes to the menu node the TV reports rather than a fixed id. TVs without the menu entries work as
  before. Ported from homebridge-philips-ambilight-tv 1.9.7.
- **A scene's switch in the Home app turned off right after on**: the off waits for the scene's run to end and then puts
  the lights back, rather than being refused as "already running" and leaving the switch on.
- **Two quick slider writes landed the older one**: Ring's dimmers, chimes and hub accessories, Shelly Gen1's rollers
  and colour lights, and Zigbee2MQTT now claim their place in line when HomeKit writes, not when the write's task runs,
  so the last level sent is the one the device keeps.

## [0.30.0] - 2026-11-12

### Added

- **Apple Home's hidden groups**: the Wingman page lists the groups of fewer than two accessories that the Home app does
  not show (counted in Apple Home), with a bin to remove one and Remove all, each confirmed first; the Assistant and MCP
  clients have them as `list_empty_groups` and `remove_empty_groups`. The Wingman settings link to them: a plugin's schema
  names sections of its page with `pageLinks`, shown beside Open its page.
- **Apple Home's refusals in plain words**: "already exists" and "limit reached" (HMErrorDomain 13 and 49) say what they
  mean and point to the Wingman page's hidden groups, and a message Apple Home gave several times shows once with a count.
- **Remove a room**: in Edit, a red bin beside each room's name removes it once confirmed; its accessories go to No room,
  and with the Home Link it goes from Apple Home too.
- **A phone's tab bar**: Status, Accessories and Automations as tabs along the bottom and More for the other sections,
  Account and the Assistant, lit while one of them is shown.
- **A phone's page bar**: the Accessories, Logs, Plugins and Audit log pages keep their actions in one glass bar above
  the tab bar (the search, Filters with a badge opening a sheet of the other filters, and the page's own buttons), which
  rises with the keyboard. A phone held sideways keeps this layout, with a compact tab bar.
- **Logs and the Audit log follow live on a phone**: the newest line or entry sits just above the bar and new ones arrive
  there; Follow is a pause button beside Filters, and a round arrow goes back to the newest while scrolled up. The log
  is the whole page, every other line a shade lighter; audit entries are short cards, and an open Details stays open.

### Fixed

- **Search zoom on iPhone**: the phone's search fields are 16px, so iOS no longer zooms the page in when one is tapped.
- **Home Link waiting for confirmation**: while a first link waits to be confirmed, changes made here wait with it
  instead of reaching a home not yet confirmed.
- **Apple Home's Default Room**: an accessory in it is in no room here; the Default Room no longer becomes a room of the
  bridge's.
- **Accessories without a serial number**: one that is not on a bridge (a TV's own AirPlay entry) no longer holds the
  Home Link down once every accessory Homeswift publishes on its own is found in Apple Home.
- **Refused group creations**: a refusal whose group left the wall is settled by the next group change that reaches
  Apple Home.
- **Philips Hue serial numbers**: the device's Zigbee address as uppercase hex without separators (`001788010BC7A5E4`),
  as every plugin spells a serial number.
- **Home Link refusals**: the Accessories page no longer shows what Apple Home refused once there is no Home Link
  ("Pair Homeswift Wingman"); a refusal goes once a later change to the same room, zone, group or accessory reaches
  Apple Home, and names accessories rather than giving their ids.
- **Groups Apple Home already has**: a group made on the wall whose name Apple Home already has, often a group the Home
  app hides because an earlier attempt left it with fewer than two accessories, is linked to that group and given the
  wall's accessories, instead of being refused ("HMErrorDomain 13: Object already exists in the home") and dropped.
- **Home Link waiting for serial numbers**: the reason now names the accessories (and their rooms) whose Serial Number
  Homeswift Wingman has not read, so the one holding the link down can be found in the Home app.

## [0.29.0] - 2026-11-11

### Added

- **Climate controls**: responsive S, M, L and XL layouts with interactive temperature gauges, stepped fan speed,
  and separate vertical and horizontal swing buttons for supported Daikin Cloud, LG ThinQ and Xiaomi MIoT devices.
  Standard combined Swing Mode remains available to HomeKit controllers.
- **Valve timers**: duration selection up to one hour and a live split-flap countdown, with tap-to-stop and reset.
- **Battery tiles**: liquid level waves, charge-dependent colours and a centred charging indicator across all sizes.
- **Weather skies**: the Weather tile draws its condition by day and by night (sun and rays, moon and stars, clouds,
  fog, rain, snow, lightning), with looping motion that stops under reduced motion.

### Changed

- **Accessory controls**: full-width light sliders, temperature controls for supported colour lights, consistent
  Adaptive Lighting icons, centred shutter controls and accessory settings drawers opened without leaving the page.
  A shutter's large and extra-large tiles draw its slats as the small ones do and are dragged as their slider, with
  their buttons centred. A light's tall brightness shows its figure at the top, and a colour light's extra-large tile
  is taller than its large one: brightness and White across the tile, and sixteen colours under them. The colours
  are distinct hues, and once some have been picked every size shows the most used first. A tap or a long press on a light's
  icon on a large tile opens its colour wheel, which stays open for a press (a long press on a small tile too), and a
  colour picked on the wheel is kept among the swatches. A long press on a colour swatch opens the wheel to change that
  swatch, kept in this browser. Small and medium climate tiles read "19.5° → 21.5°", the target in the mode's colour;
  the medium tile gives its name two lines and its dial the room it has. Arranging the wall, each tile is dimmed a little darker and its size bar sits in its middle, on dark glass.
- **History and Logbook**: compact filters, scrollable lists, alternating rows and collapsible day groups; graphs
  retain their original appearance. Dashboard plugin chips link to their pages and consumer sparklines show hover guides.

### Fixed

- **Power stations**: an output on a station tile is held to turn off, as a lock is held to unlock (a tap turns it on);
  the sheet's switches and the EcoFlow page confirm before switching off attached devices. The large tile's outputs
  no longer clip.
- **Light capabilities**: avoid showing colour controls for lights that do not support colour.
- **Climate controls**: keep menus clear of controls at phone widths, support thermostat power and target changes,
  and show only the swing axes a device can operate. Power is a switch, as on other tiles; a thermostat that was off
  resumes in Auto; the dial's keys keep to its steps. LG ThinQ shows the device's swing again after a write ignored
  while off, and Daikin Cloud no longer rebuilds the accessory when a mode lacks a swing axis.
- **Valve timers**: the large tiles and the sheet draw again, a run counts down from the chosen duration rather
  than the last run's, the countdown sits in the middle with Run and the duration (wide enough to read) side by side under it, larger on the extra-large tile, and it starts with Run rather than waiting for
  the valve to report In Use.
- **IKEA DIRIGERA**: every TRADFRI constant-voltage driver dims only, without colour controls.
- **Sensor tiles**: the large and extra-large tiles show the sensor's own reading large instead of an empty panel, a
  temperature on a two-scale dial thermometer (the user's unit outside, the other inside, one needle, a band graded
  from cold blue to hot red), and a number in the status line carries its unit.
- **Design tokens**: use the shared spacing, corner and weight tokens for valve countdown digits.

- **Home Link**: wait for Wingman to read missing accessory serial numbers before applying changes or adopting
  groups. Incomplete HomeKit identity data no longer treats present accessories as absent or drops group members;
  Pending Changes resume when the identities arrive.

## [0.28.1] - 2026-11-11

### Fixed

- **Home Link identity**: keep cached, read-only Accessory Information readable when a device is unavailable, so
  Wingman can match its serial number to the accessory already in Apple Home. Device-state reads and paused-device
  writes still report No Response, and no offline read handler is called.

- **Groups and Wingman**: explain incompatible selections in the picker, recheck queued group changes against Apple
  Home, preserve pending edits across read-only reconnects, and show HomeKit refusals instead of silently losing them.
  A rejected new Group is removed locally; Wingman selects the control service and rejects members of another Home.
  Primary lights can group while retaining their associated controls in the Group menu. The picker explains Apple
  Home’s separate-tiles display setting; group commands leave associated effect switches unchanged.

- **Imou**: the siren switch's reset remains off when its timer finishes before the write returns.

- **Web UI setup**: saves the first account's Home Language before returning, so an immediate config import
  does not race that save and fail with “config.json changed”.
- **Reolink**: a momentary switch's reset remains off even when it finishes before its write returns.

- An accessory's History named a Meter with an Energy Role by its key: a STREAM's showed "Consumption · home" and
  "Consumption · grid", which read as the STREAM's own use when they are the whole home's. Such a Meter is now named by
  its role (Home use, Grid, Solar, Battery), the home's use and the grid's said to be the whole home's.
- A year of days on an accessory's History was labelled by day numbers alone (25, 30, 3, 10…), with nothing to say which
  month they were in; it is now labelled by month, a January by its year.

### Changed

- **Status editor**: compact sections into movable rows on phones, unify edit headers, and use full-area frosted glass while dragging.

- **Web UI**: manage plugins through compact lists and a responsive inspector; unify Logbook filters, simplify Audit search, and tighten Backup, Setup, and Logs layouts.

- **CI**: drain complete test output before exiting, preserving large failure diagnostics and removing the final fixed wait; distinguish build caches by architecture and toolchain/platform identity.
- **Builds**: initialize the scene artwork and light-show catalogues through typed private factories, reducing repeated module type checking while preserving their contents and lazy initialization.

- **Development commands**: `bin/dev build` builds the bridge and its dependencies (`--all` retains the full
  product build), and `bin/dev test` and `check` build tests once and use a bounded parallel runner on macOS.
  The toolchain's default build engine is retained. Embedding unchanged assets preserves generated files and
  their timestamps, batches all assets into one Swift invocation, and includes both Shelly schemas and prompts.
  Test bundles run longest first using measured durations, and CI notices completed tests sooner.
  `bin/dev test Govee` builds/runs just that macOS test target; `--target` selects a bundle explicitly,
  and `--skip-build` reruns existing binaries. Timing fixtures avoid random fingerprints and debounce races.
  Full macOS runs use sixteen bundles with four tests each and reuse validated binary-directory lookups.
  Parser comparisons avoid formatting overhead, and the camera claim stress test avoids repeated host
  interface enumeration while retaining all rounds and separate routing tests.
  macOS debug builds use two compiler batches per target to reduce clean-build time;
  `HOMESWIFT_BUILD_BATCHES=0` restores automatic batching, and release/Linux defaults are unchanged.

## [0.28.0] - 2026-11-09

### Added

- **Power On**: every light's settings say what it does when its power comes back, from a wall switch or after a power
  cut, as its device can: its default, Last on, Power loss recovery, Off, or Custom at a brightness and white. The device
  keeps it, so what its maker's app sets shows here too. Philips Hue, Matter Devices, Zigbee2MQTT (`power_on_behavior`,
  `color_temp_startup`) and Elgato Key Lights have it; the Assistant reads and sets it (`power_on`, `set_power_on`).
- **Natural Light**: the bridge's own Power On, every light's that can have it unless given another: the light comes
  back as it was, on or off, in the white for the time of day, warm at night and coolest at midday by the sun at the
  Location. The bridge keeps the white the light comes back in up to date through the day; a light whose power-on is
  changed in its maker's app keeps that one.

### Changed

- **Elgato Key Lights**: the plugin no longer applies its power-on settings (`powerOnBehavior`, `powerOnBrightness`,
  `powerOnTemperature`, plugin-wide and per light) at each start; a light's Power On is set on its settings sheet, and the
  legacy keys are written out of the block (a light that had its own keeps what its device has).
- The full-screen wall's page dots are a smaller pill, its slots narrowing with many rooms so it always fits a phone.
- The full-screen wall's and graph's Filters, Leave full screen and zoom buttons sit at the bottom right on every
  screen, in the thumb's reach, rather than over the first widgets; on a phone above the Assistant's button, the page
  dots on its line. Every floating round button (the Assistant's, the sections', the full-screen ones, the Status page's
  Edit) is one size, 54 px, on every screen, and the Status page's Edit sits above the Assistant's button on a wide
  window as on a phone, rather than overlapping it.
- The Status page's bridge card shows its plugins as a cloud: each tag as large as its share of the accessories, in its
  own colour, with its count as a badge.
- The scene editor's values, a scene animation's speed and brightness, and an accessory's number controls (a TV's
  contrast) use the wall's sliders: a light's warm fill, its whites, the colour wheel's hues. A colour is a hue and a
  saturation on those sliders beside a swatch, rather than the browser's colour picker.
- **Remotes**: the lights, blinds and Power Switches a Control drives are listed by room, a Group's lights under its
  row (ticking the Group ticks them all), and the list stays open while several are ticked, with Done on a phone. Its
  search and kind filters stay at the top while the list scrolls.

### Fixed

- **Matter Devices**: adding a Thread device on a host that has no route to its Thread network (a Linux kernel that
  does not learn the border routers' routes, as on a Synology NAS) now says so and names the network's prefix, instead
  of asking for a new code. The plugin's README explains how to add the route.
- **Web UI**: on a phone, a card's menu sheet that is taller than the screen (the Accessories filter) keeps its grabber
  at the top as it scrolls, instead of scrolling it under the sheet's edge where it could not be dragged.
- **Energy**: the battery gauge on the house picture showed more than the battery's charge: its top cell was lit
  whole, only dimmer, so 61 % looked like four cells of five, and on a small picture the cells' glow ran together. The top
  cell now fills only to its share, and the cells stay apart.
- **Energy**: the house's battery charge averaged every battery the bridge records, a portable power station's too
  (an EcoFlow River's 99 % with the STREAM system's 27 %). It is now the home battery's alone: the units whose power is the
  home's battery, on the house and on the Status page's battery tile. The Battery level chart still shows each device's.
- **Matter Devices**: a Thread device it already has that stops answering on such a host (after a restart, or a new
  Thread prefix) says the same on the plugin's page, rather than only that it does not answer.
- A history chart built before it was shown (an accessory's Consumption by day) stayed at its smallest width; its
  value labels lost their first digit ("12.5 kWh"), the last two day labels overlapped, and months of days read as
  hatching.
- **Remotes**: Power Switches changed under More were not saved when what the Control drives stayed the same.
- On a phone, the accessory list opened from a remote's editor could hide its search field (above the screen, or
  behind the keyboard); it now keeps to what is visible.
- On a phone, a side sheet's buttons (Save, Cancel, Done) sat on the screen's bottom edge in the Home Screen app: they
  now stay above the home indicator, and in reach under a long form.

## [0.27.0] - 2026-11-09

### Added

- **Matter Devices** plugin: Homeswift becomes one more Matter controller of devices other apps already have
  (multi-admin). Turn on a device's pairing mode in the app that has it, then **Add a Matter device…** on Add accessories
  with its code: Homeswift commissions it onto a fabric of its own (its keys in the vault) and follows it over CASE with a
  subscription, Thread devices through their border router. Lights, plugs, switches, contact, occupancy, temperature and
  humidity sensors, batteries and remotes' buttons show in HomeKit; a remote's wheel (IKEA BILRESA) dims any light of the
  bridge, a step per notch as it turns (its Controls, on the Remotes page). Forget removes Homeswift from the device. Its page lists each device, how it is
  reached and its last events, and the pairing windows open on the network. Each device's attestation is checked against
  the Matter registry (its manufacturer's root certificate and the CSA-signed certification), as Apple Home and Home
  Assistant do; an uncertified device is added only once the person says so, told why.
- **Remotes**: every remote Homeswift has, from any plugin, in one place (Automations › Remotes): its Buttons and Wheels by
  Channel, the Home app's numbers for them, and what each gesture does. A Control (GLOSSARY.md) is run by the bridge the
  moment a remote is pressed: a press, a double or a long press toggles lights and shutters, turns them on or off, runs a
  Scene or stops moving shutters; holding a button dims them until let go (up, down, or each hold the other way); a
  wheel steps them per notch; relays that power the lights (Power Switches, eWeLink's) switch on before they brighten and
  off past the lowest level. Pressing a remote's button finds it on the page. Controls are a Core Accessory Setting of
  the remote (`controls`), applied without reloading its plugin; the Assistant sets them with `list_remotes` and
  `set_remote_controls` (one Button or Wheel at a time, checked first). A change a Control makes shows the remote in the Logbook. Locks, doors and alarms are never driven,
  nor anything a plugin marks a security control (docs/adr/0009-remote-controls-are-not-automations.md).
- Plugins report their remotes' moments beyond HomeKit's three presses (`PluginContext.declareRemote`, `remoteMoment`):
  a hold's start and end, a wheel's notches. Matter Devices (BILRESA's wheels), Philips Hue (a Tap dial's ring, a held
  button), Zigbee2MQTT (a held button that reports its release) and Z-Wave (Central Scene's held keys) do; the other
  plugins' buttons run their Controls from the presses HomeKit gets, a long press as a hold of two seconds. Wingman's
  mirrored presses are sent as events, so a remote paired to Apple Home is a Remote too.
- Plugin pages open an accessory's Settings in the side sheet over themselves (`homeswift.openAccessorySettings`), the
  same editor as the wall's ⋯ Settings: the settings form (`forms.js`), the sheet and its confirmations (`common.js`) are
  shared rather than the main app's alone.
- Automations start on a button's press (`press`: single, double or long, every press, of a Stateless Programmable
  Switch of any plugin): a remote's double press applies a Scene. The editor offers it as When a button is pressed.
- The settings forms show a field with more than ten choices (a home's lights) as its chosen ones and a searchable menu,
  whose pills keep one kind of choice (lights, blinds, switches, scenes: `SetupOption.group`); a list of several kinds
  is grouped by kind.

### Fixed

- Wingman: a read of Apple Home's homes from before a room was renamed or a Zone changed through the Home Link could
  finish last and put the old name back until the next read; it now gives way to the newer one.
- **WebRTC**: a DTLS peer that sends a flight again, over several datagrams, gets this side's answer once rather than
  once per datagram. A busy host whose peer retransmitted made a burst of repeated Finished messages, and OpenSSL 3.0
  counts each against its 12 timeouts: it closed the session before any media or data went through.
- **Philips Hue**: a scene created, changed or removed, a room renamed, a scene recalled or a light's action is shown
  once the bridge's answer is: a read the plugin's own poll overtook was dropped, and the write returned before the newer
  one applied it (a new scene was not found a moment after it was made).
- **Matter Devices**: a device's link says connected once its subscription's first report is in and handled, so a
  remote's next press is acted on rather than taken for one from before Homeswift was there.
- **MQTT Thing**: an outlet's energy counter takes a power reading before Current Consumption shows it, so the time it
  counts from is the reading's own.
- **Home Assistant**: a new accessory is added with its entities' states, its battery and its availability already
  applied, so HomeKit never sees it a moment with the services' defaults (a lock unsecured, a plug off) or No Response.
- A light restored from the accessory cache, before its plugin found it again, was not a Lightbulb to what looked for
  one (a remote's Controls, their choices): a service type is now its UUID.
- The Energy flow card's house shows the battery's charge on the battery itself: small glowing pills lit to the level,
  amber and then red as it runs low, in the battery's perspective. **Values** puts the live figures on the picture:
  solar, the grid, the home and the battery's charge, each where its conduit lands.
- On a phone, an accessory's details on Energy › By accessory slide in over the list as iOS pushes a screen; Back, or the
  phone's back gesture, slides them out again.
- The **Energy page** (`/energy`, in the side menu once there is energy): Overview (the Energy section's units, editable
  as Status, its layout each user's own), **By accessory** (a row per device with its days, share and cost, and a panel
  of when it used energy this week, hour by hour) and the **Energy log** over 2, 7 or 14 days, searchable. Status keeps
  Energy flow and The big picture by default.
- **Best hours today**, an energy widget: the day's hours by the sun's usual share and the Tariff's prices, and the best
  window. At a glance's widgets are made wide or small and moved in the edit mode.
- `/api/metrics/consumption` gives a bar per hour up to two weeks with `step=hour`.
- The Status page's **edit mode**, as iOS's Control Center: **Edit** (or a long press on a section) makes the sections
  sway, each with a remove badge and a handle; a section is dragged anywhere on it into place (or moved with the arrow
  keys); **Add a section** brings back a hidden one or adds an energy widget. It replaces Customise this page.
- **At a glance**: small energy widgets added from the edit mode (Power now, Today against usual, Self-powered today,
  Solar today, Batteries, Energy cost this month), kept in each user's `dashboard.widgets`.
- The Energy section's **big picture**: one Week / Month / Year for everything under it, tiles for the home's use, the
  self-powered share, the cost and what went to the grid, a usual day shaded behind each day's bars, and **Where it
  goes**, the home's use as blocks by device. **Worth knowing** and the **Energy log** tell the last two days in
  sentences: the night floor, a device always on, Meters that say nothing, two units reporting the same figures, a
  charging state flipping, the busiest hour, the sun, the batteries and each run of a device. The power charts fold
  under the rest. Each of these is a section of its own, moved, removed and added back one by one in the edit mode, the
  half ones two to a row on a wide screen; Activity's four charts too. The edit mode names each section and lists them
  all, those shown ticked with Remove.
- **Worth knowing** and the **Energy log** are worked out on the bridge (`EnergyStory`): `/api/metrics/energy/story`
  answers them as codes and values for the page to word, the MCP tool `get_energy_story` with an English sentence each,
  and a new flapping or night floor goes out as the notification event **Something stands out in the energy use**,
  once a day at most each.

### Changed

- The Simple house style is rendered again: framed 3:2 with the model centred (no empty sky, no zoom on the page), a night
  that reads as night (the garden in shade, the rooms lit), and the battery's cells dark so the live charge gauge is the
  only one; the script writes the gauge's place and the solar array's corners into the layout.
- Plugins' energy history imports run the same way for all of them, in the runtime (`context.energyHistory`,
  docs/adr/0009-one-energy-history-import.md): where each stands, a restart going on from there, the last days read
  again every six hours, a failure tried again in ten minutes and said on the Status page, a new way of reading
  dropping its old hours. EcoFlow, Shelly and Daikin Cloud use it; their former files are taken over once, so nothing
  is read again.
- Daikin Cloud: each unit's energy use goes on a Meter of its own, its last two weeks from the cloud included and its
  24 months before them (each month spread over its days), so the units
  are devices on the Energy page (By accessory, Where it goes, the Energy log) rather than the home's use. The
  `energyHistory` setting goes: what it imported as the home's use is dropped once, so nothing is counted twice.


- **EcoFlow**: a STREAM system's cloud history goes onto the unit whose live readings carry the system's flows, so each
  hour is counted once (it went onto the lowest serial while another unit recorded the same hours); the history's home
  use is the balance of its flows, since the cloud's home chart is the grid import on a system with a smart meter. A
  device's charging state reaches HomeKit once it has held a minute: a RIVER's pass-through flipped it every few minutes.
- **LG ThinQ**: an air conditioner's power goes into its Meter as Current Consumption (watts); it went into Total
  Consumption, a kWh counter, so the Meter recorded nothing or the wrong energy. ThinQ1 units, which report no power,
  declare no Meter.

## [0.26.0] - 2026-11-08

### Added

- **Home Assistant** plugin (experimental, tested against a fake server): a Home Assistant server's lights, switches,
  covers, locks, thermostats, sensors, fans, media players' power, scenes, scripts, buttons, valves, alarm panels and
  humidifiers over its WebSocket API, one accessory per HA device; set up from Add accessories with a long-lived access
  token, entities that come back from this bridge through HA's HomeKit Controller skipped, and a `mirror` setting for
  entities HA's own HomeKit bridge already publishes.
- **EcoFlow** switches outputs and sets charge limits: an Outlet per controllable output (AC, AC2, DC 12 V, USB) beside
  the Battery, the charge and discharge limits as Accessory Settings, on the app's route and the developer API. Writes
  go to the models confirmed first (STREAM Ultra and AC Pro, RIVER 3 and 3 Plus) unless **Writes on untested models**
  is on. A STREAM's AC1 and AC2 and a RIVER 3's 12 V are read back from the device. A RIVER 3 Plus's light is a
  Lightbulb (Dim, Bright) and an SOS switch. The plugin's page shows each output as a power button, in the accent
  colour while on, and the light's modes beside its own.
- **Roborock**: the suction is the Fan's Rotation Speed, a **Mop** switch sets the water, Identify makes the robot
  speak, and the plugin's actions (MCP, the Assistant) list and clean rooms by name, set the suction, water and mop
  route by name, find the robot and clear the robot's or the dock's error.
- **SwitchBot over Bluetooth**: `connectionType` `BLE`, `OpenAPI` or `BLE/OpenAPI` (Bluetooth, then the cloud). Meters,
  contact and motion sensors read from their advertisements with no request; Bots, Curtains, Plug Minis, bulbs, strips,
  Blind Tilts and Smart Locks take commands locally.
- Plugins share one Bluetooth adapter (`HomeswiftNetwork`'s `Bluetooth`), and a `HomeswiftWebRTC` target begins the
  WebRTC stack for Ring and Nest cameras: STUN, ICE, SRTP and SRTCP, vector-tested, and DTLS 1.2 with DTLS-SRTP as
  client and server, checked against OpenSSL. The plugins' signalling comes next.
- `PluginContext.forgetImportedEnergy()` drops everything a plugin imported with `importEnergy`, for one that moves
  to importing the same history through its Meters, and `PluginContext.forgetImportedHours(ofMeter:deviceID:)` what it
  imported onto one Meter, for a history that moves to another device's Meters. `EnergyRole.meterHour(of:)` and
  `flows(of:)` turn an hour of the home's flows into a Meter's and back (docs/plugins.md).

### Changed

- **EcoFlow** imports the cloud's energy history through the STREAM's meters (solar, home, grid, battery) rather than
  as the home's flows, so the Status page's **Consumption by device** has the cloud's past as well, not only the
  month and year views. A bridge that already imported it drops that import and reads the whole history again, once:
  the two would be added together. The STREAM the history goes onto is kept from one run to the next (an Excluded one is
  never chosen); a full import saves its progress month by month, and one whose battery and grid charts are refused
  part way is made again from that month rather than marked done. LG ThinQ imports no history, so its meters still
  have nothing for the days before the bridge measured them.
- The Status page's **Consumption by device** reads a period by the meters that measured something in it. A home
  meter with no figures for the period (a system added since, a history that does not reach back that far) no longer
  makes the whole home nothing while the devices inside it drew kWh; the grid's meter stands for the whole home when
  solar and the batteries have nothing to say about those days. Meters with nothing for the period are listed last,
  muted, as **Not measured**; with nothing measured at all, only the message is left.

### Fixed

- The Status page's **Consumption by device** no longer reads as though the devices inside the home belonged to the
  last meter that measures the whole home: where several do, a line names what the rows under them are inside.
- An hour whose energy was imported a role at a time (a system's meters, one per Energy Role), or from a source with
  solar and home use beside one with solar alone, has the share of the home's use that solar covered worked out from
  the sources together, instead of being left unsplit or missing the other source's solar.
- A meter whose plugin only imports its hours, or whose device is offline after a restart, keeps its Energy Role on
  **Consumption by device**: the role its plugin suggests is kept with the meter's history.

## [0.25.0] - 2026-11-07

### Added

- The Status page's Energy section opens on an **Energy flow** card, followed live: a cutaway house whose wiring
  lights up in the colour of what feeds the home (solar, the battery, the grid, in proportion when they share), by
  day or after sunset at the bridge's Location by night, in each user's **House style** (Appearance: realistic,
  simple, beach, cabin, apartment, snow, Christmas, Halloween, or a photo of their own with its parts marked); or a
  diagram of solar, the grid, the battery and the home, now or for today so far. Its details panel sits beside the
  picture on a wide window; **More details** unfolds today's biggest users and what powered the home through the day.
- **Language & Region** on Appearance: besides the Language, each user picks their Regional Formats (12- or 24-hour
  time, the order of numeric dates, the decimal and thousands separators, the first day of the week) and whether
  moments show in **Home Time**, the home's time zone, or the device's. Automatic keeps the language's and browser's.
- **Home Time** and the **Home Language** are Bridge Settings: the home's time zone (the host's unless set; the
  Status page warns about a host in UTC), which Tariffs, Automations and schedules are always written in, and the
  language of notifications on shared channels and the daily digest, the first account's to begin with. Browser
  notifications come in each reader's Language.
- **SmartThings** plugin (`HomeBridgeSmartThings`, new, experimental): Samsung SmartThings devices through its cloud
  API, signed in on Add accessories with your own OAuth-In app (a SmartThings Developer plan is needed since November
  2026): lights with Adaptive Lighting, switches, outlets, fans, thermostats, air conditioners and purifiers, locks,
  garage doors, shades, valves, sensors, buttons and security systems, Samsung washers, dryers, dishwashers, ovens,
  fridges and robot vacuums (a power or Start switch and a Running sensor), TVs published on their own, and scenes.
  Updates come by server-sent events, else by one device list call per period; rotated refresh tokens are saved to
  the vault before use, and copies of Homeswift's own accessories through its Matter bridge are skipped. A clean-room
  implementation compatible with the blocks of homebridge-smartthings-oauth and homebridge-smartthings-ik.
- Zigbee and Z-Wave devices are added from **Add accessories**, without opening Zigbee2MQTT or Z-Wave JS UI: **Add a
  Zigbee device…** lets devices join Zigbee2MQTT's network for two minutes and is done once the device is interviewed;
  **Add a Z-Wave device…** includes one into a network set up, granting the security classes it asks for and asking
  for its S2 PIN, or takes one out of the network (an exclusion). Setup's Join (GLOSSARY.md):
  `NewDevices.joined(label:)` for plugins whose devices join their own radio network, `SetupOutcome.removed` for one
  that left it.
- The Status page's Homeswift card lists the Zigbee and Z-Wave USB sticks plugged in (`/dev/serial/by-id`), and
  `get_system_info` gives them as `radios`.
- docker-compose.yml runs Zigbee2MQTT with its MQTT broker, and zwave-js-server, beside the bridge, under the
  `zigbee` and `zwave` profiles: docs/zigbee-zwave.md.
- Xiaomi (platform `miot`, experimental): Mi Home Wi-Fi devices on the local network over miIO, each mapped to HomeKit
  from its MIoT spec (lights with Adaptive Lighting, plugs, purifiers, humidifiers, fans, heaters, air conditioners,
  curtains, sensors), and robot vacuums, MIoT or the older Roborock-family ones; Setup signs in to the Xiaomi account
  with a QR code or a password and an emailed code, or takes a token per device or Add by address. A homebridge-miot
  block loads as it is; its extra switches (buzzer, LED, modes, screen, motor) are now off unless turned on. The
  plugin's page and the Assistant read and set every property of a device's spec.

### Fixed

- The Logbook no longer tells someone who is not an administrator which changes a named user or MCP client made: a
  `sourceName` filter alone applied to people too, whose names the answer leaves out.
- `save_automation` asks the user first for a change to an Automation that touches a lock, a garage door or an alarm,
  when the change sends only some of its fields (its steps without its triggers).
- A single-mode Automation triggered while it runs no longer starts its first Step before it is refused, and one whose
  run ends at once is no longer left marked as running for good.
- The History's day files stay in time order when two writes happen at once, and a chart starts from the right value.
- A Zigbee device the network already has, interviewed again as it rejoins, is no longer taken for the device a Join
  waits for; a Z-Wave removal that ends without naming a device says only that it ended.

## [0.24.0] - 2026-11-07

### Added

- Automations: a Person who comes home or leaves is a Trigger, and so is Anyone Home (the first Person coming home, the
  last one leaving), `{"type": "presence", "id", "arriving"}`, chosen in the editor as **When someone comes home or
  leaves**, by MCP clients and by the Assistant's drafts.
- Presence (platform `Presence`, experimental): the Persons who live in the home, each known by the devices they carry,
  and an occupancy sensor for each, home while one of their devices is on the network (the ARP table and a TCP probe of
  its address) and away once none has been for a grace period (`graceMinutes`, 10 by default); Anyone Home, occupied
  while any Person is. A Person is added on Add accessories (**Add a Person…**): their name, the web UI user they are,
  and their devices picked from those on the network, named from mDNS and the router's DHCP names, with a word on
  setting a phone's private Wi-Fi address to Fixed. The wall shows Persons as Home or Away; a user linked to a Person
  sees "You are home" on the Status page and Account. Who is home is on the host's `PresenceBoard`
  (`context.presence`, `GET /api/presence` for the signed-in user's own Persons), with arrivals, departures and Anyone
  Home's changes for Automations' Triggers. In Docker it needs host networking.
- Setup: a prompt's `warning` and an option's `badge`.
- Helpers, a new core plugin: accessories whose state the bridge derives from other accessories, with no device behind
  them. A Threshold is on while a reading is above or below a value, with an off value for hysteresis; a Combine shows
  the lowest, highest or average temperature, humidity, light level or power of several sensors; a Stays is on once
  something has been in a state for longer than a duration (a door open for more than 10 minutes). Add one with **Add a
  Helper…** on the Add accessories page, and change its sources and values in its settings. A source missing or not
  responding makes the Helper No Response.
- Plugins: `context.hostAccessories`, `observeHostChanges` and `observeHostStructure` read every accessory on the
  bridge and follow their changes; `newDeviceLabel` names Add by address for devices that have no address;
  `accessorySettingChoices` gives a Plugin Accessory Setting choices that depend on the home; Setup has a `choices`
  field, several options picked.
- Web UI on a phone: the Accessories page's tools are one bar at the bottom, beside the sections' button and in reach of
  the thumb, in both views: Wall and Graph, then round buttons for the search (it opens over the row and rises with the
  keyboard), Filters with its count, Edit and the options (Full screen and Add accessories are in their menu on the wall).
  Filters has a funnel and Edit a pencil, apart from the options' sliders.
- Web UI on a phone: the Plugins page lists your plugins and the catalog as rows of one list, not a card each: a row
  opens the plugin (its page, else its settings), its state and ⋯ at the end, a note only when it is not running as it
  should and Set up when its account waits; a catalog row ends with a round Add.
- Web UI: the Assistant's block (HomeswiftAiKit) is named Homeswift Ai Kit on the pages, as the web UI's is Homeswift UI.
- Web UI: Settings › Assistant has the Assistant's whole form (the provider, model and key, the MCP server), saved from
  there, under its test, usage and budgets, rather than a link to the block's page.
- Web UI on a phone: the Assistant's button floats just above the sections' button at the bottom right, rather than in
  the header at the top.
- Web UI: the Assistant chat's model is a menu under its title, of the provider's models: each user picks their own,
  kept in their preferences, from the next message on (`GET /api/assistant/models` lists them for anyone who may chat).
- Gas and water Meters: a plugin declares one with a kind (`context.meter(_:deviceID:device:kind: .gas)`), reads it in
  m³ (`record(cubicMetres:)`, `MeterHourImport(start:cubicMetres:)`), and the bridge keeps it by the hour for years, as
  it keeps electricity's. Gas stays in m³, is never converted to kWh and never counts in the Home Energy. Tariffs take
  a kind and a price per m³. The Status page's Energy section gets a Gas card and a Water card with Week, Month and
  Year history, and Settings, Bridge a Gas tariff and a Water tariff. `get_consumption` gives each Meter's `kind` and
  `unit` and filters by kind; `get_tariffs` gives each kind's Tariff in force.
- Weather, a plugin: the weather where the home is, from Open-Meteo with no account or key, for the Location set
  under Settings, Bridge. One accessory with a Temperature sensor and Eve's air pressure, condition, wind speed, rain
  in the last hour and UV index, a Humidity sensor, and an Is raining occupancy sensor for automations. It updates
  every 15 minutes and at once when the Location moves, and appears as a Weather widget on the Accessories wall.
- History and Logbook: the bridge records every characteristic change of every accessory under `history/`: states at
  each change, numbers at most every 10 seconds (at once past their step, else once settled) and by the hour (lowest,
  average, highest) for years. The Logbook lists state changes, targets set and every write, each with its Change
  Source: the Home app (by pairing), a Homeswift user, an MCP client, an Automation or Scene, or the device itself.
  Retention is a Bridge Setting (`historyDays`, 14 by default; `historyYears`, 10).
- Web UI: an accessory's sheet has a **History** tab beside its controls, a chart per characteristic over 24 hours, a
  week or a year (a state as a band of its values); a **Logbook** page (`/logbook`) filtered by room, accessory and
  Change Source.
- MCP: `get_logbook`; `get_accessory_history` reads the History of every characteristic, with the Eve history where it
  goes further back.
- Z-Wave JS plugin (experimental): the nodes already on a Z-Wave network, through zwave-js-server's WebSocket API, the
  server Z-Wave JS UI and Home Assistant's Z-Wave JS add-on run. Switches and outlets, dimmers, colour lights, white
  lights' colour temperature with Adaptive Lighting, fans, window coverings, garage doors, sirens, door locks,
  thermostats, motion, contact, leak, smoke, CO and CO2 sensors with their tamper status, temperature, humidity and
  light, batteries, Central Scene buttons, and meters that count in the Energy section. The server is found over mDNS or added
  by its address; a dead node answers No Response. Including and excluding nodes stays in Z-Wave JS UI.
- Diagnostics: **Download diagnostics** in a plugin's and an accessory's ⋯ menu (administrators) saves one JSON file to
  attach to an issue. It holds the versions and platform, the Plugin Settings and Accessory Settings with their secrets
  masked, the accessories' services and current values, the plugin's last 1,000 log lines redacted, and its errors and
  warnings over the last week. Names are kept. MCP clients get the same bundle from `get_diagnostics`, administrators
  only.
- Automations (`/automations`, beside Scenes): Triggers (a time, the sun, cron, an accessory's change, a value that
  stays so for a while, a number crossing a threshold), Conditions, and Steps run in order (apply a Scene, set a value,
  wait, wait until, notify, a plugin's action that needs no confirmation), in Restart or Single mode. Locks, garage doors
  and alarms are never set by one. An Automation may be a switch on the Homeswift Scenes accessory, which turns it on and
  off. The Assistant drafts one from a sentence, for review. MCP: `list_automations`, `save_automation`,
  `run_automation`, `delete_automation`.
- Actionable notifications: an Automation's Notify Step carries up to three buttons (apply a Scene, set a value, open a
  page), each a single-use token valid 15 minutes: ntfy actions, a Telegram inline keyboard (its callbacks read with
  getUpdates), Web Push actions in Chromium; elsewhere, and for a lock, a garage door or an alarm, a tap opens a
  confirmation page behind sign-in (`/notify/<id>`). Notifications' taps open their page on ntfy and Pushover too, at the
  new **Address in notifications**.
- ESPHome: passive Bluetooth LE sensors through ESPHome's Bluetooth proxies: BTHome v2 (open, or encrypted with a
  bindkey), Xiaomi MiBeacon (LYWSD03MMC and others on stock firmware, with their bindkey) and Govee thermometers (H5072,
  H5074, H5075, the H5100 family, H5179). Each sensor heard is a Discovered Device of the kind `sensor` in Add
  accessories, and asks for its bindkey when it encrypts; its temperature, humidity, light, CO₂, battery, motion,
  occupancy, contact, leak, smoke and carbon monoxide, and BTHome buttons, become HomeKit services. A frame heard by
  several proxies is read once, and a sensor unheard for `bluetoothTimeout` minutes (30) shows No Response.

### Changed

- Plugins: `newDevices` (`.byAddress`, or `.made(label:)` for devices a plugin makes, such as a Helper or a Person)
  replaces `addsDevicesByAddress` and `newDeviceLabel`. `list_plugins`' and `discover_devices`' `addByAddress` and
  `addLabel` are unchanged.
- Scenes and Automations are separate (docs/adr/0007-scenes-and-automations-are-separate.md): a Scene is only its
  values. At the first start, each Scene with triggers or conditions becomes an Automation of the same name whose single
  Step applies it. A Scene saved with `triggers` or `conditions` is refused.
- The Location is a Bridge Setting: where the home is, for scenes' sunrise and sunset and for plugins
  (`context.location`). Its map editor moved from the Scenes page to Settings, Bridge; config.json keeps it as
  `bridge.location`, changed without a restart, and `get_settings` and `update_settings` reach it with `bridge: true`.
  The location an older `scenes.json` kept moves there at startup.

### Fixed

- Web UI: the menu's entry for scenes and automations is **Automations**, and it opens there, with Scenes as the
  second tab. It stays highlighted on either tab.
- Web UI: the Scene and Automation editors name an accessory's controls in the page's language, as the rows under All
  controls do ("Vitesse du vent", "Power"), in their menus and in the triggers' summaries; 34 of HomeKit's names that
  had no translation (the weather's, the energy meters', the televisions') have one in French, Spanish and Portuguese.
  A trigger or condition on the weather's Condition picks one of its words from a menu rather than typing it.
- Web UI on a phone: the Automation editor fits a 375-pixel screen. A Notify step and the trigger's kind menu no longer
  widen the page past the screen's edge, and Save, Cancel and Delete are one bar at the bottom, as in the scene editor.
- Helpers: a lock, a garage door or an alarm is no longer offered as a source. A Helper would show its state as a
  plain sensor, which the Matter bridge shows even when it hides security accessories. A Helper already reading one
  keeps working.
- Web UI: Forget on a Helper (a device its plugin makes rather than finds) says that it deletes it for good, instead of
  that the plugin finds it again.
- ESPHome and Z-Wave JS: an IPv6 address typed without brackets in Add by address is the host, no longer read as a
  host and a port.
- Charts: a 24-hour chart of a Meter's consumption at phone width labels its hours as the narrow ticks only (7, 13,
  19), no longer mixing in the wide ones (10:00, 16:00) between them.
- Web UI: a History chart's legend reads Maximum, Average and Minimum in French, Spanish and Portuguese, the words a
  chart uses, rather than "la plus haute" or "el más alto", which agreed with no word on the chart.
- Web UI: the chat's mic on an iPhone or iPad. It started listening on the finger's press, which Safari does not count as
  a tap, and sent only words Safari marked final, which it often never does: it now starts on the tap and sends what was
  heard. When dictation is off or unavailable, the note says what to turn on, rather than blaming the microphone.
- Web UI on a phone: the Energy section's consumption by device (name and figure over a bar the row's width), the Scenes
  page's scenes from hubs (one list) and its empty card, the chat's head (the model's
  name has the room), and the time ranges of Activity and the Logs page (each choice keeps its width and the row scrolls,
  rather than the words running into each other).
- Web UI on a phone: the Logs page's filters take three rows rather than four (the search and what the lines are about
  side by side), so the log starts higher, and the count of lines wraps rather than being cut short.
- Web UI on a phone: an energy tariff's periods are each a small group with their fields named (From, To, Days, the
  price per kWh or m³) and the price's unit in its field, and on a touch screen a date or time field fills its column rather than
  running past it.
- Web UI: Homeswift UI's own settings page is one surface of sections, as a plugin's is, rather than boxes in boxes; on
  a phone its lists (Trusted reverse proxies) took a narrow column with their title over the box.
- Web UI: the daily digest's card shows its footer (who wrote it, Write it again) only under a digest, not a lone ⋯
  under the Write button.
- Status page: the Energy section's Consumption by device no longer writes "null" under its list when no Meter measures
  the whole home.
- Two-way audio: a camera's Talk begins and stays open while HomeKit's return audio keeps coming, however busy the
  bridge. The receiver timed the idle gap from when it got to each packet rather than from when the packet arrived, and on
  a loaded machine that can be seconds later: audio decoded in time began no Talk, or a Talk under way ended mid-sentence.

## [0.23.0] - 2026-11-06

### Added

- Web UI: the Accessories page's Graph arranges by room, its default once there are rooms, as well as by bridge
  (**By bridge**, `?by=bridge`): the rooms on the first ring, then each room's plugins, device types and accessories; a
  room's card lists what is in it.
- Web UI: an **Online** filter on the Accessories page's wall and graph (`?online=1`): the accessories that answer, neither
  No Response nor paused; it and No Response clear each other. The graph's Unavailable filter is now No Response, as on
  the wall, and counts a paused plugin's accessories too.
- Web UI: holding a light's small or medium tile opens a picker under the finger or pointer: a colour wheel, with a bar
  of whites under it when the light also has a colour temperature, or a disc of whites for a white light. Letting go on
  it sets that colour or white (and turns the light on); letting go off it or without moving changes nothing. A tap
  still turns the light on or off.
- TP-Link Tapo: the lens on a camera's motor (a C675D's tele lens) gets a "Go to <preset>" switch per pan and tilt
  preset and Horizontal and Vertical Patrol switches (the camera's sweep along that axis), from the first live view on.
  Like the web UI's pad, they move the camera only while a live view keeps it awake. `presetSwitches` and
  `patrolSwitches` (on by default) leave them out. Going to a preset, from a switch, the pad or an MCP client, stops a
  patrol first.
- TP-Link Tapo: a battery camera's lenses each have a Battery service (Battery Level, Charging State, Status Low
  Battery), read from the camera's control API a few seconds after a live view wakes it, at most every five minutes and
  never on its own, kept in `battery.json` between views; the TP-Link cloud's low-battery and battery-empty notifications
  mark it low at once (a clean-room implementation of docs/clean-room/TapoBattery.md).

### Changed

- Web UI: whites are drawn as white light looks, amber when warm, neutral near 6200 K and blue when cool, on a light's
  tile, its white slider, a group's and the held picker alike; a white between them (4000 K) no longer turns green.
- Web UI: an extra large light's colours sit five to a row (Adaptive and the eight colours: five, then four), where
  four left room unused.
- Web UI: a camera's pan and tilt pad sits at the live view's lower right, under the thumb of the hand holding a phone
  and beside the button that opens it, its presets on its left.
- Web UI: the Scenes page shows a hub's scene once however many rooms have it (Hue makes Relax, Read or Concentrate
  in each), the most widespread first, a tap opening its rooms with **Run in every room**; the scenes in no room
  (Apple Home's through Wingman) are small buttons under **Around the house**, copies with one name shown once with
  their number. A search and the rooms as chips narrow the whole page; the templates and the Assistant fold under
  **Ideas**, and a room's scenes are no longer drawn a second time above them. Your own scenes are picture tiles too, a
  fifth of the old card's height, their actions and last run under **Details…** in their ⋯ menu.
- TP-Link Tapo: a battery camera's lenses go on the bridge, as UniFi Protect's cameras do, so pairing the bridge brings
  them; `standalone: true` on a device keeps each lens on a HAP server of its own, added in the Home app one by one. A
  camera added before shows as a new accessory on the bridge: remove its old one from the Home app.

- One room definition with Apple Home: through the Home Link (Homeswift Wingman with its `home-link` feature), the

  bridge's Rooms, Zones and Groups are those of its home in Apple Home, kept in step both ways by HomeKit id. A change
  made in Homeswift reaches the Home app at once, waits as a Pending Change while Wingman is not reachable, and is
  refused, saying what to turn on, while Apple Home does not let the bridge edit. A bridge with rooms of its own waits
  for a person to review its first link (the Accessories page's banner, `get_home_link` and `confirm_home_link`). No Room
  is Apple Home's Default Room. Room Sync is retired: other hubs' rooms (Philips Hue, DIRIGERA, eWeLink) follow a Room's
  renames, always. The design is docs/adr/0005 and docs/home-link-plan.md, the words GLOSSARY.md's Home section.
- Zones: Apple Home's sets of rooms, edited from the Rooms menu's **Zones…** or `get_zones`/`set_zones`, and a filter on
  the wall and in `list_accessories`/`set_accessories` (`zone`).
- Groups follow Apple Home's rules (accessories of one kind, each doing one thing, all in Apple Home) and are made, renamed
  and changed there too.
- Separate Functions (docs/adr/0006): an accessory doing several things, such as a light with a motion sensor, can have
  each Function published as an accessory of its own, live, so Apple Home can group it and put each in its own room. A
  camera, a doorbell, a television and a remote's buttons stay whole; plugins keep others together with
  `Accessory.keepFunctionsTogether`. Matter keeps the accessory whole.

### Fixed

- Rooms through Wingman: Homeswift's own accessories are found in Apple Home by their serial number behind Homeswift's
  bridge (the Home app's accessory whose Serial Number is the bridge's device ID), or among the accessories Homeswift
  publishes on their own, never a hub's accessory with the same serial number, nor another Homeswift's; a renamed
  bridge manufacturer no longer hides them. Every bridge also gives its accessories serial numbers none other on it
  has (`HAPServer.Options.uniqueSerialNumbers`): of those a plugin gave the same one, the accessory with the lowest aid
  keeps it and the others get `-<aid>` after it, so eWeLink's channels, UniFi Protect's package cameras and LG ThinQ's
  devices without a serial number move between rooms with the Home app too. `PluginContext` gains
  `homeswiftBridgeSerialNumbers`, `ownSerialNumbers`, `publishedPlace(ofAccessory:)` and `publishedAccessoryID(at:)`.
- The Home app named an accessory's other services by number ("Switch 1", "Switch 2") when a plugin gave them no
  Configured Name: the runtime now gives each, but the primary one, its Name as Configured Name, without the
  accessory's name in front ("Candle" on "Desk", not "Desk Candle"), as the Home app shows it inside the accessory.
- Web UI: a round button drawn smaller than 40 pixels on a tile (a hub scene's ⋯ and Stop, a plugin page's scene) stays a
  circle on a phone, not a 40 by 30 oval, and the page's header keeps a layer of its own, above anything that scrolls
  under it.
- Installing an update from the Status page asks GitHub for the release again first: a NAS that saw a release minutes
  after it was published, before its packages were attached, failed with "the release has no package for x86_64" until
  its next check, 12 hours later.

## [0.22.0] - 2026-11-05

### Added

- Pan and tilt in the web UI: a camera that moves gets a **Pan and tilt** pad over its live view, pressed or dragged like
  a joystick (or steered with the arrow keys) to turn it a step at a time while held, with its presets and home position
  beside it. Plugins answer HomeswiftPlugin's new `cameraControls(accessoryID:)` and `controlCamera(accessoryID:_:)`
  (`CameraControls`, `CameraCommand`); `GET /api/cameras/<id>/controls` and `POST /api/cameras/<id>/control` are for users
  who may control accessories. Reolink's PTZ cameras use it (a step is a move stopped after 0.4 s; the guard is home).
- TP-Link Tapo: pan and tilt of a C675D's tele lens through the camera's control API (HTTPS on 443, the encrypt_type 3
  login with the owner's cloud password, a clean-room implementation of docs/clean-room/TapoPTZ.md), on the web UI's pad
  and as `list_ptz_cameras`, `move_camera` and `go_to_preset`; only while a live view keeps the camera awake, so a move
  never wakes it. Tried on a C675D on firmware 1.1.7.
- TP-Link Tapo: Add accessories lists the account's cameras from the TP-Link cloud, each at its address without waking it
  (the ARP table's entry for its MAC, else the address the cloud's registry keeps, on any subnet, else the local networks
  resolved once), and sets one up with its address, type and cloud id in one click, asking the address only when nothing
  placed the camera; the cloud's requests trust TP-Link's newer root (`TP-Link Cloud Root CA`) too; the account's sign-in reaches
  the cloud with or without cameras (its e-mailed code may be left empty without them). `HomeswiftNetwork` gains
  `ARPTable.resolveLocalNetworks(lookingFor:)`, and `HomeswiftPlugin` a shared `withTimeout` (APsystems ECU, Govee,
  Tahoma and Tapo use it).

### Fixed

- The ARP table is read through `ChildProcess` (`posix_spawn`): Foundation's `Process` reads the current directory as it
  starts, which hung discovery on macOS when the bridge was started from a folder under the privacy checks (`~/Documents`).
  Elgato Key Lights reads it through `ARPTable` too.

## [0.21.0] - 2026-11-05

### Added

- The Reolink plugin (platform `Reolink`, experimental, a clean-room implementation of reolink-aio's behaviour): each camera,
  doorbell or NVR and Home Hub channel as a camera accessory of its own with live video, snapshots and HomeKit Secure
  Video through FFmpeg, motion and AI detections (person, vehicle, pet, face, package) and doorbell presses by Baichuan
  push with HTTP polling as the fallback, floodlights, sirens and IR lights; set up on Add accessories by address with a
  local user. `HomeswiftFFmpeg` gains `RTSPRecordingSource` (HomeKit Secure Video from an RTSP source, with a prebuffer
  that starts again on its own when its livestream ends) and `HomeswiftNetwork` `ARPTable.entries()`.
- Reolink: PTZ moves, zoom, presets, patrols and the home position as Assistant and MCP actions, with optional
  "Go to <preset>" and Patrol switches; privacy mode as a Privacy switch kept in step with HomeKit's Camera Active (no
  HTTP login while it is on); the floodlight's colour temperature with Adaptive Lighting, and its mode; a switch per
  wireless Reolink Chime; a Recording switch for the device's own recording; motion and AI sensitivity. Privacy and
  Recording are security controls, confirmed by MCP clients. A camera's settings sheet groups its settings (Sensors,
  Lights and switches, Video, Connection).
- Reolink: battery cameras on their own Wi-Fi, without a Home Hub or NVR (experimental, a clean-room implementation of
  docs/clean-room/ReolinkBattery.md; TCP only): found at Setup by their Baichuan abilities when the HTTP API does not
  answer, published from what they said of themselves so they are never woken at launch, live video from the Baichuan
  media stream remuxed to MPEG-TS for FFmpeg (H.264 and H.265, AAC audio), Baichuan snapshots with a cache that never
  wakes the camera for the Home app's periodic requests, battery level and charging, and motion and doorbell presses by
  the camera's webhook; a connection is opened only on demand and closed 5 seconds after its last use.
- Reolink: two-way audio over Baichuan (experimental, off unless a channel's `twoWayAudio` is on; a clean-room
  implementation of docs/clean-room/ReolinkTalk.md): a camera, an NVR or Home Hub channel or a battery camera whose talk
  ability says it can gets a Speaker, and the Home app's talk button reaches its speaker as IMA ADPCM, started with
  `TalkConfig` and stopped once the audio has played; a battery camera stays awake only while a Talk runs. Tested
  against fake devices only.
- The IMOU plugin (platform `Imou`, experimental, a clean-room implementation; no Homebridge plugin exists): IMOU cameras
  and doorbells, each on its own accessory, local first: RTSP live video and HomeKit Secure Video, CGI snapshots, and
  motion and rings from the camera's Dahua event stream, signed in with its safety code; the IMOU Open Platform (optional,
  set up with a developer app's App Id and App Secret) lists the account's cameras and adds privacy mode, the siren, the
  spotlight and motion detection, cloud video and snapshots, and its alarms for a camera whose local events are down,
  within the account's daily call budget. `HomeswiftFFmpeg` gains `RTSPCameraStreamer` and `RTSPCameraRecorder`, live
  streams and recordings of an RTSP URL; `HTTPRequest.target` sends a request target as written.
- `HomeswiftFFmpeg`: HomeKit's return audio for camera plugins. `RTSPCameraStreamer` takes `ReturnAudioOptions`: a
  `ReturnAudioReceiver` per live stream decodes the SRTP AAC-ELD HomeKit sends while someone talks into PCM frames,
  one `Talk` per burst of speech, for the plugin's handler; G.711 A-law and µ-law and IMA ADPCM encoders, and AAC in ADTS
  through FFmpeg.
- IMOU: two-way audio (experimental, off unless a camera's `twoWayAudio` is `auto` or `on`): the Home app's talk button
  sends to the camera's speaker over Dahua's `postAudio` CGI, or its ONVIF RTSP backchannel where that CGI is missing;
  tested against fake cameras only.
- Tapo battery cameras (`TapoP100`, `type` `Camera` or `DualLensCamera`): a C675D's wide and tele lenses as two HomeKit
  cameras, streamed without RTSP through the cameras' Streamd server on port 8800 (signed in with the owner's cloud
  password, HEVC transcoded to H.264), reached only while someone watches: snapshots are the last live view's, and the
  stream reconnects quietly after the camera's standby. Each lens has a Motion Sensor fed by the TP-Link cloud's
  notification inbox, which never wakes the camera (Setup asks for the code the cloud e-mails the first time).
  Clean-room implementations from docs/clean-room/TapoCamera.md and TapoCloudEvents.md.
- Setup: Add by address, for a device a plugin cannot find. A plugin that sets `addsDevicesByAddress` gets
  **Add by address…** on its instance in the Add accessories page, and `start_setup` takes `addByAddress: true` (admin,
  like every Setup). Its Setup is `authorize` with `SetupRequest.Target.newDevice`: the plugin asks for the address and
  anything else it needs, probes the device, and finishes with the Device Id the device answered with. That id keys
  the device's Accessory Settings and its credentials in the vault. The device is then set up and included like a
  discovered one, and a `null` in a device outcome's settings now removes the key. Elgato Key Lights adopts it: a
  light's `host` and `port` sit in its Accessory Settings under its MAC, and win over its entry in `addresses`.
  V2C Trydan adds a charger, APsystems ECU an ECU, IMOU a local camera (with its safety code) and Reolink a camera, NVR or
  hub (with a local user's login) the same way.
- Setup sheet: a step asked again after an error keeps what was typed (secrets left out), with the first field selected;
  a field a step may leave empty says Optional.
- The APsystems ECU plugin (platform `APsystemsECU`, experimental, a clean-room implementation of the ECU's local
  protocol on TCP port 8899): the solar production of an ECU-C, ECU-R or ECU-B as a Light Sensor with Eve's power and
  energy, each microinverter's power and temperature, the production and an ECU-C's CT clamps in the Status page's
  Energy section, and a page with every inverter's channels. Read only; ECUs are added by address.
- Renault: the rest of the battery's report on the car's Battery service and in the history (available energy, the
  charge status in words, when the car last reported, the level and status codes); the location stays out.
- APsystems ECU: each phase of an ECU-C's CT clamps (production, grid and home on A, B and C) as its own series in the
  Status page's history.
- V2C Trydan: the current's limits and the installation's voltage as Accessory Settings sent once per change, and the
  session's time, the meter's code, the Wi-Fi signal and each phase's current and voltage in the Status page's history.
- Daikin Cloud: each unit's kWh today in the Status page's history, and with `energyHistory` the units' `consumptionData`
  imported into the Energy section as the home's use (two-hour slots for yesterday and today, days for two weeks), on
  each unit's own time zone; a day imported from its slots keeps them once only its week's total is left.
- Philips Hue: an Eve history on the motion, temperature and light level sensors (fakegato's format), with Eve's Last
  Activation on the motion sensor.
- Philips Hue: a Tap dial's ring as two Stateless Programmable Switches, Clockwise and Anticlockwise, from the event
  stream's `relative_rotary` reports: a turn is a Single Press, a longer turn a Long Press, for scenes and automations.
- Magic Home: the built-in effects as switches on the colour lights that play them, behind `effects` (off by default)
  with an `effectSpeed`, also per light in its Accessory Settings.
- V2C Trydan: the dynamic power modes as a set of switches (`exposeModes`), the wiring (`ChargeMode`) as an Accessory
  Setting sent once per change, and a lifetime energy total made of the sessions' energy, kept across restarts, as
  Eve's Total Consumption and on the Status page (the session's energy beside it).
- Renault: the range, the time to a full charge and the charge power on the car's Battery service (the plugin's own
  characteristics and Eve's Current Consumption), a battery temperature sensor where the car reports it, the four on
  the Status page's history, and the charge target and minimum as Accessory Settings sent to the car once per change;
  all from reads the plugin made already, within Renault's hourly quota.
- The Philips Hue Sync Box plugin (platform `PhilipsHueSyncBoxPlatform`, a clean-room implementation compatible with
  homebridge-philips-hue-sync-box's configuration): a Lightbulb or Switch that starts and stops syncing, a power switch,
  and televisions for the HDMI inputs, the modes, the intensities and the entertainment areas. The box is found by
  Bonjour and set up with its button on Add accessories; its certificate is checked against Philips's root and the box's
  name. `HTTPClient.TLS.authority(pem:serverName:)` trusts a maker's own certificate authority.
- The Somfy TaHoma plugin (platform `Tahoma`, a clean-room implementation compatible with homebridge-tahoma's
  configuration, experimental): Overkiz setups (Somfy TaHoma and Connexoon, Atlantic Cozytouch, Flexom, Rexel, Hi Kumo)
  through their cloud (Somfy Europe with Somfy's OAuth, as the TaHoma app) or a Somfy gateway's local API, its certificate checked against the Overkiz Root CA, with a
  Developer Mode token minted for a Somfy account's gateway: covers, garage doors, gates, locks, alarms, lights, sensors,
  heaters, water heaters and ventilation, followed through the event listener, and scenarios as switches.
- The V2C Trydan plugin (platform `V2CTrydan`, experimental): V2C Trydan EV chargers over their local HTTP interface, a new
  plugin with no Homebridge counterpart: an Outlet that allows or pauses charging with Eve power and energy, the current
  offered as a fan's speed in amperes, a lock that disables the charger, a sensor for the car plugged in, optional timer,
  dynamic power and LED controls, the dynamic power mode as an Assistant tool, and its readings on the Status page
  (counted in the Energy section only when tagged). Written from a clean-room spec; the malformed JSON of some firmware is
  repaired.
- The Magic Home plugin (platform `homebridge-magichome-dynamic-platform`, a clean-room implementation compatible with
  homebridge-magichome-dynamic-platform's configuration): Magic Home Wi-Fi bulbs, LED controllers and sockets found by
  the UDP 48899 scan (or by address), the Homebridge plugin's models driven as it drove them and the newer firmware's
  families (the B0 wrapper, the 25-byte bulbs, addressable strips, tunable whites) as flux_led documents them; polled
  with No Response after repeated failures, pushes read on a kept connection, Adaptive Lighting on tunable whites.
- The Renault plugin (platform `Renault`, experimental, a clean-room implementation): Renault, Dacia and Alpine cars from
  the MyRenault cloud, with the battery, charging and plug, climate, horn and lights, interior and exterior temperatures
  and doors as each model has them (a per-model endpoint table, the Renault 5 E-Tech's included); signed in through
  Setup with the e-mailed two-factor code, within Renault's hourly request quota.
- Meters (GLOSSARY.md, "Energy"; docs/adr/0004-meters-and-consumption-history.md): the bridge keeps each Meter's
  Consumption and Returned by the hour, for years (`MeterArchive`, under `metrics/meters/`), whatever its plugin. Every
  service with Total Consumption or Current Consumption is a Meter on its own, counted from the device's counter so a
  restart loses nothing; a plugin declares one for readings no characteristic carries (`context.meter(_:deviceID:…)`),
  takes over a service's (`context.meter(of:accessoryID:…)`), and imports a device's or a cloud's past hours
  (`PluginMeter.importHours`). Forget removes an accessory's Meters.
- Energy Roles: what each Meter measures in the Home Energy (the grid, solar, the home, a battery, or one device), its
  plugin's suggestion until a person changes it in the accessory's settings (**Energy**, `energyRoles` in
  `_accessories`), live, without reloading the plugin. Its power counts in the Status page's Energy section by it, and
  its imported hours fill the Home Energy's long-term history.
- Energy Tariffs (`bridge.tariffs` in config.json; Settings › Bridge › **Energy tariff**): what the home pays per kWh
  from a day on, by period of the day and week, in a currency, and what a kWh sent back is paid. A new price is a new
  Tariff, so past costs stay as they were; no restart. The Status page's energy history shows the **Energy cost**
  (import less export, without fixed charges), and each Meter's Consumption its cost at the grid's price, hour by hour.
- The Status page's Energy section has **Consumption by device**: each Meter's kWh in the period, the most first, the
  devices nested under the whole-home Meter with **Unmetered** (what no Meter measures), and solar and batteries apart.
  `/api/metrics/consumption` answers it.
- An accessory's **History** shows its Meters' Consumption, by hour over a day and by day beyond, what it returned below
  the line; any accessory with a Meter has it.
- Every accessory that measures power and has no Eve history of its plugin's gets one from the runtime
  (`EnergyHistory.swift`), so the Eve app graphs its power.
- MCP: `get_consumption` (each Meter's Consumption, Returned, Energy Role and cost over the last hours or a week, month
  or year), `get_tariffs` and `update_tariffs` (admin, with a dry run). `get_settings` lists an accessory's `meters`
  and `update_settings` takes `energyRoles`; `forget_device` reports `historyDropped`.
- Shelly: every metered component is a Meter with the device's own watt-hours and what it sent back; energy meters
  (`em`, `em1`) have suggested Energy Roles (the grid for a whole home's), and the weeks of per-minute records a Pro 3EM
  or Pro EM keeps are imported by the hour as it connects. An optional Shelly Cloud account (Setup: the Shelly app's
  email and password, in the vault) imports the history the Shelly app shows for plugs and relays, and names the
  devices named only in the Shelly app.
- Tuya: live video and snapshots for Tuya cameras (`sp`), each on an accessory of its own with a Motion Sensor and
  Doorbell that follow the bridged ones (which stay where they are); an RTSP URL allocated from the cloud for each
  stream, snapshots (and a failed one) coalesced for 10 seconds, a refused subscription backed off for 5 minutes, offline cameras refused
  without a call, the URL never logged. The `video` Accessory Setting (on by default) turns it off, `recording` (off by
  default) adds HomeKit Secure Video. `RTSPCameraOptions.socketTimeout` (FFmpeg's `-timeout`, `-stimeout` before
  FFmpeg 5, left out for an unknown version, through `RTSPCameraFFmpeg.input`), `RTSPCameraFFmpeg.frame` (one JPEG of a stream),
  `RTSPCameraStreamer.standardResolutions` and `minimumInactivity`, and every query value of an RTSP URL masked in FFmpeg's
  logs.
- IMOU: the documented HMAC-SHA256 signature, with MD5 kept for accounts that refuse it; pan, tilt, zoom, presets, night
  vision's modes, restart and the SD card as actions for MCP and the Assistant; person detection, status light, siren and
  light on alarm, night vision and preset switches (Accessory Settings, off by default); privacy kept in step with
  HomeKit Camera Active; the extra switches' reads spread over polls to keep within the day's budget.

### Changed

- EcoFlow: a home system's flows (solar, the home, the grid, the batteries) are Meters, so their energy is kept by the
  hour for years and their Energy Roles can be changed; the Status page's history carries on under the same series.
- The web UI writes energy under a kWh in Wh, on the charts' axes too.
- A charging battery's gauge breathes rather than blinks, and its bolt pulses in opacity only, without growing and
  shrinking: a hard blink read as a fault, and constant motion on a wall pulled the eye.

### Fixed

- IMOU: one camera's error from the cloud (unbound, shared without permission) no longer stops the poll of the others
  or reads as the cloud being down, and is logged once; a refused App Id or App Secret stops every cloud call, polls and
  switches alike, until Setup; a camera the account stops listing but that is set up on the LAN goes on without the
  cloud's switches; a quick second change to privacy or night vision no longer shows the first one for a moment; an App
  Secret or safety code newly written in the block reaches the vault instead of being dropped; Setup checks the safety
  code of a camera whose serial request fails in any way; a firmware version such as `V2.1` reads 2.1.0.
- Setup sheet: a step asked again after an error keeps the choices made too (Tahoma's service), as the server now
  sends each field's answer back with the error, to MCP clients as well. A first step that fails reaches MCP clients as
  untrusted data. Looking for devices again after a failure keeps the device's settings at the end. The Add a plugin
  search ignores accents.
- Philips Hue Sync Box: Setup asks for the address again, the old one filled in, when the block's box no longer
  answers there, rather than failing; several boxes found and none chosen asks again. A refused token makes the
  account Need Authorization; the cached accessories show No Response while the box is down at start; a block pointed
  at another box no longer takes the previous box's ID.
- Somfy TaHoma: Excluded scenarios stay on Add accessories, and `exclude` entries naming a scenario move to its
  Accessory Settings. Setup pauses its sign-ins after three refusals in a row. A `user` and `password` typed into the
  block are the ones sealed in the vault, not the running ones.
- Synology: the bridge no longer warns at every start that other accounts can reach its secrets when the only entry
  in its shared folder's ACL is the package's own. DSM shows the package's user the mode `777` on a folder with an ACL;
  the bridge now reads the entries with `synoacltool -get` and names any that gives access to another account or group.

## [0.20.1] - 2026-11-04

### Fixed

- Linux: starting FFmpeg, curl or an installer no longer crashes the bridge now and then. Foundation's `Process.run()`
  read past the end of a directory entry while listing `/proc/self/fd` (fixed after Swift 6.2), and the read sources on
  FFmpeg's pipes crashed libdispatch's event loop once processes started at once; tools now start through
  `HomeswiftNetwork.ChildProcess` (`posix_spawn`), and FFmpeg's output is read on a thread of its own.

### Added


## [0.20.0] - 2026-11-04

### Added

- Matter: a Fan v2 that stands for a cleaning robot (`Service.standsFor = .cleaningRobot`) is a Robotic Vacuum Cleaner,
  cleaning as its Active says, with the accessory's battery; Roborock's robots set it, so Google Home, Alexa and the other
  Matter ecosystems see robot vacuums rather than fans (and the Accessories page shows a vacuum). The device changes kind
  on the same endpoint: an ecosystem that keeps the fan needs the robot removed and found again.
- The Ring plugin (platform `Ring`, a clean-room implementation compatible with homebridge-ring's configuration): the alarm, Smart Lighting and their sensors over each location's socket, cameras and doorbells with snapshots, motion and rings by push, chimes, intercoms and location modes; signed in through Setup with the 2FA code. `HomeswiftNetwork` gains `FCMReceiver`, an FCM web-push receiver.
- The IP Cameras plugin (`Camera-ffmpeg`, experimental): IP cameras over RTSP, HTTP snapshots or MJPEG in HomeKit
  through FFmpeg, each on its own accessory, with snapshots, live streams, two-way audio, HomeKit Secure Video with a
  prebuffer, and a motion sensor, a doorbell and trigger switches driven over MQTT or an HTTP API; it reads
  homebridge-camera-ffmpeg's block as it is.
- The Sonos plugin (platform `ZP`, homebridge-zp's block): zones found by SSDP and mDNS and followed through UPnP events, their
  group's playback, volume and sleep timer, a Speakers service, LEDs, alarms and a TV per zone with the favourites as inputs;
  `HomeswiftNetwork.SSDP`, an SSDP search and listener for plugins. Experimental: written from a clean-room spec.
- Tuya: an experimental plugin for Tuya and Smart Life devices through the Tuya Cloud OpenAPI, compatible with
  homebridge-tuya-platform's `TuyaPlatform` block: lights with Adaptive Lighting, switches and plugs with energy,
  climate, covers, locks, sensors, cameras' events, IR remotes and scenes, kept current by Tuya's MQTT push.
- SwitchBot (experimental): Bots, Relay Switches, plugs, curtains, Blind Tilts, meters, hubs, sensors, locks, lights,
  humidifiers, fans, vacuums, air purifiers and IR remotes through SwitchBot's OpenAPI, within the account's daily
  requests, with its webhook; a clean-room implementation that reads `@switchbot/homebridge-switchbot`'s blocks.
- **tado°** plugin (`TadoPlatform`, new, experimental): tado° thermostats, radiator valves, hot water and air conditioners
  through tado's cloud, signed in through Setup with tado's device code, polled in one request for all zones and as
  often as the account's 100 requests a day allow. A clean-room implementation compatible with homebridge-tado's block.
- The Roborock plugin (experimental, `RoborockVacuumPlatform`, a clean-room implementation compatible with homebridge-roborock-vacuum's configuration): robot vacuums on the LAN (protocols 1.0 and L01) with the cloud's MQTT as a fallback, sign-in through Setup with a password or an emailed code; and `TCPSocket` in `HomeswiftNetwork`.
- Google Nest (`homebridge-google-nest-sdm`), experimental: Nest thermostats, cameras, doorbells and displays through
  Google's Device Access, with Pub/Sub events, RTSP live view and HomeKit Secure Video (a clean-room implementation).
- The Dummy Accessories plugin (`HomebridgeDummy`, compatible with homebridge-dummy's configuration): switches, lights, locks, doors, sensors, thermostats and more that exist only in HomeKit, with schedules, sun times, auto-resets, limiters, conditions and webhooks. Plugins can follow the bridge's log (`PluginContext.logs`).
- MQTT Thing (`Plugins/MQTTThing`), an experimental clean-room plugin compatible with homebridge-mqttthing's accessory blocks: every accessory type it has, driven by MQTT topics, one connection per broker; accessory blocks (`accessories` in config.json) now run in the plugin that claims them (`runsAccessoryBlocks`), and the Homebridge import keeps them.
- ESPHome, an experimental plugin (`esphome`, a clean-room implementation compatible with homebridge-esphome-ts's
  block) for ESPHome devices over their native API, plaintext or Noise-encrypted with the device's key, with
  `Noise` (Noise_NNpsk0_25519_ChaChaPoly_SHA256), `Protobuf` and `TCPStream` in `HomeswiftNetwork`.
- The Shelly plugin (experimental): Gen 2, 3 and 4 devices over their WebSocket RPC (`ShellyNG` block) and Gen 1 devices over CoIoT and HTTP (`Shelly` block), the two homebridge-shelly blocks unchanged, with lights, colour lights and energy meters beyond the originals; a CoAP codec in HomeswiftNetwork.
- TP-Link Kasa (`TplinkSmarthome`), experimental: Kasa plugs, switches, dimmers, power strips and bulbs on the local
  network, with Eve energy readings and Adaptive Lighting; a clean-room implementation that loads
  homebridge-tplink-smarthome's block.
- The Zigbee2MQTT plugin (`zigbee2mqtt`, experimental): a Zigbee2MQTT installation's devices and groups over its MQTT broker, with homebridge-z2m's configuration; a clean-room implementation.
- TP-Link Tapo plugin (`TapoP100`, experimental): P100, P105 and P110 plugs and L510E, L520E and L530E bulbs on the local
  network, with KLAP and the older securePassthrough, the P110's and L530's power on Eve's characteristics, and
  Adaptive Lighting on the white and colour bulbs; a homebridge-tapo block works unchanged and keeps its accessories.
  A `WhiteLight` (L520E), an Outlet in Homebridge, is a Lightbulb: its automations need doing again.
- HTTP Webhooks (`HttpWebHooks`), experimental: homebridge-http-webhooks' virtual accessories, set by webhooks on the LAN
  (Basic authentication, HTTPS) and calling URLs on HomeKit writes, written in a clean room from a functional spec.
- A plugin whose account Needs Authorization (never set up, or refused since) is no longer shown as running: its card
  and its settings say **Needs sign-in**, **Needs pairing** or **Needs keys** in orange, and its card leads with
  **Set up**; one whose every accessory shows No Response says **Not responding**. Plugins say an account was refused
  with `context.accountRefused(_:)`, and one their devices work without with
  `accountRequirement = .optional(adds:)`, whose settings say what it adds rather than "its devices show once it is".
  `list_plugins` and `discover_devices` give `accountState`, `needsAuthorization`, `accountRequired` and
  `noneResponding`.
- The Assistant's Model is a menu of the models the chosen provider offers, read from its models list when the menu
  opens (Anthropic, OpenAI, Gemini, or the OpenAI-compatible server at the Base URL), with Default and Other… to type
  an id; `POST /api/assistant/models`. A saved key goes only to the saved provider, as for Test connection.
- `get_settings` and `update_settings`, MCP tools (and through `homeswift mcp`, the command line's) that read and change
  the settings of an accessory, by its Accessory Id, or of a plugin instance: the current values with what each field
  is (its schema, whether it is a Core Accessory Setting, its plugin-wide default), a merge where `null` clears a key,
  every key checked against the plugin's schema, several accessories in one write. The web UI has the same at
  `GET`/`PATCH /api/settings/accessories/<id>` (`PATCH /api/settings/accessories` for several) and
  `/api/settings/plugins/<platform>/<name>`.
- A plugin's config.schema.json declares its Plugin Accessory Settings in `accessorySchema`: a field may be for some
  Device Kinds only (`x-kinds`) and take a plugin-wide default from a Plugin Setting (`x-default`). Saves check the
  `_accessories` entries they change. Plugins can answer a device's kind (`deviceKind(of:)`, `DiscoveredDevice.kind`)
  and put their Homebridge-shaped blocks in the canonical shape before each settings write (`canonicalSettings`).
- Forget: `forget_device`, an MCP tool that asks first and has a dry run, and the web UI's
  `DELETE /api/settings/accessories/<id>`, drop a device's Authorization (its credentials in the vault) and every
  Accessory Setting of it and its other accessories; its plugin reloads without it, and it is only a Discovered Device
  again.

- An accessory's Settings, one sheet from its ⋯ menu's **Settings…**, from its plugin's Devices and as Setup's last step:
  Name, room (saying whether the Home app follows), Hidden, Not in Home, Parts, the plugin's own Accessory Settings
  ("Default (X)" while a plugin-wide default applies), then Exclude and Forget, each field saved as it is changed. The
  plugin's settings form and these fields share one renderer.
- A plugin's Settings page, `/plugins/<slug>/settings` (`/plugins/<slug>` for a plugin without a page of its own): its
  account with **Set up again**, its Plugin Settings saved in one write (the plugin reloads once), and every device it
  finds, each opening its Settings, included again or set up again.
- The Accessories wall's Filters menu has the Graph's filters: bridges (`?bridge=<name>`) and device types
  (`?type=<category>`), each chosen as often as wanted and kept in the address, with their counts. The Graph's Filters
  menu has the wall's **Only from Apple Home** (the accessories Wingman brings in).

### Changed

- The accessory menu's Rename, room, Hide and Visible in Home app items are gone: they are in its Settings sheet. The
  Expert form and its JSON tab are gone: `/plugins/<slug>/expert` and `/expert/json` lead to the plugin's Settings, a
  plugin's page links to them beside Pause, and config.json's editor is the one place to write a block as it is.
- `update_settings` asks first only for a change that Excludes an accessory, puts it Not in Home, changes its Parts, or
  changes Plugin Settings: a rename, a room, Hidden and a plugin's own Accessory Settings run at once. A tool that is not
  destructive can ask for some calls (`MCPTool.confirmsWhen`).
- A settings write that changes only live Accessory Settings (a Name, a room, Hidden, Not in Home: a page's, a rename in
  the Home app, a move Room Sync follows) keeps no config.json backup, and its answer has no `backup`: they no longer
  push the restorable ones (Plugin Settings, an Exclude, Parts, a plugin's own Accessory Settings, Forget) out of the
  last 20. The first write to a block in Homebridge's shape keeps one, of the block as it was; when the canonical shape
  is all it changes of what the plugin reads, the plugin keeps running on it rather than reloading. Forget reloads the
  plugin even for a device with live settings only.

- An accessory's room, Hidden and Not in Home are Accessory Settings, in its plugin's block's `_accessories` beside its
  Name, Excluded and Parts (docs/adr/0003-room-and-visibility-in-accessory-settings.md); they apply without reloading
  the plugin. Rooms, Hidden and display names in `accessory-layout.json`, and a block's `_hiddenFromHomeKit`, are read
  and move into the settings with the accessory's next write; the layout keeps the Arrangement (the rooms' order, Quick
  Controls). Room Sync is a Bridge Setting, `roomSync` in config.json's bridge block, applied without a restart.
  Renaming or removing a room changes the settings that name it. An Apple Home accessory (Wingman's) moves in Apple
  Home whenever its room changes, and its Name is read-only.
- `PUT /api/config/block/<platform>/<name>` (plugins' pages, pausing) is checked against the plugin's schema like every
  other save.
- **Breaking:** the MCP tools `rename_accessory`, `set_homekit_visibility`, `set_device_excluded`, `set_device_part` and
  `put_list_entry` are removed (`update_settings` does what they did), and `set_accessory_layout` no longer takes an
  accessory's room, hidden or name. The web UI's `PUT /api/accessories/<id>/name`, `PUT /api/accessories/<id>/homekit`,
  `POST /api/setup/exclude` and `POST /api/setup/part` are removed, and `PUT /api/rooms` no longer takes an accessory's
  room, hidden or name. **Name on these pages**, the web UI's own name for an accessory, is gone: an accessory has one
  Name.

### Fixed

- Battery widgets: the charging bolt sits on the battery's centre line at every size (a small tile drew it 6 px high), the
  three bars of the level stay apart on small and medium tiles (an icon rule's stroke filled the gaps between them), and
  the ⋯ button of a small tile and of a battery tile shows its dots in dark mode.
- UniFi Protect and IP Cameras start with 0.45 s less CPU: probing FFmpeg's codecs ran a Swift `Regex` on every
  line of `ffmpeg -codecs`, and now only on the lines that name decoders or encoders.
- Security: a configuration key named `encryptionKey` (or `encryption_key`) is a secret-named key, for every plugin:
  the runtime seals it, resolves its references and masks it in logs, MCP replies and the Assistant's prompts.
- Security: the web UI and homeswift.dev escape the language catalog's script address as an attribute before writing it,
  and the site's language picker goes only to its own four pages (code scanning's DOM XSS alerts; the address was
  already percent-encoded, so nothing could break out).
- A plugin's Account and its devices that Need Authorization say **Set up** while nothing is set up, **Set up again**
  only once it has been.
- On a Synology NAS the vault's key, the vault, config.json, the pairings and the web UI's accounts and tokens are the
  bridge's alone again: the shared folder gave them its ACL (`-rwxrwxrwx+`), which DSM checks instead of their 0600, so
  other accounts with access to the share could read them. The package removes that ACL from them at each start, every
  file the bridge writes is set to 0600 with a chmod (which also bounds a directory's default POSIX ACL), and at start
  the bridge sets its secrets that others can reach back to 0600 and warns in its log about any still open, from a wide
  mode or an ACL, on any system (docs/synology.md, "Security").
- The Home app shows a real serial number for Philips Hue lights and sensors, their device's Zigbee MAC (with the
  light's place after it on a device with several lights, such as a Dymera), rather than the bridge's resource id; a
  device without one keeps the id, as scene switches do. Wingman's mirrors show the serial number Apple Home has for
  the device, rather than its HomeKit id, when there is one.
- A large widget's row of chips (a fan's Swing, Night Mode, Jet Focus) stops short of the ⋯ menu in its corner rather
  than running under it.
- Daikin Cloud no longer stays without its devices until a restart when the cloud is unreachable as it starts: the
  start is tried again after a minute, then up to every five minutes. An account without devices and a sign-in Daikin
  refuses are not tried again.
- Daikin Cloud with the Mobile App login logs in again with the configured email and password when Daikin refuses its
  refresh token, rather than asking for a sign-in; polls, writes from HomeKit and the WebSocket all recover. Once
  Daikin refuses the email or password, it does not send them again until a sign-in, to avoid locking the account.
- Daikin Cloud fetches the devices when the WebSocket pushes a group change, which names no device and was dropped.

## [0.19.0] - 2026-11-02

### Added

- Plugins' pages lead to Setup: a page whose account, hub or TV is not set up shows a card that opens it on Add
  accessories (`/setup?start#<plugin>` opens the account's Setup sheet at once; `homeswift.setupCard` for plugin
  authors). Philips Hue, IKEA DIRIGERA, Philips Ambilight TV, Wingman, Daikin Cloud, LG ThinQ, Dolphin Pool Cleaner and
  eWeLink no longer sign in or pair on their own pages: their pairing and sign-in routes, `homeswift.bridgePairing`, and
  the MCP tools `PhilipsAmbilightTV_pair`, `PhilipsAmbilightTV_pair_grant`, `PhilipsAmbilightTV_discover`,
  `Wingman_pair`, `Wingman_discover`, `LGThinQ_login_url` and `DaikinCloud_server_info` are removed (`discover_devices`
  and `start_setup` do it). Setup finds a TV or a Wingman typed by its address in the block, shows Daikin's redirect URI
  and takes its callback server's address and port, offers LG's own countries and languages, and its sheet translates a
  plugin's errors. A DIRIGERA hub is no longer removed from its page. Philips Hue no longer waits for the link button at its first start without a key: it waits for Setup.
- Rename an accessory, in the Home app too: **Rename** in a widget's ⋯ menu on the Accessories page, and the MCP tool
  `rename_accessory`. The name goes in its plugin's block (`_accessories`, by Device Id) and the bridge puts it on the
  accessory's Name and Configured Name, without reloading the plugin and with its aids and iids, so its room, scenes and
  automations stay. The Home app follows Configured Name; a rename made there is kept in config.json the same way.
- Wingman: Apple Home's rooms, scenes and automations, from a Wingman that serves them (docs/apple-home-design.md).
  With **Sync rooms with the hubs** on (formerly **Rename on the hubs too**), rooms stay in step both ways: a room
  renamed on either side is renamed on the other (`PluginContext.hubRoomRenamed`), and an accessory moved to another
  room on either side moves on the other (`HomeswiftPlugin.moveAccessory(id:toRoom:)`,
  `PluginContext.hubAccessoryMoved`). Apple Home's scenes are listed, run, renamed, updated from their lights, created
  and deleted like a Hue Bridge's; automations are listed and turned on or off, renamed, retimed, given new scenes or
  actions, or deleted. Plugins get `automations()`, `updateAutomation(id:change:)` and `deleteAutomation(id:)`
  (`PluginAutomation`) for a hub's own automations. The Assistant and MCP clients reach all of it: the hub scene tools
  and `set_accessory_layout` cover Apple Home's scenes and rooms, and `list_hub_automations`, `update_hub_automation`
  and `delete_hub_automation` (destructive: it asks first) its automations; the chat's prompt says when to use them.
- A Homeswift scene shown in the Home app as a switch has its name there: the switch carries it in Configured Name, so
  renaming the scene renames the switch in the Home app, and renaming the switch in the Home app renames the scene.
- UniFi Access: a UA Gate's side door (its lock, position sensor and trigger) and each door sensor get an accessory of
  their own, with their own tile, by default (`Hub.SideDoor.SeparateAccessory`, `Hub.Sensors.SeparateAccessory`; the
  Homebridge plugin groups them on the hub's, and disabling the options does too).
- Setup, one way to get a device into the bridge whatever its plugin: the web UI's **Add accessories** page (`/setup`)
  lists what each plugin finds and where each device stands, adds plugins, and sets up accounts and devices in one
  sheet (a hub's link button, a TV's PIN, a sign-in with its one-time code, a sign-in page's redirect, developer keys;
  Daikin, LG ThinQ and EcoFlow ask which way to sign in; Dyson, LG ThinQ and eWeLink offer their countries and
  languages in a menu). Plugins to add are cards with a search; the sheet shows where the Setup stands and, for a new
  account, or a UniFi console just signed in, lets you pick the devices that go into the Home app (the others are
  excluded); a UniFi console set up that does not answer shows as Not responding. Removing a plugin offers to delete the vault entries it kept. A device's parts (a UA Gate's side door,
  its door sensors, a doorbell; a Protect camera's occupancy sensor, motion switch, status light switch, doorbell mute
  or package camera flashlight) each have a switch, kept in its Accessory Settings' `parts`. The Accessories page's
  toolbar leads to it. The Assistant sets accessories up too (**Ask the Assistant**): it starts the Setup,
  and a step with a password, a sign-in page or a button to press continues in the Setup sheet from a card in the chat.
  MCP clients get
  `discover_devices`, `start_setup`, `continue_setup`, `cancel_setup`, `set_device_excluded` and `set_device_part`; a secret field takes only a `vault:` reference.
  What an Authorization gives goes in the vault, never config.json. See GLOSSARY.md and docs/plugins.md, "Setup".
- Accessory Settings in a block's `_accessories`, by Device Id: **Exclude** a device from its row (it never becomes an
  accessory, in the Home app or Matter), and plugins' own settings per device. Homebridge-shaped blocks still load
  (docs/adr/0001-canonical-accessory-settings.md).

### Changed

- Every plugin sets up through Setup, and what it pairs or signs in with is kept in the vault: Philips Hue's bridge key
  (`bridge.json` moves there), Philips Ambilight TV's and Wingman's keys (out of `devices`), IKEA DIRIGERA's hub token,
  MyDolphin's, LG ThinQ's refresh tokens, Govee's login and certificate (`credentials.json` and `govee.pfx` move there),
  eWeLink's password, Dyson's local credentials, EcoFlow's developer keys and the UniFi consoles' logins Setup adds;
  Daikin's sign-ins run through it. A block's own secret keys still work, the vault's winning.
- Each plugin lists its devices for Setup and skips an Excluded one, eWeLink's channels and UniFi's child accessories
  with it.

### Fixed

- The Assistant's chat gives the model a tool's structured answer inside the `<untrusted-data>` wrapper the tool's text
  has (a Setup's answer, a hub's automations), where before it went out unwrapped.
- The web UI's OAuth sign-in page no longer sends the browser on its own to a client's redirect URI when the request
  is one it cannot answer: it says why and offers a **Return to** link. Anyone may register a client, so the bridge's
  name could otherwise front a redirect to any site.
- Logs, and the Status page's metrics and energy charts: a range chosen while another loads cancels it, so the older
  range no longer draws over the newer one; a log that fails to load says so instead of spinning, and the live log
  reads what it missed after the tab was hidden. Coming back to the tab no longer closes an open sheet or dialog.
- A failed write puts an accessory's card back only when no later write changed it; the chat keeps a message it
  could not send; a new scene, or a user, is no longer saved twice by a quick second click.
- The scene editor asks before you leave it, or close the tab, with changes not saved. Setup says when looking for
  devices failed rather than that it found none, and a retry still under way no longer draws over your answer. Each
  page decides what it does when the tab is shown again (Status, Accessories and Quick Controls reload, the live log
  reads what it missed), and a refused write puts its value back only when it was the card's latest.
- Removing another device's notifications, an uploaded wallpaper or a scene's picture asks first. Sign-in errors are
  announced to screen readers, the log's JSON button is easier to tap, and a few buttons gained their icons.
- UniFi Access and Protect: Add accessories leaves out the consoles that do not run the app (asked without signing in,
  they answer with their web page), and signing in to one says so, rather than "Unable to parse response".
- UniFi Access and Protect: Add accessories lists only the UniFi OS consoles (gateways, Cloud Keys, recorders) to
  sign in to, not every access point, chime or hub that answers the discovery probe, and a console with several
  networks once.
- Govee: commands reach lights through the cloud while another bridge (or Homebridge) is signed in to the same
  account. Both used the same AWS IoT client id, so each knocked the other off every second; each run now has its own.
- The HTTP client reports a connection that could not be made in the request's time as a timeout, not as "cannot
  connect": UniFi Protect logs that the controller is taking too long, and Daikin Cloud says ETIMEDOUT, not ECONNREFUSED.
- Web UI: behind Cloudflare or another reverse proxy, installing an update showed the proxy's 502 page, its HTML, in an
  alert: the bridge was restarting and the proxy answered for it. A 502, 503 or 504 that is not the bridge's JSON now
  reads as the bridge not answering, as a dropped connection does: the page waits for the restart, and other requests
  say Homeswift did not answer, never with the proxy's page.
- Web UI: in the graph (and its groups and lists), a camera whose first service is a motion sensor showed the sensor's
  icon, as UniFi Protect's do: a camera now shows a camera, a video doorbell a bell, whatever its first service.
- HAP: a bridge serves HomeKit at most 149 accessories, besides itself, as the specification requires ("A bridge must
  not expose more than 150 HAP accessory objects") and HAP-NodeJS and Apple's ADK do. Past that, the accessories added
  last stay out of HomeKit, as hidden ones do (they keep their ids and come in as others leave), and the log says which
  and to move a plugin to a child bridge. Before, nothing stopped a bridge from growing past what HomeKit accepts.
- HAP: an admin controller made a user by another admin could still add, remove and list pairings until it
  reconnected: `/pairings` used the permission its session started with. It now reads the pairings as they are, as
  characteristic handlers already did.
- HAP: a pair setup left unfinished after its first step kept the bridge answering "busy" to every other controller
  until its connection closed, which could be an hour or never. It now gives way after 30 seconds, as in Apple's ADK
  (`HAPServer.Options.pairSetupTimeout`), and its later steps are refused.
- HAP: a pair verify on a connection already verified is refused (400), as HAP-NodeJS 2.2.4 does: it would have
  swapped the session's keys in the middle of it.
- HAP: a connection gets at most one event message a second, button presses aside, as the specification asks
  (notifications coalesced over at least a second) and Apple's ADK does. The first change after a quiet second still
  goes after 50ms; a characteristic changing all the time is reported once a second.
  `HAPServer.Options.minimumEventInterval` sets the interval.
- HAP: values keep within the specification's bounds, as HAP-NodeJS 2.2.4 checks them. A string's `maxLen` is never
  more than 256 (in the database and in writes). A data value is at most 2 MiB of base64, or its type's new
  `maxDataLength` (`maxDataLen` in the database). A number is rounded to its `minStep` from its minimum value: a
  plugin setting 21.43 on a temperature with a step of 0.1 stores 21.4, and Eve's Voltage (a step of 1, from
  homebridge-ewelink) shows whole volts, as on Homebridge. A timed write's `PUT /prepare` needs a pid and
  a TTL from 1 ms to 2^31 − 1 ms, otherwise it gets 400.
- HAP: the count of failed pair setups, which stops them at 100 as the specification asks, is saved with the
  pairings, as Apple's ADK keeps it: a restart reset it, so the limit did not hold. A pair setup that succeeds clears
  it.

## [0.18.1] - 2026-11-01

### Changed

- HAP: the reads of one `GET /characteristics` run at the same time, as HAP-NodeJS's: the Home app asks for every tile
  on screen in one request, and one slow device no longer holds up the others' values (or shows them all as Not
  Responding). The same characteristic twice in one read is refused (422), as in a write.
- HAP: characteristic events are held 50ms and sent as one message, as HAP-NodeJS's are (it waits 250ms): a plugin
  updating 30 lights sends a few events to each controller, not 30. The same value twice in a row goes once; button
  presses go at once and take the waiting events with them. `HAPServer.Options.eventCoalescingDelay` sets the delay.
- HAP: `GET /accessories`, which every controller asks for when it reconnects or the configuration number moves, comes
  from a template built once, with the values filled in: each characteristic's permissions, type and metadata were
  built again for every request. The template is built again when an accessory is added, removed or hidden, or a
  service's structure changes.
- HAP: removing accessories no longer hashes the whole database for each, under the lock every request takes: each
  removal HomeKit sees bumps the configuration number at once, and the hash, the save and the advertisement follow
  once for the burst, as for added accessories. A plugin removing its stale accessories cost N² before.
- HAP: a request finds the characteristics it names in a lookup built once and kept apart from the server's state
  lock, which it took for every characteristic: with 16 controllers' connections busy, 14% of the server's time went
  to waiting on that lock. Timing observers have a lock of their own too.
- Setup, one way to get a device into the bridge whatever its plugin: the web UI's **Add accessories** page (`/setup`)
  lists what each plugin finds and where each device stands, and sets up accounts and devices in one sheet (a hub's
  link button, a TV's PIN, a sign-in with its one-time code, a sign-in page's redirect, developer keys). MCP clients get
  `discover_devices`, `start_setup`, `continue_setup`, `cancel_setup`, `set_device_excluded` and `set_device_part`; a secret field takes only a `vault:` reference.
  What an Authorization gives goes in the vault, never config.json. See GLOSSARY.md and docs/plugins.md, "Setup".
- Accessory Settings in a block's `_accessories`, by Device Id: **Exclude** a device from its row (it never becomes an
  accessory, in the Home app or Matter), and plugins' own settings per device. Homebridge-shaped blocks still load
  (docs/adr/0001-canonical-accessory-settings.md).
- Philips Hue keeps its bridge's key in the vault (`bridge.json` moves there), Philips Ambilight TV its TVs' keys,
  MyDolphin its refresh token and EcoFlow its developer keys (the block's `accessKey` and `secretKey` go once they are
  kept); Daikin's sign-ins run through Setup.

### Changed

- Every plugin sets up through Setup, and what it pairs or signs in with is kept in the vault: Philips Hue's bridge key
  (`bridge.json` moves there), Philips Ambilight TV's and Wingman's keys (out of `devices`), IKEA DIRIGERA's hub token,
  MyDolphin's, LG ThinQ's refresh tokens, Govee's login and certificate (`credentials.json` and `govee.pfx` move there),
  eWeLink's password, Dyson's local credentials, EcoFlow's developer keys and the UniFi consoles' logins Setup adds;
  Daikin's sign-ins run through it. A block's own secret keys still work, the vault's winning.
- Each plugin lists its devices for Setup and skips an Excluded one, eWeLink's channels and UniFi's child accessories
  with it.

### Fixed

- Web UI: a menu opened in a sheet (the full screens' Filters, in the wall's and the graph's panel) showed off screen: a
  glass sheet is the box its fixed children are placed in, not the window. Menus and the date range's popover are now
  placed where they land, and kept inside the sheet they opened in.
- Web UI: the graph's full-screen zoom buttons had their glyph off centre, pushed up by the hidden label's line.
- Web UI: the graph in full screen stopped 72px short of each side, cut off on a phone: it now fills the window, under
  its zoom and options buttons.
- Web UI: on a phone, the header's Assistant button was 36px wide and 40px tall, an oval off centre in the bar: it is
  round again, 40px both ways.
- Web UI: the Accessories page's rooms are spaced as the Home app's: 36px between one room's tiles and the next room's
  name, the name a bold 22px title. The widget screenshots draw rooms with the page's own markup.

## [0.18.0] - 2026-10-31

### Added

- The Accessories graph in full screen (`/accessories/graph?full=1`, or its toolbar's button), as the wall's: the graph
  alone, its zoom in the corner as a map's, the search and filters behind one button. An accessory's card in the graph
  holds its widget, live (a tap toggles it), then All controls and Identify.
- Updates in place on a Synology package too, and with their progress: the bridge downloads the release (the .spk for
  this NAS, Homebrew's upgrade on a Mac), says how far it has got, checks the new binary, puts it in place and restarts;
  the Status page's card (a new dark hero with the version) and the footer's button show the download's share as it
  goes. Package Center keeps showing the version it installed.
- Full screen for the Accessories wall (`/accessories?full=1`, the toolbar's Full screen): the widgets alone, for a
  wall tablet; grouped by room or plugin, one group a page, swiped left and right (arrow keys, dots, side arrows with a
  mouse); the toolbar waits in a panel from the right edge, Esc leaves.
- Visible in Home app, in an accessory's menu (and `set_homekit_visibility` over MCP): off, the accessory leaves the
  Home app while Homeswift, its tools and Matter keep it, so a Matter device of its own can be in Apple Home through
  Matter only. Kept in its plugin's block as `_hiddenFromHomeKit`; the plugin is not reloaded.

### Changed

- Web UI: the Status page's dark footer is gone. In a wide window its contents are Homeswift's section at the foot of the side menu, folded
  under its version; it unfolds into the health, the machine, the update button, Send feedback and Restart homeswift….
  The account button is gone there, its entries listed under You. In a narrower window the account menu holds the same,
  and on a phone the ☰ panel, under Account. Customise this page… floats at the Status page's bottom right. Plugin pages have the same side menu.
- Icons and names on the Plugins page: the Dolphin plugin is a pool robot (on its page, card, widget and Matter row), the
  Matter block reads Homeswift Matter with Matter's mark and the web UI's block a browser window; under its name in Add a plugin,
  each plugin says what it brings (`HomeswiftPlugin.summary`, translated), which the search also reads.
- The account at the foot of the wide window's side menu is a row of its own: under a hairline, the name with the
  account's role under it (or No sign-in) and a selector glyph saying it opens a menu, rather than an avatar left alone.

### Fixed

- A Matter device of its own that does not start (a host with IPv6 off, such as a Synology) is no longer silent: its
  Status row says Not started and why, its accessory menu leads there and can take it off Matter, and Make a Matter
  device no longer lands on a row that is not there. Only a port in use is retried on another port.
- The Status page explains what Matter needs of the network, folded under each pairing code and under a device that
  did not start: IPv6 on, a firewall that lets UDP in from IPv6 addresses (the Matter ports and 5353), and a home hub.
- A plugin's own page (`/plugins/<slug>`) sits in the app's frame again in a wide window, with the side menu's brand,
  Home's sections and You's pages, rather than a full-width menu above a page pushed to the bottom.

## [0.17.0] - 2026-10-31

### Changed

- The web UI's look is Apricot frost (docs/ui.md, "The look"): frosted glass over an apricot-to-stone backdrop, and
  Ember, a warm charcoal, in dark mode. In a wide window the app sits in one frame of glass with a menu down its left
  (Home's sections, then Account and Appearance under You); the current section, tab or choice is a white pill rather
  than an orange one; a page's title is set large and light; the Vault's entries that need attention, and the Status
  page's Vault summary while one does, are a dark card. A light that is on takes its colour, pale, as its widget's
  background (docs/widgets.md). The account menu has Restart homeswift…, apart and in orange; the plugin
  catalogue's Add buttons are plain, the Status page's memory and CPU charts are in the
  accent, a phone's header shows the name beside the icon, and in a wide window the Logs page's filters are a column
  beside the log, and the Assistant's sparkle floats at the bottom right with its chat opening above it. The chat's head
  groups its tools with a cog whose menu has the provider's settings and the voice's language, its field sits at the
  very bottom, and with a mouse its head drags it anywhere in the window.

### Fixed

- Wingman: an accessory Apple Home says is not reachable still takes writes, as the Home app still tries it. HomeKit's
  reachability lags for Matter devices on a Mac, which left a Nuki lock showing No Response and refusing every change
  before it reached Wingman; a write HomeKit takes ends No Response. `Accessory.isUnreachable` is the new state for a
  mirror (docs/plugins.md). Locks also need **Let bridges operate locks and doors** on in Wingman.

## [0.16.0] - 2026-10-30

### Added

- More HomeKit services on Matter (docs/matter.md): a Heater Cooler is a thermostat with heat, cool and auto between
  its thresholds; windows, and doors with `exposeSecurity` on, move as coverings; a Garage Door Opener is a
  garage door Closure with `exposeSecurity` on; a faucet is a water valve; an Air Purifier is one, with its Filter Maintenance's life and reset;
  a Carbon Dioxide Sensor, and an Air Quality Sensor's PM2.5, PM10 and VOC densities, report their concentrations;
  fans rock and reverse their airflow both ways.
- A HomeKit Thermostat with heating and cooling thresholds offers auto on Matter, its thresholds being the two
  setpoints; one without them still shows its auto as heat. Such a thermostat is made again on Matter once, with the
  new mode, so an ecosystem may ask to place it again. A cooling setpoint no longer moves a thermostat's heat target,
  and a setpoint past HAP's range is the nearest one it takes.
- A Matter bridge: with a `HomeswiftMatter` block, the plugins' accessories are Matter bridged devices too, both
  ways, for Google Home, Alexa, SmartThings and Home Assistant (docs/matter.md). Lights, plugs, sensors, blinds,
  fans, thermostats, buttons, and locks when `exposeSecurity` is on. The Status page's Matter card shows the
  pairing code and QR code to administrators, adds the bridge to another ecosystem and removes one; the MCP tools
  `get_matter_status`, `open_matter_commissioning_window` and `remove_matter_fabric` do the same.
  `homeswift-demo --matter` bridges the demo's accessories over Matter too.
- An accessory can be a Matter device of its own, with its own pairing code, which Apple Home, Google Home or Alexa
  add as that device rather than through the bridge: **Make a Matter device** in its ⋯ menu, `set_matter_device`
  over MCP, or the `HomeswiftMatter` block's `devices` (docs/matter.md). Changes to which accessories are on Matter
  apply without restarting it.
- A plugin can say what a service stands for when HomeKit has no type for it (`Service.standsFor`): the Dolphin pool
  robot's switch is a cleaning robot, a Robotic Vacuum Cleaner over Matter. Apple Home pairs a device of its own
  (it sends AddNOC's intermediate certificate empty, which swift-matter now takes as none).
- A Matter device's card on the Status page shows its device type's icon, and each ecosystem by its vendor: Apple
  Home's unnamed system fabric is a muted chip with a house, to keep. The Accessories graph shows the Matter block's
  devices (its devices of their own and its bridged ones) under it, with a neutral Matter mark: the Matter logo is for
  certified products only.
- Widgets placed freely on the Accessories wall: in Edit, a widget dropped on any cell stays there, gaps included, and
  the others make way; the wall's menu's **Pack the widgets together** lets them flow again. The cells are kept by
  grouping (`positions` in `ui-layout.json`), and `get_wall_layout`/`set_wall_layout` read and write them
  (`positions`, `clearPositions`) with the grid described for the Assistant, which can now compose a layout with them.

- Room names synced to the hubs, opt-in: with **Rename on the hubs too** on (the Accessories page's **Rooms** menu in
  Edit, which now renames rooms too, as do the room headings, editable in place in Edit, where a tile dragged to another room's wall moves the accessory there; `set_accessory_layout`'s `syncRoomNames`), a room renamed in Homeswift renames the
  rooms of the same name, case and accents aside, on Philips Hue Bridges, IKEA DIRIGERA hubs and eWeLink homes. Govee's
  API has no rooms. Plugins list and rename rooms through `rooms()` and `renameRoom(id:name:)` (`PluginRoom`);
  DIRIGERA's from lpgera/dirigera.

- Updates from the web UI: Settings › Updates (this version, the last check, a switch for the automatic checks,
  **Check now**, **Restart homeswift…**)
  and, on a Homebrew install, **Install and relaunch** in the update card, on that page and in the Status page
  footer's sheet: `brew upgrade homeswift`, then a restart into the new binary. The footer says **Relaunch to update**
  once a newer version is on disk.

### Changed

- Wingman: an accessory added or removed in the Home app, a room or a name changed, or a change of reachability
  reaches Homeswift within a couple of seconds (with a Wingman that sends `homes` events), not at the next
  `refreshMinutes` read. A burst of such changes reads the homes at most once every 10 seconds.
- config.json's editor is a tab of Settings (`/settings/config`), out of the header; `/config` leads there.
- The Status page's figures have their icon on a coloured tile at the left; the vault has an icon of its own, a safe.
- The Status page shows its Vault section once there is something in the vault or to move into it; a page's row of tabs
  (Settings) fades at the edges where tabs are scrolled out of sight, and opens with the current tab in view.

### Fixed

- Dyson Pure Cool: power on/off and Jet Focus did nothing on models newer than the Link series, such as the HP09
  (homebridge-dyson-pure-cool 1.4.8). As in the MyDyson app, they now get `fpwr` for power, `auto`/`fnsp` for mode and
  speed and `fdir` for the airflow direction, and their state is read from those fields; only the HP02, TP02 and DP01
  keep `fmod` and `ffoc`. The TP02 and DP01 move from `fpwr` to `fmod`.
- Dyson Pure Cool: the Dyson account sign-in failed with HTTP 429 (homebridge-dyson-pure-cool 1.4.7). Dyson's
  Cloudflare rule rejects the `android client` User-Agent; the sign-in now sends `okhttp/4.12.0`, as the MyDyson app.
- Settings › Bridge showed a sealed setup code (`enc:v1:…`) instead of the code: it now shows the code the bridge runs
  with, a copy button and the pairing QR code, and saving the form leaves a sealed or vault code as it is.
- Copy buttons copy in a browser that refuses the Clipboard API, through a hidden field as on plain HTTP.
- Settings › Child bridges without a plugin drew an empty list and pointed "above" at nothing: it now says so once, with
  **Add a plugin**.

- After an update the web UI kept the scripts and styles of the version before until refreshed, a web app on a phone
  for longer: the page asks for each file at an address of its bytes (`/app.js?v=…`, kept for good), and reloads by
  itself when the bridge's files change (after a restart, back in view, or when its event stream reconnects), unless it
  holds unsaved changes.

## [0.15.0] - 2026-10-29

### Added

- Homeswift's scenes in the Home app: a scene can be a switch (the editor's **A switch in the Home app**, `homeKit`) of
  one Homeswift Scenes accessory; on runs it without its security actions, off puts the lights back.
- eWeLink plays animated scenes natively on a SONOFF L2 strip with its own scenes (candle, sunrise, sunset, rainbow,
  ocean, moonlight, sunshine, dream, music), as homebridge-ewelink lists them.
- Scenes written to the hubs: a new scene of lights only can be saved to the Hue room or zone, or the IKEA hub, that
  has them all (`save_scene`'s `hub`, the editor's save bar); a hub's scene can be renamed, keep its lights as they are,
  or be deleted from its hub (`update_hub_scene`, `delete_hub_scene`, which asks first; the Scenes page's ⋯ menu).
  Plugins write scenes through `sceneTarget`, `createScene`, `updateScene` and `deleteScene` (`PluginSceneLight`);
  DIRIGERA's from lpgera/dirigera.
- Scene pictures of your own on the Scenes page: a scene's or a hub scene's ⋯ menu chooses a picture or removes it
  (`/api/scenes/<id>/picture`). The bridge keeps every scene's picture in `scene-pictures/`; the Hue and IKEA pages
  show and change the same ones (`PluginContext.scenePictures()`), and the pictures they kept before move there once.
- Scene templates and scenes the Assistant writes: the mood collection and the scene gallery are templates
  (`list_scene_templates`), which `run_scene` tries and `save_scene` keeps for a room's lights, as values set once, an
  effect each brand plays its own way, or a timed sequence; a `description` does the same through the bridge's
  Assistant. On the Scenes page, Templates replaces Moods: a tap tries one with Stop or Undo, Save as a scene keeps it,
  and Describe a scene asks the Assistant.
- Animated scenes: a scene or a plan can make lights move after its actions (`animation`: a style such as candle,
  fire, sparkle, prism, underwater, sunrise, moving colours or music, with a colour, speed and brightness, or timed
  steps). Plugins play their own lights natively (`HomeswiftPlugin.animate`): Hue with `effects_v2` and `timed_effects`,
  Govee with the library scene of the style's name, DIRIGERA a sunrise or sunset as one long fade, the Ambilight TV
  following the music; Homeswift's player plays the rest. The scene editor has an Animation step.
- The vault, its first step (docs/vault-design.md): a secret in config.json can be a reference instead of a value,
  `vault:<name>` (`#field` for another field than the main one), `env:<VARIABLE>` or `file:/path` (Docker's secrets),
  under any secret-named key. `homeswift vault list | set | remove` keeps the local vault's entries in `vault.json`,
  each value sealed by `secrets.key`, read from standard input. References are resolved at start and on each save,
  which a reference that does not resolve stops; they are kept as they are by the sealing and shown by `get_config`.
  Every secret the bridge opens or resolves is masked by its exact text in logs, MCP replies and the Assistant's
  prompts.
- What a reference reaches is limited: a plugin's own vault entry only from its own block, `file:` only below the
  folders `HOMESWIFT_SECRET_FILES` lists (`/run/secrets` by default), `env:` only the variables `HOMESWIFT_SECRET_ENV`
  lists when it is set. MCP clients and the web UI's chat cannot add `env:` or `file:` references and, like dry runs,
  learn only that a reference does not resolve. The Assistant's connection test sends a saved key only to the saved
  provider and address.
- The Vault page (Settings › Vault, administrators): the secrets still in config.json with the entry each would become,
  to move them in one step; the entries with their kind, fields, users and expiry, added and replaced with values that
  are never shown again, kept from deletion while config.json names them. A secret's field in a settings form gets
  a key button whose menu searches the vault and puts `vault:<name>`. Menus can carry a search field (`search`). The
  vault's routes keep their bodies out of the audit log.
- Moving config.json into the vault: `homeswift vault migrate` (`--dry-run`, `--exclude`, `--separate`, `--name
  <id>=<entry>`) and the MCP tool `migrate_to_vault` (confirmed, with `dryRun`) list every secret of the plugin blocks
  and the Assistant's block with the entry it becomes, merge identical values into one entry, back up config.json and
  write it with `vault:` references. From then on a new plain secret in a save goes to the vault too. The Assistant's
  connection test opens sealed keys and references before it sends them.
- The vault's health: each entry keeps when it was last used (a reference resolved, or the plugin read its token; once
  an hour at most), and `VaultHealth` finds what needs attention: references to entries that are gone or that cannot
  read their entry, and entries expired or expiring within 30 days. The Vault page lists them on top with the step that
  fixes each, a new Status widget shows the vault's figures and its problems to administrators, and the daily digest
  hears of them. The MCP tool `list_vault` (read, administrators only) lists entries, their users, dates and health,
  never a value.
- Plugins' tokens in the vault: `context.secretFile(_:as:)` keeps a token or a key like `jsonFile`, sealed in the
  instance's namespace of the vault, and moves the plain file of that name into it the first time it reads it. eWeLink's
  session (`ewelink-tokens.json`), DaikinCloud's token sets (`.daikin-*-tokenset`, so one copied from Homebridge still
  works), LGThinQ's MQTT client key and certificate request, and DIRIGERA's hub tokens (`hubs.json`) move there.
- Scenes composed on the fly and undone: `run_scene` takes a `plan` (values to set and hubs' scenes to recall) that
  runs at once without being saved, and `save_scene` keeps one. `stop_scene` puts back what any run changed in the last
  12 hours: a saved scene, a hub's scene or a plan. A scene can recall a hub's scene among its values (`{"recall": id}`):
  the Scenes page's **Automate** makes one for a hub scene, to give it triggers, and the editor adds them. Hub scenes
  get **Stop** on the page.
- Scenes from plugins' hubs: a plugin lists its hub's scenes with `scenes()` and recalls one with `recallScene(id:)`
  (`PluginScene`). Philips Hue (rooms and zones), IKEA DIRIGERA (user scenes) and Govee (the library scenes picked for
  a light) do. The Scenes page shows them under Homeswift's own, by room, with a source filter; `list_scenes` lists them
  as `pluginScenes` and `run_scene` recalls them, holding the lights they change so `stop_scene` puts them back.
  Homeswift's scenes now say their room and whether they are active. The first step of unifying moods and scenes
  (docs/scenes-design.md).
- The Assistant arranges the Accessories wall: `get_wall_layout` and `set_wall_layout` (MCP, and the web UI's chat)
  read and change its order, each accessory's size, the default size of each kind of widget and the grouping. An
  `order` of some ids puts them in the places they hold together, so one room is sorted without moving the others.
  It groups accessories that go together (a room's lights, its blinds) into one widget, changes and dissolves groups.
  An open Accessories page draws the wall again when it or the rooms change, from the chat, an MCP client or another
  page (a `layout` event on `/api/events`).
- `publicURL` in the HomeswiftUI block: the MCP connector on a path of a host name other servers share behind one
  tunnel (`https://mcp.example.com/homeswift`). Requests for that host name under that path, and the OAuth discovery
  documents for it, are answered as `/mcp`, `/oauth` and the sign-in page, whose files and API calls stay under the
  path. Off without it.
- Adaptive Lighting on every IKEA DIRIGERA, Philips Hue and eWeLink light with brightness and white temperature. A colour
  or a white set elsewhere (the vendor's app, a remote, a scene) turns it off, as the Home app does. eWeLink's
  `adaptiveLightingShift` now applies: mireds warmer, or -1 for none.
- Plugin contributors check Adaptive Lighting: `Scripts/new-plugin.swift` gives a light with Brightness and Color
  Temperature a controller, the bridge's debug log (and `check-on-bridge.sh`) names a light without one, and
  CONTRIBUTING.md and the pull request template list it.
- `Scripts/test.sh` builds the tests and runs every test target at once: the whole suite in about 3 seconds on macOS,
  where `swift test` runs the targets one after another (about 20 seconds, down from two and a half minutes).
- EcoFlow: the plugin's page shows the devices two to a row on a wide screen, and a device's card can be dragged by
  its grip (or moved with the arrow keys) to another place; the plugin keeps the order.
- Plugin forms: `"x-schema-form": { "requiredWhen": <condition> }` marks a field required only while its condition holds
  and the field is shown. EcoFlow's form groups its settings by route (EcoFlow account, Developer API, Devices) and marks
  the email and password, or the keys, required on the route that needs them.
- EcoFlow: the energy history import brings the STREAM system's battery charge and discharge and grid import and
  export too, from the charts of the app's Battery and Grid pages: the Status page splits imported days' home use by
  source, and the Power chart draws their battery and grid.
- EcoFlow: the energy history's answers are checked against the shapes the import reads, and a change, or a battery
  or grid chart the cloud stops answering, is logged once, as the live APIs' changes are.
- Status: the energy history card leads with the period's home use and a strip of the share solar, the batteries and
  the grid covered, then lists the battery's charge and discharge with the grid's import and export; large figures
  drop their decimals and the axis writes its unit once.
- Status: every chart writes its unit once, on the top tick, without decimals every tick has as zeros (`40 MB`, then
  `30`, `20`…); the request charts' quarter-millisecond ticks read 0.25 and 0.75 rather than 0.3 and 0.8; the Battery
  level chart writes each device's level in its legend.
- Status: the Energy section's Power chart draws an imported history's hours (a device cloud's solar and home use)
  where the bridge recorded nothing, each at its average, and says so under the chart.

### Changed

- Adaptive Lighting resumes as the Home app turns it on: the last schedule's transition id, a start time of now, and its
  day's curve rotated to begin at the white for this time of day, so it covers a whole day again
  (`AdaptiveLightingController.resumeAdaptiveLighting()`). It moved the schedule by whole days before, which could end
  it early or refuse a time of day. The Home app shows a resumed schedule as on. `homeswift-demo`'s lamp has Adaptive
  Lighting, and `SIGUSR1` resumes it.

### Removed

- **Breaking:** moods. Scenes do what they did: the collection and the gallery are scene templates, the Assistant
  writes scenes from a description, and animated scenes play light shows. The MCP tools `list_moods`, `start_mood` and
  `stop_mood` are gone (use `list_scene_templates`, `run_scene` with a `template`, `description` or `plan`, and
  `stop_scene`), as are `/api/moods/*` and the Scenes page's Moods section (now By room: each room's scenes, then the
  templates). `held-moods.json` gives way to `held-lights.json`; runs a restart interrupted are not undone after the
  upgrade. A plugin action that changes lights now answers a run for `stop_scene`.

- Homeswift Natural Lighting, the bridge's own daily white schedule for lights without Adaptive Lighting: its sun
  toggle, `PUT /api/accessories/<id>/natural-lighting` and `naturalLighting` in `/api/accessories` and the event
  stream. A `natural-lighting.json` left in the configuration directory is no longer read.

### Fixed

- An accessory group's failed change is a callout: the members that did not change, each one's reason, Try again for
  those members and a close button, over the whole group widget. It was a line of plain text without the reason, letter
  by letter on a medium group.
- A link in an accessory's sheet (Show its log, Plugin settings) closes the sheet: the next page opened under it,
  behind the sheet and its blur.
- A menu opened from an accessory's sheet (its ⋯) shows over the sheet; it opened behind it.
- An accessory group no longer takes a security control (a switch that unlocks a door), so a tap on the group
  cannot open a door.
- Accessories › Graph: a node's tooltip sits over its node; inside the page's glass card it showed some 200 px off.
- Accessories › Graph: an accessory, and a group of them, shows the icon its tile shows (a battery for a power station
  filed as Other), not a generic square.
- EcoFlow: without `devices`, the EcoFlow app route reads the account's devices from the app's device list instead
  of the wildcard subscription EcoFlow's broker refuses, so it no longer needs serial numbers; its failure is no longer
  logged as a failed sign-in. The energy history import finds the account's STREAM in the device list when none has
  reported, and the plugin's page offers to add the devices it reads to `devices` (**Add to the configuration**).
- EcoFlow: a month of the energy history the cloud refuses ("Server error") is asked for again, and a failed import is
  tried again after 10 minutes instead of 6 hours. A device the EcoFlow app lists offline (a RAPID Pro X) is shown
  offline rather than left out.
- EcoFlow: a STREAM read from the developer API's REST values no longer shows the system's battery level (or 0, on
  an AC Pro) as its own: REST has no unit's level, so it is unknown there, and with Both the EcoFlow app's reading,
  which has it, is used instead.
- EcoFlow: each bridge connects to the developer API's MQTT with a client id of its own, kept across restarts, rather
  than the account alone: two bridges with the same developer keys no longer cut each other's live readings off.
- Quick controls groups its heading and scene shortcuts in one card; photographic scene tiles replace cramped
  thumbnail pills and scroll horizontally on phones.
- Philips TV: a colour picked just as the configured Ambilight mode was re-applied after power-on could be replaced
  by that mode.
- UniFi Access: a gate's open phase that ran late, after its closing phase had begun, put the gate back to open, and
  the position sensor's close was then ignored: the gate stayed open in HomeKit.
- eWeLink: two requests refused with an expired token at once could refresh it twice, the second time with a
  refresh token the first had just replaced.
- A configuration save checked a platform block that moved in the file against nothing: its unchanged settings
  were checked as new.
- UniFi Access: a gate whose position sensor reported open only once closing had begun stayed Closing in HomeKit after
  the sensor reported it closed.
- A value put back by a plugin's revert while HomeKit's write was still being handled was replaced by the written value.

## [0.14.0] - 2026-10-28

### Added

- Scene gallery: 143 original photographic palettes in 28 theme categories, search, theme filtering and
  alphabetical sorting; saved scenes retain their selected artwork. Dedicated photographs cover the built-in moods.
- Saved scenes capture restoration state for **Stop**, including light colour mode and Adaptive Lighting.
  Restoration survives bridge restarts for 12 hours and requires confirmation for locks, doors and alarms.
- A visual workflow editor with triggers, conditions and device-specific controls, including a combined light
  colour picker, brightness and temperature sliders, switches and mode menus.
- Sunrise/sunset location selection on an OpenStreetMap map, with address suggestions from Photon and a search loader.
- Photographic and abstract wallpapers, appearance heading icons and language icons.

- **EcoFlow** plugin (`EcoFlow`, new, experimental): each STREAM, RIVER, DELTA, RAPID, GLACIER, PowerStream,
  PowerOcean and Smart Home Panel device is a battery on its own accessory, with its state of charge and whether it is
  charging. A model is known by its serial number's first characters; the STREAM Ultra and AC Pro, RIVER 3, RIVER 3
  Plus and RAPID Pro X were checked on real devices, the others are mapped from open-source projects and marked
  untested on the page, and a model the plugin does not read is left out and logged once. It reads the developer API
  (a developer access key and secret key; MQTT pushes, the REST quota until they arrive) and the EcoFlow app's own
  sign-in (an email and password, unofficial; its live stream, decrypted, with the app's read request so the devices
  answer without the app open), both by default or one as the **Route** setting says; each device comes from one of
  them, shown on its card. Its page shows each device's power as the app lays it out (STREAM: solar, home, grid,
  battery, sockets and panels; RIVER: input, output, AC input, 230V AC, USB-A, USB-C; RAPID: input and output; a home
  system's solar, home, grid and battery), live, with the last hour of each reading. A home system's solar, home, grid
  and battery and every device's level feed the Status page's Energy section, and with the app's sign-in the cloud's
  hourly solar and home use since the system was set up fills its history (`importHistory`, on by default). A change
  in the shape of an API's answer, or an API that fails, is logged once.
- `/api/metrics/values` answers several plugin readings at once (`series` separated by commas), in one pass over the
  minutes: a plugin page that graphs many readings asks for their history in one request instead of one per reading.
- IKEA DIRIGERA: motion, light, air quality and water leak sensors, blinds, the STARKVIND air purifier and remotes.
  VALLHORN and MYGGSPRAY are motion sensors (with VALLHORN's light sensor on the same accessory), VINDSTYRKA, ALPSTUGA
  and TIMMERFLOTTE temperature, humidity, air quality and CO₂ sensors as they measure, BADRING and KLIPPBOK leak
  sensors, FYRTUR, KADRILJ, PRAKTLYSING and TREDANSEN window coverings, STARKVIND an air purifier with its filter, and
  each button of a STYRBAR, RODRET, SOMRIG or BILRESA a programmable switch fired by the hub's press events. Parts of
  one product share an accessory; batteries are shown.
- Philips Hue: sensors and switches. Each Hue device with sensors or buttons is an accessory: motion, temperature,
  light level and contact sensors, its battery, and a programmable switch per button of a dimmer, Tap, Tap dial or
  smart button (single, double and long press). The plugin follows the bridge's event stream, so presses reach the Home
  app at once and a change made in the Hue app shows without waiting for the poll. The page has a **Sensors** tab;
  `sensors` and `excludeSensors` choose what the Home app shows.
- `HomeswiftNetwork`: `HTTPClient.stream(_:)` hands back a response once its head arrives, its body following as it
  comes (`HTTPStreamingResponse.body`), and `ServerSentEvents` reads a `text/event-stream`; leaving the loop closes the
  connection. `HTTPStreaming` is the protocol for fakes in tests.
- Plugins record readings for the Status page's history (`PluginContext.recordValue`, series
  `plugin:<platform>:<series>`): each minute keeps the count, sum, lowest and highest, for 8 days, and
  `/api/metrics/values` answers a series over a range.
- The Status page's **Energy** section, fed by readings plugins tag with a role (`recordValue(_:series:energy:)`,
  `EnergyTag`: solar, home, grid, battery power, battery level; a figure several devices report alike counts once):
  the power of each role added up across devices (the grid's export and the batteries' discharge below zero), each
  device's battery level, and each day's energy in kWh for today and the 7 days before as stacked bars (where the
  home's energy came from above the line, where the rest went below it), with today's figures above and tables on demand. Its own time range; `/api/metrics/energy` answers it in one request. Line charts draw values below zero, with a zero line; `HomeswiftChart.stackedBars` draws stacked bars.
- A long-term energy history (`EnergyArchive`, `metrics/energy-hours.json`, kept for years): each hour's watt-hours of
  solar, home use, grid import and export and battery charge and discharge, from the bridge's own minutes as they close
  and from plugins' imports (`PluginContext.importEnergy`); an hour the bridge recorded most of keeps its own figures.
  The Energy section's history shows a **Week**, **Month** or **Year** at a time, with the periods before and after and
  their totals; an imported hour's home use without a grid or battery split shows as **Not split**.
  `/api/metrics/energy/history` answers it.
- A plugin's energy import reports its progress (`PluginContext.reportEnergyImport`): the Energy history
  shows it running, with the bars filling in, then what it covers and when it last ran, or why it failed.
- A battery on its own accessory (a power station) has its own widget on the Accessories page: the battery graphic
  (bars for the level, a bolt while charging) and its level at every size.
- The Assistant's chat copies the whole conversation from a button in its header, as Markdown (the messages, the
  steps it took, the changes it asked for), to paste in a report; the tools' arguments and answers stay out.
- A plugin action the Assistant or an MCP client runs that changes lights (a Hue or IKEA scene recalled on its own
  bridge) can be undone like a mood: the lights it changed are held, and `stop_mood` puts them back for 12 hours.
- A mood or plugin scene that can still be undone survives a restart: what its lights were is kept in
  `held-moods.json`, and `stop_mood` puts them back for what is left of the 12 hours.
- The IKEA DIRIGERA page shows the hub's wake-up scenes, greyed and dashed with a Wake-up badge: they run on the
  hub's schedule, so they cannot be run there and stay out of HomeKit.

### Changed

- Scene and mood tiles share photographic styling. On phones, gallery categories, built-in mood categories,
  and Hue and IKEA scene collections scroll horizontally in a single row.
- Scene card actions are collapsed by default; Details exposes every action. Active moods have a centred Stop icon.
- The workflow editor uses full-width panels and expandable action summaries on phones, with accessible save
  controls, stacked trigger/condition fields and an in-app scene deletion confirmation.
- Documentation screenshots and all four website languages reflect the scene gallery and mood artwork.

- Every time range is one control, `HomeswiftCommon.rangeControl` (the Status page's Activity and Energy, the Logs
  page): presets in a segmented control, then **Custom…**, a pop-over in the app's material with a month to pick the
  first and last day and the From and To times, in place of a menu and the browser's date picker. The design explorer
  shows it under Foundations.
- The web UI's stylesheet has shape, spacing, type, weight and layer tokens (`--radius-sm`, `--space-12`,
  `--text-sm`, `--weight-figure`, `--layer-menu`…), and accent tints are `color-mix()` of `--accent`. About 1,500
  literal values moved onto them. Corners now keep to one scale of 6, 10, 14, 18, 22 and 26 px: segmented controls,
  readouts, menus and panels round by up to 2 px more or less, a capsule is a capsule at any height, and a
  segmented control's thumb follows its track's curve. homeswift.dev uses the same scale. The design explorer's
  Foundations shows the shapes, the type ramp and the weights live; docs/design-system.md lists every token family,
  and a test keeps the stylesheet on them.
- A widget's ⋯ menu is grouped as a context menu: All controls, then History, Identify and the Assistant, then how
  it sits on the wall (its size as one segmented control across the menu, the size for every accessory of the kind,
  room, name, Quick Controls, Hide), then its log and plugin settings. The ⋯ button is an ellipsis in a tinted
  circle, so it shows on any tile, light or dark.

- The JSON editors (Config, a plugin's JSON) fold a block that spans lines from a chevron beside it.
- The JSON editors mark each key that holds a secret (the bridge's redaction rule) with a lock, in gold.
- Config's **Secrets only** folds everything but the secrets and the way to them; a gold button and a strip say while it holds.
- A plugin declares its web UI icon in Swift (`HomeswiftPlugin.icon`, a name from common.js's icons such as
  `"logo-elgato"` or `"bulb"`), which `/api/plugins` reports for each plugin and each block; the web UI no longer lists
  them itself. A Homebridge block the import renames takes its new plugin's icon (AI Kit, the Assistant's sparkle).
- A doorbell's category icon is a bell everywhere, not a camera.
- A camera that sends no picture shows television snow behind its message.
- The graph of bridges, plugins and accessories moves from Settings › Overview to a **Graph** tab of the Accessories
  page (`/accessories/graph`, for every signed-in user). Settings › Overview goes, and `/settings` opens Bridge. Every value of a
  node's card has a tooltip saying what it is; an accessory's readings are grouped by service and worded as on the
  Accessories page, a camera's alike streams as one group with their count, and doorbells have a bell icon. A camera's
  card opens with its picture, live while it is open as on the Accessories page. The legend keeps the states alone.
- The graph colours each plugin's branch (the plugin, its device types, accessories and links) on its own; bridges
  are neutral.
- Each plugin has its own icon on the Plugins page and the graph: its brand's logo where Simple Icons has one
  (Philips Hue, LG, Ubiquiti, Elgato, IKEA), else what it controls (a bulb for Govee, a thermostat for Daikin…).
- Plugins: your plugins have the catalog's search and sort (by name, needing attention first, or by accessories),
  under a **Your plugins** heading.
- Plugins: a running plugin shows a quiet green dot (the other states keep their words), a card no longer repeats its
  name as its platform, the notice about blocks no plugin runs names them as the cards do, and on a phone the search
  takes its own row.
- The graph: bridges, plugins and device types are icons alone (their names are in the tooltip and the
  card), and the icons on each ring are spaced so that they never overlap, the rings growing when they need room.
- The graph: a search field and a Filters menu (unavailable, bridges, device types, each with its count) redraw
  the graph and its table with only what matches, on smaller rings (a few results as a fan, zoomed to fit). A bridge's, plugin's or device type's card lists its accessories with
  their icons and status, each opening its own card (with a way back); facts sit in inset groups; categories have names
  in every language; the centre shows the app's icon alone, smaller.

### Fixed

- Failed or skipped actions on a repeated scene run retain still-valid restoration snapshots from the earlier run.
- Failed light writes no longer take ownership away from an existing mood or register a held scene for that light.
- Small-screen workflow fields no longer overflow horizontally.

- The Assistant's mic listens on every press: a press while an answer ran, while a change waited for Allow, or
  while the last dictation was finishing did nothing. During an answer the words wait in the field.

## [0.13.0] - 2026-10-27

### Added

- Appearance keeps several wallpapers of your own (up to 12, in `ui-wallpapers/<user>/`): a tile each with its
  thumbnail, a tap to show it and a ✕ on its corner to remove it. They come from a drop zone with an image icon in place
  of the button, which takes several files at once. The preferences list them (`wallpaperImages`, `wallpaperImage` the
  one shown); `GET` and `DELETE /api/preferences/wallpaper/<id>` serve and remove one. The image an earlier version kept
  moves into the folder.
- **Settings › Overview**, the default Settings page: headline counts, then a radial graph of homeswift at the centre,
  each bridge a pill on the first ring, its plugins on the second, each device type as a node, and each accessory a
  disc with its device-type icon on the outer ring. Click a bridge or plugin to zoom into its branch (Ctrl-scroll,
  pinch, drag and zoom buttons too). Click any node for its facts, status and readings; a table gives the same rows.
- **Philips Hue** plugin (`PhilipsHue`): lights, scenes and effects through a Hue Bridge's local API v2, no cloud.
  Each light with brightness, colour and white, a switch per effect (candle, fireplace, prism…), each room's and
  zone's scenes as switches (smart scenes too), optional Flash switches and gradient points. A light's changes go in
  one command with a chosen transition (`transitionMs`, 0 for instant flashes). Pairing with the link button from
  the plugin's page, which shows the lights as the Accessories page's widgets and the scenes as palette tiles.
- Philips Hue: **room lights** (`roomLights`, off by default), a lightbulb per room and zone driving its
  `grouped_light`: on, off and brightness for all its lights in one command, as the Hue app's room controls.
- **IKEA DIRIGERA** plugin (`Dirigera`, homebridge-dirigera's block): lights, outlets, PARASOLL door and window
  sensors with their battery, and scenes (On triggers, Off within 30 seconds undoes), followed through the hub's
  websocket. Pairing with the hub's action button (OAuth with PKCE) from the plugin's page.
- Scene pictures for Philips Hue and IKEA DIRIGERA: drop a picture on a scene's tile (or choose one from its menu) and
  the tile shows it; the page shrinks it, the bridge keeps it in the plugin's folder (`PluginPictures`, JPEG, PNG or
  WebP checked by their bytes, 1 MB at most).
- The Assistant picks Philips Hue and IKEA DIRIGERA scenes: `list_scenes` describes each scene's look in words (warm or
  cool, its colours), `recall_scene` and `run_scene` set the one that fits what was asked.
- Govee: **Scenes over LAN** (`lanScenes`, per light, off by default) sends scenes, DIY effects and music mode
  straight to the light as `ptReal`, faster and without the cloud. The light does not confirm LAN commands, so one
  that ignores them gets no cloud or Bluetooth fallback.

### Changed

- On a phone the Logs filters take three short rows instead of six: the four levels in one row with the count under
  each name, the search with Clear filters as an icon (shown when there is something to clear), the two menus side by
  side; the action bar fits on one row, Copy as an icon. Elsewhere a level's count is a lighter number after its name.
- On a phone the settings bar fits on one row beside the menu button (Revert as an icon), and Appearance's choices fill
  the card's width, a row of languages never ragged and a button never narrower than its text.
- Settings: the Bridge page moves to `/settings/bridge`; `/settings` opens the Overview.
- Philips Hue and IKEA DIRIGERA: a moved bridge loses its key until it is paired again from the plugin's page (a bridge
  ID is public, so it proves nothing), and a fresh pairing starts from no pinned certificate.
- Philips Hue: a scene's writes go in one group per step, colours first and then On; the search filters once typing
  pauses; the page redraws only when the bridge's answer changes.
- The logs route refuses a `bridge` and a `plugin` filter together (400), rather than silently dropping one.
- Accessories: a group whose members differ shows it plainly rather than "Mixed" beside a switch that moved: the
  switch half lit with its thumb between and "2 of 5 on" under its name (a tap turns them all on), and each slider
  the spread of its members, "40–80 %", solid to the lowest and lighter to the highest.
- The Assistant's prompts are Markdown files in `Sources/HomeswiftAI/Prompts/`, one per feature, embedded into the
  binary by `Scripts/embed-assets.swift prompts`; the prompts themselves are unchanged.
- The writes of one HomeKit request run at the same time, as in HAP-NodeJS: a light's brightness and colour reach the
  plugin together, so colour changes from the Home app are faster. A request naming one characteristic twice is
  refused (422), as HAP-NodeJS does.
- Moods change every light of a step at once, and steps can be as short as 0.25 s for fast flashes. A step's time now
  includes its writes, and the lights are put back all at once.

### Fixed

- A restart from the web UI came back in 25 to 30 seconds: the new process kept the browser's open connections,
  which nothing read, and the page's checks waited out their timeouts. Descriptors are close-on-exec before the
  restart; the page is back in under two seconds.
- `?section=proxy` (the "Schedules and proxy" card's link) opens and scrolls to the web UI's reverse proxy settings.
- A list's Add button says "Add trusted reverse proxy", not "proxie" (-ies, -es and -us titles).
- Removing your own wallpaper image takes its tile away too: the page kept the removed image's version.
- A password in a URL is masked up to its last `@`, also when the user name holds an `@` or the password a `/`; a
  structured URL with such a password counts as a credential.
- Passcode, `pwd`, `pw` and `auth` fields count as secrets; an `adminTokens` key no longer passes as a token count.
- The first use of the secret key is serialised, so two saves at once cannot each write a key.
- A new scene picture is written before the other formats are removed, so a failed upload keeps the old picture.
- Restored files are owner-only (0600), whatever mode the archive gave them.
- Restore replaces an existing file by removing it and moving the staged copy in, which works on Linux too.

- Moods write saturation before hue, so a plugin that sends the colour when the hue arrives no longer uses the
  previous saturation.

## [0.12.0] - 2026-10-26

### Added

- Move to room for accessory groups (administrators): every member moves in Homeswift, HomeKit rooms stay unchanged.
  The group editor filters the available accessories by room and device type.
- Identify through Wingman for the devices Apple Home can identify; the action is hidden on accessories without one.
- A compact Status footer with a manual update check and status icons.
- Filter counts that follow the search, explanations on disabled filters, and the same Clear filters control across
  the UI.

### Changed

- Accessory and group editing: room ordering, resize handles, move arrows and clearer drag-to-group targets.
- Accessory groups use the light widgets' pill sliders, with a warm-to-cool kelvin track for colour temperature, and
  stay in their members' room or plugin section instead of moving to the first section.
- Group-editor actions stay visible on small screens. Plugin pages share the same action icons, and Wingman shows its
  winged-house icon on its plugin page, plugin cards and the website.

### Fixed

- A failed Wingman write or Identify says why (Apple Home's "Missing entitlement for API", a lost pairing) instead of
  "did not answer: the device may be off or out of reach". MCP clients receive those words as untrusted data.
- Natural Lighting no longer pauses itself when a lamp rounds the temperature it was sent to its own kelvin steps. A
  manual change that fails leaves the schedule running, and turning it on applies the light even while the minute
  update is writing other lamps.
- Webhook error messages keep short header values and usernames readable: only secrets of four characters or more
  are masked.
- The port check accepts the web UI's own port when only its address changes.
- An accessory group keeps controlling its remaining members when one of them is missing.
- Daikin's curl transport watches for the process to end before launching it and drains both output pipes at once,
  preventing the macOS CI hang and full-pipe deadlocks.
- A cancelled UniFi Protect timeout no longer overrides a completed operation, which could drop RTSP recording
  initialisation and intermittently fail Linux CI.

## [0.11.0] - 2026-10-25

### Added

- Dashboard accessory groups: create a group with an available/selected device picker and type filters, or drag
  compatible tiles together in Edit mode. Shared controls update the members; ungrouping returns individual tiles.
  Groups stay in Homeswift and do not create HomeKit accessories.
- A No Response filter on Accessories, including unavailable group members.
- Port availability checks in Settings and the HomeswiftUI form, including keyboard and stepper changes.
- A public design-system explorer with production widgets, characteristic controls and demonstration fixtures.

- Notification webhooks support Bearer and Basic authentication and custom headers, with masked credentials and header validation.

- Accessory grid editing guides, corner drag-to-resize handles and animated layout changes, with keyboard resizing.

- Opt-in Homeswift Natural Lighting for lights with writable colour temperature: a saved daily schedule in the
  user's time zone, paused by manual colour writes or external white-temperature changes. Leaves power and brightness alone.
- Apple Home source filter with the Home app icon, accessory count and an accessible switch.

### Changed

- Mobile navigation uses a bottom-right menu with Settings and Account. Its floating hamburger button has a subtle glass effect, with an opaque fallback for accessibility preferences. Save bars leave room for it when they overlap.
- Status customisation keeps switches and drag handles in its menu and applies layout changes without reloading.
- Scenes use a visual builder with clearer removal actions, localised weekdays, and coloured brightness and
  colour-temperature sliders. The empty state offers New scene directly.
- Plugin cards have a denser layout and sorting. Notifications, logs, backups, audit history, Assistant setup and
  HomeswiftUI settings have updated layouts and controls.
- Restart uses an in-page confirmation and blocking overlay, then reconnects without a full-page reload.
  Shutdown now logs its stages and has a 30-second fallback that replaces a stalled process.
- Cached-accessory removal explains the effect on native and mirrored accessories before confirming.

### Fixed

- Restart recovery retries get a fresh deadline. Reconnected pages refresh accessory values in place and preserve
  newer live events, without losing layout, scroll position or unsaved forms.
- Group-control labels and accessible names follow the selected language.
- Button-shaped links in card footers keep their button appearance on hover and have an explicit keyboard focus ring.
- Wingman lights show the latest reported colour temperature in kelvin instead of an information-only Adaptive
  Lighting sun button. Missing readings are not shown as a fabricated temperature; Apple Home keeps the schedule.

## [0.10.0] - 2026-10-25

### Added

- A calm mood (candlelight, focus…) can be undone for 12 hours: **Undo** on the Scenes page, or `stop_mood`, puts
  every light back as it was, its colour temperature as well as its hue and saturation. A mood started on some of its
  lights takes only those; the rest stay to undo.
- The **Wingman** plugin: the Home app's accessories in Homeswift, Matter ones included, through Homeswift Wingman,
  a menu bar app on a Mac (github.com/mp-consulting/homeswift-wingman). Its page finds Wingman over Bonjour and pairs
  with the 6-digit code Wingman shows, the certificate compared and pinned; changes arrive at once (long-poll) and
  writes go through Wingman. The accessories join the Accessories page in Apple Home's rooms, moods, scenes and the MCP
  tools, and are never published to HomeKit again; Homeswift's own accessories are left out.
- Mirrored accessories (`Accessory.mirroredFrom`, `suggestedRoom`): kept out of HomeKit's database, marked with a house
  badge on the Accessories page, which filters on them (**Only from Apple Home**). `CharacteristicType.known(uuid:)` and
  `ServiceType.known(uuid:)` find Homeswift's types by UUID.
- The Accessories page shows No Response for an accessory whose device does not answer, and follows it as it changes.
- `PluginContext.publishedSerialNumbers`: the serial numbers of every accessory Homeswift publishes, for a plugin that
  reads another controller's view of the home.

### Changed

- Moods are drawn with small illustrations instead of gradients, on the Scenes page and on homeswift.dev.

### Fixed

- A WebSocket the peer resets (with frames still in flight) ends as a dropped connection, as one closed without a close
  frame does, instead of with the raw I/O error: the plugins on it (Daikin Cloud and others) reconnect the same way
  whichever of the two happens.

## [0.9.0] - 2026-10-25

### Added

- Moods for a room's lights: calm ambiances set once (candlelight, cinema, focus), slow animations (candle
  flicker, fireplace, ocean, northern lights, sunset, sunrise), party effects (disco, police siren, rainbow wave,
  lightning storm, Halloween, Christmas) and signals (an alert flash, bedtime). Animated ones play in the
  background and put the lights back as they were when they end or are stopped; a new mood takes the lights over
  without a flash back. The Assistant writes one from a description ("a jazz bar"), knowing only how many lights
  there are and what they take. On the Scenes page (the rooms as chips, the moods by kind, rows that swipe on a
  phone, Stop for what plays, a calm mood saved as a scene) and over MCP (`list_moods`, `start_mood` with a mood,
  a description or a plan of the client's own, `stop_mood`).

### Changed

- homeswift.dev: the home page starts with the chat demo, the bridge's own page moves to bridge.html, and each
  language is a page of its own (`fr/`, `es/`, `pt/`); stylesheet and script addresses carry the commit, so a cache
  never pairs new pages with old files. The home page shows moods, and its demo plays Halloween or a jazz bar on its
  lights.

## [0.8.0] - 2026-10-24

### Added

- The web UI in French, Spanish (Spain) and Portuguese (Portugal), as well as English: every page, plugins' own
  pages and the server's error messages. The language follows the browser, or each user picks theirs under
  Appearance or from the flags in the account menu; it is saved with their other preferences. The Assistant
  answers in it. homeswift.dev has French, Spanish and Portuguese pages too. docs/translations.md explains the
  `t()` strings, the catalogs, and how a plugin's page translates its own.

### Changed

- Web UI on a phone: a card's ⋯ menu opens as a sheet from the bottom of the screen, never cut off at the top,
  and it and an accessory's sheet go away with a swipe down from their grabber, as the Users panel does;
  Settings is in the account menu (the tab bar has no room for it) and its pages are a row of glyphs that fits the
  width; the Status page's four figures share one row; the Accessories page's grouping and the Assistant's
  buttons show their glyphs; the Logs toolbar is two rows shorter and each line keeps its source above the text;
  notes beside a button, removal and a card head's button stack instead of squeezing the text. Search fields have
  a Search key that puts the keyboard away, without capitals or corrections, and a username no longer starts with
  a capital the phone added. On every window: Done over an accessory's sheet sits on a glass pill (white words
  were lost over a light page), Administrator in a user's form is a switch,
  the Status figures carry a glyph (Accessories and Plugins open their page), plugin cards say their accessories
  and bridge on one line, Settings' pages and the grouping have glyphs, empty pages a picture, and Sign in is the
  primary button.

### Fixed

- Plugins' own pages (UniFi Protect and Access, Govee, Elgato…) showed only their Form and JSON since 0.6.1: the
  web UI's Content-Security-Policy said `base-uri 'none'`, so browsers ignored the page's `<base>` and its scripts
  were not found. It is `base-uri 'self'` now.
- Web UI: the Status page's sections took the accessory widgets' padding and clipping, which left an empty band
  under the figures and cut the digest card's shadow; a plugin form's list (an Elgato's devices) ran off a phone's
  screen, its Remove out of reach; a page's title and line were squeezed to a word a line beside its tools on a
  window between a phone's and a laptop's (a phone in landscape, an iPad); Safari drew the open Assistant
  button's ring as a square.

- Web UI and MCP server behind Cloudflare or nginx: live log lines, accessory values and the Assistant's streamed
  answers came late. The event streams now say `Cache-Control: no-store, no-transform`, which keeps Cloudflare from
  compressing them (its Brotli held events until it had enough to compress), and `X-Accel-Buffering: no`, which
  keeps nginx and DSM's reverse proxy from buffering them. On the home network nothing changes: a line reached the
  page in under 10 ms before too.

## [0.7.0] - 2026-10-24

### Added

- Config validation against the plugins' schemas. Saving from the Config page, a plugin's Expert view or the MCP
  config tools (`update_config`, `patch_config`, `put_list_entry`) checks what the save changes in a plugin block
  against its `config.schema.json`, and the runtime's own blocks against theirs: types, bounds, the choices of a
  select, required settings (Homebridge's `required: true` too, unless the setting has a default or a condition).
  Settings left as they were are not checked, so an old mistake never stops another change. The web UI answers
  each problem with its path; **Save anyway** (`ignoreSchema` for the tools) keeps a value the plugin accepts that
  its schema does not list. A plugin's own page, pausing and restoring a backup write without the check.
- Web UI JSON editors: the line of a syntax error is marked as you type, with a message that says what is wrong
  and the same in every browser; a schema problem marks its line after a save, and **Line 12** puts the caret
  there. The plugin's JSON view checks as you type, as the Config page did, and Save waits for valid JSON.

### Changed

- Web UI: logs and JSON are on a dark surface in light mode too: the log list, JSON payloads, the Config and
  Expert JSON editors and config diffs, with the dark theme's text and colours.
- The Assistant's schema checks name a missing setting at its own place (`risk is required`, was `(root) must have
  required property 'risk'`), an extra one too (`extra is not allowed here`), and a select's allowed values.

## [0.6.1] - 2026-10-24

### Security

- Web UI: a `Permissions-Policy` that leaves pages the microphone (the Assistant's dictation) and full screen (a
  camera) and nothing else; `base-uri 'none'` and `form-action 'self'` in the content security policy;
  `X-Robots-Tag: noindex, nofollow` and a `/robots.txt` that disallows everything, for a UI published through a
  tunnel; and `Strict-Transport-Security` for a year when a trusted proxy (`trustProxy`) says the browser came over
  HTTPS. Never for the UI's own HTTPS, whose self-signed certificate a browser under HSTS would not let anyone past.

### Changed

- Web UI: text held to WCAG AA contrast (4.5:1) in light and dark. Orange words on light glass (links, the
  Administrator badge) take a deeper orange, and orange surfaces under white words (buttons, the current tab, the
  avatar) a deeper fill; the amber of "Not paired", the green of "Saved" and JSON numbers are darker in light
  mode, and dark mode gets the brighter green it lacked. The bright orange stays for borders, rings and switches.

### Fixed

- Web UI accounts: the first account is an administrator however it is added. `homeswift users add`, which the
  Synology installer runs for the first account, made an ordinary user, so a new install had no administrator and
  nobody could open Plugins, Config, Settings or Users. A bridge whose accounts have no administrator promotes the
  first one when it starts, which mends the installs made so far. `homeswift users add <name> --admin` makes a
  later account an administrator.
- Synology package and container image: the bridge runs with `MALLOC_ARENA_MAX=2`. With cameras recording to
  HomeKit Secure Video, the livestreams spread over glibc's per-thread heaps (up to eight per core), which keep
  what is freed. They also run with `MALLOC_MMAP_THRESHOLD_=131072`: glibc otherwise raises that threshold to
  the largest block freed, so once a recording has joined a camera's buffer into one block, every snapshot and
  fMP4 fragment came from a heap that kept the room between them; blocks of 128 KB and more are now mapped on
  their own and given back. On a DS1522+ with four camera feeds, the heap went from about 117 MB to 97 MB and
  the reserved address space from 2.1 GB to 390 MB. An environment that sets either keeps its own value.

## [0.6.0] - 2026-10-24

### Added

- MCP for claude.ai and the Claude apps: the web UI serves the MCP server at `/mcp` and signs clients in with
  OAuth 2.1 and the UI's accounts. Discovery (RFC 9728 and RFC 8414), open dynamic client registration
  (RFC 7591), the authorization code grant with PKCE S256, refresh tokens rotated at each use, revocation
  (RFC 7009). The sign-in page (`/oauth/authorize`) takes the UI's login and two-factor code and lets the user
  choose `read`, `control` or `admin` up to their role, which caps the app at every request. **Account ›
  Connected apps** lists and disconnects them; a new password, a two-factor change or removing the user ends
  them too. An app of a user who is not an administrator sees, as in the UI, neither the log, config.json, the
  pairings nor the child bridges' health. Only these OAuth tokens are taken at the UI's `/mcp`: the HomeswiftAiKit
  block's tokens stay on the MCP server's own listener. Tokens are kept hashed in `ui-oauth.json`. See
  docs/mcp.md, "claude.ai and the Claude apps", for the configuration and the sign-in step by step.

### Security

- MCP: a principal can hide tools, resources and prompts its scope allows, and the server refuses them as for any
  client. The web UI's chat now hides the administrator's reads from other users there too, not only from the
  list the model is shown.

### Changed

- Web UI, Users: adding or editing a user and making an API token happen in a side panel at the right, the page
  dimmed behind it (a sheet from the bottom on a phone, with a grabber); it leaves the way it came, a touch can
  swipe it away, and focus goes back to what opened it, or to the card just added or changed, lit for a moment.
  A small + beside the Users and API tokens headings opens it. The cards show the role as a badge and dates that
  fit ("24 Oct 2026", the time in the tooltip); the password gauge unfolds once there is a password; Copy says
  "Copied", or selects the token when the browser refuses.
- Web UI: on a wallpaper, a page's title, a section's heading and the text outside the cards sit on a plate of the
  header's material, readable on a light wallpaper (Sunset) as on a dark one.

### Fixed

- Web UI: an API token set to expire Never was refused ("a token expires after 1 to 3650 days, or never"). In
  Swift, `JSONValue` takes `nil` literals, so `.flatMap { $0.isNull ? nil : $0 }` gave `.null` back rather than
  nil; `JSONValue.nonNull` replaces it everywhere: an MCP request with `"params": null` is no longer refused, a
  UniFi Access door without a name is "Unknown" again, and an eWeLink light reporting no brightness starts at its
  minimum.
- Web UI: query strings are form-decoded, so a `+` written by `URLSearchParams` is a space (the Settings ›
  Audit log search with spaces in it). A script that sends a literal `+` (a time zone in `from=`) writes `%2B`.

## [0.5.1] - 2026-10-24

### Fixed

- Web UI: the Accessories wall fills its row again. 0.5.0 draws each page in a new `<main>`, and the wall's sizing
  watched only the first one, so after the first page the columns stayed at 160 points with a strip at the right.
  A wall is now sized as soon as it is added, before it is first drawn.

## [0.5.0] - 2026-10-24

### Security

- HAP: the mDNS responder answers only senders on the receiving interface's network and multicasts a record at most
  once a second (no reflection off the bridge); request bodies before pair verify are capped at 16 KB; past 16
  connections, those silent for an hour are closed; a data stream's hello frame is bounded.
- Web UI: event streams end when their user signs out, is removed or loses administrator rights; one password or
  code check per address at a time; body limits set from the request head (64 KiB before sign-in); idle connections
  and readers that stop reading are closed; a removed user's chats and preferences go with them; the chat is closed
  and forgotten at sign-out; notification links stay on the bridge; the self-signed certificate carries Name
  Constraints to its own names and addresses.
- MCP: the daily digest no longer carries one-time confirmation codes; browser notifications go only to the
  browsers' push services (FCM, Mozilla, Apple, Windows), at most five devices per user; a dropped stream no longer
  holds its session; the Elgato `probe` action needs the configure scope.
- Logs and the Assistant mask `Authorization`, cookies, session ids, signatures and one-time codes; passwords leave
  URL errors and FFmpeg command lines, an RTSP password holding a raw `@` included.
- Plugins: UniFi Protect's ONVIF and device routes and UniFi Access's status check connect only to an address they
  checked (no loopback, link-local or rebinding); eWeLink goes through the bounded HTTP client and an encrypted
  device stays encrypted; Dolphin never follows an HTTPS to HTTP redirect; Daikin's revoke is no longer undone by a
  refresh under way; LG ThinQ downloads models over http(s) only; plugin file names stay in their directory.
- Container: `PUID`/`PGID` must be numbers, `chown` no longer follows symlinks, files are created owner-only.

### Changed

- Web UI: the Accessories wall fills its row: as many columns of 160 points or more as fit, widened to end where the
  header ends, instead of a strip left empty at the right.
- Web UI: an account menu at the header's right end, your initial on the accent: who is signed in and as what, Your
  account, Appearance, Users and tokens (administrators) and Sign out; Users leaves the header's links, and the
  Assistant's button is its sparkle alone. On a phone the
  tab bar has a column per section, so Logs no longer wraps to a second row.
- Web UI: the scheduled restart is set as a time and the days it runs on (none: every day), or a cron expression
  under Custom (`x-schema-form.type: "schedule"`); the daily backup is "Turn on the daily backup", on while
  `scheduledBackupDisable` is false (`x-schema-form.invert`).
- MCP: turning the server on without a client token makes one and saves it in config.json (`mcp.http.token`)
  instead of not starting; `homeswift mcp --snippets` shows how to connect a client.

### Fixed

- FFmpeg: a process that ignores SIGTERM is killed even when a restart came in between; probes time out after 60 s.
- HTTP, WebSocket and MQTT timeouts no longer run twice (connect, then the answer); IPv6 `Host` headers carry their
  brackets; Digest authentication answers MD5-sess, SHA-256 and `auth-int` challenges.
- A plugin stuck in `start()` or `stop()` no longer blocks the web UI, the MCP server or a restart; its persisted
  stores are saved when it stops; pairings reset by device id when two servers share a name.
- Cron schedules read months and days on the Gregorian calendar whatever the system's calendar is.
- Plugins: UniFi devices back within `DelayDeviceRemoval` keep their HomeKit rooms and automations; Philips Ambilight
  colour writes are no longer dropped after an "off"; one LG model the CDN fails to serve no longer stops discovery;
  Govee stops asking for a verification e-mail every 10 minutes; LG ThinQ1 polls every 60 s by default, as the
  schema says.

- A cron schedule no longer spins a core forever in the day before a clock change: finding the next time stepped
  out of the hour that repeats in autumn back into its first occurrence. A daily backup or a scheduled restart
  set after that hour hit it, and the core stayed busy until the bridge restarted.
- Web UI: over HTTPS the page carries its home screen icon, which iOS could not fetch past a self-signed certificate,
  so Add to Home Screen showed a letter.
- The Synology package includes FFmpeg (ffmpeg-for-homeswift, as the container image): DSM's own FFmpeg 4.1 has no
  libx264, so every HomeKit Secure Video recording of a UniFi Protect camera failed. `videoProcessor` still picks
  another one.

## [0.4.0] - 2026-10-24

### Added

- **Rooms and hidden accessories** (Glass UI's accessory layout): the Accessories page groups by room, hides
  accessories, gives them display names and Quick Controls, kept for the bridge in `accessory-layout.json`;
  **Suggest rooms** shows the Assistant's rooms and names to review and apply. MCP: `get_accessory_layout`,
  `set_accessory_layout`, and `room` on `list_accessories` and `set_accessories`.
- **Quick controls**: favourite accessories by room and the scenes, on the Status page and at `/quick`.
- **Scenes and automations** (Glass UI's scenes): values set together by hand, at a time on chosen days, at
  sunrise or sunset with an offset (Glass UI's solar equation, from a location set on the page), on a
  characteristic change or a cron expression, with time and value conditions; `scenes.json`. Locks, doors and
  alarms are confirmed by a person: the page asks, `run_scene` refuses, automations skip them. MCP: `list_scenes`,
  `run_scene`, `save_scene`; the `scene-builder` prompt saves its scene.
- **Notifications** (Glass UI's notifications): webhook, ntfy, Pushover, Telegram and Web Push (VAPID keys made by
  the bridge, a service worker at `/sw.js`), for homeswift started or stopped, plugin errors, accessories not
  responding, failed automations, the scheduled backup and the Assistant's daily digest, with Glass UI's rate limits and a test per
  channel; `notifications.json`, secrets never shown back. MCP: `send_test_notification`.
- **Users, roles, two-factor authentication and API tokens** in the web UI, after Glass UI's: a **Users** page
  (administrators) lists, adds, edits (name, role, a new password) and removes users; the last administrator
  stays one. A user who is not an administrator sees Status and Accessories and controls accessories; config,
  plugins, the log, pairing codes, restarts and users are refused (403) on every route, and their Assistant chat
  has the read-only tools only. Two-factor authentication (TOTP, RFC 6238: SHA-1, 6 digits, 30 s) from
  **Account**: a QR code and the key for an authenticator app, a first code turns it on, the password turns it off;
  the login then asks for the code, each code works once. API tokens (`hst_…`, `read` or `admin`, optional
  expiry) for scripts as `Authorization: Bearer` on `/api/*`, shown once, kept as SHA-256 hashes in
  `ui-api-tokens.json`. Each user gets 20 Assistant requests a minute (429 past that), counted per user in the
  usage. An existing `ui-users.json` loads with its account as an administrator.
- **Settings in the web UI** (`/settings`), after Glass UI's settings, child bridges, config editor backups,
  restart and backup modules, for administrators: the bridge block as a form, the network and advertiser,
  each server's pairings with Reset pairings, cached accessories with remove and reset; a **Child bridges**
  page with health, restart, stop, start and the setup code of one not yet paired; **Backups**: a download
  of the whole instance (a tar of config.json, HomeKit identities and pairings, caches, plugin files, users),
  kept backups with a daily one (`scheduledBackupDisable`, `scheduledBackupPath`, `scheduledBackupDays`),
  restore from an upload (checked whole, staged, applied as homeswift restarts) and config.json backups
  compared as a diff and restored; the **Audit log** with filters, the web UI's own changes now in it as
  client `web UI`. Accessories with an Eve history get **History** charts.
- **`scheduledRestartCron`** and **`trustProxy`** in the HomeswiftUI block: a restart on a cron schedule, and
  the reverse proxies whose `X-Forwarded-For` and `X-Forwarded-Proto` count.
- **MCP tools** `list_backups`, `create_backup`, `get_audit_log` and `update_bridge_settings`; accessories with
  an Eve history say `"history": true`.
- **Log Doctor** on the Logs page: Diagnose sends the lines shown to the Assistant, which groups the issues with
  causes and fixes, streamed as it writes (`POST /api/assistant/diagnose`).
- **Daily digest widget** on the Status page: the Assistant's summary of the day, written on demand, streamed, and
  kept for the day in `ai-digest.json` (owner-only); `get_daily_digest` for MCP clients.
- **Assistant settings** (Settings › Assistant, and above the HomeswiftAiKit block's form): tests the connection
  (`POST /api/assistant/test`, `test_assistant_connection`), shows today's and this month's usage against the
  budgets, by model and by user (`GET /api/assistant/usage`, `get_assistant_usage`), and edits the budgets.
- **Streamed, cancellable Assistant requests** for pages: explain, ask (new, with the plugin's background),
  diagnose and the digest stream `chunk` events when the body has a `requestId`, and `POST /api/assistant/cancel`
  stops one, as homebridge-ai-kit's plugin routes; `homeswift.ask()` in plugin.js beside `explain()`, which now
  streams too. Glass UI's 20 requests a minute per user apply.
- **Chat history**: the chat's conversations are kept per user in `ui-chats.json` (owner-only), the open one and
  the ten before it; New chat files one away and Earlier chats opens it again. Cmd+K (Ctrl+K) opens the chat.
- **Appearance** (`/appearance`, from Account): light, dark or automatic theme, a wallpaper (five of the UI's or
  an image of your own) and °C or °F for temperatures on accessory cards and plugin pages, saved per user in
  `ui-preferences.json`.
- **Status page widgets**: Customise shows, hides and orders the overview, digest, activity, bridges and system,
  saved per user.
- **Installable web app**: a manifest, PNG icons and an apple-touch-icon, so the UI goes on a phone's home screen.
- **Log download and emptying** on the Logs page: the range shown or the whole log as a file
  (`GET /api/logs/download`), and Empty the log (`POST /api/logs/truncate`, `truncate_logs` for admin MCP clients).

- **Plugin backgrounds for the Assistant**: `HomeswiftPlugin.assistantBackground`, the troubleshooting notes
  each Homebridge plugin sent with its Assistant requests (`*_AI_CONTEXT`), goes with every Explain from a
  plugin's page and with `context.assistant`.
- **Describe your setup** on a plugin's settings form: the Assistant writes the block from a sentence and the
  plugin's `config.schema.json`, shown as a diff to use and save (`POST /api/assistant/config`), as each
  Homebridge plugin's page offered.
- **Schema conditions** in the settings form: fields with a `condition` (`functionBody` or an expression) show
  only when it holds, per list entry too, read without running the schema's code.
- **Assistant usage on disk, and budgets**: requests, tokens and cost per model, per local day and month and
  per user, kept in `ai-usage.json` (owner-only); `budget` in the HomeswiftAiKit block (`dailyTokens`,
  `monthlyTokens`, `dailyUsd`, `monthlyUsd`, homebridge-ai-kit's names) refuses requests with
  `BudgetExceededError` once one is used up. `UsageTracker.report()` gives today, this month, the budgets, by
  model and by user; `homeswift usage` prints it.
- **`SlidingWindowRateLimiter`**, homebridge-ai-kit's per-key limiter (Glass UI's 20 Assistant requests a minute
  per user), for the web UI.
- **Assistant connection test**: `AssistantService.testConnection(block:)` checks a block's provider, key and
  model with a one-word request and reports the latency and model, or the error; `homeswift test-ai`.
- **Daily digest**: `AssistantService.dailyDigest` summarises a day from log lines, accessory states and events;
  `homeswift digest` feeds it the log on disk and the cached accessories.
- **Organiser**: `AssistantService.suggestOrganization` suggests rooms, clearer names and orphans as
  schema-checked JSON, in batches, with aliased ids; `homeswift organize` runs it on the cached accessories.
- **Accessory widgets** on the Accessories page (`widgets.js`): each accessory drawn by the widget of its kind,
  from its primary service, on a wall of square units packed with no gaps, in a size chosen per accessory:
  small (1×1, a tile a tap acts on), medium (2×1, its main control) or large (2×2). Climate (a gauge with the
  band to the target, setpoints, modes, fan speed as bars), air purifier, fan, light (brightness, colour
  swatches, white temperature in kelvin), shutter, gate, lock, alarm (opening, unlocking and disarming are
  held, closing and locking a tap), valve (a run button counting down), switch groups, switches, sensors,
  television and cameras. A widget's menu sets its size or its kind's ("Medium for every light") and opens
  **All controls**, a sheet with every control: linked services as chips, readouts, meters and blocks, the
  rest under More. **Edit** sets sizes and drags widgets into place; the page shows one wall, or a wall per
  plugin. The bridge keeps the layout (`ui-layout.json`, `GET` and `PUT /api/layout`), the same for every user.
  Changes show at once and are put back with the reason when the device refuses. Plugin pages can use them:
  `HomeswiftWidgets.card(accessory, { size })`, `.open(accessory)` and `.listen()`.
- **Adaptive Lighting from the web UI**: a light's sun swatch turns it off, or on again by resuming the last schedule
  the Home app sent, moved by whole days (`AdaptiveLightingController.resumeAdaptiveLighting()`; the controller
  keeps that schedule, saved with its state). `PUT /api/accessories/<id>/adaptive-lighting`; lights with it say so
  in `/api/accessories`. The Elgato Key Lights and Philips Ambilight TV plugins now have Adaptive Lighting, which
  stops when the light is set elsewhere (the Control Center app, Ambilight following video again).
- **Update notices**: the Status page says when GitHub has a newer Homeswift, with its notes and how to upgrade
  this install (the NAS's `.spk`, the image tag, `brew upgrade`, the tag to check out). The bridge asks a minute
  after it starts, then twice a day (`ReleaseWatcher`); `"checkForUpdates": false` in the `HomeswiftUI` block
  turns it off. The Synology package and the container image say what they are (`HOMESWIFT_INSTALL`).
- The Synology install wizard asks for HTTPS or HTTP for the web UI, and DSM's link follows it.
- **Paused plugins on the Accessories page**: their accessories are drawn striped, "Paused · *plugin*", their
  controls out of reach, with **Resume** in their menu; `/api/accessories` marks them `paused`.
- A shutter's small tile slides to a position (a finger holds it a moment first, so a swipe still scrolls), and
  Edit drags widgets for real: the widget lifts and follows the pointer or finger, the others make room, the page
  scrolls near its edges.
- [docs/widgets.md](docs/widgets.md): the widgets, sizes and wall, with screenshots, and what a plugin does to get
  good widgets (examples in Swift and for a plugin's own page, `HomeswiftWidgets.register` and `.controls`). The
  README shows the web UI.

- **The Assistant's chat** in the web UI: a sparkle button in the header, on every page, opens a chat where
  the Assistant answers and acts through the MCP server's tools, plugin actions included. Each change shows
  a card with a dry run's list of what would change and waits for Allow; writes go to the MCP audit log.
  Streaming answers, tool steps as they run, a panel beside the page or a sheet on a phone, the Apple
  Intelligence glow while it works. The mic dictates (tap, or hold to talk) and answers to spoken messages
  are read out.
- **Plugin actions for the Assistant**: `HomeswiftPlugin.assistantActions` describes routes of a plugin's web
  API as tools (`<platform>_<name>`). Philips Ambilight TV: list, find and pair TVs, wake one, press a key;
  Elgato Key Lights: list lights, check an address, flash one.
- **`put_list_entry`**, an MCP tool that adds or replaces one entry of a block's list (`devices`, keyed by
  MAC), keeping the entry's secrets through a rename.
- **Secrets as handles**: an MCP session's `SecretVault` turns secrets in tool answers into `__SECRET_n__`
  handles and back in arguments, so a model can store a pairing's password without reading it.
- **HTTPS for the web UI** (`"https": true` in the HomeswiftUI block): with a configured certificate or a
  self-signed one the bridge makes and renews (this machine's names and addresses, a CA a phone can trust,
  downloadable at `/homeswift-ui.crt`); the session cookie carries `Secure`, the banner prints the
  fingerprint. Browsers need it for the microphone away from localhost.
- **The log on disk**, rotated (8 MB segments, a new one each day, 64 MB and 7 days kept, batched writes):
  the Logs page filters by time (the last hour, today, yesterday, a custom range…) and by accessory, and each
  accessory card's menu opens its log.
- Accessory cards have a menu of actions (identify, show the log, ask the Assistant, plugin settings).
- Settings pages show the form first and the block as JSON on demand; the Config page and the JSON views
  colour JSON as it is typed; certificate and key fields take a dropped PEM file; the HomeswiftAiKit block
  (the Assistant, the MCP server) has a form. The Logs page copies the lines shown. Selects look like the
  platform's pop-up buttons.
- The voice language of the Assistant's chat can be chosen.
- **Pause a plugin** (`"_paused": true` in its block, from its card's menu or its page): it stops calling its
  devices and their cloud, so an iOS app sharing the account is not signed out; its accessories stay in HomeKit
  answering No Response (`Accessory.isUnavailable`) until it resumes.
- Plugin cards have a menu at their bottom right (its page, Expert form or JSON, pause, remove) in place of
  their buttons.
- The Logs page can keep only the bridges' own lines (connections, pairings, controllers), every bridge's or one's
  (`?bridge=all` or `?bridge=<slug>`). Search fields have a grey fill and a magnifier, so they read on a white card.
- **Addresses are paths with readable names**: `/plugins/dyson-pure-cool`, `/plugins/dyson-pure-cool/expert/json`,
  `/logs/desk-lamp?since=24h&level=warning&q=text`; Back and Forward work, and the Logs view keeps its choices
  in its address. The `#…` addresses and `/plugins/<platform>/index.html?name=` are gone.
- A plugin's own page is its settings page: the Plugins list and accessory menus open it, and the block as a
  form or as JSON is its **Expert** part.
- **Add** on a plugin with its own page writes an empty block and opens the page; the Philips TV page opens
  its pairing wizard from an **Add a TV** button, and on its own while there is no TV.

- **Philips Ambilight TV** (`Plugins/PhilipsAmbilightTV`), a port of `homebridge-philips-ambilight-tv` with the
  same configuration: power with Wake-on-LAN, inputs (tuner, Home, HDMI, discovered or configured apps) with
  stable identifiers, the remote, volume and mute, Ambilight as a colour light, source switches, custom
  buttons, state sensors, the Ambilight+hue switch, the TV's `notifychange` push channel with polling as the
  fallback, selections parked while the TV wakes, the TV's certificate pinned (configured, or on first use). Its web page finds and pairs TVs and writes the entry into
  the configuration.
- **External accessories**: `PluginContext.publishExternal(_:)` puts an accessory on a HAP server of its own
  (its identity in `external/`, the main bridge's setup code), as Homebridge publishes televisions and
  cameras; the cache brings it back before the plugin starts, the banner, status page and MCP status list it.
- **Linked services**: `Service.linked` (`linked` in the accessory database), which televisions need for
  their inputs and speaker; `HAPServer.replace(primary:)` swaps a standalone accessory under its identity.
- **`HomeswiftNetwork`**, for plugins that reach devices on the LAN: an HTTP client on NIO and NIOSSL that
  trusts or pins a self-signed certificate (the same on macOS and Linux, where URLSession cannot), HTTP Digest
  authentication, Wake-on-LAN with the directed broadcast of the device's network, the MAC address of a LAN
  host from the system's ARP table.

- **Eight more Homebridge plugins**, each with the Homebridge plugin's platform name, config.json keys,
  `config.schema.json` and settings page (`Plugins/<Name>/Web`):
  - **Daikin Cloud**: the Onecta Developer Portal OAuth flow (a temporary HTTPS callback server) and the
    mobile-app login, rate limits, the WebSocket push; air conditioners and Altherma with the hot water tank.
  - **Dolphin Pool Cleaner**: the Maytronics sign-in (Cognito, with the e-mail/SMS/app code wizard), the
    robot's AWS IoT shadow over a SigV4-signed WebSocket.
  - **Dyson Pure Cool**: the Dyson account sign-in with its e-mailed code, mDNS discovery, the local MQTT
    protocol for 24 models (purifiers, heaters, humidifiers). Sensor readings are asked for on every poll:
    Link models send none otherwise, a bug the Homebridge plugin has.
  - **eWeLink**: the cloud API and WebSocket, LAN control (mDNS, AES-128-CBC, the UDP listener), every
    accessory type and simulation, 121 device UIIDs.
  - **Govee**: the account and AWS IoT (the account's PKCS#12 certificate), LAN control over UDP, Bluetooth
    on macOS, scenes, DIY effects and music mode, Adaptive Lighting, Eve history.
  - **LG ThinQ**: the ThinQ v1 and v2 APIs with both sign-ins, AWS IoT with a certificate from a CSR made in
    Swift, every appliance type (air conditioners to ovens), the monitor protocols.
  - **UniFi Access**: hubs, readers, intercoms and the UA Gate's gate cycle, door sensors, doorbells, access
    methods, feature options, MQTT, controller discovery.
  - **UniFi Protect**: cameras with live streaming, snapshots and HomeKit Secure Video through the
    livestream API and a timeshift buffer, doorbells, package cameras, chimes, lights, sensors, viewers,
    liveviews as security systems, feature options, MQTT.
- **Cameras** in the HAP library, after HAP-NodeJS's `CameraController`: RTP stream management with SRTP,
  snapshots over `/resource`, microphone and speaker, the doorbell, HomeKit Secure Video (recording
  management, the HomeKit Data Stream server, fragmented MP4 over `dataSend`). **`HomeswiftFFmpeg`** ports the
  FFmpeg library of homebridge-unifi-protect (encoder arguments per hardware accelerator, RTP ports and
  demuxing, live streams and recordings).
- **`AdaptiveLightingController`** after HAP-NodeJS's, automatic and manual, its schedule kept across launches
  through `PluginContext.configureController`.
- **`HomeswiftNetwork`** gains a WebSocket client, an MQTT 3.1.1 client (TCP, TLS with client certificates
  and ALPN, WebSocket), AWS Signature V4, `URLEncoding`, `Backoff`, `UDPSocket`, `TrustOnFirstUse` and
  shared TLS options; **`HomeswiftPlugin`** gains `EveHistory` (fakegato-history's byte layouts),
  `PersistedDictionary`, `TaskBag`, `LatestCallGuard`, `context.jsonFile` and
  `context.removeAccessories(keeping:)`; `HomeswiftNetworkTestSupport` has fake MQTT and WebSocket
  connections for plugin tests.
- **Security controls from plugins**: `Characteristic.isSecurityControl` (`.securityControl()`) puts a
  characteristic that unlocks, opens or disarms (a switch that unlocks a door) under the rules of locks: MCP
  writes it only through `set_security_accessory`, the web UI asks first (locks, doors and alarms too).
- **Confidential values**: `Characteristic.isConfidential`, on by default for Setup Endpoints (SRTP keys),
  Setup Data Stream Transport and Setup Transfer Transport, keeps a value for HomeKit only: MCP, the web UI,
  the accessory cache and the `HAP_DEBUG` trace never show it.
- **`Int(saturating:)`** (and `JSONValue.saturatingIntValue`, `.finite`) for numbers from devices, clouds and
  config files: no trap on NaN, infinity or out-of-range values. The HAP core, the HomeKit Data Stream
  decoder (also capped in depth), Adaptive Lighting and the Eve history no longer trap on hostile numbers.
- The `homeswift` binary embeds an Info.plist on macOS with `NSBluetoothAlwaysUsageDescription`, so the Govee
  plugin's Bluetooth works.
- The Daikin Cloud page's connection test refreshes an expired token first, as the plugin's own calls do.
- The Govee plugin turns Bluetooth off, with a warning naming the app, when macOS holds an app without a
  Bluetooth usage description responsible for homeswift (started from that app's shell); macOS aborted the
  whole bridge at the first Bluetooth call.
- **Govee Bluetooth on Linux**, as noble reached it for the Homebridge plugin: a raw HCI socket on `hci0` (or
  `NOBLE_HCI_DEVICE_ID`) scans for the thermo-hygrometers' advertisements, and commands go over the kernel's
  L2CAP socket on the ATT channel (characteristic discovery, write commands). Devices and readings are matched
  by MAC address there, as upstream; macOS keeps matching by advertised name, since CoreBluetooth hides MACs.
- The Govee plugin imports the Homebridge plugin's kept login (`govee_cache` and `persist/govee.pfx` of
  `homebridgeStoragePath`, else `~/.homebridge`) once, at a first start of the same account, so Govee does not
  email a verification code again.
- The Govee plugin logs `devNotRef` for a sensor whose data cannot be read, `storageWriteErr` when a
  thermo-hygrometer's temperature cannot be saved, and AWS IoT's `error event` when the connection drops, as
  the Homebridge plugin does; it gives the Assistant its background (`assistantBackground`).
- **Camera cards** on the Accessories page: a 16:9 live video with the camera's name, motion, the doorbell's
  last ring and HomeKit Secure Video recording over it, mute, refresh and full screen buttons, and the camera's
  own controls (its light, switches, whether it is on in the Home app) under it. The video plays muted through
  Media Source Extensions (ManagedMediaSource on iOS Safari) only while the card is on screen and the page is
  visible; a camera without a live feed, or a browser that cannot play it, shows a snapshot every 3 seconds.
  The UniFi Protect page shows the same view for the camera whose feature options are open.
- **`HomeswiftPlugin.liveFeed(accessoryID:)`** hands the web UI a camera's live video as a `CameraLiveFeed`
  (the MSE type, the fMP4 initialization segment, the fragments, cancellation); `CameraLiveFeed.mimeType(initSegment:)`
  names the codecs from the avcC, hvcC and esds boxes. UniFi Protect serves it from the livestream API on the
  camera's lowest-resolution channel, sharing the session with HomeKit's streams and recordings.
- **`GET /api/cameras/<id>/snapshot`** and **`/live`** in the web UI, for signed-in users: a JPEG, and a chunked
  `video/mp4` stream (`X-Camera-Mime-Type` carries its codecs) that stops when the browser disconnects, four
  viewers per camera at most. Both refuse while the camera is off in the Home app.
- **Activity on the Status page**: charts of the process's memory and CPU, of how long the bridge takes to answer
  the Home app's reads and writes, and of how long plugins take to reach their devices (average and longest),
  with the Logs page's time range and bridge or accessory menu, a crosshair and tooltip, and a table view. A
  record per minute is kept for 8 days under `metrics/` (`Metrics`, `GET /api/metrics`).
- **Log payloads**: JSON of 160 bytes or more in a log line becomes a marker (`{…} 1.4 KB`) in the terminal and
  the web UI, and the line's details: its **JSON** button on the Logs page shows them formatted, secrets
  masked (`LogDetails`). **Save payloads** on the Logs page writes them to the log on disk as well (off by
  default, kept in `logs/settings.json`). The Assistant's `get_recent_logs` and `search_logs` take
  `details: true`; `search_logs` looks inside payloads and, with `hours`, back through the log on disk.
- **`HAPServer.observeTimings`** and **`PluginHost.observeTimings`**: how long each controller request to
  `/characteristics` and each accessory read or write handler took, with the accessories it was about.
- **MCP: child bridges**: `list_child_bridges`, `get_child_bridge_health` (status, uptime, restarts, plugins
  that did not start), `restart_child_bridge`, `stop_child_bridge` and `start_child_bridge`, and the
  `homeswift://child-bridge/{id}` resource; `PluginHost.stopChildBridge`, `startChildBridge`, `restartChildBridge`.
- **MCP: accessory caches**: `get_cached_accessories` (with what its plugin has not added again, and the files of
  blocks no longer configured), `remove_cached_accessory` and `reset_cached_accessories`, which starts the plugins
  again on empty caches; `PluginHost.cachedAccessories`, `removeCachedAccessory`, `resetCachedAccessories`.
- **MCP: pairings**: `get_pairing_info` (paired or not and how many controllers, per bridge, child bridge and
  external accessory; never the setup code or URI) and `reset_pairings`, which calls `HAPServer.resetPairings`.
- **MCP: `get_accessory_history`**: the Eve history a plugin keeps for an accessory, per characteristic min, max,
  time-weighted average, last value and averaged points (`EveHistory.histories(of:)`, `entries(since:)`).
- **MCP: `search_logs` filters**: `since`/`until` (ISO or `1h`, `2d`; the archive on disk), minimum `level`,
  `plugin`, `caseSensitive`, `context` lines, and a 5-second limit on regular expressions; `pattern` is optional
  when a filter is given.
- **MCP: accessory filters**: `list_accessories` by `type`, `name`, `manufacturer` and `excludeManufacturer`, and
  `set_accessories` with one characteristic on the accessories `ids` or `filter` pick, refused beyond
  `maxTargets` (25). There is no `room` filter: HomeKit keeps the rooms.
- **MCP: `get_system_info`** adds the load average, the process's CPU and memory, and each network interface's
  throughput.
- **MCP: `outputSchema`** on the tools with structured answers (for clients on protocol 2025-06-18), and the
  `scene-builder` prompt, which has the user save the scene in the Home app.
- **MCP sessions**: at most `maxSessions` (32), the least recently used idle one making room, and
  `sessionIdleMinutes` (30); `homebridge-ai-kit`'s environment variables (`HOMEBRIDGE_AI_MCP_MAX_SESSIONS`,
  `…_SESSION_IDLE_MINUTES`, `HOMEBRIDGE_READ_ONLY`, `HOMEBRIDGE_AI_MCP_TOKENS`, `…_ALLOWED_ORIGINS`,
  `HOMEBRIDGE_AI_AUDIT_LOG`) and their `HOMESWIFT_` names override the block.
- **MQTT 5** in `HomeswiftNetwork`'s `MQTTClient` (`protocolVersion: .v5`, 3.1.1 stays the default): properties in
  CONNECT, CONNACK, PUBLISH, SUBSCRIBE and the acknowledgements, reason codes for refused connections,
  subscriptions and publishes (`MQTTError.publishRefused`), the broker's DISCONNECT (`disconnectedByBroker`) and
  its Server Keep Alive.
- **Cipher suites** for `HTTPClient` and `TLSOptions` (`cipherSuites`, an OpenSSL cipher list such as `DEFAULT`).
- **`MDNSQuery`**: one-shot mDNS queries answered by unicast, with the address of each responder (which dns_sd
  does not give).
- Dyson Pure Cool: the CONNECT ladder's MQTT 5 step is tried as in Homebridge.
- Dyson Pure Cool: a device whose mDNS records carry no local IPv4 address is reached at the private address that
  answered for it, as the Homebridge plugin's `referer` fallback.
- Daikin Cloud: `DAIKIN_TLS_CIPHERS`, and the built-in client and the WebSocket offer the `DEFAULT` cipher list as
  the Homebridge plugin does.
- eWeLink: the page's `GET accessories` request (the instance's accessories and their kept values), and the page
  fills its settings in again when the block changed elsewhere (Homebridge's `configChanged`).
- Dyson Pure Cool, Daikin Cloud and eWeLink give the Assistant their Homebridge background
  (`assistantBackground`), with Homeswift's files and the errors the ports log.
- **Contributing plugins:** `CONTRIBUTING.md` (proposing a plugin, what it needs), a plugin proposal issue form and
  a pull request template; `Scripts/new-plugin.swift` creates a plugin that builds and passes its tests and
  registers it, its device state, changes, write handlers and tests typed from the HAP services and
  characteristics given with `--service` (`--list` shows them); the `homeswift-plugin` skill for Claude Code and Codex ports a Homebridge plugin and checks it on a
  throwaway bridge over MCP; `AGENTS.md` for other coding agents.
- **THIRD-PARTY-NOTICES.md**: the copyright and permission notices of the projects Homeswift ports (HJD's UniFi
  plugins and homebridge-plugin-utils under ISC; the Elgato, Govee, eWeLink and Dyson plugins and noble under MIT;
  the LG ThinQ and Daikin Cloud plugins and HAP-NodeJS under Apache-2.0, in `LICENSES/Apache-2.0.txt`),
  with the parts of the repository each one became; every ported plugin's README names its original author.
  The container image (`/usr/share/doc/homeswift`) and the Synology package (`share/doc/homeswift`) carry it, with
  the licence and notice files of the Swift packages compiled in and, in the package, of the bundled Avahi and D-Bus
  libraries.

### Changed

- Dyson Pure Cool climbs the CONNECT ladder only on the refusals the Homebridge plugin does (identifier rejected,
  protocol version, user name or password, not authorized), not on "server unavailable".
- Daikin Cloud's page tells the Assistant the default transport is Homeswift's built-in HTTP client, not "node".
- The Dyson Pure Cool README says how `discoveryTimeout` is read (seconds up to 60, milliseconds above).
- **A container image**, `ghcr.io/mp-consulting/homeswift`, for `linux/amd64` and `linux/arm64`, pushed for each
  release tag: the bridge linked with the Swift runtime, Avahi (its own daemon, or the host's through a
  mounted D-Bus socket), FFmpeg, a `config.json` with the web UI on the first run, the bridge running as
  `PUID:PGID`. `docker-compose.yml` and [docs/synology.md](docs/synology.md) set it up on a Synology NAS
  with Container Manager.
- **A Synology package** (`homeswift-<arch>-<version>.spk`, x86_64 and aarch64, DSM 7.0 or later), Homeswift's
  homebridge-syno-spk: no Docker, a `homeswift` shared folder for the data, the bridge as a systemd unit of
  the package's own user, Homeswift in DSM's main menu, firewall entries for its ports. The install wizard
  creates the web UI's administrator account (a weak password is refused before anything is installed) in
  place of a default login. Over SSH, `sudo homeswift` runs any command on the package's data and adds
  `start`, `stop`, `restart` and `status`. `Synology/build.sh` builds it with Docker, without Synology's
  toolchain: the binary comes from Amazon Linux 2, whose glibc is DSM 7.0's; `.github/workflows/synology.yml`
  attaches both packages to each release.
- **A built-in mDNS responder**, HAP-NodeJS's ciao in Swift: probing, conflict renaming (`Homeswift (2)`),
  announcements, known-answer suppression, legacy unicast answers and goodbyes, on each IPv4 interface with
  its own addresses, under a host name of its own. The bridge falls back to it when dns_sd fails (Avahi not
  running or out of reach, as on a NAS), and uses it with `"advertiser": "ciao"` in the bridge block;
  `"bind"` keeps it to some interfaces, as in Homebridge.
- **`homeswift users`** lists the web UI's accounts, adds one and sets a forgotten password, reading
  passwords from standard input; **`homeswift logs [-n <lines>] [-f]`** prints the log on disk in the
  console's format and follows it.
- **Faster web UI and MCP server.** `JSONValue` writes and parses its JSON itself instead of through
  `JSONEncoder`/`JSONDecoder` (the same bytes, 7–30× faster), redaction skips the expressions a line cannot
  match, the log buffer is a ring and the archive's lines skip the Codable coders, and static files answer 304
  to a reload. `get_recent_logs` went from 89 to 3 ms, `/api/logs` from 17 to 4.5 ms, `/api/accessories` from
  10.7 to 2.9 ms. Adding accessories no longer costs N² (a bridge with 300 took over a minute to start): the
  accessory cache is saved once per burst, and an accessory that replaces one of the same shape is not followed
  by a rehash of the whole database. `Benchmarks/bridge-bench.py` times every endpoint of a whole bridge.

- The Accessories page shows a section per plugin rather than per server (a card's foot still names its
  server), and the Logs page's menu groups the accessories by plugin.
- The Logs page's Warnings and Errors buttons show those levels alone; Warnings no longer shows errors.
- A time range of the log loads several times faster: JSON strings full of escapes decode their plain runs at once
  (`JSONValue`), and the log on disk skips rows outside the range, or that cannot be about the chosen accessory or
  bridge, before parsing them (`LogArchive.lines(mayMatch:)`, `TextSearch.containsAny(_:asciiCaseless:)`). Six hours
  of one accessory went from 25 s to about 1 s on a debug build.
- The web UI shows a spinner, not "Loading…", while a page or a log range loads; the Status page's table groups its
  columns under homeswift, Home app requests and plugin device calls.
- A paused plugin's pill has a colour of its own, and its card's ⋯ button keeps its size beside the paused note.

- The accessory JSON (web UI, MCP) marks what only HomeKit uses as `"internal": true`: a camera's RTP stream,
  recording and data stream services, and the operating mode's snapshot settings. TLV8 and data values are
  null there with their size in `bytes`, and left out of `list_accessories`. The web UI leaves them off its
  cards, whose value cells now wrap, so a camera's stream configurations no longer push the page sideways.

- `Service(optional:)` and `Service(extra:)` with a characteristic the service already has replace it in
  place, so they set a required characteristic's props as HAP-NodeJS's `setProps` does (they used to be
  ignored).
- `OwnerOnlyFile.write` creates its temporary file 0600 from the start: no moment at umask permissions.
- `Redaction.scrubAddresses` also masks e-mail addresses before text reaches a provider.
- Signing in is quick in debug builds too: PBKDF2 runs on CommonCrypto on Apple platforms, and the button
  shows its progress.
- MCP sessions refuse a `__SECRET_…__` handle that is not under a secret's key or not their own, so a model
  cannot move a secret into a field that would show it.
- `get_config` gives secrets as session handles instead of `__REDACTED__`, so a rename keeps them. Every MCP
  client's confirmation now lists what a change would do (from a dry run), and a change that would fail is
  answered without a question. A step's read-only tool calls run at the same time in the chat. The Logs
  page's accessory filter runs on the server, before the line limit.

- **No restart to apply configuration.** `PluginHost.apply(_:)` applies a new config.json in place: a changed
  platform block gets a fresh plugin on the same accessories (aids, iids and pairings kept), a new block
  starts, a removed one leaves HomeKit, child bridges start and stop, the Assistant swaps. Saving from the
  web UI or the MCP tools applies at once; a changed `HomeswiftUI` or MCP block restarts that server inside
  the process, and only the `bridge` block (identity, port, setup code) restarts homeswift, by itself.
- The web UI's Status page: a summary that says whether everything is in the Home app, the numbers that
  matter, a card per bridge or accessory server with its setup code while unpaired, and the machine.
- The Philips Ambilight TV page has what the Homebridge plugin's settings page has: a card per TV with a
  remote; pairing in three steps (find, a box per PIN digit, confirm with the remote keys and automations),
  waking a known TV that does not answer; the inputs editor (drag and drop, hide, rename); an editor with
  General, Remote, Automations, Apps (**Detect from TV**) and Buttons; pairing again; removing a TV.
- The Elgato Key Lights page has the Homebridge plugin's settings: per light, in or out of HomeKit, its name
  and power-on behaviour, a connection test; adding a light by address (its MAC read from the light, or the
  ARP table); disabled lights listed.
- Every page of the web UI: a page head with tools, Home-app-like accessory cards (power in the header,
  readable controls, an input picker and remote for televisions, search), plugin cards with a catalog to
  add from and settings forms with switches, a config editor that checks JSON as you type (⌘S saves), and a
  log with level filters, search and a row per line. The header stays on one line on a phone.
- Plugin pages carry the UI's whole header and a breadcrumb (Plugins › the plugin › what is open on the page).
- A mini remote for televisions, after the Control Center remote (a round pad, round keys, a volume rocker),
  on the Philips TV page and on TV accessories in the Accessories page; keys on the keyboard too.
- The HomeswiftUI block has a settings form; a new port moves the page there.
- Each plugin's settings have a page of their own (`#settings/<platform>/<name>`): the form, a save bar that
  stays in view, a link to the plugin's page, Remove; leaving with unsaved changes asks first.
- **Account** (the user name in the header): change the password. The current one is checked (slowed down
  after mistakes, like a login), and the user's other sessions are signed out.
- **Passwords after the ANSSI** (guide PG-078: R21, R22, R23, R27): at least 12 characters and 85 bits, the
  guide's "moyen à fort" level, checked by the server for the first account and every change
  (`PasswordPolicy`); repeats, runs, common words and the username earn nothing. A gauge shows the guide's
  bands while typing.
- `HOMESWIFT_WEB_ROOT` serves the web pages from a checkout and reloads open pages when a file changes
  (a stylesheet in place), for working on them without a rebuild.
- The Assistant's answers look like Apple Intelligence: a sparkle button, a glow turning around the card while
  it thinks, then the answer typeset from its Markdown (never as HTML) in a card with a rainbow edge, long
  answers folded under "Show more"; an answer survives the page redrawing its card.
- **Explain**: with the Assistant on, plugin pages offer an explanation next to errors, with IP and MAC
  addresses and `.local` names masked before they reach the provider (`Redaction.scrubAddresses`)
  (`POST /api/assistant/explain`; `homeswift.explain` in `plugin.js`).
- `PluginContext.remove(id:)` is async: removing an external accessory stops its server.
- Every accessory a server publishes carries the Protocol Information service; bridges no longer add it themselves.
- Elgato Key Lights: the page lists configured lights that never answered as offline, with why (**Explain**),
  their settings and **Remove**, as the Homebridge plugin's page does.
- Elgato Key Lights: `powerOnTemperature: 0` keeps the light's own power-on colour temperature instead of 7000 K.
- Elgato Key Lights: the page's default brightness starts at 3 %, the light's minimum.
- Elgato Key Lights: `useIP` works as in Homebridge: off, the plugin connects to the light's `.local` host name,
  resolved through the ARP table and then the addresses Bonjour announced; on, to the announced address.
- Elgato Key Lights: **On the network** on the page lists the lights Bonjour announces (the Homebridge
  plugin's **Discover**) and adds one to config.json.
- Elgato Key Lights, Dolphin Pool Cleaner: without an Assistant, the page shows a tip on adding a
  `HomeswiftAiKit` block.
- Elgato Key Lights, Dolphin Pool Cleaner, UniFi Access: an `assistantBackground` after the Homebridge plugins'
  Assistant context, adapted to Homeswift.
- Dolphin Pool Cleaner: the robot's state keeps the legacy `mu_state` and `is_smart` (`muState`, `isSmartMode`).
- UniFi Access: `debugAll` logs the plugin's debug lines at the info level.
- UniFi Access: the Support screen has the Homebridge plugin's other links (about, installation, Discord, a
  support request) and Homeswift's issue tracker.

### Fixed

- MQTT: a broker counts as gone when it leaves a PINGREQ unanswered for an interval, not when nothing came in for two
  intervals, so a keep-alive tick a busy machine runs late no longer drops a healthy connection.
- Metrics: the first memory and CPU sample is taken when recording starts, so the Status page (and
  `MetricsAPITests.servesTheHistory` on a slow CI runner) has a value at once.
- Philips Ambilight TV: the mute and Ambilight state sensors follow a mute or Ambilight switched from HomeKit
  at once, as the Homebridge plugin's do, instead of waiting for a change the TV reports.
- Philips Ambilight TV: source switches only for the inputs shown in the Home app, as the Homebridge plugin
  builds them.
- Philips Ambilight TV: a `pollingInterval` out of 1000 to 60000 falls back to 10000 with a warning, as the
  Homebridge plugin does, instead of leaving the TV out.
- Philips Ambilight TV: standby clears the mute and Ambilight sensors and turns the Ambilight+hue switch off.
- Philips Ambilight TV: Adaptive Lighting on the Ambilight light (`AdaptiveLightingController`, its schedule
  kept across restarts); a schedule changes the colour only while Ambilight shows one.
- Philips Ambilight TV page: **Refresh from TV** in the inputs editor, **Get MAC** on the confirm and edit
  screens (the TV, else the ARP table), and Wake-on-LAN to any MAC address, so a TV being paired can be woken.
- Philips Ambilight TV: pairing errors in the Homebridge plugin's words; a 401 at the grant is a wrong PIN.
- Philips Ambilight TV: the Television service has Current Media State (interrupted), as the Homebridge
  plugin sets it.
- Philips Ambilight TV: `assistantBackground`, the Homebridge plugin's background for the Assistant, for the port.
- UniFi Protect: accessories show Protect's hardware revision (cameras, sensors and the other devices, the
  controller's system information and the liveview security system), as the Homebridge plugin sets it.
- UniFi Protect: with no `playlistAddress`, the M3U playlist listens on IPv6 as well as IPv4 (one dual-stack
  socket, IPv4 alone on hosts without IPv6), as Node's `server.listen(port)` does.
- UniFi Protect: `Debug.Video.HKSV.UseRtsp` works: HomeKit Secure Video's timeshift buffer reads the camera's
  RTSP stream through FFmpeg (`FfmpegLivestreamProcess`, fMP4 without transcoding) instead of the livestream
  API, restarted by the same watchdog; it used to log a warning and change nothing.
- LG ThinQ: `ac_mode` and `ac_swing_mode` are read in any case; the lower-case `both` and `vertical` of the
  Homebridge plugin's documentation were silently ignored.
- LG ThinQ: the settings page has the options of AeroTowers (`air_fast_mode`) and WashTower 2 (the washer's).
- UniFi Protect and LG ThinQ give the Assistant their background (`assistantBackground`): the errors they log,
  their files and the usual fixes, after the Homebridge plugins' `*_AI_CONTEXT`.
- Govee plugs shown as an audio receiver, set-top box or streaming stick are on the bridge, as in Homebridge,
  rather than accessories with a pairing of their own.
- A write the device refuses or never answers reads as a sentence ("Desk Lamp did not answer…", "eWeLink is
  paused: resume it…") in the web UI and to MCP clients, not as `HAPStatusError(…)`.
- Govee: a bridge restart no longer turns Adaptive Lighting off. The light's first colour report after launch was
  compared with an empty cache (0 K) and taken for a colour set elsewhere; it now only fills the cache.
- The Adaptive swatch's ring is no longer cut on its left in a medium light widget.
- The Assistant answered nothing but `HTTP 400` from Claude on a bridge with UniFi Protect or UniFi Access: their
  tools were named after a platform with a space (`UniFi Protect_discover`). A plugin action's tool name now
  keeps letters, digits, `_` and `-` (`UniFi_Protect_discover`).
- On a phone: the chat's field and voice picker are 16px, so Safari no longer zooms into the page, and the
  chat sheet sits on the on-screen keyboard instead of behind it; widget swatches and steps keep their shapes,
  the widgets' menus have a larger target, and All controls rises from the bottom edge.
- A shutter sent to a position from its widget (slid, tapped, its slider or buttons) shows that position until it
  gets there, "Opening…" or "Closing…" meanwhile, instead of jumping back and following each position the device
  reports on its way; stopped on the way, it shows where it stopped.
- A medium switch widget no longer reads "null" under its name: its empty body went to `append()` as `null`.

## [0.3.0] - 2026-10-21

### Added

- **Plugins** (`HomeswiftPlugin`): the `HomeswiftPlugin` protocol and `PluginContext`. `PluginHost` runs the
  plugins of a Homebridge-shaped `config.json` on one bridge, restores each platform's accessories from a
  cache before its plugin starts (aids and iids kept), and runs a block with `_bridge` on its own child
  bridge. `docs/plugins.md` explains how to write one and how to port a Homebridge plugin.
- **`homeswift`**, the bridge: reads `~/.homeswift/config.json` (created on the first run), runs the plugins
  compiled in, prints the setup codes; `-U`, `-D`, `--version` and `homeswift plugins`.
- **Elgato Key Lights** (`Plugins/ElgatoKeyLights`), a port of `@mp-consulting/homebridge-elgato-key-lights`
  with the same configuration: Bonjour discovery and configured lights, power, brightness and colour
  temperature, polling for changes made elsewhere, power-on settings, "No Response" while a light does not
  answer.
- `BonjourBrowser.browse(type:)`: service discovery through dns_sd on macOS and Avahi on Linux, with host,
  port, TXT record and addresses.
- `HAPServer.Options.deviceID` overrides the stored device ID (Homebridge's `username`).
- **The Assistant** (`HomeswiftAI`), a port of `homebridge-ai-kit`'s core: Claude, OpenAI (Responses and
  Chat Completions), Gemini and OpenAI-compatible providers over plain HTTP with retries and streaming,
  Apple's on-device model on macOS 26, secret redaction, prompts, schema-checked JSON with one repair,
  usage and Claude cost tracking. A `HomeswiftAiKit` block in config.json (the keys of homebridge-ai-kit)
  turns it on; plugins get it as `context.assistant`; `homeswift ask`, `explain` and `diagnose` use it from
  the command line, on the on-device model when there is no block. `docs/ai.md`.
- **The MCP server** (`HomeswiftMCP`): Model Context Protocol 2025-06-18 over Streamable HTTP inside the
  bridge, with tools over its accessories (list, get, set, set several with `dryRun`, locks and alarms
  behind a confirmation, identify), plugins, config.json (read with secrets redacted, replace, patch one
  block, backups and restore) and the log (recent, search), resources with subscriptions, prompts and
  completions. Bearer tokens with `read`, `control` and `admin` scopes, confirmations through elicitation
  or `confirmed: true`, an audit log, origin checks, slowed-down bad tokens, idle session expiry.
  `homeswift mcp` is the stdio front for Claude Desktop, Claude Code and Cursor; `--generate-token` and
  `--snippets` set a client up. `docs/mcp.md`.
- `Characteristic.write(_:)` writes a value the way a controller does; `HAPServer.observeChanges(_:)`
  reports every characteristic change; `LogBuffer` keeps the last log lines in memory.
- **The web UI** (`HomeswiftUI`): a `HomeswiftUI` block adds a web interface on port 8581, in the bridge's
  process. Status with pairing codes, accessories with live control (switches, sliders, menus), plugin
  settings as forms built from each plugin's `config.schema.json` (embedded by
  `Scripts/embed-assets.swift`; `HomeswiftPlugin.configurationSchemaJSON`), the raw config.json with
  backups, and the live log. A login created on the first visit with the set-up code the bridge prints
  (PBKDF2 hashes in `ui-users.json`, session cookies, origin and host checks with `allowedHosts`,
  slowed-down failed logins), or `auth: none`. The pages follow the system's light or dark appearance and
  its reduced-motion, reduced-transparency and increased-contrast settings. `docs/ui.md`.
- `get_plugin_config_schema` MCP tool; `list_plugins` says which plugins have a schema.
- Web UI: a **Restart** button (in the banner and on the Status page) that restarts homeswift in place,
  with logins kept in `ui-sessions.json`; the pairing QR code next to the setup code; plugin pages
  (`HomeswiftPlugin.webFiles` and `handleWebRequest`, served at `/plugins/<platform>/`, with
  `/plugin.js` to talk to the instance), the Elgato Key Lights page being the first. `restart_bridge`
  MCP tool.

### Fixed

- The configuration number no longer moves at every launch: the database was hashed with the bridge alone,
  then again for each accessory restored from the cache, so every restart made controllers download the
  accessories again. It is hashed once, when the bridge starts.

### Changed

- MCP: a destructive tool with a client that cannot ask the user needs a one-time code from the bridge's
  log instead of a self-declared `confirmed: true`; `dryRun` skips the question only for tools that honour
  it; `get_config` returns secrets only to an admin token and never the MCP tokens; log tools mask secrets
  and defuse data tags; `search_logs` matches plain text unless an admin asks for a regex. The log tools
  and notifications hide confirmation codes; three wrong codes lock a call until its code expires, and
  ten wrong codes in five minutes lock every call for that long.

- The config tools and the web UI refuse to edit a config.json they cannot read, instead of writing a new
  file over it; the bridge's state directory is created owner-only like every other file it keeps.

- swift-log 1.11 or later.

- JSON responses (the accessory database, reads, writes, events) are written directly instead of through
  `JSONEncoder`: `GET /accessories` for 100 accessories dropped from about 13 ms to 2.5 ms of server time. The
  configuration number may go up once after updating, and the Home app then reloads the accessories.

### Fixed

- Decrypting a large message copied the rest of the buffer after every 1 KB frame, which made it quadratic.
- `HAPServer` tried the configured port and port 0 in the order of a `Set`, so about every other launch the
  bridge listened on a random port instead of the configured one.

## [0.1.0] - 2026-10-21

### Added

- **HAP server over IP** (`HAPServer`): a single accessory, or a bridge with bridged accessories; SwiftNIO
  listener on IPv6 and IPv4; `start`, `stop` and `run`; accessories added and removed while running.
- **Pairing**: pair setup with SRP-6a (3072-bit group, SHA-512), pair verify with X25519 and Ed25519, and the
  pairings endpoint (add, remove, list; admin only, up to 16 controllers, removing the last admin unpairs).
  Failed setup attempts are counted, and a paired accessory refuses new pair setups.
- **Encrypted sessions**: ChaCha20-Poly1305 frames after pair verify; requests other than pairing and identify
  are refused until then.
- **Model**: `Accessory`, `Service`, `Characteristic` and `HAPValue`; the 73 services and 252 characteristics of
  HAP-NodeJS 2.2.2, generated by `Scripts/generate-definitions.js`, with their constants (`HAPConstants`).
- **Characteristics**: reads (with metadata, permissions and types), writes with value checks, events to
  subscribed controllers, timed writes, write responses, multi-status errors, `onRead`, `onWrite` (with
  `changesOnly`), `sendEvent`, and `HAPStatusError` for device failures.
- **Identify** for unpaired accessories and for each bridged accessory.
- **Storage**: device ID, keys, setup code, pairings, port, configuration number and stable aids and iids, in
  `~/.homeswift/<name>.json` (`FileStorage`) or in memory (`MemoryStorage`).
- **Bonjour**: `_hap._tcp` advertising through dns_sd on macOS and Avahi on Linux.
- **Setup code** (shown as the Home app shows it, `XXXX-XXXX`) and the `X-HM://` setup URI.
- `homeswift-demo`: a bridge with a lamp, a switch and a temperature sensor; `--help`; stops cleanly on
  SIGTERM; Homebrew formula `mp-consulting/tap/homeswift` with a `brew services` entry.
- CI on macOS and Linux for every push and pull request.

[Unreleased]: https://github.com/mp-consulting/homeswift/compare/v0.34.1...HEAD
[0.34.1]: https://github.com/mp-consulting/homeswift/compare/v0.34.0...v0.34.1
[0.34.0]: https://github.com/mp-consulting/homeswift/compare/v0.33.0...v0.34.0
[0.33.0]: https://github.com/mp-consulting/homeswift/compare/v0.32.0...v0.33.0
[0.32.0]: https://github.com/mp-consulting/homeswift/compare/v0.31.1...v0.32.0
[0.31.1]: https://github.com/mp-consulting/homeswift/compare/v0.31.0...v0.31.1
[0.31.0]: https://github.com/mp-consulting/homeswift/compare/v0.30.1...v0.31.0
[0.30.1]: https://github.com/mp-consulting/homeswift/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/mp-consulting/homeswift/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/mp-consulting/homeswift/compare/v0.28.1...v0.29.0
[0.28.1]: https://github.com/mp-consulting/homeswift/compare/v0.28.0...v0.28.1
[0.28.0]: https://github.com/mp-consulting/homeswift/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/mp-consulting/homeswift/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/mp-consulting/homeswift/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/mp-consulting/homeswift/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/mp-consulting/homeswift/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/mp-consulting/homeswift/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/mp-consulting/homeswift/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/mp-consulting/homeswift/compare/v0.20.1...v0.21.0
[0.20.1]: https://github.com/mp-consulting/homeswift/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/mp-consulting/homeswift/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/mp-consulting/homeswift/compare/v0.18.1...v0.19.0
[0.18.1]: https://github.com/mp-consulting/homeswift/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/mp-consulting/homeswift/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/mp-consulting/homeswift/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/mp-consulting/homeswift/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/mp-consulting/homeswift/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/mp-consulting/homeswift/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/mp-consulting/homeswift/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/mp-consulting/homeswift/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/mp-consulting/homeswift/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/mp-consulting/homeswift/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/mp-consulting/homeswift/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/mp-consulting/homeswift/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/mp-consulting/homeswift/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/mp-consulting/homeswift/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/mp-consulting/homeswift/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/mp-consulting/homeswift/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/mp-consulting/homeswift/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/mp-consulting/homeswift/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/mp-consulting/homeswift/compare/v0.2.0...v0.3.0
[0.1.0]: https://github.com/mp-consulting/homeswift/releases/tag/v0.1.0
