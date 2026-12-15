(() => {
  const { t, tn } = HomeswiftI18n;
  const { characteristics, services } = HomeswiftDesignCatalog;
  const { widgets, rowStory, security } = HomeswiftDesignStories;
  const { decorateAction } = HomeswiftCommon;
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "text") node.textContent = value;
      else if (key === "actionIcon") decorateAction(node, value);
      else if (key === "role" || key.startsWith("aria-") || key.startsWith("data-")) node.setAttribute(key, value);
      else node[key] = value;
    }
    for (const child of children.flat()) if (child) node.append(child);
    return node;
  };
  const repository = "https://github.com/mp-consulting/homeswift/blob/main/";
  const locale = HomeswiftI18n.locale;
  const number = (value) => Number(value).toLocaleString(locale, { maximumFractionDigits: 3 });

  // ---- Names: HomeKit's, as people read them ----------------------------------------------------------------------
  // Sentence case as the production rows write it ("Target heater-cooler state"), acronyms kept (HDMI, NFC, PM2.5).
  const sentence = (type) => type.split(" ").map((word, index) => index === 0 || /^(?:[A-Z0-9.]{2,}|Wi-Fi)$/.test(word) ? word : word.toLowerCase()).join(" ");
  const nameOf = (type) => { const translated = HomeswiftI18n.message(type); return translated && translated !== type ? translated : sentence(type); };
  // Generated service names are written together ("HeaterCooler"): spaced, then translated when a catalog knows them.
  const serviceName = (name) => {
    const spaced = name.replace(/([a-z])(v\d)$/, "$1 $2").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace("Wi Fi", "Wi-Fi");
    const translated = HomeswiftI18n.message(spaced);
    return translated && translated !== spaced ? translated : sentence(spaced);
  };
  const serviceByID = new Map(services.map((one) => [one.id, one]));
  const serviceByName = new Map(services.map((one) => [one.name, one]));
  const list = (items) => new Intl.ListFormat(locale, { type: "conjunction" }).format(items);

  // ---- UUIDs: 0x25, 25, 00000025 and the full form are the same characteristic -------------------------------------
  const appleBase = "-0000-1000-8000-0026bb765291";
  const uuidKey = (uuid) => uuid.toLowerCase().replace(/^0x/, "").replace(/^0+(?=.)/, "");
  const fullUUID = (uuid) => `${uuidKey(uuid).padStart(8, "0")}${appleBase}`.toUpperCase();
  const uuidQuery = (query) => query.match(/^(?:0x)?([0-9a-f]{1,8})(?:-0000-1000-8000-0026bb765291)?$/)?.[1].replace(/^0+(?=.)/, "") ?? null;

  // ---- Stories ------------------------------------------------------------------------------------------------------
  const words = (...parts) => parts.flat(Infinity).filter(Boolean).join(" ").toLocaleLowerCase();
  const foundations = { id: "foundations", kind: "foundation", name: "Foundations", description: "Colour, spacing, type, shape, motion and materials shared by every component." };
  foundations.text = words(foundations.name, t(foundations.name), t(foundations.description), "colour color spacing type typography shape radius motion materials tokens layout interaction focus", t("Spacing"), t("Motion"), t("Materials"), t("Typography"), t("Shape"));
  const patterns = [{ id: "pattern/time-range", kind: "pattern", name: "Time range", description: "One segmented control for every time range: presets first, then a custom range in a pop-over." }];
  for (const story of patterns) story.text = words(story.name, t(story.name), t(story.description), "date range picker calendar custom period");
  // Each widget's demo accessory, built once: what search reads, and which widgets use a characteristic.
  const usedBy = new Map();
  for (const story of widgets) {
    const accessory = story.build();
    const uuids = new Set();
    const parts = [story.name, t(story.name), story.id, story.description, t(story.description), story.category, story.keywords];
    for (const service of accessory.services) {
      const definition = serviceByName.get(service.type);
      parts.push(service.type, serviceName(service.type), definition?.id);
      if (definition) uuids.add(uuidKey(definition.uuid));
      for (const c of service.characteristics) {
        parts.push(c.type, nameOf(c.type), c.id); uuids.add(uuidKey(c.uuid));
        if (!usedBy.has(c.id)) usedBy.set(c.id, []);
        if (!usedBy.get(c.id).includes(story)) usedBy.get(c.id).push(story);
      }
    }
    Object.assign(story, { text: words(parts), uuids });
  }
  const characteristicStories = characteristics.map((c) => ({ id: `characteristic/${c.id}`, kind: "characteristic", name: c.type, characteristic: c,
    text: words(c.type, nameOf(c.type), c.id, c.services.map((id) => [id, serviceByID.get(id)?.name, serviceName(serviceByID.get(id)?.name ?? "")])),
    uuids: new Set([uuidKey(c.uuid)]) }));
  const stories = [foundations, ...patterns, ...widgets, ...characteristicStories];
  const groups = { foundation: "Foundations", pattern: "Patterns", widget: "Widgets", characteristic: "Characteristics" };
  const label = (story) => story.kind === "characteristic" ? nameOf(story.name) : t(story.name);
  // A characteristic's own sentence: what kind of value it is, and where HomeKit puts it.
  function describe(c) {
    const where = c.services.map((id) => serviceName(serviceByID.get(id)?.name ?? id));
    const owners = where.length ? list(where) : t("custom accessories");
    if (c.protocolOnly) return t("Protocol data of {services}. It has no everyday control.", { services: owners });
    if (!c.permissions.includes("pw")) return t("A reading of {services}: the controls panel simulates what the accessory reports.", { services: owners });
    return t("A value of {services} that a controller can change.", { services: owners });
  }

  // ---- State --------------------------------------------------------------------------------------------------------
  const params = new URLSearchParams(location.search);
  const sizes = ["small", "medium", "large", "xlarge"];
  const sizeNames = { small: t("Small"), medium: t("Medium"), large: t("Large"), xlarge: t("Extra large") };
  const defaults = { size: "xlarge", layout: "single", viewport: () => innerWidth < 700 ? "fit" : "393", state: "normal" };
  let current, accessory, size = sizes.includes(params.get("size")) ? params.get("size") : defaults.size, filter = "all";
  let theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const inputs = new Map();
  let fromNavigation = false, firstSelect = true;
  const language = HomeswiftI18n.language;
  const canvas = $("preview");
  const browser = $("story-browser"), mobile = matchMedia("(max-width: 700px)");
  browser.open = !mobile.matches;
  mobile.addEventListener("change", () => { browser.open = !mobile.matches; });
  const choose = (id, value, allowed, fallback) => { $(id).value = allowed.includes(value) ? value : fallback; };
  choose("viewport", params.get("viewport"), ["fit", "393", "768", "1120"], defaults.viewport());
  choose("state", params.get("state"), ["normal", "paused", "unavailable", "readonly", "long"], defaults.state);
  choose("layout", params.get("layout"), ["single", "sizes", "states"], defaults.layout);
  $("language").value = language;
  document.title = `${t("Design system")} · Homeswift`;
  HomeswiftI18n.translate();
  const short = (one) => ({ small: "S", medium: "M", large: "L", xlarge: "XL" })[one];
  function updateURL() {
    const url = new URL(location.href);
    url.searchParams.set("lang", language); url.searchParams.set("size", size); url.searchParams.set("layout", $("layout").value);
    url.searchParams.set("viewport", $("viewport").value); url.searchParams.set("state", $("state").value);
    url.hash = current.id; history.replaceState(null, "", url);
  }

  // ---- Navigation ---------------------------------------------------------------------------------------------------
  const link = (story) => el("a", { href: `#${story.id}`, className: "story-link", "data-kind": story.kind, "aria-current": current?.id === story.id ? "page" : "false", text: label(story) });
  function navigation() {
    const raw = $("search").value.trim(), needle = raw.toLocaleLowerCase(), uuid = uuidQuery(needle);
    const matches = stories.filter((story) => (filter === "all" || story.kind === filter) && (!needle || story.text.includes(needle) || (uuid && story.uuids?.has(uuid))));
    $("result-count").textContent = !needle && filter === "all" ? tn("{n} story", "{n} stories", stories.length, { n: number(stories.length) })
      : t("{count} of {total}", { count: number(matches.length), total: number(stories.length) });
    const nav = $("stories"); nav.replaceChildren();
    // A search shows the widgets it found first: they are what people look for by everyday names.
    const order = needle ? ["widget", "pattern", "characteristic", "foundation"] : ["foundation", "pattern", "widget", "characteristic"];
    for (const kind of order) {
      const group = matches.filter((one) => one.kind === kind); if (!group.length) continue;
      nav.append(el("h2", { className: "story-group", text: `${t(groups[kind])} · ${number(group.length)}` }));
      if (kind !== "characteristic") { for (const story of group) nav.append(link(story)); continue; }
      // Characteristics by the service HomeKit first lists them in, each service folded.
      const byService = new Map();
      for (const story of group) {
        const key = story.characteristic.services[0] ?? "";
        if (!byService.has(key)) byService.set(key, []);
        byService.get(key).push(story);
      }
      const named = [...byService].map(([key, items]) => [key ? serviceName(serviceByID.get(key)?.name ?? key) : t("Other"), items]).sort(([a], [b]) => a.localeCompare(b, locale));
      for (const [name, items] of named) {
        const details = el("details", { className: "story-service", open: Boolean(needle) || items.some((one) => one.id === current?.id) },
          el("summary", { text: `${name} · ${number(items.length)}` }), items.map(link));
        nav.append(details);
      }
    }
    if (!matches.length) {
      const actions = el("div", { className: "library-empty-actions" });
      if (needle) actions.append(el("button", { type: "button", actionIcon: "close", text: t("Clear search"), onclick: () => { $("search").value = ""; navigation(); $("search").focus(); } }));
      if (filter !== "all") actions.append(el("button", { type: "button", actionIcon: "grid", text: t("Show all types"), onclick: () => setFilter("all") }));
      nav.append(el("div", { className: "library-empty" }, el("p", { text: needle ? t("No stories match “{query}”.", { query: raw }) : t("No stories of this type.") }), actions));
    }
  }
  const filterButtons = [];
  function setFilter(key) {
    filter = key;
    for (const [one, button] of filterButtons) button.setAttribute("aria-pressed", String(one === key));
    navigation();
  }
  for (const [key, name, icon] of [["all", "All", "grid"], ["widget", "Widgets", "wall"], ["pattern", "Patterns", "workflow"], ["characteristic", "Characteristics", "sliders"], ["foundation", "Foundations", "star"]]) {
    const button = el("button", { type: "button", actionIcon: icon, text: t(name), "aria-pressed": String(key === filter), onclick: () => setFilter(key) });
    filterButtons.push([key, button]); $("filters").append(button);
  }

  // ---- Events -------------------------------------------------------------------------------------------------------
  // What happened, said once to assistive technology; the Events list keeps what the preview did.
  function announce(text, tone) {
    $("last-event").textContent = text;
    if (tone) $("last-event").dataset.tone = tone; else delete $("last-event").dataset.tone;
  }
  function event(text, tone) {
    const log = $("events");
    if (log.dataset.empty) { log.replaceChildren(); delete log.dataset.empty; }
    log.prepend(el("li", { text: `${new Date().toLocaleTimeString(locale)}  ${text}` }));
    while (log.children.length > 30) log.lastElementChild.remove();
    announce(text, tone);
    $("event-count").textContent = `(${number(log.children.length)})`;
  }
  function clearEvents() {
    const text = t("Interact with the preview to see events.");
    $("events").replaceChildren(el("li", { text })); $("events").dataset.empty = "true";
    announce(text); $("event-count").textContent = "(0)";
  }
  function enumValue(c, value) {
    const name = HomeswiftWidgets.labelFor(c.type, value), raw = String(value);
    return name && String(name) !== raw ? `${name} (${raw})` : raw;
  }
  const shown = (c, value) => c?.validValues ? enumValue(c, value) : JSON.stringify(value);
  // A target is a command someone gives; anything else is what the accessory reports.
  const verb = (type) => /\bTarget\b/.test(type) ? t("Command") : t("Reading");

  // ---- Preview ------------------------------------------------------------------------------------------------------
  function fixture() { $("fixture").textContent = JSON.stringify(accessory, null, 2); }
  function fitCanvas() {
    const viewport = $("viewport").value;
    const host = canvas.parentElement, style = getComputedStyle(host);
    const available = host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    canvas.style.width = `${viewport === "fit" ? Math.max(240, available) : viewport}px`;
  }
  new ResizeObserver(fitCanvas).observe(canvas.parentElement);
  function toolbar() {
    const layout = $("layout").value;
    const widget = current.kind === "widget";
    $("layout").querySelector('[value="sizes"]').disabled = !widget;
    if (!widget && layout === "sizes") $("layout").value = "single";
    $("size-picker").classList.toggle("hidden", !widget);
    for (const node of $("size-picker").children) node.disabled = $("layout").value === "sizes";
    $("state").disabled = $("layout").value === "states";
  }
  function send() {
    if (!accessory) return;
    toolbar(); fitCanvas();
    HomeswiftDesignCanvas.render({ accessory, kind: current.kind, size, state: $("state").value, layout: $("layout").value, theme });
    fixture(); updateURL();
  }
  function setSize(one) {
    size = one;
    for (const node of $("size-picker").children) node.setAttribute("aria-pressed", String(node.dataset.size === one));
    send();
  }
  for (const one of sizes) {
    const button = el("button", { type: "button", className: "size-picker-button", "data-size": one, "aria-label": sizeNames[one], title: sizeNames[one], text: short(one), "aria-pressed": String(one === size) });
    button.onclick = () => setSize(one); $("size-picker").append(button);
  }

  // ---- Controls -----------------------------------------------------------------------------------------------------
  const units = { celsius: " °C", percentage: " %", arcdegrees: "°", lux: " lx", seconds: " s" };
  const kelvin = (mireds) => mireds > 0 ? number(Math.round(1e6 / mireds / 10) * 10) : "—";
  // Under a control: its service, then its range in human units. The raw format stays in the Contract.
  function caption(service, c) {
    const owner = service.name && service.name !== service.type ? service.name : serviceName(service.type);
    const unit = c.id === "colorTemperature" ? ` ${t("mired (≈{kelvin} K)", { kelvin: kelvin(c.value) })}` : units[c.unit] ?? "";
    const range = c.minValue !== undefined && c.maxValue !== undefined && !c.validValues ? `${number(c.minValue)}–${number(c.maxValue)}${unit}` : unit.trim();
    return [owner, range].filter(Boolean).join(" · ");
  }
  function knobs() {
    inputs.clear(); $("knobs").replaceChildren();
    let index = 0;
    for (const service of accessory.services) for (const c of service.characteristics) {
      if (["tlv8", "data"].includes(c.format)) continue;
      const id = `knob-${index++}`, key = `${service.subtype || service.type}/${c.type}`;
      const note = el("small", { text: caption(service, c) });
      const head = el("span", {}, el("label", { htmlFor: id }, el("a", { href: `#characteristic/${c.id}`, className: "knob-link", text: nameOf(c.type) })), note);
      let input;
      if (c.format === "bool") input = el("input", { type: "checkbox", checked: !!c.value });
      else if (c.validValues) input = el("select", {}, c.validValues.map((value) => el("option", { value: String(value), text: enumValue(c, value), selected: value === c.value })));
      else input = el("input", { type: c.format === "string" ? "text" : "number", value: c.value ?? "", ...(c.minValue !== undefined ? { min: c.minValue } : {}), ...(c.maxValue !== undefined ? { max: c.maxValue } : {}), ...(c.maxLength !== undefined && c.format === "string" ? { maxLength: c.maxLength } : {}), step: c.minStep || "any" });
      input.id = id;
      // A security target is set by the widget's hold (or the row's confirmation), never straight from here.
      if (security.has(c.id)) {
        input.disabled = true;
        head.append(el("small", { className: "knob-locked", text: current.kind === "widget" ? t("Use the widget's hold") : t("Use the control in the preview") }));
      }
      input.onchange = () => {
        if (!input.reportValidity()) return;
        const value = c.format === "bool" ? input.checked : c.format === "string" ? input.value : Number(input.value);
        c.value = value;
        if (c.id === "colorTemperature") note.textContent = caption(service, c);
        HomeswiftDesignCanvas.setValue({ service: service.subtype || service.type, characteristic: c.type, value });
        fixture(); event(`${verb(c.type)}: ${nameOf(c.type)} = ${shown(c, value)}`);
      };
      inputs.set(key, { input, characteristic: c, note, service });
      $("knobs").append(el("div", { className: "knob" }, head, input));
    }
    if (!inputs.size) $("knobs").append(el("p", { className: "panel-help", text: t("Opaque protocol data has no editable demo value.") }));
  }

  // ---- Design & behaviour, Contract ---------------------------------------------------------------------------------
  const code = (name, path) => el("a", { href: `${repository}${path}`, text: name, className: "contract-link" });
  function metadata() {
    const rules = $("rules"), dl = $("metadata"); rules.replaceChildren(); dl.replaceChildren();
    const note = (text) => rules.append(el("p", { className: "rule", text: t(text) }));
    const pair = (key, value) => { dl.append(el("dt", { text: t(key) }), el("dd", {}, value instanceof Node ? value : String(value))); };
    const footnote = $("rules-footnote");
    footnote.hidden = current.kind !== "widget";
    if (current.kind === "widget") {
      for (const rule of current.rules) note(rule);
      footnote.textContent = t("Every widget: S and M show state and the primary action, L the main controls, XL expanded controls that fit their content. An active tile uses a bright surface; paused and unavailable states stay explicit.");
      pair("Primary service", serviceName(accessory.services[0].type));
      pair("Services", [...new Set(accessory.services.map((one) => serviceName(one.type)))].join(", "));
      pair("Characteristics", number(accessory.services.reduce((n, s) => n + s.characteristics.length, 0)));
      pair("Code", code("HomeswiftWidgets.card", "Sources/HomeswiftUI/Web/widgets.js"));
    } else {
      const c = current.characteristic;
      if (c.protocolOnly) note("Protocol bookkeeping and opaque payloads stay out of everyday controls. No protocol bytes are invented in this preview.");
      else if (!c.permissions.includes("pw")) note("Read-only characteristics show a value with its unit or a named state. The controls panel simulates incoming readings.");
      else if (c.format === "bool") note("Writable booleans use an accessible on/off switch.");
      else if (c.validValues) note("Enumerated values use named choices when available. Unsupported values are not offered.");
      else if (c.minValue !== undefined && c.maxValue !== undefined) note("Bounded numbers use a range input in the inspector. Widgets can promote them to sliders, steps or setpoints.");
      else if (c.format === "string") note("Writable text uses a text field. Changes commit when editing finishes.");
      else note("The inspector shows readable values; write-only commands use a dedicated control when one is available.");
      if (c.unit === "celsius") note("HomeKit stores Celsius. Display values follow the temperature preference.");
      if (c.id === "colorTemperature") note("HomeKit stores mireds. The light widget presents Kelvin.");
      if (security.has(c.id)) note("The generic inspector confirms security writes. Dedicated widgets use a hold for opening, unlocking and disarming.");
      const unit = c.id === "colorTemperature" ? " mired" : units[c.unit] ?? "";
      pair("Identifier", c.id);
      pair("UUID", el("span", {}, el("span", { text: c.uuid }), el("br"), el("small", { text: fullUUID(c.uuid) })));
      pair("Format", c.format); pair("Permissions", c.permissions.join(" · "));
      pair("Range", c.minValue !== undefined || c.maxValue !== undefined ? `${c.minValue !== undefined ? number(c.minValue) : "—"}–${c.maxValue !== undefined ? number(c.maxValue) : "—"}${unit}` : "—");
      pair("Step", c.minStep !== undefined ? number(c.minStep) : "—"); if (c.maxLength !== undefined) pair("Maximum length", number(c.maxLength));
      pair("Unit", c.unit ?? "—"); pair("Values", c.validValues?.map((value) => enumValue(c, value)).join(", ") ?? "—");
      pair("Services", c.services.map((id) => serviceName(serviceByID.get(id)?.name ?? id)).join(", ") || "—");
      const users = usedBy.get(c.id) ?? [];
      pair("Used by", users.length ? el("span", { className: "contract-links" }, users.map((story) => el("a", { href: `#${story.id}`, text: t(story.name) }))) : "—");
      pair("Code", code("HomeswiftWidgets.characteristicRow", "Sources/HomeswiftUI/Web/widgets.js"));
    }
  }

  // ---- Foundations and patterns -------------------------------------------------------------------------------------
  const panel = (title, rule, ...content) => el("section", { className: "story-panel" }, el("h2", { text: title }), rule ? el("p", { className: "rule", text: rule }) : null, ...content);
  const demoName = (story) => t("Demo {name}", { name: t(story.name) });
  function foundationPanels() {
    const host = $("foundation-panels"); host.replaceChildren();
    const computed = getComputedStyle(document.documentElement);
    const value = (token) => computed.getPropertyValue(token).trim();
    const grid = el("div", { className: "token-grid" });
    for (const [name, token] of [["Accent", "--accent"], ["Text", "--text"], ["Secondary text", "--muted"], ["Surface", "--material"], ["Success", "--ok"], ["Warning", "--warn"], ["Error", "--error"], ["Active tile", "--tile-on"]]) {
      const swatch = el("div", { className: "token-swatch" }); swatch.style.background = `var(${token})`;
      grid.append(el("div", { className: "token-card" }, swatch, el("strong", { text: t(name) }), el("code", { text: token })));
    }
    host.append(panel(t("Colour"), null, grid));
    // Spacing: the steps every gap and padding is taken from.
    const space = el("div", { className: "token-ramp" });
    for (const token of ["--space-4", "--space-6", "--space-8", "--space-10", "--space-12", "--space-14", "--space-16", "--space-18", "--space-20", "--space-24"]) {
      const bar = el("span", { className: "token-space" }); bar.style.width = `var(${token})`;
      space.append(el("div", { className: "token-row" }, bar, el("code", { text: `${token} · ${value(token)}` })));
    }
    host.append(panel(t("Spacing"), t("Steps of 2 px from 4 to 20 px, then 24. Small steps sit inside a control; large ones separate groups."), space));
    const shapes = el("div", { className: "token-grid" });
    for (const [name, token] of [["Chip", "--radius-xs"], ["Small control", "--radius-sm"], ["Control", "--radius-md"], ["Group", "--radius-lg"], ["Card", "--radius"], ["Panel", "--radius-xl"], ["Capsule", "--radius-pill"]]) {
      const swatch = el("div", { className: "token-swatch token-shape" }); swatch.style.borderRadius = `var(${token})`;
      shapes.append(el("div", { className: "token-card" }, swatch, el("strong", { text: t(name) }), el("code", { text: `${token} · ${value(token)}` })));
    }
    host.append(panel(t("Shape"), t("A 4 px rhythm from 6 to 26 px; a capsule is half its height. A shape inside another takes the outer radius minus the inset between them, so the curves stay concentric."), shapes));
    const ramp = el("div", { className: "token-ramp" });
    for (const token of ["--text-2xs", "--text-xs", "--text-sm", "--text-md", "--text-base", "--text-lg", "--text-xl", "--text-2xl", "--text-3xl"]) {
      const sample = el("span", { className: "token-sample", text: t("Living room") }); sample.style.fontSize = `var(${token})`;
      ramp.append(el("div", { className: "token-row" }, sample, el("code", { text: `${token} · ${Math.round(parseFloat(value(token)) * 16)} px` })));
    }
    const weights = el("div", { className: "token-ramp" });
    for (const token of ["--weight-regular", "--weight-medium", "--weight-semibold", "--weight-figure", "--weight-bold"]) {
      const sample = el("span", { className: "token-sample", text: token === "--weight-figure" ? `${number(21.5)} °C` : t("Living room") }); sample.style.fontWeight = `var(${token})`;
      weights.append(el("div", { className: "token-row" }, sample, el("code", { text: `${token} · ${value(token)}` })));
    }
    host.append(panel(t("Typography"), t("System type on a rem ramp around a 15 px body, so text follows the browser's size. Large numbers take the figure weight."), ramp, weights));
    // Motion: the two durations and the curve, played on demand.
    const track = el("div", { className: "token-motion" });
    for (const token of ["--fast", "--normal"]) {
      const dot = el("span", { className: "token-motion-dot" }); dot.style.transitionDuration = `var(${token})`;
      track.append(el("div", { className: "token-row" }, el("span", { className: "token-motion-lane" }, dot), el("code", { text: `${token} · ${value(token)}` })));
    }
    track.append(el("div", { className: "token-row" }, el("span", { className: "token-sample", text: t("Easing") }), el("code", { text: `--ease-out · ${value("--ease-out")}` })));
    const play = el("button", { type: "button", actionIcon: "play", text: t("Play"), onclick: () => track.classList.toggle("moved") });
    host.append(panel(t("Motion"), t("Fast for presses and hovers, normal for what appears or changes. Both ease out: quick to start, gentle to land."), track, play));
    // Materials: translucent layers, over a pattern so what shows through is visible.
    const materials = el("div", { className: "token-materials" });
    for (const [name, token] of [["Thick", "--material-thick"], ["Regular", "--material"], ["Thin", "--material-thin"], ["Chrome", "--material-chrome"], ["Solid", "--material-solid"]]) {
      const pane = el("div", { className: "token-material" }, el("strong", { text: t(name) }), el("code", { text: token })); pane.style.background = `var(${token})`;
      materials.append(pane);
    }
    host.append(panel(t("Materials"), t("Translucent layers over the wallpaper, blurred behind: the thicker the layer, the less shows through. Solid is for what nothing may show through."), materials));
    // Layout: real widgets on a real wall, as a phone column shows them.
    const wall = el("div", { className: "wall" });
    for (const [id, one] of [["widget/light", "small"], ["widget/switch", "small"], ["widget/lock", "small"], ["widget/sensor", "small"], ["widget/climate", "large"]]) {
      const story = widgets.find((w) => w.id === id), demo = story.build(); demo.id = `Layout:${id}`; demo.name = demoName(story);
      wall.append(HomeswiftWidgets.card(demo, { size: one }));
    }
    const example = el("div", { className: "accessory-walls token-layout", inert: true }, wall);
    host.append(panel(t("Layout"), t("Columns start at 176 px; phones keep two columns. Compact rows are at least 64 px with a 10 px gap. L and XL fit whole rows to their controls."), example));
    // Interaction: the hold every opening, unlocking and disarming uses. A tap says it was not held.
    const status = el("p", { className: "rule token-status", role: "status", text: t("Hold the button; a tap does nothing.") });
    const hold = HomeswiftWidgets.controls.hold(t("Hold to unlock"), () => { status.textContent = t("Unlocked after a deliberate hold."); }, { actionIcon: "lock" });
    hold.node.addEventListener("hold-incomplete", () => { status.textContent = t("Hold not completed (tap)"); });
    host.append(panel(t("Interaction"), t("Keyboard focus, named controls, deliberate security actions and reduced-motion support are part of the component contract."), el("div", { className: "token-hold" }, hold.node), status));
  }
  function patternPanels() {
    const host = $("foundation-panels"); host.replaceChildren();
    // The production time range, live: presets, then Custom…'s pop-over (HomeswiftCommon.rangeControl).
    const range = HomeswiftCommon.rangeControl(new URLSearchParams(), { presets: [["1h", t("1 hour")], ["24h", t("24 hours")], ["today", t("Today")], ["yesterday", t("Yesterday")], ["7d", t("7 days")]], fallback: "24h", changed: () => {} });
    host.append(panel(t("Time range"), t("Every time range is one segmented control: presets first, then Custom…, a pop-over anchored to it with a month to pick the first and last day and the From and To times. No browser date picker."), range.control));
  }

  // ---- Selecting a story --------------------------------------------------------------------------------------------
  function demo(story) {
    if (story.kind !== "widget") { const one = rowStory(story.characteristic.id); one.name = t("Demo accessory"); return one; }
    const one = story.build();
    one.name = demoName(story);
    for (const service of one.services) if (service.number) service.name = t("Switch {number}", { number: service.number });
    return one;
  }
  function select() {
    const choseStory = fromNavigation || $("stories").contains(document.activeElement);
    fromNavigation = false;
    if (mobile.matches) browser.open = false;
    let id; try { id = decodeURIComponent(location.hash.slice(1)); } catch { id = ""; }
    current = stories.find((one) => one.id === id) || widgets[0];
    const page = current.kind === "foundation" || current.kind === "pattern";
    $("eyebrow").textContent = t(groups[current.kind]);
    $("story-title").textContent = label(current);
    $("story-description").textContent = current.kind === "characteristic" ? describe(current.characteristic) : t(current.description);
    $("foundation-panels").classList.toggle("hidden", !page);
    $("component-story").classList.toggle("hidden", page);
    clearEvents(); $("event-details").open = false;
    $("copy-fallback").hidden = true;
    if (!$("stories").childElementCount) navigation();
    else for (const node of $("stories").querySelectorAll(".story-link")) {
      const here = node.hash === `#${current.id}`;
      node.setAttribute("aria-current", here ? "page" : "false");
      if (here) node.closest(".story-service")?.setAttribute("open", "");
    }
    if (choseStory) {
      if (mobile.matches) $("story-title").focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    // A link to a story opens at its title, not wherever the browser would put the fragment.
    if (firstSelect) { firstSelect = false; requestAnimationFrame(() => window.scrollTo(0, 0)); }
    if (page) { accessory = null; current.kind === "foundation" ? foundationPanels() : patternPanels(); updateURL(); return; }
    accessory = demo(current);
    knobs(); metadata(); send();
  }
  function resetAll() {
    $("layout").value = defaults.layout; $("viewport").value = defaults.viewport(); $("state").value = defaults.state;
    size = defaults.size;
    for (const node of $("size-picker").children) node.setAttribute("aria-pressed", String(node.dataset.size === size));
    select();
    announce(t("Values, size, view, viewport and state reset."));
  }
  canvas.addEventListener("design-event", (eventMessage) => {
    const data = eventMessage.detail;
    if (data?.type === "design-size" && sizes.includes(data.size)) setSize(data.size);
    if (data?.type === "design-hold-incomplete") event(t("Hold not completed (tap)"));
    if (data?.type === "design-action") {
      if (data.error) { event(`${t("Rejected")}: ${t(data.error)}`, "error"); return; }
      (data.changes || []).forEach((change, index) => {
        const target = inputs.get(`${change.service}/${change.characteristic}`);
        if (target) {
          target.characteristic.value = change.value;
          if (target.input.type === "checkbox") target.input.checked = !!change.value; else target.input.value = String(change.value);
          if (target.characteristic.id === "colorTemperature") target.note.textContent = caption(target.service, target.characteristic);
        }
        // The widget's write is the command; the state it brings along is what the accessory then reports.
        event(`${index === 0 ? t("Command") : t("Reading")}: ${nameOf(change.characteristic)} = ${shown(target?.characteristic, change.value)}`);
      });
      fixture();
    }
  });
  $("stories").addEventListener("click", (clicked) => {
    const node = clicked.target.closest(".story-link"); if (!node) return;
    fromNavigation = true;
    if (node.hash === location.hash) {
      fromNavigation = false;
      if (mobile.matches) { browser.open = false; $("story-title").focus({ preventScroll: true }); }
      window.scrollTo(0, 0);
    }
  });
  // Shortcuts: / finds, ↑ and ↓ walk the stories from the search field or the list.
  addEventListener("keydown", (key) => {
    if (key.metaKey || key.ctrlKey || key.altKey) return;
    const typing = key.target.closest?.("input, select, textarea, [contenteditable]");
    if (key.key === "/" && !typing) { key.preventDefault(); browser.open = true; $("search").focus(); $("search").select(); return; }
    if (key.key !== "ArrowDown" && key.key !== "ArrowUp") return;
    if (key.target !== $("search") && !key.target.closest?.("#stories .story-link")) return;
    const links = [...$("stories").querySelectorAll(".story-link")];
    if (!links.length) return;
    key.preventDefault();
    const down = key.key === "ArrowDown";
    const at = links.indexOf(key.target.closest?.(".story-link"));
    const next = at < 0 ? (down ? 0 : links.length - 1) : Math.min(links.length - 1, Math.max(0, at + (down ? 1 : -1)));
    const chosen = links[next];
    chosen.closest(".story-service")?.setAttribute("open", "");
    chosen.focus();
    if (chosen.hash !== location.hash) { fromNavigation = true; location.hash = chosen.hash; }
  });
  $("search").oninput = navigation;
  $("viewport").onchange = send; $("state").onchange = send; $("layout").onchange = send;
  $("reset").onclick = resetAll; $("clear-events").onclick = clearEvents;
  let copyTimer = null;
  const copyLabel = (text, icon) => { $("copy-link").textContent = text; $("copy-link").setAttribute("aria-label", text); decorateAction($("copy-link"), icon); };
  $("copy-link").onclick = async () => {
    updateURL(); clearTimeout(copyTimer);
    try {
      await navigator.clipboard.writeText(location.href);
      $("copy-fallback").hidden = true;
      copyLabel(t("Copied"), "check"); announce(t("Link copied."));
    } catch {
      // The browser refused the clipboard: the link, selected, to copy by hand. Not an event of the preview.
      $("copy-url").value = location.href; $("copy-fallback").hidden = false; $("copy-url").focus(); $("copy-url").select();
      copyLabel(t("Couldn't copy"), "warning"); announce(t("Couldn't copy the link: it is selected below to copy by hand."), "error");
    }
    copyTimer = setTimeout(() => copyLabel(t("Copy link"), "link"), 2000);
  };
  function updateThemeButton() {
    const text = t(theme === "dark" ? "Light mode" : "Dark mode");
    $("theme").textContent = text; $("theme").setAttribute("aria-label", text); $("theme").title = text;
    decorateAction($("theme"), theme === "dark" ? "sun" : "moon");
  }
  $("theme").onclick = () => {
    theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("homeswift.design.theme", theme);
    try { localStorage.setItem("homeswift.preferences", JSON.stringify({ ...JSON.parse(localStorage.getItem("homeswift.preferences") || "{}"), theme })); } catch {}
    updateThemeButton();
    if (current.kind === "foundation") foundationPanels(); else if (accessory) send();
  };
  updateThemeButton();
  $("language").onchange = () => { const url = new URL(location.href); url.searchParams.set("lang", $("language").value); localStorage.setItem("homeswift.design.language", $("language").value); location.href = url; };
  addEventListener("hashchange", select);
  select();
})();
