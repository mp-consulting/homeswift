# Wingman

The Home app's accessories in Homeswift, through [Homeswift Wingman](https://apps.apple.com/app/homeswift-wingman/id6826948479):
a menu bar app on a Mac, on the Mac App Store, that reads Apple Home with HomeKit (which exists on the Mac only for Mac Catalyst apps) and
serves it over TLS to the bridges paired with it. Homeswift can run anywhere, a Synology or a Linux container
included: it reaches Wingman over the network.

The accessories join the web UI's Accessories page (in Apple Home's rooms, with a house badge, and the **Apple Home icon switch**
to see them alone), scenes, automations and the MCP tools. Matter accessories that Homeswift cannot
reach itself (Hue, IKEA) come too. They are **never published to HomeKit again**: the Home app has them already
(`Accessory.mirroredFrom`, docs/plugins.md). Homeswift's own accessories, which Apple Home lists as well, are left out.

## Pairing

Pairing is done on the web UI's **Add accessories** page (Setup), or by an AI agent through the MCP tools
`discover_devices`, `start_setup` and `continue_setup`; the plugin's page leads there.

1. Add accessories lists the Wingman apps Bonjour finds (`_homeswift-wingman._tcp`). For one Bonjour does not reach
   (another network, a container without multicast), add it to **Wingmen by Address** (`devices`) in the plugin's
   Settings with its `host` (and `port`, when it is not 8619) and a `name`: Add accessories lists it by that address.
2. In Wingman's menu, choose **Pair a Homeswift Bridge**: it shows a 6-digit code for ten minutes. Check that the
   certificate Setup shows starts as the one in Wingman's window (Bridges tab), then type the code.
3. The token and the pinned certificate go in the bridge's vault under the Wingman's id, its address in its Accessory
   Settings, and the plugin reloads with it.

The certificate is pinned from the pairing on; the token is Wingman's to revoke (its Paired Bridges). Pairing trusts
the network for those ten minutes, as a first connection does: the fingerprint check is what guards it.

## Hidden groups

The plugin's page lists **Hidden groups in Apple Home**: the groups of the bridge's home with fewer than two accessories,
counted in Apple Home, which the Home app does not show. An interrupted group creation can leave one; it keeps its name
(a new group of that name is refused, HMErrorDomain 13) and counts towards HomeKit's limit (HMErrorDomain 49). A bin
removes one, **Remove all** removes them all, each confirmed first (`GET empty-groups`, `POST empty-groups/remove`; the
tools `list_empty_groups` and `remove_empty_groups`).

## Settings

```json
{
  "platform": "Wingman",
  "name": "Wingman",
  "homes": ["Home"],
  "refreshMinutes": 10,
  "_accessories": {
    "wm-1": { "host": "192.168.1.20" },
    "7A1C…": { "excluded": true },
    "bridge:Old Hub": { "excluded": true }
  }
}
```

| Plugin Setting | What it does |
|---|---|
| `homes` | Only these homes, by name; all of them without it |
| `refreshMinutes` | How often the whole home is read again, in case a change was missed; value changes, and accessories, rooms or names changed in the Home app, arrive at once |
| `devices` | Wingmen by address, for Add accessories to pair: `host`, `port` and `name`, no `id` |

The plugin's devices, each with its Accessory Settings in `_accessories` and listed under Devices on its Settings page:

- **Wingmen** (Device Kind `wingman`), by Wingman's id: their `host` and `port` (Bonjour moves them); the token and
  the pinned certificate are in the vault.
- **Mirrored accessories** (`mirroredAccessory`), by their Device Id (the accessory is `Wingman:<Device Id>`): the HomeKit
  id it had when Homeswift first saw it (see "Ids"). Excluded, one is not mirrored.
- **Apple Home's bridges** (`bridge`), as `bridge:<name>`: Excluded, none of their accessories is mirrored.
  Homeswift's own bridges are always left out.

A Homebridge-shaped block still loads: `exclude` (accessories by name or HomeKit id), `excludeBridges` (bridges by
name) and a `devices` entry with an `id` (a Wingman paired before Setup; its `token` and `fingerprint` move into the
vault). At the next settings change the bridge moves them into `_accessories` (a name to each accessory of that name the
Wingmen see), leaving what no device answers to.

## How it works

`GET /homes` gives the homes, rooms, accessories, services and characteristics with their ids and HomeKit's ranges;
each accessory becomes `Wingman:<Device Id>` with Homeswift's own types (`ServiceType.known(uuid:)`), so the widgets
and scenes recognise it. `GET /events?since=&wait=25` is a long-poll: a value change reaches Homeswift as HomeKit
pushes it; a `homes` event (an accessory added or removed, a room or name changed, reachability) and events Wingman
no longer keeps (it keeps 500) make the plugin read the homes again. Homeswift's own
accessories are recognised by their serial numbers, so a TV or a camera Homeswift publishes on its own is left out too,
and an entry without a pinned certificate is never sent its token. A write goes to `POST /write` by characteristic id; locks, garage doors and alarms are security controls
(the web UI and the MCP server ask first), and Wingman refuses them unless **Let bridges operate locks and doors** is
on in its settings (off by default). An accessory Apple Home says is not reachable shows No Response until it reports
again or takes a write; it is still written, as the Home app still tries it (`Accessory.isUnreachable`): HomeKit's
reachability lags for Matter devices on a Mac, and HomeKit answers a write the device misses with an error. A Wingman that forgot the bridge shows **Pair again**, which opens Add accessories.

