// Rooms and hidden accessories, the Quick Controls, scenes and their automations, and notifications: the views
// ported from Glass UI. app.js hands its helpers over with install() before the first view is drawn.
(() => {
  "use strict";

  const { $, el, tile, sparkle, menuButton, fact } = HomeswiftCommon;
  const { t, tn } = HomeswiftI18n;
  let app = null;

  // Stable Sunday-based ids for storage, localized labels and display order for people.
  const weekdayFormat = HomeswiftI18n.dateTimeFormat({ weekday: "short", timeZone: "UTC" });
  const weekdayFullFormat = HomeswiftI18n.dateTimeFormat({ weekday: "long", timeZone: "UTC" });
  const weekdays = Array.from({ length: 7 }, (_, day) => weekdayFormat.format(new Date(Date.UTC(2024, 0, 7 + day))));
  const weekdayNames = Array.from({ length: 7 }, (_, day) => weekdayFullFormat.format(new Date(Date.UTC(2024, 0, 7 + day))));
  const firstWeekday = HomeswiftI18n.firstWeekday;
  const weekdayOrder = Array.from({ length: 7 }, (_, offset) => (firstWeekday + offset) % 7);
  const operators = [["eq", t("is")], ["neq", t("is not")], ["gt", t("is above")], ["gte", t("is at least")], ["lt", t("is below")], ["lte", t("is at most")]];
  const displayName = (accessory) => accessory.displayName || accessory.name;
  const { statusLine, say, field } = HomeswiftCommon;

  // ---- Rooms, hidden accessories, display names ------------------------------------------------------

  async function changeLayout(body) {
    return app.api("/api/rooms", { method: "PUT", body });
  }

  /// Changes Accessory Settings (room, Hidden, Name), by accessory id, in one write.
  async function changeSettings(byID) {
    return app.api("/api/settings/accessories", { method: "PATCH", body: byID });
  }

  /// A room for the settings: none is "" for a mirrored accessory (not the room its controller suggests), else cleared.
  const roomSetting = (accessory, room) => room || (accessory?.mirroredFrom ? "" : null);

  /// What an accessory card's menu adds: Move to room (its room, an Accessory Setting, as the Settings sheet's Room
  /// sets it) and the Quick Controls (the Arrangement). Its Name, Hidden and Not in Home are in its Settings sheet
  /// (settings.js, the menu's Settings…).
  function layoutActions(accessory) {
    const done = (promise) => promise.then(() => app.route()).catch((e) => HomeswiftCommon.showAlert(e.message));
    return [
      accessory.platform ? { label: t("Move to room…"), icon: "room", onSelect: async () => {
        // The menu has given the focus back to its ⋯ button: the rooms open under it.
        const trigger = document.activeElement;
        let rooms = [];
        try { rooms = (await app.api("/api/rooms")).rooms.map((room) => room.name); } catch {}
        HomeswiftSettings.roomMenu(trigger, { current: accessory.room ?? "", rooms, onChoose: (name) => {
          if (name === (accessory.room ?? "")) return;
          return done(changeSettings({ [accessory.id]: { room: roomSetting(accessory, name) } }));
        } });
      } } : null,
      { label: accessory.favourite ? t("Remove from Quick Controls") : t("Add to Quick Controls"), icon: "star", onSelect: () => done(changeLayout({ accessories: { [accessory.id]: { favourite: !accessory.favourite } } })) },
    ].filter(Boolean);
  }

  async function chooseRoom(accessory, change, note = "") {
    let rooms = [];
    try { rooms = (await app.api("/api/rooms")).rooms.map((room) => room.name); } catch {}
    const room = await HomeswiftCommon.promptDialog((rooms.length
      ? t("The room of {name}. Rooms: {rooms}. A new name adds the room; empty takes it out of its room.", { name: displayName(accessory), rooms: rooms.join(", ") })
      : t("The room of {name}. A new name adds the room; empty takes it out of its room.", { name: displayName(accessory) })) + (note ? `\n\n${note}` : ""), accessory.room || "");
    if (room !== null) await change({ room: room.trim() || null });
  }

  async function moveGroupToRoom(group, accessories) {
    const members = group.members.map((id) => accessories.find((a) => a.id === id));
    const room = members.every((a) => a && a.room === members[0]?.room) ? members[0]?.room : "";
    await chooseRoom({ name: group.name, room }, async (fields) => {
      // One settings write for every member; no device writes.
      // Only a plugin's accessory has Accessory Settings: one of another kind would refuse the whole write.
      const movable = members.filter((accessory) => accessory?.platform);
      await changeSettings(Object.fromEntries(movable.map((accessory) => [accessory.id, { room: roomSetting(accessory, fields.room) }])));
      await app.route();
    }, t("Moves every member of this group, in the Home app too once this bridge is linked to Apple Home."));
  }

  /// The room an accessory is shown in: its own when the Arrangement knows it, else none ("").
  const roomOf = (accessory, rooms) => (accessory.room && rooms.includes(accessory.room) ? accessory.room : "");
  /// The Accessories page's accessories by room, in the layout's order; those in no room last.
  function groupByRoom(accessories, rooms) {
    const byName = (a, b) => displayName(a).localeCompare(displayName(b));
    const groups = rooms.map((room) => [room, accessories.filter((a) => a.room === room).sort(byName)]).filter(([, list]) => list.length);
    const rest = accessories.filter((a) => !roomOf(a, rooms)).sort(byName);
    return rest.length ? [...groups, [groups.length ? t("No room") : t("Accessories"), rest]] : groups;
  }

  /// The Assistant's rooms and names, to review: each suggestion can be kept or left; Apply saves what is kept, as the
  /// accessories' settings: a name is its Name, in the Home app too.
  async function suggestRooms(host, accessories) {
    host.querySelector(".suggest")?.remove();
    const panel = el("div", { class: "card panel suggest" },
      el("div", { class: "panel-head" }, el("div", {}, el("h2", {}, sparkle(), " ", t("Suggested rooms")), el("p", { class: "muted", text: t("The Assistant is sorting your accessories into rooms…") }))));
    host.prepend(panel);
    panel.classList.add("ai-busy");
    let result;
    try {
      result = await app.api("/api/rooms/suggest", { method: "POST", body: {} });
    } catch (e) {
      panel.replaceChildren(el("p", { class: "error", text: e.message }), el("div", { class: "actions" }, el("button", { actionIcon: "close", text: t("Close"), onclick: () => panel.remove() })));
      return;
    } finally { panel.classList.remove("ai-busy"); }
    const byID = new Map(accessories.map((a) => [a.id, a]));
    const checks = [];
    const check = (data, label, detail) => {
      const input = el("input", { type: "checkbox", checked: true });
      checks.push({ input, data });
      return el("label", { class: "toggle compact" }, input, el("span", {}, el("span", { text: label }), detail ? el("span", { class: "help", text: detail }) : null));
    };
    const rooms = result.rooms.filter((room) => room.accessories.length).map((room) => el("div", { class: "suggest-room" },
      el("div", { class: "service-name", text: room.name }),
      room.accessories.map((id) => {
        const accessory = byID.get(id);
        const moved = accessory?.room && accessory.room !== room.name ? t("now in {room}", { room: accessory.room }) : accessory?.room === room.name ? t("already there") : null;
        return check({ id, room: room.name }, accessory ? displayName(accessory) : id, moved);
      })));
    const renames = result.renames.map((rename) => check({ id: rename.id, name: rename.name }, `${rename.current} → ${rename.name}`, rename.reason));
    const orphans = result.orphans.map((orphan) => el("li", {}, el("strong", { text: orphan.name }), ` ${orphan.reason}`));
    const line = statusLine();
    const apply = el("button", { actionIcon: "check", class: "primary", text: t("Apply what is ticked"), onclick: async () => {
      const changes = {};
      for (const { input, data } of checks) {
        // Only a plugin's accessory has Accessory Settings (the bridge suggests no name for a mirrored one).
        if (!input.checked || !byID.get(data.id)?.platform) continue;
        changes[data.id] = { ...changes[data.id], ...(data.room ? { room: data.room } : { name: data.name }) };
      }
      apply.disabled = true;
      try { await changeSettings(changes); app.route(); } catch (e) { say(line, e.message, "error"); apply.disabled = false; }
    } });
    panel.replaceChildren(
      el("div", { class: "panel-head" },
        el("div", {}, el("h2", {}, sparkle(), " ", t("Suggested rooms")),
          el("p", { class: "muted", text: t("From {model}. Untick what you do not want; nothing changes until you apply. Names are given in the Home app too.", { model: result.model }) })),
        el("button", { actionIcon: "close", class: "link", text: t("Dismiss"), onclick: () => panel.remove() })),
      rooms.length ? el("div", { class: "suggest-rooms" }, rooms) : el("p", { class: "muted", text: t("No room to suggest.") }),
      renames.length ? el("div", {}, el("div", { class: "service-name", text: t("Clearer names") }), renames) : null,
      orphans.length ? el("div", {}, el("div", { class: "service-name", text: t("Worth a look") }), el("ul", { class: "help" }, orphans)) : null,
      el("div", { class: "actions" }, apply), line);
  }

  // ---- Quick Controls --------------------------------------------------------------------------------

  /// The favourite accessories by room, and the scenes to run: a section of the Status page, and the whole of
  /// /quick (a page for a phone's home screen). Draws once its data is there.
  function quickSection(accessories, { standalone = false } = {}) {
    const section = el("section", { class: "quick" });
    (async () => {
      const [list, scenes] = await Promise.all([
        accessories ? Promise.resolve(accessories) : app.api("/api/accessories").then((all) => app.withSlugs(all, "accessory")),
        app.api("/api/scenes").then((answer) => answer.scenes).catch(() => []),
      ]);
      const favourites = list.filter((a) => a.favourite && !a.hidden);
      if (!favourites.length && !scenes.length) {
        const hint = t("Nothing here yet. On the Accessories page, a card's menu adds it to the Quick Controls; scenes you make show here too.");
        if (standalone) section.append(el("div", { class: "card empty" }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("star")), el("p", { class: "muted", text: hint })));
        // On the Status page it takes no place, except while its sections are arranged: then it says how it fills.
        else section.append(el("div", { class: "card quick-empty-hint" }, el("h2", { text: t("Quick controls") }), el("p", { class: "muted", text: hint })));
        return;
      }
      section.classList.add("card");
      const rooms = [...new Set(favourites.map((a) => a.room).filter(Boolean))];
      // `append` is the DOM's: it writes null and arrays as text, so the parts go in flat and without the empty ones.
      section.append(...[
        standalone ? null : el("div", { class: "section-head" }, el("h2", { text: t("Quick controls") }), el("a", { href: "/quick", class: "button small", actionIcon: "open", text: t("Open on its own") })),
        scenes.length ? el("div", { class: "quick-scenes" }, scenes.map((scene) => sceneButton(scene))) : null,
        groupByRoom(favourites, rooms).map(([room, members]) => [
          rooms.length ? el("div", { class: "service-name", text: room }) : null,
          // The accessories' widgets, as the Accessories page draws them.
          el("div", { class: "wall" }, members.map((accessory) => app.accessoryCard(accessory))),
        ]),
      ].flat(2).filter(Boolean));
    })().catch((e) => section.append(el("p", { class: "error", text: e.message })));
    return section;
  }

  // Artwork ids come from the server catalogue; never accept an arbitrary image URL.
  function artworkImage(id, className = "scene-artwork") {
    return typeof id === "string" && /^[a-z0-9-]+$/.test(id)
      ? el("img", { class: className, src: `/artwork-${id}.webp`, alt: "", loading: "lazy", decoding: "async" }) : null;
  }

  /// A scene's picture: the one a person gave it (by version, so the browser keeps it until it changes), else its
  /// catalogue artwork.
  function sceneImage(scene, className = "scene-artwork") {
    if (typeof scene.picture === "string" && /^[a-z0-9]+$/.test(scene.picture)) {
      return el("img", { class: className, src: `/api/scenes/${encodeURIComponent(scene.id)}/picture?v=${scene.picture}`, alt: "", loading: "lazy", decoding: "async" });
    }
    return artworkImage(scene.artworkId, className);
  }

  /// The menu entries that give a scene, Homeswift's or a hub's, a picture of the person's own or take it away.
  /// `tileNode` shows busy while the picture is shrunk and sent.
  function pictureMenu(scene, tileNode) {
    const path = `/api/scenes/${encodeURIComponent(scene.id)}/picture`;
    return [
      { label: scene.picture ? t("Change the picture…") : t("Choose a picture…"), icon: "camera", onSelect: () => HomeswiftCommon.choosePictureFile(async (file) => {
        tileNode?.classList.add("busy");
        try {
          await app.api(path, { method: "PUT", body: { data: await HomeswiftCommon.pictureDataURL(file) } });
          app.route();
        } catch (e) { HomeswiftCommon.showAlert(e.message); tileNode?.classList.remove("busy"); }
      }) },
      scene.picture ? { label: t("Remove the picture"), icon: "trash", onSelect: async () => {
        if (!(await HomeswiftAdmin.confirmAction({ title: t("Remove the picture of {name}? Its tile goes back to its colours.", { name: scene.name }), confirmLabel: t("Remove"), confirmIcon: "trash" }))) return;
        tileNode?.classList.add("busy");
        try { await app.api(path, { method: "DELETE" }); app.route(); } catch (e) { HomeswiftCommon.showAlert(e.message); tileNode?.classList.remove("busy"); }
      } } : null,
    ].filter(Boolean);
  }

  const artworkThemeNames = {
    "Essentials": t("Essentials"),
    "Get cozy": t("Get cozy"),
    "Movie night": t("Movie night"),
    "Reading": t("Reading"),
    "Wanderlust": t("Wanderlust"),
    "Vibrant": t("Vibrant"),
    "Party vibes": t("Party vibes"),
    "Daily": t("Daily"),
    "Dreamy": t("Dreamy"),
    "Cozy": t("Cozy"),
    "Peaceful": t("Peaceful"),
    "Serenity": t("Serenity"),
    "Lush": t("Lush"),
    "Pure": t("Pure"),
    "Refreshing": t("Refreshing"),
    "Luxurious": t("Luxurious"),
    "Romantic": t("Romantic"),
    "Sunrise": t("Sunrise"),
    "Futuristic": t("Futuristic"),
    "Race day": t("Race day"),
    "Spring breeze": t("Spring breeze"),
    "Summer glow": t("Summer glow"),
    "Harvest hues": t("Harvest hues"),
    "Winter whisper": t("Winter whisper"),
    "Winter holidays": t("Winter holidays"),
    "Christmas": t("Christmas"),
    "Halloween": t("Halloween"),
    "More themes": t("More themes"),
  };
  let artworkThemesRequest;
  const loadArtworkThemes = () => artworkThemesRequest ||= app.api("/scene-artwork-themes.json").catch((error) => { artworkThemesRequest = null; throw error; });

  // A scene can belong to several themes; each row keeps the catalogue's order.
  function themedArtwork(items, themes, makeButton) {
    const byId = new Map(items.map((item) => [item.artworkId || item.id, item]));
    const search = el("input", { type: "search", placeholder: t("Search images…"), "aria-label": t("Search images…") });
    const select = el("select", { "aria-label": t("Theme") }, el("option", { value: "", text: t("All themes") }),
      [...themes].sort((a, b) => (artworkThemeNames[a.name] || a.name).localeCompare(artworkThemeNames[b.name] || b.name, HomeswiftI18n.locale)).map((theme) => el("option", { value: theme.name, text: artworkThemeNames[theme.name] || theme.name })));
    const sort = el("select", { "aria-label": t("Sort images") },
      el("option", { value: "gallery", text: t("Gallery order") }), el("option", { value: "asc", text: t("Name: A–Z") }), el("option", { value: "desc", text: t("Name: Z–A") }));
    const empty = el("p", { class: "muted", text: t("No images match your search."), hidden: true });
    const groups = themes.map((theme) => {
      const buttons = theme.artworkIds.filter((id) => byId.has(id)).map((id) => {
        const item = byId.get(id), button = makeButton(item);
        return { item, button };
      });
      const node = el("section", { class: "artwork-theme" }, el("h3", { class: "service-name", text: artworkThemeNames[theme.name] || theme.name }),
        el("div", { class: "artwork-theme-row" }, buttons.map(({ button }) => button)));
      return { theme, node, buttons };
    });
    const filter = () => {
      const query = search.value.trim().toLocaleLowerCase();
      for (const group of groups) {
        const matchesTheme = (artworkThemeNames[group.theme.name] || group.theme.name).toLocaleLowerCase().includes(query);
        for (const { item, button } of group.buttons) button.hidden = !(matchesTheme || item.name.toLocaleLowerCase().includes(query));
        group.node.hidden = (select.value && group.theme.name !== select.value) || !group.buttons.some(({ button }) => !button.hidden);
      }
      empty.hidden = groups.some(({ node }) => !node.hidden);
    };
    sort.addEventListener("change", () => {
      for (const group of groups) {
        const ordered = [...group.buttons];
        if (sort.value !== "gallery") ordered.sort((a, b) => a.item.name.localeCompare(b.item.name, HomeswiftI18n.locale) * (sort.value === "desc" ? -1 : 1));
        group.node.querySelector(".artwork-theme-row").replaceChildren(...ordered.map(({ button }) => button));
      }
    });
    search.addEventListener("input", filter); select.addEventListener("change", filter);
    return el("div", { class: "artwork-themes" }, el("div", { class: "artwork-filters" }, search, select, sort), empty, groups.map(({ node }) => node));
  }

  /// The animation styles, by id, in the order the editor lists them.
  const effectStyleNames = {
    candle: t("Candle"), fire: t("Fire"), sparkle: t("Sparkle"), prism: t("Prism"), opal: t("Opal"), glisten: t("Glisten"),
    underwater: t("Underwater"), cosmos: t("Cosmos"), sunbeam: t("Sunbeam"), enchant: t("Enchant"), palette: t("Moving colours"),
    sunrise: t("Sunrise"), sunset: t("Sunset"), music: t("Follow the music"),
  };

  function sceneButton(scene) {
    const picture = sceneImage(scene, "quick-scene-image");
    const button = el("button", { type: "button", class: `scene-run${picture ? " pictured" : ""}`, title: t("Run {name}", { name: scene.name }) }, picture, el("span", { class: "quick-scene-label" }, HomeswiftCommon.icon(scene.security ? "lock" : "play"), el("span", { text: scene.name })));
    button.addEventListener("click", () => runScene(scene, button));
    return button;
  }

  /// A hub scene's colours, as a tile's background when it has no picture.
  function paintColours(button, scene) {
    const colours = (scene.colours || []).filter((colour) => /^#[0-9a-f]{3,8}$/i.test(colour));
    if (colours.length) button.style.background = colours.length > 1 ? `linear-gradient(135deg, ${colours.join(", ")})` : colours[0];
    return colours.length > 0;
  }
  /// Whether its hub lets Homeswift run a scene (an IKEA wake-up runs on its own and is only shown).
  const canRecall = (scene) => (scene.capabilities || []).includes("recall");
  const collator = new Intl.Collator(HomeswiftI18n.locale);

  /// The parts every scene tile shares: a button with its picture or colours, the play glyph, its name and a line under
  /// it, Scene active while it is; round actions over its top corner. `extra` adds to the button (marks, a count).
  function sceneTileShell({ scene, label, detail, compact = false, active = scene.active, className = "", extra = null, actions = [], onClick, attributes = {} }) {
    const picture = compact ? null : sceneImage(scene, "quick-scene-image");
    const button = el("button", { type: "button", ...attributes, class: `scene-run hub-scene${className ? ` ${className}` : ""}${compact ? " compact" : ""}${picture ? " pictured" : ""}${active ? " active" : ""}` },
      picture,
      // A lock where the play glyph stands: this one opens, unlocks or disarms, and asks first.
      el("span", { class: "quick-scene-label" }, HomeswiftCommon.icon(scene.security ? "lock" : "play"),
        el("span", {}, el("span", { text: label }), detail ? el("span", { class: "scene-source", text: detail }) : null)),
      active ? el("span", { class: "pill scene-active", text: t("Scene active") }) : extra);
    if (!picture && !compact && paintColours(button, scene)) button.classList.add("coloured");
    if (onClick) button.addEventListener("click", () => onClick(button));
    return { button, node: el("div", { class: `hub-scene-tile${compact ? " compact" : ""}` }, button, el("div", { class: "hub-scene-actions" }, actions)) };
  }
  /// Runs a scene from its tile, then redraws the page's tiles to say what is active and what can stop.
  const runFromTile = async (scene, button) => { if (await runScene(scene, button)) redrawScenes(); };
  /// Stop, while a scene can be: round, on its tile.
  const stopButton = (scene) => {
    if (!scene.stoppable) return null;
    const stop = el("button", { type: "button", actionIcon: "stop", "aria-label": t("Stop"), title: t("Stop"), onclick: () => stopScene(scene, stop) });
    return stop;
  };

  /// A scene a plugin's hub keeps (Hue, IKEA, Govee): its picture or its colours, its source, whether the hub says it
  /// is on now. Running it recalls it on the hub. `label` and `detail` replace its name and its source on the tile (a
  /// group's sheet names each copy by its room); `compact` draws it as a small button, for scenes run by name.
  function hubSceneButton(scene, options = {}) {
    const { label = scene.name, detail = scene.source.pluginName, compact = false } = options;
    const runnable = canRecall(scene);
    // A Homeswift scene that recalls it, which an automation can then apply.
    let automating = false;
    const automate = async () => {
      if (automating) return;
      automating = true;
      try {
        const saved = await app.api("/api/scenes", { method: "POST", body: { name: scene.name.slice(0, 64), artworkId: scene.artworkId || null, actions: [{ recall: scene.id }] } });
        // An automation that applies it, for its triggers to be chosen.
        HomeswiftAutomations.draft({ name: scene.name.slice(0, 64), steps: [{ type: "scene", scene: saved.id }] });
      } catch (e) { HomeswiftCommon.showAlert(e.message); automating = false; }
    };
    let button;
    // Everything in its menu changes scenes or pictures: an administrator's.
    const menu = !app.isAdmin() ? null : menuButton(t("Actions for {name}", { name: scene.name }), () => [
      runnable ? { label: t("Automate"), icon: "workflow", onSelect: automate } : null,
      ...hubSceneMenu(scene), ...pictureMenu(scene, button),
    ].filter(Boolean));
    const shell = sceneTileShell({ scene, label, detail, compact, actions: [stopButton(scene), menu],
      attributes: { disabled: !runnable, title: runnable ? t("Run {name}", { name: scene.name }) : scene.name },
      onClick: (pressed) => runFromTile(scene, pressed) });
    button = shell.button;
    return sceneTile(shell.node, [scene], ([fresh]) => hubSceneButton(fresh, options));
  }

  /// What a hub's scene lets Homeswift change on its hub (its `capabilities`): its name, its lights' values as they are
  /// now, or the scene itself, which goes from the hub's own app too.
  function hubSceneMenu(scene) {
    const can = new Set(scene.capabilities || []);
    const path = `/api/scenes/${encodeURIComponent(scene.id)}`;
    const change = async (body) => {
      try { await app.api(`${path}/hub`, { method: "PUT", body }); app.route(); } catch (e) { HomeswiftCommon.showAlert(e.message); }
    };
    return [
      can.has("rename") ? { label: t("Rename…"), icon: "edit", onSelect: async () => {
        const name = (await HomeswiftCommon.promptDialog(t("A new name for {name} on {hub}.", { name: scene.name, hub: scene.source.name }), scene.name))?.trim();
        if (name && name !== scene.name) await change({ name });
      } } : null,
      can.has("update") && scene.accessoryIds?.length ? { label: t("Keep the lights as they are"), icon: "check", onSelect: async () => {
        if (await HomeswiftAdmin.confirmAction({ title: t("Update {name}?", { name: scene.name }), text: t("{name} on {hub} will set its lights as they are now.", { name: scene.name, hub: scene.source.name }), confirmLabel: t("Update"), danger: false })) await change({ fromCurrent: true });
      } } : null,
      can.has("delete") ? { label: t("Delete from {hub}", { hub: scene.source.name }), icon: "trash", danger: true, onSelect: async () => {
        if (!(await HomeswiftAdmin.confirmAction({ title: t("Delete the scene {name}?", { name: scene.name }), text: t("This removes it from {hub} and its own app too. This cannot be undone.", { hub: scene.source.name }), confirmLabel: t("Delete"), confirmIcon: "trash" }))) return;
        try { await app.api(path, { method: "DELETE" }); app.route(); } catch (e) { HomeswiftCommon.showAlert(e.message); }
      } } : null,
    ].filter(Boolean);
  }

  /// Where a hub's scene is: the room Homeswift gives it, else its room or zone on the hub (a Hue zone), else nowhere.
  const scenePlace = (scene) => scene.room || scene.hubRoom || "";
  /// A scene's name as the search and the grouping compare it: no accents, no case, single spaces.
  const foldedNames = new WeakMap();
  const foldedName = (scene) => {
    if (!foldedNames.has(scene)) foldedNames.set(scene, HomeswiftCommon.fold(scene.name.trim().replace(/\s+/g, " ")));
    return foldedNames.get(scene);
  };
  /// Scenes that are the same scene in several places: a hub makes Relax or Concentrate in each of its rooms, and a
  /// home keeps copies under one name. Same source and same name, whatever the accents, the case and the spaces.
  function sceneGroups(scenes) {
    const groups = new Map();
    for (const scene of scenes) {
      const key = `${scene.source.platform}\u0000${scene.source.name}\u0000${foldedName(scene)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(scene);
    }
    return [...groups.values()];
  }
  /// A group whose copies are each in a room of their own (Hue's Relax): one per room, run there or in all of them.
  const inEveryRoom = (group) => group.every(scenePlace) && new Set(group.map(scenePlace)).size === group.length;

  /// Runs every copy of a group its hub lets run, together, then redraws the tiles once.
  async function runSceneGroup(group) {
    await Promise.all(group.filter(canRecall).map((scene) => runScene(scene)));
    await redrawScenes();
  }
  /// Stops every copy of a group that can stop, together, then redraws the tiles once.
  async function stopSceneGroup(group) {
    await Promise.all(group.filter((scene) => scene.stoppable).map((scene) => stopScene(scene, null, { redraw: false })));
    await redrawScenes();
  }

  /// Room toggles choose which copies run together; duplicate names without rooms keep their tiles.
  let sheetSequence = 0;
  function sceneGroupSheet(group) {
    const first = group[0], rooms = inEveryRoom(group), id = `scene-group-${++sheetSequence}`;
    const selected = new Set(group.filter(canRecall));
    const toggles = new Map();
    const runSelected = rooms ? el("button", { type: "button", class: "primary", actionIcon: "play", text: t("Run selected rooms"),
      disabled: !selected.size, onclick: () => HomeswiftCommon.busyButton(runSelected, () => runSceneGroup([...selected])).finally(() => { runSelected.disabled = !selected.size; }) }) : null;
    const choices = rooms ? el("div", { class: "scene-room-list" }, group.map((scene) => {
      const toggle = el("input", { type: "checkbox", role: "switch", checked: selected.has(scene), disabled: !canRecall(scene),
        onchange: () => { if (toggle.checked) selected.add(scene); else selected.delete(scene); runSelected.disabled = !selected.size; } });
      toggles.set(scene, toggle);
      return el("div", { class: "scene-room-row" },
        el("label", { class: "scene-room-choice" }, el("span", { text: scenePlace(scene) }), el("span", { class: "switch" }, toggle, el("span"))),
        menuButton(t("Actions for {name}", { name: scenePlace(scene) }), () => hubSceneMenu(scene)));
    })) : el("div", { class: "quick-scenes" }, group.map((scene, index) => hubSceneButton(scene,
      { label: scenePlace(scene) || scene.name, detail: t("{n} of {count}", { n: index + 1, count: group.length }) })));
    const selectRooms = (checked) => {
      for (const [scene, toggle] of toggles) {
        if (toggle.disabled) continue;
        toggle.checked = checked;
        if (checked) selected.add(scene); else selected.delete(scene);
      }
      runSelected.disabled = !selected.size;
    };
    const selectionActions = rooms ? el("div", { class: "actions scene-room-selection" },
      el("button", { type: "button", actionIcon: "check", text: t("Select all"), onclick: () => selectRooms(true) }),
      el("button", { type: "button", actionIcon: "close", text: t("Deselect all"), onclick: () => selectRooms(false) })) : null;
    let close = () => {};
    const page = new MutationObserver(() => close());
    page.observe(document.getElementById("view"), { childList: true });
    app.openSheet((done) => {
      close = done;
      return el("div", { class: "account-form scene-group-sheet" },
        el("h2", { id, text: first.name }),
        el("p", { class: "muted", text: rooms ? t("Choose the rooms to include when you run this scene.")
          : tn("{source} has {n} scene with this name.", "{source} has {n} scenes with this name: copies, perhaps. Run one, or rename or delete one from its ⋯ menu.", group.length, { source: first.source.name }) }),
        selectionActions, choices,
        el("div", { class: "actions" }, el("button", { type: "button", actionIcon: "close", text: t("Close"), onclick: () => done() }), runSelected));
    }, id, { onClose: () => page.disconnect() });
  }

  /// The tile of a scene a hub has in several places, or under one name several times: the picture of one of them
  /// (an active one first), where it is, and Scene active while one is. A tap opens its copies (`sceneGroupSheet`);
  /// its ⋯ runs or stops them all.
  function sceneGroupTile(group, { compact = false } = {}) {
    const shown = group.find((scene) => scene.active) || group.find((scene) => scene.picture || scene.artworkId) || group[0];
    const rooms = inEveryRoom(group);
    const places = group.map(scenePlace);
    const copies = t("×{n}", { n: group.length });
    const where = rooms ? (places.length > 2 ? tn("{n} room", "{n} rooms", places.length) : places.join(", ")) : null;
    const menu = menuButton(t("Actions for {name}", { name: shown.name }), () => [
      rooms && group.some(canRecall) ? { label: t("Run in every room"), icon: "play", onSelect: () => runSceneGroup(group) } : null,
      group.some((scene) => scene.stoppable) ? { label: t("Stop"), icon: "stop", onSelect: () => stopSceneGroup(group) } : null,
      { label: rooms ? t("Rooms…") : t("Copies…"), icon: rooms ? "room" : "copy", onSelect: () => sceneGroupSheet(group) },
    ].filter(Boolean));
    const { node } = sceneTileShell({ scene: shown, label: shown.name, compact, className: "scene-group",
      detail: where || (compact ? null : copies), active: group.some((scene) => scene.active),
      extra: !where && compact ? el("span", { class: "scene-copies", text: copies }) : null,
      actions: [menu], attributes: { "aria-haspopup": "dialog", title: shown.name }, onClick: () => sceneGroupSheet(group) });
    return sceneTile(node, group, (fresh) => sceneGroupTile(fresh, { compact }));
  }

  /// The scenes of the plugins' hubs, each once: a hub's scene in several rooms is one tile (Hue makes Relax in each),
  /// the most widespread first and a dozen of them until Show all; scenes in no room (Apple Home's, through Wingman)
  /// are small buttons by name under Around the house. A source filter when there are several hubs. `filter({ place,
  /// query })` narrows both, a place showing its own copies, each with its menu; it answers how many show. The groups
  /// are made once and each tile drawn once: a filter only puts the tiles it keeps back in order.
  function hubScenesSection(scenes) {
    if (!scenes.length) return { node: null, filter: () => 0, places: [] };
    const roomed = scenes.filter(scenePlace), loose = scenes.filter((scene) => !scenePlace(scene));
    const places = [...new Set(roomed.map(scenePlace))].sort(collator.compare);
    const byName = (a, b) => collator.compare(a[0].name, b[0].name);
    const moodGroups = sceneGroups(roomed).sort((a, b) => b.length - a.length || byName(a, b));
    const looseGroups = sceneGroups(loose).sort(byName);
    // The source shows on a small button only when the scenes in no room come from more than one hub.
    const looseSources = new Set(loose.map((scene) => `${scene.source.platform}:${scene.source.name}`)).size;
    const sourceKey = (scene) => `${scene.source.platform}:${scene.source.name}`;
    const sources = [...new Map(scenes.map((scene) => [sourceKey(scene), scene.source.name])).entries()];
    const source = sources.length > 1 ? el("select", { "aria-label": t("Source") }, el("option", { value: "", text: t("All sources") }),
      sources.map(([key, name]) => el("option", { value: key, text: name }))) : null;
    const count = el("span", { class: "pill", text: String(scenes.length) });
    const moods = el("div", { class: "quick-scenes scene-moods" });
    const moreLabel = el("span", { class: "label" });
    const more = el("button", { type: "button", class: "scene-more", actionIcon: "down" }, moreLabel);
    const around = el("div", { class: "chips" });
    const aroundSection = el("section", { class: "scene-around" }, el("h3", { class: "service-name", text: t("Around the house") }), around);
    // Each tile drawn once, by what it shows: a group's copies, small or not, and whether a room is chosen.
    const tiles = new Map();
    const tileFor = (members, compact, place) => {
      const key = `${compact ? "c" : "t"}${place ? "p" : ""}:${members.map((scene) => scene.id).join(",")}`;
      if (!tiles.has(key)) {
        tiles.set(key, members.length > 1 ? sceneGroupTile(members, { compact })
          : hubSceneButton(members[0], compact ? { compact, detail: looseSources > 1 ? members[0].source.name : "" }
            : { detail: place ? members[0].source.pluginName : scenePlace(members[0]) || members[0].source.pluginName }));
      }
      return tiles.get(key);
    };
    let state = { place: "", query: "" }, showAll = false;
    const filter = (next = state) => {
      state = next;
      const keep = (scene) => (!state.query || foldedName(scene).includes(state.query)) && (!source?.value || sourceKey(scene) === source.value);
      const shownMoods = moodGroups.map((group) => group.filter((scene) => keep(scene) && (!state.place || scenePlace(scene) === state.place))).filter((group) => group.length);
      const limited = !showAll && !state.place && !state.query && shownMoods.length > 12;
      moods.replaceChildren(...(limited ? shownMoods.slice(0, 12) : shownMoods).map((group) => tileFor(group, false, state.place)));
      more.hidden = !limited;
      moreLabel.textContent = t("Show all {count}", { count: shownMoods.length });
      const shownLoose = state.place ? [] : looseGroups.map((group) => group.filter(keep)).filter((group) => group.length);
      around.replaceChildren(...shownLoose.map((group) => tileFor(group, true, "")));
      aroundSection.hidden = !shownLoose.length;
      const shown = [...shownMoods, ...shownLoose].reduce((sum, group) => sum + group.length, 0);
      count.textContent = String(shown);
      node.hidden = !shown;
      return shown;
    };
    more.addEventListener("click", () => { showAll = true; filter(); });
    const node = el("section", { class: "hub-scenes" },
      el("div", { class: "section-head hub-scenes-head" }, el("h2", { text: t("Scenes from your hubs") }), count, source),
      el("p", { class: "muted", text: t("Kept by the hubs of your plugins, such as a Hue Bridge, an IKEA hub or Govee lights. A scene a hub has in several rooms shows once: tap it to choose the room, or to rename, update or delete one from its ⋯ menu.") }),
      moods, more, aroundSection);
    filter();
    return { node, filter, places, source };
  }

  /// Runs a scene; one that changes a lock, a door or an alarm asks first, as the cards' own controls do.
  /// Puts back what a scene's last run changed (a saved scene's locks, doors and alarms once the person agrees), then
  /// redraws its tiles unless `redraw` is false (a group's Stop redraws once, after all of them).
  async function stopScene(scene, button, { redraw = true } = {}) {
    const confirmSecurity = Boolean(scene.security || scene.stopSecurity);
    if (confirmSecurity && !await HomeswiftCommon.confirmDialog(t("Restore the previous state of this scene’s locks, doors or alarms?"), { title: t("Restore locks and doors?"), confirmLabel: t("Restore them"), confirmIcon: "lock" })) return;
    if (button) button.disabled = true;
    try {
      const result = await app.api(`/api/scenes/${encodeURIComponent(scene.id)}/stop`, { method: "POST", body: { confirmSecurity } });
      if (!result.ok) HomeswiftCommon.showAlert(result.failed.map((f) => HomeswiftI18n.message(f.error)).join("\n"));
      if (redraw) await redrawScenes();
    } catch (e) { HomeswiftCommon.showAlert(e.message); if (button) button.disabled = false; }
  }

  /// A scene tile (one scene's, or a group's, which shows several) and how to draw it again from fresh scenes, for
  /// `redrawScenes`. Wherever it is, the page or a sheet over it.
  const sceneTiles = new WeakMap();
  function sceneTile(node, scenes, draw) {
    node.dataset.scenes = scenes.map((scene) => scene.id).join(" ");
    sceneTiles.set(node, draw);
    return node;
  }
  /// After a run or a stop, the scenes' tiles on the page say what is active and what can stop: they are drawn again
  /// in place, rather than the whole view, which a phone shows as the page loading again and back at its top. The
  /// tiles stay the same nodes, so a filter that keeps them keeps working.
  async function redrawScenes() {
    const data = await app.api("/api/scenes").catch(() => null);
    if (!data) return;
    const scenes = new Map([...data.scenes, ...(data.pluginScenes || [])].map((scene) => [scene.id, scene]));
    for (const node of document.querySelectorAll("[data-scenes]")) {
      const draw = sceneTiles.get(node);
      const fresh = node.dataset.scenes.split(" ").map((id) => scenes.get(id)).filter(Boolean);
      if (!draw || !fresh.length) continue;
      const drawn = draw(fresh);
      node.className = drawn.className;
      node.replaceChildren(...drawn.childNodes);
    }
  }

  async function runScene(scene, button) {
    let confirmSecurity = false;
    if (scene.security) {
      // A hub's scene (an Apple Home one) says it does, not which: its own words then.
      const which = (scene.actions ?? []).filter((a) => a.security).map((a) => `${a.name || a.id}: ${characteristicName(a.characteristic)}`).join(", ");
      if (!await HomeswiftCommon.confirmDialog(which ? t("{scene} changes a lock, a door or an alarm ({which}). Run it?", { scene: scene.name, which })
        : t("{scene} opens, unlocks or disarms something in the home. Run it?", { scene: scene.name }), { title: t("Run {scene}?", { scene: scene.name }), confirmLabel: t("Run it"), confirmIcon: "lock" })) return;
      confirmSecurity = true;
    }
    button?.classList.add("busy");
    if (button) button.disabled = true;
    try {
      const result = await app.api(`/api/scenes/${encodeURIComponent(scene.id)}/run`, { method: "POST", body: { confirmSecurity } });
      if (!result.ok && result.results) {
        const failures = result.results.filter((r) => !r.ok).map((r) => `${r.name || r.id} ${characteristicName(r.characteristic)}: ${HomeswiftI18n.message(r.error || r.skipped)}`);
        HomeswiftCommon.showAlert(t("{scene} ran, but not everything worked:\n{failures}", { scene: scene.name, failures: failures.join("\n") }));
      }
      return result;
    } catch (e) { HomeswiftCommon.showAlert(e.message); } finally {
      button?.classList.remove("busy");
      if (button) button.disabled = false;
    }
  }

  // ---- Templates -------------------------------------------------------------------------------------

  /// The collection's names and descriptions, by id: translated here, the server's being English for MCP clients.
  const templateTexts = {
    "candlelight": [t("Candlelight"), t("Very warm, dim light for dinner.")],
    "relax": [t("Relax"), t("Soft warm white for the evening.")],
    "golden-hour": [t("Golden hour"), t("Amber and soft orange, a little different on each light.")],
    "cinema": [t("Cinema"), t("Almost dark, with a touch of blue behind the screen.")],
    "romantic": [t("Romantic"), t("Deep pink and soft red, dimmed.")],
    "focus": [t("Focus"), t("Bright, cool white for work.")],
    "night-light": [t("Night light"), t("A faint amber glow to find your way.")],
    "candle-flicker": [t("Candle flicker"), t("Warm amber, each light flickering on its own.")],
    "fireplace": [t("Fireplace"), t("Reds, oranges and amber dancing unevenly.")],
    "ocean": [t("Ocean"), t("Blues and teals rolling from light to light like waves.")],
    "northern-lights": [t("Northern lights"), t("Green, teal and violet drifting slowly.")],
    "breathing": [t("Breathing"), t("Soft light rising and falling in a six-second rhythm, to calm down.")],
    "sunset": [t("Sunset"), t("Ten minutes from golden yellow through orange and pink to a dim red.")],
    "sunrise": [t("Sunrise"), t("Fifteen minutes from a dim red glow to bright warm white, to wake up.")],
    "disco": [t("Disco"), t("Every light jumps to a vivid colour on each beat.")],
    "police": [t("Police siren"), t("Red and blue swapping from light to light.")],
    "rainbow-wave": [t("Rainbow wave"), t("The colour wheel passing from light to light.")],
    "lightning": [t("Lightning storm"), t("Dim stormy blue, with sudden white flashes.")],
    "halloween": [t("Halloween"), t("Purple and orange with an eerie flicker.")],
    "christmas": [t("Christmas"), t("Red and green taking turns, with a warm white twinkle now and then.")],
    "alert": [t("Alert flash"), t("Two red pulses, then the lights go back to how they were.")],
    "bedtime": [t("Bedtime"), t("A slow fade to a dim red over fifteen minutes.")],
  };
  const templateCategories = [["gallery", t("Scene gallery")], ["calm", t("Calm")], ["animated", t("Slow animations")], ["party", t("Party")], ["signal", t("Signals")]];
  const templateName = (id, name) => templateTexts[id]?.[0] ?? name;
  const templateRoomKey = "homeswift.templates.room";
  const ideasOpenKey = "homeswift.scenes.ideas";
  const scenePlaceKey = "homeswift.scenes.place";

  /// The rooms with a light in them, for the templates.
  function lightRooms(accessories) {
    const rooms = accessories.filter((a) => !a.hidden && a.room && a.services.some((s) => s.type === "Lightbulb")).map((a) => a.room);
    return [...new Set(rooms)].sort((a, b) => a.localeCompare(b, HomeswiftI18n.locale));
  }

  /// Ideas, folded on the Scenes page until opened (open while a try still plays, and as the person left it):
  /// templates for a room's lights, the rooms as chips, what was tried there and can still be stopped or undone, a box
  /// where the Assistant writes a scene from a description, and the collection by kind. A tap tries one at once without
  /// saving it (the pill lights up while it plays); Save keeps it as a scene. On a phone each kind is a row that swipes
  /// sideways, so the whole card fits on a screen.
  function templatesSection(accessories) {
    const section = el("details", { class: "card templates", id: "ideas" });
    try { section.open = localStorage.getItem(ideasOpenKey) === "1"; } catch {}
    section.addEventListener("toggle", () => { try { localStorage.setItem(ideasOpenKey, section.open ? "1" : "0"); } catch {} });
    const head = el("summary", {}, el("span", { class: "templates-title" }, sparkle(), el("strong", { text: t("Ideas") }), el("span", { class: "templates-chevron" }, HomeswiftCommon.icon("down"))),
      el("span", { class: "muted", text: t("Templates to try on a room's lights, and scenes the Assistant writes from a description. Nothing is kept until you save it.") }));
    const rooms = lightRooms(accessories);
    if (!rooms.length) {
      section.append(head, el("p", { class: "muted", text: t("Put your lights in rooms (a card's menu on the Accessories page) to try templates on them.") }));
      return section;
    }
    let room = rooms[0];
    try { const remembered = localStorage.getItem(templateRoomKey); if (rooms.includes(remembered)) room = remembered; } catch {}
    const roomChips = roomChipGroup(rooms, room, (name) => {
      room = name;
      try { localStorage.setItem(templateRoomKey, name); } catch {}
      drawTries();
      markPlaying();
    }).node;
    const line = statusLine();
    const running = el("div", { class: "template-running" });
    const collection = el("div", { class: "template-collection" });
    const describe = el("input", { type: "text", maxLength: 500, enterKeyHint: "go", placeholder: t("Describe a scene…"), title: t("Describe one: a jazz bar, a rainy afternoon…"), "aria-label": t("Describe a scene") });
    const create = el("button", { type: "submit", class: "primary template-create" }, sparkle(), el("span", { text: t("Create") }));
    const designer = el("form", { class: "template-describe hidden" }, describe, create);
    const templatesHead = el("div", { class: "service-name", text: t("From a template") });
    section.append(head, el("div", { class: "template-card" }, roomChips, running, line, designer, templatesHead, collection));

    let data = { templates: [], tries: [] };
    const buttons = [];
    const name = (run) => run.template ? templateName(run.template, run.name) : run.name;

    /// The pills of the templates playing in the chosen room light up.
    function markPlaying() {
      const playing = new Set(data.tries.filter((run) => run.room === room && run.template).map((run) => run.template));
      for (const [id, button] of buttons) {
        button.classList.toggle("playing", playing.has(id));
        button.setAttribute("aria-pressed", String(playing.has(id)));
        let badge = button.querySelector(".template-stop-badge");
        if (playing.has(id) && !badge) { badge = el("span", { class: "template-stop-badge", "aria-hidden": "true" }); button.append(badge); }
        if (!playing.has(id)) badge?.remove();
        const label = button.querySelector(".name")?.textContent || templateName(id, id);
        button.setAttribute("aria-label", playing.has(id) ? `${t("Stop")} ${label}` : label);
      }
    }

    async function refresh() {
      data = await app.api("/api/scenes/templates");
      drawTries();
      markPlaying();
    }

    async function stopTry(run) {
      await app.api(`/api/scenes/${encodeURIComponent(run.run)}/stop`, { method: "POST", body: {} });
      say(line, run.playing ? t("{scene} stopped: the lights are back as they were.", { scene: name(run) }) : t("{scene} undone: the lights are back as they were.", { scene: name(run) }));
    }

    function drawTries() {
      running.replaceChildren(...data.tries.map((run) => {
        // One that plays is stopped; one that set the lights once is undone. Either way the lights go back.
        const stop = el("button", { type: "button", class: "template-stop", actionIcon: "stop", text: run.playing ? t("Stop") : t("Undo") });
        stop.addEventListener("click", async () => {
          stop.classList.add("busy");
          stop.disabled = true;
          try { await stopTry(run); await refresh(); } catch (e) { say(line, e.message, "error"); stop.disabled = false; stop.classList.remove("busy"); }
        });
        const save = el("button", { type: "button", class: "link", actionIcon: "check", text: t("Save as a scene"), onclick: () => saveAsScene(run) });
        // The room shows only when it is not the one chosen above.
        const time = timeFormat.format(new Date(run.startedAt));
        const where = run.room && run.room !== room ? t("{room}, {time}", { room: run.room, time }) : time;
        return el("div", { class: "template-run" }, swatch(run.template, run.plan?.artworkId),
          el("div", { class: "template-run-text" }, el("strong", { text: name(run) }), el("span", { class: "muted", text: where })),
          save, stop);
      }));
    }

    function swatch(id, artworkId) {
      return artworkImage(artworkId || data.templates.find((template) => template.id === id)?.artworkId || "tyrell", "template-swatch");
    }

    async function start(body, label, button) {
      if (button?.classList.contains("busy")) return;
      button?.classList.add("busy");
      say(line, body.description ? t("The Assistant is writing a scene…") : t("Trying {template}…", { template: label }));
      try {
        const result = await app.api("/api/scenes/try", { method: "POST", body: { ...body, room } });
        if (result.ok) say(line, "");
        else {
          const failures = (result.results || []).filter((r) => !r.ok).map((r) => `${r.name || r.id || r.recall}: ${HomeswiftI18n.message(r.error || r.skipped)}`).join("; ");
          say(line, t("{scene} is set, but not on every light: {failures}", { scene: body.template ? label : result.name, failures }), "error");
        }
        if (body.description) describe.value = "";
        await refresh();
      } catch (e) { say(line, e.message, "error"); } finally { button?.classList.remove("busy"); }
    }

    async function saveAsScene(run) {
      try {
        const scene = await app.api("/api/scenes", { method: "POST", body: { ...run.plan, name: t("{scene} in {room}", { scene: name(run), room: run.room || room }).slice(0, 64) } });
        say(line, t("Saved as the scene {name}.", { name: scene.name }));
        setTimeout(() => { if (section.isConnected) app.route(); }, 1200);
      } catch (e) { say(line, e.message, "error"); }
    }

    designer.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = describe.value.trim();
      if (text) start({ description: text }, text, create);
    });

    // The collection is drawn the first time Ideas opens: folded, the page needs only what was tried, to open it while
    // one still plays.
    let drawn = false;
    let loaded = null;
    const drawCollection = async () => {
      if (drawn || !section.open) return;
      drawn = true;
      await loaded;
      const themes = await loadArtworkThemes();
      collection.replaceChildren(...templateCategories.map(([category, label]) => {
        const templates = data.templates.filter((template) => template.category === category);
        if (!templates.length) return null;
        const makeButton = (template) => {
          const label = templateName(template.id, template.name);
          const button = el("button", { type: "button", class: "template-button scene pictured artwork-choice", title: category === "gallery" ? label : templateTexts[template.id]?.[1] ?? template.description ?? "", "aria-pressed": "false" },
            swatch(template.id), el("span", { class: "name", text: label }));
          button.addEventListener("click", async () => {
            if (button.classList.contains("busy")) return;
            const active = data.tries.filter((run) => run.room === room && run.template === template.id);
            if (!active.length) return start({ template: template.id }, label, button);
            button.classList.add("busy");
            try {
              for (const run of active) await stopTry(run);
              await refresh();
            } catch (e) { say(line, e.message, "error"); }
            finally { button.classList.remove("busy"); }
          });
          buttons.push([template.id, button]);
          return button;
        };
        return el("div", { class: "template-group" }, el("div", { class: "service-name", text: label }),
          category === "gallery" ? themedArtwork(templates, themes, makeButton) : el("div", { class: "template-buttons" }, templates.map(makeButton)));
      }).filter(Boolean));
      markPlaying();
    };
    const opened = () => drawCollection().catch((e) => { drawn = false; say(line, e.message, "error"); });
    section.addEventListener("toggle", opened);
    loaded = refresh().then(() => designer.classList.toggle("hidden", !data.assistant));
    loaded.then(() => { if (data.tries.length) section.open = true; return opened(); }).catch((e) => say(line, e.message, "error"));
    return section;
  }

  // ---- Scenes ----------------------------------------------------------------------------------------

  const timeFormat = HomeswiftI18n.dateTimeFormat({ hour: "2-digit", minute: "2-digit" });
  const dateTimeFormat = HomeswiftI18n.dateTimeFormat({ dateStyle: "medium", timeStyle: "short" });

  function describeDays(days) {
    if (!days || !days.length || days.length === 7) return t("every day");
    const key = [...days].sort().join();
    if (key === "1,2,3,4,5") return t("on weekdays");
    if (key === "0,6") return t("at weekends");
    return t("on {days}", { days: days.map((d) => weekdays[d]).join(", ") });
  }
  /// "Sunset every day", "10 min before sunrise on weekdays".
  function describeSun(event, minutes, days) {
    const sunrise = event === "sunrise";
    const vars = { minutes: Math.abs(minutes || 0), days };
    if (!minutes) return sunrise ? t("Sunrise {days}", vars) : t("Sunset {days}", vars);
    if (minutes < 0) return sunrise ? t("{minutes} min before sunrise {days}", vars) : t("{minutes} min before sunset {days}", vars);
    return sunrise ? t("{minutes} min after sunrise {days}", vars) : t("{minutes} min after sunset {days}", vars);
  }
  /// "90 s", "5 min", "2 h".
  function describeSeconds(seconds = 0) {
    if (seconds >= 3600 && seconds % 3600 === 0) return t("{n} h", { n: seconds / 3600 });
    if (seconds >= 60 && seconds % 60 === 0) return t("{n} min", { n: seconds / 60 });
    return t("{n} s", { n: seconds });
  }
  /// A characteristic's name in the page's language, as the rows under All controls give it ("On" is Power here).
  // A scene or an automation names a control as its owner would, not as HomeKit's definitions do.
  const friendlyControls = {
    On: t("Power"), Active: t("Power"),
    "Target Heater-Cooler State": t("Mode"), "Target Heating Cooling State": t("Mode"), "Target Air Purifier State": t("Mode"),
    "Rotation Speed": t("Fan speed"), "Swing Mode": t("Swing"), "Target Fan State": t("Fan mode"), "Rotation Direction": t("Direction"),
    "Cooling Threshold Temperature": t("Cool to"), "Heating Threshold Temperature": t("Heat to"), "Target Temperature": t("Target temperature"),
    "Target Position": t("Position"), "Lock Physical Controls": t("Child lock"),
  };
  // A control renamed Power reads Off and On, not HomeKit's Inactive and Active.
  const friendlyValues = { Active: [t("Off"), t("On")] };
  const valueLabel = (type, value) => friendlyValues[type]?.[Number(value)] ?? app.labelFor(type, value);
  const characteristicName = (type) => friendlyControls[type]
    ?? (window.HomeswiftWidgets?.characteristicName && type ? HomeswiftWidgets.characteristicName(type) : type);
  /// A trigger's value as the controls word it: Motion, Unsecured, On rather than true or 0.
  const worded = (trigger) => friendlyValues[trigger.characteristic] ? valueLabel(trigger.characteristic, trigger.value) : window.HomeswiftWidgets?.valueText ? HomeswiftWidgets.valueText({ type: trigger.characteristic, value: trigger.value }) : String(trigger.value);
  function describeTrigger(trigger, names) {
    const text = (() => {
      switch (trigger.type) {
        case "time": return t("At {time} {days}", { time: trigger.at, days: describeDays(trigger.days) });
        case "sun": return describeSun(trigger.event, trigger.offsetMinutes, describeDays(trigger.days));
        case "cron": return t("Cron {expression}", { expression: trigger.cron });
        case "characteristic": {
          const vars = { who: names.get(trigger.id) || trigger.id, characteristic: characteristicName(trigger.characteristic) };
          if (trigger.operator === "changes") return t("When {who} {characteristic} changes", vars);
          const comparison = operators.find(([o]) => o === trigger.operator)?.[1] ?? trigger.operator;
          return t("When {who} {characteristic} {comparison} {value}", { ...vars, comparison, value: worded(trigger) });
        }
        case "stays": {
          const comparison = operators.find(([o]) => o === trigger.operator)?.[1] ?? trigger.operator;
          return t("When {who} {characteristic} {comparison} {value} for {duration}", { who: names.get(trigger.id) || trigger.id, characteristic: characteristicName(trigger.characteristic),
            comparison, value: worded(trigger), duration: describeSeconds(trigger.forSeconds) });
        }
        case "threshold": {
          const vars = { who: names.get(trigger.id) || trigger.id, characteristic: characteristicName(trigger.characteristic), value: String(trigger.value) };
          return trigger.direction === "below" ? t("When {who} {characteristic} falls below {value}", vars) : t("When {who} {characteristic} rises above {value}", vars);
        }
        case "press": {
          const vars = { who: names.get(trigger.id) || trigger.id, button: trigger.service || t("its button") };
          return trigger.press === "double" ? t("When {button} of {who} is double-pressed", vars)
            : trigger.press === "long" ? t("When {button} of {who} is held", vars) : t("When {button} of {who} is pressed", vars);
        }
        case "presence": {
          if (trigger.id === anyoneHome) return trigger.arriving ? t("When the first Person comes home") : t("When the last Person leaves");
          const vars = { who: names.get(trigger.id) || trigger.id };
          return trigger.arriving ? t("When {who} comes home", vars) : t("When {who} leaves", vars);
        }
        default: return trigger.type;
      }
    })();
    return trigger.enabled === false ? t("{trigger} (off)", { trigger: text }) : text;
  }

  /// The Scenes and Automations pages, as tabs.
  const scenesTabs = (current) => HomeswiftCommon.subnav(t("Scenes and automations"), "", [["automations", t("Automations"), "workflow"], ["scenes", t("Scenes"), "play"], ["remotes", t("Remotes"), "remote"]], current);
  /// What a scene of Homeswift's is, in a line: its room, the Home app, its animation.
  function sceneSummary(scene) {
    return [scene.room, scene.homeKit ? t("In the Home app") : null,
      scene.animation ? t("Animated: {style}", { style: scene.animation.effect ? effectStyleNames[scene.animation.effect.style] || scene.animation.effect.style : t("Timed sequence") }) : null].filter(Boolean).join(" · ");
  }
  /// Its last run, or why its last automatic run was skipped when that came after.
  function sceneLastRun(scene) {
    if (scene.lastSkipped && (!scene.lastRun || scene.lastSkipped.at > scene.lastRun.at)) {
      return t("Skipped {date}: {reason}", { date: dateTimeFormat.format(new Date(scene.lastSkipped.at)), reason: HomeswiftI18n.message(scene.lastSkipped.reason) });
    }
    if (!scene.lastRun) return t("Never run");
    const vars = { date: dateTimeFormat.format(new Date(scene.lastRun.at)), trigger: triggerWords(scene.lastRun.trigger) };
    return scene.lastRun.ok ? t("Last run {date} ({trigger})", vars) : t("Last run {date} ({trigger}), with errors", vars);
  }
  /// What ran it, in words: the record keeps the trigger's kind (`manual`, `characteristic`…), which nobody reads.
  function triggerWords(kind) {
    return ({ manual: t("by hand"), homeKit: t("from the Home app"), automation: t("by an automation"), time: t("at its time"),
      sun: t("at sunrise or sunset"), cron: t("on its schedule"), characteristic: t("when an accessory changed"),
      stays: t("when an accessory stayed that way"), threshold: t("when a value crossed its limit"), presence: t("when someone came or left"),
      press: t("at a button press") })[kind] ?? kind;
  }
  /// What a trigger shows as: a clock for a time or a cron, the sun, a sensor for an accessory's value.
  const triggerIcons = { time: "history", cron: "history", sun: "sun", characteristic: "sensor", stays: "sensor", threshold: "sensor", presence: "user", press: "switch" };
  /// Anyone Home's accessory (Presence): a `presence` trigger on it fires at the first arrival or the last departure.
  const anyoneHome = "Presence:anyone";

  /// A scene's details in a sheet, from its tile's menu: what it is, each action, its locks and doors, its last run,
  /// and Edit.
  function sceneDetailsSheet(scene, names) {
    const id = `scene-details-${++sheetSequence}`;
    const actions = scene.actions.map((action) => action.recall ? el("div", { class: "control" },
      el("span", { text: action.missing ? t("{name} (gone)", { name: action.name || action.recall }) : action.name || action.recall }),
      el("span", { class: "value", text: t("Hub scene") })) : el("div", { class: "control" },
      el("span", { text: action.missing ? t("{name} (gone)", { name: action.name || action.id }) : action.name || action.id }),
      el("span", { class: "value", text: `${characteristicName(action.characteristic)} → ${typeof action.value === "boolean" && !app.enumLabels[action.characteristic] ? (action.value ? t("On") : t("Off")) : valueLabel(action.characteristic, action.value)}` })));
    app.openSheet((done) => el("div", { class: "account-form scene-details" },
      el("h2", { id, text: scene.name }),
      el("p", { class: "muted", text: sceneSummary(scene, names) }),
      el("div", { class: "controls" }, actions),
      scene.security ? el("p", { class: "muted note", text: t("It changes a lock, a door or an alarm: the page asks before running it, and automations leave those actions out.") }) : null,
      el("p", { class: "muted scene-last-run", text: sceneLastRun(scene) }),
      el("div", { class: "actions" }, el("button", { type: "button", actionIcon: "close", text: t("Close"), onclick: () => done() }),
        el("a", { class: "button primary", href: `/scenes/${encodeURIComponent(scene.id)}`, actionIcon: "edit", text: t("Edit"), onclick: () => done() }))), id);
  }

  /// A scene of Homeswift's as a picture tile, as the hubs' scenes are: a tap runs it; marks for the Home app, what
  /// starts it and a lock it changes; Stop while it can; its ⋯ for Details, Edit, its picture and Delete.
  function ownSceneTile(scene, names) {
    const marks = [
      scene.homeKit ? ["house", t("In the Home app")] : null,
      scene.security ? ["lock", t("It changes a lock, a door or an alarm")] : null,
    ].filter(Boolean);
    let button;
    const menu = menuButton(t("Actions for {name}", { name: scene.name }), () => [
      { label: t("Details…"), icon: "logs", onSelect: () => sceneDetailsSheet(scene, names) },
      { label: t("Edit"), icon: "edit", href: `/scenes/${encodeURIComponent(scene.id)}` },
      ...pictureMenu(scene, button),
      { label: t("Delete"), icon: "trash", danger: true, onSelect: async () => {
        if (!(await HomeswiftAdmin.confirmAction({ title: t("Delete the scene {name}?", { name: scene.name }), text: t("This removes the scene; automations that apply it skip it. This cannot be undone."), confirmLabel: t("Delete"), confirmIcon: "trash" }))) return;
        try { await app.api(`/api/scenes/${encodeURIComponent(scene.id)}`, { method: "DELETE" }); app.route(); } catch (e) { HomeswiftCommon.showAlert(e.message); }
      } },
    ]);
    const shell = sceneTileShell({ scene, label: scene.name, detail: sceneSummary(scene) || t("Run by hand"), className: "own-scene",
      extra: marks.length ? el("span", { class: "scene-marks" }, marks.map(([glyph, label]) => el("span", { title: label, "aria-label": label, role: "img" }, HomeswiftCommon.icon(glyph)))) : null,
      actions: [stopButton(scene), menu], attributes: { title: t("Run {name}", { name: scene.name }) }, onClick: (pressed) => runFromTile(scene, pressed) });
    button = shell.button;
    return sceneTile(shell.node, [scene], ([fresh]) => ownSceneTile(fresh, names));
  }

  /// Rooms as a row of chips, one pressed: the Scenes page's filter and the templates' room. `all` adds a first chip
  /// for every room (`""`).
  function roomChipGroup(names, current, onPick, { all = null, className = "template-rooms" } = {}) {
    const node = el("div", { class: className, role: "group", "aria-label": t("Room") });
    const press = (name) => { for (const chip of node.children) chip.setAttribute("aria-pressed", String(chip.dataset.room === name)); };
    node.append(...(all ? ["", ...names] : names).map((name) => el("button", { type: "button", class: "template-room", actionIcon: name ? "room" : "house",
      text: name || all, "data-room": name, "aria-pressed": String(name === current), onclick: () => { press(name); onPick(name); } })));
    return { node, press };
  }

  async function scenesView(main) {
    const [data, accessories, homeRooms] = await Promise.all([app.api("/api/scenes"), app.api("/api/accessories"),
      app.api("/api/rooms").then((answer) => answer.rooms.map((room) => room.name)).catch(() => [])]);
    const names = new Map(accessories.map((a) => [a.id, displayName(a)]));
    const own = data.scenes.map((scene) => ({ scene, node: ownSceneTile(scene, names) }));
    const sceneCount = el("span", { class: "pill", text: String(own.length) });
    const hubScenes = hubScenesSection(data.pluginScenes || []);
    // The places to narrow the page to: the rooms of Homeswift's scenes and the hubs' rooms and zones.
    const places = [...new Set([...data.scenes.map((scene) => scene.room).filter(Boolean), ...hubScenes.places])].sort(collator.compare);
    let place = "";
    try { const remembered = localStorage.getItem(scenePlaceKey); if (places.includes(remembered)) place = remembered; } catch {}
    const choosePlace = (name) => {
      place = name;
      try { localStorage.setItem(scenePlaceKey, name); } catch {}
      filter();
    };
    // Many rooms on a wide screen: one picker rather than a row of chips before any scene. The home's rooms first, then
    // the hubs' own names for theirs (zones, a hub's room not in the Home app), labelled as such.
    const picker = places.length > 6 && !HomeswiftCommon.phone.matches;
    const placeChips = picker ? (() => {
      const ours = places.filter((name) => homeRooms.includes(name)), theirs = places.filter((name) => !homeRooms.includes(name));
      const option = (name) => el("option", { value: name, text: name });
      const select = el("select", { class: `popup scene-place-picker ${place ? "chosen" : ""}`, "aria-label": t("Room") }, el("option", { value: "", text: t("All rooms") }),
        ours.length && theirs.length ? [el("optgroup", { label: t("Rooms") }, ours.map(option)), el("optgroup", { label: t("From the hubs") }, theirs.map(option))] : places.map(option));
      select.value = place;
      select.addEventListener("change", () => { select.classList.toggle("chosen", Boolean(select.value)); choosePlace(select.value); });
      return { node: select, press: (name) => { select.value = name; select.classList.toggle("chosen", Boolean(name)); } };
    })() : roomChipGroup(places, place, choosePlace, { all: t("All rooms"), className: "scene-places" });
    const search = el("input", { type: "search", class: "search", placeholder: t("Search scenes"), "aria-label": t("Search scenes") });
    // Back to every scene: the search, the room (remembered, so the page can open narrowed) and the source.
    const clear = HomeswiftCommon.clearFilters([[search, ""], ...(hubScenes.source ? [[hubScenes.source, ""]] : [])], {
      active: () => place !== "", reset: () => { placeChips.press(""); choosePlace(""); }, events: [[placeChips.node, picker ? "change" : "click"]] });
    const ownSection = el("section", { class: "own-scenes" },
      el("div", { class: "section-head" }, el("h2", { text: t("Your scenes") }), sceneCount),
      el("div", { class: "quick-scenes scene-moods" }, own.map(({ node }) => node)));
    const noMatches = el("p", { class: "card empty", hidden: true, text: t("No scene matches.") });
    function filter() {
      const query = HomeswiftCommon.fold(search.value.trim());
      for (const { scene, node } of own) node.hidden = !foldedName(scene).includes(query) || (place && scene.room !== place);
      const ownShown = own.filter(({ node }) => !node.hidden).length;
      sceneCount.textContent = String(ownShown);
      ownSection.hidden = !ownShown;
      const hubShown = hubScenes.filter({ place, query });
      noMatches.hidden = ownShown > 0 || hubShown > 0 || (!query && !place);
    }
    search.addEventListener("input", filter);
    const ideas = templatesSection(accessories);
    const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ideasButton = el("button", { type: "button", actionIcon: "sparkle", text: t("Ideas"), onclick: () => {
      ideas.open = true;
      ideas.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
    } });
    const newScene = () => el("a", { class: "button primary", href: "/scenes/new", actionIcon: "plus", text: t("New scene") });
    // A phone (as the Plugins page): one glass bar above the tab bar, the search, Filters (the rooms in a sheet over the
    // bar, a badge while one is chosen), a round New scene and the Assistant; the row leaves the page's top for it.
    const phone = HomeswiftCommon.phone;
    const roomsSheet = places.length > 1 && !picker ? HomeswiftCommon.filtersToggle(placeChips.node) : null;
    const paintRooms = () => roomsSheet?.count(place ? 1 : 0);
    // A room chosen closes the sheet.
    placeChips.node.addEventListener("click", () => { paintRooms(); setTimeout(() => roomsSheet?.open(false)); });
    const newRound = el("a", { class: "bar-button bar-only accent", href: "/scenes/new", "aria-label": t("New scene"), title: t("New scene") }, HomeswiftCommon.icon("plus"));
    const bar = el("div", { class: "scene-filters phone-bar" }, search, clear, places.length > 1 ? placeChips.node : null,
      roomsSheet?.button, newRound, HomeswiftCommon.assistantButton());
    const tabs = scenesTabs("scenes");
    const anything = own.length || hubScenes.node;
    // With no scene of its own, a short line says what one is for: under the hubs' scenes, which are what there is to
    // run, or alone at the top.
    const empty = own.length ? null : el("div", { class: `card empty scenes-empty${hubScenes.node ? " compact" : ""}` }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("play")),
      el("p", { class: "muted", text: hubScenes.node ? t("None of your own yet: a scene of yours sets several accessories at once, and an automation can apply it at sunset or when a door opens.") : t("No scene yet. A scene sets several accessories at once, such as every light of a room for the evening.") }),
      newScene());
    const sections = hubScenes.node ? [ownSection, noMatches, hubScenes.node, empty] : [empty, ownSection, noMatches];
    app.show(main,
      app.pageHead(t("Scenes"), t("Accessory values set together, by hand, from the Home app or by an automation. Homeswift keeps them; one you choose is also a switch in the Home app."),
        ideasButton, anything ? newScene() : null),
      tabs, ...sections, ideas);
    const placeBar = () => {
      if (!anything) return bar.remove();
      if (phone.matches) main.append(bar);
      else { tabs.after(bar); roomsSheet?.open(false); }
    };
    placeBar();
    phone.addEventListener("change", placeBar, { signal: HomeswiftCommon.viewSignal() });
    hubScenes.source?.addEventListener("change", filter);
    paintRooms();
    filter();
  }

  /// The characteristics of an accessory a scene can set: writable, not HomeKit's plumbing.
  function writable(accessory) {
    return accessory.services.filter((s) => !s.internal).flatMap((service) => service.characteristics
      .filter((c) => c.permissions.includes("pw") && c.permissions.includes("pr") && !c.internal && !["Identify", "Name", "Configured Name"].includes(c.type))
      .map((c) => ({ ...c, service: service.subtype || service.type, serviceName: service.name || service.type })));
  }
  function readable(accessory) {
    return accessory.services.filter((s) => !s.internal).flatMap((service) => service.characteristics
      .filter((c) => c.permissions.includes("pr") && !c.internal && !c.confidential && !["Identify", "Name", "Configured Name"].includes(c.type))
      .map((c) => ({ ...c, service: service.subtype || service.type, serviceName: service.name || service.type })));
  }

  /// An input for a characteristic's value: a menu for booleans and enumerations, a number within its range,
  /// else text. `.read()` gives the value to save.
  function valueInput(characteristic, value) {
    if (characteristic?.type === "Light color") return colorInput(value);
    if (["Brightness", "Color Temperature", "Hue", "Saturation", "Rotation Speed", "Target Position", "Volume", "Target Temperature", "Heating Threshold Temperature", "Cooling Threshold Temperature"].includes(characteristic?.type)) {
      const temperature = characteristic.type === "Color Temperature";
      const min = characteristic.minValue ?? (temperature ? 140 : 0);
      const max = characteristic.maxValue ?? (temperature ? 500 : characteristic.type === "Hue" ? 360 : 100);
      // The widgets' slider, coloured as the wall's: a white track in kelvin for a colour temperature (mireds run the other
      // way), the hues for a hue, a light's fill for a brightness.
      const W = HomeswiftWidgets;
      const format = new Intl.NumberFormat(HomeswiftI18n.numberLocale, { maximumFractionDigits: 0 });
      const unit = characteristic.unit === "celsius" ? " °C" : characteristic.type === "Hue" ? "°" : characteristic.unit === "percentage" || ["Brightness", "Saturation", "Rotation Speed", "Target Position", "Volume"].includes(characteristic.type) ? " %" : "";
      const kelvin = (mireds) => Math.round(1e6 / mireds / 50) * 50;
      let current = Number(value ?? characteristic.value ?? min);
      const look = temperature ? { min: kelvin(max), max: kelvin(min), step: 50, gradient: W.whiteTrack(kelvin(max), kelvin(min)), format: (k) => `${format.format(k)} K` }
        : { min, max, step: characteristic.minStep || 1, format: (v) => characteristic.unit === "celsius" ? HomeswiftCommon.formatTemperature(v) : `${v}${unit}`,
          gradient: characteristic.type === "Hue" ? W.hueTrack() : characteristic.type === "Saturation" ? W.saturationTrack(30) : undefined,
          fill: characteristic.type === "Brightness" ? W.brightnessFill() : undefined };
      const control = W.level({ label: characteristicName(characteristic.type), showLabel: false, thin: true, ...look },
        (v) => { current = temperature ? Math.round(1e6 / v) : v; });
      control.set(temperature ? kelvin(current) : current);
      const wrap = el("span", { class: "scene-value-slider" }, control.node);
      wrap.read = () => current;
      return wrap;
    }
    const labels = app.enumLabels[characteristic?.type];
    // Eve's weather Condition: one of Open-Meteo's words, as the weather widget names them; a saved word it does not
    // know stays a choice.
    const words = characteristic?.type === "Condition" && characteristic.format === "string" ? window.HomeswiftWidgets?.weatherConditions?.() : null;
    let input;
    if (characteristic?.format === "bool") {
      // Its two values side by side, named as the characteristic names them (On / Off, Motion / No motion): a lone
      // switch did not say which one the trigger waits for.
      let chosen = Boolean(value ?? characteristic.value);
      const named = (state) => { const label = valueLabel(characteristic.type, state); return label === String(state) ? (state ? t("On") : t("Off")) : label; };
      input = el("span", { class: "group value-choice", role: "radiogroup", "aria-label": characteristicName(characteristic.type) });
      const paint = () => input.replaceChildren(...[true, false].map((state) => el("button", { type: "button", role: "radio", class: chosen === state ? "on" : "",
        "aria-checked": String(chosen === state), actionIcon: state ? "check" : "close", text: named(state), onclick: () => { chosen = state; paint(); input.dispatchEvent(new Event("change", { bubbles: true })); } })));
      paint();
      input.read = () => chosen;
    } else if (words) {
      const saved = value ?? characteristic.value;
      const choices = typeof saved === "string" && saved && !words.some(([word]) => word === saved) ? [...words, [saved, saved]] : words;
      input = el("select", {}, choices.map(([word, label]) => el("option", { value: word, text: label })));
      input.value = typeof saved === "string" && saved ? saved : choices[0][0];
      input.read = () => input.value;
    } else if (characteristic && (characteristic.validValues || labels)) {
      const values = characteristic.validValues || labels.map((_, index) => index);
      input = el("select", {}, values.map((v) => el("option", { value: v, text: valueLabel(characteristic.type, v) })));
      input.value = String(value ?? values[0]);
      input.read = () => Number(input.value);
    } else if (characteristic && characteristic.format !== "string") {
      input = el("input", { type: "number", min: characteristic.minValue, max: characteristic.maxValue, step: characteristic.minStep || "any", value: value ?? characteristic.value ?? 0 });
      input.read = () => Number(input.value);
    } else {
      input = el("input", { type: "text", value: value ?? "", maxLength: 256 });
      // An accessory that is gone keeps its value as it was saved.
      input.read = () => !characteristic && input.value === String(value ?? "") && value !== undefined ? value : input.value;
    }
    input.setAttribute("aria-label", t("Value"));
    return input;
  }

  function colorControls(accessory) {
    const chars = writable(accessory);
    return [...chars, ...chars.filter((c) => c.type === "Hue" && chars.some((s) => s.type === "Saturation" && s.service === c.service))
      .map((c) => ({ ...c, type: "Light color", value: { hue: c.value, saturation: chars.find((s) => s.type === "Saturation" && s.service === c.service).value } }))];
  }

  /// A light's colour as the wall's sliders pick one: its hue over the colour wheel's hues, then how much of it, over
  /// white to that hue; a swatch shows the colour. `.read()` gives `{ hue, saturation }`.
  function colorInput(value = {}) {
    const W = HomeswiftWidgets;
    const selected = { hue: Math.round(Number(value.hue || 0)), saturation: Math.round(Number(value.saturation ?? 100)) };
    const swatch = el("span", { class: "scene-color-swatch", "aria-hidden": "true" });
    const paint = () => {
      swatch.style.background = `hsl(${selected.hue} ${selected.saturation}% 60%)`;
      saturation.node.style.setProperty("--track", W.saturationTrack(selected.hue));
    };
    const hue = W.level({ label: t("Hue"), showLabel: false, thin: true, min: 0, max: 360, format: (v) => `${v}°`, gradient: W.hueTrack() },
      (v) => { selected.hue = v; paint(); });
    const saturation = W.level({ label: t("Saturation"), showLabel: false, thin: true, min: 0, max: 100, format: (v) => `${v} %`, gradient: W.saturationTrack(selected.hue) },
      (v) => { selected.saturation = v; paint(); });
    hue.set(selected.hue);
    saturation.set(selected.saturation);
    paint();
    const node = el("span", { class: "scene-color", role: "group", "aria-label": t("Light color") }, swatch, el("span", { class: "scene-color-sliders" }, hue.node, saturation.node));
    node.read = () => ({ ...selected });
    return node;
  }

  /// The kind an accessory is filtered by in a tree's pills, as the wall's groups name them.
  const treeKinds = [["Lightbulb", "Lights"], ["Switch", "Switches"], ["Outlet", "Outlets"], ["Fan", "Fans"], ["Fanv2", "Fans"], ["WindowCovering", "Blinds"]];
  const treeKind = (a) => t(treeKinds.find(([type]) => a.services?.some((s) => s.type === type))?.[1] ?? "Other");

  /// A choice of one accessory or Group as a tree, in a menu like a select's: the rooms as headings, each Group a row
  /// with its members under it (each one a choice too), searchable and filtered by kind. `options` are accessories and
  /// Groups (`isGroup`, with `members`, from `groupChoices`). Behaves as a select for the picker: `value`, `change`.
  function accessoryTree(options, current, label) {
    const byID = new Map(options.map((a) => [a.id, a]));
    const groups = options.filter((a) => a.isGroup);
    const inGroup = new Set(groups.flatMap((g) => g.members.filter((id) => byID.has(id))));
    // Under its room, else its plugin (a home with no rooms yet still reads in sections), else No room: rooms first,
    // then plugins, each A to Z.
    const firstMember = (a) => a.isGroup ? byID.get(a.members.find((id) => byID.has(id))) : a;
    const roomOf = (a) => firstMember(a)?.room ? `1\u0000${firstMember(a).room}` : firstMember(a)?.platformName ? `2\u0000${firstMember(a).platformName}` : null;
    const byName = (a, b) => displayName(a).localeCompare(displayName(b), undefined, { numeric: true });
    const rooms = [...new Set(options.map(roomOf))].sort((a, b) => (a == null) - (b == null) || String(a).localeCompare(String(b)));
    const heading = (key) => key ? key.split("\u0000")[1] : t("No room");
    // In tree order: each room's accessories and Groups by name, a Group's members right after it.
    const rows = rooms.flatMap((room) => options.filter((a) => roomOf(a) === room && !inGroup.has(a.id)).sort(byName).flatMap((a) => a.isGroup
      ? [{ a, room }, ...a.members.map((id) => byID.get(id)).filter(Boolean).sort(byName).map((member) => ({ a: member, room, of: a }))]
      : [{ a, room }]));
    let value = current ?? rows[0]?.a.id ?? "";
    const button = el("button", { type: "button", class: "select-button", "aria-haspopup": "menu", "aria-label": label });
    const draw = () => {
      const chosen = byID.get(value);
      button.textContent = chosen ? displayName(chosen) : value ? t("{name} (gone)", { name: value }) : "";
    };
    const icon = (a) => a.isGroup ? "group" : window.HomeswiftWidgets?.accessoryIcon?.(a) ?? "accessory";
    // `trigger`: what the menu opens from, the button itself or another (a scene's "Add an accessory as it is now…",
    // which shows no choice: `current` null).
    const open = (trigger, keyboard = false) => HomeswiftCommon.menu(trigger, rows.map(({ a, room, of }) => ({
      label: displayName(a), group: heading(room), filter: treeKind(a.isGroup ? byID.get(a.members.find((id) => byID.has(id))) ?? a : a),
      icon: icon(a), nested: Boolean(of), checked: current !== null && a.id === value,
      // A Group is found by its members' names, a member by its Group's.
      search: a.isGroup ? a.members.map((id) => byID.get(id)).filter(Boolean).map(displayName).join(" ") : of ? displayName(of) : undefined,
      onSelect: () => { value = a.id; current = a.id; draw(); button.dispatchEvent(new Event("change")); },
    })), { search: t("Search"), keyboard });
    button.addEventListener("click", (event) => open(button, event.detail === 0));
    button.menuFrom = open;
    Object.defineProperty(button, "value", { get: () => value, set: (id) => { value = id; draw(); } });
    draw();
    return button;
  }

  /// An accessory and one of its characteristics, with a value input after them when `withValue`. Groups among
  /// `accessories` (`isGroup`, from `groupChoices`) are offered too: with `tree`, every choice is in a tree of rooms
  /// (`accessoryTree`), else the Groups are listed apart, after the accessories.
  function characteristicPicker(accessories, pick, { id, service, characteristic, value, withValue = true, list = writable, tree = false }) {
    const options = accessories.filter((a) => list(a).length);
    // Two accessories of one name tell apart by their room (else their model).
    const option = (a) => {
      const twin = options.some((b) => b !== a && displayName(b) === displayName(a));
      const extra = twin ? a.room || a.model : null;
      return el("option", { value: a.id, text: extra ? `${displayName(a)} · ${extra}` : displayName(a) });
    };
    const singles = options.filter((a) => !a.isGroup), groups = options.filter((a) => a.isGroup);
    const label = groups.length ? t("Accessory or group") : t("Accessory");
    const accessory = tree ? accessoryTree([...singles, ...groups.map((g) => ({ ...g, members: g.members.filter((m) => singles.some((a) => a.id === m)) }))], id, label)
      : el("select", { "aria-label": label }, groups.length
        ? [el("optgroup", { label: t("Accessories") }, singles.map(option)), el("optgroup", { label: t("Groups") }, groups.map(option))]
        : singles.map(option));
    const kind = el("select", { "aria-label": t("Characteristic") });
    const holder = el("span", { class: "value-slot" });
    let current = null;
    const fill = (keepType, keepValue) => {
      const found = options.find((a) => a.id === accessory.value);
      const chars = found ? list(found) : [];
      kind.replaceChildren(...chars.map((c, index) => el("option", { value: index, text: chars.filter((x) => x.type === c.type).length > 1 ? `${characteristicName(c.type)} (${c.serviceName})` : characteristicName(c.type) })));
      // An accessory that is gone keeps the characteristic it was saved with.
      if (!chars.length && (keepType ?? characteristic)) kind.append(el("option", { value: 0, text: characteristicName(keepType ?? characteristic) }));
      const index = Math.max(0, chars.findIndex((c) => c.type === keepType && (!service || c.service === service)));
      kind.value = String(index);
      current = chars[index] || null;
      if (withValue) { holder.replaceChildren(pick.value = valueInput(current, keepValue ?? current?.value)); }
    };
    if (id && options.some((a) => a.id === id)) accessory.value = id;
    else if (id && !tree) accessory.prepend(el("option", { value: id, text: t("{name} (gone)", { name: id }), selected: true }));
    fill(characteristic, value);
    accessory.addEventListener("change", () => fill());
    kind.addEventListener("change", () => {
      const found = options.find((a) => a.id === accessory.value);
      current = found ? list(found)[Number(kind.value)] : null;
      if (withValue) holder.replaceChildren(pick.value = valueInput(current, current?.value));
    });
    pick.read = () => {
      const found = options.find((a) => a.id === accessory.value);
      if (!found || !current) return { id: accessory.value, characteristic: characteristic || "", ...(service ? { service } : {}) };
      const several = list(found).filter((c) => c.type === current.type).length > 1;
      return { id: found.id, characteristic: current.type, ...(several ? { service: current.service } : {}) };
    };
    pick.current = () => current;
    return [accessory, kind, holder];
  }

  /// The Groups as a picker offers them beside the accessories: each one with the controls its members share, those
  /// the bridge marks `group` (`HomeswiftCatalog.groupTargets`); a Group whose members share none is left out.
  function groupChoices(groups = [], accessories = []) {
    const byID = new Map(accessories.map((a) => [a.id, a]));
    const controls = (a) => (a.services || []).flatMap((s) => (s.characteristics || []).filter((c) => c.group));
    return groups.map((group) => {
      const members = group.members.map((id) => byID.get(id)).filter(Boolean);
      const shared = members.length ? controls(members[0]).filter((c) => members.every((m) => controls(m).some((x) => x.type === c.type))) : [];
      return { id: group.id, name: group.name, isGroup: true, members: group.members, services: [{ type: "Group", name: group.name, characteristics: shared }] };
    }).filter((group) => group.services[0].characteristics.length);
  }

  const rowShell = (...children) => el("div", { class: "editor-row" }, ...children);
  const removeButton = (row, list) => el("button", { class: "icon-button", type: "button", title: t("Remove"), "aria-label": t("Remove"), onclick: () => { list.delete(row); row.remove(); } }, HomeswiftCommon.icon("trash"));

  function daysPicker(days) {
    const chosen = new Set(days && days.length ? days : [0, 1, 2, 3, 4, 5, 6]);
    const node = el("span", { class: "days", role: "group", "aria-label": t("Days") }, weekdayOrder.map((day) => {
      const name = weekdayNames[day];
      const box = el("input", { type: "checkbox", checked: chosen.has(day), "aria-label": name });
      box.addEventListener("change", () => { if (box.checked) chosen.add(day); else chosen.delete(day); });
      return el("label", { class: "day", title: name }, box, el("span", { text: weekdays[day] }));
    }));
    node.read = () => chosen.size === 7 || chosen.size === 0 ? undefined : [...chosen].sort();
    return node;
  }

  function timeOfDay(value) {
    const sun = ["sunrise", "sunset"].includes(value);
    const kind = el("select", { "aria-label": t("When") }, el("option", { value: "time", text: t("At") }), el("option", { value: "sunrise", text: t("Sunrise") }), el("option", { value: "sunset", text: t("Sunset") }));
    kind.value = sun ? value : "time";
    const time = el("input", { type: "time", value: sun ? "00:00" : value || "18:00", "aria-label": t("Time"), title: HomeswiftCommon.homeTimeTitle() });
    time.classList.toggle("hidden", sun);
    kind.addEventListener("change", () => time.classList.toggle("hidden", kind.value !== "time"));
    const node = el("span", { class: "group-inline" }, kind, time);
    node.read = () => kind.value === "time" ? time.value : kind.value;
    return node;
  }

  /// A Trigger in an Automation's editor: its kind, its fields and On; `remove(row)` makes its delete button.
  /// `.read()` gives what to save.
  function triggerRow(accessories, trigger = { type: "time", at: "18:00" }, remove) {
    const type = el("select", { "aria-label": t("Trigger") },
      el("option", { value: "time", text: t("At a time") }), el("option", { value: "sun", text: t("Sunrise or sunset") }),
      el("option", { value: "characteristic", text: t("When an accessory changes") }), el("option", { value: "stays", text: t("When a value stays for a while") }),
      el("option", { value: "threshold", text: t("When a number crosses a threshold") }),
      // A cron expression is for those who write them: apart, under Advanced, not a peer of At a time.
      el("optgroup", { label: t("Advanced") }, el("option", { value: "cron", text: t("A cron schedule") })));
    const advancedKinds = type.querySelector("optgroup");
    // Presence's Persons and Anyone Home, when the bridge has them (or the trigger names one already).
    const people = accessories.filter((one) => one.platform === "Presence")
      .sort((a, b) => (a.id === anyoneHome) - (b.id === anyoneHome) || displayName(a).localeCompare(displayName(b)));
    if (people.length || trigger.type === "presence") type.insertBefore(el("option", { value: "presence", text: t("When someone comes home or leaves") }), advancedKinds);
    // Accessories with buttons (a remote's, a wall switch's): their Stateless Programmable Switches.
    const isButton = (service) => service.type === "StatelessProgrammableSwitch";
    const withButtons = accessories.filter((one) => one.services?.some(isButton)).sort((a, b) => displayName(a).localeCompare(displayName(b)));
    if (withButtons.length || trigger.type === "press") type.insertBefore(el("option", { value: "press", text: t("When a button is pressed") }), advancedKinds);
    type.value = trigger.type;
    // Whether the trigger counts, in the row's head with its kind: apart from a Value switch in its fields.
    const enabled = el("input", { type: "checkbox", role: "switch", checked: trigger.enabled !== false });
    const body = el("span", { class: "group-inline grow" });
    const row = rowShell(el("div", { class: "trigger-head" }, type,
      el("label", { class: "toggle compact trigger-enabled" }, el("span", { class: "switch" }, enabled, el("span")), el("span", { text: t("Enabled") }))), body);
    const draw = (shown) => {
      if (shown.type === "time") {
        const at = el("input", { type: "time", value: shown.at || "18:00", "aria-label": t("Time"), title: HomeswiftCommon.homeTimeTitle() });
        const days = daysPicker(shown.days);
        body.replaceChildren(at, days);
        row.readBody = () => ({ at: at.value, days: days.read() });
      } else if (shown.type === "sun") {
        const event = el("select", { "aria-label": t("Event") }, el("option", { value: "sunrise", text: t("Sunrise") }), el("option", { value: "sunset", text: t("Sunset") }));
        event.value = shown.event || "sunset";
        const offset = el("input", { type: "number", min: -720, max: 720, step: 1, value: shown.offsetMinutes ?? 0, "aria-label": t("Minutes after (negative: before)"), title: t("Minutes after; negative for before") });
        const days = daysPicker(shown.days);
        body.replaceChildren(event, offset, el("span", { class: "muted", text: "min" }), days);
        row.readBody = () => ({ event: event.value, offsetMinutes: Number(offset.value) || 0, days: days.read() });
      } else if (shown.type === "characteristic") {
        const pick = {};
        const operator = el("select", { "aria-label": t("Condition") }, el("option", { value: "changes", text: t("changes") }), operators.map(([value, text]) => el("option", { value, text })));
        operator.value = shown.operator || "changes";
        const [accessory, kind, holder] = characteristicPicker(accessories, pick, { id: shown.id, characteristic: shown.characteristic, value: shown.value, list: readable, tree: true });
        holder.classList.toggle("hidden", operator.value === "changes");
        operator.addEventListener("change", () => holder.classList.toggle("hidden", operator.value === "changes"));
        body.replaceChildren(field(t("Accessory"), accessory), field(t("Control"), kind), field(t("Comparison"), operator), field(t("Value"), holder));
        row.readBody = () => ({ ...pick.read(), operator: operator.value, ...(operator.value === "changes" ? {} : { value: pick.value.read() }) });
      } else if (shown.type === "stays") {
        const pick = {};
        const operator = el("select", { "aria-label": t("Comparison") }, operators.map(([value, text]) => el("option", { value, text })));
        operator.value = shown.operator || "eq";
        const [accessory, kind, holder] = characteristicPicker(accessories, pick, { id: shown.id, characteristic: shown.characteristic, value: shown.value, list: readable, tree: true });
        // The duration in the unit it was saved in: 90 seconds stays 90 seconds.
        const seconds = shown.forSeconds ?? 300;
        const size = seconds % 3600 === 0 ? 3600 : seconds % 60 === 0 ? 60 : 1;
        const amount = el("input", { type: "number", min: 1, max: 86400, step: 1, value: seconds / size, "aria-label": t("For") });
        const unit = el("select", { "aria-label": t("Unit") }, el("option", { value: 1, text: t("seconds") }), el("option", { value: 60, text: t("minutes") }), el("option", { value: 3600, text: t("hours") }));
        unit.value = String(size);
        body.replaceChildren(field(t("Accessory"), accessory), field(t("Control"), kind), field(t("Comparison"), operator), field(t("Value"), holder), field(t("For"), amount), field(t("Unit"), unit));
        row.readBody = () => ({ ...pick.read(), operator: operator.value, value: pick.value.read(), forSeconds: Math.min(86400, Math.max(1, Math.round(Number(amount.value) || 1)) * Number(unit.value)) });
      } else if (shown.type === "threshold") {
        const pick = {};
        const numeric = (accessory) => readable(accessory).filter((c) => ["float", "int", "uint8", "uint16", "uint32", "uint64"].includes(c.format) && !c.validValues);
        const direction = el("select", { "aria-label": t("Direction") }, el("option", { value: "above", text: t("rises above") }), el("option", { value: "below", text: t("falls below") }));
        direction.value = shown.direction || "above";
        const [accessory, kind] = characteristicPicker(accessories, pick, { id: shown.id, characteristic: shown.characteristic, withValue: false, list: numeric, tree: true });
        const value = el("input", { type: "number", step: "any", value: shown.value ?? 0, "aria-label": t("Value") });
        body.replaceChildren(field(t("Accessory"), accessory), field(t("Control"), kind), field(t("Direction"), direction), field(t("Value"), value));
        row.readBody = () => ({ ...pick.read(), direction: direction.value, value: Number(value.value) });
      } else if (shown.type === "press") {
        const accessory = el("select", { "aria-label": t("Accessory") }, withButtons.map((one) => el("option", { value: one.id, text: displayName(one) })));
        if (shown.id && !withButtons.some((one) => one.id === shown.id)) accessory.append(el("option", { value: shown.id, text: shown.id }));
        accessory.value = shown.id ?? withButtons[0]?.id ?? "";
        const button = el("select", { "aria-label": t("Button") });
        // Its buttons by the name their plugin gives them ("Channel 1 button"), which the trigger keeps.
        const buttons = () => {
          const services = (withButtons.find((one) => one.id === accessory.value)?.services ?? []).filter(isButton);
          button.replaceChildren(...services.map((s) => el("option", { value: s.name || s.subtype, text: s.name || s.subtype })));
          if (shown.service && ![...button.options].some((o) => o.value === shown.service)) button.append(el("option", { value: shown.service, text: shown.service }));
        };
        buttons();
        if (shown.service) button.value = shown.service;
        accessory.addEventListener("change", buttons);
        const press = el("select", { "aria-label": t("Press") }, el("option", { value: "single", text: t("Single press") }),
          el("option", { value: "double", text: t("Double press") }), el("option", { value: "long", text: t("Long press") }));
        press.value = shown.press || "single";
        body.replaceChildren(field(t("Accessory"), accessory), field(t("Button"), button), field(t("Press"), press));
        row.readBody = () => ({ id: accessory.value, service: button.value || undefined, press: press.value });
      } else if (shown.type === "presence") {
        const who = el("select", { "aria-label": t("Who") }, people.map((one) => el("option", { value: one.id, text: one.id === anyoneHome ? t("Anyone") : displayName(one) })));
        if (shown.id && !people.some((one) => one.id === shown.id)) who.append(el("option", { value: shown.id, text: shown.id }));
        who.value = shown.id ?? people.find((one) => one.id !== anyoneHome)?.id ?? people[0]?.id ?? "";
        const event = el("select", { "aria-label": t("Event") });
        // Anyone Home's words: the first to come home, the last to leave.
        const words = () => event.replaceChildren(
          el("option", { value: "true", text: who.value === anyoneHome ? t("The first comes home") : t("Comes home") }),
          el("option", { value: "false", text: who.value === anyoneHome ? t("The last leaves") : t("Leaves") }));
        words();
        event.value = String(shown.arriving ?? true);
        who.addEventListener("change", () => { const was = event.value; words(); event.value = was; });
        body.replaceChildren(field(t("Who"), who), field(t("Event"), event));
        row.readBody = () => ({ id: who.value, arriving: event.value === "true" });
      } else {
        const cron = el("input", { type: "text", value: shown.cron || "0 7 * * 1-5", placeholder: "0 7 * * 1-5", "aria-label": t("Cron expression"), class: "mono" });
        body.replaceChildren(cron);
        row.readBody = () => ({ cron: cron.value });
      }
    };
    draw(trigger);
    type.addEventListener("change", () => draw({ type: type.value }));
    row.read = () => ({ type: type.value, ...(enabled.checked ? {} : { enabled: false }), ...row.readBody() });
    row.append(remove(row, t("Delete trigger")));
    return row;
  }
  /// A Condition in an Automation's editor: a time window, or an accessory's value. `.read()` gives what to save.
  function conditionRow(accessories, condition = { type: "time", after: "sunset", before: "23:00" }, remove) {
    const type = el("select", { "aria-label": t("Condition") }, el("option", { value: "time", text: t("Between") }), el("option", { value: "characteristic", text: t("Only if") }));
    type.value = condition.type;
    const body = el("span", { class: "group-inline grow" });
    const row = rowShell(field(t("Condition"), type), body);
    body.classList.add("scene-condition-fields");
    const draw = (c) => {
      if (c.type === "time") {
        const after = timeOfDay(c.after || "sunset"), before = timeOfDay(c.before || "23:00");
        body.replaceChildren(
          el("div", { class: "condition-time-point", role: "group", "aria-label": t("Start time") }, el("span", { class: "field-title", text: t("Start time") }), after),
          el("div", { class: "condition-time-point", role: "group", "aria-label": t("End time") }, el("span", { class: "field-title", text: t("End time") }), before));
        row.readBody = () => ({ after: after.read(), before: before.read() });
      } else {
        const pick = {};
        const operator = el("select", { "aria-label": t("Comparison") }, operators.map(([value, text]) => el("option", { value, text })));
        operator.value = c.operator || "eq";
        const [accessory, kind, holder] = characteristicPicker(accessories, pick, { id: c.id, characteristic: c.characteristic, value: c.value, list: readable, tree: true });
        body.replaceChildren(field(t("Accessory"), accessory), field(t("Control"), kind), field(t("Comparison"), operator), field(t("Value"), holder));
        row.readBody = () => ({ ...pick.read(), operator: operator.value, value: pick.value.read() });
      }
    };
    draw(condition);
    type.addEventListener("change", () => draw({ type: type.value }));
    row.read = () => ({ type: type.value, ...row.readBody() });
    row.append(remove(row, t("Delete condition")));
    return row;
  }

  async function sceneEditor(main, id) {
    const isNew = id === "new";
    const [data, accessories] = await Promise.all([app.api("/api/scenes"), app.api("/api/accessories")]);
    const scene = isNew ? { name: "", actions: [] } : data.scenes.find((s) => s.id === id);
    if (!scene) { app.show(main, el("p", { class: "error", text: t("No such scene.") })); return; }
    const choices = accessories.filter((a) => !a.hidden || scene.actions.some((x) => x.id === a.id));

    const name = el("input", { type: "text", value: scene.name, maxLength: 64, required: true, placeholder: t("Evening") });
    const homeKit = el("input", { type: "checkbox", checked: Boolean(scene.homeKit) });
    // The settings pages' toggle: a switch, then its title over its help.
    const homeKitRow = el("label", { class: "toggle" }, el("span", { class: "switch" }, homeKit, el("span")), el("span", {},
      el("span", { class: "field-title", text: t("A switch in the Home app") }),
      el("p", { class: "help", text: t("On the Homeswift Scenes accessory: turning it on runs the scene (without its locks, doors and alarms), turning it off puts the lights back.") })));
    let artworkId = scene.artworkId || null;
    const themes = await loadArtworkThemes();
    const artworkPreview = el("div", { class: "artwork-preview" }, artworkImage(artworkId));
    const artworkButtons = [];
    const selectArtwork = (id) => {
      artworkId = id;
      artworkPreview.replaceChildren(...[artworkImage(id)].filter(Boolean));
      for (const [value, button] of artworkButtons) button.setAttribute("aria-pressed", String(value === id));
    };
    const makeArtworkButton = (item) => {
      const button = el("button", { type: "button", class: "scene pictured artwork-choice", "aria-pressed": String(item.id === artworkId), onclick: () => selectArtwork(item.id) },
        artworkImage(item.id), el("span", { class: "name", text: item.name }));
      artworkButtons.push([item.id, button]); return button;
    };
    const clearArtwork = el("button", { type: "button", actionIcon: "close", text: t("No image"), onclick: () => selectArtwork(null) });
    // Folded, its summary showing the image chosen: the gallery of 140 opened before the actions, and was most of
    // the editor.
    const artworkPicker = el("details", { class: "artwork-picker" },
      el("summary", {}, artworkPreview, el("span", { class: "field-title", text: t("Scene image") }), HomeswiftCommon.icon("down")), clearArtwork,
      themedArtwork(data.artworks || [], themes, makeArtworkButton));
    const actions = new Set();
    const actionList = el("div", { class: "editor-list" });

    // A labelled remove button for an action.
    const deleteButton = (row, list, label) => {
      const remove = removeButton(row, list);
      remove.className = "danger scene-condition-remove";
      remove.append(el("span", { text: label }));
      remove.title = label;
      remove.setAttribute("aria-label", label);
      return remove;
    };
    const hubScenes = data.pluginScenes || [];
    /// A hub's scene to recall: its name and source, not editable; removed and added again to change it.
    const addRecall = (id) => {
      const known = hubScenes.find((scene) => scene.id === id);
      const action = scene.actions.find((a) => a.recall === id);
      const name = known?.name || action?.name || id;
      const fields = rowShell(el("p", { class: "muted", text: known ? t("Recalled on {source}.", { source: known.source.name }) : t("This hub's scene is gone: the run skips it.") }));
      const summary = el("summary", { class: "scene-action-summary" }, HomeswiftCommon.icon("play"),
        el("span", {}, el("strong", { text: name }), el("small", { text: t("Hub scene") })), HomeswiftCommon.icon("down"));
      const row = el("details", { class: "scene-action" }, summary, fields);
      row.read = () => [{ recall: id }];
      fields.append(deleteButton(row, actions, t("Delete action")));
      actions.add(row);
      actionList.append(row);
    };
    const recallPicker = hubScenes.length ? (() => {
      const select = el("select", { "aria-label": t("Hub scene") }, el("option", { value: "", text: t("Add a hub scene…") }),
        hubScenes.map((hub) => el("option", { value: hub.id, text: `${hub.name} · ${hub.source.name}` })));
      select.addEventListener("change", () => { if (select.value) addRecall(select.value); select.value = ""; });
      return select;
    })() : null;
    const addAction = (action = {}) => {
      if (action.recall) return addRecall(action.recall);
      const pick = {};
      // A searchable tree of rooms (else plugins): a list of 140 accessories in one select was no way to find a light.
      const [accessory, control, value] = characteristicPicker(choices, pick, { id: action.id, service: action.service, characteristic: action.characteristic, value: action.value, list: colorControls, tree: true });
      control.setAttribute("aria-label", t("Control"));
      const fields = rowShell(field(t("Accessory"), accessory), field(t("Control"), control), field(t("Value"), value));
      const summary = el("summary", { class: "scene-action-summary" });
      const row = el("details", { class: "scene-action", open: !action.id || actions.size === 0 }, summary, fields);
      const describe = () => summary.replaceChildren(
        HomeswiftCommon.icon("sliders"),
        el("span", {}, el("strong", { text: accessory.textContent || action.id || "" }),
          el("small", { text: control.selectedOptions[0]?.textContent || action.characteristic || "" })),
        HomeswiftCommon.icon("down"));
      fields.addEventListener("change", describe);
      // The tree's choice is made in a menu outside the form: its change does not bubble, so it is passed on.
      accessory.addEventListener("change", () => { describe(); row.dispatchEvent(new Event("change", { bubbles: true })); });
      describe();
      row.read = () => {
        const target = pick.read(), value = pick.value.read();
        return target.characteristic === "Light color"
          ? [{ ...target, service: pick.current().service, characteristic: "Hue", value: value.hue }, { ...target, service: pick.current().service, characteristic: "Saturation", value: value.saturation }]
          : [{ ...target, value }];
      };
      fields.append(deleteButton(row, actions, t("Delete action")));
      actions.add(row);
      actionList.append(row);
    };
    const paired = new Set();
    scene.actions.forEach((action, index) => {
      if (paired.has(index)) return;
      const other = scene.actions.findIndex((a, j) => j > index && a.id === action.id && a.service === action.service && a.characteristic === (action.characteristic === "Hue" ? "Saturation" : "Hue"));
      if (["Hue", "Saturation"].includes(action.characteristic) && other === index + 1 && scene.actions.filter((a) => a.id === action.id && a.service === action.service && ["Hue", "Saturation"].includes(a.characteristic)).length === 2 && choices.some((a) => a.id === action.id && colorControls(a).some((c) => c.type === "Light color" && (!action.service || c.service === action.service)))) {
        paired.add(other);
        addAction({ ...action, characteristic: "Light color", value: { hue: action.characteristic === "Hue" ? action.value : scene.actions[other].value, saturation: action.characteristic === "Saturation" ? action.value : scene.actions[other].value } });
      } else addAction(action);
    });
    // A new scene starts empty: an action filled in for it (the first accessory's first control) was saved with a name
    // alone, and switched something off. What it has none of says how to start.
    const emptyActions = el("p", { class: "muted scene-actions-empty", text: t("No action yet. Add one, or add an accessory as it is now: its lights, levels and modes become the scene's.") });
    const paintEmpty = () => { emptyActions.hidden = actions.size > 0; };
    new MutationObserver(paintEmpty).observe(actionList, { childList: true });
    paintEmpty();

    // A whole accessory's current state at once, as save_scene captures it: picked in the same searchable tree.
    const captureChoices = choices.filter((a) => writable(a).length);
    const capture = el("button", { type: "button", actionIcon: "download", "aria-haspopup": "menu", text: t("Add an accessory as it is now…"), hidden: !captureChoices.length });
    capture.addEventListener("click", (event) => {
      const tree = accessoryTree(captureChoices, null, t("Add the current state of an accessory"));
      // The tree's own menu, opened from this button: its choice adds the accessory's state.
      tree.addEventListener("change", () => {
        const accessory = choices.find((a) => a.id === tree.value);
        if (!accessory) return;
        for (const c of writable(accessory)) if (!c.security && c.value !== null && c.value !== undefined) addAction({ id: accessory.id, characteristic: c.type, value: c.value });
        capture.closest("form")?.dispatchEvent(new Event("change"));
      });
      tree.menuFrom(capture, event.detail === 0);
    });

    const canvas = el("div", { class: "scene-flow-canvas" });
    const viewport = el("div", { class: "scene-flow-viewport", tabIndex: 0, "aria-label": t("Workflow canvas") }, canvas);
    const inspector = el("aside", { class: "scene-flow-inspector", hidden: true, "aria-label": t("Edit step") });
    const navigation = el("nav", { class: "scene-flow-navigation", "aria-label": t("Steps") });
    const stepEntries = [];
    let selectedStep = null;
    const closeEditor = () => {
      inspector.hidden = true;
      flow.classList.remove("editing");
      for (const step of stepEntries) { step.node.setAttribute("aria-expanded", "false"); step.nav.classList.remove("on"); step.nav.setAttribute("aria-pressed", "false"); }
      selectedStep?.node.focus({ preventScroll: true });
    };
    inspector.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.stopPropagation(); closeEditor(); } });
    const openStep = (step) => {
      selectedStep = step;
      for (const entry of stepEntries) { entry.panel.hidden = entry !== step; entry.node.setAttribute("aria-expanded", String(entry === step)); entry.nav.classList.toggle("on", entry === step); entry.nav.setAttribute("aria-pressed", String(entry === step)); }
      inspector.hidden = false;
      flow.classList.add("editing");
      step.panel.querySelector("button").focus({ preventScroll: true });
    };
    canvas.append(el("div", { class: "scene-flow-terminal" }, HomeswiftCommon.icon("play"), el("span", { text: t("Start") })));
    // The animation: an effect (each brand's own where its lights have it, Homeswift's elsewhere) on chosen lights,
    // after the actions. A timed sequence (from a template) is kept as it is.
    const animationRows = new Set();
    const animation = (() => {
      const current = scene.animation, effect = current?.effect || {};
      const style = el("select", { "aria-label": t("Animation") }, el("option", { value: "", text: t("No animation") }),
        current?.steps ? el("option", { value: "sequence", text: t("Timed sequence") }) : null,
        Object.entries(effectStyleNames).map(([value, label]) => el("option", { value, text: label })));
      style.value = current?.steps ? "sequence" : effect.style || "";
      // The wall's sliders: `.value` what they were set to, as the inputs they replace.
      const slider = (label, min, max, start, fill) => {
        const control = HomeswiftWidgets.level({ label, showLabel: false, thin: true, min, max, format: (v) => `${v} %`, fill }, (v) => { control.node.value = v; });
        control.set(start);
        control.node.value = start;
        return control.node;
      };
      const speed = slider(t("Speed"), 0, 100, Math.round((effect.speed ?? 0.5) * 100));
      const brightness = slider(t("Brightness"), 1, 100, effect.brightness ?? 80, HomeswiftWidgets.brightnessFill());
      const minutes = el("input", { type: "number", min: 1, max: 60, value: Math.round((effect.durationSeconds ?? 900) / 60) });
      const tint = el("input", { type: "checkbox", checked: !!effect.colors?.length });
      const first = colorInput(effect.colors?.[0] || { hue: 30, saturation: 100 }), second = colorInput(effect.colors?.[1] || { hue: 280, saturation: 80 });
      const lights = choices.filter((a) => a.services.some((s) => s.type === "Lightbulb")).map((a) => {
        const input = el("input", { type: "checkbox", value: a.id, checked: !!current?.lights?.includes(a.id) });
        return { input, node: el("label", { class: "toggle compact" }, input, el("span", { text: displayName(a) })) };
      });
      const speedField = field(t("Speed"), speed), brightnessField = field(t("Brightness"), brightness), minutesField = field(t("Minutes"), minutes);
      const tintField = el("label", { class: "toggle compact" }, tint, el("span", { text: t("Its own colour") }));
      const colours = el("div", { class: "animation-colours" }, first, second);
      const settings = el("div", { class: "animation-settings" }, speedField, brightnessField, minutesField, tintField, colours,
        el("div", { class: "field-title", text: t("Lights") }), lights.length ? el("div", { class: "animation-lights" }, lights.map(({ node }) => node)) : el("p", { class: "muted", text: t("No light to animate.") }));
      const sync = () => {
        const value = style.value, timed = value === "sunrise" || value === "sunset", palette = value === "palette";
        const effect = value && value !== "sequence" && value !== "music";
        settings.hidden = !value;
        speedField.hidden = !effect || timed;
        brightnessField.hidden = !effect;
        minutesField.hidden = !timed;
        tintField.hidden = !effect || timed || palette;
        colours.hidden = !(palette || (tint.checked && !tintField.hidden));
        second.hidden = !palette;
        animationRows.clear();
        if (value) animationRows.add(style);
      };
      style.addEventListener("change", sync); tint.addEventListener("change", sync);
      sync();
      const read = () => {
        const value = style.value;
        // Lights the page cannot list now (a paused plugin's) stay in the animation.
        const unlisted = (current?.lights || []).filter((id) => !lights.some(({ input }) => input.value === id));
        const chosen = [...lights.filter(({ input }) => input.checked).map(({ input }) => input.value), ...unlisted];
        if (!value) return null;
        if (value === "sequence") return { ...current, lights: chosen };
        const result = { style: value };
        if (!speedField.hidden) result.speed = Number(speed.value) / 100;
        if (!brightnessField.hidden) result.brightness = Number(brightness.value);
        if (!minutesField.hidden) result.durationSeconds = Number(minutes.value) * 60;
        if (!colours.hidden) result.colors = value === "palette" ? [first.read(), second.read()] : [first.read()];
        return { lights: chosen, effect: result };
      };
      return { content: el("div", {}, field(t("Animation"), style), settings), read };
    })();
    // A scene of values reads as a list: the actions, then an optional animation, folded. The workflow canvas (Start,
    // Actions, Animation, Finish) is for a scene that has an animation, where the order of the steps is the point.
    const useFlow = Boolean(scene.animation);
    const linear = el("div", { class: "scene-steps" });
    const node = (title, glyph, tone, description, rows, content, { optional = false } = {}) => {
      if (!useFlow) {
        const head = [HomeswiftCommon.icon(glyph), el("h2", { text: title })];
        linear.append(optional
          ? el("details", { class: "scene-step optional" }, el("summary", {}, ...head, el("span", { class: "muted", text: t("Optional") }), HomeswiftCommon.icon("down")),
            el("p", { class: "muted", text: description }), content)
          : el("section", { class: "scene-step" }, el("div", { class: "scene-step-head" }, ...head), el("p", { class: "muted", text: description }), content));
        return;
      }
      const count = el("span", { class: "scene-flow-count", text: String(rows.size) });
      const summary = el("span", { class: "scene-flow-summary" });
      const card = el("button", { type: "button", class: `scene-flow-step ${tone}`, "aria-expanded": "false", onclick: () => openStep(entry) },
        el("span", { class: "scene-flow-step-icon", "aria-hidden": "true" }, HomeswiftCommon.icon(glyph)),
        el("span", { class: "scene-flow-step-label" }, el("strong", { text: title }), summary), HomeswiftCommon.icon("edit"));
      const nav = el("button", { type: "button", class: "scene-flow-nav", actionIcon: glyph, "aria-pressed": "false", onclick: () => openStep(entry) }, el("span", { text: title }), count);
      const panel = el("section", { class: "scene-flow-panel", hidden: true },
        el("div", { class: "scene-flow-inspector-head" }, HomeswiftCommon.icon(glyph), el("h3", { text: title }),
          el("button", { type: "button", actionIcon: "close", "aria-label": t("Close editor"), onclick: closeEditor })),
        el("div", { class: "scene-flow-body" }, el("p", { class: "muted", text: description }), content));
      const entry = { node: card, nav, panel };
      const update = () => { count.textContent = String(rows.size); summary.textContent = t("{count} configured", { count: rows.size }); };
      update();
      const observer = new MutationObserver(update);
      // Observe the editor's rows; adding or deleting one updates its compact canvas summary.
      observer.observe(panel.querySelector(".scene-flow-body"), { childList: true, subtree: true });
      entry.disconnect = () => observer.disconnect();
      stepEntries.push(entry); navigation.append(nav); inspector.append(panel);
      canvas.append(el("div", { class: "scene-flow-connector", "aria-hidden": "true" }, HomeswiftCommon.icon("down")), card);
    };
    node(t("Actions"), "bulb", "action", t("The values to set, in this order."), actions,
      [emptyActions, actionList, el("div", { class: "scene-action-adders" }, el("button", { actionIcon: "plus", type: "button", text: t("Add an action"), onclick: () => addAction() }), capture, recallPicker)]);
    node(t("Animation"), "sparkle", "action", t("Plays on the chosen lights after the actions: each brand's own effect where its lights have it (Hue, Govee, IKEA, Ambilight), Homeswift's elsewhere. Stopping the scene puts the lights back."), animationRows,
      animation.content, { optional: true });
    canvas.append(el("div", { class: "scene-flow-connector", "aria-hidden": "true" }, HomeswiftCommon.icon("down")),
      el("div", { class: "scene-flow-terminal finish" }, HomeswiftCommon.icon("check"), el("span", { text: t("Finish") })));
    let zoom = 1;
    const zoomLabel = el("span", { class: "scene-flow-zoom", text: "100%" });
    const changeZoom = (value) => { zoom = Math.max(.6, Math.min(1.5, value)); canvas.style.zoom = zoom; zoomLabel.textContent = `${Math.round(zoom * 100)}%`; };
    const flow = el("div", { class: "scene-flow" }, el("div", { class: "scene-flow-toolbar" },
      el("strong", { class: "scene-flow-title" }, HomeswiftCommon.icon("sliders"), el("span", { text: t("Workflow") })),
      el("button", { type: "button", actionIcon: "minus", "aria-label": t("Zoom out"), onclick: () => changeZoom(zoom - .1) }), zoomLabel,
      el("button", { type: "button", actionIcon: "plus", "aria-label": t("Zoom in"), onclick: () => changeZoom(zoom + .1) }),
      el("button", { type: "button", actionIcon: "history", text: t("Reset view"), onclick: () => { changeZoom(1); viewport.scrollTo({ top: 0, left: 0 }); } })),
      el("div", { class: "scene-flow-workspace" }, el("aside", { class: "scene-flow-sidebar" },
        el("h3", { text: t("Steps") }), navigation, el("p", { class: "muted", text: t("Select a step to edit its settings.") })), viewport, inspector));
    const lifecycle = new MutationObserver(() => { if (!flow.isConnected) { stepEntries.forEach((entry) => entry.disconnect()); lifecycle.disconnect(); } });
    lifecycle.observe(main, { childList: true });

    const line = statusLine();
    const save = el("button", { class: "primary", actionIcon: "check", type: "submit", text: isNew ? t("Create the scene") : t("Save") });
    // A new scene of lights only, without an animation, can be kept on the hub that has them all instead.
    const hubLight = new Set(["on", "brightness", "hue", "saturation", "colortemperature"]);
    const keepOn = el("select", { "aria-label": t("Keep it on"), hidden: true });
    let targetsAsked = "";
    const refreshTargets = async () => {
      if (!isNew) return;
      let read;
      // A row still being filled in has nothing to read yet.
      try { read = [...actions].flatMap((row) => row.read()); } catch { return; }
      const fits = read.length && !read.some((a) => a.recall || !hubLight.has(String(a.characteristic).toLowerCase().replace(/\s/g, "")))
        && !animation.read() && !homeKit.checked;
      const ids = fits ? [...new Set(read.map((a) => a.id))].sort() : [];
      const key = ids.join("|");
      if (key === targetsAsked) return;
      targetsAsked = key;
      const targets = ids.length ? (await app.api("/api/scenes/targets", { method: "POST", body: { ids } }).catch(() => ({ targets: [] }))).targets : [];
      if (key !== targetsAsked) return;
      const kept = keepOn.value;
      keepOn.replaceChildren(el("option", { value: "", text: t("Keep it in Homeswift") }),
        ...targets.map((target) => el("option", { value: target.hub, text: t("Save to {hub} ({place})", { hub: target.name, place: target.label }) })));
      keepOn.value = targets.some((target) => target.hub === kept) ? kept : "";
      keepOn.hidden = !targets.length;
    };
    const read = () => ({ name: name.value.trim(), artworkId, homeKit: homeKit.checked, actions: [...actions].flatMap((row) => row.read()), animation: animation.read() });
    // What the editor holds, to tell unsaved changes: a row still being filled in reads as a change.
    const snapshot = () => { try { return JSON.stringify(read()); } catch { return null; } };
    let initial, saved = false;
    const unchanged = () => saved || snapshot() === initial;
    const form = el("form", { class: "card scene-editor", onsubmit: async (event) => {
      event.preventDefault();
      const body = read();
      save.disabled = true;
      if (isNew && keepOn.value && !keepOn.hidden) {
        try {
          await app.api("/api/scenes/hub", { method: "POST", body: { hub: keepOn.value, name: body.name, actions: body.actions } });
          saved = true;
          app.navigate("/scenes");
        } catch (e) { say(line, e.message, "error"); save.disabled = false; }
        return;
      }
      try {
        const answer = await app.api(isNew ? "/api/scenes" : `/api/scenes/${encodeURIComponent(scene.id)}`, { method: isNew ? "POST" : "PUT", body });
        initial = snapshot();
        saved = isNew;
        if (answer.id) app.navigate("/scenes");
      } catch (e) { say(line, e.message, "error"); }
      save.disabled = false;
    } },
      // Name, then what the scene does (actions, an optional animation), then how it shows: the Home app switch and
      // its image, folded.
      field(t("Name"), name), useFlow ? flow : linear, homeKitRow, artworkPicker,
      el("div", { class: "save-bar" }, save, keepOn, el("a", { class: "button", actionIcon: "close", href: "/scenes", text: t("Cancel") }),
        isNew ? null : el("span", { class: "spacer" }),
        isNew ? null : el("button", { actionIcon: "trash", type: "button", class: "danger", text: t("Delete"), onclick: async () => {
          if (!(await HomeswiftAdmin.confirmAction({ title: t("Delete the scene {name}?", { name: scene.name }), text: t("This removes the scene; automations that apply it skip it. This cannot be undone."), confirmLabel: t("Delete"), confirmIcon: "trash" }))) return;
          try { await app.api(`/api/scenes/${encodeURIComponent(scene.id)}`, { method: "DELETE" }); saved = true; app.navigate("/scenes"); } catch (e) { say(line, e.message, "error"); }
        } })),
      line);
    form.addEventListener("change", refreshTargets);
    form.addEventListener("click", () => setTimeout(refreshTargets));
    app.show(main, app.breadcrumb([t("Scenes"), "/scenes"], [isNew ? t("New scene") : scene.name]), form);
    refreshTargets();
    // Leaving with changes not saved asks first; so does closing the tab. Only while this editor is the page shown.
    initial = snapshot();
    if (document.body.contains(main)) {
      const guard = async () => unchanged() || await HomeswiftCommon.confirmDialog(t("Leave without saving your changes?"), { title: t("Unsaved changes"), confirmLabel: t("Discard changes"), cancelLabel: t("Keep editing"), confirmIcon: "trash", danger: true });
      guard.quiet = unchanged;
      window.HomeswiftApp?.setLeaveGuard(guard);
    }
  }

  // ---- Notifications ---------------------------------------------------------------------------------

  const channelInfo = {
    webhook: [t("Webhook"), t("A JSON POST to a URL of yours: event, title, message, instance, timestamp."), [["url", t("URL"), "https://…", true]]],
    ntfy: ["ntfy", t("A topic on ntfy.sh or your own ntfy server; the app shows it on a phone."), [["server", t("Server"), "https://ntfy.sh"], ["topic", t("Topic"), "homeswift-…"], ["token", t("Access token"), t("for a protected topic"), true]]],
    pushover: ["Pushover", t("Your user key and an application token from pushover.net."), [["userKey", t("User key"), "", true], ["appToken", t("Application token"), "", true]]],
    telegram: ["Telegram", t("A bot's token from @BotFather, and the chat it writes to."), [["botToken", t("Bot token"), "123456:ABC…", true], ["chatId", t("Chat id"), t("-100… or @channel")]]],
    browser: [t("This browser and others"), t("Web Push to the browsers that turned it on below. It needs HTTPS (or localhost)."), []],
  };

  /// Each channel's glyph and colour, so the cards tell apart at a glance.
  const channelLook = { webhook: ["link", "grey"], ntfy: ["cloud", "green"], pushover: ["bell", "blue"], telegram: ["send", "teal"], browser: ["browser", "violet"] };
  /// The events in groups, in this order, each under its heading; one the page does not know goes last.
  const eventGroups = [["Homeswift", ["bridgeStarted", "bridgeStopped", "pluginError"]], [t("Accessories"), ["accessoryOffline", "energyInsight"]],
    [t("Automations"), ["sceneFailed", "automationMessage"]], [t("Backups"), ["backupFailed", "backupSucceeded"]], [t("Assistant"), ["dailyDigest"]]];

  /// The events under their headings, as both views of the Notifications page list them: `[title, events]`.
  /// Security first: a door or gate left open, a jammed lock, the alarm going off.
  function groupedEvents(events) {
    const viewGroups = [[t("Security"), ["doorLeftOpen", "lockJammed", "alarmTriggered"]], ...eventGroups];
    const known = new Set(viewGroups.flatMap(([, names]) => names));
    return [...viewGroups, [t("Other"), events.map((event) => event.name).filter((name) => !known.has(name))]]
      .map(([title, names]) => [title, names.map((name) => events.find((event) => event.name === name)).filter(Boolean)])
      .filter(([, list]) => list.length);
  }

  /// A short name for this browser: "Safari on macOS".
  function browserLabel() {
    const ua = navigator.userAgent;
    const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
    const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    return os ? `${browser} on ${os}` : browser;
  }
  const keyBytes = (base64url) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((base64url.length + 3) % 4)), (c) => c.charCodeAt(0));
  const pushSupported = () => window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  async function currentSubscription() {
    if (!pushSupported()) return null;
    const registration = await navigator.serviceWorker.getRegistration("/");
    return registration ? registration.pushManager.getSubscription() : null;
  }

  /// Settings › Notifications (`/settings/notifications`; `/notifications` leads there), under Settings' row of pages.
  async function notificationsView(main, subnav = null, view = "") {
    // Its two views, under Settings' row: what to send and where, and what was sent.
    const tabs = HomeswiftCommon.subnav(t("Notifications views"), "/settings/notifications", [["", t("Channels and events"), "sliders"], ["history", t("History"), "history"]], view === "history" ? "history" : "");
    if (view === "history") return notificationHistory(main, [subnav, tabs]);
    const settings = await app.api("/api/notifications");
    const line = statusLine();
    const inputs = {};
    const test = async (channel) => {
      say(line, t("Sending…"));
      try {
        const answer = await app.api("/api/notifications/test", { method: "POST", body: channel ? { channel } : {} });
        const failed = answer.results.filter((r) => !r.ok);
        say(line, failed.length ? failed.map((r) => `${r.channel}: ${HomeswiftI18n.message(r.error)}`).join("; ") : t("Sent through {channels}.", { channels: answer.results.map((r) => r.channel).join(", ") }), failed.length ? "error" : "ok");
        // What became of it stays in the Notification History, each channel's answer with it.
        line.append(" ", el("a", { href: "/settings/notifications/history", text: t("See the history") }));
      } catch (e) { say(line, e.message, "error"); }
    };
    const cards = Object.entries(channelInfo).sort(([a], [b]) => Number(b === "browser") - Number(a === "browser")).map(([channel, [title, help, fields]]) => {
      const values = settings.channels[channel];
      const enabled = el("input", { type: "checkbox", checked: values.enabled, "aria-label": t("{channel} on", { channel: title }) });
      inputs[channel] = { enabled };
      const rows = fields.map(([key, label, placeholder, secret]) => {
        const input = el("input", { type: secret ? "password" : "text", value: values[key] ?? "", placeholder, autocomplete: "off", spellcheck: false });
        inputs[channel][key] = input;
        return field(label, input);
      });
      if (channel === "webhook") {
        const authOptions = [["none", t("No authentication")], ["bearer", t("Bearer token")], ["basic", t("Basic authentication")]];
        const auth = { value: values.auth || "none" };
        const authText = el("span", { text: authOptions.find(([value]) => value === auth.value)?.[1] || t("No authentication") });
        const authButton = el("button", { type: "button", class: "webhook-auth-picker", "aria-label": t("Authentication"), "aria-haspopup": "menu", "aria-expanded": "false",
          onclick: (event) => HomeswiftCommon.menu(authButton, authOptions.map(([value, label]) => ({ label, checked: auth.value === value,
            onSelect: () => { auth.value = value; authText.textContent = label; showAuth(); changed(); }
          })), { keyboard: event.detail === 0 }) }, authText, HomeswiftCommon.icon("down"));
        inputs[channel].auth = auth;
        const credential = (key, label) => {
          const input = el("input", { type: "password", value: values[key] || "", autocomplete: "off", "aria-label": label });
          inputs[channel][key] = input;
          return field(label, input);
        };
        const bearer = credential("token", t("Bearer token"));
        const basic = el("div", {}, credential("username", t("Username")), credential("password", t("Password")));
        const showAuth = () => { bearer.hidden = auth.value !== "bearer"; basic.hidden = auth.value !== "basic"; };
        showAuth();
        const headerRows = el("div", { class: "webhook-header-rows" });
        const addHeader = (name = "", value = "") => {
          const key = el("input", { value: name, placeholder: t("Header name"), "aria-label": t("Header name"), autocomplete: "off", spellcheck: false });
          const secret = el("input", { type: "password", value, placeholder: t("Header value"), "aria-label": t("Header value"), autocomplete: "off" });
          const row = el("div", { class: "webhook-header-row" }, key, secret,
            el("button", { type: "button", title: t("Remove header"), "aria-label": t("Remove header"), onclick: () => row.remove() }, HomeswiftCommon.icon("trash")));
          headerRows.append(row);
        };
        Object.entries(values.headers || {}).forEach(([name, value]) => addHeader(name, value));
        inputs[channel].headers = { type: "headers", get value() {
          const result = {}, names = new Set();
          for (const row of headerRows.children) {
            const [key, secret] = row.querySelectorAll("input");
            const name = key.value.trim();
            if (!name && !secret.value) continue;
            if (!name || names.has(name.toLowerCase())) throw new Error(t("Each header needs a unique name."));
            names.add(name.toLowerCase());
            Object.defineProperty(result, name, { value: secret.value, enumerable: true });
          }
          return result;
        } };
        rows.push(field(t("Authentication"), authButton), bearer, basic,
          el("div", { class: "webhook-headers" }, el("strong", { text: t("Custom headers") }), headerRows,
            el("button", { actionIcon: "plus", type: "button", class: "link", text: t("Add header"), onclick: () => addHeader() }),
            el("p", { class: "help", text: t("Saved credentials and header values are masked. Leave the mask unchanged to keep them.") })));
      }
      enabled.setAttribute("role", "switch");
      // Its switch says whether it is on; turned on, its settings open to be filled in.
      const setup = rows.length ? el("details", { class: "notification-setup", open: values.enabled },
        el("summary", { text: t("Settings") }), el("div", { class: "notification-fields" }, rows)) : null;
      const card = el("div", { class: `card server notification-channel${channel === "browser" ? " notification-browser" : ""}${values.enabled ? " on" : ""}` });
      enabled.addEventListener("change", () => { card.classList.toggle("on", enabled.checked); if (enabled.checked && setup) setup.open = true; });
      const [glyph, tone] = channelLook[channel] ?? ["bell", "orange"];
      card.append(
        el("div", { class: "server-head" }, tile(glyph, tone),
          el("div", { class: "who" }, el("strong", { text: title })),
          el("label", { class: "switch" }, enabled, el("span"))),
        el("p", { class: "muted note", text: help }),
        setup ?? browserPanel(settings),
        // One action: a labelled button, not a ⋯ menu of one item.
        el("div", { class: "card-foot" },
          el("button", { type: "button", class: "small", actionIcon: "bell", text: t("Send a test"), onclick: () => test(channel) })));
      return card;
    });
    const digestTime = el("input", { type: "time", value: settings.dailyDigestTime, "aria-label": t("Daily digest time"), title: HomeswiftCommon.homeTimeTitle() });
    const eventRow = (event) => {
      const label = HomeswiftI18n.message(event.label);
      const box = el("input", { type: "checkbox", role: "switch", checked: event.enabled, "aria-label": label });
      box.dataset.event = event.name;
      const row = el("label", { class: "notification-event" },
        el("span", { class: "who" }, el("span", { text: label }),
          event.name === "dailyDigest" && !settings.assistant ? el("span", { class: "help" }, t("Needs the Assistant."), " ",
            el("a", { href: "/settings/assistant", text: t("Set up the Assistant") })) : null),
        el("span", { class: "switch" }, box, el("span")));
      if (event.name !== "dailyDigest") return [row];
      // Its time right under it, in Home Time, offered while it is on.
      const when = el("div", { class: "notification-event-detail" }, el("span", { class: "muted", text: t("Daily digest at") }), digestTime,
        HomeswiftCommon.homeTimeNoteText() ? el("span", { class: "help", text: HomeswiftCommon.homeTimeNoteText() }) : null);
      const sync = () => { digestTime.disabled = !box.checked; when.classList.toggle("off", !box.checked); };
      box.addEventListener("change", sync);
      sync();
      return [row, when];
    };
    const groups = groupedEvents(settings.events)
      .map(([title, list]) => el("div", { class: "notification-group", role: "group", "aria-label": title },
        el("h3", { class: "notification-group-title", text: title }), list.flatMap(eventRow)));
    // Where a notification's tap and buttons lead, when the web UI's own address is not the one a phone reaches.
    // An address a phone cannot reach (link-local, loopback) is no default: the page's own address, as this browser
    // reached it, is offered instead, and one typed is pointed out.
    const unreachable = (url) => /^\w+:\/\/(169\.254\.|127\.|localhost\b|\[?fe80:)/i.test(url ?? "");
    const fallback = unreachable(settings.defaultAddress) || !settings.defaultAddress ? (unreachable(location.origin) ? null : location.origin) : null;
    const address = el("input", { type: "url", value: settings.address || "", placeholder: fallback || settings.defaultAddress || "https://home.example.com", "aria-label": t("Address in notifications") });
    const addressNote = el("div", { class: "notification-address-note", role: "status" });
    const checkAddress = () => {
      const effective = address.value.trim() || settings.defaultAddress || "";
      const bad = unreachable(effective);
      addressNote.replaceChildren(...(bad ? [el("p", { class: "warning", text: address.value.trim()
        ? t("{address} is an address only this machine or its own cable reaches: a phone's tap would lead nowhere.", { address: effective })
        : t("Empty, the links lead to {address}, which a phone cannot reach.", { address: effective }) }),
      fallback ? el("button", { type: "button", class: "link", actionIcon: "link", text: t("Use {address}", { address: fallback }), onclick: () => {
        address.value = fallback;
        address.dispatchEvent(new Event("input", { bubbles: true }));
      } }) : null] : []));
    };
    address.addEventListener("input", checkAddress);
    checkAddress();
    const save = el("button", { actionIcon: "check", class: "primary", text: t("Save"), disabled: true });
    /// What Save sends; it throws for a webhook header without a name, or one named twice.
    const collect = () => {
      const channels = {};
      for (const [channel, fields] of Object.entries(inputs)) {
        channels[channel] = {};
        for (const [key, input] of Object.entries(fields)) channels[channel][key] = input.type === "checkbox" ? input.checked : input.value;
      }
      return { channels, events: Object.fromEntries([...main.querySelectorAll("[data-event]")].map((box) => [box.dataset.event, box.checked])), dailyDigestTime: digestTime.value, address: address.value.trim() };
    };
    const snapshot = () => { try { return JSON.stringify(collect()); } catch { return null; } };
    let saved = null;
    // Save is offered once something changed, which the bar says; leaving then asks first.
    const changed = () => {
      const dirty = snapshot() !== saved;
      save.disabled = !dirty;
      if (dirty) say(line, t("Unsaved changes"), "dirty");
      else if (line.classList.contains("dirty")) say(line, "");
    };
    save.addEventListener("click", async () => {
      let body;
      try { body = collect(); } catch (error) { say(line, error.message, "error"); return; }
      save.disabled = true;
      try { await app.api("/api/notifications", { method: "PUT", body }); saved = JSON.stringify(body); say(line, t("Saved."), "ok"); }
      catch (e) { say(line, e.message, "error"); save.disabled = false; }
    });
    app.show(main,
      app.pageHead(t("Notifications"), t("Choose where alerts arrive and which events matter to you.")), subnav, tabs,
      el("div", { class: "notification-layout" },
        el("section", { class: "notification-delivery", "aria-label": t("Delivery channels") },
          el("div", { class: "section-head" }, el("h2", { text: t("Delivery channels") })),
          el("div", { class: "notification-channels" }, cards)),
        el("section", { class: "notification-events-column", "aria-label": t("Events") },
          el("div", { class: "section-head" }, el("h2", { text: t("Events") }), el("span", { class: "muted", text: t("Choose what you want to hear about.") })),
          el("div", { class: "card notification-events" },
          el("div", { class: "notification-event-list" }, groups),
          el("div", { class: "notification-digest" }, field(t("Address in notifications"), address,
            t("What a tap and an automation's buttons open: the web UI as your phone reaches it. Empty: {address}.", { address: settings.defaultAddress || t("this machine's address") })), addressNote),
          el("p", { class: "muted notification-limit", text: t("The same event about the same thing goes out once per 15 minutes at most, and 12 notifications an hour at most.") })))),
      el("div", { class: "save-bar notification-save" }, line,
        el("button", { actionIcon: "send", class: "notification-test-all", title: t("Send a test to every channel that is on"), text: t("Send a test to every channel that is on"), onclick: () => test() }), save));
    saved = snapshot();
    main.addEventListener("input", changed);
    main.addEventListener("change", changed);
    main.addEventListener("click", (event) => { if (event.target.closest(".webhook-header-row button, .webhook-headers > button")) queueMicrotask(changed); });
    app.setLeaveGuard?.(async () => snapshot() === saved || HomeswiftCommon.confirmDialog(t("Leave without saving the notification settings?"), { title: t("Unsaved changes"), confirmLabel: t("Discard changes"), cancelLabel: t("Keep editing"), confirmIcon: "trash", danger: true }));
  }

  /// Settings › Notifications › History (`/settings/notifications/history`): the Notification History, newest first,
  /// day by day in one table. Each row says what became of the notification, why when it did not reach every channel,
  /// and where to put that right. The filters (time range, event, outcome) are the page's address.
  async function notificationHistory(main, frame) {
    const params = new URLSearchParams(location.search);
    const labels = new Map([["test", t("Test")]]);
    // What became of one, in the pill's words: held back by a limit is the rules at work, the others want a look.
    const looks = { sent: [t("Sent"), "on"], partlySent: [t("Partly sent"), "away"], failed: [t("Failed"), "bad"], noChannel: [t("Not sent"), "away"],
      cooldown: [t("Held back"), "standby"], hourlyLimit: [t("Held back"), "standby"] };
    const outcomes = [["sent", t("Sent")], ["partlySent", t("Partly sent")], ["failed", t("Failed")], ["noChannel", t("Not sent")], ["heldBack", t("Held back")]];
    const counted = (counts, name) => name === "heldBack" ? (counts.cooldown ?? 0) + (counts.hourlyLimit ?? 0) : counts[name] ?? 0;
    const pick = (label, name, all, choices) => {
      const select = el("select", {}, el("option", { value: "", text: all }), choices.map(([value, text]) => el("option", { value, text })));
      select.dataset.asked = params.get(name) ?? "";
      select.value = choices.some(([value]) => value === select.dataset.asked) ? select.dataset.asked : "";
      return { select, field: el("label", {}, el("span", { text: label }), select) };
    };
    /// Each choice with how many the other filters leave it; one with none is dimmed, unless it is the one chosen.
    const paint = (select, texts, count) => {
      for (const option of select.options) {
        if (!option.value) continue;
        const n = count(option.value);
        option.textContent = n ? `${texts.get(option.value)} (${n})` : texts.get(option.value);
        option.disabled = !n && option.value !== select.value;
      }
    };
    const event = pick(t("Event"), "event", t("All events"), []);
    const outcome = pick(t("Outcome"), "outcome", t("All outcomes"), outcomes);
    const range = HomeswiftCommon.rangeControl(params, { presets: HomeswiftCommon.rangePresets({ after: [["all", t("All")]] }), fallback: "all",
      earliestDays: () => kept, changed: () => load() });
    const count = el("span", { class: "muted count", role: "status" });
    const updated = el("span", { class: "muted notification-history-updated" });
    const problem = el("p", { class: "error notification-history-problem", role: "alert", hidden: true });
    const summary = el("p", { class: "notification-history-summary", "aria-label": t("By outcome"), hidden: true });
    const body = el("div", { class: "notification-history-body" });
    const reasons = {
      hourlyLimit: () => t("12 notifications had already gone out within the hour."),
      noChannel: () => t("No channel was on and set up."),
      cooldown: (entry) => entry.earlier
        ? t("The same event about the same thing went out at {time}, less than 15 minutes before.", { time: timeFormat.format(new Date(entry.earlier)) })
        : t("The same event about the same thing went out less than 15 minutes before."),
    };
    const channelName = (channel) => channel === "browser" ? t("browsers") : channelInfo[channel]?.[0] ?? channel;
    /// A channel's error as a sentence where its status says enough, the status kept beside it.
    const explain = (error = "") => {
      const status = Number(/^HTTP (\d{3})\b/.exec(error)?.[1]);
      if (status === 401 || status === 403) return t("it refused the token or the address ({error})", { error });
      if (status === 404 || status === 410) return t("nothing answers at its address any more ({error})", { error });
      if (status === 429) return t("it had been sent too many ({error})", { error });
      if (status >= 500) return t("its server failed ({error}); the next one may go through", { error });
      return HomeswiftI18n.message(error);
    };
    const dayName = HomeswiftI18n.dateTimeFormat({ weekday: "long", day: "numeric", month: "long" });
    const dayKey = HomeswiftI18n.dateTimeFormat({ dateStyle: "short" });
    const row = (entry) => {
      const channels = entry.channels ?? [];
      const failed = channels.filter((one) => !one.ok);
      const [text, kind] = looks[entry.outcome] ?? [entry.outcome, "standby"];
      const through = channels.filter((one) => one.ok).map((one) => channelName(one.channel)).join(", ");
      const when = entry.ts ? new Date(entry.ts) : null;
      const kindText = labels.get(entry.event) ?? entry.event;
      const message = entry.message ? el("div", { class: "muted notification-history-message", text: entry.message }) : null;
      // Where to put it right: the channels for one none or not all of them took, nothing for the limits at work.
      const fix = entry.outcome === "noChannel" ? t("Set up a channel") : failed.length ? t("Check the channel's settings") : null;
      return el("tr", {},
        el("td", { class: "notification-history-time" }, when ? el("time", { datetime: entry.ts, title: dateTimeFormat.format(when), text: timeFormat.format(when) }) : "–"),
        el("th", { scope: "row", class: "notification-history-what" },
          // Its event over its title, unless the title says the same ("Homeswift started").
          el("div", { class: "notification-history-kind" }, kindText !== entry.title ? el("span", { text: kindText }) : null,
            entry.automation ? el("span", {}, t("from"), " ", entry.automationId
              ? el("a", { href: `/automations/${encodeURIComponent(entry.automationId)}`, text: entry.automation }) : entry.automation) : null),
          el("strong", { text: entry.title ?? "" }), message),
        el("td", { class: "notification-history-outcome" }, el("span", { class: `pill status ${kind}`, text }),
          through ? el("div", { class: "muted", text: t("Through {channels}", { channels: through }) }) : null,
          reasons[entry.outcome] ? el("div", { class: "muted", text: reasons[entry.outcome](entry) }) : null,
          failed.map((one) => el("div", { class: "error", text: `${channelName(one.channel)}: ${explain(one.error)}` })),
          fix ? el("a", { class: "notification-history-fix", href: "/settings/notifications", text: fix }) : null));
    };
    /// The rows under their days: "Today", "Yesterday", then the day's name.
    const rows = (entries) => {
      const today = dayKey.format(new Date()), yesterday = dayKey.format(new Date(Date.now() - 86400000));
      let last = null;
      return entries.flatMap((entry) => {
        const when = entry.ts ? new Date(entry.ts) : null;
        const key = when ? dayKey.format(when) : "";
        const head = key !== last ? el("tr", { class: "notification-history-day" },
          el("th", { colSpan: 3, scope: "colgroup", text: key === today ? t("Today") : key === yesterday ? t("Yesterday") : when ? dayName.format(when) : "–" })) : null;
        last = key;
        return [head, row(entry)];
      });
    };
    /// A long message (the digest) shows its first lines, the rest behind a button, once the rows are on the page.
    const fold = () => {
      for (const message of body.querySelectorAll(".notification-history-message")) {
        if (message.scrollHeight <= message.clientHeight + 1) continue;
        const more = el("button", { type: "button", class: "link small", actionIcon: "down", text: t("Show all"), "aria-expanded": "false",
          onclick: () => { message.classList.add("open"); more.remove(); } });
        message.after(more);
      }
    };
    let loads = 0, limit = 200, kept = 14, drawn = "";
    /// `quiet`: the page reading again by itself. It leaves the address alone and draws only what changed.
    async function load(quiet = false) {
      const own = ++loads;
      const query = new URLSearchParams();
      if (event.select.value) query.set("event", event.select.value);
      if (outcome.select.value) query.set("outcome", outcome.select.value);
      // The filters are the page's address, so a reload or a link shows the same rows; never once another view has
      // taken the page.
      if (!quiet && body.isConnected) {
        const address = new URLSearchParams(query);
        range.address(address);
        history.replaceState(null, "", `${location.pathname}${address.size ? `?${address}` : ""}`);
      }
      const span = range.span();
      if (span?.[0]) query.set("since", span[0].toISOString());
      if (span?.[1]) query.set("until", span[1].toISOString());
      query.set("limit", String(limit));
      if (!quiet) count.textContent = t("Loading…");
      let found;
      try { found = await app.api(`/api/notifications/history?${query}`); } catch (e) {
        if (own !== loads) return;
        // What is on the page is no longer known to be the history: said, and dimmed until it is read again.
        problem.textContent = t("The history could not be read: {error}", { error: e.message });
        problem.hidden = false;
        body.classList.add("stale");
        if (!quiet) count.textContent = "";
        return;
      }
      if (own !== loads) return;
      problem.hidden = true;
      body.classList.remove("stale");
      kept = found.days;
      updated.textContent = t("Updated {time}", { time: timeFormat.format(new Date()) });
      const filtered = Boolean(event.select.value || outcome.select.value);
      const shape = `${query}|${found.total}|${found.kept}|${found.entries.length}|${found.entries[0]?.ts ?? ""}|${found.entries[0]?.outcome ?? ""}`;
      if (quiet && shape === drawn) return;
      drawn = shape;
      count.textContent = filtered ? t("{shown} of {total}", { shown: found.total, total: tn("{n} notification", "{n} notifications", found.kept) })
        : tn("{n} notification", "{n} notifications", found.total);
      paint(event.select, labels, (name) => found.counts.events[name] ?? 0);
      paint(outcome.select, new Map(outcomes), (name) => counted(found.counts.outcomes, name));
      // How it went at a glance, each number a way in to its rows.
      const shares = outcomes.map(([name, label]) => [name, label, counted(found.counts.outcomes, name)]).filter(([, , n]) => n);
      summary.hidden = shares.length < 2 && !outcome.select.value;
      summary.replaceChildren(...shares.map(([name, label, n]) => el("a", { class: `pill status ${looks[name === "heldBack" ? "cooldown" : name][1]}`,
        href: `?outcome=${name}`, "aria-current": outcome.select.value === name ? "true" : null, text: `${n} ${label.toLocaleLowerCase()}`,
        onclick: (click) => {
          click.preventDefault();
          outcome.select.value = outcome.select.value === name ? "" : name;
          outcome.select.dispatchEvent(new Event("change"));
        } })));
      const days = tn("Kept for {n} day, like the Logbook.", "Kept for {n} days, like the Logbook.", found.days);
      body.replaceChildren(found.entries.length
        ? el("div", { class: "card audit-results notification-history-results" }, el("div", { class: "table-scroll" }, el("table", { class: "data-table", "aria-label": t("Notification history") },
            el("thead", {}, el("tr", {}, [t("When"), t("Notification"), t("Outcome")].map((text) => el("th", { scope: "col", text })))),
            el("tbody", {}, rows(found.entries)))),
            el("div", { class: "notification-history-foot" }, el("p", { class: "muted note", text: days }),
              found.entries.length < found.total && limit < 1000 ? el("button", { type: "button", class: "small", actionIcon: "arrowDown", text: t("Show older"),
                onclick: (click) => HomeswiftCommon.busyButton(click.currentTarget, () => { limit = Math.min(limit + 200, 1000); return load(); }) }) : null))
        : el("div", { class: "card empty" }, el("span", { class: "empty-glyph" }, HomeswiftCommon.icon("bell")),
            el("p", { class: "muted", text: filtered || range.chosen() ? t("No notification matches these filters.") : tn("No notification in the last {n} day.", "No notification in the last {n} days.", found.days) }),
            filtered || range.chosen() ? el("button", { type: "button", actionIcon: "restore", text: t("Show all"), onclick: () => clear.click() }) : null));
      fold();
    }
    for (const choice of [event.select, outcome.select]) choice.addEventListener("change", () => load());
    const clear = HomeswiftCommon.clearFilters([[event.select, ""], [outcome.select, ""]], { active: () => range.chosen(), events: [[range.control, "change"]], reset: () => range.reset() });
    const refresh = el("button", { type: "button", class: "small", actionIcon: "loop", text: t("Refresh"), onclick: () => HomeswiftCommon.busyButton(refresh, () => load()) });
    app.show(main,
      app.pageHead(t("Notification history"), t("What Homeswift had to tell you, and whether it reached you.")), ...frame,
      el("div", { class: "card audit-filters notification-history-filters" },
        el("div", { class: "audit-filter-grid" },
          el("div", { class: "audit-range" }, el("span", { text: t("Time range") }), range.control), event.field, outcome.field),
        el("div", { class: "audit-filter-footer" }, el("div", { class: "notification-history-status" }, count, updated), clear, refresh)),
      problem, summary, body);
    count.textContent = t("Loading…");
    // The events' own names, under the headings the other view lists them by, once the settings answered.
    try {
      const settings = await app.api("/api/notifications");
      for (const one of settings.events) labels.set(one.name, HomeswiftI18n.message(one.label));
      event.select.append(...groupedEvents(settings.events).map(([title, list]) => el("optgroup", { label: title }, list.map((one) => el("option", { value: one.name, text: labels.get(one.name) })))),
        el("option", { value: "test", text: labels.get("test") }));
      if (labels.has(event.select.dataset.asked)) {
        event.select.value = event.select.dataset.asked;
        // Clear filters looks again: the event asked for is a filter now.
        event.select.dispatchEvent(new Event("input"));
      }
    } catch { /* The history reads without them: an event shows by its name. */ }
    await load();
    // A test sent from the other view, an alert going out: read again every few seconds while the page is looked at.
    // The timer goes with the page.
    const again = setInterval(() => {
      if (!body.isConnected) { clearInterval(again); return; }
      if (!document.hidden && !HomeswiftCommon.menuOpen()) load(true);
    }, 10000);
    HomeswiftCommon.viewSignal().addEventListener("abort", () => clearInterval(again));
  }

  /// This browser's subscription and the others'.
  function browserPanel(settings) {
    const box = el("div", { class: "push" });
    const line = statusLine();
    const others = el("div", {}, settings.subscriptions.map((sub) => el("div", { class: "control" },
      el("span", { text: `${sub.label}${sub.username ? ` · ${sub.username}` : ""}` }),
      el("button", { actionIcon: "trash", class: "link", text: t("Remove"), onclick: async (event) => {
        const button = event.currentTarget;
        if (!(await HomeswiftAdmin.confirmAction({ title: t("Stop notifications on {device}?", { device: sub.label }), text: t("It gets no more notifications until it turns them on again."), confirmLabel: t("Remove"), confirmIcon: "trash" }))) return;
        await HomeswiftCommon.busyButton(button, async () => {
          await app.api(`/api/notifications/push/subscriptions/${encodeURIComponent(sub.id)}`, { method: "DELETE" });
          app.route();
        }, { report: (e) => say(line, e.message, "error") });
      } }))));
    if (!pushSupported()) {
      box.append(el("p", { class: "muted note", text: window.isSecureContext ? t("This browser cannot receive push notifications.") : t("Open this page over HTTPS (the HomeswiftUI block's https) or on localhost to turn them on here.") }), others);
      return box;
    }
    const toggle = el("button", { actionIcon: "restore", text: t("Checking…"), disabled: true });
    const draw = (subscription) => {
      toggle.disabled = false;
      toggle.textContent = subscription ? t("Turn off on this browser") : t("Turn on for this browser");
      toggle.onclick = async () => {
        toggle.disabled = true;
        try {
          if (subscription) {
            await app.api("/api/notifications/push/unsubscribe", { method: "POST", body: { endpoint: subscription.endpoint } });
            await subscription.unsubscribe();
          } else {
            if (await Notification.requestPermission() !== "granted") throw new Error(t("The browser's notifications are blocked for this site."));
            const registration = await navigator.serviceWorker.register("/sw.js");
            await navigator.serviceWorker.ready;
            const { publicKey } = await app.api("/api/notifications/push");
            const created = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
            await app.api("/api/notifications/push/subscribe", { method: "POST", body: { ...created.toJSON(), label: browserLabel() } });
          }
          app.route();
        } catch (e) { say(line, e.message, "error"); toggle.disabled = false; }
      };
    };
    currentSubscription().then(draw).catch(() => draw(null));
    const testHere = el("button", { actionIcon: "send", class: "link", text: t("Send a test here"), onclick: async () => {
      const subscription = await currentSubscription();
      if (!subscription) return say(line, t("This browser is not subscribed."), "error");
      try {
        const answer = await app.api("/api/notifications/push/test", { method: "POST", body: { endpoint: subscription.endpoint } });
        const result = answer.results[0];
        say(line, result.ok ? t("Sent.") : HomeswiftI18n.message(result.error), result.ok ? "ok" : "error");
      } catch (e) { say(line, e.message, "error"); }
    } });
    box.append(el("div", { class: "actions" }, toggle, testHere), others, line);
    return box;
  }

  // ---- Installing ------------------------------------------------------------------------------------

  window.HomeswiftHome = {
    notificationsView,
    install(context) {
      app = context;
      app.views.scenes = (main, [id]) => id ? sceneEditor(main, id) : scenesView(main);
      app.views.quick = async (main) => {
        // Its values were frozen while the tab was hidden.
        app.onReturn(() => app.route());
        app.show(main, app.pageHead(t("Quick controls"), t("Your favourite accessories and the scenes, at hand.")), quickSection(null, { standalone: true }));
      };
    },
    layoutActions, moveGroupToRoom, groupByRoom, roomOf, suggestRooms, quickSection, displayName,
    /// For the Automations page (automations.js): its triggers, conditions and the pickers they are made of.
    scenesTabs, editor: { triggerRow, conditionRow, characteristicPicker, groupChoices, readable, writable, operators, field, describeTrigger, triggerIcons, statusLine, say, lastRun: sceneLastRun },
  };
})();
