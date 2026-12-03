# A day's Adaptive Lighting schedule goes round until the home hub renews it

The Home app sends an Adaptive Lighting schedule that covers a day, and a home hub renews it before the day ends.
HAP-NodeJS turns Adaptive Lighting off when a schedule runs out. Homeswift did the same, but a bulb behind a wall switch
shows No Response while its power is off, and an accessory that shows No Response turns away every HomeKit write,
the hub's renewal included. A bedroom lamp switched off at the wall for more than a day lost Adaptive Lighting without
a word, and had to be turned on again in the Home app.

So a schedule whose day runs out goes round again (`AdaptiveLightingController.scheduleNextUpdate`): the same curve,
starting now at the point for this time of day, as the Home app sends it when Adaptive Lighting is turned on again
(`rotated(_:toStartAt:)`, which the web UI's resume uses too). The hub's next schedule replaces it.

## Considered Options

- **End it, as HAP-NodeJS does.** Faithful to the reference, and the light no longer follows a schedule no one renews,
  but every light left without power for a day loses Adaptive Lighting.
- **Let the transition writes through while No Response.** The hub could renew, but the Home app would then see the
  accessory answer while its device does not, and nothing says the hub retries a refused renewal later.

## Consequences

- A curve shorter than a day still ends when it runs out: only one that comes back round (the Home app's) goes round.
- After seven days going round (`daysGoingRound`, `Transition.goingRoundSince`, saved with it) it ends, as it would
  with no home hub left to renew it: a bridge taken out of a home does not follow a schedule for ever. Turning it on
  again (the Home app, the web UI's resume) starts a week of its own.
- A light that comes on after its day ran out, before the next minute's step, gets the white for now at once: the
  dry run that follows a light coming on goes round too.