### Ids

HomeKit's ids belong to the Mac, not to the home, and HomeKit can give every accessory a new one at once (a Mac that
moved to another network did). So an accessory keeps its Device Id, the HomeKit id it first had, and with it its
Automations, Groups and Accessory Settings. After each read of the homes, an accessory that went and one that came are
the same accessory when each is the only one of its identity: its Serial Number with its manufacturer and model, else its
home, room, name, manufacturer and model. Two different Serial Numbers are never the same device. One that went can
come back that way for 30 days, and a tie keeps the new id. `accessory-ids.json`, in the plugin's storage directory,
keeps what each Wingman gave; the log says "Apple Home gave an accessory a new id: it keeps its own". The Home Link keeps
Rooms and Zones by name, and Groups by name and members, in the same way
(docs/adr/0014-mirrors-keep-their-device-id.md).

The plugin's MCP tool is `Wingman_list_wingmen`; Setup's `discover_devices` and `start_setup` find and pair a Wingman.

## Rooms, scenes and automations

A Wingman that serves Apple Home's structure (its `/info` lists the `structure` feature; docs/apple-home-design.md)
also gives Homeswift:

- **Rooms, zones and groups** (the Home Link, with a Wingman that has `home-link`): the bridge's Rooms, Zones and Groups
  are those of its home in Apple Home (the one whose accessories include Homeswift's bridge). A room renamed, created
  or removed, an accessory moved, a zone or a group changed on either side is so on the other, by HomeKit id; while
  Wingman is not reachable Homeswift's changes wait for it, and while **Let bridges edit rooms, scenes and automations**
  is off they are refused. Mirrored accessories are known by their Device Id, Homeswift's own by their serial number
  behind Homeswift's bridge (so a hub's light Apple Home also has is never taken for Homeswift's), or among the
  accessories it publishes on their own. When HomeKit has not supplied the bridge's accessory serial numbers yet,
  the Home Link waits for Wingman to read them: changes stay pending and existing groups are kept until the identities
  arrive. If this bridge publishes standalone accessories, an unread serial on another standalone accessory also
  keeps the link waiting: its ownership cannot be determined safely yet. Only that home's accessories are mirrored, unless `homes` names others.
- **Scenes**: Apple Home's scenes join **Scenes from your hubs**, in the room of their accessories when they share one.
  Run them, and from their ⋯ menu rename them, keep their lights as they are (their other actions stay) or delete them.
  A new scene of lights that are all in one Apple Home home can be kept there. Built-in scenes (Good Morning and the
  like) are not renamed or deleted; a scene with an action Wingman cannot show (a shortcut) keeps its actions.
- **Automations**: listed with their triggers, conditions, scenes and actions; turned on or off, renamed, given a new
  time (a time trigger), new scenes or new actions, or deleted. Their conditions and accessory triggers are shown, not
  changed: the Home app edits those.

Each edit needs **Let bridges edit rooms, scenes and automations** on in Wingman's settings (off by default) and the
Mac's user to administer the home; otherwise scenes are only run and nothing else is offered. A change made in the Home
app reaches Homeswift at once (Wingman's `scenes` and `automations` events). An older Wingman gives none of it.

## Dashboard controls

Wingman accessories can join [dashboard groups](../../docs/widgets.md#accessory-groups) with compatible native
accessories. Only controls shared by every member appear; a group does not create another HomeKit accessory.
Use No Response to find unavailable members. Removing a mirrored cached entry does not delete its device from
Apple Home: the next Wingman discovery can bring it back. Exclude it (its Settings) to keep it out of Homeswift.

## Limits

- Apple Adaptive Lighting remains managed in Apple Home. A light's status
  displays the latest colour temperature reported by Wingman, in kelvin, when available. This is a cached reading,
  not confirmation that Adaptive Lighting is active. Manual colour changes may disable Apple's schedule.
- Wingman runs only on Macs registered in its developer's team (HomeKit is not available to Developer ID apps).
- HomeKit cannot read Matter accessories' values (error 74): theirs come from the changes they report, and the value
  last written.

Maintained by @mp-consulting. Tested against a fake Wingman (`Tests/FakeWingman.swift`) and, end to end, against a
stand-in of Wingman's API over TLS and Bonjour. Local signed-build testing is environment-specific; the automated tests do not require an Apple Home account.

### Identify

The accessory menu offers Identify when HomeKit reports support. It invokes HomeKit’s native identify
action through Wingman’s authenticated `/write` route (`characteristic: "Identify"`, `value: true`).
Older Wingman versions use a writable Identify characteristic when available; “Let bridges change accessories” must
be enabled. The physical response depends on the device. No room assignments are changed.
