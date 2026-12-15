// The Settings pages, after the Homebridge UI's settings, child bridges, config editor backups, restart and power
// options: the bridge block and this machine's network, HomeKit pairings, cached accessories, config.json's editor, child bridges,
// whole-instance and config.json backups, the schedules, updates, and the audit log; and an accessory's recorded
// history.
// app.js routes /settings[/<page>] here and lends its helpers (HomeswiftApp) when a view is drawn.
(() => {
  "use strict";

  const { $, el, tile, fact, menuButton, withSlugs, jsonDiff } = HomeswiftCommon;
  const { t, tn, locale } = HomeswiftI18n;
  const app = () => window.HomeswiftApp;
  const api = (...args) => app().api(...args);

  const pages = [["bridge", t("Bridge"), "bridge"], ["config", t("Config"), "code"], ["child-bridges", t("Child bridges"), "child"], ["backups", t("Backups"), "archive"], ["vault", t("Vault"), "vault"], ["prices", t("Energy prices"), "bolt"], ["notifications", t("Notifications"), "bell"], ["updates", t("Updates"), "download"], ["audit", t("Audit log"), "shield"], ["assistant", t("Assistant"), "sparkle"]];

  const dateTime = HomeswiftI18n.dateTimeFormat({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const fullDate = HomeswiftI18n.dateTimeFormat({ year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const when = (iso) => (iso ? dateTime.format(new Date(iso)) : "–");
  const size = (bytes) => HomeswiftCommon.byteSize(bytes);

  /// The pages of Settings as a row of links, the Assistant's with its coloured sparkle. On a phone, where nine
  /// tabs ran off the side of the screen with nothing to say so, the row gives way to one button that names the page
  /// shown and opens the list of them all.
  const subnav = (current) => {
    const glyphOf = (glyph) => glyph === "sparkle" ? HomeswiftCommon.sparkle() : glyph;
    const row = HomeswiftCommon.subnav(t("Settings pages"), "/settings", pages.map(([path, text, glyph]) => [path, text, glyphOf(glyph)]), current);
    const here = pages.find(([path]) => path === current);
    const picker = el("button", { type: "button", class: "settings-page-picker", "aria-haspopup": "menu", "aria-expanded": "false",
      "aria-label": here ? t("Settings page: {page}. Show the others", { page: here[1] }) : t("Settings pages") },
      here ? (here[2] === "sparkle" ? HomeswiftCommon.sparkle() : HomeswiftCommon.icon(here[2])) : null,
      el("span", { text: here ? here[1] : t("Settings pages") }), el("span", { class: "muted", text: t("{n} pages", { n: pages.length }) }), HomeswiftCommon.icon("down"));
    picker.addEventListener("click", (event) => HomeswiftCommon.menu(picker, pages.map(([path, text, glyph]) =>
      ({ label: text, icon: glyph === "sparkle" ? HomeswiftCommon.sparkle() : glyph, href: `/settings/${path}`, checked: path === current })), { keyboard: event.detail === 0 }));
    return el("div", { class: "settings-pages" }, row, picker);
  };

  /// A modal question for what cannot be undone (common.js's confirmAction, which plugin pages load too).
  const confirmAction = (options) => HomeswiftCommon.confirmAction(options);

  /// Runs `work` with the button pressed: disabled, a spinner; errors go to `report`.
  const busy = (button, work, report) => HomeswiftCommon.busyButton(button, work, { report });

  const sectionHead = (title, note, ...tools) => el("div", { class: "section-head" }, el("h2", { text: title }), note ? el("span", { class: "muted", text: note }) : null, ...tools);

  async function view(main, [page = "", sub = ""] = []) {
    // Settings opens on its first page, Bridge.
    if (!page) { history.replaceState(null, "", "/settings/bridge"); page = "bridge"; }
    const draw = { bridge: bridgePage, prices: pricesPage, config: (main) => app().configPage(main, subnav("config")), "child-bridges": childBridgesPage, backups: backupsPage, vault: vaultPage, notifications: (main) => window.HomeswiftHome.notificationsView(main, subnav("notifications"), sub), updates: updatesPage, audit: auditPage, assistant: (main) => app().assistantPage(main, subnav("assistant")) }[page];
    if (!draw) { app().show(main, app().pageHead(t("Settings"), t("No such page.")), subnav(null)); return; }
    await draw(main);
  }

  /// A section of a Settings page that is seldom needed: folded under its heading (an h2) and a line on its state,
  /// opened when that state needs a look.
  const foldedSection = (title, note, open, ...content) => {
    const section = el("details", { class: "settings-fold" },
      el("summary", {}, el("h2", { text: title }), note ? el("span", { class: "muted", text: note }) : null, HomeswiftCommon.icon("down")),
      el("div", { class: "settings-fold-body" }, ...content));
    section.open = open;
    return section;
  };

  /// A card's title (its head's name) read as the section heading it is.
  const asHeadings = (...cards) => {
    for (const card of cards) {
      const title = card?.querySelector(":scope > .server-head > .who > strong, :scope > form > .server-head > .who > strong, :scope > summary .who > strong");
      title?.setAttribute("role", "heading");
      title?.setAttribute("aria-level", "2");
    }
    return cards;
  };

  // ---- Bridge: its block, where the home is, the network, pairings, caches, schedules ---------------------------

  async function bridgePage(main) {
    const [settings, pairings, caches, plugins, location] = await Promise.all([
      api("/api/settings/bridge"), api("/api/pairings"), api("/api/cached-accessories"), api("/api/plugins").catch(() => null),
      api("/api/settings/location").catch(() => ({ location: null }))]);
    const bridge = settings.bridge || {};
    const uiBlock = plugins?.blocks.find((block) => block.platform === "HomeswiftUI");
    const paired = pairings.bridges.filter((one) => one.paired).length;
    const waiting = pairings.bridges.length - paired;
    const stale = caches.accessories.filter((cached) => cached.orphaned || cached.restoredOnly).length;
    app().show(main,
      app().pageHead(t("Bridge"), t("Its name and setup code, where the home is, the network, its pairings with the Home app and the accessories it keeps.")),
      subnav("bridge"),
      ...asHeadings(bridgeForm(settings, bridge, pairings.bridges.find((one) => one.kind === "main")), locationCard(location), networkCard(settings)),
      // Pairings and caches are for when something is wrong: folded, unless a server waits for the Home app or a cache
      // keeps accessories no plugin added again.
      foldedSection(t("HomeKit pairings"), waiting ? tn("{n} bridge waits for the Home app", "{n} bridges wait for the Home app", waiting)
        : tn("{n} bridge, paired", "{n} bridges, all paired", pairings.bridges.length), waiting > 0,
        el("p", { class: "muted", text: t("Who the Home app knows each bridge by") }),
        el("div", { class: "grid" }, pairings.bridges.map(pairingCard))),
      foldedSection(t("Cached accessories"), stale ? tn("{n} stale accessory", "{n} stale accessories", stale) : tn("{n} accessory, all current", "{n} accessories, all current", caches.accessories.length), stale > 0,
        cachesSection(caches, { folded: true })),
      schedulesCard(uiBlock),
      dangerZone(pairings.bridges.find((one) => one.kind === "main")));
  }

  // ---- Energy prices: the Tariffs (bridge.tariffs), for the costs on the Status and Energy pages --------------

  async function pricesPage(main) {
    const tariffs = await api("/api/settings/tariffs").catch(() => ({ tariffs: [] }));
    const allTariffs = tariffs.tariffs ?? [];
    // A gas or water Tariff is offered once the bridge keeps a Meter of that kind, or has its Tariff.
    const kinds = new Set(tariffs.meterKinds ?? []);
    app().show(main,
      app().pageHead(t("Energy prices"), t("What the home pays for electricity, and gas or water once a meter measures them: the costs on the Status and Energy pages come from them.")),
      subnav("prices"),
      ...asHeadings(tariffCard(allTariffs), ...["gas", "water"].filter((kind) => kinds.has(kind)).map((kind) => tariffCard(allTariffs, kind))));
  }

  // ---- The Location: a Bridge Setting (bridge.location), for sunrise and sunset and the weather ----------------

  const { statusLine, say, field } = HomeswiftCommon;
  const timeFormat = HomeswiftI18n.dateTimeFormat({ hour: "2-digit", minute: "2-digit" });

  /// A small raster map with no third-party scripts. Only visible tiles are requested.
  function locationMap(initial, changed) {
    let latitude = initial?.latitude ?? 0, longitude = initial?.longitude ?? 0, zoom = initial ? 12 : 2;
    let selected = !!initial, drag = null;
    const clampLat = (value) => Math.max(-85.0511, Math.min(85.0511, value));
    const wrapLon = (value) => ((value + 180) % 360 + 360) % 360 - 180;
    const project = (lat, lon) => {
      const size = 256 * 2 ** zoom, sine = Math.sin(clampLat(lat) * Math.PI / 180);
      return [(lon + 180) / 360 * size, (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * size];
    };
    const unproject = (x, y) => {
      const size = 256 * 2 ** zoom;
      return [clampLat(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI), wrapLon(x / size * 360 - 180)];
    };
    const tiles = el("div", { class: "location-map-tiles", "aria-hidden": "true" });
    const pin = el("span", { class: "location-map-pin", "aria-hidden": "true" }, HomeswiftCommon.icon("location"));
    const map = el("div", { class: "location-map", tabIndex: 0, role: "group", "aria-label": t("Location map. Drag to move, click to place the pin, or use the arrow keys.") }, tiles, pin);
    const warning = el("p", { class: "muted", hidden: true, text: t("Map unavailable. You can still enter coordinates or use this device's location.") });
    const tileNodes = new Map();
    function draw() {
      const width = map.clientWidth, height = map.clientHeight;
      if (!width || !map.isConnected) return;
      const [x, y] = project(latitude, longitude), left = x - width / 2, top = y - height / 2, count = 2 ** zoom;
      const keep = new Set();
      for (let tx = Math.floor(left / 256); tx <= Math.floor((left + width) / 256); tx++) {
        for (let ty = Math.max(0, Math.floor(top / 256)); ty <= Math.min(count - 1, Math.floor((top + height) / 256)); ty++) {
          const key = `${zoom}/${tx}/${ty}`; keep.add(key);
          let image = tileNodes.get(key);
          if (!image) {
            image = el("img", { alt: "", draggable: false, referrerPolicy: "origin", src: `https://tile.openstreetmap.org/${zoom}/${((tx % count) + count) % count}/${ty}.png` });
            image.addEventListener("error", () => { warning.hidden = false; });
            tileNodes.set(key, image); tiles.append(image);
          }
          image.style.left = `${tx * 256 - left}px`; image.style.top = `${ty * 256 - top}px`;
        }
      }
      for (const [key, image] of tileNodes) if (!keep.has(key)) { image.remove(); tileNodes.delete(key); }
      pin.hidden = !selected;
    }
    const choose = (lat, lon, persist = false) => { latitude = clampLat(lat); longitude = wrapLon(lon); selected = true; changed(latitude, longitude, persist); draw(); };
    const move = (dx, dy, persist = false) => { const [x, y] = project(latitude, longitude); choose(...unproject(x + dx, y + dy), persist); };
    map.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target.closest("button, a")) return;
      drag = { x: event.clientX, y: event.clientY, center: project(latitude, longitude), selected, moved: false };
      map.setPointerCapture(event.pointerId); map.focus({ preventScroll: true });
    });
    map.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.moved) { [latitude, longitude] = unproject(drag.center[0] - dx, drag.center[1] - dy); selected = true; pin.hidden = false; tiles.style.transform = `translate(${dx}px, ${dy}px)`; }
    });
    map.addEventListener("pointerup", (event) => {
      if (!drag) return;
      const wasDragged = drag.moved; drag = null; tiles.style.transform = "";
      if (map.hasPointerCapture(event.pointerId)) map.releasePointerCapture(event.pointerId);
      if (wasDragged) choose(latitude, longitude, true);
      else { const rect = map.getBoundingClientRect(); move(event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2, true); }
    });
    map.addEventListener("pointercancel", () => { if (drag) { [latitude, longitude] = unproject(...drag.center); selected = drag.selected; } drag = null; tiles.style.transform = ""; draw(); });
    map.addEventListener("keydown", (event) => {
      const delta = { ArrowLeft: [-64, 0], ArrowRight: [64, 0], ArrowUp: [0, -64], ArrowDown: [0, 64] }[event.key];
      if (delta) { event.preventDefault(); move(...delta); }
    });
    const controls = el("div", { class: "location-map-controls" },
      el("button", { type: "button", actionIcon: "plus", text: t("Zoom in"), onclick: () => { zoom = Math.min(18, zoom + 1); draw(); } }),
      el("button", { type: "button", actionIcon: "minus", text: t("Zoom out"), onclick: () => { zoom = Math.max(1, zoom - 1); draw(); } }));
    const attribution = el("a", { class: "location-map-credit", href: "https://www.openstreetmap.org/copyright", target: "_blank", rel: "noopener", text: "© OpenStreetMap contributors" });
    map.append(controls, attribution);
    const node = el("div", {}, el("p", { class: "muted", text: t("Click the map or finish dragging to save your coordinates. Map tiles load from OpenStreetMap.") }), map, warning);
    let frame;
    const resize = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); });
    resize.observe(map);
    const lifecycle = new MutationObserver(() => {
      if (!node.isConnected) { resize.disconnect(); lifecycle.disconnect(); cancelAnimationFrame(frame); }
    });
    lifecycle.observe(document.getElementById("view"), { childList: true });
    return { node, draw, set(lat, lon) { latitude = lat; longitude = lon; selected = true; zoom = 12; draw(); } };
  }

  /// Where the home is: typed, searched, placed on the map, or this device's position. Scenes' sunrise and sunset and
  /// plugins such as Weather read it. No restart.
  function locationCard(data) {
    const location = data.location;
    const place = (one) => one.name || `${one.latitude}, ${one.longitude}`;
    const lat = el("input", { type: "number", step: "any", min: -90, max: 90, value: location?.latitude ?? "", "aria-label": t("Latitude") });
    const lon = el("input", { type: "number", step: "any", min: -180, max: 180, value: location?.longitude ?? "", "aria-label": t("Longitude") });
    const name = el("input", { type: "text", value: location?.name ?? "", placeholder: t("My home"), maxLength: 64 });
    const line = statusLine();
    // What the card says of a Location answer: where, and the next sunrise and sunset there.
    const sunLine = (answer) => answer.location ? t("Next sunrise {sunrise}, sunset {sunset}.", {
      sunrise: answer.nextSunrise ? timeFormat.format(new Date(answer.nextSunrise)) : "—",
      sunset: answer.nextSunset ? timeFormat.format(new Date(answer.nextSunset)) : "—",
    }) : t("No location yet: sunrise and sunset triggers and the weather wait for one.");
    const show = (answer) => {
      summaryValue.textContent = answer.location ? place(answer.location) : t("not set");
      nextInfo.textContent = sunLine(answer);
      forget.hidden = !answer.location;
    };
    const typed = () => ({ latitude: Number(lat.value), longitude: Number(lon.value), name: name.value });
    // The newest save wins: map clicks in a row send one request, after a short pause, and none waits behind another.
    let pending = null, timer = null, saving = false;
    const save = (body, { soon = false } = {}) => {
      pending = { body };
      clearTimeout(timer);
      timer = setTimeout(flush, soon ? 400 : 0);
    };
    async function flush() {
      if (saving || !pending) return;
      const { body } = pending;
      pending = null;
      saving = true;
      try {
        show(await api("/api/settings/location", { method: "PUT", body: { location: body } }));
        if (!pending) say(line, body ? t("Coordinates saved.") : t("Forgotten."), "ok");
      } catch (e) { say(line, HomeswiftI18n.message(e.message), "error"); }
      finally { saving = false; if (pending) flush(); }
    }
    const map = locationMap(location, (latitude, longitude, persist) => {
      lat.value = latitude.toFixed(4); lon.value = longitude.toFixed(4);
      if (persist) { say(line, t("Saving coordinates…")); save(typed(), { soon: true }); }
      else say(line, t("Found: save to keep it."));
    });
    const query = el("input", { id: "location-address", type: "search", enterKeyHint: "search", autocomplete: "off", maxLength: 200, required: true, placeholder: t("Street, city or postcode"), "aria-label": t("Search address") });
    const results = el("div", { class: "location-search-results" });
    const searchStatus = statusLine();
    const loader = el("span", { class: "spinner", hidden: true, "aria-hidden": "true" });
    const setSearching = (busy) => { loader.hidden = !busy; query.setAttribute("aria-busy", String(busy)); };
    const cache = new Map();
    let searchController, searchTimer, searchVersion = 0;
    const searchButton = el("button", { type: "submit", actionIcon: "search", text: t("Search") });
    const searchForm = el("form", { class: "location-search", onsubmit: async (event) => {
      event.preventDefault();
      clearTimeout(searchTimer);
      const term = query.value.trim();
      if (term.length < 3) return;
      searchController?.abort();
      searchController = new AbortController();
      const version = ++searchVersion;
      const timeout = setTimeout(() => searchController.abort(), 10000);
      searchButton.disabled = true; setSearching(true); results.replaceChildren();
      say(searchStatus, t("Searching addresses…"));
      try {
        let features = cache.get(term);
        if (!features) {
          const response = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(term)}&limit=5`, { credentials: "omit", referrerPolicy: "no-referrer", signal: searchController.signal });
          if (!response.ok) throw new Error();
          const payload = await response.json();
          features = (payload.features || []).filter((feature) => {
            const [longitude, latitude] = feature.geometry?.coordinates || [];
            return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
          }).slice(0, 5);
          if (cache.size >= 30) cache.delete(cache.keys().next().value);
          cache.set(term, features);
        }
        if (version !== searchVersion || query.value.trim() !== term || !searchForm.isConnected) return;
        say(searchStatus, features.length ? t("Select an address to save its coordinates.") : t("No addresses found. Try a city or postcode."));
        for (const feature of features) {
          const p = feature.properties || {};
          const address = [...new Set([p.name, [p.housenumber, p.street].filter(Boolean).join(" "), p.postcode, p.city || p.town || p.village, p.district || p.county, p.state, p.country].filter(Boolean))].join(", ");
          const [longitude, latitude] = feature.geometry.coordinates;
          results.append(el("button", { type: "button", actionIcon: "location", onclick: async () => {
            lat.value = latitude.toFixed(6); lon.value = longitude.toFixed(6);
            map.set(latitude, longitude);
            results.replaceChildren(); query.value = address; query.focus();
            say(searchStatus, ""); say(line, t("Saving coordinates…"));
            save(typed());
          } }, el("span", { class: "location-result-copy" }, el("strong", { text: p.name || p.street || address || `${latitude}, ${longitude}` }), el("span", { class: "muted", text: address }))));
        }
      } catch { if (version === searchVersion) say(searchStatus, t("Address search is unavailable. Try again or choose a point on the map."), "error"); }
      finally { clearTimeout(timeout); if (version === searchVersion) { searchButton.disabled = false; setSearching(false); } }
    } }, el("label", { for: "location-address", class: "field-title", text: t("Search address") }),
      el("div", { class: "location-search-bar" }, el("div", { class: "location-search-input" }, query, loader), searchButton),
      el("p", { class: "muted", text: t("Search sends your query to Photon. Results use OpenStreetMap data.") }), searchStatus, results);
    query.addEventListener("input", () => {
      clearTimeout(searchTimer); ++searchVersion; searchController?.abort();
      searchButton.disabled = false; setSearching(false); results.replaceChildren(); say(searchStatus, "");
      if (query.value.trim().length >= 3) searchTimer = setTimeout(() => searchForm.requestSubmit(), 400);
    });
    query.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" && results.firstElementChild) { event.preventDefault(); results.firstElementChild.focus(); }
      if (event.key === "Escape") { clearTimeout(searchTimer); ++searchVersion; searchController?.abort(); results.replaceChildren(); say(searchStatus, ""); searchButton.disabled = false; setSearching(false); }
    });
    results.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") { event.preventDefault(); event.target.nextElementSibling?.focus(); }
      if (event.key === "ArrowUp") { event.preventDefault(); (event.target.previousElementSibling || query).focus(); }
      if (event.key === "Escape") { results.replaceChildren(); say(searchStatus, ""); query.focus(); }
    });
    const updateMap = () => { if (lat.value !== "" && lon.value !== "" && lat.checkValidity() && lon.checkValidity()) map.set(Number(lat.value), Number(lon.value)); };
    lat.addEventListener("change", updateMap); lon.addEventListener("change", updateMap);
    const here = el("button", { actionIcon: "location", text: t("Use this device's location"), onclick: () => {
      if (!navigator.geolocation) return say(line, t("This browser cannot tell its location."), "error");
      say(line, t("Asking the browser…"));
      navigator.geolocation.getCurrentPosition(
        (position) => { lat.value = position.coords.latitude.toFixed(4); lon.value = position.coords.longitude.toFixed(4); updateMap(); say(line, t("Found: save to keep it.")); },
        (error) => say(line, error.message || t("The browser did not give its location (it needs HTTPS away from localhost)."), "error"));
    } });
    const summaryValue = el("div", { class: "muted", text: location ? place(location) : t("not set") });
    const nextInfo = el("p", { class: "muted", text: sunLine(data) });
    const forget = el("button", { actionIcon: "trash", class: "link", text: t("Forget it"), hidden: !location, onclick: () => save(null) });
    return el("details", { class: "card location", id: "location", ontoggle: () => map.draw(), open: window.location.hash === "#location" },
      // Its head like its neighbours' (a tile, the title, what it holds), with a chevron for the fold.
      el("summary", { class: "server-head" }, tile("location", "blue"), el("div", { class: "who" }, el("strong", { text: t("Location") }), summaryValue),
        el("span", { class: "location-chevron", "aria-hidden": "true" }, HomeswiftCommon.icon("down"))),
      el("p", { class: "help", text: t("Where the home is, for scenes' sunrise and sunset and for the weather.") }),
      nextInfo, searchForm, map.node,
      el("div", { class: "fields" }, field(t("Latitude"), lat), field(t("Longitude"), lon), field(t("Name"), name, t("Only for you to recognise it."))),
      el("div", { class: "actions" },
        // Not primary: the page's one primary is the bridge's Save and restart.
        el("button", { actionIcon: "check", text: t("Save the location"), onclick: () => {
          if (lat.value === "" || lon.value === "" || !lat.reportValidity() || !lon.reportValidity()) return say(line, t("Choose a location on the map or enter valid coordinates."), "error");
          say(line, t("Saving coordinates…"));
          save(typed());
        } }),
        here, forget),
      line);
  }

  /// The Tariff of a kind: what the home pays per kWh of electricity (and what a kWh sent back is paid), or per m³ of
  /// gas or water, by period of the day and week. It edits that kind's latest Tariff; saved with another first day, it
  /// is a new Tariff from that day and the earlier ones keep their prices, so past costs stay right. `tariffs` is every
  /// kind's, shared by the cards: a save writes them all. No restart.
  /// The currencies a Tariff offers first; Other… takes any ISO 4217 code.
  const commonCurrencies = ["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "NZD", "JPY", "CNY", "HKD", "SGD", "INR", "KRW", "BRL", "MXN", "ZAR",
    "SEK", "NOK", "DKK", "ISK", "PLN", "CZK", "HUF", "RON", "TRY", "ILS", "AED"];
  /// The currency of the home's time zone, for a home with no Tariff yet (EUR for Europe/Lisbon).
  const zoneCurrencies = { "Europe/London": "GBP", "Europe/Zurich": "CHF", "Europe/Oslo": "NOK", "Europe/Stockholm": "SEK", "Europe/Copenhagen": "DKK",
    "Europe/Warsaw": "PLN", "Europe/Prague": "CZK", "Europe/Budapest": "HUF", "Europe/Bucharest": "RON", "Europe/Istanbul": "TRY", "Atlantic/Reykjavik": "ISK",
    "Asia/Tokyo": "JPY", "Asia/Shanghai": "CNY", "Asia/Hong_Kong": "HKD", "Asia/Singapore": "SGD", "Asia/Kolkata": "INR", "Asia/Seoul": "KRW",
    "Asia/Dubai": "AED", "Asia/Jerusalem": "ILS", "America/Sao_Paulo": "BRL", "America/Mexico_City": "MXN", "America/Toronto": "CAD",
    "America/Vancouver": "CAD", "Africa/Johannesburg": "ZAR", "Pacific/Auckland": "NZD" };
  const homeCurrency = () => {
    const zone = HomeswiftI18n.homeTimeZone ?? "";
    if (zoneCurrencies[zone]) return zoneCurrencies[zone];
    if (zone.startsWith("Europe/") || /^Atlantic\/(Azores|Madeira|Canary)$/.test(zone)) return "EUR";
    if (zone.startsWith("Australia/")) return "AUD";
    if (zone.startsWith("America/")) return "USD";
    return "EUR";
  };
  /// A currency select of the common ISO currencies, by name, with Other… for any other code. It reads and takes
  /// its code as `value`, like the text field it replaces.
  function currencyPicker(current) {
    const names = new Intl.DisplayNames([HomeswiftI18n.language, "en"], { type: "currency" });
    const initial = (current || homeCurrency()).toUpperCase();
    const codes = commonCurrencies.includes(initial) ? commonCurrencies : [...commonCurrencies, initial];
    const select = el("select", { "aria-label": t("Currency") },
      codes.map((code) => el("option", { value: code, text: `${code} · ${names.of(code) ?? code}` }))
        .sort((a, b) => a.value.localeCompare(b.value)),
      el("option", { value: "other", text: t("Other…") }));
    const other = el("input", { type: "text", placeholder: "EUR", maxLength: 3, pattern: "[A-Za-z]{3}", autocomplete: "off", spellcheck: false,
      "aria-label": t("Currency code"), hidden: true });
    select.value = initial;
    select.addEventListener("change", () => {
      other.hidden = select.value !== "other";
      other.required = !other.hidden;
      if (!other.hidden) other.focus();
    });
    const node = el("span", { class: "currency-picker" }, select, other);
    Object.defineProperty(node, "value", { get: () => select.value === "other" ? other.value.trim() : select.value });
    return node;
  }

  function tariffCard(tariffs, kind = "electricity") {
    const kindOf = (one) => one.kind ?? "electricity";
    const mine = tariffs.filter((one) => kindOf(one) === kind);
    const latest = mine.at(-1) ?? null;
    const electricity = kind === "electricity";
    const perUnit = electricity ? t("Price per kWh") : t("Price per m³");
    const words = {
      electricity: [t("Energy tariff"), t("What the home pays per kWh, for the costs on the Status page"), "bolt", "yellow"],
      gas: [t("Gas tariff"), t("What the home pays per m³ of gas, for the costs on the Status page"), "flame", "orange"],
      water: [t("Water tariff"), t("What the home pays per m³ of water, for the costs on the Status page"), "drop", "blue"],
    }[kind];
    const isoToday = HomeswiftCommon.isoDay(new Date());
    const daysChoices = [["", t("Every day")], ["1,2,3,4,5", t("Weekdays")], ["6,7", t("Weekends")]];
    const start = el("input", { type: "date", value: latest?.start ?? isoToday, required: true });
    const currency = currencyPicker(latest?.currency);
    const exportPrice = el("input", { type: "number", min: 0, step: "any", inputMode: "decimal", value: latest?.exportPrice ?? "", placeholder: t("Not paid") });
    const rows = el("div", { class: "tariff-periods" });
    const message = el("p", { class: "status-line muted", role: "status" });
    /// A price's unit inside its field ("EUR/kWh"), following the currency as it is typed.
    const units = [];
    const unit = (per) => { const node = el("span", { class: "tariff-unit", "aria-hidden": "true" }); node.per = per; units.push(node); showUnits(); return node; };
    function showUnits() {
      const code = currency.value.trim().toUpperCase();
      for (const node of units) node.textContent = `${code}/${node.per}`;
    }
    currency.addEventListener("input", showUnits);
    currency.addEventListener("change", showUnits);
    /// A control with its own small name over it: a phone's period has no column heads (the wide one does, and the
    /// names hide there).
    const cell = (text, control, extra = null) => el("label", { class: `tariff-cell${extra ? " with-unit" : ""}` }, el("span", { class: "tariff-cell-label", text }), control, extra);
    const addRow = (period = { from: "00:00", to: "24:00", price: "" }) => {
      const name = el("input", { type: "text", value: period.name ?? "", placeholder: t("Name, such as Peak"), maxLength: 40, "aria-label": t("Period name") });
      const from = el("input", { type: "time", value: period.from === "24:00" ? "00:00" : period.from, "aria-label": t("From"), title: HomeswiftCommon.homeTimeTitle() });
      // 24:00 is the end of the day: a time input shows it as 00:00.
      const to = el("input", { type: "time", value: period.to === "24:00" ? "00:00" : period.to, "aria-label": t("To"), title: HomeswiftCommon.homeTimeTitle() });
      const days = el("select", { "aria-label": t("Days") }, daysChoices.map(([value, text]) => el("option", { value, text, selected: (period.days ?? []).join(",") === value })));
      const price = el("input", { type: "number", min: 0, step: "any", inputMode: "decimal", value: period.price, placeholder: perUnit, "aria-label": perUnit, required: true });
      const row = el("div", { class: "tariff-period" }, cell(t("Name"), name), cell(t("From"), from), cell(t("To"), to), cell(t("Days"), days),
        cell(perUnit, price, unit(electricity ? "kWh" : "m³")),
        el("button", { type: "button", class: "icon-button", "aria-label": t("Remove this period"), title: t("Remove this period"), onclick: () => row.remove() }, HomeswiftCommon.icon("trash")));
      row.read = () => ({ ...(name.value.trim() ? { name: name.value.trim() } : {}), from: from.value || "00:00",
        // A period ending at midnight ends at 24:00, unless it starts later in the day and runs past midnight.
        to: (to.value || "00:00") === "00:00" ? "24:00" : to.value,
        ...(days.value ? { days: days.value.split(",").map(Number) } : {}), price: Number(price.value) });
      rows.append(row);
    };
    for (const period of latest?.periods ?? []) addRow(period);
    if (!latest) addRow();
    const add = el("button", { type: "button", actionIcon: "plus", text: t("Add a period"), onclick: () => addRow() });
    const save = el("button", { type: "submit", class: "primary", actionIcon: "check", text: t("Save the tariff") });
    const earlier = mine.slice(0, -1).reverse();
    const startDate = (text) => HomeswiftCommon.parseDay(text);
    const longDay = HomeswiftI18n.dateTimeFormat({ day: "numeric", month: "long", year: "numeric" });
    return el("form", { class: "card form-card tariff-card", onsubmit: async (event) => {
      event.preventDefault();
      const tariff = { start: start.value, currency: currency.value.trim().toUpperCase(), periods: [...rows.children].map((row) => row.read()),
        ...(electricity && exportPrice.value !== "" ? { exportPrice: Number(exportPrice.value) } : {}), ...(electricity ? {} : { kind }) };
      // The same first day is the same Tariff of this kind, changed; another is a new one from that day. The other kinds stay.
      const next = [...tariffs.filter((one) => kindOf(one) !== kind || one.start !== tariff.start), tariff].sort((a, b) => a.start.localeCompare(b.start));
      await busy(save, async () => {
        await api("/api/settings/tariffs", { method: "PUT", body: { tariffs: next } });
        tariffs.splice(0, tariffs.length, ...next);
        message.className = "status-line ok";
        message.textContent = t("Saved. Costs follow from {date}.", { date: longDay.format(startDate(tariff.start)) });
      }, (e) => { message.className = "status-line error"; message.textContent = HomeswiftI18n.message(e.message); });
    } },
      el("div", { class: "server-head" }, tile(words[2], words[3]),
        el("div", { class: "who" }, el("strong", { text: words[0] }),
          el("div", { class: "muted", text: words[1] }))),
      el("div", { class: "fields" },
        field(t("Applies from"), start, t("Another day starts a new tariff: the days before it keep their prices.")),
        field(t("Currency"), currency, t("Other… takes any three-letter ISO code.")),
        electricity ? field(t("Export price"), el("span", { class: "tariff-cell with-unit" }, exportPrice, unit("kWh")), t("What a kWh sent back to the grid is paid, if it is.")) : null),
      el("div", { class: "field" }, el("span", { class: "field-title", text: t("Prices") }),
        el("span", { class: "help", text: t("Each part of the week once: a period ending before it starts runs past midnight.") }),
        HomeswiftCommon.homeTimeNote(),
        el("div", { class: "tariff-period tariff-period-head", "aria-hidden": "true" },
          ...[t("Name"), t("From"), t("To"), t("Days"), perUnit].map((text) => el("span", { text })), el("span")),
        rows, el("div", { class: "actions start" }, add)),
      earlier.length ? el("details", { class: "more" }, el("summary", { text: tn("{n} earlier tariff", "{n} earlier tariffs", earlier.length) }),
        el("ul", { class: "tariff-earlier" }, earlier.map((one) => el("li", { text: t("From {date}: {count} periods, in {currency}", {
          date: longDay.format(startDate(one.start)), count: one.periods.length, currency: one.currency }) })))) : null,
      el("div", { class: "actions" }, save), message);
  }

  /// The bridge block of config.json as a form. Saving restarts homeswift: the block is its HomeKit identity.
  function bridgeForm(settings, bridge, main) {
    const input = (key, attrs = {}) => el("input", { type: "text", value: bridge[key] ?? "", name: key, ...attrs });
    const fields = {
      name: input("name", { required: true }),
      port: input("port", { type: "number", min: 1, max: 65535, placeholder: settings.listeningPort ? t("Automatic (now {port})", { port: String(settings.listeningPort) }) : t("Automatic [port]") }),
      // The code the bridge runs with: config.json keeps it sealed, or names it in the vault.
      pin: input("pin", { id: "bridge-pin", class: "mono", placeholder: "031-45-154", pattern: "\\d{3}-\\d{2}-\\d{3}", autocomplete: "off", spellcheck: false, value: settings.setupCode ?? bridge.pin ?? "" }),
      manufacturer: input("manufacturer", { placeholder: "Homeswift" }),
      model: input("model", { placeholder: "Homeswift" }),
      firmwareRevision: input("firmwareRevision", { placeholder: t("The homeswift version") }),
      historyDays: input("historyDays", { type: "number", min: 1, max: 90, step: 1, placeholder: "14" }),
      historyYears: input("historyYears", { type: "number", min: 1, max: 20, step: 1, placeholder: "10" }),
      // Home Time: the host's zone unless one is named; the zones this browser knows.
      timeZone: el("select", { name: "timeZone", "aria-label": t("Home Time") },
        el("option", { value: "", text: t("The host's ({zone})", { zone: settings.hostTimeZone || "?" }) }),
        [...new Set([...(Intl.supportedValuesOf?.("timeZone") ?? []), ...(bridge.timeZone ? [bridge.timeZone] : [])])].sort()
          .map((zone) => el("option", { value: zone, text: zone.replaceAll("_", " ") }))),
      // The Home Language: notifications on shared channels and the daily digest.
      language: el("select", { name: "language", "aria-label": t("Home Language") },
        HomeswiftI18n.languages.map((code) => el("option", { value: code, text: `${HomeswiftI18n.flags[code]} ${HomeswiftI18n.names[code]}` }))),
    };
    fields.timeZone.value = bridge.timeZone ?? "";
    fields.language.value = bridge.language ?? "en";
    const message = el("p", { class: "status-line muted", role: "status" });
    const save = el("button", { actionIcon: "check", class: "primary", type: "submit", text: t("Save and restart") });
    // The setup code is sent only when it changes, so a sealed or vault pin stays as config.json has it; so is the
    // Home Language, so a bridge that names none keeps following its first account's until someone picks one.
    const shownPin = fields.pin.value, shownLanguage = fields.language.value;
    const read = () => Object.fromEntries(Object.entries(fields).map(([key, control]) => {
      const value = control.value.trim();
      return [key, value === "" ? null : ["port", "historyDays", "historyYears"].includes(key) ? Number(value) : value];
    }).filter(([key, value]) => (key !== "pin" || value !== shownPin) && (key !== "language" || value !== shownLanguage)));
    const copied = el("span", { class: "visually-hidden", role: "status" });
    const copyIcon = HomeswiftCommon.icon("copy"), doneIcon = HomeswiftCommon.icon("check");
    copyIcon.classList.add("copy-icon");
    doneIcon.classList.add("copied-icon");
    let copyTimer;
    const copyPin = el("button", { type: "button", class: "icon-button setup-code-copy", title: t("Copy the setup code"), "aria-label": t("Copy the setup code"), onclick: async () => {
      clearTimeout(copyTimer);
      try {
        await HomeswiftCommon.copyText(fields.pin.value.trim());
        copyPin.dataset.copied = "";
        copied.textContent = t("Copied");
      } catch {
        // Selected, ⌘C or Ctrl+C copies it.
        fields.pin.focus();
        fields.pin.select();
        copied.textContent = t("Not copied");
      }
      copyTimer = setTimeout(() => { delete copyPin.dataset.copied; copied.textContent = ""; }, 1600);
    } }, copyIcon, doneIcon);
    // The pairing QR code, for the Home app's camera: the code the bridge runs with, so a new one shows after the restart.
    const qr = settings.setupCode ? el("img", { class: "qr", src: "/api/qr/0.svg", alt: t("Pairing QR code"), width: 120, height: 120 }) : null;
    const qrNote = settings.setupCode ? el("p", { class: "help setup-field-note", text: main?.paired ? t("The bridge is in the Home app. To add it again, reset its pairings below, then scan this code.")
      : t("In the Home app: Add Accessory, then scan this code, or choose More options and type it.") }) : null;
    const portStatus = el("span", { class: "help", role: "status", "aria-live": "polite" });
    const checkPort = async () => {
      if (!fields.port.value.trim()) return "";
      const port = Number(fields.port.value);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(t("Choose a port between 1 and 65535."));
      if (port === settings.listeningPort) return "";
      const answer = await api("/api/config/check-port", { method: "POST", body: { port, host: "0.0.0.0", service: "bridge" } });
      if (!answer.available) throw new Error(t("Port {port} is in use or cannot be opened on this address. Choose another port.", { port: String(port) }));
      return t("Port {port} is available.", { port: String(port) });
    };
    let portTimer, portVersion = 0;
    const schedulePortCheck = () => {
      clearTimeout(portTimer);
      const version = ++portVersion;
      portStatus.className = "help muted";
      portStatus.textContent = fields.port.value ? t("Checking port…") : "";
      portTimer = setTimeout(async () => {
        try { const text = await checkPort(); if (version === portVersion) { portStatus.className = "help ok"; portStatus.textContent = text; } }
        catch (error) { if (version === portVersion) { portStatus.className = "help error"; portStatus.textContent = error.message; } }
      }, 400);
    };
    fields.port.addEventListener("input", schedulePortCheck);
    fields.port.addEventListener("change", schedulePortCheck);
    const stepPort = (direction) => {
      const current = fields.port.value === "" ? (settings.listeningPort || 1) : Number(fields.port.value);
      fields.port.value = String(Math.min(65535, Math.max(1, (Number.isFinite(current) ? current : 1) + direction)));
      fields.port.dispatchEvent(new Event("input", { bubbles: true }));
    };
    fields.port.addEventListener("keydown", (event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault(); stepPort(event.key === "ArrowUp" ? 1 : -1);
      }
    });
    const portControl = el("div", { class: "port-stepper" }, fields.port,
      el("div", { class: "port-stepper-buttons" },
        ...[[1, t("Increase port")], [-1, t("Decrease port")]].map(([direction, label]) => {
          const button = el("button", { type: "button", title: label, "aria-label": label, onclick: () => stepPort(direction) });
          button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${direction === 1 ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"}"/></svg>`;
          return button;
        })));
    // A field homeswift restarts to apply carries a "Restart needed" tag by its title (all but the Home Language).
    const restartTag = () => el("span", { class: "pill restart-tag", text: t("Restart needed") });
    const field = (title, control, help) => {
      const node = HomeswiftCommon.field(title, control, help);
      node.querySelector(".field-title")?.append(" ", restartTag());
      return node;
    };
    const initial = JSON.stringify(read());
    // The button says what saving does: the Home Language alone applies at once, anything else restarts homeswift.
    const restartNeeded = () => {
      const before = JSON.parse(initial), next = read();
      return Object.keys({ ...before, ...next }).some((key) => key !== "language" && JSON.stringify(before[key]) !== JSON.stringify(next[key]));
    };
    const label = save.querySelector("span:not(.action-icon)") ?? save;
    const paintSave = () => { label.textContent = restartNeeded() ? t("Save (restart needed)") : t("Save"); };
    const form = el("form", { class: "card form-card", oninput: paintSave, onchange: paintSave, onsubmit: async (event) => {
      event.preventDefault();
      const next = read();
      if (JSON.stringify(next) === initial) { message.className = "status-line muted"; message.textContent = t("Nothing changed."); return; }
      try { await checkPort(); }
      catch (error) { portStatus.className = "help error"; portStatus.textContent = error.message; fields.port.focus(); return; }
      // The Home Language alone applies at once; everything else in the block is the bridge's identity and restarts it.
      const before = JSON.parse(initial);
      const live = Object.keys({ ...before, ...next }).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(next[key])).every((key) => key === "language");
      if (!live && !(await confirmAction({ title: t("Restart homeswift with these settings?"), danger: false, confirmLabel: t("Save and restart"),
        text: [t("These settings are the bridge's HomeKit identity: homeswift restarts to apply them, and every connection drops for a few seconds."),
          "pin" in next ? t("A new setup code applies to new pairings only: the Home app keeps the bridge.") : ""] }))) return;
      await busy(save, async () => {
        await checkPort();
        const result = await api("/api/settings/bridge", { method: "PUT", body: { settings: next } });
        message.className = "status-line ok";
        message.textContent = app().savedText(result);
      }, (e) => { message.className = "status-line error"; message.textContent = e.message; });
    } },
      el("div", { class: "server-head" }, tile("bridge", "orange"),
        el("div", { class: "who" }, el("strong", { text: t("Bridge") }), el("div", { class: "muted", text: t("How the Home app sees this bridge") }))),
      el("div", { class: "facts lead" }, fact(t("Device ID"), settings.deviceId, { class: "mono" }), fact(t("Listening on port"), settings.listeningPort ?? "?"),
        fact(t("Home app"), main?.paired ? t("Paired · {count}", { count: main.controllers }) : t("Not paired"))),
      el("div", { class: "fields" },
        field(t("Name"), fields.name, t("What the Home app calls the bridge when it is added.")),
        field(t("Port"), portControl, t("The HomeKit server's port; empty picks a free one and keeps it.")),
        // The code and its QR code side by side, across the form: they say the same thing.
        el("div", { class: "field setup-field" },
          el("div", { class: "setup-field-main" },
            el("label", { class: "field-title", for: "bridge-pin" }, t("Setup code"), " ", restartTag()),
            el("div", { class: "setup-code-field" }, fields.pin, copyPin, copied),
            el("span", { class: "help", text: t("The code the Home app asks for, as XXX-XX-XXX. It is never logged.") }), qrNote),
          qr),
        field(t("Manufacturer"), fields.manufacturer), field(t("Model"), fields.model), field(t("Firmware revision"), fields.firmwareRevision),
        field(t("History kept (days)"), fields.historyDays, t("Each change of every accessory, and the Logbook. 14 days when empty.")),
        field(t("Hourly history kept (years)"), fields.historyYears, t("The hourly lowest, average and highest of numbers. 10 years when empty.")),
        field(t("Home Time"), fields.timeZone, t("The home's time zone: Tariffs, Automations, the History and the log run on it. Empty uses the host's.")),
        HomeswiftCommon.field(t("Home Language"), fields.language, t("For what has no one reader: notifications on ntfy, Pushover, Telegram and the webhook, and the daily digest."))),
      el("p", { class: "help", text: t("The device ID stays: a new one is a new bridge to the Home app. To pair again from scratch, reset the bridge's pairings below.") }),
      el("div", { class: "actions" }, save), message);
    portStatus.style.display = "block";
    portControl.parentElement.append(portStatus);
    paintSave();
    return form;
  }

  /// What this machine runs the bridge with: its addresses and the advertiser. Homeswift listens on every
  /// interface and has no setting for the interfaces to bind or advertise on, nor another mDNS backend.
  /// What an address (`a.b.c.d/prefix`) is: the home network, or another one the Home app does not use, with why
  /// it is there.
  function addressKind(address) {
    const [a, b] = address.split(/[./]/).map(Number);
    if (a === 169 && b === 254) return t("Link-local: no network gave this interface an address");
    if (a === 172 && b >= 17 && b <= 31) return t("Most likely a container network (Docker)");
    if (a === 100 && b >= 64 && b <= 127) return t("A VPN (Tailscale and others use these)");
    if (a === 10 || (a === 192 && b === 168) || (a === 172 && b === 16)) return null;
    return t("Not a home network address");
  }

  /// What this machine runs the bridge with: its addresses and the advertiser. Homeswift listens on every
  /// interface and has no setting for the interfaces to bind or advertise on, nor another mDNS backend. The home
  /// network's addresses come first; the others (a container's, link-local, a VPN's) fold away, each saying what it is.
  function networkCard(settings) {
    const addresses = settings.addresses ?? [];
    // 172.17–31 is Docker's, but a router may hand those out too: with no other private address, they are the home's.
    const container = (address) => /^172\.(1[7-9]|2\d|3[01])\./.test(address);
    const anyPrivate = addresses.some((address) => !addressKind(address));
    const kindOf = (address) => !anyPrivate && container(address) ? null : addressKind(address);
    const home = addresses.filter((address) => !kindOf(address));
    const others = addresses.filter((address) => kindOf(address));
    return el("div", { class: "card server" },
      el("div", { class: "server-head" }, tile("system", "grey"),
        el("div", { class: "who" }, el("strong", { text: t("Network") }), el("div", { class: "muted", text: t("Where the Home app finds the bridge") }))),
      el("div", { class: "facts" }, fact(t("Advertised with"), settings.advertiser), fact(t("Port"), settings.listeningPort ?? "?"),
        fact(t("Home network"), home.length ? home.join(", ") : t("None found"), { class: "mono" })),
      others.length ? el("details", { class: "more-options network-others" },
        el("summary", { text: tn("{n} other interface", "{n} other interfaces", others.length) }),
        el("ul", { class: "network-other-list" }, others.map((address) => el("li", {}, el("span", { class: "mono", text: address }), el("span", { class: "muted", text: kindOf(address) }))))) : null,
      el("p", { class: "muted note", text: t("Homeswift listens and advertises on every interface, with the system's mDNS: there is no interface or mDNS backend to choose, as Homebridge's bind and advertiser settings do.") }));
  }

  /// A server's pairing state, and a menu to forget its controllers.
  function pairingCard(bridge) {
    const kind = { main: ["bridge", "orange", t("Main bridge")], child: ["child", "violet", t("Child bridge")], external: ["accessory", "blue", t("Accessory of its own")] }[bridge.kind] ?? ["bridge", "grey", bridge.kind];
    return el("div", { class: "card server" },
      el("div", { class: "server-head" }, tile(kind[0], kind[1]),
        el("div", { class: "who" }, el("strong", { text: bridge.name }), el("div", { class: "muted", text: kind[2] })),
        el("span", { class: `pill status ${bridge.paired ? "on" : "away"}`, text: bridge.paired ? t("Paired · {count}", { count: bridge.controllers }) : t("Not paired") })),
      el("div", { class: "facts" }, fact(t("Device ID"), bridge.deviceId, { class: "mono" }), fact(t("Controllers"), bridge.controllers), fact(t("Admins"), bridge.admins)),
      el("div", { class: "card-foot" },
        // The main bridge's setup code is on this page, above; a child bridge's is on Child bridges.
        el("span", { class: "muted", text: bridge.paired ? t("In the Home app") : bridge.kind === "main" ? t("Waiting to be added: its setup code is above")
          : bridge.kind === "child" ? t("Waiting to be added: its setup code is on Child bridges") : t("Waiting to be added (setup code on the Status page)") }),
        // Named, not behind a menu of one: what it does is on the button.
        el("button", { type: "button", class: "small danger", actionIcon: "key", text: t("Reset pairings…"), onclick: () => resetPairings(bridge) })));
  }

  /// What cannot be taken back, in sight at the foot of the Bridge page rather than in a menu: forgetting the Home
  /// app's pairings of the main bridge, and emptying every accessory cache.
  function dangerZone(main) {
    const row = (title, text, button) => el("div", { class: "danger-zone-row" }, el("div", {}, el("strong", { text: title }), el("p", { class: "muted", text })), button);
    return el("section", { class: "danger-zone-group", "aria-labelledby": "bridge-danger-title" },
      el("h2", { id: "bridge-danger-title", text: t("Danger zone") }),
      el("div", { class: "card rows" },
        main ? row(t("Reset pairings"), t("The Home app forgets {name} with its accessories, rooms, scenes and automations. Add it again with its setup code.", { name: main.name }),
          el("button", { type: "button", class: "danger", actionIcon: "key", text: t("Reset pairings…"), onclick: () => resetPairings(main) })) : null,
        row(t("Reset every cache"), t("Accessories leave HomeKit while the plugins add them again; their ids stay, so rooms and automations come back."),
          el("button", { type: "button", class: "danger", actionIcon: "trash", text: t("Reset every cache…"), onclick: resetCaches }))));
  }

  async function resetPairings(bridge) {
    const ok = await confirmAction({
      title: t("Reset the pairings of {name}?", { name: bridge.name }), confirmLabel: t("Reset pairings"), typed: bridge.name,
      text: [t("Every Home app controller paired with it is forgotten and disconnected. The Home app loses it with its accessories, their rooms, scenes and automations."),
        t("Add it again afterwards with its setup code, as a new bridge.")],
    });
    if (!ok) return;
    await busy(null, async () => { await api("/api/pairings/reset", { method: "POST", body: { bridge: bridge.deviceId, confirm: true } }); app().route(); });
  }

  /// The accessory caches: what each plugin's cache brings back at start, the stale ones first.
  function cachesSection(caches, { folded = false } = {}) {
    const list = [...caches.accessories].sort((a, b) => (b.orphaned || b.restoredOnly) - (a.orphaned || a.restoredOnly) || a.name.localeCompare(b.name));
    const row = (cached) => el("div", { class: "row" },
      el("div", { class: "who" }, el("strong", { text: cached.name }),
        el("div", { class: "muted", text: [cached.mirroredFrom ? t("Mirrored from {source}", { source: cached.mirroredFrom }) : null, cached.instance ?? cached.platform ?? cached.cacheFile, cached.mirroredFrom ? null : cached.bridge, cached.manufacturer, cached.model].filter(Boolean).join(" · ") })),
      cached.orphaned ? el("span", { class: "pill status away", text: t("No block"), title: t("Its block is no longer in config.json") })
        : cached.restoredOnly ? el("span", { class: "pill status away", text: t("Stale"), title: t("Back from the cache, not added again by its plugin") }) : el("span", { class: "pill status on", text: t("Current") }),
      menuButton(t("Actions for {name}", { name: cached.name }), () => [
        { label: t("Remove from the cache…"), icon: "trash", danger: true, onSelect: () => removeCached(cached) },
      ]));
    // Resetting every cache is in the page's Danger zone, named; here only the search and filters.
    const reset = null;
    const search = el("input", { type: "search", class: "search", placeholder: t("Search cached accessories"), "aria-label": t("Search cached accessories") });
    const totalText = tn("{count} in {n} cache file", "{count} in {n} cache files", new Set(list.map((c) => c.cacheFile)).size, { count: list.length });
    const matchCount = el("span", { class: "muted", role: "status", "aria-live": "polite", text: totalText });
    const results = el("div", { class: "card rows cached-search-results" });
    const empty = el("p", { class: "card empty muted cached-search-empty", role: "status", text: t("No accessory matches."), hidden: true });
    const normalize = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
    const selectedStatuses = new Set();
    const entries = list.map((cached) => ({
      status: cached.orphaned ? "orphaned" : cached.restoredOnly ? "stale" : "current",
      node: row(cached),
      text: normalize([cached.name, cached.id, cached.instance, cached.platform, cached.bridge, cached.manufacturer, cached.model, cached.mirroredFrom].filter(Boolean).join(" ")),
    }));
    results.append(...entries.map((entry) => entry.node));
    const filter = () => {
      const terms = normalize(search.value).trim().split(/\s+/).filter(Boolean);
      let count = 0;
      for (const entry of entries) {
        entry.node.hidden = (selectedStatuses.size > 0 && !selectedStatuses.has(entry.status)) || !terms.every((term) => entry.text.includes(term));
        if (!entry.node.hidden) count++;
      }
      matchCount.textContent = terms.length || selectedStatuses.size ?  t("{count} of {total} match", { count, total: list.length }) : totalText;
      results.hidden = count === 0;
      empty.hidden = count !== 0;
    };
    const statuses = [["current", t("Current"), "check"], ["stale", t("Stale"), "history"], ["orphaned", t("No block"), "warning"]];
    const filters = el("button", { type: "button", "aria-haspopup": "menu", "aria-label": t("Filters"), onclick: () => HomeswiftCommon.menu(filters, [
      ...statuses.map(([value, label, icon]) => ({ label, icon, tone: { current: "ok", stale: "warn", orphaned: "error" }[value], count: entries.filter((entry) => entry.status === value && normalize(search.value).trim().split(/\s+/).filter(Boolean).every((term) => entry.text.includes(term))).length, checkbox: true, toggle: true, checked: selectedStatuses.has(value), onSelect: () => {
        if (selectedStatuses.has(value)) selectedStatuses.delete(value); else selectedStatuses.add(value);
        filters.classList.toggle("on", selectedStatuses.size > 0);
        filterCount.textContent = selectedStatuses.size ? String(selectedStatuses.size) : "";
        filter();
      } })),
      { separator: true },
      { label: t("Clear filters"), clearFilters: true, icon: "restore", disabled: !search.value && selectedStatuses.size === 0, onSelect: () => {
        search.value = "";
        selectedStatuses.clear();
        filters.classList.remove("on");
        filterCount.textContent = "";
        filter();
      } },
    ]) }, HomeswiftCommon.icon("sliders"), el("span", { text: t("Filters") }));
    const filterCount = el("span", { class: "cached-filter-count" });
    filters.append(filterCount);
    search.addEventListener("input", filter);
    search.addEventListener("search", filter);
    // Folded under its own heading, the tools need no second one.
    const tools = el("div", { class: "cached-search-tools" }, list.length ? [search, filters] : null, reset);
    return el("section", {},
      folded ? el("div", { class: "section-head" }, matchCount, tools) : sectionHead(t("Cached accessories"), null, matchCount, tools),
      list.length ? [results, empty] : el("div", { class: "card empty" }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("accessory")), el("p", { class: "muted", text: t("No cached accessory.") })));

  }

  async function removeCached(cached) {
    const ok = await confirmAction({
      title: t("Remove {name} from the cache?", { name: cached.name }), confirmLabel: t("Remove"),
      text: cached.mirroredFrom
        ? t("This removes the local copy from Homeswift. The original accessory stays in {source}. The plugin can add the local copy again when it reconnects.", { source: cached.mirroredFrom })
        : t("This removes the accessory from Homeswift and stops publishing it to Apple Home. If the plugin discovers the device again, it can return with the same ids. Devices that are no longer available will not return."),
    });
    if (!ok) return;
    await busy(null, async () => { await api("/api/cached-accessories/remove", { method: "POST", body: { id: cached.id, cacheFile: cached.cacheFile } }); app().route(); });
  }

  async function resetCaches() {
    const ok = await confirmAction({
      title: t("Reset every accessory cache?"), confirmLabel: t("Reset the caches"), typed: "RESET",
      text: [t("Accessories published by Homeswift leave HomeKit while the plugins rebuild their caches. Mirrored accessories stay in their original home; only their local copies are cleared."),
        t("Their ids stay, so rooms and automations come back with the devices; accessories of devices that are gone do not.")],
    });
    if (!ok) return;
    await busy(null, async () => { await api("/api/cached-accessories/reset", { method: "POST", body: { confirm: true } }); app().route(); });
  }

  /// The schedules and the reverse proxy: settings of the web UI's own block, edited in its form.
  function schedulesCard(uiBlock) {
    return el("section", {},
      sectionHead(t("Schedules and proxy"), t("In the web UI's settings")),
      el("div", { class: "card page-note" },
        el("p", { text: t("A scheduled restart (a cron expression), the daily backup (its folder and how long it is kept) and the reverse proxies trusted for X-Forwarded-For and X-Forwarded-Proto are settings of the HomeswiftUI block.") }),
        uiBlock ? el("a", { actionIcon: "sliders", class: "button", href: `/plugins/${uiBlock.slug}?section=proxy`, text: t("Open its settings") }) : null));
  }

  // ---- Updates: this version, the latest release, installing it and relaunching --------------------------------

  async function updatesPage(main) {
    const update = await api("/api/updates");
    const installs = { homebrew: "Homebrew", docker: t("Docker container"), synology: t("Synology package"), source: t("Built from source") };
    const head = el("div", { class: "server-head update-head" });
    const details = el("div", {});
    const message = el("p", { class: "error", role: "alert" });
    let shown = "";
    // The headline is the state: up to date, a release out, installing, waiting for a relaunch, or a failed check.
    const drawHead = () => {
      const state = app().updatePhase(update);
      const [icon, tone] = { current: ["check", "green"], available: ["download", "orange"], installed: ["power", "green"], installing: ["update", "blue"],
        relaunching: ["power", "blue"], error: ["warning", "heat"], idle: ["update", "grey"] }[state];
      const title = {
        current: () => t("Homeswift is up to date"), available: () => t("Homeswift {version} is available", { version: update.latest }),
        installed: () => t("Homeswift {version} is installed", { version: update.installed }), installing: () => t("Installing Homeswift {version}…", { version: update.installing }),
        relaunching: () => t("Restarting into Homeswift {version}…", { version: update.installed }), error: () => t("Could not check for updates"), idle: () => t("Not checked yet"),
      }[state]();
      const meta = [t("This is {version}", { version: update.current }), installs[update.install] ?? update.install,
        update.checkedAt ? t("Checked {when}", { when: HomeswiftCommon.ago(update.checkedAt) }) : null].filter(Boolean).join(" · ");
      // Redrawn (and faded in) only when it says something new, not on each question while an update installs.
      const key = `${state}|${title}|${meta}`;
      if (key === shown) return;
      const fade = shown !== "";
      shown = key;
      head.replaceChildren(tile(icon, tone),
        el("div", { class: `who${fade ? " update-head-changed" : ""}` }, el("strong", { text: title }), el("div", { class: "muted", text: meta })),
        check);
      check.disabled = state === "installing" || state === "relaunching";
    };
    const draw = (next) => {
      Object.assign(update, next);
      automatic.checked = Boolean(update.automatic);
      drawHead();
      // The release's details, its install button among them; they keep the headline current while it installs.
      const card = app().updateCard(update, { embedded: true, changed: (state) => { Object.assign(update, state); drawHead(); } });
      details.replaceChildren(...(card ? [card] : []));
    };
    // `checkForUpdates` of the HomeswiftUI block, written as soon as it changes.
    const automatic = el("input", { type: "checkbox", role: "switch", onchange: async () => {
      const on = automatic.checked;
      automatic.disabled = true;
      message.textContent = "";
      try {
        draw(await api("/api/updates/automatic", { method: "PUT", body: { on } }));
      } catch (error) {
        automatic.checked = !on;
        message.textContent = error.message;
      } finally {
        automatic.disabled = false;
      }
    } });
    const check = el("button", { type: "button", actionIcon: "restore", text: t("Check now"), onclick: (event) => {
      message.textContent = "";
      busy(event.currentTarget, async () => draw(await api("/api/updates/check", { method: "POST", body: {} })), (error) => { message.textContent = error.message; });
    } });
    // No Restart of its own: the release's card offers Relaunch now once an update is installed and waits for it.
    draw(update);
    app().show(main,
      app().pageHead(t("Updates"), t("This version, the latest release, and installing it.")),
      subnav("updates"),
      el("section", { class: "updates-settings" },
        el("div", { class: "card server" },
          head, message, details,
          el("div", { class: "update-preferences" },
            el("label", { class: "toggle" }, el("span", { class: "switch" }, automatic, el("span")),
              el("span", {}, el("span", { class: "field-title", text: t("Check for updates twice a day") }),
                el("p", { class: "help", text: t("Asks GitHub for the latest release and says so on the Status page. The request carries only this version.") })))))));
  }

  // ---- Child bridges -------------------------------------------------------------------------------------

  async function childBridgesPage(main) {
    const [{ childBridges }, status, plugins] = await Promise.all([api("/api/child-bridges"), api("/api/status"), api("/api/plugins")]);
    const slugs = new Map(withSlugs(status.bridges, "bridge").map((bridge) => [bridge.deviceId, bridge.slug]));
    const tone = { ok: "on", degraded: "away", stopped: "paused" };
    // The plugins' own state (the Plugins page's): a bridge that runs can still carry a plugin whose devices do not
    // answer, and its card says both rather than Running alone.
    const instances = new Map((plugins.platforms ?? []).map((instance) => [instance.name, instance]));
    const pluginTrouble = (bridge) => bridge.running ? bridge.instances.map((name) => instances.get(name)).filter(Boolean).flatMap((instance) =>
      instance.noneResponding ? [t("{plugin}: no accessory responds", { plugin: instance.name })]
        : instance.needsAuthorization ? [t("{plugin}: needs signing in again", { plugin: instance.name })]
        : app().failingNow(instance.problem) ? [t("{plugin}: errors in its log", { plugin: instance.name })] : []) : [];
    const card = (bridge) => {
      const failures = Object.entries(bridge.failedPlugins ?? {});
      const trouble = pluginTrouble(bridge);
      const state = bridge.status === "stopped" && bridge.stoppedManually ? t("Stopped by hand") : { ok: t("Bridge running"), degraded: t("Degraded"), stopped: t("Stopped [bridge]") }[bridge.status] ?? bridge.status;
      return el("div", { class: "card server" },
        el("div", { class: "server-head" }, tile("child", "violet"),
          el("div", { class: "who" }, el("strong", { text: bridge.name }), el("div", { class: "muted", text: bridge.plugins.join(", ") || t("No plugin") })),
          el("span", { class: `pill status ${trouble.length && bridge.status === "ok" ? "away" : tone[bridge.status] ?? "standby"}`, text: trouble.length ? [state, ...trouble].join(" · ") : state })),
        el("div", { class: "facts lead" }, fact(t("Device ID"), bridge.id, { class: "mono" }), fact(t("Port"), bridge.port ?? "–"), fact(t("Accessories"), bridge.accessories)),
        el("div", { class: "facts" }, fact(t("Up [uptime]"), bridge.uptimeSeconds == null ? "–" : app().formatDuration(bridge.uptimeSeconds)), fact(t("Restarts"), bridge.restarts),
          fact(t("Pairing"), bridge.paired ? t("Paired · {count}", { count: bridge.controllers }) : t("Not paired"))),
        bridge.instances.length ? el("div", { class: "chips" }, bridge.instances.map((name) => el("span", { class: "chip", text: name }))) : null,
        failures.length ? el("div", { class: "notice-list" }, failures.map(([plugin, reason]) => el("p", { class: "error", text: t("{plugin} did not start: {reason}", { plugin, reason: HomeswiftI18n.message(reason) }) }))) : null,
        bridge.setupCode ? el("div", { class: "setup" },
          el("img", { class: "qr", src: `/api/qr/${bridge.qrIndex}.svg`, alt: t("Pairing QR code"), width: 148, height: 148 }),
          el("div", {}, el("p", { text: t("In the Home app: Add Accessory, then scan this code, or choose More options and type it.") }), el("div", { class: "code", text: bridge.setupCode }))) : null,
        el("div", { class: "card-foot" },
          el("span", { class: "muted", text: bridge.running ? t("Runs inside homeswift") : t("Its accessories show No Response") }),
          menuButton(t("Actions for {name}", { name: bridge.name }), () => [
            { label: t("Restart"), icon: "restore", onSelect: () => control(bridge, "restart") },
            bridge.running ? { label: t("Stop"), icon: "pause", onSelect: () => control(bridge, "stop") } : { label: t("Start"), icon: "play", onSelect: () => control(bridge, "start") },
            { label: t("Show its log"), icon: "logs", href: `/logs?bridge=${encodeURIComponent(slugs.get(bridge.id) ?? "all")}` },
            { label: t("Reset pairings…"), icon: "key", danger: true, onSelect: () => resetPairings({ name: bridge.name, deviceId: bridge.id }) },
          ])));
    };
    const blocks = plugins.blocks.filter((block) => !["HomeswiftUI", "HomeswiftAiKit"].includes(block.platform));
    const empty = (text, ...actions) => el("div", { class: "card empty" }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("child")),
      el("p", { class: "muted", text }), actions.length ? el("div", { class: "actions" }, actions) : null);
    app().show(main,
      app().pageHead(t("Child bridges"), t("Plugins that each run as a HomeKit bridge of their own, inside this process: one can restart without the others.")),
      subnav("child-bridges"),
      // Without a plugin there is nothing to put on a bridge of its own: one empty state, the way to add one.
      // The child bridges first, what this page is for; then the plugins, those on a child bridge first and the
      // ones on the main bridge folded, where one is picked to move it to a bridge of its own.
      blocks.length ? [
        childBridges.length ? el("div", { class: "servers" }, childBridges.map(card))
          : empty(t("No child bridges yet. Configure a plugin below to give it its own bridge.")),
        el("section", {}, sectionHead(t("Plugin bridges")),
          ...(() => {
            const row = (block) => el("div", { class: "row" }, block.childBridge ? tile("child", "violet") : tile("bridge", "grey"),
              el("div", { class: "who" }, el("strong", { text: block.name }),
                block.childBridge ? el("div", {}, el("span", { class: "pill child-bridge", text: t("Child bridge") })) : el("div", { class: "muted", text: t("Main bridge") })),
              el("button", { actionIcon: "sliders", text: t("Configure"), onclick: () => editChildBridge(block) }));
            const own = blocks.filter((block) => block.childBridge), shared = blocks.filter((block) => !block.childBridge);
            return [own.length ? el("div", { class: "card rows" }, own.map(row)) : null,
              shared.length ? el("details", { class: "more-options child-bridge-main", open: !own.length },
                el("summary", { text: tn("{n} plugin on the main bridge", "{n} plugins on the main bridge", shared.length) }),
                el("div", { class: "card rows" }, shared.map(row))) : null];
          })()),
      ] : empty(t("No plugins yet. Add one, then give it a HomeKit bridge of its own here."),
        el("a", { class: "button primary", href: "/plugins", actionIcon: "plus", text: t("Add a plugin") })));
  }

  async function editChildBridge(entry) {
    const path = `/api/config/block/${encodeURIComponent(entry.platform)}/${encodeURIComponent(entry.name)}`;
    let block;
    try { block = await api(path); } catch (error) { HomeswiftCommon.showAlert(error.message); return; }
    const enabled = el("input", { type: "checkbox", checked: Boolean(block._bridge) });
    const name = el("input", { value: block._bridge?.name ?? "", placeholder: entry.name });
    const port = el("input", { type: "number", min: 1, max: 65535, value: block._bridge?.port ?? "", placeholder: t("Automatic") });
    const fields = el("div", { class: "child-bridge-fields" },
      el("label", {}, el("span", { text: t("Name") }), name),
      el("label", {}, el("span", { text: t("Port") }), port));
    const update = () => { name.disabled = port.disabled = !enabled.checked; fields.hidden = !enabled.checked; };
    enabled.addEventListener("change", update); update();
    const result = el("p", { class: "error", role: "status" });
    const cancel = el("button", { actionIcon: "close", type: "button", text: t("Cancel"), onclick: () => dialog.close() });
    const save = el("button", { actionIcon: "check", type: "submit", class: "primary", text: t("Save") });
    const form = el("form", {}, el("h2", { text: entry.name }),
      el("label", { class: "child-bridge-toggle" }, enabled, el("span", { text: t("Run on its own HomeKit bridge") })), fields,
      el("p", { class: "muted", text: t("Moving a plugin between bridges changes where its accessories appear in Apple Home. You may need to pair the new bridge and recreate room assignments or automations. Saving reloads the plugin.") }),
      result, el("div", { class: "actions" }, cancel, save));
    const dialog = el("dialog", { class: "admin-dialog card", "aria-label": entry.name }, form);
    form.addEventListener("submit", async (event) => {
      event.preventDefault(); save.disabled = true; cancel.disabled = true;
      const next = { ...block };
      if (enabled.checked) {
        next._bridge = { ...(block._bridge ?? {}) };
        if (name.value.trim()) next._bridge.name = name.value.trim(); else delete next._bridge.name;
        if (port.value) next._bridge.port = Number(port.value); else delete next._bridge.port;
      } else delete next._bridge;
      try { await api(path, { method: "PUT", body: next }); dialog.close(); app().route(); }
      catch (error) { result.textContent = error.message; save.disabled = cancel.disabled = false; }
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.append(dialog); dialog.showModal();
  }

  async function control(bridge, action) {
    if (action !== "start" && !(await confirmAction({ title: action === "stop" ? t("Stop {name}?", { name: bridge.name }) : t("Restart {name}?", { name: bridge.name }), confirmLabel: action === "stop" ? t("Stop") : t("Restart"), danger: action === "stop",
      text: action === "stop" ? t("Its plugins stop and its accessories show No Response until it starts again, or homeswift restarts.") : t("Its accessories are unavailable for a moment; pairings stay.") }))) return;
    await busy(null, async () => { await api(`/api/child-bridges/${encodeURIComponent(bridge.id)}/${action}`, { method: "POST" }); app().route(); });
  }

  // ---- Backups -------------------------------------------------------------------------------------------

  async function backupsPage(main) {
    const [backups, configBackups] = await Promise.all([api("/api/backups"), api("/api/config/backups")]);
    const message = el("p", { class: "status-line muted", role: "status" });
    const report = (e) => { message.className = "status-line error"; message.textContent = e.message; };
    const now = el("button", { actionIcon: "archive", class: "primary", text: t("Back up now"), onclick: (event) => busy(event.currentTarget, async () => {
      const result = await api("/api/backups", { method: "POST" });
      message.className = "status-line ok";
      message.textContent = t("Kept {file} ({size}).", { file: result.backup.fileName, size: size(result.backup.bytes) });
      setTimeout(() => app().route(), 1200);
    }, report) });
    const instance = el("div", { class: "card server backup-create" },
      el("div", { class: "server-head" }, tile("archive", "green"),
        el("div", { class: "who" }, el("strong", { text: t("Back up this bridge") }),
          el("div", { class: "muted", text: t("config.json, each bridge's HomeKit identity and pairings, accessory caches, plugin files, the web UI's users") }))),
      el("div", { class: "facts" },
        fact(t("Daily backup"), backups.scheduled ? (backups.nextBackup ? t("Next {date}", { date: when(backups.nextBackup) }) : t("On [setting]")) : t("Off [setting]")),
        fact(t("Kept"), tn("{n} day", "{n} days", backups.retentionDays)),
        fact(t("Scheduled restart"), backups.restartCron ? (backups.nextRestart ? t("{cron} · next {date}", { cron: backups.restartCron, date: when(backups.nextRestart) }) : backups.restartCron) : t("None"))),
      el("div", { class: "fact wide" }, el("span", { text: t("Folder") }), el("b", { class: "mono", text: backups.folder, title: backups.folder })),
      el("div", { class: "actions" },
        now, el("a", { actionIcon: "download", class: "button", href: "/api/backups/download", download: "", text: t("Download a backup") })),
      message);
    app().show(main,
      app().pageHead(t("Backups"), t("The whole instance, to move it or start over, and each saved config.json.")),
      subnav("backups"),
      el("div", { class: "backup-actions-grid" }, instance, restoreCard(backups)),
      sectionHead(t("Kept backups"), backups.backups.length ? t("{n}, newest first", { n: backups.backups.length }) : ""),
      backups.backups.length ? el("div", { class: "card rows" }, backups.backups.map(backupRow))
        : el("div", { class: "card empty compact backup-empty" }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("archive")), el("p", { class: "muted", text: t("None yet: the daily backup and Back up now keep them here.") })),
      sectionHead(t("config.json backups"), tn("The file before its last save", "The file before each of its last {n} saves", configBackups.kept)),
      configBackups.backups.length ? el("div", { class: "card rows" }, configBackups.backups.map(configBackupRow))
        : el("div", { class: "card empty" }, el("p", { class: "muted", text: t("None yet: each save of config.json keeps the file it replaces.") })));
  }

  /// A file to restore, dropped or chosen: checked by the bridge, staged, and applied as homeswift restarts.
  function restoreCard(backups) {
    const picker = el("input", { type: "file", accept: ".tar,application/x-tar", class: "hidden" });
    // The sentence around the link, in the page's language: the link goes where {choose} stands.
    const [dropBefore, dropAfter = ""] = t("Drop a backup (.tar) here, or {choose}").split("{choose}");
    const zone = el("div", { class: "drop-zone", role: "button", tabIndex: 0, "aria-label": t("Drop or choose a backup to restore") },
      el("span", { class: "backup-drop-icon", "aria-hidden": "true" }, HomeswiftCommon.icon("restore")),
      el("span", {}, dropBefore, el("strong", { text: t("choose it") }), dropAfter), picker);
    const result = el("div", {});
    const take = async (file) => {
      if (!file) return;
      if (file.size > backups.maxRestoreBytes) { zone.replaceChildren(t("{file} is larger than {size}.", { file: file.name, size: size(backups.maxRestoreBytes) }), picker); return; }
      await restoreArchive(file.name, () => fetch("/api/backups/restore", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/x-tar" }, body: file }), result);
    };
    zone.addEventListener("click", (event) => { if (event.target !== picker) picker.click(); });
    zone.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); picker.click(); } });
    picker.addEventListener("change", () => { take(picker.files[0]); picker.value = ""; });
    zone.addEventListener("dragover", (event) => { event.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", (event) => { event.preventDefault(); zone.classList.remove("over"); take(event.dataTransfer.files[0]); });
    return el("div", { class: "card backup-restore" },
      el("div", { class: "server-head" }, tile("restore", "violet"), el("h2", { text: t("Restore a backup") })),
      el("details", { class: "backup-restore-help" }, el("summary", { text: t("What happens when you restore?") }),
el("p", { class: "muted", text: t("A backup made by Download a backup or kept below replaces this bridge's files as homeswift restarts: its pairings, accessories and plugin settings come back; this machine's bridge and web UI ports stay. Files it does not have stay as they are.") })),
      backups.pendingRestore ? el("p", { class: "ok", text: t("A restore is staged: it applies when homeswift next starts.") }) : null,
      zone, result);
  }

  /// Asks, sends the archive (`send` answers the fetch's Response), and waits for the restart.
  async function restoreArchive(name, send, result) {
    const ok = await confirmAction({
      title: t("Restore {name}?", { name }), confirmLabel: t("Restore and restart"), typed: "RESTORE",
      text: [t("homeswift restarts on the backup's files: config.json, the bridges' HomeKit identities and pairings, accessory caches, plugin files and the web UI's users. What changed since it was made is lost."),
        t("Run one homeswift per backup: two bridges with the same identity make the Home app drop them.")],
    });
    if (!ok) return;
    result.replaceChildren(el("p", { class: "muted", text: t("Checking the backup…") }));
    try {
      const response = await send();
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(HomeswiftI18n.message(answer.error || `HTTP ${response.status}`));
      const staged = answer.created
        ? tn("{n} file from {date} is staged.", "{n} files from {date} are staged.", answer.files, { date: fullDate.format(new Date(answer.created)) })
        : tn("{n} file from the backup is staged.", "{n} files from the backup are staged.", answer.files);
      result.replaceChildren(el("p", { class: "ok", text: `${staged} ${HomeswiftI18n.message(answer.note)}` }),
        answer.skipped?.length ? el("p", { class: "muted", text: t("Left out: {files}.", { files: answer.skipped.join(", ") }) }) : null);
      if (answer.restarting) app().waitForRestart();
    } catch (e) {
      result.replaceChildren(el("p", { class: "error", text: e.message }));
    }
  }

  function backupRow(backup) {
    const result = el("div", {});
    return el("div", { class: "row-block" },
      el("div", { class: "row" },
        el("div", { class: "who" }, el("strong", { text: fullDate.format(new Date(backup.date)) }), el("div", { class: "muted mono", text: backup.fileName })),
        el("span", { class: "muted", text: size(backup.bytes) }),
        menuButton(t("Actions for the backup of {date}", { date: when(backup.date) }), () => [
          { label: t("Download"), icon: "download", href: `/api/backups/${encodeURIComponent(backup.id)}/download` },
          { label: t("Restore…"), icon: "restore", onSelect: () => restoreArchive(fullDate.format(new Date(backup.date)),
            () => fetch(`/api/backups/${encodeURIComponent(backup.id)}/restore`, { method: "POST", credentials: "same-origin" }), result) },
          { label: t("Delete…"), icon: "trash", danger: true, onSelect: async () => {
            if (!(await confirmAction({ title: t("Delete this backup?"), confirmLabel: t("Delete"), text: t("{file} is removed from the folder.", { file: backup.fileName }) }))) return;
            await busy(null, async () => { await api(`/api/backups/${encodeURIComponent(backup.id)}`, { method: "DELETE" }); app().route(); });
          } },
        ])),
      result);
  }

  /// A saved config.json: compared with the file as it is, as a diff, and restored.
  function configBackupRow(backup) {
    const detail = el("div", { class: "row-detail hidden" });
    const compare = async () => {
      if (!detail.classList.contains("hidden")) { detail.classList.add("hidden"); return; }
      detail.classList.remove("hidden");
      detail.replaceChildren(el("p", { class: "muted", text: t("Comparing…") }));
      try {
        const [then, now] = await Promise.all([
          api(`/api/config/backups/${encodeURIComponent(backup.name)}`, { raw: true }), api("/api/config", { raw: true })]);
        detail.replaceChildren(diffView(jsonDiff(JSON.parse(then), JSON.parse(now)), t("this backup"), t("config.json now")));
      } catch (e) { detail.replaceChildren(el("p", { class: "error", text: e.message })); }
    };
    const restore = async () => {
      if (!(await confirmAction({ title: t("Restore this config.json?"), confirmLabel: t("Restore"), text: t("It replaces config.json (which is kept as a backup first) and applies at once, as a save does: plugins reload, and a change to the Bridge settings restarts homeswift.") }))) return;
      await busy(null, async () => {
        const result = await api(`/api/config/backups/${encodeURIComponent(backup.name)}/restore`, { method: "POST" });
        detail.classList.remove("hidden");
        detail.replaceChildren(el("p", { class: "ok", text: `${result.changes.length ? t("Changed: {changes}.", { changes: result.changes.join(", ") }) : t("Nothing changed.")} ${app().savedText(result)}` }));
      });
    };
    return el("div", { class: "row-block" },
      el("div", { class: "row" },
        el("div", { class: "who" }, el("strong", { text: backup.date ? fullDate.format(new Date(backup.date)) : backup.name }), el("div", { class: "muted mono", text: backup.name })),
        el("button", { actionIcon: "code", class: "link", text: t("Compare"), onclick: compare }),
        menuButton(t("Actions for {name}", { name: backup.name }), () => [
          { label: t("Compare with config.json"), icon: "code", onSelect: compare },
          { label: t("Restore…"), icon: "restore", danger: true, onSelect: restore },
        ])),
      detail);
  }

  /// A diff of `jsonDiff` lines: the changes with three lines around them, the rest folded.
  function diffView(lines, before, after) {
    if (!lines.some((line) => line.kind !== "same")) return el("p", { class: "muted", text: t("The same as config.json now.") });
    const keep = new Set();
    lines.forEach((line, index) => { if (line.kind !== "same") for (let k = index - 3; k <= index + 3; k++) keep.add(k); });
    const nodes = [];
    let folded = 0;
    lines.forEach((line, index) => {
      if (!keep.has(index)) { folded++; return; }
      if (folded) { nodes.push(el("span", { class: "diff-fold", text: `  … ${tn("{n} unchanged line", "{n} unchanged lines", folded)}\n` })); folded = 0; }
      nodes.push(el("span", { class: `diff-${line.kind}`, text: `${line.kind === "add" ? "+ " : line.kind === "remove" ? "- " : "  "}${line.text}\n` }));
    });
    if (folded) nodes.push(el("span", { class: "diff-fold", text: `  … ${tn("{n} unchanged line", "{n} unchanged lines", folded)}\n` }));
    return el("div", {}, el("p", { class: "muted", text: `− ${before}   + ${after}` }), el("pre", { class: "diff" }, nodes));
  }

  // ---- Vault: the bridge's credentials by name, their values never shown ---------------------------------------

  const kindNames = { login: t("Login"), apiKey: t("API key"), token: t("Token"), secret: t("Secret [vault]") };
  const kindPlurals = { login: t("Logins"), apiKey: t("API keys"), token: t("Tokens [vault]"), secret: t("Secrets [vault]") };
  const fieldNames = { password: t("Password"), username: t("Username"), key: t("Key"), token: t("Token"), value: t("Value") };
  const fieldName = (field) => fieldNames[field] ?? field;

  async function vaultPage(main) {
    const [vault, plan] = await Promise.all([api("/api/vault"), api("/api/vault/migration")]);
    // One primary on the page: moving config.json's secrets in, while there are some; else adding one.
    const add = el("button", { actionIcon: "plus", class: plan.items.length ? "" : "primary", text: t("Add a secret"), onclick: () => entryDialog(null, vault) });
    app().show(main,
      app().pageHead(t("Vault"), t("The bridge's passwords, keys and tokens by name, sealed on disk. config.json names them as vault:<name>; a saved value is never shown again.")),
      subnav("vault"),
      vault.problems.length ? healthCard(vault.problems, vault) : null,
      plan.items.length ? migrationCard(plan, vault) : null,
      sectionHead(t("Entries"), vault.entries.length ? tn("{n} entry", "{n} entries", vault.entries.length) : "", add),
      vault.entries.length ? entriesFinder(vault)
        : el("div", { class: "card empty" }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("vault")),
          el("p", { class: "muted", text: t("None yet: add one, or move config.json's secrets here.") })));
  }

  /// The entries as rows under a search (names, kinds, the settings and plugins that use them), a filter by what needs
  /// attention, what nothing uses yet or a kind, and an order: the same toolbar as the Plugins page's.
  function entriesFinder(vault) {
    // Missing and failing first, then expired, then expiring; healthy last.
    const attention = (entry) => ({ missing: 0, failing: 0, expired: 1, expiring: 2 })[entry.health] ?? 3;
    const unused = (entry) => !entry.usedBy.length && !entry.owner;
    const lastUsed = (entry) => entry.used ? new Date(entry.used).getTime() : 0;
    const entries = vault.entries.map((entry) => ({ entry, card: entryRow(entry, vault), name: entry.name,
      text: [entry.name, kindNames[entry.kind], entry.owner, ...entry.usedBy].filter(Boolean).join(" ") }));
    const kinds = Object.entries(kindPlurals).filter(([kind]) => vault.entries.some((entry) => entry.kind === kind));
    return app().finder({ grid: el("div", { class: "card rows" }), entries, param: "order", filterParam: "show",
      orders: [["name", t("Name A–Z"), () => 0], ["attention", t("Needs attention first"), (a, b) => attention(a.entry) - attention(b.entry)],
        ["used", t("Recently used"), (a, b) => lastUsed(b.entry) - lastUsed(a.entry)],
        ["users", t("Most used"), (a, b) => b.entry.usedBy.length - a.entry.usedBy.length]],
      filters: [["all", t("All entries"), () => true],
        ["attention", t("Needs attention"), ({ entry }) => attention(entry) < 3],
        ["unused", t("No setting names it"), ({ entry }) => unused(entry)],
        ...kinds.map(([kind, label]) => [kind, label, ({ entry }) => entry.kind === kind])],
      placeholder: t("Search the vault"), sortLabel: t("Sort entries"), filterLabel: t("Show entries"), empty: t("No entry matches."),
      counted: (shown, total) => t("{shown} of {total} entries", { shown, total }) });
  }

  /// When an entry expires, as a warning from 30 days before.
  /// A date for a row that may be months or years away: its year when not this one (without it, last spring's date
  /// read as this spring's, an entry used long ago as expired), with how far it is ("in 3 months", "2 years ago") and
  /// the exact time in its title.
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const dayThisYear = HomeswiftI18n.dateTimeFormat({ day: "numeric", month: "short" });
  const dayAnyYear = HomeswiftI18n.dateTimeFormat({ day: "numeric", month: "short", year: "numeric" });
  function datedWhen(iso) {
    const date = new Date(iso);
    const days = (date - Date.now()) / 86_400_000;
    const far = Math.abs(days);
    const distance = far < 1 ? relative.format(Math.round((date - Date.now()) / 3_600_000), "hour")
      : far < 45 ? relative.format(Math.round(days), "day")
      : far < 365 ? relative.format(Math.round(days / 30.4), "month") : relative.format(Math.round(days / 365.25), "year");
    const day = (date.getFullYear() === new Date().getFullYear() ? dayThisYear : dayAnyYear).format(date);
    return { text: t("{date} ({distance})", { date: day, distance }), title: fullDate.format(date) };
  }

  function expiry(entry) {
    if (!entry.expires) return null;
    const date = new Date(entry.expires);
    const days = (date - Date.now()) / 86_400_000;
    const { text, title } = datedWhen(entry.expires);
    if (days < 0) return el("span", { class: "error", title, text: t("Expired {date}", { date: text }) });
    return el("span", { class: days < 30 ? "warning" : "muted", title, text: t("Expires {date}", { date: text }) });
  }

  /// Each kind's glyph and tone: a list of names reads by kind at a glance.
  const kindLooks = { login: ["user", "blue"], apiKey: ["key", "violet"], token: ["shield", "teal"], secret: ["lock", "grey"] };

  function entryRow(entry, vault) {
    const [glyph, tone] = kindLooks[entry.kind] ?? ["key", "grey"];
    const detail = entry.usedBy.length ? el("div", { class: "row-detail hidden", id: `vault-users-${entry.name}` },
      el("p", { class: "muted", text: t("config.json names it in:") }), el("pre", { class: "mono", text: entry.usedBy.join("\n") })) : null;
    // Who uses it: the count opens the settings that name it, where the eye already is.
    const users = entry.usedBy.length
      ? el("button", { type: "button", class: "link vault-users", actionIcon: "search", "aria-expanded": "false", "aria-controls": detail.id,
        text: tn("Used by {n} setting", "Used by {n} settings", entry.usedBy.length),
        onclick: (event) => event.currentTarget.setAttribute("aria-expanded", String(!detail.classList.toggle("hidden"))) })
      : el("span", { text: entry.owner ? t("Kept by {plugin}", { plugin: entry.owner }) : t("No setting names it") });
    // A login names its fields; the other kinds hold one value, which the kind already says.
    const kind = entry.kind === "login" ? `${kindNames.login} · ${entry.fields.map(fieldName).join(", ")}` : kindNames[entry.kind] ?? entry.kind;
    return el("div", { class: "row-block" },
      el("div", { class: "row vault-row" },
        tile(glyph, tone),
        el("div", { class: "who" }, el("strong", { class: "mono", text: entry.name, title: entry.name }),
          el("div", { class: "muted vault-detail" }, el("span", { text: kind }), el("span", { "aria-hidden": "true", text: "·" }), users)),
        el("span", { class: "vault-when" }, entry.health === "missing" || entry.health === "failing" ? el("span", { class: "error", text: t("A setting cannot read it") })
          // When it was last read; "No setting names it" beside the kind already says it for an entry nothing names.
          : expiry(entry) ?? (entry.used || entry.usedBy.length ? (entry.used
            ? (({ text, title }) => el("span", { class: "muted", title, text: t("Last read {date}", { date: text }) }))(datedWhen(entry.used))
            : el("span", { class: "muted", text: t("Not read since it was saved") })) : null)),
        menuButton(t("Actions for {name}", { name: entry.name }), () => [
          { label: t("Copy the reference"), icon: "copy", onSelect: () => HomeswiftCommon.copyText(`vault:${entry.name}`) },
          { label: t("Replace the value…"), icon: "edit", onSelect: () => entryDialog(entry, vault) },
          { label: t("Delete…"), icon: "trash", danger: true, onSelect: () => removeEntry(entry) },
        ])),
      detail);
  }

  /// The server's rule for an entry's name (Redaction.vaultNamePattern) as an input's `pattern`, which browsers read
  /// with the `v` flag: there a `-` in a class is escaped.
  const namePattern = (vault) => vault.namePattern.replaceAll("-]", "\\-]");

  /// Adds an entry (`entry` null, `suggested` its name) or replaces an entry's values: values are typed, never shown, and
  /// an empty field keeps the one saved.
  function entryDialog(entry, vault, suggested = "") {
    const { kinds } = vault;
    const editing = Boolean(entry);
    const name = el("input", { type: "text", value: entry?.name ?? suggested, required: !editing, disabled: editing, autocomplete: "off", spellcheck: false,
      pattern: namePattern(vault), placeholder: "unifi-home" });
    const kind = el("select", {}, kinds.map(({ kind: value }) => el("option", { value, text: kindNames[value] ?? value, selected: value === (entry?.kind ?? "secret") })));
    const username = el("input", { type: "text", autocomplete: "off", placeholder: editing && entry.fields.includes("username") ? t("Unchanged") : "" });
    const secret = el("input", { type: "password", autocomplete: "new-password", required: !editing, placeholder: editing ? t("Unchanged") : "", spellcheck: false });
    // A long key pasted in is checked by eye before it is sealed for good.
    const reveal = el("button", { type: "button", class: "icon-button", "aria-label": t("Show the value"), title: t("Show the value"), "aria-pressed": "false" }, HomeswiftCommon.icon("eye"));
    reveal.addEventListener("click", () => {
      const shown = secret.type === "password";
      secret.type = shown ? "text" : "password";
      reveal.setAttribute("aria-pressed", String(shown));
      reveal.setAttribute("aria-label", shown ? t("Hide the value") : t("Show the value"));
      reveal.title = reveal.getAttribute("aria-label");
      secret.focus();
    });
    const expires = el("input", { type: "date", value: entry?.expires ? entry.expires.slice(0, 10) : "" });
    const mainField = () => kinds.find((k) => k.kind === kind.value)?.mainField ?? "value";
    const secretTitle = el("span", { class: "field-title" });
    const userField = el("label", { class: "field" }, el("span", { class: "field-title", text: t("Username") }), username);
    const sync = () => {
      secretTitle.textContent = fieldName(mainField());
      userField.classList.toggle("hidden", kind.value !== "login");
      // Another kind starts again: its values are all typed anew.
      secret.required = !editing || kind.value !== entry.kind;
    };
    kind.addEventListener("change", sync);
    const message = el("p", { class: "status-line error", role: "status" });
    const save = el("button", { class: "primary", actionIcon: "check", text: editing ? t("Replace") : t("Add [entry]"), value: "ok" });
    const cancel = el("button", { actionIcon: "close", text: t("Cancel"), value: "cancel", type: "button" });
    const form = el("form", { method: "dialog" },
      el("h2", { id: "vault-entry-title", text: editing ? t("Replace the value of {name}", { name: entry.name }) : t("Add a secret") }),
      el("p", { class: "muted", text: t("The value is sealed with this bridge's key and never shown again: keep the original in your password manager.") }),
      // Replacing a value keeps the name: the title says which entry.
      editing ? null : el("label", { class: "field" }, el("span", { class: "field-title", text: t("Name") }), name),
      el("label", { class: "field" }, el("span", { class: "field-title", text: t("Kind") }), kind),
      userField,
      el("label", { class: "field" }, secretTitle, el("span", { class: "secret-field" }, secret, reveal)),
      el("label", { class: "field" }, el("span", { class: "field-title", text: t("Expires") }), expires,
        el("div", { class: "help", text: t("Optional: the page warns a month before.") })),
      message,
      el("div", { class: "actions" }, cancel, save));
    const dialog = el("dialog", { class: "admin-dialog card", "aria-labelledby": "vault-entry-title" }, form);
    sync();
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const fields = {};
      if (secret.value) fields[mainField()] = secret.value;
      if (kind.value === "login" && username.value) fields.username = username.value;
      // A save sends a value: the date alone is not a change the server takes.
      if (!Object.keys(fields).length) { message.textContent = editing ? t("Type a new value to replace it.") : t("Type the value."); return; }
      const target = editing ? entry.name : name.value.trim();
      busy(save, async () => {
        const body = { kind: kind.value, fields, expires: expires.value ? new Date(`${expires.value}T00:00:00`).toISOString() : null };
        await api(`/api/vault/${encodeURIComponent(target)}`, { method: "PUT", body });
        dialog.close("ok");
        app().route();
      }, (e) => { message.textContent = e.message; });
    });
    cancel.addEventListener("click", () => dialog.close("cancel"));
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    (editing ? secret : name).focus();
  }

  async function removeEntry(entry) {
    if (entry.usedBy.length) {
      HomeswiftCommon.showAlert(t("config.json still names {name} in {settings}: give those settings another value first.", { name: entry.name, settings: entry.usedBy.join(", ") }));
      return;
    }
    const ok = await confirmAction({
      title: t("Delete {name}?", { name: entry.name }), confirmLabel: t("Delete"),
      text: entry.owner ? t("{plugin} keeps it: it signs in again, or asks you to pair again, without it.", { plugin: entry.owner }) : t("Its value is gone for good: the vault keeps no copy."),
    });
    if (!ok) return;
    await busy(null, async () => { await api(`/api/vault/${encodeURIComponent(entry.name)}`, { method: "DELETE" }); app().route(); });
  }

  /// What needs attention, most pressing first (VaultHealth): references to entries the vault does not have, references
  /// that cannot read their entry, entries expired or expiring. Each row has the step that fixes it.
  function healthCard(problems, vault) {
    const count = new Set(problems.map((problem) => problem.entry)).size;
    const says = {
      missing: () => t("Not in the vault: the bridge does not start until it is added again, or its settings get another value."),
      failing: () => t("A setting cannot read it: it names a field the entry does not have, or another plugin's entry."),
      expired: (problem) => t("Expired {date}: replace the value.", { date: when(problem.expires) }),
      expiring: (problem) => t("Expires {date}: replace the value before then.", { date: when(problem.expires) }),
    };
    const fix = (problem) => {
      const entry = vault.entries.find((item) => item.name === problem.entry);
      if (problem.state === "missing") return el("button", { actionIcon: "plus", type: "button", text: t("Add it…"), onclick: () => entryDialog(null, vault, problem.entry) });
      // A plugin's own entry is replaced by the plugin; a setting that names it is changed in that plugin's form.
      return entry && !entry.owner ? el("button", { actionIcon: "edit", type: "button", text: t("Replace the value…"), onclick: () => entryDialog(entry, vault) }) : null;
    };
    return el("div", { class: "card server vault-card attention" },
      el("div", { class: "server-head" }, tile("warning", "orange"),
        el("div", { class: "who" }, el("strong", { text: tn("One entry needs attention", "{n} entries need attention", count) }))),
      el("div", { class: "rows" }, problems.map((problem) => el("div", { class: "row vault-problem" },
        el("div", { class: "who" }, el("strong", { class: "mono", text: problem.entry }),
          el("div", { class: problem.state === "expiring" ? "warning" : "error", text: says[problem.state]?.(problem) ?? problem.state }),
          problem.usedBy.length ? el("div", { class: "muted mono", text: problem.usedBy.join(", ") }) : null),
        fix(problem)))));
  }

  /// config.json's secrets that are not in the vault yet, each with the entry it would become: untick to leave one,
  /// rename an entry, then move them.
  function migrationCard(plan, vault) {
    const names = {};
    const excluded = new Set(plan.items.filter((item) => item.excluded).map((item) => item.id));
    const message = el("p", { class: "status-line muted", role: "status" });
    // The row that names a new entry, by the entry's name: the rows that share it follow its name as it is edited.
    const namers = {};
    const followers = [];
    const rows = plan.items.map((item) => {
      const setting = `${item.name} · ${item.path}`;
      const box = el("input", { type: "checkbox", checked: !item.excluded, "aria-label": t("Move {setting}", { setting }) });
      let target;
      if (item.shared) {
        // An entry another row names (or the vault has): its name is set there, so it is shown, not asked.
        target = el("span", { class: "muted vault-shares" });
        followers.push({ item, target });
      } else {
        target = el("input", { type: "text", value: item.entry, class: "mono", autocomplete: "off", spellcheck: false, disabled: item.excluded,
          pattern: namePattern(vault), "aria-label": t("Entry for {setting}", { setting }) });
        namers[item.entry] = target;
        target.addEventListener("input", () => {
          const typed = target.value.trim();
          if (typed && typed !== item.entry) names[item.id] = typed; else delete names[item.id];
          showShared();
        });
      }
      box.addEventListener("change", () => {
        if (box.checked) excluded.delete(item.id); else excluded.add(item.id);
        if (target.tagName === "INPUT") target.disabled = !box.checked;
        row.classList.toggle("left", !box.checked);
        count();
      });
      const row = el("div", { class: `row vault-move${item.excluded ? " left" : ""}` },
        box, el("div", { class: "who" }, el("strong", { text: item.name }), el("div", { class: "muted mono", text: item.path, title: item.path })), target);
      return row;
    });
    const showShared = () => {
      for (const { item, target } of followers) {
        const namer = namers[item.entry];
        target.textContent = t("Shares {entry}", { entry: namer?.value.trim() || item.entry });
      }
    };
    const move = el("button", { actionIcon: "vault", class: "primary", onclick: (event) => {
      const button = event.currentTarget;
      confirmAction({
        title: t("Move config.json's secrets to the vault?"), confirmLabel: t("Move"), danger: false, confirmIcon: "vault",
        text: [t("Each one becomes an entry, and config.json names it as vault:<name>. config.json is backed up first: restoring that backup undoes it."),
          t("A copy of config.json no longer works on Homebridge: its secrets stay in this bridge's vault.")],
      }).then((ok) => ok && busy(button, async () => {
        const result = await api("/api/vault/migration", { method: "POST", body: { names, exclude: [...excluded] } });
        message.className = "status-line ok";
        message.textContent = `${tn("{n} secret moved.", "{n} secrets moved.", result.moved)} ${result.applied ? app().savedText(result.applied) : ""}`;
        setTimeout(() => app().route(), 1200);
      }, (e) => { message.className = "status-line error"; message.textContent = e.message; }));
    } });
    // The button says how many it moves, and waits while none is ticked.
    const count = () => {
      const moving = plan.items.length - excluded.size;
      move.textContent = tn("Move {n} secret", "Move {n} secrets", moving);
      move.disabled = moving === 0;
    };
    count();
    showShared();
    return el("div", { class: "card server vault-card" },
      el("div", { class: "server-head" }, tile("vault", "violet"),
        el("div", { class: "who" }, el("strong", { text: tn("{n} secret is still in config.json", "{n} secrets are still in config.json", plan.items.length) }),
          el("div", { class: "muted", text: tn("Move it here: the plugin keeps working with the same value.", "Move them here: identical values share one entry, and each plugin keeps working with the same value.", plan.items.length) }))),
      el("div", { class: "rows" }, rows),
      el("div", { class: "actions" }, move),
      message);
  }

  // ---- Audit log -----------------------------------------------------------------------------------------

  const outcomes = [["", t("Every outcome")], ["ok", t("Done [outcome]")], ["failed", t("Failed")], ["notConfirmed", t("Not confirmed")]];

  async function auditPage(main) {
    const params = new URLSearchParams(location.search);
    const scope = el("select", { "aria-label": t("Search scope") },
      el("option", { value: "tool", text: t("Tool or route") }),
      el("option", { value: "client", text: t("Client or user") }));
    scope.value = params.has("client") ? "client" : "tool";
    const search = el("input", { type: "search", class: "search", placeholder: t("Search"),
      value: params.get(scope.value) ?? "", "aria-label": t("Search") });
    const select = (choices, value, label) => {
      const control = el("button", { class: "audit-picker", type: "button", "aria-label": label, "aria-haspopup": "menu" });
      control.value = value;
      control.counts = new Map();
      const counted = (v, label) => control.counts.has(v) ? `${label} (${control.counts.get(v)})` : label;
      const paint = () => control.replaceChildren(el("span", { text: counted(control.value, choices.find(([v]) => v === control.value)?.[1] ?? label) }), el("span", { text: "⌄", "aria-hidden": "true" }));
      control.addEventListener("click", () => HomeswiftCommon.menu(control, choices.map(([v, text]) => ({ label: text, count: control.counts.get(v), disabledReason: t("No audit entries match the current filters."), checked: control.value === v, onSelect: () => { control.value = v; paint(); control.dispatchEvent(new Event("change")); } }))));
      control.paint = paint;
      control.addEventListener("change", paint);
      paint();
      return control;
    };
    const phone = HomeswiftCommon.phone;
    // A phone follows new entries as the Logs page does (HomeswiftCommon.followControls): a pause button beside Filters
    // (play once paused), the page at its end, a round arrow back to it while scrolled away.
    let following = true;
    const followUI = HomeswiftCommon.followControls({ following: () => following, setFollowing: (on) => {
      following = on;
      followUI.paint();
      if (on) { followUI.toEnd(true); load(true); }
    } });
    const outcome = select(outcomes, params.get("outcome") ?? "", t("Outcome"));
    // The shared ranges (HomeswiftCommon.rangePresets), as segments, as on the Logs page and the Logbook.
    const range = HomeswiftCommon.rangeControl(params, { fallback: "7d", earliestDays: 90, changed: () => { clearTimeout(typing); typing = setTimeout(load, 0); } });
    const count = el("span", { class: "muted count", role: "status", "aria-live": "polite" });
    const body = el("div", {});
    let loads = 0;   // the answer drawn is the last request's, however they arrive
    let drawn = "";   // the entries drawn (their count and both ends): a refresh that finds the same draws nothing
    const rowsByKey = new Map();   // the rows drawn, by entry, kept across refreshes
    /// `quiet`: the phone's live refresh. It asks for no counts, leaves the address and the pickers as they are, and
    /// draws only when the entries changed.
    async function load(quiet = false) {
      const own = ++loads;
      const query = new URLSearchParams();
      if (search.value.trim()) query.set(scope.value, search.value.trim());
      if (outcome.value) query.set("outcome", outcome.value);
      // The range in the address as every page keeps it (`since`, and `from`, `to` for Custom…); the server gets its bounds.
      if (!quiet) {
        const address = new URLSearchParams(query);
        range.address(address);
        window.history.replaceState(null, "", `/settings/audit${address.size ? `?${address}` : ""}`);
      }
      const span = range.span();
      if (span?.[0]) query.set("since", span[0].toISOString());
      if (span?.[1]) query.set("until", span[1].toISOString());
      if (!quiet) {
        count.textContent = t("Loading…");
        outcome.counts.clear(); outcome.paint();
        // The server counts each outcome against the current text and range, in the same pass (`spans` asks for them).
        query.set("spans", "");
      }
      let found;
      try { found = await api(`/api/audit?${query}`); } catch (e) { if (own === loads && !quiet) count.textContent = e.message; return; }
      if (own !== loads) return;
      const shape = `${phone.matches}|${found.enabled}|${found.total}|${found.entries[0]?.ts ?? ""}|${found.entries.at(-1)?.ts ?? ""}|${found.entries.length}`;
      if (quiet && shape === drawn) return;
      drawn = shape;
      if (!quiet) {
        outcome.counts = new Map(Object.entries(found.counts?.outcome ?? {}));
        outcome.paint();
      }
      if (!found.enabled) {
        count.textContent = "";
        body.replaceChildren(el("div", { class: "card empty" }, el("p", { class: "muted" }, t("The audit log is off, so changes are not recorded."), " ",
          // The key stays out of the sentence: it is where config.json turns the log off.
          el("a", { href: "/settings/config", title: "HomeswiftAiKit › mcp › http › auditLog", text: t("Show in config.json") }))));
        return;
      }
      // A refresh's count is not read out each time it changes, only one asked for.
      count.setAttribute("aria-live", quiet ? "off" : "polite");
      count.textContent = t("{shown} of {total}", { shown: found.entries.length, total: found.total });
      // On a phone the newest is at the foot, by the bar, where new entries arrive (as the Logs page); elsewhere, first.
      const ordered = phone.matches ? [...found.entries].reverse() : found.entries;
      const atEnd = followUI.atEnd();
      // Each entry keeps its row from one draw to the next (by its time, who and what): a refresh adds the new ones and
      // drops those gone, so an open Details stays open and the entry being read stays where it is.
      const keyOf = (entry) => `${entry.ts}|${entry.principal}|${entry.client}|${entry.tool}|${entry.ok}|${entry.notConfirmed}`;
      const kept = new Map(rowsByKey);
      rowsByKey.clear();
      const rows = ordered.map((entry) => {
        const key = keyOf(entry);
        const row = kept.get(key) ?? auditRow(entry);
        rowsByKey.set(key, row);
        return row;
      });
      const tbody = $(".audit-results tbody", body);
      if (rows.length && tbody) {
        tbody.replaceChildren(...rows);
        $(".audit-results .note", body).textContent = found.path;
      } else body.replaceChildren(rows.length ? el("div", { class: "card audit-results" }, el("div", { class: "table-scroll" }, el("table", { class: "data-table" },
        el("thead", {}, el("tr", {}, [t("Time"), t("Who"), t("What"), t("Outcome"), t("Details")].map((text) => el("th", { text })))),
        el("tbody", {}, rows))), el("p", { class: "muted note", text: found.path }))
        : el("div", { class: "card empty" }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("shield")), el("p", { class: "muted", text: t("Nothing in this range matches.") })));
      // Following, from the end (or a first draw), the page stays at the newest; there, the arrow back is not needed.
      if (phone.matches && following && (!quiet || atEnd)) followUI.toEnd(); else followUI.showLatest();
    }
    let typing = null;
    search.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(load, 250); });
    for (const choice of [outcome, scope]) choice.addEventListener("change", () => { clearTimeout(typing); typing = setTimeout(load, 0); });
    const searchLabel = el("label", {}, el("span", { class: "visually-hidden", text: t("Search") }), search);
    const filtersCard = el("div", { class: "card audit-filters" },
      el("div", { class: "audit-filter-grid" },
        el("div", { class: "audit-range" }, el("span", { text: t("Time range") }), range.control),
        el("label", {}, el("span", { text: t("Outcome") }), outcome),
        el("div", { class: "audit-search" },
          el("label", {}, el("span", { class: "visually-hidden", text: t("Search scope") }), scope),
          searchLabel)),
      el("div", { class: "audit-filter-footer" }, count,
        HomeswiftCommon.clearFilters([[search, ""], [outcome, ""]], { active: () => range.chosen(), events: [[range.control, "change"]],
          reset: () => { clearTimeout(typing); range.reset(); } })));
    // A phone (as the Logs and Plugins pages): one glass bar above the tab bar, the search, Filters (the filters card as
    // a sheet over the bar, its badge counting the range and outcome that are not the defaults) and Follow.
    const filters = HomeswiftCommon.filtersToggle(filtersCard);
    const bar = el("div", { class: "audit-bar phone-bar" }, filters.button, followUI.button, HomeswiftCommon.assistantButton());
    const showCount = () => filters.count(Number(outcome.value !== "") + Number(range.chosen()));
    for (const choice of [outcome, range.control]) choice.addEventListener("change", showCount);
    showCount();
    // While following, a phone reads the entries again every few seconds, unless the filters or a menu cover the page
    // or the tab is hidden. The timer goes with the page.
    // A page still loading when another view was asked for never reaches the document: its timer stops at the first tick.
    const refresh = setInterval(() => {
      if (!bar.isConnected) { clearInterval(refresh); return; }
      if (phone.matches && following && !document.hidden && !filters.isOpen() && !HomeswiftCommon.menuOpen()) load(true);
    }, 4000);
    HomeswiftCommon.viewSignal().addEventListener("abort", () => clearInterval(refresh));
    // The search sits in the bar on a phone, with the filters elsewhere.
    const placeSearch = () => {
      if (phone.matches) bar.prepend(search);
      else { searchLabel.append(search); filters.open(false); }
    };
    // Between a phone and a wider window the entries change order (the newest at the foot, or first): drawn again.
    phone.addEventListener("change", () => { placeSearch(); load(true); }, { signal: HomeswiftCommon.viewSignal() });
    placeSearch();
    app().show(main,
      app().pageHead(t("Audit log"), t("Every change made through the MCP server, the Assistant's chat and this web UI, with who made it.")),
      subnav("audit"), filtersCard, body, bar, followUI.latest);
    await load();
  }

  /// What an audit entry did, as a person says it: the web UI's routes ("PUT /api/settings/bridge") and the MCP
  /// tools ("set_accessory") in words; the route or tool itself stays under Details.
  const auditActions = [
    [/^POST \/api\/restart$/, () => t("Restarted the bridge")],
    [/^(PUT|PATCH) \/api\/settings\/bridge$/, () => t("Changed the bridge's settings")],
    [/^(PUT|PATCH) \/api\/settings\/tariffs$/, () => t("Changed the energy prices")],
    [/^(PUT|PATCH) \/api\/settings\/location$/, () => t("Set where the home is")],
    [/^(PUT|PATCH) \/api\/settings\/accessories\//, () => t("Changed an accessory's settings")],
    [/^(PUT|POST) \/api\/config$/, () => t("Saved config.json")],
    [/^POST \/api\/config\/restore/, () => t("Restored config.json")],
    [/^(PUT|PATCH) \/api\/notifications/, () => t("Changed the notifications")],
    [/^POST \/api\/notifications\/test/, () => t("Sent a test notification")],
    [/^POST \/api\/backups\/restore|^POST \/api\/restore/, () => t("Restored a backup")],
    [/^POST \/api\/backups/, () => t("Made a backup")],
    [/^DELETE \/api\/backups/, () => t("Deleted a backup")],
    [/^POST \/api\/vault/, () => t("Added a secret to the vault")],
    [/^(PUT|PATCH) \/api\/vault/, () => t("Replaced a secret in the vault")],
    [/^DELETE \/api\/vault/, () => t("Deleted a secret from the vault")],
    [/^POST \/api\/cached-accessories\/reset/, () => t("Reset every accessory cache")],
    [/^POST \/api\/cached-accessories\/remove/, () => t("Removed an accessory from the cache")],
    [/^POST \/api\/pairings/, () => t("Reset a bridge's pairings")],
    [/^POST \/api\/child-bridges\/[^/]+\/restart/, () => t("Restarted a child bridge")],
    [/^POST \/api\/child-bridges\/[^/]+\/stop/, () => t("Stopped a child bridge")],
    [/^POST \/api\/child-bridges\/[^/]+\/start/, () => t("Started a child bridge")],
    [/^POST \/api\/updates\/install/, () => t("Installed an update")],
    [/^POST \/api\/updates\/check/, () => t("Checked for updates")],
    [/^(PUT|POST) \/api\/updates\/automatic/, () => t("Changed automatic update checks")],
    [/^POST \/api\/import/, () => t("Imported a configuration")],
    [/^(PUT|PATCH|POST) \/api\/accessories\/[^/]+\/(characteristic|set|toggle|on|off|turn|press|dim)/, () => t("Controlled an accessory")],
    [/^POST \/api\/accessories\/[^/]+\/identify/, () => t("Identified an accessory")],
    [/^POST \/api\/scenes\/[^/]+\/(run|recall)/, () => t("Ran a scene")],
    [/^(POST|PUT) \/api\/scenes/, () => t("Saved a scene")],
    [/^DELETE \/api\/scenes/, () => t("Deleted a scene")],
    [/^POST \/api\/automations\/[^/]+\/run/, () => t("Ran an automation")],
    [/^(POST|PUT) \/api\/automations/, () => t("Saved an automation")],
    [/^DELETE \/api\/automations/, () => t("Deleted an automation")],
    [/^(PUT|PATCH) \/api\/layout/, () => t("Arranged the widgets")],
    [/^POST \/api\/plugins\/[^/]+\/(pause|resume)/, () => t("Paused or resumed a plugin")],
    [/^(POST|PUT|PATCH) \/api\/plugins/, () => t("Changed a plugin")],
    [/^DELETE \/api\/plugins/, () => t("Removed a plugin")],
    [/^(POST|PUT|PATCH|DELETE) \/api\/users/, () => t("Changed the users")],
    [/^(POST|PUT|PATCH|DELETE) \/api\/account/, () => t("Changed their own account")],
    [/^(POST|DELETE) \/api\/(tokens|oauth)/, () => t("Changed an app's access")],
    [/^(POST|PUT|DELETE) \/api\/matter/, () => t("Changed Matter")],
    [/^POST \/api\/cameras\/[^/]+\/talk/, () => t("Talked through a camera")],
    [/^POST \/api\/setup\/discover$/, () => t("Looked for devices")],
    [/^POST \/api\/setup\/[^/]+\/cancel$/, () => t("Stopped setting up a device")],
    [/^POST \/api\/setup/, () => t("Set up a device")],
  ];
  function auditAction(tool) {
    const found = auditActions.find(([pattern]) => pattern.test(tool));
    if (found) return found[1]();
    // Another route: what was done, by its method, to what its path names.
    const route = /^(GET|POST|PUT|PATCH|DELETE) \/api\/(.+)$/.exec(tool);
    if (route) {
      const what = route[2].split("/").filter((part) => !/^[0-9a-f:-]{8,}$/i.test(part)).map((part) => decodeURIComponent(part).replaceAll("-", " ")).join(" › ");
      return { POST: t("Did {what}", { what }), PUT: t("Changed {what}", { what }), PATCH: t("Changed {what}", { what }), DELETE: t("Removed {what}", { what }), GET: t("Read {what}", { what }) }[route[1]];
    }
    // An MCP tool: its name in words ("set_accessory" → "Set accessory").
    const words = tool.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  function auditRow(entry) {
    const [text, kind] = entry.notConfirmed ? [t("Not confirmed"), "away"] : entry.ok ? [t("Done [outcome]"), "on"] : [t("Failed"), "away"];
    const args = entry.args && Object.keys(entry.args).length ? JSON.stringify(entry.args) : "";
    return el("tr", {},
      el("td", { text: entry.ts ? dateTime.format(new Date(entry.ts)) : "–", title: entry.ts ?? "" }),
      el("td", {}, el("strong", { text: entry.principal ?? "?" }), el("div", { class: "muted", text: `${entry.client ?? "?"} · ${entry.scope ?? ""}` })),
      el("td", { title: entry.tool, text: entry.dryRun ? t("{tool} (dry run)", { tool: auditAction(entry.tool ?? "") }) : auditAction(entry.tool ?? "") }),
      el("td", {}, el("span", { class: `pill status ${kind}`, text })),
      el("td", { class: "audit-details" }, entry.error ? el("div", { class: "error", text: entry.error }) : null,
        el("details", {}, el("summary", { text: t("Details") }), el("div", { class: "mono muted audit-route", text: entry.tool }), args ? HomeswiftCommon.jsonView(entry.args) : null)));
  }

  // ---- An accessory's history -----------------------------------------------------------------------------

  const formatKWh = (value, top) => HomeswiftCommon.kWh(value, top);

  /// An accessory's History: its sheet, on the History tab (history.js).
  /// A Meter's row on Status gives only the accessory's id and name: the sheet needs the whole accessory.
  async function showHistory(accessory) {
    let full = accessory;
    if (!accessory.services) {
      try { full = (await api("/api/accessories")).find((one) => one.id === accessory.id) ?? accessory; } catch { /* the sheet with what is known */ }
    }
    try { HomeswiftWidgets.open({ services: [], ...full, consumption: full.consumption || accessory.consumption }, { tab: "history" }); }
    catch (e) { HomeswiftCommon.showAlert(e.message); }
  }

  /// The energy each of an accessory's meters measured over the last `hours`, as cards of bars: drawn above the line,
  /// returned below it; by hour over a day, by day beyond.
  async function consumptionCards(accessory, hours) {
    if (!accessory.consumption) return [];
    const timeZone = HomeswiftI18n.timeZone;
    let found;
    try { found = await api(`/api/metrics/consumption?${new URLSearchParams({ accessory: accessory.id, hours, timeZone })}`); }
    catch (e) { return [el("p", { class: "error", text: e.message })]; }
    const hourly = found.step === "hour";
    const hourFormat = HomeswiftI18n.dateTimeFormat({ hour: "2-digit", minute: "2-digit", hour12: false });
    const dayFormat = HomeswiftI18n.dateTimeFormat({ weekday: "short", day: "numeric" });
    const longFormat = HomeswiftI18n.dateTimeFormat(hourly ? { weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false } : { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const monthFormat = HomeswiftI18n.dateTimeFormat({ month: "short" });
    const dateOf = (text) => HomeswiftCommon.parseDay(text);
    // A Meter with an Energy Role measures the Home Energy, not its own device's use (a STREAM's meters are the whole
    // home's): it is named by its role, the grid's and the home's use said to be the whole home's.
    const roleNames = { home: t("Home use"), grid: t("Grid"), solar: t("Solar"), battery: t("Battery") };
    return found.meters.map((meter) => {
      // Gas and water in m³ at their own Tariff; electricity in kWh at the grid's price.
      const utility = meter.kind === "gas" || meter.kind === "water";
      const format = utility ? HomeswiftCommon.cubicMetres : formatKWh;
      const currency = meter.currency ?? found.currency;
      const returns = meter.bars.some((bar) => bar.returned > 0);
      const body = el("div", { class: "chart-body" });
      const kindName = meter.kind === "gas" ? t("Gas") : meter.kind === "water" ? t("Water") : t("Consumption");
      const roleName = roleNames[meter.role];
      // A Meter's own name only when it says more than its role's (a STREAM's are its roles' keys).
      const label = meter.label && meter.label.toLowerCase() !== meter.role ? meter.label : null;
      const title = roleName ? (label ? `${roleName} · ${label}` : roleName)
        : !label ? kindName : utility ? `${kindName} · ${label}` : t("Consumption · {meter}", { meter: label });
      const span = hourly ? t("By hour") : t("By day");
      const card = el("div", { class: "card chart-card consumption-card" },
        el("div", { class: "chart-head" }, el("div", { class: "who" }, el("strong", { text: title }),
          el("div", { class: "muted", text: meter.role === "home" || meter.role === "grid" ? `${span} · ${t("Whole home")}` : span })),
        el("b", { class: "chart-figure", text: format(meter.consumption ?? 0), title: t("Used in this range") })),
        body,
        el("div", { class: "muted chart-detail", text: [
          // Its cost in its Tariff's currency: gas and water at their own, electricity at the grid's.
          currency && meter.cost != null ? t(utility ? "{cost} at its tariff, hour by hour" : "{cost} at the grid's price, hour by hour", { cost: HomeswiftCommon.money(meter.cost, currency) }) : null,
          returns ? t("{value} returned", { value: format(meter.returned ?? 0) }) : null].filter(Boolean).join(" · ") }));
      // Beyond two months of days, the months are labelled (a January by its year), not the days.
      const byMonth = !hourly && meter.bars.length > 62;
      const bars = meter.bars.map((bar, index) => {
        const date = dateOf(bar.date), zoned = HomeswiftI18n.zoned(date);
        // Every third hour labelled, every day.
        const label = hourly ? (index % 3 ? "" : hourFormat.format(date)) : dayFormat.format(date);
        const mark = byMonth && zoned.day === 1 ? (zoned.month === 0 ? String(zoned.year) : monthFormat.format(date)) : null;
        return { label, mark, narrow: String(hourly ? (index % 6 ? "" : zoned.hours) : zoned.day), title: longFormat.format(date), values: bar.hours ? bar : null };
      });
      HomeswiftChart.stackedBars(body, { title, format, unit: (max) => max < 1 ? (utility ? 0.01 : 0.001) : 1, bars, hourly,
        // Gas in orange, as on its card; water and electricity in blue.
        segments: [{ label: t("Used"), tone: meter.kind === "gas" ? 2 : 1, value: (values) => values?.consumption ?? null },
          ...(returns ? [{ label: t("Returned"), tone: 4, value: (values) => values?.returned == null ? null : -values.returned }] : [])] });
      return card;
    });
  }

  // ---- Overview: what homeswift runs, as a radial tree: homeswift at the centre, its bridges on the first ring, their
  // plugins on the second, and each plugin's accessories as dots on the outer ring, in their branch's colour.

  const svgNamespace = "http://www.w3.org/2000/svg";
  /// An SVG element; children are nodes or strings, and null children are skipped.
  function svgNode(tag, attrs = {}, ...children) {
    const node = document.createElementNS(svgNamespace, tag);
    for (const [key, value] of Object.entries(attrs)) if (value != null) node.setAttribute(key, value);
    for (const child of children) if (child != null) node.append(typeof child === "string" ? document.createTextNode(child) : child);
    return node;
  }

  // Each inner ring's radius as a share of the outer one: the bridges', the plugins' and the device types'.
  const ringShares = { top: 0.42, plugin: 0.62, group: 0.84 };
  // An accessory's disc (its radius) and the gap kept between two discs on the outer ring.
  const disc = { radius: 11.5, gap: 14 };
  // The radius of a node on each inner ring (a bridge, a plugin, a device type) and the gap kept between two of them.
  const nodeRadius = { top: 17, plugin: 12, group: 13 }, nodeGap = 8;
  // The room a node takes along its ring: its width and the gap after it.
  const nodeRoom = (ring) => 2 * nodeRadius[ring] + nodeGap;
  // A plugin's branch (the plugin, its device types and accessories) takes one of the reference palette's eight
  // categorical slots in config.json's order, the ninth plugin the first slot again (never a generated hue); bridges are
  // neutral, the trunks the plugins hang from.
  const branchColors = ["--viz-1", "--viz-2", "--viz-3", "--viz-4", "--viz-5", "--viz-6", "--viz-7", "--viz-8"];
  /// An accessory category's name (AccessoryCategory's cases), else its words spaced out.
  const categoryNames = { other: t("Other"), bridge: t("Bridge"), fan: t("Fan"), garageDoorOpener: t("Garage door"), lightbulb: t("Lightbulb"),
    doorLock: t("Lock"), outlet: t("Outlet"), switch: t("Switch"), thermostat: t("Thermostat"), sensor: t("Sensor"),
    securitySystem: t("Security system"), door: t("Door"), window: t("Window"), windowCovering: t("Window covering"),
    programmableSwitch: t("Programmable switch"), rangeExtender: t("Range extender"), ipCamera: t("Camera"), camera: t("Camera"),
    videoDoorbell: t("Doorbell"), airPurifier: t("Air purifier"), heater: t("Heater"), airConditioner: t("Air conditioner"),
    humidifier: t("Humidifier"), dehumidifier: t("Dehumidifier"), appleTV: "Apple TV", homePod: "HomePod", speaker: t("Speaker"),
    airport: "AirPort", sprinkler: t("Sprinkler"), faucet: t("Faucet"), showerHead: t("Shower head"), television: t("Television"),
    targetController: t("Remote"), wifiRouter: t("Wi-Fi router"), audioReceiver: t("Audio receiver"), tvSetTopBox: t("Set-top box"),
    tvStreamingStick: t("Streaming stick") };
  const categoryName = (key = "") => categoryNames[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (first) => first.toUpperCase());
  /// Whether `accessory` is of the device type `category` in a filter: a doorbell is a Camera too, its camera being one.
  const hasCategory = (accessory, category) => accessory.category === category || ((category === "ipCamera" || category === "camera") && accessory.camera === true);
  /// The icon that stands for a device's category: its widget tile's, else a generic one.
  const deviceIcon = (category) => HomeswiftWidgets.categoryIcon(category) ?? "generic";
  /// An accessory's icon: the one its tile shows (its main service's widget, else its category's), else a generic one.
  const accessoryIcon = (accessory) => HomeswiftWidgets.accessoryIcon(accessory) ?? "generic";
  /// A device's status for its tooltip: unavailable, else whether it is on, its brightness and its temperature when it reports them.
  function deviceStatus(accessory) {
    if (accessory.paused) return t("Paused");
    if (accessory.unavailable) return t("No Response");
    const characteristics = (accessory.services ?? []).flatMap((service) => service.characteristics ?? []);
    const value = (type) => characteristics.find((one) => one.type === type)?.value;
    const parts = [];
    if (typeof value("On") === "boolean") parts.push(value("On") ? t("On") : t("Off"));
    if (typeof value("Brightness") === "number") parts.push(`${value("Brightness")}%`);
    if (typeof value("CurrentTemperature") === "number") parts.push(`${Math.round(value("CurrentTemperature") * 10) / 10} °C`);
    return parts.length ? parts.join(" · ") : t("Available");
  }
  // Graph coordinates have homeswift at the origin.
  const polar = (radius, angle) => [radius * Math.cos(angle), radius * Math.sin(angle)];

  /// What the graph and its table show, from /api/status (bridges), /api/plugins (blocks and their platforms) and
  /// /api/accessories. A plugin block sits under the bridge its platform entry names; a plugin's accessories are the
  /// ones of its platform on that bridge, given to the first block that has them. A `filter` (see `overviewFilter`)
  /// keeps the accessories it matches, and only the plugins and bridges that still have some.
  /// A plugin's branch, or one of the Matter block's: its accessories by device type, then name.
  function branchOf(fields, leaves) {
    leaves.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    const sub = fields.paused ? t("Paused") : leaves.length ? tn("{n} accessory", "{n} accessories", leaves.length, {}) : t("No accessories");
    return { kind: "plugin", ...fields, leaves, sub };
  }

  /// The ids of the Matter block's devices, from /api/matter (nothing else of it is kept: it carries pairing codes).
  const matterIDs = (matter) => matter?.enabled ? {
    own: new Set((matter.ownDevices ?? []).map((device) => device.id)), bridged: new Set((matter.devices ?? []).map((device) => device.id)),
  } : null;

  /// What every graph is built from, worked out once (a search or filter only narrows it): what the endpoints gave, and
  /// the plugin blocks in config.json's order, each with its bridge, its colour (counted before any filter, so that a
  /// plugin keeps its colour however the graph is filtered or arranged) and its accessories: those of its platform on its
  /// bridge, given to the first block that has them, and, under its platform's first block, its accessories of their own
  /// (a camera on a HomeKit server of its own, with that server). Built-in blocks come as `{ system: true, block }`.
  /// `shown` names the servers whose accessory hangs from its plugin; `unclaimed` are the accessories of their own no
  /// block shows (their block gone from config.json).
  function overviewSource(status, plugins, accessories, matter, rooms) {
    const bridges = status.bridges ?? [];
    const main = bridges.find((bridge) => !bridge.childBridge) ?? bridges[0];
    const names = new Set(bridges.map((bridge) => bridge.name));
    const externals = new Map(bridges.filter((bridge) => bridge.external).map((bridge) => [bridge.name, bridge]));
    const entries = new Map((plugins?.platforms ?? []).map((entry) => [entry.name, entry]));
    const claimed = new Set(), shown = new Set(), blocks = [];
    let colorIndex = 0;
    for (const block of plugins?.blocks ?? []) {
      if (block.system) { blocks.push({ system: true, block }); continue; }
      const entry = entries.get(block.name);
      const bridgeName = entry?.bridge ?? main?.name;
      if (!names.has(bridgeName)) continue;
      const color = `var(${branchColors[colorIndex++ % branchColors.length]})`;
      const key = `${block.platform}|${bridgeName}`;
      const leaves = claimed.has(key) ? [] : accessories.filter((accessory) => accessory.platform === block.platform && accessory.bridge === bridgeName);
      claimed.add(key);
      if (!claimed.has(`${block.platform}|external`)) {
        claimed.add(`${block.platform}|external`);
        for (const accessory of accessories) {
          const server = externals.get(accessory.bridge);
          if (accessory.platform !== block.platform || !server) continue;
          shown.add(server.name);
          leaves.push({ ...accessory, server });
        }
      }
      blocks.push({ block, bridgeName, color, leaves, paused: Boolean(entry?.paused) });
    }
    // An accessory of its own goes by its server's name.
    const ownAccessory = new Map(accessories.filter((one) => externals.has(one.bridge)).map((one) => [one.name, one]));
    const unclaimed = [...externals.values()].filter((server) => !shown.has(server.name) && ownAccessory.has(server.name))
      .map((server) => ({ ...ownAccessory.get(server.name), server }));
    // The Homeswift card's figures, which no filter changes.
    const totals = { bridges: bridges.length, accessories: accessories.length, unavailable: accessories.filter((one) => !HomeswiftWidgets.answers(one)).length };
    return { status, plugins, accessories, matter, rooms, blocks, shown, unclaimed, totals, ownAccessory };
  }
  /// A block's branch from some of its accessories.
  const blockBranch = (one, leaves) => branchOf({ name: one.block.name, platform: one.block.platform, icon: one.block.icon ?? "plugin",
    bridgeName: one.bridgeName, paused: one.paused, color: one.color }, leaves);

  /// The graph by bridge: each bridge on the first ring, its plugins on the second (see `overviewSource`).
  function overviewModel(source, filter = null) {
    const { status, accessories, matter, blocks, shown, ownAccessory } = source;
    const bridges = status.bridges ?? [];
    // An accessory on a HomeKit server of its own (a camera, a television) is shown as what it is, with its category's icon.
    const tops = bridges.map((bridge) => ({
      kind: bridge.external ? "external" : bridge.childBridge ? "child" : "bridge", name: bridge.name, paired: bridge.paired, children: [], raw: bridge,
      count: bridge.accessories ?? 0, sub: tn("{n} accessory", "{n} accessories", bridge.accessories ?? 0, {}),
      accessory: bridge.external ? ownAccessory.get(bridge.name) : undefined,
      icon: bridge.external ? deviceIcon(ownAccessory.get(bridge.name)?.category) : undefined }));
    const topByName = new Map(tops.map((top) => [top.name, top]));
    let pluginCount = 0, pausedCount = 0;
    for (const one of blocks) {
      const { block } = one;
      if (one.system) {
        const top = { kind: "system", name: block.name, children: [], sub: t("Built in") };
        // The Matter block: its devices of their own and its bridged ones. Each is a copy of the accessory it shows: the
        // layout places the plugin's dot and this one apart.
        if (block.platform === "HomeswiftMatter" && matter) {
          top.icon = "matter";
          for (const [name, ids] of [[t("Devices of their own"), matter.own], [t("Bridged over Matter"), matter.bridged]]) {
            let leaves = accessories.filter((accessory) => ids.has(accessory.id));
            if (filter) leaves = leaves.filter(filter.keeps);
            if (leaves.length) top.children.push(branchOf({ name, icon: "matter", matter: true, color: "var(--ok)" }, leaves.map((leaf) => ({ ...leaf }))));
          }
          top.sub = tn("{n} accessory", "{n} accessories", top.children.reduce((sum, branch) => sum + branch.leaves.length, 0), {});
        }
        tops.push(top);
        continue;
      }
      const leaves = filter ? one.leaves.filter(filter.keeps) : one.leaves;
      if (filter && !leaves.length) continue;
      pluginCount += 1;
      pausedCount += one.paused ? 1 : 0;
      topByName.get(one.bridgeName).children.push(blockBranch(one, leaves));
    }
    // A server whose accessory hangs from its plugin is not a node of its own.
    tops.splice(0, tops.length, ...tops.filter((top) => top.kind !== "external" || !shown.has(top.name)));
    for (const top of tops) top.color = "var(--muted)";
    // A filter keeps the nodes with something it matches: a bridge's plugins, or the accessory of its own no plugin shows.
    if (filter) tops.splice(0, tops.length, ...tops.filter((top) => top.children.length || (top.accessory && filter.keeps(top.accessory))));
    return layOut(tops, source, filter, { plugins: pluginCount, paused: pausedCount });
  }

  /// The graph by room: each room on the first ring, in the Arrangement's order, then the accessories in no room; under a
  /// room, the plugins with accessories in it, their device types and their accessories. Empty rooms are left out.
  function roomModel(source, filter = null) {
    const { blocks, unclaimed, rooms } = source;
    // The wall's rule (HomeswiftHome.roomOf): a room the Arrangement does not know is no room.
    const tops = new Map([...rooms, ""].map((room) => [room, { kind: "room", name: room || t("No room"), room, icon: room ? "room" : "generic", color: "var(--muted)", children: [] }]));
    /// Each room's share of a block's accessories, as a branch under that room; answers whether it had any.
    const spread = (one, leaves) => {
      const byRoom = new Map();
      for (const leaf of leaves) {
        const room = HomeswiftHome.roomOf(leaf, rooms);
        if (!byRoom.has(room)) byRoom.set(room, []);
        byRoom.get(room).push(leaf);
      }
      for (const [room, mine] of byRoom) tops.get(room).children.push(blockBranch(one, mine));
      return byRoom.size > 0;
    };
    let pluginCount = 0, pausedCount = 0;
    for (const one of blocks) {
      if (one.system || !spread(one, filter ? one.leaves.filter(filter.keeps) : one.leaves)) continue;
      pluginCount += 1;
      pausedCount += one.paused ? 1 : 0;
    }
    // The accessories of their own no block shows: a branch of their own in their room, as the bridge view shows each
    // as a node of its own.
    spread({ block: { name: t("Accessory of its own"), icon: "bridge" }, color: "var(--muted)", paused: false },
      filter ? unclaimed.filter(filter.keeps) : unclaimed);
    const kept = [...tops.values()].filter((top) => top.children.length);
    for (const top of kept) top.sub = tn("{n} accessory", "{n} accessories", top.children.reduce((sum, branch) => sum + branch.leaves.length, 0), {});
    return layOut(kept, source, filter, { plugins: pluginCount, paused: pausedCount });
  }

  /// The places of a graph's nodes (`tops`, each with its plugin branches): device-type groups, slots, angles and rings,
  /// and the square it is drawn in.
  function layOut(tops, source, filter, counts) {
    const { status } = source;
    // A plugin's accessories grouped by device type: one group per run of the same category (the leaves are sorted by it).
    const groupsOf = (plugin) => {
      const groups = [];
      for (const leaf of plugin.leaves) {
        let group = groups.at(-1);
        if (!group || group.category !== leaf.category) {
          group = { kind: "group", category: leaf.category, name: categoryName(leaf.category), icon: deviceIcon(leaf.category), plugin, leaves: [] };
          groups.push(group);
        }
        group.leaves.push(leaf);
      }
      for (const group of groups) {
        group.sub = tn("{n} accessory", "{n} accessories", group.leaves.length, {});
        // Devices of one kind under a category with no icon of its own (power stations filed as Other): their icon.
        const icons = new Set(group.leaves.map(accessoryIcon));
        if (group.icon === "generic" && icons.size === 1) group.icon = [...icons][0];
      }
      return groups;
    };
    // Angles, in slots: a group takes one slot per accessory, a half-slot separates the groups of a plugin, a bridge sits at
    // the middle of its plugins, and a slot's gap separates the branches. Then the slots become angles from the top, clockwise.
    let slot = 0;
    for (const top of tops) {
      if (!top.children.length) { top.slot = slot + 0.5; slot += 1; }
      for (const plugin of top.children) {
        plugin.groups = groupsOf(plugin);
        const start = slot;
        if (!plugin.groups.length) slot += 1;
        for (const group of plugin.groups) {
          group.first = slot;
          group.slot = slot + group.leaves.length / 2;
          slot += group.leaves.length + 0.5;
        }
        if (plugin.groups.length) slot -= 0.5;
        plugin.slot = plugin.groups.length ? (start + slot) / 2 : start + 0.5;
      }
      if (top.children.length) top.slot = (top.children[0].slot + top.children.at(-1).slot) / 2;
      slot += 1;
    }
    const total = Math.max(slot, 1);
    // The rings grow with the slots, so that neighbouring discs on the outer ring keep their gap, and with the nodes of
    // each inner ring, so that they fit around it side by side.
    const branches = tops.flatMap((top) => top.children), groups = branches.flatMap((branch) => branch.groups);
    const ringNodes = { top: tops, plugin: branches, group: groups };
    const fits = (ring) => (ringNodes[ring].length * nodeRoom(ring)) / (2 * Math.PI * 0.9 * ringShares[ring]);
    const leaf = Math.max(396, (total * (2 * disc.radius + disc.gap)) / (2 * Math.PI), fits("top"), fits("plugin"), fits("group"));
    const rings = { leaf, top: leaf * ringShares.top, plugin: leaf * ringShares.plugin, group: leaf * ringShares.group };
    // A filtered graph with few slots is a fan centred on the top, a slot as wide as on a graph of 24, not a whole circle.
    const span = filter ? Math.max(total, 24) : total;
    const angleOf = (value) => -Math.PI / 2 + ((value - (filter ? total / 2 : 0)) / span) * Math.PI * 2;
    tops.forEach((top) => {
      top.angle = angleOf(top.slot);
      top.radius = rings.top;
      for (const plugin of top.children) {
        plugin.angle = angleOf(plugin.slot);
        plugin.radius = rings.plugin;
        for (const group of plugin.groups) {
          group.color = plugin.color;
          group.angle = angleOf(group.slot);
          group.radius = rings.group;
          group.leaves.forEach((leaf, index) => { leaf.color = plugin.color; leaf.angle = angleOf(group.first + index + 0.5); leaf.radius = rings.leaf; });
        }
      }
    });
    // Nodes of an inner ring closer than their size are pushed apart, in order, each as little as it can be.
    for (const ring of Object.keys(ringNodes)) spread(ringNodes[ring], nodeRoom(ring) / rings[ring]);
    return { tops, status, rings, view: viewOf(tops, filter ? null : leaf), rootSub: t("Version {version}", { version: status.version ?? "" }),
      counts: { ...source.totals, ...counts } };
  }

  /// The square the graph is drawn in: the whole outer ring, or, for a filtered graph (`leaf` null), the box of its nodes
  /// with a margin, no smaller than half the whole graph so that its icons are drawn at most twice as large.
  function viewOf(tops, leaf) {
    if (leaf) return { x: -(leaf + 32), y: -(leaf + 32), size: 2 * (leaf + 32) };
    const points = [[0, 0, 40]];
    for (const top of tops) {
      points.push([...polar(top.radius, top.angle), nodeRadius.top]);
      for (const plugin of top.children) {
        points.push([...polar(plugin.radius, plugin.angle), nodeRadius.plugin]);
        for (const group of plugin.groups) {
          points.push([...polar(group.radius, group.angle), nodeRadius.group]);
          for (const one of group.leaves) points.push([...polar(one.radius, one.angle), disc.radius]);
        }
      }
    }
    const margin = 36;
    const left = Math.min(...points.map(([x, , r]) => x - r)) - margin, right = Math.max(...points.map(([x, , r]) => x + r)) + margin;
    const top = Math.min(...points.map(([, y, r]) => y - r)) - margin, bottom = Math.max(...points.map(([, y, r]) => y + r)) + margin;
    const size = Math.max(right - left, bottom - top, 428);
    return { x: (left + right - size) / 2, y: (top + bottom - size) / 2, size };
  }

  /// Spaces the nodes of a ring at least `step` radians apart, keeping their order and moving them as little as possible:
  /// the circle is cut at its widest gap, then each run of nodes too close together is centred on where its nodes want to be.
  function spread(nodes, step) {
    if (nodes.length < 2) return;
    const sorted = [...nodes].sort((a, b) => a.angle - b.angle);
    let cut = 0, widest = -1;
    sorted.forEach((node, index) => {
      const gap = (sorted[index + 1]?.angle ?? sorted[0].angle + 2 * Math.PI) - node.angle;
      if (gap > widest) { widest = gap; cut = index + 1; }
    });
    const order = [...sorted.slice(cut), ...sorted.slice(0, cut)];
    const wanted = order.map((node, index) => node.angle + (index >= sorted.length - cut ? 2 * Math.PI : 0));
    // A block: its first node's index, its size, and the sum of where its nodes would put its start.
    const blocks = [];
    wanted.forEach((angle, index) => {
      let block = { first: index, count: 1, sum: angle };
      while (blocks.length) {
        const previous = blocks.at(-1);
        if (previous.sum / previous.count + previous.count * step <= block.sum / block.count) break;
        blocks.pop();
        block = { first: previous.first, count: previous.count + block.count, sum: previous.sum + block.sum - previous.count * step * block.count };
      }
      blocks.push(block);
    });
    for (const block of blocks) for (let k = 0; k < block.count; k += 1) order[block.first + k].angle = block.sum / block.count + k * step;
  }

  /// What the graph shows: the search's words (each in what the Accessories page searches, the accessory's type, maker,
  /// platform or bridge) and the chosen controller mirrored from, bridges, device types, and unavailable ones or online
  /// ones (those that answer: neither unavailable nor paused). Null when nothing narrows it.
  function overviewFilter({ text = "", from = null, bridges = new Set(), categories = new Set(), unavailable = false, online = false }, searchOf = searchTextOf) {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length && !from && !bridges.size && !categories.size && !unavailable && !online) return null;
    return {
      keeps(leaf) {
        if (from && leaf.mirroredFrom !== from) return false;
        if (bridges.size && !bridges.has(leaf.bridge)) return false;
        if (categories.size && ![...categories].some((category) => hasCategory(leaf, category))) return false;
        // As the wall's Online and No Response: a paused plugin's accessories do not answer either.
        if ((unavailable || online) && HomeswiftWidgets.answers(leaf) !== online) return false;
        if (!words.length) return true;
        const haystack = searchOf(leaf);
        return words.every((word) => haystack.includes(word));
      },
    };
  }

  /// What the graph's search looks in for an accessory: what the Accessories page searches, its type, maker, platform
  /// and bridge.
  const searchTextOf = (leaf) => [HomeswiftWidgets.searchText(leaf), leaf.category, categoryName(leaf.category), leaf.manufacturer, leaf.platform, leaf.bridge]
    .filter(Boolean).join(" ").toLowerCase();

  /// The model of what homeswift runs, with what it was built from (the graph builds filtered ones from it).
  async function loadOverview() {
    const [status, plugins, accessories, matter, home] = await Promise.all([api("/api/status"), api("/api/plugins").catch(() => null),
      api("/api/accessories").catch(() => []), api("/api/matter").catch(() => null), api("/api/rooms").catch(() => ({ rooms: [] }))]);
    const source = overviewSource(status, plugins, accessories, matterIDs(matter), (home?.rooms ?? []).map((room) => room.name));
    return { ...overviewModel(source), source };
  }

  /// Accessories › Graph: the radial graph of the bridges, their plugins and their accessories. Full screen (?full=1):
  /// the graph alone over the backdrop, as the wall's full screen, an address a wall tablet can open.
  async function graphPage(main, tabs) {
    const model = await loadOverview();
    const full = new URLSearchParams(location.search).get("full") === "1";
    const card = overviewCard(model, { full });
    if (full) {
      document.documentElement.classList.add("wall-full", "graph-full");
      app().show(main, card);
    } else {
      // The wall's head, word for word: the same title, line and toolbar place, so nothing moves between the two views.
      const { status, accessories } = model.source;
      const shown = accessories.filter((accessory) => !accessory.hidden);
      const servers = new Set(shown.map((accessory) => accessory.bridge)).size || (status.bridges ?? []).length;
      const line = !shown.length ? ""
        : servers === 1 ? t("{count} on one bridge, as the Home app sees them. Changes here reach your devices.", { count: shown.length })
        : t("{count} on {servers} bridges, as the Home app sees them. Changes here reach your devices.", { count: shown.length, servers });
      // Full screen and Add accessories after the tabs, as on the wall.
      if (card.fullScreenButton) tabs.append(card.fullScreenButton);
      if (app().isAdmin() && accessories.length) tabs.append(el("a", { class: "button primary accessories-add", href: "/setup", actionIcon: "plus",
        "aria-label": t("Add accessories"), title: t("Add accessories"), text: t("Add accessories") }));
      app().show(main, app().pageHead(t("Accessories"), line), app().accessoriesBar(card.toolbar, tabs), card);
    }
  }
  /// In or out of the graph's full screen: the browser's too, where it can.
  function setGraphFullScreen(on) {
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    // The search and filters stay.
    const next = new URLSearchParams(location.search);
    if (on) next.set("full", "1"); else next.delete("full");
    app().navigate(`/accessories/graph${next.size ? `?${next}` : ""}`, { replace: true });
  }

  /// What a detail card shows: a name and icon (or the app's icon), a status, facts, and readings; an accessory's
  /// readings are grouped by service, worded as on the Accessories page, each with a tooltip saying what it is.
  function accessoryDetails(accessory) {
    const facts = [factRow("manufacturer", accessory.manufacturer), factRow("model", accessory.model), factRow("plugin", accessory.platformName ?? accessory.platform),
      factRow("bridge", accessory.bridge), factRow("category", categoryName(accessory.category))];
    // A camera shows its picture first: live while the card is open, else snapshots, as on the Accessories page.
    const camera = accessory.services?.some((service) => service.type === "CameraRTPStreamManagement");
    // What can be done to it from here: its widget, live, as on the wall (a tap toggles it, its main control is in reach),
    // every control in the wall's sheet, and Identify when it can. A camera's picture is its widget already.
    const actions = [
      { icon: "sliders", label: t("All controls"), run: () => HomeswiftWidgets.open(accessory) },
      accessory.supportsIdentify ? { icon: "identify", label: t("Identify"),
        run: () => api(`/api/accessories/${encodeURIComponent(accessory.id)}/identify`, { method: "POST" }).catch((e) => HomeswiftCommon.showAlert(e.message)) } : null,
    ].filter(Boolean);
    return { name: accessory.name, icon: accessoryIcon(accessory), status: deviceStatus(accessory), warn: Boolean(accessory.unavailable), facts, actions,
      media: camera ? () => HomeswiftWidgets.cameraView(accessory) : () => el("div", { class: "detail-widget" }, HomeswiftWidgets.card(accessory, { size: "large" })),
      sections: HomeswiftWidgets.valueSections(accessory) };
  }
  /// An accessory's card; one on a HomeKit server of its own (a camera) adds that server's pairing, port and Device ID.
  function leafDetails(accessory) {
    const details = accessoryDetails(accessory), server = accessory.server;
    if (!server) return details;
    return { ...details, warn: server.paired === false || details.warn,
      status: server.paired ? t("Paired · {count}", { count: server.controllers ?? 0 }) : t("Not paired"),
      facts: [...details.facts, factRow("bridgeType", t("Accessory of its own")), factRow("port", server.port), factRow("deviceId", server.deviceId)] };
  }
  /// A card's fact: its label, its value, and a tooltip saying what it is.
  const factInfo = {
    manufacturer: [t("Manufacturer"), t("Who made the device, as its plugin reports it.")],
    model: [t("Model"), t("The device's model, as its plugin reports it.")],
    plugin: [t("Plugin"), t("The plugin that publishes it to HomeKit.")],
    platform: [t("Platform"), t("The platform name of this plugin's block in config.json.")],
    bridge: [t("Bridge"), t("The HomeKit bridge it is published on.")],
    category: [t("Type"), t("Its HomeKit category, which sets its icon in the Home app.")],
    bridgeType: [t("Type"), t("A bridge, a child bridge (plugins on a HomeKit server of their own) or a block built into homeswift.")],
    bridgeAccessories: [t("Accessories"), t("The accessories this bridge publishes to HomeKit.")],
    port: [t("Port"), t("The TCP port of its HomeKit server.")],
    deviceId: [t("Device ID"), t("The identifier HomeKit pairs with: a new one loses the pairing, rooms and automations.")],
    platforms: [t("Platforms"), t("The config.json platforms this bridge runs.")],
    roomPlugins: [t("Plugins"), t("The plugins whose accessories are in this room.")],
    state: [t("State"), t("Running, or paused: a paused plugin's accessories stay in HomeKit but do not respond.")],
    unavailable: [t("No Response"), t("Accessories whose device does not answer right now.")],
    categories: [t("Categories"), t("Its accessories by HomeKit category.")],
    version: [t("Version"), t("The homeswift version running.")],
    bridges: [t("Bridges"), t("The bridges homeswift runs, child bridges included.")],
    plugins: [t("Plugins"), t("The plugin blocks in config.json.")],
    accessories: [t("Accessories"), t("The accessories published to HomeKit, on every bridge.")],
    paused: [t("Paused"), t("Plugins paused: their accessories do not respond.")],
    host: [t("Host"), t("This machine's name on the network.")],
    os: [t("Operating system"), t("The system homeswift runs on.")],
    cpus: [t("Processors"), t("This machine's processor cores.")],
    memory: [t("Memory"), t("This machine's memory.")],
    update: [t("Update available"), t("Whether a newer homeswift release is out.")],
    radios: [t("USB radios"), t("Zigbee and Z-Wave sticks plugged into this machine, by their lasting names: put one in docker-compose.yml's devices line for Zigbee2MQTT or zwave-js-server.")],
  };
  /// A USB stick's radio, for people.
  const radioNames = { zigbee: () => t("Zigbee"), zwave: () => t("Z-Wave"), both: () => t("Zigbee and Z-Wave") };
  const factRow = (key, value) => { const [label, tip] = factInfo[key]; return [label, value, tip]; };
  /// What a top node is: built in, a child bridge, an accessory of its own (a camera on its own HomeKit server), or a bridge.
  function topType(top) {
    if (top.kind === "system") return t("Built in");
    if (top.kind === "room") return t("Room");
    if (top.kind === "external") return t("Accessory of its own");
    return top.kind === "child" ? t("Child bridge") : t("Bridge");
  }
  function bridgeDetails(top) {
    const bridge = top.raw;
    // An accessory of its own is that accessory (a camera's live picture first), with its HomeKit server's pairing,
    // port and Device ID.
    if (top.kind === "external" && top.accessory) return leafDetails({ ...top.accessory, server: bridge });
    const type = topType(top);
    return { name: top.name, icon: top.icon ?? (top.kind === "system" ? "system" : "bridge"), warn: top.paired === false,
      status: top.kind === "system" ? t("Built in") : top.paired ? t("Paired · {count}", { count: bridge.controllers ?? 0 }) : t("Not paired"),
      facts: [factRow("bridgeType", type), factRow("bridgeAccessories", top.count), factRow("port", bridge?.port), factRow("deviceId", bridge?.deviceId),
        factRow("platforms", bridge?.platforms?.join(", "))] };
  }
  /// The card of a node over some accessories (a plugin, a room): its own facts first, then how many are unavailable,
  /// their device types, and each accessory.
  /// (A device type's card leaves out its one category.)
  function leavesDetails({ name, icon, status }, leaves, facts, { categories: listed = true } = {}) {
    const categories = new Map();
    for (const leaf of leaves) categories.set(leaf.category, (categories.get(leaf.category) ?? 0) + 1);
    const unavailable = leaves.filter((one) => one.unavailable).length;
    return { name, icon, status, warn: unavailable > 0, items: accessoryItems(leaves),
      facts: [...facts, factRow("unavailable", unavailable || null),
        listed ? factRow("categories", [...categories].map(([key, count]) => `${categoryName(key)} ${count}`).join(", ")) : null] };
  }
  const roomDetails = (top) => leavesDetails({ name: top.name, icon: top.icon, status: top.sub }, top.children.flatMap((branch) => branch.leaves),
    [factRow("bridgeType", t("Room")), factRow("roomPlugins", top.children.map((branch) => branch.name).join(", "))]);
  const pluginDetails = (plugin) => leavesDetails({ name: plugin.name, icon: plugin.icon, status: plugin.sub }, plugin.leaves,
    [factRow("platform", plugin.platform), factRow("bridge", plugin.bridgeName), plugin.matter ? null : factRow("state", plugin.paused ? t("Paused") : t("Running"))]);
  function homeswiftDetails(model) {
    const system = model.status.system ?? {};
    return { name: "Homeswift", image: "/icon.svg", warn: false, status: model.rootSub,
      facts: [factRow("version", model.status.version), factRow("bridges", model.counts.bridges), factRow("plugins", model.counts.plugins),
        factRow("accessories", model.counts.accessories), factRow("paused", model.counts.paused), factRow("host", system.hostname), factRow("os", system.os),
        factRow("cpus", system.cpus), factRow("memory", system.memoryBytes ? `${Math.round(system.memoryBytes / 2 ** 30)} GB` : ""),
        factRow("update", model.status.update?.available ? t("Yes") : t("No"))],
      // The Zigbee and Z-Wave sticks plugged in, each by its lasting name.
      sections: system.radios?.length ? [{ name: factInfo.radios[0], rows: system.radios.map((one) =>
        [radioNames[one.radio]?.() ?? one.radio, one.path.replace(/^\/dev\/serial\/by-id\//, ""), factInfo.radios[1]]) }] : [] };
  }
  /// Accessories as a card's rows: each with its device icon, its name and status, and its own card a click away.
  const accessoryItems = (leaves) => leaves.map((one) => ({ icon: accessoryIcon(one), name: one.name, status: deviceStatus(one),
    warn: Boolean(one.unavailable), details: () => leafDetails(one) }));
  /// A detail card's content: the head with the icon (a back button when `back` is given) and close, then its facts,
  /// its readings and its accessories, each of which `open` shows in the card's place.
  function detailNodes(data, close, { back = null, open = null } = {}) {
    const glyph = data.image ? el("img", { src: data.image, alt: "", width: 24, height: 24 }) : HomeswiftCommon.icon(data.icon);
    const shown = (facts) => facts.filter((fact) => fact && fact[1] !== undefined && fact[1] !== null && fact[1] !== "");
    // Rows of a label and a value, and a tooltip on the row when it has one.
    const list = (rows) => (rows.length ? el("dl", { class: "detail-list" }, ...rows.map(([label, value, tip]) =>
      el("div", { title: tip ?? null }, el("dt", { text: label }), el("dd", { text: String(value) })))) : null);
    const items = data.items ?? [];
    return [
      el("div", { class: "detail-head" },
        back ? el("button", { type: "button", class: "detail-back", actionIcon: "back", "aria-label": t("Back"), title: t("Back"), onclick: back }) : null,
        el("span", { class: `detail-glyph${data.image ? " app" : ""}` }, glyph),
        el("div", { class: "who" }, el("strong", { text: data.name }), el("div", { class: `detail-status${data.warn ? " warn" : ""}`, text: data.status })), close),
      data.media ? el("div", { class: "detail-media" }, data.media()) : null,
      data.actions?.length ? el("div", { class: "detail-actions" }, ...data.actions.map((action) =>
        el("button", { type: "button", class: action.primary ? "primary" : "", actionIcon: action.icon, text: action.label, onclick: action.run }))) : null,
      list(shown(data.facts)),
      ...(data.sections ?? []).map((section) => el("section", { class: "detail-section" }, el("h3", { class: "service-name", text: section.name }), list(section.rows))),
      items.length ? el("ul", { class: "detail-items", role: "list" }, ...items.map((item) =>
        el("li", {}, el("button", { type: "button", class: `detail-item${item.warn ? " warn" : ""}`, title: t("Show this accessory's card"), onclick: () => open?.(item.details()) },
          el("span", { class: "detail-item-glyph" }, HomeswiftCommon.icon(item.icon)),
          el("span", { class: "detail-item-name", text: item.name }),
          el("span", { class: "detail-item-status", text: item.status }),
          HomeswiftCommon.icon("forward"))))) : null,
    ];
  }

  /// A device-type group: its plugin, its accessories and how many are unavailable, then each accessory with its status.
  const groupDetails = (group) => leavesDetails({ name: group.name, icon: group.icon, status: group.sub }, group.leaves,
    [group.plugin.matter ? null : factRow("plugin", group.plugin.name), factRow("bridge", group.plugin.bridgeName)], { categories: false });

  /// The card: the radial graph with zoom (a click on a bridge or plugin, Ctrl-scroll or a trackpad pinch, a touch pinch,
  /// drag to pan, the buttons), a tooltip on hover and focus, the legend and a table of the same rows.
  function overviewCard(model, { full = false } = {}) {
    if (!model.tops.length) return el("section", { class: "card overview-card" }, el("p", { class: "muted", text: t("Nothing runs here yet.") }));
    // The graph's square (its viewBox, set by `redraw`), the zoomable layer in it, and what each node zooms to and shows.
    const svg = svgNode("svg", { class: "overview-graph", role: "group", "aria-label": t("Graph of the bridges, plugins and accessories") });
    let view = model.view, rings = model.rings, layer = null, targets = new Map(), details = new Map();
    const tip = el("div", { class: "overview-tip", role: "tooltip", hidden: true });
    const detail = el("div", { class: "overview-detail", role: "dialog", hidden: true });
    const frame = el("div", { class: "overview-frame" }, svg, tip, detail);
    let openNode = null;
    const closeDetail = () => { detail.hidden = true; openNode = null; };
    // A card's content; an accessory opened from a list keeps the way back to the list.
    const render = (data, previous = null) => {
      const close = el("button", { type: "button", class: "detail-close", actionIcon: "close", "aria-label": t("Close"), title: t("Close"), onclick: closeDetail });
      detail.replaceChildren(...detailNodes(data, close, {
        back: previous ? () => render(previous) : null,
        open: (child) => render(child, data),
      }).filter(Boolean));
      detail.setAttribute("aria-label", data.name);
      detail.scrollTop = 0;
      (previous ? detail.querySelector(".detail-back") : close).focus({ preventScroll: true });
      return close;
    };
    const openDetail = (node, anchored = true) => {
      const data = details.get(node)();
      render(data);
      detail.style.setProperty("--branch", node.style.getPropertyValue("--branch") || "var(--accent)");
      tip.hidden = true;
      detail.hidden = false;
      openNode = node;
      const frameBox = frame.getBoundingClientRect();
      if (HomeswiftCommon.phone.matches) {
        // A phone: the card is docked under the graph at full width (CSS), so it is shown there, not beside the node.
        detail.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } else if (!anchored) {
        detail.style.left = `${Math.max(0, frameBox.width - detail.offsetWidth - 8)}px`;
        detail.style.top = "8px";
      } else {
        // Beside the node, on the side with room, and inside the frame.
        const box = node.getBoundingClientRect();
        const right = box.right - frameBox.left + 12;
        const left = right + detail.offsetWidth <= frameBox.width ? right : box.left - frameBox.left - detail.offsetWidth - 12;
        detail.style.left = `${Math.max(0, left)}px`;
        detail.style.top = `${Math.max(0, Math.min(box.top - frameBox.top, frameBox.height - detail.offsetHeight))}px`;
      }
    };
    detail.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeDetail(); svg.focus({ preventScroll: true }); } });
    const home = () => ({ k: 1, x: 0, y: 0 });
    const zoom = home();
    const maxZoom = 6;
    // A view kept inside the square: zoomed between 1 and the most, and panned no further than its edges.
    const bounded = ({ k, x, y }) => {
      const scale = Math.min(maxZoom, Math.max(1, k));
      const pan = (value, start) => Math.min((1 - scale) * start, Math.max((1 - scale) * (start + view.size), value));
      return { k: scale, x: pan(x, view.x), y: pan(y, view.y) };
    };
    const clamp = () => Object.assign(zoom, bounded(zoom));
    const apply = () => {
      layer.setAttribute("transform", `translate(${zoom.x} ${zoom.y}) scale(${zoom.k})`);
      svg.classList.toggle("deep", zoom.k >= 1.6);
    };
    // The view that scales by `factor` around the world point `at` (a screen point in the graph's units).
    const viewAt = (factor, at) => {
      const k = Math.min(maxZoom, Math.max(1, zoom.k * factor));
      const wx = (at.x - zoom.x) / zoom.k, wy = (at.y - zoom.y) / zoom.k;
      return bounded({ k, x: at.x - k * wx, y: at.y - k * wy });
    };
    const centre = () => ({ x: view.x + view.size / 2, y: view.y + view.size / 2 });
    let animation = 0;
    const animateTo = (view, ms = 340) => {
      cancelAnimationFrame(animation);
      const from = { ...zoom }, started = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - started) / ms), e = 1 - (1 - p) ** 3;
        zoom.k = from.k + (view.k - from.k) * e;
        zoom.x = from.x + (view.x - from.x) * e;
        zoom.y = from.y + (view.y - from.y) * e;
        clamp(); apply();
        if (p < 1) animation = requestAnimationFrame(step);
      };
      animation = requestAnimationFrame(step);
    };
    // A bridge or plugin: its place on the rings, zoomed so that its branch fills the view.
    let focused = null;
    const focusOn = (node) => {
      const target = targets.get(node);
      if (focused === node) { focused = null; animateTo(home()); return; }
      focused = node;
      const [wx, wy] = polar(target.radius, target.angle), { x, y } = centre();
      // Zooms are given for the whole graph: a filtered one, drawn in a smaller square, needs less.
      const k = Math.max(1.4, target.k * view.size / (2 * (rings.leaf + 32)));
      animateTo({ k, x: x - k * wx, y: y - k * wy });
    };
    const screenToGraph = (clientX, clientY) => {
      const point = svg.createSVGPoint();
      point.x = clientX;
      point.y = clientY;
      const mapped = point.matrixTransform(svg.getScreenCTM().inverse());
      return { x: mapped.x, y: mapped.y };
    };
    svg.addEventListener("wheel", (event) => {
      if (!event.ctrlKey && !event.metaKey && zoom.k === 1) return; // a plain scroll of the page at rest
      event.preventDefault();
      if (!event.ctrlKey && !event.metaKey) {
        const scale = view.size / svg.getBoundingClientRect().width;
        zoom.x -= event.deltaX * scale; zoom.y -= event.deltaY * scale;
        clamp(); apply();
        return;
      }
      cancelAnimationFrame(animation);
      Object.assign(zoom, viewAt(Math.exp(-event.deltaY * 0.004), screenToGraph(event.clientX, event.clientY)));
      apply();
    }, { passive: false });

    // Pointers: one drags (a drag past a few pixels is no click), two pinch around their midpoint.
    const pointers = new Map();
    let drag = null, pinch = null, dragged = false;
    // The window's listeners go with the graph: the first event after it left the page removes them (and what they hold).
    const listening = new AbortController();
    const gone = () => { if (svg.isConnected) return false; listening.abort(); return true; };
    svg.addEventListener("pointerdown", (event) => {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      dragged = false;
      cancelAnimationFrame(animation);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), k: zoom.k };
        drag = null;
      } else {
        drag = { x: event.clientX, y: event.clientY, zoomX: zoom.x, zoomY: zoom.y };
      }
    });
    window.addEventListener("pointermove", (event) => {
      if (gone() || !pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const midpoint = screenToGraph((a.x + b.x) / 2, (a.y + b.y) / 2);
        const target = pinch.k * (distance / pinch.distance);
        Object.assign(zoom, viewAt(target / zoom.k, midpoint));
        dragged = true;
        apply();
        return;
      }
      if (drag && pointers.size === 1) {
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (!dragged && Math.hypot(dx, dy) < 5) return;
        dragged = true;
        if (zoom.k > 1) {
          const scale = view.size / svg.getBoundingClientRect().width;
          zoom.x = drag.zoomX + dx * scale; zoom.y = drag.zoomY + dy * scale;
          clamp(); apply();
        }
      }
    }, { signal: listening.signal });
    const release = (event) => {
      if (gone()) return;
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) drag = null;
    };
    window.addEventListener("pointerup", release, { signal: listening.signal });
    window.addEventListener("pointercancel", release, { signal: listening.signal });

    svg.addEventListener("click", (event) => {
      if (dragged) return; // the end of a drag is not a click
      const node = event.target.closest?.("[data-detail]");
      if (node) {
        if (openNode === node) closeDetail(); else openDetail(node, !node.hasAttribute("data-focus"));
        if (node.hasAttribute("data-focus")) focusOn(node);
        return;
      }
      closeDetail();
      const target = event.target.closest?.("[data-focus]");
      if (target) { focusOn(target); return; }
      if (zoom.k > 1 && !event.target.closest?.(".node, .root")) { focused = null; animateTo(home()); }
    });
    svg.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && zoom.k > 1) { focused = null; animateTo(home()); return; }
      if ((event.key === "Enter" || event.key === " ") && (event.target.dataset?.focus !== undefined || event.target.dataset?.detail !== undefined)) { event.preventDefault(); event.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
    });

    // Placed in the frame, from its corner: a card's glass (a backdrop filter) makes it the box a fixed tooltip is
    // placed in, so window coordinates put it far from its node.
    const show = (target) => {
      const box = target.getBoundingClientRect(), origin = frame.getBoundingClientRect();
      tip.textContent = target.dataset.tip;
      tip.style.left = `${box.left - origin.left + box.width / 2}px`;
      tip.style.top = `${box.top - origin.top}px`;
      tip.hidden = false;
    };
    const hide = () => { tip.hidden = true; };
    svg.addEventListener("pointerover", (event) => { const target = event.target.closest?.("[data-tip]"); if (target) show(target); });
    svg.addEventListener("pointerout", (event) => { if (!event.relatedTarget?.closest?.("[data-tip]")) hide(); });
    svg.addEventListener("focusin", (event) => { if (event.target.dataset?.tip) show(event.target); });
    svg.addEventListener("focusout", hide);

    // Search and filters, as on the Accessories page: the graph is drawn again from what they keep, faded across.
    const { status, accessories: all, rooms } = model.source;
    // Kept in the address with the wall's names (HomeswiftApp.accessoryFilterKeys): a tab carries them to the wall and back.
    // How it is arranged is kept there too: by room unless `by=bridge`, or while there are no rooms.
    const params = new URLSearchParams(location.search);
    let by = params.get("by") === "bridge" || !rooms.length ? "bridge" : "room";
    const chosen = { from: params.get("from"), bridges: new Set(params.getAll("bridge")), categories: new Set(params.getAll("type")),
      unavailable: params.get("unavailable") === "1" };
    // Online and No Response exclude each other, as on the wall.
    chosen.online = !chosen.unavailable && params.get("online") === "1";
    const search = el("input", { type: "search", class: "search", placeholder: t("Search accessories"), "aria-label": t("Search accessories"),
      value: params.get("q") ?? "" });
    const remember = () => {
      const next = new URLSearchParams(location.search);
      for (const key of app().accessoryFilterKeys) next.delete(key);
      if (by === "bridge" && rooms.length) next.set("by", "bridge");
      if (search.value.trim()) next.set("q", search.value.trim());
      if (chosen.from) next.set("from", chosen.from);
      for (const name of chosen.bridges) next.append("bridge", name);
      for (const category of chosen.categories) next.append("type", category);
      if (chosen.unavailable) next.set("unavailable", "1");
      if (chosen.online) next.set("online", "1");
      history.replaceState(history.state, "", `${location.pathname}${next.size ? `?${next}` : ""}`);
    };
    const filters = el("button", { type: "button", "aria-haspopup": "menu" });
    const empty = el("div", { class: "overview-empty", hidden: true }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("search")),
      el("p", { class: "muted", text: t("No accessories match the current search.") }));
    frame.append(empty);
    const table = el("div");
    const active = () => Number(Boolean(chosen.from)) + chosen.bridges.size + chosen.categories.size + Number(chosen.unavailable) + Number(chosen.online);
    // Each accessory's search text, built once: every keystroke and every count in the Filters menu reads it.
    const searchTexts = new Map();
    const searchOf = (leaf) => {
      if (!searchTexts.has(leaf.id)) searchTexts.set(leaf.id, searchTextOf(leaf));
      return searchTexts.get(leaf.id);
    };
    const filterOf = (except = {}) => overviewFilter({ text: search.value, ...chosen, ...except }, searchOf);
    // How many accessories a menu choice would show, with the search and the other choices as they are.
    const matching = (except) => { const filter = filterOf(except); return filter ? all.filter(filter.keeps).length : all.length; };
    const clear = HomeswiftCommon.clearFilters([[search, ""]], { active: () => active() > 0,
      reset: () => { chosen.from = null; chosen.bridges.clear(); chosen.categories.clear(); chosen.unavailable = false; chosen.online = false; } });
    // Every graph is built from the filter, the first too (a filtered build moves the accessories the builds share).
    // Typed into the search, it settles quickly: a fade seen at every word would slow the typing down.
    const redraw = ({ typing = false } = {}) => {
      remember();
      const filter = filterOf();
      const next = by === "room" ? roomModel(model.source, filter) : overviewModel(model.source, filter);
      closeDetail();
      tip.hidden = true;
      cancelAnimationFrame(animation);
      focused = null;
      ({ view, rings } = next);
      ({ layer, targets, details } = drawGraph(next));
      svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.size} ${view.size}`);
      svg.replaceChildren(layer);
      Object.assign(zoom, home());
      apply();
      svg.animate([{ opacity: 0, scale: 0.97 }, { opacity: 1, scale: 1 }], { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : typing ? 140 : 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
      svg.hidden = !next.tops.length;
      empty.hidden = Boolean(next.tops.length);
      filters.classList.toggle("on", active() > 0);
      filters.replaceChildren(...[HomeswiftCommon.icon("filter"), el("span", { class: "toolbar-label", text: t("Filters") }), active() ? el("span", { class: "toolbar-count", text: active() }) : null].filter(Boolean));
      filters.classList.add("accessories-filters");
      search.dispatchEvent(new Event("change")); // the Clear filters button's state
      table.replaceChildren(overviewTable(next));
      title.textContent = by === "room" ? t("Graph of the rooms, plugins and accessories") : t("Graph of the bridges, plugins and accessories");
      hint.textContent = by === "room" ? t("Pinch or Ctrl-scroll to zoom. Click a room to see its plugins and accessories.")
        : t("Pinch or Ctrl-scroll to zoom. Click a bridge to see its plugins and accessories.");
      svg.setAttribute("aria-label", title.textContent);
      for (const button of arrangement.children) {
        const on = button.dataset.by === by;
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
      }
    };
    // By bridge (what homeswift runs) or by room (where the accessories are).
    const title = el("strong"), hint = el("div", { class: "muted" });
    // Without rooms there is only the bridges' graph, and no choice.
    // Two toggle buttons, as the wall's full-screen groupings, rather than radios that would owe arrow keys.
    const arrangement = el("div", { class: "group overview-arrangement", role: "group", "aria-label": t("Arrange the graph"), hidden: !rooms.length },
      [["room", t("By room"), "room"], ["bridge", t("By bridge"), "bridge"]].map(([value, text, icon]) =>
        el("button", { type: "button", actionIcon: icon, "data-by": value, text, onclick: () => { if (by !== value) { by = value; redraw(); } } })));
    let typing = 0;
    search.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => redraw({ typing: true }), 160); });
    // A menu choice: a toggle in `set`, with what it would leave.
    const choice = (set, value, label, icon) => ({ label, icon, count: matching({ [set]: new Set(chosen[set]).add(value) }), checked: chosen[set].has(value),
      checkbox: true, toggle: true, onSelect: () => { if (!chosen[set].delete(value)) chosen[set].add(value); redraw(); } });
    // A server that is one accessory of its own (a camera) is that accessory, under its plugin: filtered by its type, as on the wall.
    const bridgeNames = (status.bridges ?? []).filter((bridge) => !bridge.external).map((bridge) => bridge.name);
    const categories = [...new Set(all.map((one) => one.category))].sort((a, b) => categoryName(a).localeCompare(categoryName(b), locale));
    // The controllers some accessories mirror (Apple Home, through Wingman), as on the wall.
    const sources = [...new Set(all.map((one) => one.mirroredFrom).filter(Boolean))];
    filters.addEventListener("click", () => HomeswiftCommon.menu(filters, [
      ...sources.map((source) => ({ label: t("Only from {source}", { source: t(source) }), count: matching({ from: source }), checked: chosen.from === source,
        checkbox: true, toggle: true, icon: source === "Apple Home" ? el("img", { src: "/apple-home.png", width: 20, height: 20, alt: "" }) : null,
        onSelect: () => { chosen.from = chosen.from === source ? null : source; redraw(); } })),
      { label: t("Online"), icon: "check", tone: "ok", count: matching({ online: true, unavailable: false }), checked: chosen.online, checkbox: true, toggle: true,
        onSelect: () => { chosen.online = !chosen.online; chosen.unavailable = false; redraw(); } },
      { label: t("No Response"), icon: "warning", tone: "error", count: matching({ unavailable: true, online: false }), checked: chosen.unavailable, checkbox: true, toggle: true,
        onSelect: () => { chosen.unavailable = !chosen.unavailable; chosen.online = false; redraw(); } },
      ...(bridgeNames.length > 1 ? [{ separator: true }, ...bridgeNames.map((name) => choice("bridges", name, name, "bridge"))] : []),
      ...(categories.length ? [{ separator: true }, ...categories.map((category) => choice("categories", category, categoryName(category), deviceIcon(category)))] : []),
      { separator: true },
      { label: t("Clear filters"), clearFilters: true, icon: "restore", disabled: clear.disabled, onSelect: () => clear.click() },
    ]));
    const fullScreenButton = el("button", { type: "button", class: "icon-button accessory-options-button accessories-full-screen", "aria-label": t("Full screen"), title: t("Full screen"),
      onclick: () => setGraphFullScreen(true) }, HomeswiftCommon.icon("expand"));
    // Full screen goes beside the Wall and Graph tabs (`card.fullScreenButton`), as on the wall.
    // The search and Filters alone, as on the wall: Clear filters is in the Filters menu (and full screen's panel).
    const toolbar = el("div", { class: "accessories-toolbar overview-toolbar" }, search, filters);
    redraw();

    const controls = el("div", { class: "overview-zoom" },
      el("button", { type: "button", actionIcon: "plus", text: t("Zoom in"), "aria-label": t("Zoom in"), title: t("Zoom in"), onclick: () => animateTo(viewAt(1.6, centre())) }),
      el("button", { type: "button", actionIcon: "minus", text: t("Zoom out"), "aria-label": t("Zoom out"), title: t("Zoom out"), onclick: () => animateTo(viewAt(1 / 1.6, centre())) }),
      el("button", { type: "button", actionIcon: "restore", text: t("Reset view"), "aria-label": t("Reset view"), title: t("Reset view"), onclick: () => animateTo(home()) }));
    // Only what the drawing cannot say itself: a plugin is named by its icon, its tooltip and its card.
    const legend = el("ul", { class: "overview-legend" },
      el("li", {}, el("i", { class: "legend-mark hollow" }), el("span", { text: t("No Response") })),
      el("li", {}, el("i", { class: "legend-mark status paused" }), el("span", { text: t("Paused") })),
      el("li", {}, el("i", { class: "legend-mark status warn" }), el("span", { text: t("Not paired") })));
    // Full screen: the graph and its zoom alone, the search and the filters in a panel from the one button left, and
    // that button and the zoom faded while nothing happens, as on the wall.
    const chrome = full ? graphFullScreenChrome(frame, search, filters, clear, arrangement) : null;
    // The search and filters go in the page's head, where the wall has its own (`card.toolbar`), so switching views
    // leaves them in place; full screen keeps them in the card, for its panel.
    const card = el("section", { class: `card overview-card${full ? " graph-full-card" : ""}` },
      chrome,
      el("div", { class: "chart-head" }, el("div", { class: "who" }, title, hint), arrangement),
      full ? toolbar : null, frame, controls, legend,
      el("details", { class: "overview-more" }, el("summary", {}, HomeswiftCommon.icon("grid"), el("span", { text: t("Show as a table") })), table));
    card.toolbar = toolbar;
    card.fullScreenButton = full ? null : fullScreenButton;
    return card;
  }

  /// The full-screen graph's chrome: Leave full screen, and the button that opens a panel with the search and the filters;
  /// Escape (or the browser's own) leaves; a touch, the mouse or a key wakes the chrome, which fades a few seconds later.
  function graphFullScreenChrome(frame, search, filters, clear, arrangement) {
    const optionsButton = el("button", { type: "button", class: "wall-full-button wall-full-options", "aria-label": t("Graph options"), "aria-haspopup": "dialog",
      title: t("Graph options"), onclick: () => app().openSheet((done) => el("div", { class: "wall-full-panel" },
        el("h2", { id: "graph-full-panel-title", text: t("Graph") }),
        arrangement, search, el("div", { class: "actions graph-full-filters" }, filters, clear),
        // Leaving is the button beside this panel's.
        el("div", { class: "actions" },
          el("button", { type: "button", actionIcon: "check", class: "primary", text: t("Done"), onclick: () => done() }))),
      "graph-full-panel-title", { returnFocus: optionsButton }) }, HomeswiftCommon.icon("sliders"));
    let sleepTimer = null;
    const wake = () => {
      document.documentElement.classList.add("wall-awake");
      clearTimeout(sleepTimer);
      sleepTimer = setTimeout(() => document.documentElement.classList.remove("wall-awake"), 3000);
    };
    // Listeners on the window for this view only: each goes once the graph has left the page.
    const gone = () => !frame.isConnected;
    const onKey = (event) => {
      if (gone()) { removeEventListener("keydown", onKey); return; }
      wake();
      // A menu, a sheet or the inspector open has the keys.
      if (document.querySelector("dialog[open], .menu:not(.closing)") || event.target.closest?.("input, textarea, select, .overview-detail")) return;
      if (event.key === "Escape") { event.preventDefault(); setGraphFullScreen(false); }
    };
    const onPointer = () => { if (gone()) { removeEventListener("pointermove", onPointer); removeEventListener("pointerdown", onPointer); return; } wake(); };
    const onFullScreen = () => {
      if (gone()) { document.removeEventListener("fullscreenchange", onFullScreen); return; }
      if (!document.fullscreenElement) setGraphFullScreen(false);
    };
    addEventListener("keydown", onKey);
    addEventListener("pointermove", onPointer, { passive: true });
    addEventListener("pointerdown", onPointer, { passive: true });
    if (document.fullscreenElement) document.addEventListener("fullscreenchange", onFullScreen);
    wake();
    // Leaving at hand, beside the options, as on the wall.
    const exitButton = el("button", { type: "button", class: "wall-full-button wall-full-exit", "aria-label": t("Leave full screen"), title: t("Leave full screen"),
      onclick: () => setGraphFullScreen(false) }, HomeswiftCommon.icon("collapse"));
    return el("div", { class: "wall-full-chrome" }, exitButton, optionsButton);
  }

  /// The radial graph: homeswift at the origin, each bridge an icon on the first ring, each plugin one on the second, each
  /// device type one on the third and each accessory a dot on the outer ring; names are in the tooltips and the cards.
  /// Returns the layer that zooms, the zoom target of each focusable node and what each node's card shows.
  function drawGraph(model) {
    const { rings } = model;
    const root = { radius: 0, angle: 0 };
    const edges = [], dots = [], nodes = [];
    const targets = new Map();
    const details = new Map();
    // A curve from the parent along its own angle to the child along the child's, bowing through the middle ring.
    const link = (from, to, classes, color) => {
      const mid = (from.radius + to.radius) / 2;
      const [x1, y1] = polar(from.radius, from.angle), [x2, y2] = polar(to.radius, to.angle);
      const [c1x, c1y] = polar(mid, from.angle), [c2x, c2y] = polar(mid, to.angle);
      return svgNode("path", { class: `edge ${classes}`, style: `--branch: ${color}`, d: `M${x1} ${y1} C${c1x} ${c1y} ${c2x} ${c2y} ${x2} ${y2}` });
    };
    // A node: a disc of `radius` with an icon `size` across, at its place on its ring, in its branch's colour; its name
    // in the tooltip; a click shows `card` and, with `zoom`, zooms to its branch.
    const node = (item, { classes, radius, icon, size = 16, tip, card, zoom = null }) => {
      const [x, y] = polar(item.radius, item.angle);
      const glyph = HomeswiftCommon.icon(icon);
      for (const [key, value] of [["x", -size / 2], ["y", -size / 2], ["width", size], ["height", size]]) glyph.setAttribute(key, value);
      const element = svgNode("g", { class: classes, transform: `translate(${x} ${y})`, style: `--branch: ${item.color}`, "data-tip": tip, "data-detail": "",
        "data-focus": zoom ? "" : null, tabindex: 0, "aria-label": tip }, svgNode("circle", { class: "node-disc", r: radius }), glyph);
      if (zoom) targets.set(element, { radius: zoom.radius, angle: item.angle, k: zoom.k });
      details.set(element, card);
      return element;
    };
    for (const top of model.tops) {
      edges.push(link(root, top, "trunk", top.color));
      nodes.push(node(top, { classes: `node bridge-node${top.kind === "system" ? " built-in" : ""}${top.paired === false ? " unpaired" : ""}`,
        radius: nodeRadius.top, icon: top.icon ?? (top.kind === "system" ? "system" : "bridge"), size: 20, tip: `${top.name} · ${top.sub}`,
        card: () => (top.kind === "room" ? roomDetails(top) : bridgeDetails(top)), zoom: { radius: (rings.top + rings.plugin) / 2, k: 1.8 } }));
      for (const branch of top.children) {
        edges.push(link(top, branch, `branch${branch.paused ? " paused" : ""}`, branch.color));
        nodes.push(node(branch, { classes: `node plugin-node${branch.paused ? " paused" : ""}`, radius: nodeRadius.plugin,
          icon: branch.icon, tip: `${branch.name} · ${branch.sub}`,
          card: () => pluginDetails(branch), zoom: { radius: (rings.plugin + rings.leaf) / 2, k: 2.6 } }));
        for (const group of branch.groups) {
          edges.push(link(branch, group, "branch", branch.color));
          nodes.push(node(group, { classes: "node group-node", radius: nodeRadius.group, icon: group.icon, tip: `${group.name} · ${group.sub}`,
            card: () => groupDetails(group), zoom: { radius: (rings.group + rings.leaf) / 2, k: 2.8 } }));
          for (const accessory of group.leaves) {
            edges.push(link(group, accessory, "leaf", branch.color));
            dots.push(node(accessory, { classes: `dot${accessory.unavailable ? " unavailable" : ""}${accessory.server?.paired === false ? " unpaired" : ""}`,
              radius: disc.radius, icon: accessoryIcon(accessory),
              tip: `${accessory.name} · ${categoryName(accessory.category)} · ${deviceStatus(accessory)}`, card: () => leafDetails(accessory) }));
          }
        }
      }
    }
    const centre = svgNode("g", { class: "root", "data-tip": `Homeswift · ${model.rootSub}`, "data-detail": "", tabindex: 0, "aria-label": `Homeswift · ${model.rootSub}` },
      svgNode("image", { class: "root-icon", href: "/icon.svg", x: -28, y: -28, width: 56, height: 56 }));
    details.set(centre, () => homeswiftDetails(model));
    const layer = svgNode("g", { class: "zoom-layer" }, ...edges, ...dots, ...nodes, centre);
    return { layer, targets, details };
  }

  /// The same rows as the graph, for a screen reader or a search: bridges, then their plugins.
  function overviewTable(model) {
    const rows = model.tops.flatMap((top) => [
      el("tr", { class: "overview-bridge" }, el("th", { scope: "row", text: top.name }),
        el("td", { text: topType(top) }),
        el("td", { text: top.kind === "system" ? "" : top.sub }),
        el("td", { text: top.kind === "system" || top.kind === "room" ? "" : top.paired ? t("Paired") : t("Not paired") })),
      ...top.children.map((plugin) => el("tr", { class: "overview-plugin" }, el("th", { scope: "row", text: plugin.name }),
        el("td", { text: t("Plugin") }), el("td", { text: plugin.sub }), el("td", { text: plugin.paused ? t("Paused") : "" }))),
    ]);
    return el("div", { class: "overview-table-wrap" }, el("table", { class: "overview-table" },
      el("thead", {}, el("tr", {}, el("th", { scope: "col", text: t("Name") }), el("th", { scope: "col", text: t("Type") }), el("th", { scope: "col", text: t("Accessories") }), el("th", { scope: "col", text: t("State") }))),
      el("tbody", {}, rows)));
  }

  window.HomeswiftAdmin = { view, subnav, graph: graphPage, history: showHistory, consumptionCards, confirmAction, categoryName, hasCategory, deviceIcon };
})();
