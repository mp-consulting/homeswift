// Accessory widgets, for the Accessories page and plugin pages: each accessory drawn by the widget of its kind,
// chosen from its primary service (an air conditioner's gauge and modes, a light's brightness and colours, a
// shutter's tile, a gate held to open), all built from the same few controls. The services an accessory links
// to its main one become the widget's facets (chips, readouts, meters), and what no widget shows stays
// reachable under More, as rows. On the wall a widget is a fixed box: small (a compact row), medium
// (one column, two rows), large (two columns, fitted to its main controls), or extra large (two columns, fitted to its controls); its ⋯ menu opens every control in a sheet. Loaded after common.js,
// remote.js and camera.js.
//
//   HomeswiftWidgets.card(accessory, { size, actions })   an accessory of /api/accessories at a size
//   HomeswiftWidgets.open(accessory, { actions })         every control of it, in a sheet
//   HomeswiftWidgets.kindOf(accessory)                    { kind, size }: its kind of widget and that kind's size
//   HomeswiftWidgets.event(event)                         an "accessory" event of /api/events, for the cards shown
//   HomeswiftWidgets.listen()                             a plugin page's own event stream, for its cards
(() => {
  "use strict";

  const { el, menuButton, api } = HomeswiftCommon;
  const { t, tn } = HomeswiftI18n;

  // ---- Values -------------------------------------------------------------------------------------------

  const enumLabels = {
    "Lock Target State": [t("Unsecured"), t("Secured")], "Lock Current State": [t("Unsecured"), t("Secured"), t("Jammed"), t("Unknown")],
    "Target Door State": [t("Open"), t("Closed")], "Current Door State": [t("Open"), t("Closed"), t("Opening"), t("Closing"), t("Stopped")],
    "Security System Target State": [t("Home [alarm]"), t("Away"), t("Night"), t("Off [alarm]")], "Security System Current State": [t("Home [alarm]"), t("Away"), t("Night"), t("Off [alarm]"), t("Alarm")],
    "Active": [t("Inactive"), t("Active")], "Target Heating Cooling State": [t("Off"), t("Heat"), t("Cool"), t("Auto")], "Current Heating Cooling State": [t("Off"), t("Heating"), t("Cooling")],
    "Target Heater-Cooler State": [t("Auto"), t("Heat"), t("Cool")], "Current Heater-Cooler State": [t("Inactive"), t("Idle"), t("Heating"), t("Cooling")],
    "Target Fan State": [t("Manual"), t("Auto")], "Current Fan State": [t("Inactive"), t("Idle"), t("Blowing")], "Rotation Direction": [t("Clockwise"), t("Counter-clockwise")],
    "Swing Mode": [t("Disabled"), t("Enabled")], "Programmable Switch Event": [t("Single press"), t("Double press"), t("Long press")],
    "Contact Sensor State": [t("Closed"), t("Open")], "Temperature Display Units": ["Celsius", "Fahrenheit"],
    "Air Quality": [t("Unknown"), t("Excellent"), t("Good"), t("Fair"), t("Inferior"), t("Poor")], "Charging State": [t("Not charging"), t("Charging"), t("Not chargeable")],
    "Status Low Battery": [t("Normal"), t("Low")], "Leak Detected": [t("Dry"), t("Leak")], "Smoke Detected": [t("Clear [smoke]"), t("Smoke")], "Carbon Monoxide Detected": [t("Normal"), t("Abnormal")],
    "Carbon Dioxide Detected": [t("Normal"), t("Abnormal")], "Target Air Purifier State": [t("Manual"), t("Auto")], "Current Air Purifier State": [t("Inactive"), t("Idle"), t("Purifying")],
    "Motion Detected": [t("No motion"), t("Motion")], "Occupancy Detected": [t("Not occupied"), t("Occupied")], "Mute": [t("Off [setting]"), t("On [setting]")],
    "Position State": [t("Closing"), t("Opening"), t("Stopped")], "Filter Change Indication": [t("OK"), t("Replace [filter]")], "In Use": [t("Not in use"), t("In use")],
    "Lock Physical Controls": [t("Unlocked"), t("Locked")], "Valve Type": [t("Valve"), t("Irrigation"), t("Shower head"), t("Faucet")],
    "Status Tampered": [t("Not tampered"), t("Tampered")], "Status Fault": [t("No fault"), t("Fault")],
  };
  // What HomeKit needs to describe an accessory rather than a state a person reads or changes: kept off the page.
  const plumbing = new Set([
    "Name", "Configured Name", "Identifier", "Is Configured", "Current Visibility State", "Target Visibility State", "Input Source Type",
    "Input Device Type", "Sleep Discovery Mode", "Display Order", "Closed Captions", "Picture Mode", "Power Mode Selection",
    "Volume Control Type", "Current Media State", "Target Media State", "Version",
    // Adaptive Lighting's bookkeeping.
    "Characteristic Value Active Transition Count", "Characteristic Value Transition Control", "Supported Characteristic Value Transition Configuration",
  ]);
  // Inputs are chosen with the Input picker; the protocol version is HomeKit's business.
  const quietServices = new Set(["InputSource", "ProtocolInformation"]);
  // On and off as 1 and 0.
  const numericSwitches = new Set(["HomeKit Camera Active"]);
  const rowLabels = {
    "Active Identifier": t("Input"), "Remote Key": t("Remote"), "Volume Selector": t("Volume"),
    "HomeKit Camera Active": t("On in the Home app"), "Camera Operating Mode Indicator": t("Status light"),
    // One vocabulary for a contact sensor: its tile, its sheet and its history all say Open or Closed.
    "Contact Sensor State": t("Open or closed"),
  };

  const serviceKey = (service) => service.subtype || service.type;
  /// The writes the page made to each characteristic: a refused write puts its value back only when it is the latest.
  const writeCounts = new WeakMap();
  /// "Color Temperature" reads "Color temperature".
  const sentence = (type) => type.charAt(0) + type.slice(1).toLowerCase();
  /// A characteristic's name from HomeKit's definitions as a row reads it: translated when the catalog knows it,
  /// else in sentence case.
  const typeName = (type) => { const translated = HomeswiftI18n.message(type); return translated !== type ? translated : sentence(type); };
  /// A number as the page's language writes it: "21,5" in French.
  const decimal = (1.5).toLocaleString(HomeswiftI18n.numberLocale).charAt(1);
  const num = (value) => typeof value === "number" ? String(value).replace(".", decimal) : value;
  /// The text for an enumerated value, or the value itself.
  function labelFor(type, value) {
    const labels = enumLabels[type];
    // Motion Detected and the like are booleans whose labels are listed for 0 and 1.
    const index = typeof value === "boolean" ? Number(value) : value;
    return labels && labels[index] !== undefined ? labels[index] : String(value);
  }
  const units = { percentage: " %", lux: " lx", seconds: " s", arcdegrees: "°" };
  // Temperatures in the unit the user chose (Appearance); HomeKit's values stay in °C.
  const unit = (characteristic) => characteristic.unit === "celsius" ? ` ${HomeswiftCommon.temperature(0).unit}` : units[characteristic.unit] || "";
  /// A value with its characteristic's unit, a temperature converted to the user's unit.
  const withUnit = (value, characteristic) =>
    characteristic.unit === "celsius" && typeof value === "number" ? HomeswiftCommon.formatTemperature(value) : `${num(value)}${unit(characteristic)}`;
  function formatValue(characteristic) {
    if (characteristic.format === "bool") return characteristic.value ? t("On [setting]") : t("Off [setting]");
    if (characteristic.value === null || characteristic.value === undefined) return "";
    return withUnit(characteristic.value, characteristic);
  }
  const canWrite = (characteristic) => !!characteristic && characteristic.permissions.includes("pw");
  const canRead = (characteristic) => !!characteristic && characteristic.permissions.includes("pr");
  const isOn = (characteristic) => characteristic?.value === true || characteristic?.value === 1;
  const numberOf = (characteristic, fallback = 0) => typeof characteristic?.value === "number" ? characteristic.value : fallback;
  /// On and off in the characteristic's own format: a bool, or 1 and 0 (Active).
  const onValue = (characteristic, on) => characteristic.format === "bool" ? on : on ? 1 : 0;
  /// The positions of a range when there are only a few (a fan's speeds in steps of 20), else Infinity.
  function positions(characteristic) {
    const { minValue: min, maxValue: max, minStep: step } = characteristic;
    return min === undefined || max === undefined || !step ? Infinity : Math.round((max - min) / step);
  }
  /// A temperature (HomeKit's °C) in the user's unit, as the dials show it: "21.5°".
  const degrees = (celsius) => { const { value } = HomeswiftCommon.temperature(celsius); return `${Number.isInteger(value) ? value : value.toFixed(1).replace(".", decimal)}°`; };
  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.round(seconds % 60))).padStart(2, "0")}`;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  /// A value on its control's grid: `min` plus whole steps, within the bounds.
  const snap = (value, min, max, step) => clamp(min + Math.round((value - min) / step) * step, min, max);
  /// Whether an accessory answers: its device responds and its plugin is not paused (the Accessories page's Online;
  /// No Response is the rest).
  const answers = (accessory) => !accessory.unavailable && !accessory.paused;
  /// A colour temperature in mireds (what HomeKit sends) in kelvin, to the nearest 50.
  const kelvin = (mireds) => Math.round(1e6 / mireds / 50) * 50;
  /// White light's hue and saturation by kelvin, about a black body's: amber when warm, neutral near 6200 K (a little
  /// cooler than daylight's, so that everyday whites keep their warmth on a tile), blue when cool. The hue turns from warm
  /// to cool only where the colour has none, so no green shows between them.
  const kelvinHues = [[1800, 24, 100], [2200, 28, 100], [2700, 32, 95], [3500, 34, 80], [4500, 36, 55], [5500, 38, 25], [6200, 38, 0], [6800, 214, 22], [8000, 218, 50]];
  /// The colour of white light at `k` kelvin and `lightness`, for a tile, a white track and the held picker.
  function whiteColor(k, lightness = 70) {
    const upper = kelvinHues.findIndex(([at]) => at >= k);
    if (upper <= 0) { const [, h, s] = kelvinHues.at(upper === 0 ? 0 : -1); return `hsl(${h} ${s}% ${lightness}%)`; }
    const [a, h1, s1] = kelvinHues[upper - 1], [b, h2, s2] = kelvinHues[upper], share = (k - a) / (b - a);
    const h = s1 === 0 ? h2 : s2 === 0 ? h1 : h1 + (h2 - h1) * share;
    return `hsl(${Math.round(h)} ${Math.round(s1 + (s2 - s1) * share)}% ${lightness}%)`;
  }
  /// The whites from `low` to `high` kelvin as a gradient, warm to cool (from the left, or from the bottom when `vertical`), with the table's own stops
  /// between them: a light's white slider, a group's, a settings form's, and the held picker's disc and bar.
  /// How light a white is drawn on a track (and the picker's marker on one).
  const TRACK_LIGHTNESS = 82;
  function whiteTrack(low, high, { vertical = false } = {}) {
    const stops = [low, ...kelvinHues.map(([at]) => at).filter((at) => at > low && at < high), high];
    // A track of one temperature (a group whose lights share a single one) is that white throughout.
    const span = high - low || 1;
    return `linear-gradient(${vertical ? "0deg" : "90deg"}, ${stops.map((k) => `${whiteColor(k, TRACK_LIGHTNESS)} ${((k - low) / span * 100).toFixed(1)}%`).join(", ")})`;
  }

  function describeModel(accessory) {
    const manufacturer = accessory.manufacturer || "";
    const model = accessory.model || "";
    return model.toLowerCase().startsWith(manufacturer.toLowerCase()) ? model : `${manufacturer} ${model}`.trim();
  }

  /// A service's name inside its accessory's card: "Living Room TV HDMI 1" reads "HDMI 1" in the Living Room TV's
  /// card; a service named like its accessory reads as its subtype ("climateControl:indoor_silent_mode" is "Indoor
  /// silent mode"), else as its type.
  function shortName(accessory, service) {
    const name = service.name;
    if (name && name !== accessory.name) return name.startsWith(`${accessory.name} `) ? name.slice(accessory.name.length + 1) : name;
    const words = (text) => text.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
    if (service.subtype) {
      const parts = service.subtype.split(/[.:/]/).filter((part) => part && !/^[0-9a-f]{12,}$/i.test(part));
      const last = parts[parts.length - 1];
      if (last) return sentence(words(last));
    }
    return serviceName(words(service.type));
  }
  /// A service type from HomeKit's definitions ("Temperature Sensor"), translated when the catalog knows it.
  const serviceName = (text) => HomeswiftI18n.message(text);

  /// An accessory's values as a person reads them, service by service (its name in the card): each characteristic named
  /// and worded as the rows under All controls ("Active", "No motion", "21,5 °C"; a 0 or 1 switch as Off or On), with a
  /// tooltip saying which service holds it, its raw HomeKit value and whether it can be changed. Services alike (a
  /// camera's ten streams) make one group with their count. What only HomeKit needs is left out.
  /// A service type's title: a camera's by what it does, else the type's words ("TemperatureSensor" reads "Temperature Sensor").
  const cameraServiceNames = { CameraRTPStreamManagement: t("Video stream"), CameraRecordingManagement: t("Recording"), CameraOperatingMode: t("Camera"),
    Microphone: t("Microphone"), Speaker: t("Speaker") };
  const serviceTitle = (type) => cameraServiceNames[type] ?? serviceName(type.replace(/([a-z])([A-Z])/g, "$1 $2"));
  function valueSections(accessory) {
    const word = (one) => enumLabels[one.type] ? labelFor(one.type, one.value)
      : one.format !== "float" && (one.minValue === 0 && one.maxValue === 1 || String(one.validValues) === "0,1") ? (one.value ? t("On [setting]") : t("Off [setting]")) : formatValue(one);
    const sections = [];
    for (const service of accessory.services ?? []) {
      if (quietServices.has(service.type) || service.type === "AccessoryInformation") continue;
      const named = shortName(accessory, service);
      // A camera's services by what they do; streams and the like, told apart by a number alone, after their type.
      const name = cameraServiceNames[service.type] || /^\d+$/.test(named) ? serviceTitle(service.type) : named;
      const rows = (service.characteristics ?? [])
        .filter((one) => !plumbing.has(one.type) && one.value !== null && one.value !== undefined && typeof one.value !== "object")
        .map((one) => [rowLabels[one.type] ?? typeName(one.type), word(one),
          `${t("{service} · HomeKit {characteristic}: {value}", { service: name, characteristic: one.type, value: String(one.value) })} · ${canWrite(one) ? t("Can be changed") : t("Read only")}`]);
      if (!rows.length) continue;
      const same = sections.find((section) => section.name === name && JSON.stringify(section.rows) === JSON.stringify(rows));
      if (same) same.count += 1; else sections.push({ name, rows, count: 1 });
    }
    return sections.map(({ name, rows, count }) => ({ name: count > 1 ? `${name} ×${count}` : name, rows }));
  }

  // ---- An accessory on the page: its values, writes and painters --------------------------------------

  const cards = new Set();

  function context(accessory, options = {}) {
    const services = accessory.services.filter((service) => !service.internal);
    const ctx = {
      accessory, services, options,
      used: new Set(),       // the characteristics a widget shows; the rest go under More
      painters: [],
      born: Date.now(), node: null,
    };
    ctx.find = (type) => services.find((service) => service.type === type);
    ctx.all = (type) => services.filter((service) => service.type === type);
    ctx.char = (service, type) => service?.characteristics.find((characteristic) => characteristic.type === type);
    /// Marks characteristics as shown; answers the first.
    ctx.use = (...characteristics) => { for (const c of characteristics) if (c) ctx.used.add(c); return characteristics[0]; };
    ctx.take = (service, type) => ctx.use(ctx.char(service, type));
    ctx.useAll = (service) => service.characteristics.forEach((c) => ctx.used.add(c));
    /// Runs `paint` now and after every change of a value of this accessory.
    ctx.watch = (paint) => { ctx.painters.push(paint); paint(); };
    ctx.paint = () => { for (const paint of ctx.painters) paint(); };
    /// Writes at once on the page (the controls and the status follow), then to the device; a refusal puts the
    /// value back and says why in the status line. A security control (a lock, a door, an alarm, what a plugin
    /// marked) asks first unless the control was held to confirm (`held`).
    ctx.write = async (service, characteristic, value, { held = false } = {}) => {
      // A paused plugin's accessory answers nothing: say so rather than ask.
      if (accessory.paused) {
        ctx.flash(accessory.platformName ? t("{plugin} is paused: resume it to control {name}", { plugin: accessory.platformName, name: accessory.name })
          : t("Its plugin is paused: resume it to control {name}", { name: accessory.name }));
        return;
      }
      const turnsOffOutput = isStation(ctx) && ["Outlet", "Switch"].includes(service.type)
        && characteristic.type === "On" && (value === false || value === 0);
      if (turnsOffOutput && !held) {
        if (!await HomeswiftCommon.confirmDialog(t("Turn off {output} on {name}? Connected devices will lose power.", {
          output: shortName(accessory, service), name: accessory.name,
        }), { title: t("Turn off {output}?", { output: shortName(accessory, service) }), confirmLabel: t("Turn off"), confirmIcon: "power", danger: true })) { ctx.paint(); return; }
      } else if (characteristic.security && !held) {
        const label = characteristic.format === "bool" ? (value ? t("On") : t("Off")) : labelFor(characteristic.type, value);
        if (!await HomeswiftCommon.confirmDialog(t("Set {setting} of {name} to {value}?", { setting: typeName(characteristic.type).toLowerCase(), name: accessory.name, value: label }), { title: t("Change {name}?", { name: accessory.name }), confirmLabel: t("Set it"), confirmIcon: "lock" })) { ctx.paint(); return; }
      }
      const before = characteristic.value;
      const write = (writeCounts.get(characteristic) || 0) + 1;
      writeCounts.set(characteristic, write);
      characteristic.value = value;
      ctx.paint();
      try {
        await put(service, characteristic, value);
      } catch (e) {
        if (e.message === "signed out") return;
        // Put back only what this write set: not when a later write (even of the same value) or the device's own
        // report has changed it since.
        if (writeCounts.get(characteristic) === write && characteristic.value === value) characteristic.value = before;
        ctx.paint();
        ctx.flash(e.message);
      }
    };
    /// A write with no value to keep (a remote's key): its failure is the caller's to show.
    ctx.send = (service, characteristic, value) => put(service, characteristic, value);
    ctx.setAdaptive = (service, on) => options.group?.setAdaptive
      ? options.group.setAdaptive(on)
      : api(`/api/accessories/${encodeURIComponent(accessory.id)}/adaptive-lighting`, { method: "PUT", body: { service: serviceKey(service), on } });
    // A group's merged accessory (groups.js) writes to each of its members instead.
    const put = options.group ? (service, characteristic, value) => options.group.write(service, characteristic, value)
      : (service, characteristic, value) => api(`/api/accessories/${encodeURIComponent(accessory.id)}`, {
        method: "PUT", body: { service: serviceKey(service), characteristic: characteristic.type, value } });
    ctx.flashing = null;
    ctx.flash = (text) => {
      clearTimeout(ctx.flashTimer);
      ctx.flashing = text;
      ctx.paint();
      ctx.flashTimer = setTimeout(() => { ctx.flashing = null; ctx.paint(); }, 5000);
    };
    // A group repaints its cards when a member changes.
    options.group?.attach(ctx);
    return ctx;
  }

  /// Lets go of the cards no longer on the page (the view changed, the wall was drawn again); a new one may not be
  /// attached yet. Run as cards are made too, so a quiet home, with no events, does not keep every wall drawn.
  let swept = 0;
  function sweep(now = Date.now()) {
    swept = now;
    for (const ctx of cards) if (!ctx.node?.isConnected && now - ctx.born > 2000) cards.delete(ctx);
  }

  /// An accessory event from the page's event stream: the new value, painted on the cards of that accessory.
  function event({ id, service, subtype, characteristic, value, unavailable }) {
    if (Date.now() - swept > 1000) sweep();
    for (const ctx of cards) {
      if (!ctx.node?.isConnected) continue;
      if (ctx.accessory.id !== id) continue;
      // The device answers again, or stopped: No Response follows. A paused plugin says so with `paused`.
      if (unavailable !== undefined && !ctx.accessory.paused && Boolean(ctx.accessory.unavailable) !== unavailable) {
        ctx.accessory.unavailable = unavailable;
        ctx.paint();
      }
      const key = subtype || service;
      const owner = ctx.accessory.services.find((s) => (!key || serviceKey(s) === key) && s.characteristics.some((c) => c.type === characteristic));
      const target = owner && owner.characteristics.find((c) => c.type === characteristic);
      if (!target) continue;
      target.value = value;
      // Counted, for what repeats its value: a remote's button pressed twice the same way.
      target.events = (target.events ?? 0) + 1;
      ctx.paint();
    }
  }

  // Keep characteristic objects: controls capture them when the card is built.
  function reconcileAccessory(accessory, latest) {
    accessory.unavailable = !latest || Boolean(latest.unavailable);
    if (!latest) return;
    accessory.paused = Boolean(latest.paused);
    accessory.supportsIdentify = Boolean(latest.supportsIdentify);
    for (const service of accessory.services) {
      const fresh = latest.services.find(s => serviceKey(s) === serviceKey(service));
      if (!fresh) continue;
      service.adaptiveLighting = fresh.adaptiveLighting;
      for (const characteristic of service.characteristics) {
        const value = fresh.characteristics.find(c => c.type === characteristic.type);
        if (value) characteristic.value = value.value;
      }
    }
  }

  function snapshot(accessories) {
    sweep();
    const byID = new Map(accessories.map(a => [a.id, a]));
    for (const ctx of cards) {
      // A group's merged accessory is not on the bridge: groups.js follows its members.
      if (!ctx.node?.isConnected || ctx.options?.group) continue;
      reconcileAccessory(ctx.accessory, byID.get(ctx.accessory.id));
      ctx.paint();
    }
  }

  /// For a plugin page: the bridge's events, so the cards it shows follow the devices.
  let stream = null;
  function listen() {
    if (stream) return;
    stream = new EventSource("/api/events");
    stream.addEventListener("accessory", (message) => {
      const data = JSON.parse(message.data);
      window.HomeswiftCamera?.event(data);
      event(data);
    });
  }

  // ---- Controls -----------------------------------------------------------------------------------------
  // Each answers its node and set(), which shows a value without calling back; a control being changed by
  // the pointer keeps what the pointer says until it is let go.

  function toggle(label, onChange) {
    const input = el("input", { type: "checkbox", "aria-label": label });
    input.addEventListener("change", () => onChange(input.checked));
    return { node: el("label", { class: "switch" }, input, el("span")), set: (on) => { input.checked = on; } };
  }

  /// Two to four choices side by side, a thumb sliding to the one chosen; the arrow keys move it.
  function segmented(options, label, onChange) {
    const thumb = el("span", { class: "seg-thumb", "aria-hidden": "true" });
    const node = el("div", { class: "seg", role: "radiogroup", "aria-label": label }, thumb);
    node.style.setProperty("--n", options.length);
    const buttons = options.map((option, index) => {
      const button = el("button", { type: "button", role: "radio", text: option.label, onclick: () => choose(index) });
      button.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (index + step + options.length) % options.length;
        choose(next);
        buttons[next].focus();
      });
      return button;
    });
    node.append(...buttons);
    let current = -1;
    function show(index) {
      current = index;
      node.classList.toggle("unset", index < 0);
      node.style.setProperty("--i", Math.max(0, index));
      buttons.forEach((button, i) => { button.setAttribute("aria-checked", String(i === index)); button.tabIndex = i === Math.max(0, index) ? 0 : -1; });
    }
    function choose(index) { if (index === current) return; show(index); onChange(options[index].value); }
    show(-1);
    return { node, set: (value) => show(options.findIndex((option) => option.value === value)) };
  }

  /// A level: a pill whose fill (or, with `gradient`, a mark on the gradient) follows the pointer one to one;
  /// `onCommit` runs when it is let go, and after a pause in the arrow keys. `vertical`: a tall one, filled from
  /// the bottom, as the Home app's brightness.
  function level({ label, min, max, step = 1, format, gradient, fill, thin = false, showLabel = true, vertical = false, handle = false }, onCommit) {
    const node = el("div", { class: `level${gradient ? " track" : ""}${thin ? " thin" : ""}${vertical ? " vertical" : ""}`, role: "slider", tabIndex: 0,
      "aria-label": label, "aria-valuemin": min, "aria-valuemax": max, "aria-orientation": vertical ? "vertical" : null });
    if (gradient) node.style.setProperty("--track", gradient);
    if (fill) node.style.setProperty("--fill", fill);
    const bar = gradient ? el("span", { class: "level-mark" }) : el("span", { class: "level-fill" });
    const thumb = handle ? el("span", { class: "level-thumb", "aria-hidden": "true" }) : null;
    // Several values at once (a group's lights): the span from the lowest to the highest.
    const band = el("span", { class: "level-range" });
    const text = el("span", { class: "level-text" });
    // append() writes a null as the text "null": "" when there is no label.
    node.append(band, bar, thumb || "", showLabel ? el("span", { class: "level-label", text: label }) : "", text);
    let value = min, dragging = false, keyTimer = null;
    function show(next) {
      node.classList.remove("ranged");
      value = clamp(Math.round((next - min) / step) * step + min, min, max);
      const share = max > min ? (value - min) / (max - min) : 0;
      if (gradient && vertical) bar.style.top = `calc(100% - 10px - ${share} * (100% - 20px))`;
      else if (gradient) bar.style.left = `calc(10px + ${share} * (100% - 20px))`;
      else bar.style.transform = vertical ? `scaleY(${share})` : `scaleX(${share})`;
      if (thumb) thumb.style[vertical ? "top" : "left"] = `clamp(6px, ${100 * (vertical ? 1 - share : share)}%, calc(100% - 6px))`;
      text.textContent = format(value);
      node.setAttribute("aria-valuenow", value);
      node.setAttribute("aria-valuetext", format(value));
    }
    const at = (event) => {
      const box = node.getBoundingClientRect();
      const share = vertical ? 1 - (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width;
      return min + clamp(share, 0, 1) * (max - min);
    };
    node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      dragging = true;
      node.setPointerCapture(event.pointerId);
      node.classList.add("dragging");
      show(at(event));
    });
    node.addEventListener("pointermove", (event) => { if (dragging) show(at(event)); });
    const end = () => { if (!dragging) return; dragging = false; node.classList.remove("dragging"); onCommit(value); };
    node.addEventListener("pointerup", end);
    node.addEventListener("pointercancel", end);
    node.addEventListener("keydown", (event) => {
      const big = Math.max(step, (max - min) / 10);
      const delta = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big }[event.key];
      if (delta === undefined && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      show(delta === undefined ? (event.key === "Home" ? min : max) : value + delta);
      clearTimeout(keyTimer);
      keyTimer = setTimeout(() => { keyTimer = null; onCommit(value); }, 350);
    });
    show(min);
    /// Shows `low` to `high` rather than one value, read as `reading`: solid up to the lowest, lighter up to the highest
    /// (a band between them on a gradient track). Moving the slider shows one value again.
    function range(low, high, reading) {
      if (dragging || keyTimer) return;
      const share = (one) => max > min ? clamp((one - min) / (max - min), 0, 1) : 0;
      const [from, to] = [share(Math.min(low, high)), share(Math.max(low, high))];
      show(Math.min(low, high));
      if (gradient) {
        band.style.left = `calc(10px + ${from} * (100% - 20px) - 3px)`;
        band.style.width = `calc(${to - from} * (100% - 20px) + 6px)`;
      } else {
        band.style.left = `${from * 100}%`;
        band.style.width = `${(to - from) * 100}%`;
      }
      node.classList.add("ranged");
      text.textContent = reading;
      node.setAttribute("aria-valuetext", reading);
    }
    return { node, set: (next) => { if (!dragging && !keyTimer) show(next); }, range };
  }

  /// A few positions as rising bars, as a fan's speeds read: the bar pressed and those under it lit.
  function steps({ label, count }, onChange) {
    const node = el("div", { class: "steps", role: "radiogroup", "aria-label": label });
    const bars = Array.from({ length: count }, (_, index) => {
      const bar = el("button", { type: "button", role: "radio", "aria-label": t("{label} {n} of {count}", { label, n: index + 1, count }), onclick: () => { show(index + 1); onChange(index + 1); } });
      bar.style.height = `${Math.round(38 + (62 * (index + 1)) / count)}%`;
      return bar;
    });
    node.append(...bars);
    function show(n) {
      bars.forEach((bar, index) => {
        bar.classList.toggle("lit", index < n);
        bar.setAttribute("aria-checked", String(index + 1 === n));
        bar.tabIndex = index + 1 === Math.max(1, n) ? 0 : -1;
      });
    }
    node.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const current = bars.filter((bar) => bar.classList.contains("lit")).length;
      const next = clamp(current + step, 1, count);
      show(next); bars[next - 1].focus(); onChange(next);
    });
    return { node, set: show };
  }

  /// A temperature to reach: − the value +, written after a pause so a few presses make one write.
  /// `target` ("heat", "cool" or none) names the buttons for a screen reader: "Lower the cooling target, now 22°".
  function setpoint({ label, target, min, max, step }, onChange) {
    let value = min, timer = null;
    const number = el("b");
    const caption = el("span", { text: label });
    const names = {
      heat: [(v) => t("Lower the heating target, now {value}", { value: v }), (v) => t("Raise the heating target, now {value}", { value: v })],
      cool: [(v) => t("Lower the cooling target, now {value}", { value: v }), (v) => t("Raise the cooling target, now {value}", { value: v })],
      none: [(v) => t("Lower the target, now {value}", { value: v }), (v) => t("Raise the target, now {value}", { value: v })],
    };
    const name = () => {
      const [lower, raise] = names[target] ?? names.none;
      lowerButton.setAttribute("aria-label", lower(number.textContent));
      raiseButton.setAttribute("aria-label", raise(number.textContent));
    };
    // A press lands on the step; a reported value (22.3° from a 0.1° accessory) shows as it is.
    const show = (next, snap = true) => { value = clamp(snap ? Math.round(next / step) * step : next, min, max); number.textContent = degrees(+value.toFixed(2)); name(); };
    const bump = (delta) => {
      show(value + delta);
      clearTimeout(timer);
      timer = setTimeout(() => { timer = null; onChange(value); }, 600);
    };
    const round = (glyph, delta) => el("button", { type: "button", class: "round", onclick: () => bump(delta) }, icon(glyph));
    const lowerButton = round("minus", -step), raiseButton = round("plus", step);
    name();
    const node = el("div", { class: "setpoint" }, lowerButton, el("div", { class: "sp-value", "aria-live": "polite" }, number, caption), raiseButton);
    return { node, set: (next) => { if (!timer) show(next, false); }, retarget: (next) => { target = next; name(); } };
  }

  /// A 240° arc from `min` to `max`: the reading as a dot, a target as a tick, the band between them in the mode's colour.
  function gauge({ min, max }) {
    const cx = 100, cy = 96, r = 80, start = 150, sweep = 240;
    const angle = (value) => start + sweep * clamp((value - min) / (max - min), 0, 1);
    const point = (deg, radius = r) => [cx + radius * Math.cos((deg * Math.PI) / 180), cy + radius * Math.sin((deg * Math.PI) / 180)];
    const arc = (a, b) => {
      const [x1, y1] = point(a), [x2, y2] = point(b);
      return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
    };
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 200 172");
    svg.setAttribute("class", "gauge");
    svg.setAttribute("role", "img");
    const [left] = point(start), [right] = point(start + sweep);
    svg.innerHTML = `<path class="gauge-track" d="${arc(start, start + sweep)}"/><path class="gauge-band"/><line class="gauge-target"/><circle class="gauge-dot" r="7"/>`
      + `<text class="gauge-value" x="100" y="104" text-anchor="middle"></text><text class="gauge-caption" x="100" y="128" text-anchor="middle"></text>`
      + `<text class="gauge-end" x="${left.toFixed(0)}" y="168" text-anchor="middle">${degrees(min)}</text><text class="gauge-end" x="${right.toFixed(0)}" y="168" text-anchor="middle">${degrees(max)}</text>`;
    const band = svg.querySelector(".gauge-band"), tick = svg.querySelector(".gauge-target"), dot = svg.querySelector(".gauge-dot");
    const [valueText, captionText] = svg.querySelectorAll("text");
    function update({ value, from, to, color, caption }) {
      const known = typeof value === "number";
      dot.style.display = known ? "" : "none";
      if (known) { const [x, y] = point(angle(value)); dot.setAttribute("cx", x.toFixed(2)); dot.setAttribute("cy", y.toFixed(2)); }
      valueText.textContent = known ? degrees(+value.toFixed(1)) : "–";
      captionText.textContent = caption;
      const banded = typeof from === "number" && typeof to === "number";
      const a = banded ? angle(Math.min(from, to)) : 0, b = banded ? angle(Math.max(from, to)) : 0;
      band.setAttribute("d", banded && b - a >= 0.5 ? arc(a, b) : "");
      band.style.stroke = color || "";
      tick.style.display = typeof to === "number" ? "" : "none";
      if (typeof to === "number") {
        const [x1, y1] = point(angle(to), r - 13), [x2, y2] = point(angle(to), r + 13);
        tick.setAttribute("x1", x1.toFixed(2)); tick.setAttribute("y1", y1.toFixed(2)); tick.setAttribute("x2", x2.toFixed(2)); tick.setAttribute("y2", y2.toFixed(2));
      }
      svg.setAttribute("aria-label", known ? t("{label}: {value}", { label: caption, value: degrees(+value.toFixed(1)) }) : caption);
    }
    return { node: svg, update };
  }

  /// A value read, not changed: big, its unit small, its label under it.
  function readout(label) {
    const number = el("b"), small = el("small"), extra = el("span", { class: "readout-extra" });
    const node = el("div", { class: "readout" }, el("span", { class: "readout-value" }, number, small), el("span", { class: "readout-label", text: label }), extra);
    return {
      node,
      set(text, unitText = "", tone = "", scale = null) {
        number.textContent = text;
        small.textContent = unitText;
        node.dataset.tone = tone;
        // A level out of five (air quality) as five short bars.
        extra.replaceChildren(...(scale ? Array.from({ length: 5 }, (_, i) => el("i", { class: i < scale ? "lit" : "" })) : []));
      },
    };
  }

  /// A level that wears down: a filter's life, a battery. Amber under 10 %.
  function meter(label) {
    const amount = el("b"), fillBar = el("i");
    const node = el("div", { class: "meter", role: "meter", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100 },
      el("div", { class: "meter-row" }, el("span", { text: label }), amount), el("div", { class: "meter-bar" }, fillBar));
    return {
      node,
      set(percent) {
        amount.textContent = `${percent} %`;
        fillBar.style.transform = `scaleX(${clamp(percent, 0, 100) / 100})`;
        node.classList.toggle("low", percent < 10);
        node.setAttribute("aria-valuenow", percent);
      },
    };
  }

  /// A secondary on/off service, pressed or not.
  /// `iconOnly`: the icon alone, the label read out and shown on hover.
  function chip(label, onChange, actionIcon, iconOnly = false) {
    const node = el("button", iconOnly ? { type: "button", class: "chip", actionIcon, "aria-label": label, title: label, "aria-pressed": "false" }
      : { type: "button", class: "chip", text: label, actionIcon, "aria-pressed": "false" });
    node.addEventListener("click", () => {
      const on = node.getAttribute("aria-pressed") !== "true";
      node.setAttribute("aria-pressed", String(on));
      onChange(on);
    });
    return { node, set: (on) => node.setAttribute("aria-pressed", String(on)) };
  }

  /// A security write (unlock, open, disarm): held for a moment, the fill running across; let go early and
  /// nothing happens. Space and Enter hold it from the keyboard. The fill's transition in style.css lasts as long.
  /// `armed`: whether a hold is needed now; when it is not, a tap calls `onTap` (a lock's safe side, an output off).
  const HOLD_MS = 900;
  /// A hold let go as a tap: the button nudges and says so (`hold-incomplete`, which bubbles), so a tap is not silence.
  function holdMissed(node) {
    node.classList.remove("hold-missed");
    void node.offsetWidth;
    node.classList.add("hold-missed");
    node.addEventListener("animationend", () => node.classList.remove("hold-missed"), { once: true });
    node.dispatchEvent(new CustomEvent("hold-incomplete", { bubbles: true }));
  }
  function hold(label, onConfirm, { armed = () => true, onTap = null, className = "hold", actionIcon } = {}) {
    const text = el("span", { text: label });
    const fillText = el("span", { class: "hold-fill", "aria-hidden": "true", text: label });
    const node = el("button", { type: "button", class: className, actionIcon }, text, fillText);
    // A timer decides, the fill only shows it: a transition does not run in a hidden tab.
    let timer = null, confirmed = false;
    const start = () => {
      if (timer || !armed()) return;
      node.classList.add("holding");
      timer = setTimeout(() => { cancel(); confirmed = true; onConfirm(); }, HOLD_MS);
    };
    const cancel = () => { clearTimeout(timer); timer = null; node.classList.remove("holding"); };
    node.addEventListener("pointerdown", (event) => { if (event.button === 0 && armed()) { node.setPointerCapture(event.pointerId); start(); } });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) node.addEventListener(type, cancel);
    // Unarmed, Space and Enter click as on any button (the tap).
    node.addEventListener("keydown", (event) => { if ((event.key === " " || event.key === "Enter") && !event.repeat && armed()) { event.preventDefault(); start(); } });
    node.addEventListener("keyup", (event) => { if (event.key === " " || event.key === "Enter") cancel(); });
    // The click ending a confirmed hold is not a tap: the state it confirmed has already changed.
    node.addEventListener("click", (event) => {
      event.preventDefault();
      if (confirmed) { confirmed = false; return; }
      if (!armed()) onTap?.(); else holdMissed(node);
    });
    const name = (next) => { text.textContent = next; fillText.textContent = next; node.setAttribute("aria-label", t("{action} (press and hold)", { action: next })); };
    name(label);
    return { node, label: name };
  }

  /// A shutter's tile as its own slider: the shade follows the pointer, the position is written when it is let go. A
  /// mouse drags at once; a finger holds still a moment first, so a swipe still scrolls the page. `ignore` leaves the
  /// tile's own controls their presses. `value()` is the position being dragged to (null when none), `consumeSlid()`
  /// whether a drag just ended (its release is not a tap).
  function slideSurface(ctx, node, surface, slide, ignore = () => false) {
    const { min, max, step } = slide;
    let start = null, armed = false, holdTimer = null, sliding = null, slid = false;
    const at = (event) => {
      const box = node.getBoundingClientRect();
      return snap(min + (1 - clamp((event.clientY - box.top) / box.height, 0, 1)) * (max - min), min, max, step);
    };
    surface.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || ignore(event)) return;
      start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      armed = event.pointerType === "mouse";
      clearTimeout(holdTimer);
      if (!armed) holdTimer = setTimeout(() => { armed = true; node.classList.add("slide-ready"); }, PRESS_MS);
    });
    surface.addEventListener("pointermove", (event) => {
      if (!start) return;
      const moved = Math.abs(event.clientY - start.y);
      if (!armed) { if (moved > PRESS_SLOP) { clearTimeout(holdTimer); start = null; } return; }
      if (sliding === null && moved < 4) return;
      if (sliding === null) { surface.setPointerCapture(start.id); node.classList.add("sliding"); }
      sliding = at(event);
      ctx.paint();
    });
    const finish = () => {
      clearTimeout(holdTimer);
      node.classList.remove("slide-ready", "sliding");
      if (sliding !== null) { const value = sliding; sliding = null; slid = true; slide.commit(value); }
      start = null; armed = false;
    };
    surface.addEventListener("pointerup", finish);
    surface.addEventListener("pointercancel", () => { sliding = null; finish(); slid = false; ctx.paint(); });
    // Once a finger has held still, the page does not scroll under it.
    surface.addEventListener("touchmove", (event) => { if (armed) event.preventDefault(); }, { passive: false });
    return { value: () => sliding, consumeSlid: () => { const was = slid; slid = false; return was; } };
  }

  const pill = (text = "", tone = "") => el("span", { class: `pill ${tone}`.trim(), text });

  const glyphs = {
    minus: '<path d="M6 12h12"/>', plus: '<path d="M12 6v12M6 12h12"/>',
    battery: '<rect x="2.5" y="7" width="17" height="10" rx="2"/><path d="M22 10.5v3"/><path d="M6 10h6v4H6z"/>',
    blind: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M4 8h16M4 12h16M12 12v5"/>',
    shield: '<path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z"/>',
    up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
    power: '<path d="M12 3v9"/><path d="M6.3 7.2a8 8 0 1 0 11.4 0"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/>',
  };
  /// One of these glyphs, else one of common.js's icons.
  function icon(name) {
    if (!glyphs[name]) return HomeswiftCommon.icon(name);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = glyphs[name];
    return svg;
  }

  // ---- Rows: a characteristic as a labelled control, for what no widget draws --------------------------

  const remoteKeys = [["←", 6, t("Left")], ["↑", 4, t("Up")], ["↓", 5, t("Down")], ["→", 7, t("Right")], [t("Select [remote]"), 8], [t("Back"), 9], [t("Play/Pause"), 11], [t("Info"), 15]];

  function controlFor(ctx, service, characteristic) {
    const writable = canWrite(characteristic), readable = canRead(characteristic);
    const labels = enumLabels[characteristic.type];
    const write = (value) => ctx.write(service, characteristic, value);
    if (writable && (characteristic.format === "bool" || numericSwitches.has(characteristic.type))) {
      const control = toggle(t("{name}: {setting}", { name: ctx.accessory.name, setting: typeName(characteristic.type) }), (on) => write(onValue(characteristic, on)));
      ctx.watch(() => control.set(isOn(characteristic)));
      return control.node;
    }
    if (writable && characteristic.type === "Active Identifier") return inputPicker(ctx, service, characteristic);
    if (writable && !readable && characteristic.type === "Remote Key") {
      return el("div", { class: "keys" }, remoteKeys.map(([text, value, label]) => el("button", { text, "aria-label": label || text, onclick: () => ctx.send(service, characteristic, value).catch((e) => ctx.flash(e.message)) })));
    }
    if (writable && !readable && characteristic.type === "Volume Selector") {
      const send = (value) => ctx.send(service, characteristic, value).catch((e) => ctx.flash(e.message));
      return el("div", { class: "group" }, el("button", { text: "−", "aria-label": t("Volume down"), onclick: () => send(1) }), el("button", { text: "+", "aria-label": t("Volume up"), onclick: () => send(0) }));
    }
    if (writable && (characteristic.validValues || labels)) {
      const values = characteristic.validValues || labels.map((_, index) => index);
      const select = el("select", { "aria-label": typeName(characteristic.type) }, values.map((value) => el("option", { value, text: labelFor(characteristic.type, value) })));
      select.addEventListener("change", () => write(Number(select.value)));
      ctx.watch(() => { if (document.activeElement !== select) select.value = String(characteristic.value); });
      return select;
    }
    if (writable && ["int", "uint8", "uint16", "uint32", "uint64", "float"].includes(characteristic.format) && characteristic.minValue !== undefined && characteristic.maxValue !== undefined) {
      // The widgets' slider, as a light's brightness: a TV's contrast, a fan's level, any number in a range.
      const control = level({ label: typeName(characteristic.type), showLabel: false, min: characteristic.minValue, max: characteristic.maxValue,
        step: characteristic.minStep || 1, format: (v) => withUnit(v, characteristic), thin: true }, (v) => write(v));
      ctx.watch(() => control.set(characteristic.value ?? 0));
      return control.node;
    }
    if (writable && characteristic.format === "string") {
      const input = el("input", { type: "text", "aria-label": typeName(characteristic.type) });
      input.addEventListener("change", () => write(input.value));
      ctx.watch(() => { if (document.activeElement !== input) input.value = characteristic.value ?? ""; });
      return input;
    }
    if (!readable) return null;
    const text = el("span", { class: "value" });
    ctx.watch(() => { text.textContent = labels ? labelFor(characteristic.type, characteristic.value) : formatValue(characteristic); });
    return text;
  }

  /// The TV's input picker: the input services' identifiers under their names.
  function inputPicker(ctx, service, characteristic) {
    const inputs = ctx.accessory.services.filter((s) => s.type === "InputSource").map((s) => {
      const value = (type) => s.characteristics.find((c) => c.type === type)?.value;
      return { identifier: value("Identifier"), name: value("Configured Name") || s.name, hidden: value("Current Visibility State") === 1 };
    }).filter((input) => input.identifier !== undefined && !input.hidden);
    const select = el("select", { "aria-label": t("Input") }, inputs.map((input) => el("option", { value: input.identifier, text: input.name })));
    select.addEventListener("change", () => ctx.write(service, characteristic, Number(select.value)));
    ctx.watch(() => { if (document.activeElement !== select) select.value = String(characteristic.value); });
    return select;
  }

  /// Rows for the characteristics of `service` no widget took, each marked as shown.
  function rows(ctx, service) {
    return service.characteristics.filter((c) => !ctx.used.has(c) && !plumbing.has(c.type) && !c.internal).map((characteristic) => {
      const control = controlFor(ctx, service, characteristic);
      ctx.use(characteristic);
      if (!control) return null;
      return el("div", { class: "control" }, el("span", { text: rowLabels[characteristic.type] || typeName(characteristic.type) }), control);
    }).filter(Boolean);
  }

  /// What no widget showed, a service at a time: one row under the service's name, or several under a heading.
  function leftovers(ctx, services = ctx.services) {
    return services.filter((service) => !quietServices.has(service.type))
      .map((service) => ({ service, rows: rows(ctx, service) })).filter((group) => group.rows.length)
      .map(({ service, rows: list }) => list.length === 1
        ? el("div", { class: "control" }, el("span", { text: shortName(ctx.accessory, service) }), list[0].lastChild)
        : el("div", { class: "controls" }, el("div", { class: "service-name", text: shortName(ctx.accessory, service) }), list));
  }

  // ---- Shared pieces of widgets -----------------------------------------------------------------------

  /// A speed: bars when it has a few positions, else a level.
  function speedControl(ctx, service, characteristic, color, preferSteps = false) {
    const min = characteristic.minValue ?? 0, max = characteristic.maxValue ?? 100, count = preferSteps && positions(characteristic) > 6 ? 5 : positions(characteristic);
    if (count <= 6 && count >= 2) {
      const stepSize = (max - min) / count;
      const control = steps({ label: t("Speed"), count }, (n) => ctx.write(service, characteristic, snap(min + n * stepSize, min, max, characteristic.minStep || 1)));
      if (color) control.node.style.setProperty("--steps", color);
      ctx.watch(() => control.set(Math.round((numberOf(characteristic) - min) / stepSize)));
      return el("div", { class: "w-row" }, el("span", { class: "w-label", text: t("Speed") }), control.node);
    }
    const control = level({ label: t("Speed"), min, max, step: characteristic.minStep || 1, format: (v) => `${num(v)}${unit(characteristic)}`, fill: color }, (v) => ctx.write(service, characteristic, v));
    ctx.watch(() => control.set(numberOf(characteristic)));
    return control.node;
  }

  /// Swing as chips: one per axis the device swings separately (Swing Mode then stays for HomeKit), else Swing Mode.
  function swingChips(ctx, service, iconOnly = false) {
    const axes = [["Vertical Swing", t("Vertical swing"), "swingVertical"], ["Horizontal Swing", t("Horizontal swing"), "swingHorizontal"]];
    const supported = axes.filter(([name]) => canWrite(ctx.char(service, name)));
    if (!supported.length) return [chipFor(ctx, service, ctx.char(service, "Swing Mode"), t("Swing"), "swingVertical", iconOnly)].filter(Boolean);
    const combined = ctx.char(service, "Swing Mode");
    if (combined) ctx.use(combined);
    return supported.map(([name, label, icon]) => chipFor(ctx, service, ctx.char(service, name), label, icon, iconOnly));
  }

  /// A writable bool or 0/1 of a service as a chip (Swing, Child lock).
  function chipFor(ctx, service, characteristic, label, actionIcon, iconOnly = false) {
    if (!canWrite(characteristic)) return null;
    ctx.use(characteristic);
    const control = chip(label, (on) => ctx.write(service, characteristic, onValue(characteristic, on)), actionIcon, iconOnly);
    ctx.watch(() => control.set(isOn(characteristic)));
    return control.node;
  }

  /// The colours a light's tiles offer, each its own hue (its key in the usage counts) far enough from its neighbours to
  /// tell apart: the first eight are a tile's defaults, the rest join them on the extra-large tile. Once colours have
  /// been picked, every tile shows the most used first (`shownColours`).
  const palette = [
    [t("Warm white"), 32, 50], [t("Red"), 0, 90], [t("Orange"), 25, 95], [t("Yellow"), 50, 95],
    [t("Green"), 125, 75], [t("Blue"), 225, 85], [t("Violet"), 275, 70], [t("Pink"), 330, 75],
    [t("Cool white"), 210, 15], [t("Lime"), 85, 80], [t("Teal"), 165, 70], [t("Cyan"), 188, 80],
    [t("Sky blue"), 205, 75], [t("Indigo"), 248, 80], [t("Magenta"), 300, 85], [t("Lavender"), 268, 35],
  ];

  const colourUsageKey = "homeswift.colour-shortcuts";
  function colourUsage() {
    try {
      const saved = JSON.parse(localStorage.getItem(colourUsageKey) || "{}");
      return Object.fromEntries(palette.map(([, hue]) => [hue,
        Number.isSafeInteger(saved?.[hue]) && saved[hue] > 0 ? saved[hue] : 0]));
    } catch { return {}; }
  }
  /// The `count` colours a tile shows: the most used first (the colours picked on the wheel among them, the latest
  /// first), then the defaults in their order. Each is `{ name, h, s, key }`: `key` the palette hue it counts as (its
  /// colour may have been changed on the wheel, `colourOverrides`), or `custom` its place among the custom colours.
  const shownColours = (count) => {
    const usage = colourUsage(), overrides = colourOverrides();
    const custom = customColours().map((one, index) => ({ colour: { name: t("Custom colour"), h: one.h, s: one.s, custom: index }, index: index - 100, used: one.count }));
    return [...custom, ...palette.map(([name, h, s], index) => {
      const changed = overrides[h];
      return { colour: changed ? { name: t("Custom colour"), h: changed.h, s: changed.s, key: h } : { name, h, s, key: h }, index, used: Number(usage[h]) || 0 };
    })].sort((a, b) => b.used - a.used || a.index - b.index).slice(0, count).map((one) => one.colour);
  };
  /// A swatch's colour changed on the wheel (held, it opens it): a palette swatch keeps its place and its uses with the
  /// new colour, a custom one changes in place. Kept in this browser; every light's swatches show it at once.
  const colourOverridesKey = "homeswift.colour-overrides";
  function colourOverrides() {
    try {
      const saved = JSON.parse(localStorage.getItem(colourOverridesKey) || "{}");
      return Object.fromEntries(palette.map(([, hue]) => [hue, saved?.[hue]]).filter(([, one]) =>
        Number.isFinite(one?.h) && one.h >= 0 && one.h < 360 && Number.isFinite(one?.s) && one.s >= 0 && one.s <= 100).map(([hue, one]) => [hue, { h: one.h, s: one.s }]));
    } catch { return {}; }
  }
  function changeSwatch(colour, h, s) {
    try {
      if (colour.custom !== undefined) {
        const saved = customColours();
        if (saved[colour.custom]) saved[colour.custom] = { ...saved[colour.custom], h, s };
        localStorage.setItem(customColoursKey, JSON.stringify(saved));
      } else {
        localStorage.setItem(colourOverridesKey, JSON.stringify({ ...colourOverrides(), [colour.key]: { h, s } }));
      }
    } catch {}
    dispatchEvent(new CustomEvent("homeswift-colours"));
  }
  function rememberColour(hue) {
    const counts = colourUsage();
    counts[hue] = Math.min((counts[hue] || 0) + 1, Number.MAX_SAFE_INTEGER);
    try { localStorage.setItem(colourUsageKey, JSON.stringify(counts)); } catch {}
  }
  /// Two colours the eye takes for one: hues within 6°, saturations within 12.
  const sameColour = (h1, s1, h2, s2) => Math.min(Math.abs(h1 - h2), 360 - Math.abs(h1 - h2)) <= 6 && Math.abs(s1 - s2) <= 12;
  /// The colours picked on the wheel, kept in this browser: eight at most, the latest first, each with its uses.
  const customColoursKey = "homeswift.custom-colours";
  function customColours() {
    try {
      const saved = JSON.parse(localStorage.getItem(customColoursKey) || "[]");
      return Array.isArray(saved) ? saved.filter((one) => Number.isFinite(one?.h) && one.h >= 0 && one.h < 360 && Number.isFinite(one?.s) && one.s >= 0 && one.s <= 100)
        .map((one) => ({ h: one.h, s: one.s, count: Number.isSafeInteger(one.count) && one.count > 0 ? one.count : 1 })).slice(0, 8) : [];
    } catch { return []; }
  }
  /// A colour picked on the wheel, or a custom swatch pressed: counted as the palette's own colour when it is one,
  /// else kept (moved first) among the custom colours. A new pick redraws the swatches (`homeswift-colours`) so it shows.
  function rememberPick(h, s) {
    const overrides = colourOverrides();
    const preset = palette.find(([, ph, ps]) => sameColour(h, s, overrides[ph]?.h ?? ph, overrides[ph]?.s ?? ps));
    if (preset) { rememberColour(preset[1]); return; }
    const saved = customColours();
    const found = saved.find((one) => sameColour(h, s, one.h, one.s));
    const next = [{ h, s, count: Math.min((found?.count ?? 0) + 1, Number.MAX_SAFE_INTEGER) }, ...saved.filter((one) => one !== found)].slice(0, 8);
    try { localStorage.setItem(customColoursKey, JSON.stringify(next)); } catch {}
    if (!found) dispatchEvent(new CustomEvent("homeswift-colours"));
  }

  /// A light's controls, each a function that builds it (null when the light has none): `brightness` (a level,
  /// tall with `vertical`), `swatches` (colours, in a grid with `grid`), `white` (the temperature in kelvin);
  /// `color()`, the colour it shows now, for the tile.
  function lightParts(ctx, service) {
    const brightness = ctx.take(service, "Brightness"), hue = ctx.take(service, "Hue"), saturation = ctx.take(service, "Saturation");
    const temperature = ctx.take(service, "Color Temperature");
    // Adaptive Lighting (a controller on the bridge): on while a schedule runs, which its transition count says.
    const transitions = ctx.char(service, "Characteristic Value Active Transition Count");
    const adaptive = service.adaptiveLighting || null;
    const adaptiveOn = () => !!adaptive && numberOf(transitions) > 0;
    const setAdaptive = async (on) => {
      const before = transitions?.value;
      if (transitions) transitions.value = on ? 1 : 0;
      ctx.paint();
      try {
        await ctx.setAdaptive(service, on);
        adaptive.resumable = true;
      } catch (e) {
        if (e.message === "signed out") return;
        // Group writes reconcile each member, including partial successes.
        if (transitions && !ctx.options.group) transitions.value = before;
        ctx.flash(e.message);
      }
    };
    /// The Adaptive control: a swatch among the colours, a round button beside a white slider, or a chip.
    const adaptiveControl = (kind) => {
      const label = t("Adaptive Lighting");
      const node = kind === "chip"
        ? el("button", { type: "button", class: "chip adaptive-chip", "aria-pressed": "false" }, icon("sun"), el("span", { text: t("Adaptive") }))
        : el("button", { type: "button", class: kind === "swatch" ? "swatch adaptive" : "round adaptive", role: kind === "swatch" ? "radio" : null, "aria-label": label, title: label }, icon("sun"));
      node.addEventListener("click", () => setAdaptive(!adaptiveOn()));
      ctx.watch(() => {
        node.setAttribute(kind === "swatch" ? "aria-checked" : "aria-pressed", String(adaptiveOn()));
        node.classList.toggle("unset", !adaptive.resumable && !adaptiveOn());
        node.title = adaptiveOn() ? t("Adaptive Lighting: on") : adaptive.resumable ? t("Adaptive Lighting: resume the Home app's schedule") : t("Adaptive Lighting: turn it on once in the Home app");
      });
      return node;
    };
    const color = () => {
      if (adaptiveOn() && temperature) return { k: kelvin(numberOf(temperature, 300)) };
      if (hue && saturation && numberOf(saturation) > 4) return { h: numberOf(hue), s: numberOf(saturation) };
      if (temperature) return { k: kelvin(numberOf(temperature, 300)) };
      return null;
    };
    const css = (c, lightness) => c.k ? whiteColor(c.k, lightness) : `hsl(${Math.round(c.h)} ${Math.round(c.s)}% ${lightness}%)`;
    // A colour, or a white (no colour left over it), as the swatches, the white slider and the held picker write them.
    const pickColor = canWrite(hue) && canWrite(saturation) ? (h, s) => { ctx.write(service, hue, h); ctx.write(service, saturation, s); } : null;
    // Mireds run the other way: the warm end (few kelvin) is the most mireds.
    const whiteRange = canWrite(temperature) ? { low: kelvin(temperature.maxValue ?? 500), high: kelvin(temperature.minValue ?? 140) } : null;
    const pickWhite = whiteRange ? (k) => {
      if (saturation && canWrite(saturation) && numberOf(saturation) > 0) ctx.write(service, saturation, 0);
      ctx.write(service, temperature, clamp(Math.round(1e6 / k), temperature.minValue ?? 0, temperature.maxValue ?? 1000));
    } : null;
    return {
      pickColor, pickWhite, whiteRange,
      brightness: canWrite(brightness) ? ({ vertical = false, compact = false } = {}) => {
        const control = level({ label: t("Brightness"), min: brightness.minValue ?? 0, max: brightness.maxValue ?? 100, step: brightness.minStep || 1, format: (v) => `${v} %`, vertical, showLabel: !compact, handle: true },
          (v) => ctx.write(service, brightness, v));
        ctx.watch(() => {
          control.set(numberOf(brightness));
          const c = color();
          control.node.style.setProperty("--fill", c ? `linear-gradient(${vertical ? "0deg" : "90deg"}, ${css(c, 64)}, ${css(c, 86)})` : "");
        });
        return control.node;
      } : null,
      swatches: pickColor ? ({ grid = false, compact = false, more = false } = {}) => {
        // The extra-large tile fills two rows of eight: Adaptive Lighting's swatch takes one colour's place.
        const count = compact ? (adaptive ? 2 : 3) : more ? palette.length - (adaptive ? 1 : 0) : 8;
        const node = el("div", { class: `swatches${grid ? " grid" : ""}`, role: "radiogroup", "aria-label": t("Colour") });
        const lead = adaptive ? adaptiveControl("swatch") : null;
        let swatches = [];
        const paint = () => {
          const h = numberOf(hue), s = numberOf(saturation);
          for (const one of swatches) one.swatch.setAttribute("aria-checked", String(!adaptiveOn() && s > 4 && sameColour(one.h, one.s, h, s)));
        };
        const fill = () => {
          swatches = shownColours(count).map((colour) => {
            const { name, h, s } = colour;
            const swatch = el("button", { type: "button", class: `swatch${colour.key === undefined ? " custom" : ""}`, role: "radio", "aria-label": name,
              title: t("{name} (hold to change)", { name }), onclick: () => {
                // The click ending a hold that opened the wheel is not a tap.
                if (wheel.used()) return;
                pickColor(h, s);
                if (colour.key === undefined) rememberPick(h, s); else rememberColour(colour.key);
              } });
            swatch.style.setProperty("--swatch", `hsl(${h} ${s}% 60%)`);
            // Held, the colour wheel: the colour picked replaces this swatch's, and the light takes it.
            const wheel = colourWheel(swatch, { color: { pick: (ph, ps) => { changeSwatch(colour, ph, ps); pickColor(ph, ps); } }, available: () => answers(ctx.accessory) });
            return { swatch, h, s };
          });
          node.replaceChildren(...[lead, ...swatches.map((one) => one.swatch)].filter(Boolean));
          paint();
        };
        fill();
        // A colour newly picked on the wheel joins every light's swatches; a tile no longer shown stops listening.
        const refill = () => { if (node.isConnected) fill(); else removeEventListener("homeswift-colours", refill); };
        addEventListener("homeswift-colours", refill);
        ctx.watch(paint);
        return node;
      } : null,
      white: whiteRange ? ({ vertical = false, thin = false } = {}) => {
        const { low, high } = whiteRange;
        const control = level({ label: t("White"), min: low, max: high, step: 50, format: (k) => `${k} K`, vertical, thin,
          gradient: whiteTrack(low, high, { vertical }) },
        pickWhite);
        ctx.watch(() => control.set(kelvin(numberOf(temperature, 300))));
        return control.node;
      } : null,
      // For a light without colours: the Adaptive control on its own ("round" beside the white, or a "chip").
      adaptive: adaptive ? (kind = "chip") => adaptiveControl(kind) : null,
      adaptiveOn,
      modeLabel: () => adaptiveOn() ? t("Adaptive") : "",
      // HomeKit reports mireds. Do not invent a temperature when the cached value is absent.
      reportedTemperature: () => ctx.accessory.mirroredFrom === "Apple Home" &&
        typeof temperature?.value === "number" && Number.isFinite(temperature.value) && temperature.value > 0
        ? `${num(Math.round(1e6 / temperature.value))} K` : "",
      // The tile's colour and glow, and the light's own colour as a pale wash for the widget behind it.
      color: () => { const c = color(); return c && { tile: `linear-gradient(160deg, ${css(c, 74)}, ${css(c, 52)})`, glow: css(c, 55),
        wash: `linear-gradient(160deg, ${css(c, 92)}, ${css(c, 80)})`, tint: css(c, 78) }; },
    };
  }

  /// A light's whole body: its brightness, its colours, its white temperature, whichever it has.
  function lightBody(ctx, service) {
    const parts = lightParts(ctx, service);
    const chip = !parts.swatches && parts.adaptive ? el("div", { class: "chips" }, parts.adaptive("chip")) : null;
    return { nodes: [parts.brightness?.(), parts.swatches?.(), parts.white?.(), chip].filter(Boolean), color: parts.color };
  }

  /// A sensor service's reading: its value, its unit, a tone, and its glyph.
  /// A temperature sensor's larger tiles: a dial thermometer with two scales on one needle, as on a wall thermometer.
  /// It spans −40 to 50 °C, which is −40 to 122 °F, over 270°. The outer scale (ticks and numbers outside the band) is
  /// the unit the user shows temperatures in, its unit at the foot of the dial; the inner scale (numbers inside the band,
  /// each the band's colour there) is the other, its unit under the hub. The band is graded from blue (cold) through
  /// green and yellow to red (hot); the needle turns to the reading.
  function thermometerDial(main) {
    const fahrenheit = HomeswiftCommon.temperature(0).unit === "°F";
    const minC = -40, maxC = 50;
    const angle = (celsius) => 135 + 270 * (clamp(celsius, minC, maxC) - minC) / (maxC - minC);
    const at = (celsius, r) => { const a = angle(celsius) * Math.PI / 180; return [(100 + r * Math.cos(a)).toFixed(2), (100 + r * Math.sin(a)).toFixed(2)]; };
    const arc = (from, to, r) => { const [x1, y1] = at(from, r), [x2, y2] = at(to, r); return `M${x1} ${y1} A${r} ${r} 0 ${angle(to) - angle(from) > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
    // The band: short arcs, each the colour of its share of the scale (an SVG gradient cannot follow an arc), each a
    // hair longer than its step so no seam shows between them.
    const stops = [[0, [58, 150, 217]], [0.3, [76, 176, 80]], [0.55, [245, 211, 59]], [0.75, [243, 154, 43]], [1, [229, 65, 45]]];
    const colourAt = (celsius) => {
      const share = (clamp(celsius, minC, maxC) - minC) / (maxC - minC);
      const i = Math.max(1, stops.findIndex(([edge]) => edge >= share)), [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const k = (share - a) / (b - a || 1);
      return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * k)).join(" ")})`;
    };
    let band = "";
    const pieces = 60, span = maxC - minC;
    for (let i = 0; i < pieces; i++) {
      const from = minC + span * i / pieces, to = Math.min(maxC, minC + span * (i + 1) / pieces + span * 0.004);
      band += `<path class="band" stroke="${colourAt(from + span / pieces / 2)}" d="${arc(from, to, 66)}"/>`;
    }
    // A scale in either unit, placed by the Celsius each mark is.
    const toC = { c: (v) => v, f: (v) => (v - 32) / 1.8 };
    const minus = (v) => v < 0 ? `−${-v}` : String(v);
    // How far a label reaches toward the centre or the rim at its angle: half its width where the scale runs up and
    // down (the sides), half its height where it runs across (top and bottom), so no label meets its tick.
    const reach = (celsius, text, size) => {
      const a = angle(celsius) * Math.PI / 180;
      const width = (text.length + (text.startsWith("−") ? 0.3 : 0)) * size * 0.29;
      return width * Math.abs(Math.cos(a)) + size * 0.38 * Math.abs(Math.sin(a));
    };
    const scale = (unit, outer) => {
      const [from, to, major, minor] = unit === "f" ? [-40, 120, 20, outer ? 5 : 10] : [-40, 50, 10, outer ? 2 : 5];
      let marks = "";
      for (let v = from; v <= to; v += minor) {
        const c = toC[unit](v), isMajor = (v - from) % major === 0;
        if (outer) {
          const [x1, y1] = at(c, 71.5), [x2, y2] = at(c, isMajor ? 77.5 : 74.5);
          marks += `<line class="${isMajor ? "major" : "minor"}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
          if (isMajor) { const label = minus(v), [x, y] = at(c, 80 + reach(c, label, 9)); marks += `<text class="mark-number" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central">${label}</text>`; }
        } else {
          const [x1, y1] = at(c, 59), [x2, y2] = at(c, isMajor ? 53 : 56);
          marks += `<line class="inner-tick" stroke="${colourAt(c)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
          if (isMajor) { const label = minus(v), [x, y] = at(c, 50.5 - reach(c, label, 8.5)); marks += `<text class="inner-number" fill="${colourAt(c)}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central">${label}</text>`; }
        }
      }
      return marks;
    };
    const [outerUnit, innerUnit] = fahrenheit ? ["f", "c"] : ["c", "f"];
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 200 200");
    svg.setAttribute("class", "thermometer-dial");
    svg.setAttribute("aria-hidden", "true");
    // The band and scales drawn a little smaller than the face, for a margin of white between the numbers and its edge.
    svg.innerHTML = `<circle class="face" cx="100" cy="100" r="99"/>` +
      `<g transform="translate(100 100) scale(0.94) translate(-100 -100)">${band}${scale(outerUnit, true)}${scale(innerUnit, false)}</g>` +
      `<text class="unit inner" x="100" y="134" text-anchor="middle">${innerUnit === "f" ? "°F" : "°C"}</text>` +
      `<text class="unit" x="100" y="180" text-anchor="middle">${outerUnit === "f" ? "°F" : "°C"}</text>` +
      `<g class="needle"><line class="needle-tail" x1="100" y1="100" x2="${100 - 14}" y2="100"/><line class="needle-body" x1="100" y1="100" x2="${100 + 64}" y2="100"/></g>` +
      `<circle class="hub" cx="100" cy="100" r="8"/><circle class="hub-ring" cx="100" cy="100" r="3.5"/>`;
    const needle = svg.querySelector(".needle");
    return {
      node: svg,
      set() {
        const v = main.value;
        if (typeof v !== "number") { needle.style.opacity = "0"; return; }
        needle.style.opacity = "";
        needle.style.transform = `rotate(${angle(v)}deg)`;
      },
    };
  }

  const readings = {
    TemperatureSensor: ["Current Temperature", "thermo"], HumiditySensor: ["Current Relative Humidity", "sensor"], LightSensor: ["Current Ambient Light Level", "sensor"],
    AirQualitySensor: ["Air Quality", "wind"], MotionSensor: ["Motion Detected", "sensor"], OccupancySensor: ["Occupancy Detected", "sensor"],
    ContactSensor: ["Contact Sensor State", "door"], LeakSensor: ["Leak Detected", "drop"], SmokeSensor: ["Smoke Detected", "sensor"],
    CarbonMonoxideSensor: ["Carbon Monoxide Detected", "sensor"], CarbonDioxideSensor: ["Carbon Dioxide Level", "sensor"],
  };
  function reading(ctx, service) {
    const [type, glyph] = readings[service.type] ?? [];
    const main = type && ctx.char(service, type);
    if (!main) return null;
    ctx.use(main, ctx.char(service, "Status Active"));
    const extra = ["PM2.5 Density", "PM10 Density", "VOC Density", "Carbon Dioxide Detected"].map((type) => ctx.take(service, type)).filter(Boolean);
    const active = ctx.char(service, "Status Active");
    const value = () => {
      const v = main.value;
      // A reading the device is not giving: its sensor says it is not active (Status Active off), or its plugin is
      // paused or the device does not answer and the value is the range's floor (−40 °C, 0 %), which is HomeKit's
      // placeholder rather than a measure. A dash, not a reading someone could act on.
      const inactive = active && active.value === false;
      const silent = ctx.accessory.paused || ctx.accessory.unavailable;
      const unknown = typeof v !== "number" || inactive || (silent && main.minValue !== undefined && v <= main.minValue);
      const figure = (text, unit) => unknown ? { text: "–", unit, tone: "muted" } : { text, unit, tone: silent ? "muted" : "" };
      switch (service.type) {
        case "TemperatureSensor": return figure(unknown ? "" : HomeswiftCommon.temperature(v).value.toFixed(1).replace(".", decimal), HomeswiftCommon.temperature(0).unit);
        case "HumiditySensor": return figure(unknown ? "" : String(Math.round(v)), "%");
        case "LightSensor": return figure(unknown ? "" : String(Math.round(v)), "lx");
        case "CarbonDioxideSensor": return figure(unknown ? "" : String(Math.round(v)), "ppm");
        // A paused or silent device's air quality is not judged: no green "Excellent" from a value nobody measured.
        case "AirQualitySensor": return silent || inactive ? { text: "–", tone: "muted", scale: 0 }
          : { text: labelFor(main.type, v), tone: v >= 4 ? "warn" : v >= 1 ? "ok" : "muted", scale: v >= 1 ? 6 - v : 0 };
        case "ContactSensor": return { text: v === 0 ? t("Closed") : t("Open"), tone: v === 0 ? "" : "warn" };
        default: return { text: labelFor(main.type, v), tone: isOn(main) ? "warn" : "" };
      }
    };
    return { main, glyph, extra, value };
  }

  /// The services `widget` left: chips (switches and other on/off services), readouts (sensors), meters (a
  /// filter, a battery), blocks (a light, a fan, a thermostat, a lock). Each one's characteristics marked shown.
  function facets(ctx, handled = []) {
    const out = { chips: [], readouts: [], meters: [], blocks: [] };
    for (const service of ctx.services) {
      if (handled.includes(service) || quietServices.has(service.type) || service.characteristics.every((c) => ctx.used.has(c))) continue;
      const name = shortName(ctx.accessory, service);
      const on = ctx.char(service, "On");
      if ((service.type === "Switch" || service.type === "Outlet") && canWrite(on) && !on.security) {
        out.chips.push(chipFor(ctx, service, on, name));
      } else if (readings[service.type]) {
        const one = reading(ctx, service);
        if (!one) continue;
        const control = readout(name);
        ctx.watch(() => { const v = one.value(); control.set(v.text, v.unit, v.tone, v.scale); });
        out.readouts.push(control.node);
        for (const extra of one.extra) {
          const more = readout(extra.type === "VOC Density" ? t("VOC") : extra.type.replace(" Density", "").replace("Carbon Dioxide Detected", "CO₂"));
          ctx.watch(() => more.set(extra.format === "bool" || enumLabels[extra.type] ? labelFor(extra.type, extra.value) : String(Math.round(numberOf(extra))), extra.type.endsWith("Density") ? "µg/m³" : ""));
          out.readouts.push(more.node);
        }
      } else if (service.type === "FilterMaintenance" || service.type === "Battery") {
        const life = ctx.take(service, service.type === "Battery" ? "Battery Level" : "Filter Life Level");
        const flag = ctx.take(service, service.type === "Battery" ? "Status Low Battery" : "Filter Change Indication");
        const label = service.type === "Battery" ? t("Battery") : t("Filter");
        if (life) {
          const control = meter(service.type === "Battery" ? t("Battery") : t("Filter life"));
          ctx.watch(() => control.set(Math.round(numberOf(life))));
          out.meters.push(control.node);
        } else if (flag) {
          const state = pill();
          ctx.watch(() => { state.textContent = labelFor(flag.type, flag.value); state.className = `pill ${isOn(flag) ? "warn" : "ok"}`; });
          out.blocks.push(el("div", { class: "w-row" }, el("span", { class: "w-label", text: label }), state));
        }
        if (service.type === "Battery") ctx.take(service, "Charging State");
      } else if (service.type === "Lightbulb" && canWrite(on)) {
        out.blocks.push(lightBlock(ctx, service, name));
      } else if ((service.type === "Fanv2" || service.type === "Fan") && (canWrite(ctx.char(service, "Active")) || canWrite(on))) {
        out.blocks.push(fanBlock(ctx, service, name));
      } else if ((service.type === "Thermostat" || service.type === "HeaterCooler") && ctx.char(service, "Current Temperature")) {
        out.blocks.push(climateBlock(ctx, service, name));
      } else if (service.type === "LockMechanism" && ctx.char(service, "Lock Current State")) {
        out.blocks.push(lockRow(ctx, service, name));
      }
    }
    return out;
  }
  const hasFacets = (f) => f.chips.length + f.readouts.length + f.meters.length + f.blocks.length > 0;
  function facetNodes(f) {
    return [
      f.readouts.length ? el("div", { class: "readouts" }, f.readouts) : null,
      ...f.meters, ...f.blocks,
      f.chips.length ? el("div", { class: "chips" }, f.chips) : null,
    ].filter(Boolean);
  }

  /// A secondary light (a TV's Ambilight, a camera's flashlight): its name and switch, then its body.
  function lightBlock(ctx, service, name) {
    const on = ctx.take(service, "On");
    const power = toggle(t("{name}: on", { name }), (v) => ctx.write(service, on, onValue(on, v)));
    ctx.watch(() => power.set(isOn(on)));
    const body = el("div", { class: "w-block-body" }, lightBody(ctx, service).nodes);
    ctx.watch(() => { body.hidden = !isOn(on); });
    return el("div", { class: "w-block" }, el("div", { class: "w-row" }, el("span", { class: "w-label", text: name }), power.node), body);
  }

  function fanBlock(ctx, service, name) {
    const power = ctx.take(service, "Active") || ctx.take(service, "On");
    const control = toggle(t("{name}: on", { name }), (v) => ctx.write(service, power, onValue(power, v)));
    ctx.watch(() => control.set(isOn(power)));
    const speed = ctx.take(service, "Rotation Speed");
    const target = ctx.take(service, "Target Fan State");
    ctx.take(service, "Current Fan State");
    // Its speed and modes show while it runs: a fan beside an air conditioner's own speed reads as one row when off.
    const body = el("div", { class: "w-block-body" },
      canWrite(speed) ? speedControl(ctx, service, speed) : null,
      canWrite(target) ? modeControl(ctx, service, target) : null,
      el("div", { class: "chips" }, ...swingChips(ctx, service), chipFor(ctx, service, ctx.char(service, "Lock Physical Controls"), t("Child lock"))));
    ctx.watch(() => { body.hidden = !isOn(power); });
    return el("div", { class: "w-block" }, el("div", { class: "w-row" }, el("span", { class: "w-label", text: name }), control.node), body);
  }

  /// A writable enumeration of two to four values as a segmented control (more stay a menu, under More).
  function modeControl(ctx, service, characteristic, label = typeName(characteristic.type)) {
    const values = characteristic.validValues || (enumLabels[characteristic.type] || []).map((_, i) => i);
    if (values.length < 2 || values.length > 4) return null;
    ctx.use(characteristic);
    const control = segmented(values.map((value) => ({ value, label: labelFor(characteristic.type, value) })), label, (v) => ctx.write(service, characteristic, v));
    ctx.watch(() => control.set(characteristic.value));
    return control.node;
  }

  // ---- Climate: a heater-cooler or a thermostat ---------------------------------------------------------

  /// The parts of a climate service, read the same way for both kinds: its modes as "off", "auto", "heat"
  /// and "cool", the setpoint each mode uses, its state now.
  function climateParts(ctx, service) {
    const heaterCooler = service.type === "HeaterCooler";
    const part = (type) => ctx.take(service, type);
    const parts = {
      service, heaterCooler,
      active: heaterCooler ? part("Active") : null,
      target: part(heaterCooler ? "Target Heater-Cooler State" : "Target Heating Cooling State"),
      state: part(heaterCooler ? "Current Heater-Cooler State" : "Current Heating Cooling State"),
      current: part("Current Temperature"),
      heat: part("Heating Threshold Temperature"), cool: part("Cooling Threshold Temperature"),
      single: heaterCooler ? null : part("Target Temperature"),
      humidity: part("Current Relative Humidity"),
    };
    const modeNames = heaterCooler ? ["auto", "heat", "cool"] : ["off", "heat", "cool", "auto"];
    parts.mode = () => {
      if (parts.active && !isOn(parts.active)) return "off";
      return modeNames[numberOf(parts.target)] ?? "auto";
    };
    /// The setpoints a mode shows: both thresholds in auto, else the one it heats or cools to.
    parts.setpoints = (mode) => {
      if (mode === "auto") return parts.heat && parts.cool ? [parts.heat, parts.cool] : [parts.single].filter(Boolean);
      if (mode === "heat") return [parts.single || parts.heat].filter(Boolean);
      if (mode === "cool") return [parts.single || parts.cool].filter(Boolean);
      return [];
    };
    /// "heating", "cooling" or "idle", from the current state.
    parts.working = () => {
      const state = numberOf(parts.state);
      if (heaterCooler) return state === 2 ? "heating" : state === 3 ? "cooling" : "idle";
      return state === 1 ? "heating" : state === 2 ? "cooling" : "idle";
    };
    /// The mode as it shows when off: the one it would come back in.
    parts.lastMode = () => modeNames[numberOf(parts.target)] ?? "auto";
    return parts;
  }

  /// A setpoint control per temperature a service has; `show(list)` shows those a mode uses.
  function setpointControls(ctx, parts) {
    const labels = new Map([[parts.heat, t("Heat to")], [parts.cool, t("Cool to")], [parts.single, t("Set to")]]);
    const controls = [...labels.keys()].filter((c) => canWrite(c)).map((characteristic) => {
      const target = characteristic === parts.heat ? "heat" : characteristic === parts.cool ? "cool" : null;
      const control = setpoint({ label: labels.get(characteristic), target, min: characteristic.minValue ?? 10, max: characteristic.maxValue ?? 35, step: Math.max(characteristic.minStep || 0.5, 0.5) },
        (v) => ctx.write(parts.service, characteristic, v));
      ctx.watch(() => control.set(numberOf(characteristic)));
      return { characteristic, control };
    });
    return {
      nodes: controls.map(({ control }) => control.node),
      show(list) {
        for (const { characteristic, control } of controls) control.node.hidden = !list.includes(characteristic);
        // One setpoint per mode with a single target: "Heat to" or "Cool to" rather than "Set to".
        const single = controls.find((one) => one.characteristic === parts.single);
        if (single) {
          single.control.node.querySelector(".sp-value span").textContent = { heat: t("Heat to"), cool: t("Cool to") }[parts.mode()] ?? t("Set to");
          single.control.retarget(["heat", "cool"].includes(parts.mode()) ? parts.mode() : null);
        }
      },
    };
  }

  /// The modes a climate service offers, as a segmented control (Auto, Heat, Cool; Off for a thermostat).
  function climateModes(ctx, parts) {
    if (!canWrite(parts.target)) return null;
    const values = parts.target.validValues || enumLabels[parts.target.type].map((_, i) => i);
    const order = parts.heaterCooler ? [0, 1, 2] : [0, 3, 1, 2];
    const options = order.filter((v) => values.includes(v)).map((value) => ({ value, label: labelFor(parts.target.type, value) }));
    if (options.length < 2) return null;
    const control = segmented(options, t("Mode"), (v) => ctx.write(parts.service, parts.target, v));
    ctx.watch(() => control.set(parts.target.value));
    return control.node;
  }

  /// The current temperature stays in the centre; the handle writes the selected target.
  function climateDial(ctx, parts, targets, current) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 200 200");
    svg.setAttribute("class", "climate-dial");
    const at = value => { const a = (135 + 270 * value) * Math.PI / 180; return [100 + 86 * Math.cos(a), 100 + 86 * Math.sin(a)]; };
    const arc = value => { const a = at(0), b = at(Math.max(.0001, value)); return `M${a} A86 86 0 ${value > 2/3 ? 1 : 0} 1 ${b}`; };
    svg.innerHTML = `<path class="gauge-track" d="${arc(1)}"/><path class="gauge-band"/><circle class="gauge-dot" r="7"/><text class="gauge-value" x="100" y="96" text-anchor="middle"></text><text class="gauge-caption" x="100" y="122" text-anchor="middle"></text><text class="climate-target-label gauge-caption" x="100" y="151" text-anchor="middle"></text>`;
    const [band, dot, valueText, caption, targetText] = [".gauge-band", ".gauge-dot", ".gauge-value", ".gauge-caption", ".climate-target-label"].map(s => svg.querySelector(s));
    caption.textContent = t("Inside");
    const selected = () => targets().filter(canWrite).at(-1);
    let pending = null, box = null;
    const bounds = c => [c.minValue ?? 10, c.maxValue ?? 35, c.minStep || .5];
    /// The handle and band only: what a drag moves.
    const paintHandle = (c) => {
      const [min,max] = bounds(c), target = pending ?? numberOf(c), share = clamp((target-min)/(max-min),0,1);
      for (const [key,v] of Object.entries({min,max,now:target})) svg.setAttribute(`aria-value${key}`,v);
      const [x,y] = at(share);
      dot.setAttribute("cx",x); dot.setAttribute("cy",y);
      band.setAttribute("d",arc(share));
    };
    const paint = () => {
      const shown = targets(), c = shown.filter(canWrite).at(-1), value = current();
      svg.classList.toggle("is-off", parts.mode() === "off");
      svg.dataset.mode = parts.mode();
      valueText.textContent = value === null ? "–" : degrees(+value.toFixed(1));
      // Where it is going, in the mode's colour (style.css), as the small tile writes it.
      targetText.textContent = shown.length ? `→ ${shown.map(c => degrees(numberOf(c))).join("–")}` : "";
      svg.setAttribute("role", c ? "slider" : "img");
      svg.setAttribute("aria-label", c ? t("Target temperature") : t("Inside"));
      svg.tabIndex = c ? 0 : -1;
      dot.style.display = c ? "" : "none";
      if (c) paintHandle(c); else band.setAttribute("d", "");
    };
    const commit = value => { const c = selected(); if (c) ctx.write(parts.service,c,value); };
    const fromPointer = event => {
      const c = selected(); if (!c || !box) return;
      let angle = Math.atan2(event.clientY-box.top-box.height/2,event.clientX-box.left-box.width/2)*180/Math.PI;
      angle = (angle-135+360)%360;
      if (angle>270) angle = angle>315 ? 0 : 270;
      const [min,max,step] = bounds(c);
      const next = snap(min+(max-min)*angle/270,min,max,step);
      if (next !== pending) { pending = next; paintHandle(c); }
    };
    svg.addEventListener("pointerdown", e => { if(e.button!==0 || !selected()) return; e.preventDefault(); svg.setPointerCapture(e.pointerId); box = svg.getBoundingClientRect(); fromPointer(e); });
    svg.addEventListener("pointermove", e => { if(svg.hasPointerCapture(e.pointerId)) fromPointer(e); });
    svg.addEventListener("pointerup", e => { if(pending===null) return; const value=pending; pending=null; svg.releasePointerCapture(e.pointerId); commit(value); });
    svg.addEventListener("pointercancel", () => { pending=null; paint(); });
    svg.addEventListener("keydown", e => {
      const c=selected(); if(!c) return; const [min,max,step]=bounds(c);
      const delta={ArrowUp:step,ArrowRight:step,ArrowDown:-step,ArrowLeft:-step,PageUp:step*4,PageDown:-step*4}[e.key];
      if(delta===undefined && e.key!=="Home" && e.key!=="End") return;
      e.preventDefault(); commit(e.key==="Home"?min:e.key==="End"?max:snap(numberOf(c)+delta,min,max,step));
    });
    ctx.watch(paint);
    return svg;
  }

  /// A power station's output as a chip: held to turn off (what it powers goes dark), a tap to turn on.
  function outputChip(ctx, service, characteristic, name) {
    ctx.use(characteristic);
    const turn = (on) => ctx.write(service, characteristic, onValue(characteristic, on), { held: true });
    const control = hold(name, () => turn(false), { armed: () => isOn(characteristic), onTap: () => turn(true), className: "chip hold-chip", actionIcon: "power" });
    ctx.watch(() => {
      const on = isOn(characteristic);
      control.node.setAttribute("aria-pressed", String(on));
      control.node.setAttribute("aria-label", on ? t("Hold to turn off {output}", { output: name }) : t("Turn on {output}", { output: name }));
      control.node.title = control.node.getAttribute("aria-label");
    });
    return control.node;
  }

  /// A thermostat inside another accessory's card (a purifier's heater): its modes and setpoint.
  function climateBlock(ctx, service, name) {
    const parts = climateParts(ctx, service);
    const points = setpointControls(ctx, parts);
    const now = el("span", { class: "muted" });
    ctx.watch(() => {
      points.show(parts.setpoints(parts.mode() === "off" ? parts.lastMode() : parts.mode()));
      now.textContent = typeof parts.current?.value === "number" && parts.current.value > -40 ? t("{temperature} now", { temperature: degrees(+parts.current.value.toFixed(1)) }) : "";
    });
    const power = parts.active ? toggle(t("{name}: on", { name }), (v) => ctx.write(service, parts.active, v ? 1 : 0)) : null;
    if (power) ctx.watch(() => power.set(isOn(parts.active)));
    return el("div", { class: "w-block" },
      el("div", { class: "w-row" }, el("span", { class: "w-label" }, name, " ", now), power?.node ?? null),
      climateModes(ctx, parts), el("div", { class: "setpoints row-setpoints" }, points.nodes));
  }

  // ---- Locks and doors ---------------------------------------------------------------------------------

  /// A lock: its state, a hold to unlock, a tap to lock.
  function lockRow(ctx, service, name) {
    const current = ctx.take(service, "Lock Current State"), target = ctx.take(service, "Lock Target State");
    const state = pill();
    const unlock = canWrite(target) ? hold(t("Hold to unlock"), () => ctx.write(service, target, 0, { held: true })) : null;
    const lock = canWrite(target) ? el("button", { actionIcon: "lock", type: "button", class: "w-button", text: t("Lock"), onclick: () => ctx.write(service, target, 1, { held: true }) }) : null;
    ctx.watch(() => {
      const value = numberOf(current, numberOf(target, 3));
      state.textContent = labelFor(current.type, value);
      state.className = `pill ${value === 1 ? "ok" : value === 2 ? "bad" : "warn"}`;
      if (unlock) unlock.node.hidden = numberOf(target) === 0;
      if (lock) lock.hidden = numberOf(target) !== 0;
    });
    return el("div", { class: "lock-row" }, el("div", { class: "lock-name" }, el("strong", { text: name }), state), unlock?.node ?? null, lock);
  }

  // ---- The widgets ------------------------------------------------------------------------------------
  // Each: its `name` (the kind a default size is kept for), the service types it draws, its default `size`
  // (or a function of the accessory), and build(ctx, primary, size). The size is "small", "medium" or "large",
  // the fixed boxes of the wall, or "full", every control, in the sheet. build answers
  //   body        the nodes under the header (medium, large, full); side, in full, the nodes beside them
  //   facets      in full, the other services, as facets() makes them
  //   power       { service, characteristic, big }: the switch in the header
  //   status()    [text, tone]: the line under the name
  //   on()        whether the tile is lit; color() a light's colour for it; tone the tile's colour
  //   hero()      a small tile's figure (its temperature, its brightness)
  //   tap()       a small tile's action, tapLabel() what it does; without, a tap opens the full view
  //   hold        { armed(), confirm(), tap(), verb() }: a small tile held to confirm (opening a gate)
  //   shade()     a shutter's closed share, drawn on its small tile

  const widgets = [];
  const register = (widget) => widgets.push(widget);
  const sizes = ["small", "medium", "large", "xlarge"];

  // Which service an accessory is drawn by, when none says it is primary: the first of these.
  const rank = ["Television", "HeaterCooler", "Thermostat", "AirPurifier", "SecuritySystem", "GarageDoorOpener", "LockMechanism", "WindowCovering",
    "Door", "Window", "Valve", "Fanv2", "Fan", "Lightbulb", "Outlet", "Switch", ...Object.keys(readings)];
  function primaryOf(ctx) {
    const candidates = ctx.services.filter((service) => !quietServices.has(service.type));
    // A power station stands on its battery in the Home app, but its outputs are what a tile controls: the first of
    // them (its sockets before its light); a station with none is drawn by its battery.
    if (isStation(ctx)) {
      const outputs = groupMembers(ctx);
      if (outputs.length) return outputs.find((service) => service.type !== "Lightbulb");
    }
    const flagged = candidates.find((service) => service.primary);
    if (flagged) return flagged;
    const order = (service) => { const index = rank.indexOf(service.type); return index < 0 ? rank.length : index; };
    return [...candidates].sort((a, b) => order(a) - order(b))[0];
  }

  /// Chips for the bools of a service a widget offers as options (Swing, Child lock).
  const optionChips = (ctx, service) => [...swingChips(ctx, service), chipFor(ctx, service, ctx.char(service, "Lock Physical Controls"), t("Child lock"))].filter(Boolean);
  const chipRow = (nodes) => nodes.length ? el("div", { class: "chips" }, nodes) : null;
  const row = (label, ...nodes) => el("div", { class: "w-row" }, label ? el("span", { class: "w-label", text: label }) : null, ...nodes);

  /// A switch of a group as a tile of its own: its name and state; a tap toggles it.
  function miniToggle(ctx, service, characteristic, name) {
    ctx.use(characteristic);
    const state = el("span");
    const node = el("button", { type: "button", class: "mini-toggle", onclick: () => ctx.write(service, characteristic, onValue(characteristic, !isOn(characteristic))) }, el("b", { text: name }), state);
    ctx.watch(() => { node.setAttribute("aria-pressed", String(isOn(characteristic))); state.textContent = isOn(characteristic) ? t("On") : t("Off"); });
    return node;
  }

  /// The readings of an accessory's sensors as one line ("21.4 °C · 48 % · air good").
  function readingLine(ctx, handled = []) {
    const list = ctx.services.filter((s) => readings[s.type] && !handled.includes(s)).map((s) => reading(ctx, s)).filter(Boolean);
    const filter = ctx.char(ctx.find("FilterMaintenance"), "Filter Life Level");
    const node = el("div", { class: "w-line" });
    ctx.watch(() => {
      const parts = list.map((one) => { const v = one.value(); return `${v.text}${v.unit ? ` ${v.unit}` : ""}`; });
      if (filter) parts.push(t("filter {percent} %", { percent: Math.round(numberOf(filter)) }));
      node.textContent = parts.join(" · ");
    });
    return list.length || filter ? node : null;
  }

  /// A power station: an accessory that stands on its battery (its primary service) and switches outputs.
  const isStation = (ctx) => ctx.services.some((s) => s.type === "Battery" && s.primary);

  /// The services a group of switches shows: switches and outlets, and a power station's light with its battery left
  /// out; none when something else is there.
  function groupMembers(ctx) {
    const station = isStation(ctx);
    const shown = ctx.services.filter((s) => !quietServices.has(s.type) && !(station && s.type === "Battery"));
    const member = (s) => s.type === "Switch" || s.type === "Outlet" || (station && s.type === "Lightbulb");
    return shown.every(member) && shown.some((s) => s.type !== "Lightbulb") ? shown : [];
  }

  register({
    name: "switch-group", types: ["Switch", "Outlet"], icon: "switch", tone: "green", size: "medium",
    // An accessory of switches (a chime's speakers, a remote's buttons), or a power station's outputs (one standing on
    // its battery: its sockets and its light): chips, or a tile each, and the battery's level on the status line.
    match: (ctx) => {
      const shown = groupMembers(ctx);
      return shown.length >= 2 && shown.every((s) => canWrite(ctx.char(s, "On")) && !ctx.char(s, "On").security);
    },
    build(ctx, primary, size) {
      const switches = groupMembers(ctx);
      const ons = switches.map((s) => ctx.char(s, "On"));
      const count = () => ons.filter(isOn).length;
      const level = isStation(ctx) ? ctx.take(ctx.find("Battery"), "Battery Level") : null;

      const battery = level ? ctx.find("Battery") : null;
      const charging = battery ? ctx.take(battery, "Charging State") : null;
      const low = battery ? ctx.take(battery, "Status Low Battery") : null;
      const gauge = battery ? batteryGauge(t("Battery"), batteryGraphic()) : null;
      if (gauge) ctx.watch(() => gauge.set(clamp(Math.round(numberOf(level)), 0, 100), charging?.value === 1, isOn(low)));

      const body = size === "full" || (size === "large" && !gauge)
        ? [el("div", { class: "toggles" }, switches.map((s, i) => miniToggle(ctx, s, ons[i], shortName(ctx.accessory, s))))]
        : [chipRow(switches.map((s, i) => gauge ? outputChip(ctx, s, ons[i], shortName(ctx.accessory, s)) : chipFor(ctx, s, ons[i], shortName(ctx.accessory, s), "power")))];
      return {
        // A power station's figure is its battery; a group's, how many are on.
        background: gauge?.background,
        body: gauge && size !== "small" ? [el("div", { class: "station-controls" }, gauge.node, ...body)] : body,
        hero: () => gauge ? gauge.node : `${count()}/${ons.length}`,
        status: () => gauge && size === "small" && !ctx.tall ? [""] : [count() ? t("{n} of {total} on", { n: count(), total: ons.length }) : t("All off")],
        on: () => count() > 0,
      };
    },
  });

  register({
    name: "television", types: ["Television"], icon: "tv", tone: "blue", size: "xlarge",
    build(ctx, primary, size) {
      const active = ctx.take(primary, "Active");
      const remoteKey = ctx.take(primary, "Remote Key");
      const input = ctx.take(primary, "Active Identifier");
      const speaker = ctx.find("TelevisionSpeaker");
      const volume = ctx.char(speaker, "Volume Selector"), mute = ctx.char(speaker, "Mute");
      if (speaker) ctx.useAll(speaker);
      const remote = () => {
        if (!canWrite(remoteKey) || !window.HomeswiftRemote) return null;
        const homeKitKeys = { up: 4, down: 5, left: 6, right: 7, select: 8, back: 9, playPause: 11, info: 15 };
        const actions = [...Object.keys(homeKitKeys), ...(canWrite(volume) ? ["volumeUp", "volumeDown"] : []), ...(canWrite(mute) ? ["mute"] : [])];
        return el("div", { class: "card-remote" }, HomeswiftRemote.build({
          actions, label: t("Remote for {name}", { name: ctx.accessory.name }),
          send: (action) => {
            if (action in homeKitKeys) return ctx.send(primary, remoteKey, homeKitKeys[action]);
            if (action === "volumeUp" || action === "volumeDown") return ctx.send(speaker, volume, action === "volumeUp" ? 0 : 1);
            return ctx.write(speaker, mute, !isOn(mute));
          },
        }));
      };
      const picker = () => canWrite(input) ? inputPicker(ctx, primary, input) : null;
      const inputName = () => {
        const chosen = ctx.accessory.services.find((s) => s.type === "InputSource" && ctx.char(s, "Identifier")?.value === input?.value);
        return chosen ? ctx.char(chosen, "Configured Name")?.value || chosen.name : null;
      };
      const volumeKeys = () => canWrite(volume) ? ["minus", "plus"].map((glyph, i) => el("button", { type: "button", class: "round", "aria-label": i ? t("Volume up") : t("Volume down"),
        onclick: () => ctx.send(speaker, volume, i ? 0 : 1).catch((e) => ctx.flash(e.message)) }, icon(glyph))) : [];
      const parts = {
        power: canWrite(active) ? { service: primary, characteristic: active } : null,
        status: () => isOn(active) ? [inputName() ? t("On · {input}", { input: inputName() }) : t("On")] : [t("Off")],
        on: () => isOn(active),
        tap: canWrite(active) ? () => ctx.write(primary, active, isOn(active) ? 0 : 1) : null,
      };
      if (size === "medium") parts.body = [el("div", { class: "w-row" }, picker(), el("div", { class: "w-keys" }, volumeKeys(), canWrite(mute) ? chipFor(ctx, speaker, mute, t("Mute")) : null))];
      if (size === "large") parts.body = [remote(), input ? row(t("Input"), picker()) : null].filter(Boolean);
      if (size === "full") Object.assign(parts, { body: [remote()].filter(Boolean), side: input ? [row(t("Input"), picker())] : [], facets: facets(ctx, [primary, speaker]) });
      return parts;
    },
  });

  register({
    // Drawn at the wall's own four sizes (`wallSizes`), with no summary layout: a climate tile keeps its dial.
    name: "climate", types: ["HeaterCooler", "Thermostat"], icon: "thermo", size: "xlarge", wallSizes: true,
    build(ctx, primary, size) {
      const parts = climateParts(ctx, primary);
      const now = () => typeof parts.current?.value === "number" ? parts.current.value : null;
      const thermostatModes = parts.target?.validValues || [0, 1, 2, 3];
      // Off at load, the last mode is unknown: resume in Auto where the thermostat has it, never forcing heat or cool.
      let resumeState = thermostatModes.includes(3) ? 3 : thermostatModes.find(value => value > 0);
      const mode = () => parts.mode();
      ctx.watch(() => {
        if (!parts.heaterCooler && numberOf(parts.target) > 0) resumeState = numberOf(parts.target);
      });
      const shownMode = () => mode() === "off"
        ? parts.heaterCooler ? parts.lastMode() : ["off", "heat", "cool", "auto"][resumeState] ?? "off"
        : mode();
      const modeWords = { off: t("off"), heat: t("heat"), cool: t("cool"), auto: t("auto") };
      const built = {
        // On is the mode, not Active alone; a thermostat without Active turns off and back on through its target state.
        power: canWrite(parts.active) ? { service: primary, characteristic: parts.active, isOn: () => mode() !== "off" }
          : !parts.heaterCooler && canWrite(parts.target) && thermostatModes.includes(0) && resumeState !== undefined
            ? { isOn: () => mode() !== "off", write: (on) => ctx.write(primary, parts.target, on ? resumeState : 0) } : null,
        tone: () => ({ heat: "heat", cool: "blue", auto: "green" })[shownMode()] ?? "teal",
        on: () => mode() !== "off",
        hero: () => now() === null ? "" : el("span", {}, degrees(+now().toFixed(1)), el("small", { text: modeWords[mode()] ?? mode() })),
        tap: canWrite(parts.active) ? () => ctx.write(primary, parts.active, isOn(parts.active) ? 0 : 1) : null,
        status() {
          const inside = now() === null ? "" : t("{temperature} inside", { temperature: degrees(+now().toFixed(1)) });
          if (mode() === "off") return [inside ? t("Off · {inside}", { inside }) : t("Off")];
          const shown = parts.setpoints(mode());
          const working = parts.working();
          if (shown.length === 2) {
            if (working === "heating") return [t("Heating to {temperature}", { temperature: degrees(numberOf(shown[0])) }), "heat"];
            if (working === "cooling") return [t("Cooling to {temperature}", { temperature: degrees(numberOf(shown[1])) }), "cool"];
            return [t("Keeping {low}–{high}", { low: degrees(numberOf(shown[0])), high: degrees(numberOf(shown[1])) }), "auto"];
          }
          const target = shown[0] ? degrees(numberOf(shown[0])) : "";
          if (working === "heating") return [t("Heating to {temperature}", { temperature: target }), "heat"];
          if (working === "cooling") return [t("Cooling to {temperature}", { temperature: target }), "cool"];
          const idle = { heat: t("Idle · heat to {temperature}", { temperature: target }), cool: t("Idle · cool to {temperature}", { temperature: target }) };
          return [idle[mode()] ?? t("Idle · auto to {temperature}", { temperature: target })];
        },
      };
      const points = setpointControls(ctx, parts);
      const targets = () => parts.setpoints(shownMode());
      if (size === "small") {
        // The reading, then where it is going on the same line, in the mode's colour: "19.5° → 21.5°"; off, the word.
        const current = el("b"), target = el("span", { class: "climate-goal" });
        ctx.watch(() => {
          const off = mode() === "off", shown = targets();
          current.textContent = now() === null ? "–" : degrees(+now().toFixed(1));
          target.textContent = off || !shown.length ? t("Off") : `→ ${shown.map(c => degrees(numberOf(c))).join("–")}`;
          target.dataset.mode = off ? "off" : mode();
          target.setAttribute("aria-label", off ? t("Off") : t("Target {temperature}", { temperature: shown.map(c => degrees(numberOf(c))).join(" – ") }));
        });
        built.body = [el("div", { class: "climate-compact" }, current, target)];
        return built;
      }
      const dial = climateDial(ctx, parts, targets, now);
      ctx.watch(() => points.show(targets()));
      const dashboard = el("div", { class: "climate-dashboard" },
        size === "medium" ? null : el("div", { class: "setpoints" }, points.nodes), dial);
      const modes = size === "medium" ? null : climateModes(ctx, parts);
      if (modes) modes.classList.add("climate-modes");
      if (size === "large" && modes) dashboard.append(modes);
      built.body = [dashboard, size === "large" ? null : modes].filter(Boolean);
      if (size === "large" || size === "xlarge" || size === "full") {
        const speed = ctx.take(primary, "Rotation Speed");
        const swings = swingChips(ctx, primary, true);
        for (const button of swings) button.classList.add("climate-swing");
        const speedNode = canWrite(speed) ? speedControl(ctx, primary, speed, null, true) : null;
        if (speedNode || swings.length) built.body.push(el("div", { class: "climate-airflow" }, speedNode, chipRow(swings)));
        const lock = chipFor(ctx, primary, ctx.char(primary, "Lock Physical Controls"), t("Child lock"));
        if (lock) built.body.push(chipRow([lock]));
      }
      if (size === "full") built.facets = facets(ctx, [primary]);
      return built;
    },
  });

  register({
    name: "air-purifier", types: ["AirPurifier"], icon: "wind", tone: "teal", size: "xlarge",
    build(ctx, primary, size) {
      const active = ctx.take(primary, "Active"), state = ctx.take(primary, "Current Air Purifier State");
      const target = ctx.char(primary, "Target Air Purifier State"), speed = ctx.take(primary, "Rotation Speed");
      const quality = ctx.char(ctx.find("AirQualitySensor"), "Air Quality");
      const built = {
        power: canWrite(active) ? { service: primary, characteristic: active } : null,
        on: () => isOn(active),
        tap: canWrite(active) ? () => ctx.write(primary, active, isOn(active) ? 0 : 1) : null,
        hero: () => quality ? el("span", { class: "w-hero-word" }, labelFor(quality.type, quality.value)) : speed && isOn(active) ? `${num(numberOf(speed))}%` : "",
        status() {
          if (!isOn(active)) return [quality ? t("Off · air {quality}", { quality: labelFor(quality.type, quality.value).toLowerCase() }) : t("Off")];
          const how = target && numberOf(target) === 1 ? t("auto") : speed ? `${num(numberOf(speed))} %` : "";
          return numberOf(state) === 2 ? [how ? t("Purifying · {how}", { how }) : t("Purifying"), "ok"] : [t("Idle")];
        },
      };
      if (size === "small") return built;
      const speedNode = canWrite(speed) ? speedControl(ctx, primary, speed, "linear-gradient(90deg, #8fe3da, #1c9c91)") : null;
      if (size === "medium") { built.body = [speedNode ?? modeControl(ctx, primary, target, t("Mode")), readingLine(ctx)].filter(Boolean); return built; }
      const mode = modeControl(ctx, primary, target, t("Mode"));
      const chips = optionChips(ctx, primary);
      if (size === "large") {
        const f = facets(ctx, [primary]);
        built.body = [mode, speedNode, f.readouts.length ? el("div", { class: "readouts four" }, f.readouts.slice(0, 4)) : null, f.meters[0] ?? null, chipRow([...chips, ...f.chips])].filter(Boolean);
        return built;
      }
      built.body = [mode, speedNode, chipRow(chips)].filter(Boolean);
      built.facets = facets(ctx, [primary]);
      return built;
    },
  });

  register({
    name: "fan", types: ["Fanv2", "Fan"], icon: "fan", tone: "teal", size: "medium",
    build(ctx, primary, size) {
      const power = ctx.take(primary, "Active") || ctx.take(primary, "On");
      const speed = ctx.take(primary, "Rotation Speed");
      ctx.take(primary, "Current Fan State");
      const built = {
        power: canWrite(power) ? { service: primary, characteristic: power } : null,
        on: () => isOn(power), hero: () => speed && isOn(power) ? `${num(numberOf(speed))}%` : "",
        tap: canWrite(power) ? () => ctx.write(primary, power, onValue(power, !isOn(power))) : null,
        status: () => isOn(power) ? [speed ? t("On · {speed} %", { speed: numberOf(speed) }) : t("On")] : [t("Off")],
      };
      const speedNode = canWrite(speed) ? speedControl(ctx, primary, speed) : null;
      if (size === "medium") built.body = [speedNode ?? chipRow(optionChips(ctx, primary))].filter(Boolean);
      if (size === "large" || size === "full") {
        built.body = [speedNode, modeControl(ctx, primary, ctx.char(primary, "Target Fan State"), t("Mode")),
          modeControl(ctx, primary, ctx.char(primary, "Rotation Direction"), t("Direction")), chipRow(optionChips(ctx, primary))].filter(Boolean);
      }
      if (size === "full") built.facets = facets(ctx, [primary]);
      return built;
    },
  });

  /// What holding a light's tile picks from: its colours when it can be given a hue, its whites when it can be given a
  /// colour temperature (the white slider's range), both when it has both; null for a light with neither.
  function lightPicks(ctx, service, on, light) {
    const turnOn = () => { if (!isOn(on)) ctx.write(service, on, onValue(on, true)); };
    // A colour picked on the wheel is kept among the swatches (rememberPick).
    const color = light.pickColor ? { pick: (h, s) => { light.pickColor(h, s); rememberPick(h, s); turnOn(); } } : null;
    const white = light.pickWhite ? { ...light.whiteRange, pick: (k) => { light.pickWhite(k); turnOn(); } } : null;
    // A paused plugin's light, or one that does not answer, takes no colour: a hold is a tap, which says why.
    return color || white ? { color, white, available: () => answers(ctx.accessory) } : null;
  }

  register({
    name: "light", types: ["Lightbulb"], icon: "bulb", tone: "light",
    size: (ctx, primary) => canWrite(ctx.char(primary, "Brightness")) || canWrite(ctx.char(primary, "Hue")) || canWrite(ctx.char(primary, "Color Temperature")) ? "medium" : "small",
    match: (ctx, primary) => canWrite(ctx.char(primary, "On")),
    build(ctx, primary, size) {
      const on = ctx.take(primary, "On");
      const brightness = ctx.char(primary, "Brightness");
      const light = lightParts(ctx, primary);
      const built = {
        power: { service: primary, characteristic: on },
        tap: () => ctx.write(primary, on, onValue(on, !isOn(on))),
        // Held, a picker of its colours, its whites or both (colourWheel): the one picked, and the light on.
        wheel: lightPicks(ctx, primary, on, light),
        on: () => isOn(on), color: light.color,
        hero: () => brightness && isOn(on) ? `${num(numberOf(brightness))}%` : "",
        status: () => isOn(on) ? [[brightness ? t("On · {brightness} %", { brightness: numberOf(brightness) }) : t("On"), light.modeLabel(), light.reportedTemperature()].filter(Boolean).join(" · ")] : [t("Off")],
      };
      // A white-only light's Adaptive control sits beside its white slider.
      const whiteRow = (options) => light.white ? (light.adaptive ? el("div", { class: "w-row" }, el("div", { class: "w-grow" }, light.white(options)), light.adaptive("round")) : light.white(options)) : null;
      if (ctx.tall) {
        const brightness = light.brightness?.({ compact: true });
        const colours = light.swatches?.({ compact: true });
        built.middle = colours ? el("div", { class: "light-shortcuts" }, brightness, colours) : brightness;
      }
      if (size === "medium") {
        const white = light.swatches
          ? light.white?.({ thin: true })
          : whiteRow({ thin: true });
        built.body = [light.brightness?.(), white, light.swatches?.()].filter(Boolean);
      }
      if (size === "large") {
        // With colours: the brightness and the white across the tile, every colour under them. Without: a tall
        // brightness beside a tall white (and the Adaptive chip).
        if (light.swatches) built.body = [el("div", { class: "light-full" }, [light.brightness?.(), light.white?.(), light.swatches({ more: true })].filter(Boolean))];
        else built.body = [el("div", { class: "light-large" }, light.brightness?.({ vertical: true }), el("div", { class: "light-tall" }, [light.white?.({ vertical: true }), light.adaptive?.("chip")].filter(Boolean)))];
      }
      if (size === "full") Object.assign(built, { body: lightBody(ctx, primary).nodes, facets: facets(ctx, [primary]) });
      return built;
    },
  });

  register({
    name: "cover", types: ["WindowCovering", "Door", "Window"], icon: "blind", tone: "blue", size: "small",
    match: (ctx, primary) => canWrite(ctx.char(primary, "Target Position")),
    build(ctx, primary, size) {
      const current = ctx.take(primary, "Current Position"), target = ctx.take(primary, "Target Position");
      const state = ctx.take(primary, "Position State"), obstruction = ctx.take(primary, "Obstruction Detected");
      const hold = ctx.take(primary, "Hold Position");
      const min = target.minValue ?? 0, max = target.maxValue ?? 100, step = target.minStep || 1;
      const position = () => numberOf(current, numberOf(target));
      // Where this page sent the shutter: shown until it gets there, stops on the way, is sent elsewhere or two
      // minutes pass, as the Home app does, rather than each position it reports on its way.
      let goal = null;
      const go = async (value) => {
        goal = { value, since: Date.now(), moved: false };
        await ctx.write(primary, target, value);
        // Refused: the write put the target back.
        if (goal?.value === value && numberOf(target) !== value) { goal = null; ctx.paint(); }
      };
      const shown = () => {
        if (goal) {
          const moving = numberOf(state, 2) !== 2;
          if (moving) goal.moved = true;
          if (Math.abs(position() - goal.value) <= step || (goal.moved && !moving) || numberOf(target, goal.value) !== goal.value
            || Date.now() - goal.since > 120_000) goal = null;
        }
        return goal ? goal.value : position();
      };
      const built = {
        tap: () => go(shown() > min ? min : max),
        tapLabel: () => shown() > min ? t("close") : t("open"),
        on: () => shown() > min, hero: () => `${shown()}%`, shade: () => 100 - (shown() - min) / (max - min) * 100,
        // The small tile slides: dragged down it closes, up it opens, written when let go.
        slide: { min, max, step, value: shown, commit: go },
        status() {
          if (isOn(obstruction)) return [t("Obstructed"), "warn"];
          const moving = numberOf(state, 2);
          const p = shown();
          if (moving === 1 || (moving === 2 && goal && goal.value > position())) return [t("Opening…"), "cool"];
          if (moving === 0 || (moving === 2 && goal && goal.value < position())) return [t("Closing…"), "cool"];
          return [p <= min ? t("Closed") : p >= max ? t("Open") : t("Open · {position} %", { position: p })];
        },
      };
      if (size === "small") return built;
      // Stop: Hold Position where it has one, else the position it is at as the target.
      const buttons = [["up", t("Open [action]"), () => go(max)],
        ["stop", t("Stop"), () => { goal = null; return canWrite(hold) ? ctx.write(primary, hold, true) : go(position()); }],
        ["down", t("Close"), () => go(min)]].map(([glyph, label, act]) => el("button", { type: "button", class: "round", "aria-label": label, title: label, onclick: act }, icon(glyph)));
      const slider = (vertical) => {
        const control = level({ label: t("Position"), min, max, step, format: (v) => `${v} %`, vertical,
          fill: `linear-gradient(${vertical ? "0deg" : "90deg"}, #4aa3ff, #a8dbff)` }, go);
        ctx.watch(() => control.set(numberOf(target, position())));
        return control.node;
      };
      const tilts = ["Target Horizontal Tilt Angle", "Target Vertical Tilt Angle"].map((type) => ctx.take(primary, type)).filter(canWrite).map((tilt) => {
        const one = level({ label: t("Tilt"), min: tilt.minValue ?? -90, max: tilt.maxValue ?? 90, step: tilt.minStep || 1, format: (v) => `${v}°`, thin: true }, (v) => ctx.write(primary, tilt, v));
        ctx.watch(() => one.set(numberOf(tilt)));
        return one.node;
      });
      for (const type of ["Current Horizontal Tilt Angle", "Current Vertical Tilt Angle"]) ctx.take(primary, type);
      // The larger tiles are the shutter's window: the tile itself is dragged (frame's shade), beside its buttons.
      if (size === "medium") built.body = [el("div", { class: "w-row cover-keys" }, ...buttons)];
      if (size === "large") built.body = [el("div", { class: "cover-large" }, el("div", { class: "cover-buttons" }, buttons, tilts))];
      if (size === "full") Object.assign(built, { body: [slider(false), el("div", { class: "w-keys" }, buttons), ...tilts], facets: facets(ctx, [primary]) });
      return built;
    },
  });

  /// A small tile held to confirm, for what opens or unlocks; tapped, it does the safe thing.
  register({
    name: "garage-door", types: ["GarageDoorOpener"], icon: "gate", tone: "violet", size: "medium",
    build(ctx, primary, size) {
      const current = ctx.take(primary, "Current Door State"), target = ctx.take(primary, "Target Door State");
      const obstruction = ctx.take(primary, "Obstruction Detected");
      const doorState = () => numberOf(current, numberOf(target, 1));
      const asked = () => numberOf(target, 1);
      const locks = ctx.all("LockMechanism").filter((s) => ctx.char(s, "Lock Current State"));
      const unlocked = () => locks.filter((s) => numberOf(ctx.char(s, "Lock Current State"), 1) !== 1);
      const openIt = () => ctx.write(primary, target, 0, { held: true }), closeIt = () => ctx.write(primary, target, 1, { held: true });
      const built = {
        on: () => doorState() !== 1 || unlocked().length > 0,
        hero: () => icon("lock"),
        hold: canWrite(target) ? { armed: () => asked() === 1, confirm: openIt, tap: () => { if (asked() === 0) closeIt(); }, verb: () => asked() === 1 ? t("hold to open") : t("close") } : null,
        status() {
          const now = doorState();
          const moving = asked() !== now && now <= 1;
          if (isOn(obstruction)) return [t("Obstructed"), "warn"];
          if (moving) return [asked() === 0 ? t("Opening…") : t("Closing…"), "warn"];
          const door = labelFor(current.type, now);
          const names = unlocked().map((s) => shortName(ctx.accessory, s).toLowerCase());
          if (now === 1 && !names.length) return [locks.length ? t("Closed and locked") : t("Closed"), "ok"];
          return [names.length ? t("{state} · {names} unlocked", { state: door, names: names.join(", ") }) : door, "warn"];
        },
      };
      if (size === "small") return built;
      const big = el("b", { class: "w-state" });
      const warning = pill(t("Obstructed"), "bad");
      const open = canWrite(target) ? hold(t("Hold to open"), openIt) : null;
      const close = canWrite(target) ? el("button", { actionIcon: "close", type: "button", class: "w-button", text: t("Close"), onclick: closeIt }) : null;
      ctx.watch(() => {
        big.textContent = labelFor(current.type, doorState());
        warning.hidden = !isOn(obstruction);
        if (open) open.node.hidden = asked() === 0;
        if (close) close.hidden = asked() !== 0;
      });
      const actions = el("div", { class: "w-actions" }, open?.node ?? null, close);
      if (size === "medium") { built.body = [el("div", { class: "w-row" }, el("div", { class: "big-state" }, big, warning), actions)]; return built; }
      const lockRows = locks.map((s) => lockRow(ctx, s, shortName(ctx.accessory, s)));
      built.body = [el("div", { class: "big-state" }, big, warning), actions, ...lockRows];
      const f = facets(ctx, [primary, ...locks]);
      if (size === "large") built.body.push(...(f.readouts.length ? [el("div", { class: "readouts" }, f.readouts.slice(0, 2))] : []));
      else built.facets = f;
      return built;
    },
  });

  register({
    name: "lock", types: ["LockMechanism"], icon: "lock", tone: "violet", size: "medium",
    match: (ctx, primary) => !!ctx.char(primary, "Lock Current State"),
    build(ctx, primary, size) {
      const current = ctx.char(primary, "Lock Current State"), target = ctx.char(primary, "Lock Target State");
      const built = {
        on: () => numberOf(current, 1) !== 1,
        hold: canWrite(target) ? { armed: () => numberOf(target, 1) === 1, confirm: () => ctx.write(primary, target, 0, { held: true }),
          tap: () => { if (numberOf(target, 1) === 0) ctx.write(primary, target, 1, { held: true }); }, verb: () => numberOf(target, 1) === 1 ? t("hold to unlock") : t("lock") } : null,
        status: () => { const v = numberOf(current, 3); return [labelFor(current.type, v), v === 1 ? "ok" : "warn"]; },
      };
      ctx.use(current, target);
      if (size === "small") return built;
      const lockNode = lockRow(ctx, primary, "");
      lockNode.querySelector(".lock-name strong")?.remove();
      built.body = [lockNode];
      if (size === "full") built.facets = facets(ctx, [primary]);
      return built;
    },
  });

  register({
    name: "security-system", types: ["SecuritySystem"], icon: "shield", tone: "violet", size: "medium",
    build(ctx, primary, size) {
      const current = ctx.take(primary, "Security System Current State"), target = ctx.take(primary, "Security System Target State");
      const values = target?.validValues || [0, 1, 2, 3];
      const disarm = () => ctx.write(primary, target, 3, { held: true });
      const built = {
        on: () => numberOf(current, 3) !== 3,
        hold: canWrite(target) && values.includes(3) ? { armed: () => numberOf(target, 3) !== 3, confirm: disarm, tap: () => ctx.openFull(), verb: () => numberOf(target, 3) !== 3 ? t("hold to turn off") : t("open") } : null,
        status: () => { const v = numberOf(current, 3); return [v === 4 ? t("Alarm") : v === 3 ? t("Off [alarm]") : t("Armed · {mode}", { mode: labelFor(current.type, v) }), v === 4 ? "bad" : v === 3 ? "" : "ok"]; },
      };
      if (size === "small") return built;
      const big = el("b", { class: "w-state" });
      const arm = canWrite(target) ? el("div", { class: "chips" }, values.filter((v) => v !== 3).map((value) =>
        el("button", { type: "button", class: "chip", text: labelFor(target.type, value), onclick: () => ctx.write(primary, target, value, { held: true }) }))) : null;
      const off = built.hold ? hold(t("Hold to turn off"), disarm) : null;
      ctx.watch(() => {
        big.textContent = labelFor(current.type, numberOf(current, 3));
        if (arm) for (const [i, button] of [...arm.children].entries()) button.setAttribute("aria-pressed", String(values.filter((v) => v !== 3)[i] === numberOf(target)));
        if (off) off.node.hidden = numberOf(target, 3) === 3;
      });
      built.body = size === "medium" ? [el("div", { class: "w-row" }, big, arm), off?.node].filter(Boolean) : [el("div", { class: "big-state" }, big), arm, off?.node].filter(Boolean);
      if (size === "full") built.facets = facets(ctx, [primary]);
      return built;
    },
  });

  register({
    name: "valve", types: ["Valve"], icon: "drop", tone: "blue", size: "medium",
    build(ctx, primary, size) {
      const active = ctx.take(primary, "Active"), inUse = ctx.take(primary, "In Use");
      const set = ctx.take(primary, "Set Duration"), remaining = ctx.take(primary, "Remaining Duration");
      ctx.take(primary, "Valve Type");
      // A valve without durations (no Set Duration, no Remaining Duration) has no time to show: Run or Stop alone.
      const timed = Boolean(set || remaining);
      // Remaining Duration is sent when the valve opens; the page counts down from there.
      let endsAt = null, lastRemaining, wasRunning = false;
      // Active reflects a stop immediately; In Use may arrive later from the device.
      // The countdown runs from the press of Run (Active), not from In Use, which a valve may report a moment later or
      // never; until it does, the status says it is starting. Active reflects a stop at once.
      const running = () => isOn(active);
      const flowing = () => !inUse || isOn(inUse);
      const left = () => endsAt ? Math.max(0, Math.round((endsAt - Date.now()) / 1000)) : numberOf(remaining);
      ctx.watch(() => {
        const on = running();
        // A start counts down the chosen Set Duration: Remaining Duration still holds the last run's figure until the
        // device reports a new one, which then takes over (as on a page opened mid-run).
        const reported = remaining && remaining.value !== lastRemaining && numberOf(remaining) > 0;
        if (on && reported) endsAt = Date.now() + numberOf(remaining) * 1000;
        else if (on && !wasRunning) endsAt = Date.now() + numberOf(set, numberOf(remaining)) * 1000;
        lastRemaining = remaining?.value;
        wasRunning = on;
        if (!on) endsAt = null;
      });
      const minuteDigits = el("b", { class: "valve-flap" });
      const secondDigits = el("b", { class: "valve-flap" });
      const countdown = el("div", { class: "valve-countdown", role: "timer" },
        el("span", { class: "valve-clock-part" }, minuteDigits, el("small", { text: t("Minutes") })),
        el("span", { class: "valve-clock-part" }, secondDigits, el("small", { text: t("Seconds") })));
      ctx.watch(() => {
        const seconds = Math.max(0, Math.floor(running() ? left() : numberOf(set)));
        minuteDigits.textContent = String(Math.floor(seconds / 60)).padStart(2, "0");
        secondDigits.textContent = String(seconds % 60).padStart(2, "0");
        countdown.setAttribute("aria-label", running() ? t("{time} left", { time: clock(seconds) }) : t("for {time}", { time: clock(seconds) }));
      });
      const toggleRun = () => ctx.write(primary, active, isOn(active) ? 0 : 1);
      const built = {
        on: () => running(), tap: toggleRun, tapLabel: () => isOn(active) ? t("stop") : t("run"),
        hero: () => timed && !ctx.tall && running() ? clock(left()) : "",
        middle: ctx.tall && timed ? countdown : null,
        status: () => running() ? (flowing() ? [t("Running"), "cool"] : [t("Starting…"), "cool"]) : [t("Off")],
      };
      // The figures move each second while it runs.
      const ticker = setInterval(() => {
        if (ctx.node && !ctx.node.isConnected && Date.now() - ctx.born > 2000) { clearInterval(ticker); return; }
        if (timed && running()) ctx.paint();
      }, 1000);
      if (size === "small") return built;
      const actionLabel = el("span");
      const action = el("button", { type: "button", actionIcon: "play", onclick: toggleRun }, actionLabel);
      // Run, and under it the duration, beside the countdown.
      const actions = el("div", { class: "valve-actions" }, action);
      const runningControls = el("div", { class: "valve-running-controls" }, ...(timed ? [countdown] : []), actions);
      const runControl = el("div", { class: "valve-run-control" }, runningControls);
      let shownOn;
      ctx.watch(() => {
        const on = isOn(active);
        // The ticker repaints every second: only a change of state touches the button.
        if (on === shownOn) return;
        shownOn = on;
        actionLabel.textContent = on ? t("Stop") : t("Run [valve]");
        // The icon is a CSS mask (`actionIcon`): swap it by redecorating, as there is no SVG child to replace.
        HomeswiftCommon.decorateAction(action, on ? "stop" : "play");
        action.setAttribute("aria-label", on ? t("Stop {name}", { name: ctx.accessory.name }) : t("Run {name} [valve]", { name: ctx.accessory.name }));
      });
      let durations = null;
      if (canWrite(set)) {
        const choices = [120, ...Array.from({ length: 12 }, (_, i) => (i + 1) * 300)]
          .filter((seconds) => seconds >= (set.minValue ?? 0) && seconds <= (set.maxValue ?? 3600));
        const durationLabel = (seconds) => seconds > 0 && seconds % 3600 === 0
          ? t("{n} h", { n: seconds / 3600 })
          : seconds % 60 ? clock(seconds) : t("{n} min", { n: seconds / 60 });
        const control = el("select", { class: "popup valve-duration", "aria-label": t("Duration"),
          onchange: (event) => ctx.write(primary, set, Number(event.target.value)) });
        let displayedDuration;
        ctx.watch(() => {
          const current = numberOf(set);
          if (current === displayedDuration) return;
          displayedDuration = current;
          const available = choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b);
          control.replaceChildren(...available.map((seconds) => el("option", {
            value: String(seconds), text: durationLabel(seconds), selected: seconds === current,
          })));
        });
        durations = control;
        actions.append(control);
      }
      built.body = size === "medium" ? [runControl] : [el("div", { class: "valve" }, runControl)];
      if (size === "full") built.facets = facets(ctx, [primary]);
      return built;
    },
  });

  register({
    name: "toggle", types: ["Switch", "Outlet"],
    match: (ctx, primary) => canWrite(ctx.char(primary, "On")),
    icon: (ctx, primary) => primary.type === "Outlet" ? "outlet" : "switch", tone: "green", size: "small",
    build(ctx, primary, size) {
      const on = ctx.take(primary, "On"), inUse = ctx.take(primary, "Outlet In Use");
      const status = () => isOn(on) ? [isOn(inUse) ? t("On · in use") : t("On")] : [t("Off")];
      const turn = (value) => ctx.write(primary, on, onValue(on, value), { held: true });
      if (on.security) {
        // A plugin's security switch (one that unlocks a door): held to turn on, a tap to turn off.
        const built = { on: () => isOn(on), status, hold: { armed: () => !isOn(on), confirm: () => turn(true), tap: () => { if (isOn(on)) turn(false); }, verb: () => isOn(on) ? t("turn off") : t("hold to turn on") } };
        if (size === "small") return built;
        const turnOn = hold(t("Hold to turn on"), () => turn(true));
        const turnOff = el("button", { actionIcon: "power", type: "button", class: "w-button", text: t("Turn off"), onclick: () => turn(false) });
        ctx.watch(() => { turnOn.node.hidden = isOn(on); turnOff.hidden = !isOn(on); });
        built.body = [turnOn.node, turnOff];
        if (size === "full") built.facets = facets(ctx, [primary]);
        return built;
      }
      const built = {
        power: { service: primary, characteristic: on, big: size === "medium" },
        tap: () => ctx.write(primary, on, onValue(on, !isOn(on))),
        on: () => isOn(on), status,
      };
      if (size === "large") {
        const button = el("button", { type: "button", class: "power-button", "aria-label": t("{name}: power", { name: ctx.accessory.name }), onclick: built.tap }, icon("power"));
        ctx.watch(() => button.setAttribute("aria-pressed", String(isOn(on))));
        built.power = null;
        const f = facets(ctx, [primary]);
        built.body = [button, f.readouts.length ? el("div", { class: "readouts" }, f.readouts.slice(0, 3)) : null, f.meters[0] ?? null, ...f.blocks.slice(0, 2), chipRow(f.chips)].filter(Boolean);
      }
      if (size === "medium") built.body = [];
      if (size === "full") Object.assign(built, { body: [], facets: facets(ctx, [primary]) });
      return built;
    },
  });

  // Presence's Persons and Anyone Home (GLOSSARY.md, "Presence"): occupancy sensors that read as Home or Away, lit while
  // home, a person's glyph or a house's.
  register({
    name: "presence", types: ["OccupancySensor"], match: (ctx) => ctx.accessory.platform === "Presence",
    icon: (ctx) => ctx.accessory.id === "Presence:anyone" ? "house" : "user", tone: "teal", size: "small",
    build(ctx, primary) {
      const occupied = ctx.take(primary, "Occupancy Detected");
      const home = () => occupied?.value === 1 || occupied?.value === true;
      const anyone = ctx.accessory.id === "Presence:anyone";
      const word = () => home() ? (anyone ? t("Someone home") : t("Home [presence]")) : (anyone ? t("Nobody home") : t("Away [presence]"));
      // Anyone Home's name asks the question: its small tile answers Yes or No.
      return { on: home, hero: () => el("span", { class: "w-hero-word" }, word()), status: () => [anyone ? (home() ? t("Yes") : t("No")) : word(), ""] };
    },
  });

  // The weather (the Weather plugin, or any Temperature sensor with Eve's Condition): the temperature and the sky's
  // icon, the condition in words; from medium up the humidity, the wind and the last hour's rain, then the pressure
  // and the UV index. Conditions are Open-Meteo's words in English, translated here.
  const weatherConditions = {
    "Clear sky": [t("Clear sky"), "sun"], "Mainly clear": [t("Mainly clear"), "sun"], "Partly cloudy": [t("Partly cloudy"), "cloud"],
    Overcast: [t("Overcast"), "cloud"], Fog: [t("Fog"), "cloud"], Drizzle: [t("Drizzle"), "rain"], "Freezing drizzle": [t("Freezing drizzle"), "rain"],
    Rain: [t("Rain"), "rain"], "Freezing rain": [t("Freezing rain"), "rain"], Snow: [t("Snow"), "snow"], "Rain showers": [t("Rain showers"), "rain"],
    "Snow showers": [t("Snow showers"), "snow"], Thunderstorm: [t("Thunderstorm"), "rain"], "Thunderstorm with hail": [t("Thunderstorm with hail"), "rain"],
  };
  const weatherOf = (value) => weatherConditions[value] ?? [typeof value === "string" && value !== "Unknown" ? value : "", "cloud"];
  /// The sky a condition draws behind the tile: clear, cloudy, fog, rain, storm or snow.
  const skyOf = (value) => typeof value === "string" && value.startsWith("Thunderstorm") ? "storm" : value === "Fog" ? "fog"
    : ({ sun: "clear", cloud: "cloudy", rain: "rain", snow: "snow" })[weatherOf(value)[1]];
  /// Night by the hour on this device, unless the sun still gives a UV index.
  const weatherNight = (uv) => {
    if (typeof uv?.value === "number" && uv.value > 0) return false;
    const hour = new Date().getHours();
    return hour < 7 || hour >= 20;
  };
  /// The tile's sky (style.css draws each with its light and weather): a layer behind the content, as a battery's liquid.
  function weatherSky() {
    return el("span", { class: "weather-sky", "aria-hidden": "true" },
      el("span", { class: "sky-stars" }), el("span", { class: "sky-light" }), el("span", { class: "sky-clouds" }),
      el("span", { class: "sky-fx far" }), el("span", { class: "sky-clouds near" }), el("span", { class: "sky-fx" }));
  }
  register({
    name: "weather", types: ["TemperatureSensor"], tone: "blue", size: "large",
    icon: (ctx, primary) => {
      const glyph = weatherOf(ctx.char(primary, "Condition")?.value)[1];
      return glyph === "sun" && weatherNight(ctx.char(primary, "UV Index")) ? "moon" : glyph;
    },
    match: (ctx, primary) => !!ctx.char(primary, "Condition"),
    build(ctx, primary, size) {
      const condition = ctx.take(primary, "Condition");
      const wind = ctx.take(primary, "Wind Speed"), rain = ctx.take(primary, "Rain Last Hour");
      const pressure = ctx.take(primary, "Air Pressure"), uv = ctx.take(primary, "UV Index");
      // The temperature and the humidity as the sensor widget writes them (the unit chosen, a decimal comma); the rain
      // sensor by its subtype (Weather's "raining"), not any occupancy sensor.
      const humiditySensor = ctx.find("HumiditySensor");
      const temperature = reading(ctx, primary), humidity = humiditySensor && reading(ctx, humiditySensor);
      const rainingService = ctx.services.find((service) => service.subtype === "raining");
      const raining = ctx.take(rainingService, "Occupancy Detected");
      const number = (c, digits = 0) => typeof c?.value === "number" ? c.value.toFixed(digits).replace(".", decimal) : "–";
      const degrees = () => temperature?.value() ?? { text: "–", unit: "" };
      const words = () => weatherOf(condition?.value)[0] || (raining?.value === 1 ? t("Raining") : "");
      const sky = size === "full" ? null : weatherSky();
      if (sky) ctx.watch(() => {
        sky.dataset.sky = raining?.value === 1 && skyOf(condition?.value) !== "storm" && skyOf(condition?.value) !== "snow" ? "rain" : skyOf(condition?.value);
        sky.dataset.time = weatherNight(uv) ? "night" : "day";
      });
      const built = {
        background: sky,
        on: () => false,
        hero: () => el("span", {}, degrees().text, el("small", { text: degrees().unit })),
        // A compact tile has no hero: the temperature goes before the condition.
        status: () => [size !== "small" || ctx.tall ? words() : [`${degrees().text} ${degrees().unit}`, words()].filter(Boolean).join(" · "), ""],
      };
      if (size === "small") return built;
      const values = [
        [t("Temperature"), () => degrees().text, degrees().unit],
        humidity && [t("Humidity"), () => humidity.value().text, "%"],
        wind && [t("Wind"), () => number(wind, 1), "km/h"],
        rain && [t("Rain, 1 h"), () => number(rain), "mm"],
        pressure && [t("Pressure"), () => number(pressure), "hPa"],
        uv && [t("UV index"), () => number(uv), ""],
      ].filter(Boolean);
      const shown = (size === "medium" ? values.slice(0, 3) : values).map(([label, text, suffix]) => {
        const control = readout(label);
        ctx.watch(() => control.set(text(), suffix));
        return control.node;
      });
      built.body = [el("div", { class: `readouts${size === "medium" ? " three" : ""}` }, shown)];
      if (size === "full") built.facets = facets(ctx, [primary, humiditySensor, rainingService].filter(Boolean));
      return built;
    },
  });

  register({
    name: "sensor", types: Object.keys(readings), icon: (ctx, primary) => readings[primary.type][1], tone: "teal", size: "small",
    build(ctx, primary, size) {
      const one = reading(ctx, primary);
      const value = () => one?.value() ?? { text: "–" };
      const built = {
        on: () => false,
        hero: () => { const v = value(); return el("span", { class: v.text.length > 6 ? "w-hero-word" : "" }, v.text, v.unit ? el("small", { text: v.unit }) : null); },
        status: () => {
          const others = ctx.services.filter((s) => s !== primary && readings[s.type]).map((s) => reading(ctx, s)?.value()).filter(Boolean);
          const v = value();
          if (others.length) return [others.map((o) => `${o.text}${o.unit ? ` ${o.unit}` : ""}`).join(" · ")];
          // A number says itself with its unit ("22.0 °C"); a state ("Leak detected") by its words.
          const words = v.unit ? `${v.text} ${v.unit}` : labelFor(one?.main.type ?? "", one?.main.value ?? "");
          return [words, v.tone === "warn" ? "warn" : ""];
        },
      };
      if (size === "small") return built;
      const f = facets(ctx, []);
      // A larger tile shows its own reading large (the hero only a summary tile has), then any others beside it; a
      // temperature on a dial thermometer.
      const dial = primary.type === "TemperatureSensor" && one ? thermometerDial(one.main) : null;
      if (dial) ctx.watch(() => dial.set());
      const figure = el("div", { class: "sensor-figure" });
      ctx.watch(() => {
        const v = value();
        figure.dataset.tone = v.tone || "";
        figure.replaceChildren(el("b", { text: v.text }), v.unit ? el("small", { text: v.unit }) : "",
          el("span", { text: typeName(one?.main.type ?? "") }));
      });
      const others = size === "medium" ? f.readouts.slice(0, 3) : f.readouts.slice(0, 6);
      const lead = dial ? el("div", { class: "thermometer" }, dial.node, figure) : figure;
      built.body = [lead, others.length ? el("div", { class: `readouts${size === "medium" ? " three" : ""}` }, others) : null, size !== "medium" ? f.meters[0] : null].filter(Boolean);
      if (size === "full") built.facets = { chips: f.chips, readouts: [], meters: f.meters.slice(1), blocks: f.blocks };
      return built;
    },
  });

  /// Plays a key's or a tile's press once more (the class taken off and put back restarts its transition).
  function pulse(node) {
    if (!node) return;
    node.classList.remove("pressed");
    void node.offsetWidth;
    node.classList.add("pressed");
    clearTimeout(node.pressTimer);
    node.pressTimer = setTimeout(() => node.classList.remove("pressed"), 160);
  }

  // A remote's buttons (a dimmer switch, a Tap, an IKEA remote): read only, a press is an event and nothing HomeKit
  // sends back. The tile gives a little press and the status line says which button and how until the next; from
  // medium up a key per button lights for a moment as it is pressed. Tapping it opens All controls.
  register({
    name: "remote", types: ["StatelessProgrammableSwitch"], icon: "switch", tone: "green",
    size: (ctx) => ctx.all("StatelessProgrammableSwitch").length > 1 ? "medium" : "small",
    build(ctx, primary, size) {
      const index = (service) => numberOf(ctx.char(service, "Service Label Index"), Number.MAX_SAFE_INTEGER);
      const buttons = ctx.all("StatelessProgrammableSwitch").sort((a, b) => index(a) - index(b));
      const presses = buttons.map((service) => { ctx.take(service, "Service Label Index"); return ctx.take(service, "Programmable Switch Event"); });
      const low = ctx.take(ctx.find("Battery"), "Status Low Battery");
      const name = (i) => buttons.length === 1 ? t("Button") : shortName(ctx.accessory, buttons[i]);
      const keys = buttons.map((service, i) => el("span", { class: "remote-key", text: String(index(service) === Number.MAX_SAFE_INTEGER ? i + 1 : index(service)), title: name(i) }));
      const seen = presses.map((c) => c?.events ?? 0);
      let last = null;
      // A low battery on the large tile, beside the keys; a press keeps the status line, which says it otherwise.
      const battery = el("span", { class: "remote-battery hidden" });
      ctx.watch(() => {
        battery.textContent = t("Low battery");
        battery.classList.toggle("hidden", !isOn(low));
        presses.forEach((c, i) => {
          if ((c?.events ?? 0) === seen[i]) return;
          seen[i] = c.events;
          last = { i, value: c.value };
          pulse(keys[i]);
          pulse(ctx.node?.querySelector(".tile"));
        });
      });
      return {
        on: () => false,
        hero: () => buttons.length > 1 ? el("span", {}, String(buttons.length), el("small", { text: ` ${tn("button", "buttons", buttons.length)}` })) : t("Button"),
        status: () => {
          if (last) return [`${name(last.i)} · ${labelFor("Programmable Switch Event", last.value)}`];
          if (isOn(low)) return [t("Low battery"), "warn"];
          return [buttons.length > 1 ? t("Press a button to see it here") : t("Press it to see it here")];
        },
        // A tall tile shows the keys between its icon and its name, in place of the count they make plain; more than
        // fit on one line (four, at style.css's key width) keep the count.
        middle: ctx.tall && buttons.length <= 4 ? el("div", { class: "remote-key-row", "aria-hidden": "true" }, keys) : null,
        body: size === "small" ? [] : [el("div", { class: "remote-keys" }, el("div", { class: "remote-key-row", "aria-hidden": "true" }, keys), battery)],
      };
    },
  });

  /// Liquid height and colour follow the real charge; only the surface moves, never the reading.
  function batteryGraphic() {
    const node = el("span", { class: "battery-graphic", "aria-hidden": "true" });
    node.innerHTML = '<span class="bat-icon"><span class="bat-window"><span class="bat-liquid">' +
      '<svg class="bat-wave bat-wave-back" viewBox="0 0 200 12" preserveAspectRatio="none"><path d="M0 6 Q25 12 50 6 T100 6 T150 6 T200 6 V12 H0Z"/></svg>' +
      '<svg class="bat-wave" viewBox="0 0 200 12" preserveAspectRatio="none"><path d="M0 6 Q25 0 50 6 T100 6 T150 6 T200 6 V12 H0Z"/></svg>' +
      '</span></span></span><svg class="bat-bolt" viewBox="0 0 24 24"><path d="M13.6 2 5.5 13.2h5.6L9.6 22l8.9-11.6h-5.7z"/></svg>';
    const liquid = node.querySelector(".bat-liquid");
    return {
      node,
      set(percent, charging) {
        liquid.style.transform = `translateY(${100 - (percent ?? 0)}%)`;
        node.classList.toggle("empty", percent === null || percent === 0);
        node.classList.toggle("full", percent === 100);
        node.classList.toggle("charging", charging);
      },
    };
  }

  /// The battery's level at every size: the graphic, with the figure beside it on larger tiles.
  function batteryGauge(label, graphic) {
    const value = el("b"), unit = el("small", { text: " %" });
    const node = el("div", { class: "battery-gauge", role: "meter", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100 },
      el("span", { class: "gauge-figure" }, value, unit));
    return {
      node, background: graphic.node,
      set(percent, charging, low) {
        value.textContent = percent === null ? "–" : String(percent);
        if (percent !== null) node.setAttribute("aria-valuenow", percent);
        else node.removeAttribute("aria-valuenow");
        node.dataset.charge = percent === null ? "unknown" : low || percent <= 20 ? "low" : percent <= 50 ? "medium" : "high";
        graphic.node.dataset.charge = node.dataset.charge;
        graphic.set(percent, charging);
        node.classList.toggle("low", low || (percent !== null && percent < 10));
      },
    };
  }

  // A battery on its own accessory (a power station's state of charge): the gauge at every size, with the battery
  // graphic (liquid for the level, a bolt while charging). Read only, so a tap opens All controls.
  register({
    name: "battery", types: ["Battery"], icon: "battery", tone: "green", size: "small",
    build(ctx, primary, size) {
      const level = ctx.take(primary, "Battery Level");
      const charging = ctx.take(primary, "Charging State");
      const low = ctx.take(primary, "Status Low Battery");
      const percent = () => (level ? clamp(Math.round(numberOf(level)), 0, 100) : null);
      const isCharging = () => charging?.value === 1;
      const isLow = () => !!(low && isOn(low));
      const graphic = batteryGraphic();
      const gauge = batteryGauge(t("Battery"), graphic);
      ctx.watch(() => gauge.set(percent(), isCharging(), isLow()));
      const built = {
        background: gauge.background,
        on: isCharging,
        // A summary tile (small, medium) shows the gauge as its figure; a larger tile has it in its body.
        hero: () => gauge.node,
        // The state is the status line, so a larger tile does not repeat it under the gauge.
        body: size === "small" ? [] : [gauge.node],
        status: () => {
          // The figure is in the gauge on every size, so the line only says the state.
          // A small tile has no room for a second line: its bolt and figure say it is charging, and only a low flag shows.
          const parts = size === "small"
            ? [isLow() ? labelFor("Status Low Battery", low.value) : ""]
            : [isCharging() ? labelFor("Charging State", charging.value) : "", isLow() ? labelFor("Status Low Battery", low.value) : ""];
          return [parts.filter(Boolean).join(" · "), isLow() ? "warn" : ""];
        },
      };
      return built;
    },
  });

  // ---- Frames -----------------------------------------------------------------------------------------

  const categoryIcons = {
    lightbulb: ["bulb", "yellow"], television: ["tv", "blue"], tvSetTopBox: ["tv", "blue"], tvStreamingStick: ["tv", "blue"],
    appleTV: ["tv", "blue"], switch: ["switch", "green"], programmableSwitch: ["switch", "green"], outlet: ["outlet", "green"],
    sensor: ["sensor", "teal"], fan: ["fan", "teal"], airPurifier: ["wind", "teal"], speaker: ["speaker", "blue"], homePod: ["speaker", "blue"],
    audioReceiver: ["speaker", "blue"], doorLock: ["lock", "violet"], thermostat: ["thermo", "yellow"], heater: ["thermo", "yellow"], airConditioner: ["thermo", "teal"],
    garageDoorOpener: ["gate", "violet"], door: ["door", "violet"], window: ["door", "violet"], windowCovering: ["blind", "violet"],
    ipCamera: ["camera", "grey"], videoDoorbell: ["bell", "grey"], faucet: ["drop", "blue"], sprinkler: ["drop", "blue"], securitySystem: ["shield", "violet"],
  };

  /// The Device Kinds plugins declare (lowercased, letters only), by what they are.
  const kindIcons = {
    person: "user", anyone: "house",
    camera: "camera", thirdpartycamera: "camera", chime: "bell", viewer: "tv", tv: "tv", nvr: "bridge", controller: "bridge", rfbridge: "bridge",
    wingman: "bridge", weather: "cloud", hub: "lock", reader: "lock", light: "bulb", sensor: "sensor", leak: "drop", switch: "switch", single: "switch",
    multi: "switch", panel: "switch", outlet: "outlet", fan: "fan", heater: "thermo", thermo: "thermo", thermostat: "thermo",
    climatecontrol: "thermo", domestichotwatertank: "thermo", kettle: "thermo", ac: "thermo", airconditioner: "thermo",
    airpurifier: "wind", aerotower: "wind", humidifier: "wind", scene: "sparkle", robot: "poolRobot",
  };

  /// What no widget claims: the power in the header and the primary service's rows; in full, the rest under More.
  const inspector = {
    name: "inspector", size: "medium",
    build(ctx, primary, size) {
      const power = primary && primary.characteristics.find((c) => (c.type === "On" || c.type === "Active") && canWrite(c));
      if (power) ctx.use(power);
      const list = primary ? rows(ctx, primary) : [];
      const shown = size === "medium" ? list.slice(0, 2) : size === "large" ? list.slice(0, 6) : list;
      return {
        body: shown.length ? [el("div", { class: "controls" }, shown)] : [],
        power: power ? { service: primary, characteristic: power } : null,
        tap: power ? () => ctx.write(primary, power, onValue(power, !isOn(power))) : null,
        on: () => power ? isOn(power) : false,
        status: () => [describeModel(ctx.accessory)],
      };
    },
  };

  function resolve(ctx) {
    const primary = primaryOf(ctx);
    const widget = primary && widgets.find((w) => w.types.includes(primary.type) && (!w.match || w.match(ctx, primary))) || inspector;
    return { widget, primary };
  }
  const defaultOf = (widget, ctx, primary) => typeof widget.size === "function" ? widget.size(ctx, primary) : widget.size;

  /// The kind of widget an accessory gets, and its default size there: what the page keeps defaults by.
  function kindOf(accessory) {
    if (accessory.camera && window.HomeswiftCamera) return { kind: "camera", size: "large" };
    const ctx = context(accessory);
    const { widget, primary } = resolve(ctx);
    return { kind: widget.name, size: defaultOf(widget, ctx, primary) };
  }

  /// The ⋯ menu: All controls (the full view), then what the page offers for the accessory, else Identify.
  function actionsButton(ctx, full) {
    const items = () => [
      full ? null : { label: t("All controls"), icon: "sliders", onSelect: () => open(ctx.accessory, ctx.options) },
      full ? null : { separator: true },
      ...(ctx.options.actions ? ctx.options.actions(ctx.accessory)
        : ctx.accessory.supportsIdentify ? [{ label: t("Identify"), icon: "identify", onSelect: () => api(`/api/accessories/${encodeURIComponent(ctx.accessory.id)}/identify`, { method: "POST" }).catch((e) => HomeswiftCommon.showAlert(e.message)) }] : []),
    ];
    return menuButton(t("Actions for {name}", { name: ctx.accessory.name }), items);
  }
  /// What the search box looks in: the names, the room, the plugin and the model.
  const searchText = (accessory) => [accessory.name, accessory.displayName, accessory.room, accessory.platformName, accessory.model].filter(Boolean).join(" ").toLowerCase();

  /// The widget for `accessory` at `size` ("small", "medium", "large", "xlarge"; the kind's default when left out), a box
  /// of the wall's grid: 1×1, 1×2, then two columns with an automatic row count for large and extra large.
  function card(accessory, options = {}) {
    const ctx = context(accessory, options);
    ctx.openFull = () => open(accessory, options);
    let node;
    if (accessory.camera && window.HomeswiftCamera) node = cameraTile(ctx, sizes.includes(options.size) ? options.size : "large");
    else {
      const { widget, primary } = resolve(ctx);
      const size = sizes.includes(options.size) ? options.size : defaultOf(widget, ctx, primary);
      // Reuse the builders' compact, main-control and expanded variants at the four wall sizes; a builder tells the
      // tall tile from the compact one by `ctx.tall` (both draw its "small").
      const contentSize = widget.wallSizes ? size : { small: "small", medium: "small", large: "medium", xlarge: "large" }[size];
      ctx.tall = size === "medium";
      node = frame(ctx, ...built(ctx, widget, primary, contentSize), primary, size);
    }
    ctx.node = node;
    if (Date.now() - swept > 5000) sweep();
    cards.add(ctx);
    return node;
  }

  /// A widget's parts at `size`; a widget that cannot draw this accessory leaves it to the rows rather than off the page.
  function built(ctx, widget, primary, size) {
    try { return [widget, widget.build(ctx, primary, size)]; } catch (e) {
      console.error(`Widget ${widget.name} failed for ${ctx.accessory.name}`, e);
      ctx.used.clear(); ctx.painters.length = 0;
      return [inspector, inspector.build(ctx, primary, size)];
    }
  }

  /// Every control of `accessory`, in a sheet over the page: its widget's, its facets, the rest under More.
  function open(accessory, options = {}) {
    const ctx = context(accessory, options);
    let node;
    if (accessory.camera && window.HomeswiftCamera) node = cameraCard(ctx);
    else {
      const { widget, primary } = resolve(ctx);
      node = fullFrame(ctx, ...built(ctx, widget, primary, "full"), primary);
    }
    ctx.node = node;
    cards.add(ctx);
    const done = el("button", { actionIcon: "check", type: "button", class: "link", text: t("Done") });
    // Its controls and its History (history.js), as tabs over the card; `options.tab` opens on the History.
    const views = [["controls", t("Controls"), "sliders"], ["history", t("History"), "chart"]];
    let tab = "controls", historyPanel = null;
    const tabButtons = window.HomeswiftHistory ? views.map(([name, label, glyph]) => el("button", {
      type: "button", role: "tab", id: `sheet-tab-${name}`, "aria-controls": "sheet-panel", "aria-selected": String(name === tab),
      tabIndex: name === tab ? 0 : -1, class: name === tab ? "on" : "", actionIcon: glyph, text: label, onclick: () => choose(name),
    })) : [];
    const panel = el("div", { id: "sheet-panel", class: "sheet-panel", role: tabButtons.length ? "tabpanel" : null, "aria-labelledby": tabButtons.length ? "sheet-tab-controls" : null }, node);
    function choose(name) {
      tab = name;
      for (const [index, button] of tabButtons.entries()) {
        const on = views[index][0] === name;
        button.classList.toggle("on", on);
        button.setAttribute("aria-selected", String(on));
        button.tabIndex = on ? 0 : -1;
      }
      panel.setAttribute("aria-labelledby", `sheet-tab-${name}`);
      if (name === "history") historyPanel ??= HomeswiftHistory.panel(accessory);
      panel.replaceChildren(name === "history" ? historyPanel : node);
    }
    const tabList = tabButtons.length ? el("div", { class: "group view-switch sheet-tabs", role: "tablist", "aria-label": t("{name}: views", { name: accessory.name }), onkeydown: (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      const at = views.findIndex(([name]) => name === tab);
      const next = event.key === "Home" ? 0 : event.key === "End" ? views.length - 1 : (at + step + views.length) % views.length;
      choose(views[next][0]);
      tabButtons[next].focus();
    } }, tabButtons) : null;
    const dialog = el("dialog", { class: "widget-sheet", "aria-label": accessory.name }, el("div", { class: `sheet-bar${tabList ? " with-tabs" : ""}` }, tabList, done), panel);
    if (options.tab === "history" && tabList) choose("history");
    done.addEventListener("click", () => dialog.close());
    // On a phone a swipe down from the grabber or the name puts the sheet away, from where the finger left it.
    if (HomeswiftCommon.phone.matches) {
      node.prepend(el("div", { class: "sheet-grabber", "aria-hidden": "true" }));
      const dismiss = () => {
        const from = getComputedStyle(dialog).transform;
        const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const motion = reduce ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: from === "none" ? "none" : from }, { transform: "translateY(calc(100% + 12px))" }];
        const close = () => dialog.close();
        try { dialog.animate(motion, { duration: reduce ? 140 : 220, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" }).finished.then(close, close); } catch { close(); }
      };
      HomeswiftCommon.dragToDismiss(dialog, { vertical: () => true, dismiss, handle: ".sheet-grabber, .widget-full > .w-head" });
    }
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  /// The icon of what a service stands for when HomeKit has no type for it (`Service.standsFor`): a robot vacuum, or a
  /// pool robot for the Dolphin plugin's.
  const standsForIcon = (accessory) => !accessory.services?.some((service) => service.standsFor === "cleaningRobot") ? null
    : accessory.platform === "DolphinPoolCleaner" ? "poolRobot" : "vacuum";

  /// The tile's glyph, and a painter for its colour and state.
  function glyphFor(ctx, widget, built, primary) {
    const [fallbackIcon, fallbackTone] = categoryIcons[ctx.accessory.category] || ["generic", "grey"];
    const pick = (value, fallback) => typeof value === "function" ? value(ctx, primary) : value ?? fallback;
    const glyph = el("span", { class: "tile", "aria-hidden": "true" }, icon(standsForIcon(ctx.accessory) ?? pick(widget.icon, fallbackIcon)));
    return [glyph, () => {
      const on = built.on ? built.on() : true;
      const color = on && built.color ? built.color() : null;
      glyph.className = `tile tone-${color ? "light" : pick(built.tone, pick(widget.tone, fallbackTone))}${on ? "" : " is-off"}`;
      glyph.style.setProperty("--light", color?.tile ?? "");
      glyph.style.setProperty("--glow", color?.glow ?? "");
      // A light that is on takes its colour on the whole widget, not only on its tile.
      const host = glyph.closest(".widget");
      if (host) {
        host.classList.toggle("lit", Boolean(color?.wash));
        host.style.setProperty("--wash", color?.wash ?? "");
        host.style.setProperty("--wash-tint", color?.tint ?? "");
      }
    }];
  }
  /// Another controller's accessory (`mirroredFrom`, Apple Home's through Wingman): a small house badge on its tile's
  /// corner, the same at every size, since HomeKit has it already and Homeswift does not publish it again.
  function mirrorMark(accessory) {
    if (!accessory.mirroredFrom) return null;
    const label = t("From {source}: Homeswift does not add it to HomeKit again", { source: t(accessory.mirroredFrom) });
    return el("span", { class: "mirror-mark", title: label, "aria-label": label, role: "img" }, icon("bridge"));
  }
  function statusPainter(ctx, built, status) {
    return () => {
      const paused = ctx.accessory.paused ? [ctx.accessory.platformName ? t("Paused · {plugin}", { plugin: ctx.accessory.platformName }) : t("Paused · its plugin"), "warn"] : null;
      const unavailable = ctx.accessory.unavailable ? [t("No Response"), "bad"] : null;
      // A widget that does not answer is drawn quiet, its last values as they were, rather than lit as if it worked.
      status.closest(".widget")?.classList.toggle("unavailable", Boolean(unavailable) && !paused);
      const [text, tone] = ctx.flashing ? [ctx.flashing, "bad"] : paused ?? unavailable ?? (built.status ? built.status() : [""]);
      status.textContent = text;
      if (tone) status.dataset.tone = tone; else delete status.dataset.tone;
    };
  }
  /// Whether a widget's power is on, and switching it: its characteristic, unless the widget gives its own (`isOn`, `write`).
  const powerIsOn = (power) => power.isOn ? power.isOn() : isOn(power.characteristic);
  const writePower = (ctx, power, on) => power.write ? power.write(on) : ctx.write(power.service, power.characteristic, onValue(power.characteristic, on));

  function powerToggle(ctx, built) {
    if (!built.power) return null;
    const control = toggle(t("{name}: power", { name: ctx.accessory.name }), (on) => writePower(ctx, built.power, on));
    if (built.power.big) control.node.classList.add("big");
    ctx.watch(() => control.set(powerIsOn(built.power)));
    return control.node;
  }

  /// A colour picked by holding a light's tile: past a moment's press a picker opens under the pointer; the pointer
  /// moves a marker over it, with the colour shown above it, out from under a finger; letting go on it picks, letting go
  /// off it or without moving picks nothing. What it shows follows the light (`picks`):
  ///   color { pick(hue, saturation) }        a wheel: hues around its rim, white at its centre
  ///   white { low, high, pick(kelvin) }     whites only: a disc from warm at the bottom to cool at the top
  ///   both                                 the wheel, and the whites as a bar under it, warm at the left
  /// Moving before it opens is a scroll or a drag, not a pick. `used()` says, once, that the press was the picker's, so
  /// the tile's click does not also toggle the light.
  const WHEEL_SIZE = 232, WHITE_BAR = { gap: 18, height: 40 };
  /// A press held this long, moving less than `PRESS_SLOP` pixels, arms a tile's gesture (the picker, a shutter's slide);
  /// moving further first is a scroll.
  const PRESS_MS = 350, PRESS_SLOP = 6;
  /// The wheel's colour at a hue and saturation: the full hue at its rim, white at its centre.
  const wheelColor = (h, s) => `hsl(${h} 100% ${100 - s / 2}%)`;
  /// A white as the picker shows it, as on its disc and bar.
  const pickerWhite = (k) => whiteColor(k, TRACK_LIGHTNESS);
  /// A haptic tick, where the device has them and the page may (a browser refuses before the first tap on it, and says
  /// so in the console).
  const buzz = (ms) => { if (navigator.userActivation?.hasBeenActive ?? true) navigator.vibrate?.(ms); };
  /// `tapOpens`: a tap opens the picker and leaves it open (a light's icon); a press then picks, a press off it closes.
  function colourWheel(hit, picks, { tapOpens = false } = {}) {
    const radius = WHEEL_SIZE / 2, { color, white } = picks;
    // The white bar sits under the wheel when the light has both.
    const bar = color && white ? WHITE_BAR : null;
    const below = bar ? bar.gap + bar.height : 0;
    let start = null, timer = null, open = null, used = false;
    // The tile, which glows while the hold arms: the picker is coming.
    const tile = () => hit.closest(".widget");
    const close = () => {
      clearTimeout(timer);
      timer = null;
      start = null;
      tile()?.classList.remove("arming");
      if (!open) return;
      const { node, listening } = open;
      open = null;
      listening.abort();
      node.classList.add("closing");
      setTimeout(() => node.remove(), 140);
    };
    const whiteAt = (share) => Math.round((white.low + clamp(share, 0, 1) * (white.high - white.low)) / 50) * 50;
    // What the pointer is on: a colour on the wheel, a white on the disc or the bar, or nothing; and the marker's place,
    // from the wheel's top left.
    const at = (event) => {
      const dx = event.clientX - open.x, dy = event.clientY - open.y, distance = Math.hypot(dx, dy);
      if (bar && dy > radius + bar.gap / 2) {
        const share = (dx + radius) / WHEEL_SIZE;
        const inside = Math.abs(dx) <= radius + 16 && dy <= radius + below + 16;
        const k = whiteAt(share);
        return { inside, white: k, css: pickerWhite(k), left: clamp(share, 0, 1) * WHEEL_SIZE, top: WHEEL_SIZE + bar.gap + bar.height / 2 };
      }
      const inside = distance <= radius + 16, share = Math.min(1, distance / radius);
      const left = radius + (distance ? dx / distance : 0) * share * radius, top = radius + (distance ? dy / distance : 0) * share * radius;
      if (!color) {
        // Whites only: cool at the top, warm at the bottom.
        const k = whiteAt(1 - (top / WHEEL_SIZE));
        return { inside, white: k, css: pickerWhite(k), left, top };
      }
      const h = Math.round((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360), s = Math.round(share * 100);
      return { inside, h, s, css: wheelColor(h, s), left, top };
    };
    const show = (sticky = false) => {
      timer = null;
      used = true;
      tile()?.classList.remove("arming");
      // Inside the window, with room above it for the colour shown (and below it for the white bar).
      const x = clamp(start.x, radius + 8, innerWidth - radius - 8), y = clamp(start.y, radius + 64, innerHeight - radius - below - 8);
      const mark = el("span", { class: "color-wheel-mark" }), preview = el("span", { class: "color-wheel-preview" });
      // A white's temperature, beside the colour shown: whites differ by less than the eye can say.
      const reading = white ? el("span", { class: "color-wheel-reading" }) : null;
      const disc = el("span", { class: "color-wheel-disc" });
      if (!color) disc.style.background = whiteTrack(white.low, white.high, { vertical: true });
      const strip = bar ? el("span", { class: "color-wheel-whites" }) : null;
      if (strip) Object.assign(strip.style, { top: `${WHEEL_SIZE + bar.gap}px`, height: `${bar.height}px`,
        background: whiteTrack(white.low, white.high) });
      const node = el("div", { class: "color-wheel", "aria-hidden": "true" }, disc, strip, mark, preview, reading);
      // Grown from the finger and the marker under it, though the picker moved to stay inside the window.
      const fx = clamp(start.x - (x - radius), 0, WHEEL_SIZE), fy = clamp(start.y - (y - radius), 0, WHEEL_SIZE);
      node.style.transformOrigin = `${fx}px ${fy}px`;
      mark.style.transform = `translate(${fx}px, ${fy}px)`;
      // Placed by the wheel's centre, which `at` measures from.
      Object.assign(node.style, { left: `${x - radius}px`, top: `${y - radius}px`, width: `${WHEEL_SIZE}px`, height: `${WHEEL_SIZE}px` });
      document.body.append(node);
      // Followed on the window: the tile may be drawn again while the picker is open (an event from the device).
      const listening = new AbortController(), options = { signal: listening.signal };
      open = { node, mark, preview, reading, x, y, moved: false, choice: null, listening, sticky: false, pressed: false };
      try { hit.setPointerCapture(start.id); } catch {}
      addEventListener("pointermove", follow, options);
      addEventListener("pointerup", release, options);
      // Opened by a tap: a press on the wheel picks (dragged, it follows), a press off it closes.
      // Left open (opened by a tap, or let go without moving): a press on the wheel picks (dragged, it follows), a press
      // off it closes. The press's click goes nowhere: not to a control under the wheel, nor to one it was closed over.
      open.stay = () => {
        open.sticky = true;
        addEventListener("pointerdown", (event) => {
          // The press is the wheel's alone: a slider or a tile under it starts nothing.
          event.preventDefault();
          event.stopPropagation();
          addEventListener("click", (click) => { click.preventDefault(); click.stopPropagation(); }, { capture: true, once: true });
          if (!at(event).inside) { close(); return; }
          open.pressed = true;
          follow(event);
        }, { ...options, capture: true });
      };
      if (sticky) open.stay();
      addEventListener("pointercancel", (event) => { if (event.pointerId === start?.id) close(); }, options);
      addEventListener("blur", close, options);
      addEventListener("keydown", (event) => { if (event.key === "Escape") close(); }, options);
      // Once the picker is open, the page does not scroll under the finger.
      addEventListener("touchmove", (event) => event.preventDefault(), { ...options, passive: false });
      buzz(8);
    };
    const follow = (event) => {
      if (open.sticky) {
        // Opened by a tap: a mouse previews where it hovers, a finger once it presses.
        if (event.pointerType !== "mouse" && !open.pressed) return;
      } else {
        if (event.pointerId !== start?.id) return;
        // A mouse let go where no pointerup reached the page (outside the window): nothing is picked.
        if (event.buttons === 0) { close(); return; }
        if (!open.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < PRESS_SLOP) return;
      }
      open.moved = true;
      const choice = open.choice = at(event);
      open.node.classList.toggle("outside", !choice.inside);
      open.mark.style.transform = `translate(${choice.left}px, ${choice.top}px)`;
      // Written on the two that show it, not inherited through the picker: a move restyles nothing else.
      open.mark.style.background = open.preview.style.background = choice.css;
      open.node.classList.add("picking");
      if (open.reading) open.reading.textContent = choice.white !== undefined ? `${num(choice.white)} K` : "";
    };
    const release = (event) => {
      if (open.sticky ? !open.pressed : event.pointerId !== start?.id) return;
      // Held, then let go without moving: the wheel stays open for a press, as after a tap.
      if (!open.sticky && !open.moved) { open.stay(); return; }
      const choice = open.sticky ? at(event) : open.moved ? open.choice : null;
      close();
      if (!choice?.inside) return;
      // The pick lands with a tick, as the picker opened with one.
      buzz(6);
      if (choice.white !== undefined) white.pick(choice.white); else color.pick(choice.h, choice.s);
    };
    hit.addEventListener("pointerdown", (event) => {
      // A second finger while one arms or picks changes nothing; a light that cannot take a colour has no picker.
      if (event.button !== 0 || open || (start && start.id !== event.pointerId) || !(picks.available?.() ?? true)) return;
      used = false;
      const id = event.pointerId;
      start = { x: event.clientX, y: event.clientY, id };
      clearTimeout(timer);
      timer = setTimeout(show, PRESS_MS);
      tile()?.classList.add("arming");
      // This pointer let go anywhere before it opens (off the tile too, where the tile hears nothing): a tap, not a
      // pick. Another finger's touches change nothing.
      const up = (other) => {
        if (other.pointerId !== id) return;
        removeEventListener("pointerup", up);
        if (open || start?.id !== id) return;
        if (tapOpens && timer) { clearTimeout(timer); show(true); } else close();
      };
      addEventListener("pointerup", up);
    });
    // Before the picker opens, a move is a scroll or a drag.
    hit.addEventListener("pointermove", (event) => {
      if (!open && timer && event.pointerId === start?.id && Math.hypot(event.clientX - start.x, event.clientY - start.y) > PRESS_SLOP) close();
    });
    hit.addEventListener("pointercancel", (event) => { if (!open && event.pointerId === start?.id) close(); });
    return { busy: () => Boolean(open), used: () => { const was = used; used = false; return was; } };
  }

  /// Compact and tall summary tiles share their tap/hold actions; large and extra-large cards keep inline controls.
  /// The ⋯ menu opens all controls at every size. A tall tile shows its widget's `middle`, when it gives one (only for
  /// `ctx.tall`), between its icon and its name, in place of the hero value.
  function frame(ctx, widget, built, primary, size) {
    const { accessory } = ctx;
    const [glyph, paintGlyph] = glyphFor(ctx, widget, built, primary);
    const status = el("span", { class: "status" });
    const who = el("div", { class: "who" }, el("strong", { text: accessory.displayName || accessory.name, title: accessory.displayName ? t("{name} in the Home app", { name: accessory.name }) : null }), status);
    const mark = mirrorMark(accessory);
    if (mark) glyph.append(mark);
    const menu = actionsButton(ctx, false);
    const node = el("article", { class: `card widget size-${size} widget-${widget.name}`, "data-search": searchText(accessory), "data-id": accessory.id });
    if (built.background) node.append(built.background);
    if ((size === "small" || size === "medium") && !widget.wallSizes) {
      node.classList.add("widget-summary");
      const hero = el("span", { class: "w-hero" });
      const hit = el("button", { type: "button", class: "w-hit" });
      const shade = built.shade ? el("span", { class: "w-shade", "aria-hidden": "true" }) : null;
      if (built.hold) {
        // Held to confirm: the tile fills; let go early and nothing happens. Tapped, the safe action.
        let timer = null, confirmed = false;
        const cancel = () => { clearTimeout(timer); timer = null; node.classList.remove("holding"); };
        const startHold = () => {
          node.classList.add("holding");
          timer = setTimeout(() => { cancel(); confirmed = true; built.hold.confirm(); }, HOLD_MS);
        };
        hit.addEventListener("pointerdown", (event) => {
          if (event.button !== 0) return;
          confirmed = false;
          if (!built.hold.armed()) return;
          hit.setPointerCapture(event.pointerId);
          startHold();
        });
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) hit.addEventListener(type, cancel);
        hit.addEventListener("keydown", (event) => {
          if ((event.key === " " || event.key === "Enter") && !event.repeat) {
            confirmed = false;
            if (!built.hold.armed()) return;
            event.preventDefault();
            startHold();
          }
        });
        hit.addEventListener("keyup", (event) => { if (event.key === " " || event.key === "Enter") cancel(); });
        hit.addEventListener("click", () => {
          // Releasing a completed hold also fires click: do not immediately reverse the action.
          if (confirmed) { confirmed = false; return; }
          if (!built.hold.armed()) built.hold.tap(); else holdMissed(hit);
        });
        node.append(el("span", { class: "w-veil", "aria-hidden": "true" }));
      } else hit.addEventListener("click", () => {
        if (slider?.consumeSlid()) return;
        if (wheel?.used()) return;
        built.tap ? built.tap() : ctx.openFull();
      });
      // A light with colours: held, the colour wheel (a touch's long press is the wheel's, not the menu's).
      const wheel = built.wheel ? colourWheel(hit, built.wheel) : null;
      if (wheel) node.classList.add("has-wheel");
      hit.addEventListener("contextmenu", (event) => { event.preventDefault(); if (!wheel?.busy()) menu.click(); });
      // A shutter's tile slides (slideSurface).
      const slider = built.slide ? slideSurface(ctx, node, hit, built.slide) : null;
      const middle = built.middle;
      node.append(shade ?? "", hit, el("div", { class: "w-top" }, glyph, hero), middle ? el("div", { class: "w-middle" }, middle) : "", el("div", { class: "w-bottom" }, who), el("span", { class: "w-corner" }, menu));
      ctx.watch(() => {
        const on = built.on ? built.on() : false;
        node.classList.toggle("on", on);
        const sliding = slider?.value() ?? null;
        const value = sliding !== null ? `${sliding}%` : built.hero && !middle ? built.hero() : "";
        hero.replaceChildren(...(value ? [value] : []));
        if (shade) {
          const { min, max } = built.slide ?? { min: 0, max: 100 };
          shade.style.setProperty("--closed", `${sliding !== null ? 100 - (sliding - min) / (max - min) * 100 : built.shade()}%`);
        }
        const verb = built.hold ? built.hold.verb() : built.tap ? (built.tapLabel ? built.tapLabel() : on ? t("turn off") : t("turn on")) : t("show all controls");
        hit.setAttribute("aria-label", t("{name}: {action}", { name: accessory.name, action: verb }));
        hit.setAttribute("aria-pressed", String(on));
      });
    } else {
      const body = (built.body || []).filter(Boolean);
      // Keep scrolling options beside the menu, with a dedicated, unobstructed hit target.
      const footerChips = size === "xlarge" && body.at(-1)?.classList?.contains("chips") ? body.pop() : null;
      node.append(el("div", { class: "w-head" }, glyph, who, powerToggle(ctx, built)),
        body.length ? el("div", { class: "w-body" }, body) : "",
        footerChips ? el("div", { class: "w-footer" }, footerChips, menu) : el("span", { class: "w-corner" }, menu));
      // Keep the charge beside the heading, clear of the centred charging bolt and output controls.
      if (built.background) {
        const gauge = node.querySelector(".battery-gauge");
        if (gauge) node.querySelector(".w-head").append(gauge);
      }
      // A light's icon, held, opens its colour wheel, as a small tile does held anywhere.
      if (built.wheel) {
        const icon = node.querySelector(".w-head > .tile");
        if (icon) { colourWheel(icon, built.wheel, { tapOpens: true }); icon.classList.add("wheel-handle"); icon.title = t("Colour wheel"); }
      }
      // A shutter's larger tile is its window as the small one is: the slats come down over its closed share, and the
      // tile is the slider (dragged anywhere but its buttons). The keys move a slider kept for the keyboard and a
      // screen reader.
      if (built.shade) {
        const shade = el("span", { class: "w-shade", "aria-hidden": "true" });
        node.prepend(shade);
        const slide = built.slide;
        const slider = slide ? slideSurface(ctx, node, node, slide, (event) => !!event.target.closest("button, a, input, select, .menu")) : null;
        const keys = slide ? el("span", { class: "visually-hidden w-slide-keys", role: "slider", tabindex: 0, "aria-label": t("Position"),
          "aria-orientation": "vertical", "aria-valuemin": slide.min, "aria-valuemax": slide.max }) : null;
        if (keys) {
          keys.addEventListener("keydown", (event) => {
            const { min, max, step } = slide;
            const delta = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: step * 10, PageDown: -step * 10 }[event.key];
            const next = event.key === "Home" ? min : event.key === "End" ? max : delta === undefined ? null : snap(slide.value() + delta, min, max, step);
            if (next === null) return;
            event.preventDefault();
            slide.commit(next);
          });
          node.append(keys);
        }
        ctx.watch(() => {
          const { min, max } = slide ?? { min: 0, max: 100 };
          const dragged = slider?.value() ?? null;
          shade.style.setProperty("--closed", `${dragged !== null ? 100 - (dragged - min) / (max - min) * 100 : built.shade()}%`);
          if (keys) { const shown = dragged ?? slide.value(); keys.setAttribute("aria-valuenow", shown); keys.setAttribute("aria-valuetext", `${shown} %`); }
        });
      }
      node.classList.toggle("head-only", !body.length && !footerChips);
      ctx.watch(() => node.classList.toggle("powered-off", !!built.power && !built.power.big && !powerIsOn(built.power)));
    }
    ctx.watch(paintGlyph);
    ctx.watch(statusPainter(ctx, built, status));
    // A compact sensor puts its main reading beside its name, where a taller tile has a hero value.
    if (size === "small" && widget.name === "sensor") ctx.watch(() => {
      if (!accessory.paused && !accessory.unavailable && !ctx.flashing && built.hero) {
        const value = built.hero();
        status.textContent = typeof value === "string" ? value : value.textContent;
      }
    });
    paused(node, ctx);
    return node;
  }

  /// A paused plugin's accessory: drawn quiet, its controls out of reach (inert: no pointer, no focus), its menu
  /// still there to resume the plugin or change the widget.
  function paused(node, ctx) {
    if (!ctx.accessory.paused) return;
    node.classList.add("paused");
    for (const part of node.querySelectorAll(":scope > .w-hit, :scope > .w-body, :scope > .w-footer > .chips, :scope > .w-head .switch, :scope > .w-main, :scope > .w-split, :scope > details, :scope > .camera-view, :scope > .controls")) part.inert = true;
  }

  /// Every control: the widget's body (beside its facets when there are any), what is left under More, the foot.
  function fullFrame(ctx, widget, built, primary) {
    const { accessory } = ctx;
    const [glyph, paintGlyph] = glyphFor(ctx, widget, built, primary);
    const facetList = built.facets ? facetNodes(built.facets) : [];
    const rest = leftovers(ctx);
    const status = el("span", { class: "status" });
    const body = (built.body || []).filter(Boolean), side = (built.side || []).filter(Boolean);
    const names = rest.map((group) => group.querySelector(".service-name, .control > span")?.textContent).filter(Boolean);
    const split = facetList.length + side.length > 0 && body.length > 0;
    const node = el("article", { class: `card accessory-card widget widget-full widget-${widget.name}`, "data-id": accessory.id },
      el("div", { class: "w-head" }, glyph, el("div", { class: "who" }, el("strong", { text: accessory.name }), status), powerToggle(ctx, built)),
      split ? el("div", { class: "w-split" }, el("div", { class: "w-main" }, body), el("div", { class: "w-side" }, side, facetList))
        : body.length + side.length + facetList.length ? el("div", { class: "w-main" }, body, side, facetList) : null,
      rest.length ? el("details", { class: "more", open: rest.length <= 2 },
        el("summary", { text: names.length > 3 ? t("{names} and {n} more", { names: names.slice(0, 2).join(", "), n: names.length - 2 }) : names.join(", ") }),
        el("div", { class: "controls" }, rest)) : null,
      el("div", { class: "card-foot" }, el("span", { class: "muted", text: [describeModel(accessory), accessory.bridge].filter(Boolean).join(" · ") }), actionsButton(ctx, true)));
    if (built.power && !built.power.big) ctx.watch(() => node.classList.toggle("powered-off", !powerIsOn(built.power)));
    ctx.watch(paintGlyph);
    ctx.watch(statusPainter(ctx, built, status));
    paused(node, ctx);
    return node;
  }

  // Under a camera's video: its light (a package camera's flashlight), switches and HomeKit camera setting;
  // sensors and the rest under "More".
  const cameraFirst = new Set(["Lightbulb", "Switch", "Outlet", "CameraOperatingMode"]);

  function cameraView(ctx) {
    const { accessory } = ctx;
    const find = (type, characteristic) => accessory.services.find((s) => s.type === type)?.characteristics.find((c) => c.type === characteristic);
    return HomeswiftCamera.view({
      id: accessory.id, name: accessory.name, doorbell: !!accessory.doorbell, lastRing: accessory.lastRing,
      motion: find("MotionSensor", "Motion Detected")?.value === true, recording: find("CameraRecordingManagement", "Active")?.value === 1,
    });
  }

  /// A camera on the wall: its picture fills the box, its name and state over it; a small one opens the full
  /// card when tapped.
  function cameraTile(ctx, size) {
    const view = cameraView(ctx);
    const node = el("article", { class: `card widget size-${size} widget-camera camera-tile`, "data-search": searchText(ctx.accessory), "data-id": ctx.accessory.id },
      view.element, el("span", { class: "w-corner" }, actionsButton(ctx, false)));
    if (size === "small") node.append(el("button", { type: "button", class: "w-hit", "aria-label": t("{name}: {action}", { name: ctx.accessory.name, action: t("show all controls") }), onclick: () => ctx.openFull() }));
    paused(node, ctx);
    return node;
  }

  /// A camera's card: its live video or snapshots on top (camera.js), with its name and state over it, then
  /// its controls. A doorbell's ring shows on the video rather than as a row.
  function cameraCard(ctx) {
    const { accessory } = ctx;
    const view = cameraView(ctx);
    for (const service of accessory.services) for (const c of service.characteristics) if (c.type === "Programmable Switch Event") ctx.use(c);
    // A camera's sensors carry its own name: they read as what they are.
    const named = (service) => {
      const own = !service.name || service.name === accessory.name;
      return own ? { ...service, name: serviceTitle(service.type) } : service;
    };
    const first = leftovers(ctx, ctx.services.filter((s) => cameraFirst.has(s.type)).map(named));
    const more = leftovers(ctx, ctx.services.filter((s) => !cameraFirst.has(s.type)).map(named));
    const names = more.map((group) => group.querySelector(".service-name, .control > span")?.textContent).filter(Boolean);
    const subtitle = describeModel(accessory);
    return el("div", { class: "card accessory-card camera-card widget widget-full widget-camera", "data-id": accessory.id },
      view.element,
      subtitle ? el("div", { class: "camera-meta muted", text: subtitle }) : null,
      first.length ? el("div", { class: "controls" }, first) : null,
      more.length ? el("details", { class: "more" },
        el("summary", { text: names.length > 3 ? t("{names} and {n} more", { names: names.slice(0, 2).join(", "), n: names.length - 2 }) : names.join(", ") }),
        el("div", { class: "controls" }, more)) : null,
      el("div", { class: "card-foot" }, el("span", { class: "muted", text: accessory.bridge }), actionsButton(ctx, true)));
  }

  // ---- The wall's unit -------------------------------------------------------------------------------------------
  // Each column is at least 176 px (two on a phone), widened to fill the wall. Compact rows are 36% of
  // a column, at least 64 px; a tall tile spans two rows, so two compact tiles align beside it.
  // Large and XL fit their main or expanded controls instead of reserving empty rows.
  // Measure an inert offscreen copy at the same width, then round its natural height up to grid rows. The
  // copy has no event handlers and never becomes a card context. Measurements are batched once per frame.
  const expandedPending = new Set();
  let expandedFrame = null;
  function queueExpanded(node) {
    if (!node?.matches(".size-large, .size-xlarge") || node.matches(".widget-measuring, .widget-camera, .drag-slot")) return;
    expandedPending.add(node);
    if (expandedFrame !== null) return;
    expandedFrame = requestAnimationFrame(() => {
      expandedFrame = null;
      const pending = [...expandedPending];
      expandedPending.clear();
      for (const card of pending) fitExpanded(card);
    });
  }
  function fitExpanded(node) {
    const wall = node.closest(".wall");
    if (!wall || !node.isConnected || node.classList.contains("lifted")) return;
    const width = node.getBoundingClientRect().width;
    if (!width) return;
    const style = getComputedStyle(wall);
    const row = parseFloat(style.gridAutoRows), gap = parseFloat(style.rowGap) || 0;
    if (!Number.isFinite(row) || row <= 0) return;
    const copy = node.cloneNode(true);
    copy.classList.add("widget-measuring");
    copy.inert = true;
    copy.setAttribute("aria-hidden", "true");
    Object.assign(copy.style, { width: `${width}px`, height: "auto", minHeight: "0", maxHeight: "none", left: "-10000px", top: "0", transform: "none" });
    // No duplicate DOM ids, even during the synchronous measurement.
    copy.removeAttribute("id");
    for (const child of copy.querySelectorAll("[id]")) child.removeAttribute("id");
    wall.append(copy);
    const height = copy.getBoundingClientRect().height;
    copy.remove();
    const minimum = node.classList.contains("size-xlarge") ? 3 : 2;
    const rows = Math.max(minimum, Math.min(8, Math.ceil((height + gap - 0.5) / (row + gap))));
    if (node.style.getPropertyValue("--card-rows") !== String(rows)) node.style.setProperty("--card-rows", rows);
  }
  function expandedIn(node) {
    if (node.nodeType !== 1 || node.classList.contains("widget-measuring")) return [];
    return node.matches(".size-large, .size-xlarge") ? [node] : [...node.querySelectorAll(".size-large, .size-xlarge")];
  }
  const expandedResized = new ResizeObserver((entries) => { for (const entry of entries) queueExpanded(entry.target); });
  const watchExpanded = (node) => { if (node.matches(".widget-camera, .drag-slot")) return; expandedResized.observe(node); queueExpanded(node); };
  const unitMinimum = 176;
  const fitted = new WeakMap();
  function fitWall(wall) {
    const width = wall.clientWidth;
    if (!width || fitted.get(wall) === width) return;
    fitted.set(wall, width);
    const gap = parseFloat(getComputedStyle(wall).columnGap) || 12;
    const columns = width <= 520 ? 2 : Math.max(2, Math.floor((width + gap) / (unitMinimum + gap)));
    wall.style.setProperty("--unit", `${Math.floor(((width - gap * (columns - 1)) / columns) * 100) / 100}px`);
    for (const node of wall.querySelectorAll(":scope > .size-large, :scope > .size-xlarge")) queueExpanded(node);
  }
  const resized = new ResizeObserver((entries) => { for (const entry of entries) fitWall(entry.target); });
  // A new wall is sized at once, before it is first drawn at the default unit, then again whenever its width changes.
  const watch = (wall) => { fitWall(wall); resized.observe(wall); };
  // The walls an added or removed node is or holds: a node without children (a log line, a chat word) costs a check.
  const walls = (node) => {
    if (node.nodeType !== 1) return [];
    if (node.classList.contains("wall")) return [node];
    return node.firstElementChild ? [...node.getElementsByClassName("wall")] : [];
  };
  // Walls are in the page's view (the Accessories page, Status's Quick section), a new <main id="view"> for each page:
  // its parent stays, so it is what is watched, and what the chat or a sheet adds to the body is not looked at.
  const view = document.getElementById("view")?.parentElement ?? document.documentElement;
  new MutationObserver((records) => {
    for (const record of records) {
      // Optional controls can appear or disappear while a device is running.
      if (record.target.nodeType === 1) queueExpanded(record.target.closest(".size-large, .size-xlarge"));
      for (const node of record.addedNodes) {
        for (const wall of walls(node)) watch(wall);
        for (const card of expandedIn(node)) watchExpanded(card);
      }
      for (const node of record.removedNodes) {
        for (const wall of walls(node)) resized.unobserve(wall);
        for (const card of expandedIn(node)) { expandedResized.unobserve(card); expandedPending.delete(card); }
      }
    }
  }).observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  for (const wall of walls(view)) watch(wall);
  for (const node of expandedIn(view)) watchExpanded(node);

  window.HomeswiftWidgets = {
    answers,
    /// The icon a device's category stands for on its tile (common.js's icons), when it has one.
    categoryIcon: (category) => categoryIcons[category]?.[0],
    /// The widgets' slider, for a settings form's brightness or colour temperature (`x-schema-form.type: "slider"`).
    level,
    /// A colour temperature track from `low` to `high` kelvin, warm to cool, as a light's white slider has.
    whiteTrack,
    /// The hues round the colour wheel, red to red, as a hue slider's track.
    hueTrack: () => `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map((h) => `${wheelColor(h, 100)} ${(h / 3.6).toFixed(1)}%`).join(", ")})`,
    /// A hue from white to its fullest, as a saturation slider's track.
    saturationTrack: (h) => `linear-gradient(90deg, ${wheelColor(h, 0)}, ${wheelColor(h, 100)})`,
    /// A brightness slider's fill in a neutral white, for a light the form has no colour of.
    brightnessFill: () => `linear-gradient(90deg, ${whiteColor(4000, 64)}, ${whiteColor(4000, 88)})`,
    /// A discovered device's icon: its accessory's category when it has one on the bridge, else its Device Kind's (a
    /// paused plugin's camera, a device not set up yet); undefined for a kind none fits.
    // The plugin's Device Kind says more than the HAP category, when the wall has a glyph for it (a Person's sensor).
    deviceIcon: (device) => kindIcons[String(device?.kind ?? "").toLowerCase().replace(/[^a-z]/g, "")] ?? categoryIcons[device?.category]?.[0],
    /// The icon an accessory's tile shows: its widget's (a battery's for a power station filed as Other), else its
    /// category's. Other pages use it so an accessory looks the same everywhere.
    accessoryIcon(accessory) {
      const standsFor = standsForIcon(accessory);
      if (standsFor) return standsFor;
      // A camera is its tile on the wall, whatever its first service (a motion sensor, a flashlight, a microphone).
      if (accessory.camera) return categoryIcons[accessory.category]?.[0] ?? "camera";
      try {
        const ctx = context(accessory);
        const { widget, primary } = resolve(ctx);
        const icon = typeof widget.icon === "function" ? widget.icon(ctx, primary) : widget.icon;
        if (icon) return icon;
      } catch { /* an accessory the widgets cannot read: its category's icon */ }
      return categoryIcons[accessory.category]?.[0];
    },
    /// A camera's picture (camera.js): live while on screen, else snapshots, its name and state over it.
    cameraView: (accessory) => cameraView({ accessory }).element,
    card, open, kindOf, sizes, searchText, valueSections, event, snapshot, reconcileAccessory, listen, describeModel, labelFor, enumLabels,
    /// A value as the rows under All controls word it: an enumerated state by its name, a 0 or 1 switch as On or Off, a
    /// number with its unit (a temperature in the user's). `one` is `{ type, value, format, unit, minValue, maxValue,
    /// validValues }`, `type` the characteristic's name; a boolean without a format is one.
    valueText(one) {
      const format = one.format ?? (typeof one.value === "boolean" ? "bool" : undefined);
      if (enumLabels[one.type]) return labelFor(one.type, one.value);
      if (one.type === "Condition" && weatherConditions[one.value]) return weatherConditions[one.value][0];
      if (format !== "float" && typeof one.value === "number" && (one.minValue === 0 && one.maxValue === 1 || String(one.validValues) === "0,1")) return one.value ? t("On [setting]") : t("Off [setting]");
      return formatValue({ ...one, format });
    },
    /// Eve's weather Condition words the weather widget knows, as [word, its translation].
    weatherConditions: () => Object.entries(weatherConditions).map(([word, [label]]) => [word, label]),
    /// A characteristic's name as the rows under All controls give it.
    characteristicName: (type) => rowLabels[type] ?? typeName(type),
    /// The same fallback characteristic row used under All controls, for live documentation and plugin pages.
    characteristicRow(accessory, service, characteristic) {
      const ctx = context(accessory);
      const node = el("div", { class: "controls" }, rows(ctx, { ...service, characteristics: [characteristic] }));
      ctx.node = node;
      cards.add(ctx);
      return node;
    },
    /// A page's own widget, tried before the built-in ones: { name, types, match?, icon, tone, size, build }.
    register: (widget) => widgets.unshift(widget),
    /// The controls the widgets are made of, for a page's own widget.
    controls: { toggle, segmented, level, kelvin, steps, setpoint, gauge, readout, meter, chip, hold, pill, icon },
  };
})();
