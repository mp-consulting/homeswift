# Dolphin Pool Cleaner

Maytronics Dolphin pool robots in HomeKit through the MyDolphin Plus cloud: a switch that starts and stops
cleaning in the mode you choose, the water temperature, and the filter bag as a filter indicator. Siri
works with the switch ("Hey Siri, turn on the pool robot").

A port of [`@mp-consulting/homebridge-dolphin-pool-cleaner`](https://github.com/mp-consulting/homebridge-dolphin-pool-cleaner).
A Homebridge configuration loads unchanged, refresh token included; what Homeswift writes is its canonical shape
([Configuration](#configuration)).

Robots that use the **MyDolphin Plus** app and are connected to its cloud: M400, M600, M700, S200 to S400,
E50 to E70, Liberty 300 and 400, Sigma.

## Setting up

Sign in on **Add accessories** in the web UI (Setup, docs/plugins.md), or let an AI agent do it through the MCP
server's `start_setup` and `continue_setup`:

1. Enter your MyDolphin Plus email. Cognito sends a verification code (by email, SMS or an authenticator app,
   whichever your account uses).
2. Enter the code. Setup keeps your email and a **refresh token** (never your password) in the bridge's vault,
   takes a Homebridge block's `email`, `password` and `refreshToken` out of config.json, and the plugin starts with
   the account's robots.

With the web UI on, the Plugins page has an **Open** button for this plugin. While the account is not signed in,
its page leads to Setup. Afterwards it lists the account's robots with their live state (cleaning or idle,
filter, time left, faults), Excluded ones included; a robot's card opens its settings on the plugin's **Settings**
page (`/plugins/<slug>/settings?accessory=DolphinPoolCleaner:<serial number>`): its Name, default cleaning mode,
whether the temperature sensor and the filter indicator appear, and Excluded. The polling interval is the plugin's
own setting there. The page itself writes no settings. **Sign in again** opens Setup, for instance after "Refresh
token expired" in the log. With the Assistant on, **Explain** sits next to errors; it never receives the email
address, codes, tokens or serial numbers.

## Configuration

What Homeswift writes (docs/adr/0001-canonical-accessory-settings.md): the plugin's settings in the block, each
robot's in `_accessories` by its serial number (its Device Id), the account in the vault.

```json
{
  "platforms": [
    {
      "platform": "DolphinPoolCleaner",
      "name": "Dolphin Pool Cleaner",
      "pollingInterval": 60,
      "_accessories": {
        "ABC123XYZ": { "name": "Pool Robot", "cleaningMode": "all", "enableTemperature": true, "enableFilterStatus": true }
      }
    }
  ]
}
```

| Plugin Setting | Default | What it does |
|---|---|---|
| `iotRegion` | `eu-west-1` | AWS IoT region of the robot (production robots are all in eu-west-1) |
| `pollingInterval` | `60` | Seconds between status polls, 30 at least (the schema allows up to 600) |

Each robot's Accessory Settings (the schema's `accessorySchema`; every robot is of the Device Kind `robot`), besides its
Name and Excluded:

| Accessory Setting | Default | What it does |
|---|---|---|
| `cleaningMode` | `all` | The mode a start from HomeKit uses (`regular` is an alias of `all`) |
| `enableTemperature` | `true` | The water temperature sensor |
| `enableFilterStatus` | `true` | The filter maintenance indicator |

An Excluded robot is not polled and not an accessory; the page still lists it. The account needs a refresh token
(Setup's in the vault, else the block's `refreshToken`) or a block's `email` and `password`; without them the plugin
logs it and waits for Setup. The MyDolphin app signs in with an emailed code and gives the accounts it creates a
random password, so a block's `password` works only for an account that still has one of its own: otherwise add the
robot from Add accessories.

A Homebridge block still loads: its `email`, `password` and `refreshToken`, and its `devices` list (by
`serialNumber`, with `name`, `cleaningMode`, `enableTemperature`, `enableFilterStatus`; `deviceType` and
`robotImageUrl` were the wizard's, for display), read where `_accessories` says nothing. The first settings write
(the Settings page, `update_settings`, Setup) moves `devices` into `_accessories` (`name` as the Name) and drops it,
and moves the account's keys into the vault, where Setup's refresh token, when there is one, stays.

Cleaning modes: `all` (all surfaces), `short` (fast), `floor`, `wall`, `water` (waterline), `ultra`, `cove`,
`spot`, and on robots that have them `tictac`, `pickup`, `custom`, `stairs`. The mode is sent only when the
robot does not already have it queued.

## In the Home app

| Service | What it shows |
|---|---|
| Switch | On while the robot cleans; on starts a cycle in the configured mode, off stops it |
| Temperature Sensor | The pool water, on models with a sensor, while the robot is in the water; the last reading is kept |
| Filter Maintenance | "Change filter" when the filter bag is over 80 % full |

As in the Homebridge plugin, the device catalog lists no model with a temperature sensor (not all M400/M600
have one), so the sensor does not appear today. A switch change shows at once; for 15 seconds after a
command, switch updates from the robot are ignored while it updates its shadow, and temperature and filter
updates still come through. A command the cloud does not accept puts the switch back.

## How it works

1. **Sign-in**: AWS Cognito (user pool client of the app, region us-west-2) as JSON over HTTPS with
   `X-Amz-Target`: `REFRESH_TOKEN_AUTH` with the stored token, else `USER_PASSWORD_AUTH`; Setup uses
   `CUSTOM_AUTH` and `RespondToAuthChallenge`. No SRP: the app client allows these flows.
2. **Robot and credentials**: MyDolphin's `authenticate-user` returns the serial number, name and connection
   type; `getToken` (with the robot's `sernum`) returns temporary AWS credentials, renewed an hour before they expire.
3. **State and commands**: MQTT over a SigV4-presigned WebSocket to AWS IoT (client id `<serial[0..8]>_App_Token`),
   the robot's thing shadow: `shadow/get` to read it, `shadow/update` with a desired `systemState.pwsState`
   (`on`/`off`) or `cleaningMode.mode` to command it. Shadows the robot pushes update HomeKit at once; a poll
   runs only when nothing arrived for a whole interval.

The MyDolphin AWS account is shared by every user and throttles shadow requests (429): requests are spaced a
second apart, retried with backoff (three times for a poll, twice for a command), and throttling is logged at
most every ten minutes. Responses are matched to requests by `clientToken`, so the phone app's traffic on the
same robot is ignored. Discovery retries with backoff (30 s doubling to 10 min) when the cloud is unreachable
at startup, but not when the credentials are rejected. Sign-in and the MQTT connection are shared by
concurrent callers, since AWS IoT drops a connection when another opens with the same client id.

The accessory id is `DolphinPoolCleaner:<serial number>`. The plugin's own files, in its storage directory, are
`last-temperatures.json` and the robots' pictures (`robot-image-<serial>.json`), which the page shows because
the UI's pages load images from their own origin only.

## Differences from the Homebridge plugin

- A command the cloud refuses fails the HomeKit write (the Home app shows it) instead of being accepted and
  flipped back.
- Signing in is Setup's, not the page's: the Cognito session stays on the server and the refresh token goes in
  the vault, not in `config.json`; the browser sees neither.
- The page lists the account's robots, not only the block's, and their cards show their live state. It writes
  no settings: a robot's card opens its settings on the Settings page, which the bridge keeps in `_accessories`.
- The `/ai/*` Assistant routes are the runtime's (`HomeswiftAiKit`), not the plugin's.
- MQTT, the WebSocket and SigV4 presigning are HomeswiftNetwork's (`MQTTClient`, `AWSSignatureV4`), shared with
  other plugins; `ShadowClient` uses them directly. A dropped connection is retried every 5 seconds, 5 times, as
  mqtt.js was configured, then the next request opens a new one.
- Redirects are followed as `fetch` follows them (MyDolphin answers the sign-in with a 307 at times):
  `HomeswiftNetwork`'s `HTTPClient` does not follow them, so the plugin does.
- Stopping the plugin during the sign-in (a configuration change restarts it) leaves no MQTT connection
  behind to fight the next instance for the client id: a sign-in in progress ends without connecting.
- A `pollingInterval` above 2147483 seconds (Node's longest timer, about 24.8 days) is that maximum; in
  Homebridge the timer then fires every millisecond.
- The Assistant (the web UI's chat, MCP clients) can read the robots and their state (`list_robots`), and their
  settings with `get_settings` and `update_settings`. Signing in is Setup's (`start_setup` for an AI agent).
