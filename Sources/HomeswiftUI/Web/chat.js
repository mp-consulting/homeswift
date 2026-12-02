// The Assistant's chat, on every page of the web UI (plugin pages load it through plugin.js): a sparkle button
// in the header opens a panel where the Assistant answers and acts through the bridge's tools. Each change it
// wants to make shows a card with what would change, and waits for Allow. The mic dictates a message (the
// browser's speech recognition, which needs HTTPS away from localhost); an answer to a spoken message is read
// out.
//
// Motion after Apple's fluid interfaces: the panel comes from its button and goes back to it on one spring
// that any tap or drag can retarget; on a phone it is a sheet that follows the finger, resists past the top
// and closes when a flick would carry it past half its height. Reduced motion cross-fades instead.
(() => {
  "use strict";
  const { $, el, icon, markdown, sparkle, api, jsonView, copyText, menu, waveform } = HomeswiftCommon;
  const { t, tn } = HomeswiftI18n;

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const phone = HomeswiftCommon.phone;
  const touch = matchMedia("(pointer: coarse)");
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  // The bridge writes down what was said when its HomeswiftAiKit block has a transcription: the page records the
  // microphone itself (talk-worklet.js, 16 kHz) and sends it, as the Claude app sends its voice to a speech service.
  const transcribes = () => Boolean(info?.transcription && window.AudioWorkletNode && navigator.mediaDevices?.getUserMedia);
  const canSpeak = () => Boolean(Recognition) || transcribes();
  // The recording's rate, and its longest stretch in seconds (the bridge takes 90).
  const VOICE_RATE = 16000, VOICE_SECONDS = 80;

  // ---- A spring, after Apple's damping ratio and response (no mass, stiffness, damping to tune) ----------

  /// Moves `state.value` to `target` frame by frame from where it is and as fast as it goes, so a new target
  /// mid-flight bends the motion instead of restarting it. `onFrame` draws each value.
  function spring(state, target, { damping = 1, response = 0.35, velocity, onFrame, onRest } = {}) {
    cancelAnimationFrame(state.frame);
    if (velocity !== undefined) state.velocity = velocity;
    if (reducedMotion.matches) {
      state.value = target;
      state.velocity = 0;
      onFrame(target);
      onRest?.();
      return;
    }
    const stiffness = (2 * Math.PI / response) ** 2;
    const friction = 4 * Math.PI * damping / response;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min((now - last) / 1000, 1 / 30);
      last = now;
      const force = -stiffness * (state.value - target) - friction * state.velocity;
      state.velocity += force * dt;
      state.value += state.velocity * dt;
      if (Math.abs(state.value - target) < 0.001 && Math.abs(state.velocity) < 0.01) {
        state.value = target;
        state.velocity = 0;
        onFrame(target);
        onRest?.();
        return;
      }
      onFrame(state.value);
      state.frame = requestAnimationFrame(step);
    };
    state.frame = requestAnimationFrame(step);
  }

  /// Where a flick comes to rest, as a scroll view decelerates.
  const project = (velocity, rate = 0.998) => (velocity / 1000) * rate / (1 - rate);
  /// The further past the edge, the less the sheet follows.
  const rubberband = (over, size, constant = 0.55) => (over * size * constant) / (size + constant * Math.abs(over));

  // ---- The panel -------------------------------------------------------------------------------------------

  let info = null;      // what /api/assistant answered
  let panel = null;     // the parts, once built
  const openness = { value: 0, velocity: 0, frame: 0 };
  let items = [];
  let nodes = [];
  let running = false;
  let usage = null;
  let spoken = false;   // the running turn started from the mic: read its answer out
  let trigger = null;
  let session = 0;      // a sign-out moves it on: a stream read before it stops drawing

  /// The language spoken to the mic and answers are read out in ("" for the browser's), kept by this browser.
  let voiceChoice = "";
  try { voiceChoice = localStorage.getItem("homeswift.voiceLanguage") || ""; } catch {}

  /// The providers by their names, as people know them; the configuration says them in lowercase.
  const providerNames = { anthropic: "Anthropic", openai: "OpenAI", gemini: "Gemini", apple: "Apple" };

  function build() {
    const speakable = canSpeak();
    const log = el("div", { class: "chat-log", "aria-live": "polite", "aria-relevant": "additions" });
    const input = el("textarea", { rows: 1, placeholder: t("Ask, or tell it what to set up…"), "aria-label": t("Message to the Assistant"), maxLength: 4000 });
    const mic = el("button", { type: "button", class: "chat-mic", "aria-label": t("Dictate"), title: t("Dictate: tap, or hold while you speak") });
    mic.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
    // While it listens, the field's row gives way to the voice's: discard, the waveform across the field, stop (the words stay
    // in the field) and send, as the Claude app does.
    const wave = waveform("dictation");
    const discard = el("button", { type: "button", class: "chat-voice-button", "aria-label": t("Discard what you said"), title: t("Discard what you said"),
      onclick: () => stopListening("discard") });
    discard.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    const keep = el("button", { type: "button", class: "chat-voice-button keep", "aria-label": t("Stop and keep the words"), title: t("Stop and keep the words"),
      onclick: () => stopListening("keep") });
    keep.innerHTML = '<svg class="filled" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2.5"/></svg>';
    const voice = el("div", { class: "chat-voice" }, discard, wave.canvas, keep);
    const send = el("button", { type: "submit", class: "chat-send", "aria-label": t("Send") });
    send.innerHTML = '<svg class="send-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>'
      + '<svg class="stop-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';
    // Over the field, one line: who answers, and that changes ask first.
    // Who answers, or what the mic is doing: read out when it changes.
    const note = el("span", { class: "chat-note", role: "status" });
    const foot = el("div", { class: "chat-foot" }, note);
    // The language spoken to the mic and in which answers are read out; this browser remembers it.
    const languages = [["", t("Browser's language")], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["fr-FR", "Français"], ["de-DE", "Deutsch"],
      ["es-ES", "Español"], ["it-IT", "Italiano"], ["nl-NL", "Nederlands"], ["pt-PT", "Português"], ["pt-BR", "Português (Brasil)"],
      ["sv-SE", "Svenska"], ["da-DK", "Dansk"], ["nb-NO", "Norsk"], ["fi-FI", "Suomi"], ["pl-PL", "Polski"], ["ja-JP", "日本語"], ["zh-CN", "中文"]]
      // A to Z by their own names, the browser's first.
      .sort(([a, x], [b, y]) => a === "" ? -1 : b === "" ? 1 : x.localeCompare(y, HomeswiftI18n.locale));
    /// The voice's language from the cog's menu, ticked; this browser remembers it.
    const chooseVoice = (trigger) => menu(trigger, languages.map(([value, text]) => ({ label: text, checked: value === voiceChoice, onSelect: () => {
      voiceChoice = value;
      try { localStorage.setItem("homeswift.voiceLanguage", value); } catch {}
    } })));
    const form = el("form", { class: "chat-composer", onsubmit: (event) => { event.preventDefault(); listening() ? stopListening("send") : running ? stopUnlessJustDictated() : submit(); } },
      input, speakable ? mic : null, speakable ? voice : null, send);
    const close = el("button", { type: "button", class: "chat-icon", "aria-label": t("Close"), title: t("Close (Esc)"), text: "×", onclick: () => toggle(false) });
    const fresh = el("button", { type: "button", class: "chat-icon", "aria-label": t("New chat"), title: t("New chat"), onclick: reset });
    fresh.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h8M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
    const copy = el("button", { type: "button", class: "chat-icon", title: t("Copy the conversation"), onclick: copyConversation });
    const earlier = el("button", { type: "button", class: "chat-icon", "aria-label": t("Earlier chats"), title: t("Earlier chats"), "aria-expanded": "false", onclick: () => showHistory() }, icon("history"));
    // The cog's menu: the provider's settings (Settings › Assistant) for an administrator, who alone may open Settings,
    // and the voice's language where the browser can listen.
    const canSettle = !document.querySelector('header nav a[href="/settings"]')?.classList.contains("hidden");
    const voiceName = () => languages.find(([value]) => value === voiceChoice)?.[1] ?? languages[0][1];
    const settings = canSettle || speakable ? el("button", { type: "button", class: "chat-icon", "aria-label": t("Settings"), title: t("Settings"), "aria-haspopup": "menu",
      onclick: (event) => menu(event.currentTarget, [
        canSettle ? { label: t("Assistant settings"), icon: "gear", onSelect: () => { toggle(false); HomeswiftApp.navigate("/settings/assistant"); } } : null,
        speakable ? { label: t("Voice language"), icon: "globe", count: voiceName(), onSelect: () => setTimeout(() => chooseVoice(settings)) } : null,
      ], { keyboard: event.detail === 0 }) }, icon("gear")) : null;
    // Under the title, the model that answers: a menu of the provider's others, the choice kept for this user.
    const modelLabel = el("span", { class: "chat-model-label", text: info.model || "" });
    const modelButton = el("button", { type: "button", class: "chat-model", actionIcon: "down", "aria-haspopup": "menu", title: t("Choose the model"),
      onclick: (event) => chooseModel(event.currentTarget, event.detail === 0) }, modelLabel);
    const head = el("div", { class: "chat-head" },
      el("span", { class: "chat-grabber", "aria-hidden": "true" }),
      el("span", { class: "chat-badge", "aria-hidden": "true" }, sparkle()),
      el("div", { class: "chat-who" }, el("strong", { id: "chat-title", text: t("Assistant") }), modelButton),
      el("span", { class: "spacer" }),
      el("div", { class: "chat-tools" }, copy, earlier, fresh, settings), close);
    const sheet = el("section", { class: "chat", role: "dialog", "aria-labelledby": "chat-title", hidden: true },
      el("div", { class: "chat-glow", "aria-hidden": "true" }),
      // The field last, at the very bottom, the note and the voice's language over it.
      el("div", { class: "chat-surface" }, head, log, foot, form));
    const scrim = el("div", { class: "chat-scrim", hidden: true, onclick: () => toggle(false) });
    document.body.append(scrim, sheet);
    panel = { sheet, scrim, log, input, mic, wave, voice, keep, send, foot, note, head, earlier, copy, modelButton, modelLabel };
    showModel();
    loadModels();
    showCopied(false);

    input.addEventListener("input", grow);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
    });
    sheet.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); listening() ? stopListening("keep") : toggle(false); }
    });
    if (speakable) setUpMic();
    setUpDrag();
    setUpKeyboard();
    renderControls();
  }

  /// Safari keeps the layout viewport, and so a fixed sheet's bottom, under the on-screen keyboard: the phone
  /// sheet sits on the keyboard instead (`--keyboard`, what it covers) and fits in what is left above it.
  function setUpKeyboard() {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      const covered = phone.matches ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0;
      panel.sheet.style.setProperty("--keyboard", `${covered}px`);
      panel.sheet.style.setProperty("--visible", `${Math.round(view.height)}px`);
      panel.sheet.classList.toggle("keyboard", covered > 80);
    };
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    fit();
  }

  /// The text field grows with what is typed, up to a few lines.
  function grow() {
    panel.input.style.height = "auto";
    panel.input.style.height = `${Math.min(panel.input.scrollHeight, 140)}px`;
  }

  const isOpen = () => panel && !panel.sheet.hidden && openness.target === 1;

  /// The panel at `value` (0 closed, 1 open). It fades through `--open` on its surface, never through its own
  /// opacity: an ancestor with opacity would keep the surface's backdrop blur from seeing the page.
  function draw(value) {
    const { sheet, scrim } = panel;
    const fade = (amount) => sheet.style.setProperty("--open", String(Math.max(0, Math.min(1, amount))));
    if (reducedMotion.matches) {
      sheet.style.transform = "";
      fade(value);
    } else if (phone.matches) {
      sheet.style.transform = `translateY(${(1 - value) * 100}%)`;
      fade(1);
    } else {
      // Out of the button and back into it: a small move toward it, a slight scale, the material arriving.
      sheet.style.transform = `translate(${(1 - value) * 24}px, ${(1 - value) * -12}px) scale(${0.94 + 0.06 * value})`;
      fade(value * 1.4);
    }
    scrim.style.opacity = String(Math.max(0, Math.min(1, value)) * (phone.matches ? 1 : 0));
  }

  async function toggle(open = !isOpen(), velocity) {
    if (!panel) build();
    openness.target = open ? 1 : 0;
    const { sheet, scrim } = panel;
    trigger?.setAttribute("aria-expanded", String(open));
    if (open) {
      sheet.hidden = false;
      scrim.hidden = !phone.matches;
      if (openness.value === 0) draw(0);
      load();
      // A touch screen keeps its keyboard down until the field is tapped: up at once, it would cover the sheet.
      if (!touch.matches) setTimeout(() => panel.input.focus({ preventScroll: true }), 50);
    } else if (listening()) {
      stopListening("keep");
    }
    spring(openness, openness.target, {
      damping: velocity ? 0.8 : 1, response: phone.matches ? 0.32 : 0.3, velocity, onFrame: draw,
      onRest: () => {
        if (openness.target === 0) {
          sheet.hidden = true;
          scrim.hidden = true;
          trigger?.focus({ preventScroll: true });
        }
      },
    });
  }

  /// The phone sheet follows a drag on its head: 1:1, softer past the top, and a flick decides.
  function setUpDrag() {
    const { head, sheet } = panel;
    head.addEventListener("pointerdown", (event) => {
      if (!phone.matches || event.target.closest("button")) return;
      head.setPointerCapture(event.pointerId);
      cancelAnimationFrame(openness.frame);
      const height = sheet.getBoundingClientRect().height;
      const startY = event.clientY;
      const startValue = openness.value;
      let samples = [{ y: event.clientY, t: event.timeStamp }];
      const move = (moveEvent) => {
        let value = startValue - (moveEvent.clientY - startY) / height;
        if (value > 1) value = 1 + rubberband(value - 1, 1);
        openness.value = value;
        draw(value);
        samples = [...samples.slice(-4), { y: moveEvent.clientY, t: moveEvent.timeStamp }];
      };
      const end = () => {
        head.removeEventListener("pointermove", move);
        head.removeEventListener("pointerup", end);
        head.removeEventListener("pointercancel", end);
        const first = samples[0], last = samples[samples.length - 1];
        const pxPerSecond = last.t > first.t ? ((last.y - first.y) / (last.t - first.t)) * 1000 : 0;
        const velocity = -pxPerSecond / height;   // openness per second
        const projected = openness.value + project(-pxPerSecond) / height;
        toggle(projected > 0.5, velocity);
      };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", end);
      head.addEventListener("pointercancel", end);
    });
    setUpMove();
  }

  /// A wider window with a mouse: the panel moves where its head is dragged, kept inside the window, and stays there
  /// (this browser remembers it); a double click on the head puts it back by the button.
  let place = { x: 0, y: 0 };
  try { place = { x: 0, y: 0, ...JSON.parse(localStorage.getItem("homeswift.chatPlace") || "{}") }; } catch {}
  function setUpMove() {
    const { head, sheet } = panel;
    const movable = () => !phone.matches && !touch.matches;
    const put = (x, y) => {
      place = { x: Math.round(x), y: Math.round(y) };
      sheet.style.translate = place.x || place.y ? `${place.x}px ${place.y}px` : "";
    };
    /// Back inside the window, after it was resized or the panel opened somewhere else.
    const keepInside = () => {
      if (!movable()) { sheet.style.translate = ""; return; }
      put(place.x, place.y);
      const box = sheet.getBoundingClientRect(), margin = 8;
      put(place.x + Math.max(0, margin - box.left) - Math.max(0, box.right - (innerWidth - margin)),
        place.y + Math.max(0, margin - box.top) - Math.max(0, box.bottom - (innerHeight - margin)));
    };
    const save = () => { try { localStorage.setItem("homeswift.chatPlace", JSON.stringify(place)); } catch {} };
    head.addEventListener("pointerdown", (event) => {
      if (!movable() || event.button !== 0 || event.target.closest("button, a")) return;
      event.preventDefault();
      head.setPointerCapture(event.pointerId);
      sheet.classList.add("moving");
      const start = { x: event.clientX, y: event.clientY, place: { ...place } };
      const move = (moveEvent) => {
        put(start.place.x + moveEvent.clientX - start.x, start.place.y + moveEvent.clientY - start.y);
        keepInside();
      };
      const end = () => {
        sheet.classList.remove("moving");
        head.removeEventListener("pointermove", move);
        head.removeEventListener("pointerup", end);
        head.removeEventListener("pointercancel", end);
        save();
      };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", end);
      head.addEventListener("pointercancel", end);
    });
    head.addEventListener("dblclick", (event) => {
      if (!movable() || event.target.closest("button, a")) return;
      put(0, 0);
      save();
    });
    addEventListener("resize", () => { if (!sheet.hidden) keepInside(); });
    keepInside();
  }

  // ---- The conversation ---------------------------------------------------------------------------------

  let loaded = false;
  async function load() {
    if (loaded) return;
    loaded = true;
    try {
      // The conversation so far, then the run going on, if any.
      await follow(await api("/api/assistant/chat", { stream: true }));
    } catch (e) {
      loaded = false;
      showError(e.message);
    }
    renderControls();
  }

  function page() {
    const path = location.pathname.split("/").filter(Boolean);
    if (path[0] === "plugins" && path.length === 2 && document.querySelector('meta[name="homeswift-plugin"]')) return `plugin page of ${decodeURIComponent(path[1])}`;
    return path[0] || "status";
  }

  async function submit(text = panel.input.value.trim(), byVoice = false) {
    if (!text || running) return;
    panel.input.value = "";
    grow();
    spoken = byVoice;
    window.speechSynthesis?.cancel();
    running = true;
    renderControls();
    try {
      follow(await api("/api/assistant/chat", { method: "POST", body: { text, page: page() }, stream: true }));
    } catch (e) {
      running = false;
      renderControls();
      showError(e.message);
      // Not sent: the words come back to try again, unless something new was typed meanwhile.
      if (!panel.input.value) { panel.input.value = text; grow(); }
    }
  }

  async function stop() {
    try { await api("/api/assistant/chat/stop", { method: "POST", body: {} }); } catch (e) { showError(e.message); }
  }

  /// The answer's stop, from its button. A pause ends dictation and sends the words, and the voice's stop gives way to
  /// the answer's in the same corner: a tap meant for the first that lands on the second a moment later is not a stop.
  function stopUnlessJustDictated() {
    if (performance.now() - dictationEndedAt < 1000) return;
    stop();
  }

  async function reset() {
    if (running) await stop();
    try { await api("/api/assistant/chat", { method: "DELETE" }); } catch (e) { showError(e.message); return; }
    closeHistory();
    setItems([], false);
    usage = null;
    renderControls();
    panel.input.focus();
  }

  /// Reads a run's event stream: a snapshot, then items, text and the end.
  async function follow(response) {
    const own = session;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    running = true;
    renderControls();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        // Signed out meanwhile: what is left of the run is not drawn.
        if (own !== session) { reader.cancel().catch(() => {}); return; }
        buffer += decoder.decode(value, { stream: true });
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const event = frame.match(/^event: (.*)$/m)?.[1];
          const data = frame.match(/^data: (.*)$/m)?.[1];
          if (event && data) handle(event, JSON.parse(data));
        }
      }
    } catch (e) {
      if (own === session) showError(t("The connection dropped: {error}", { error: e.message }));
    }
    if (own !== session) return;
    running = false;
    renderControls();
  }

  function handle(event, data) {
    if (historyOpen && event !== "snapshot") closeHistory();
    switch (event) {
    case "snapshot": setItems(data.items, data.running); if (data.usage) usage = data.usage; break;
    case "item": items[data.index] = data.item; renderItem(data.index); break;
    case "delta": {
      const item = items[data.index];
      if (item) { item.text += data.text; scheduleText(data.index); }
      break;
    }
    case "done":
      usage = data.usage;
      if (spoken) speak(items.findLast((item) => item.kind === "assistant")?.text);
      spoken = false;
      break;
    }
  }

  // ---- Earlier conversations ----------------------------------------------------------------------------------
  // The bridge keeps each user's conversations (the open one and the 10 before it): New chat files the open one
  // away, and one picked here opens again where it was, the Assistant remembering it.

  let historyOpen = false;
  async function showHistory() {
    if (historyOpen) { closeHistory(); return; }
    historyOpen = true;
    panel.earlier.setAttribute("aria-expanded", "true");
    const list = el("div", { class: "chat-history", role: "region", "aria-label": t("Earlier chats") }, el("p", { class: "muted", text: t("Loading…") }));
    panel.log.replaceChildren(list);
    let chats;
    try { chats = await api("/api/assistant/chats"); } catch (e) { list.replaceChildren(el("p", { class: "chat-error", text: e.message })); return; }
    if (!historyOpen) return;
    const when = HomeswiftI18n.dateTimeFormat({ dateStyle: "medium", timeStyle: "short" });
    const rows = chats.map((chat) => {
      const row = el("div", { class: `chat-history-row${chat.current ? " current" : ""}` },
        el("button", { type: "button", class: "chat-history-open", onclick: () => openChat(chat) },
          el("strong", { text: chat.title }),
          el("span", { class: "muted", text: [when.format(new Date(chat.updated)), tn("{n} message", "{n} messages", chat.messages), chat.current ? t("open [chat]") : null].filter(Boolean).join(" · ") })),
        el("button", { type: "button", class: "chat-icon", "aria-label": t("Forget “{title}”", { title: chat.title }), title: t("Forget this chat"), text: "×", onclick: async () => {
          try { await api(`/api/assistant/chats/${encodeURIComponent(chat.id)}`, { method: "DELETE" }); } catch (e) { showError(e.message); return; }
          row.remove();
          if (chat.current) { setItems([], false); historyOpen = false; showHistory(); }
        } }));
      return row;
    });
    list.replaceChildren(el("h2", { text: t("Earlier chats") }),
      rows.length ? el("div", { class: "chat-history-list" }, rows) : el("p", { class: "muted", text: t("No chat yet. Each one you start is kept here, the last ten.") }),
      el("button", { actionIcon: "restore", type: "button", class: "link", text: t("Back to the chat"), onclick: closeHistory }));
  }

  async function openChat(chat) {
    if (running) await stop();
    if (!chat.current) {
      try { await api(`/api/assistant/chats/${encodeURIComponent(chat.id)}/open`, { method: "POST", body: {} }); } catch (e) { showError(e.message); return; }
    }
    closeHistory(false);
    loaded = false;
    usage = null;
    await load();
    panel.input.focus();
  }

  /// Back to the conversation; `redraw` false when another one is about to load.
  function closeHistory(redraw = true) {
    if (!historyOpen) return;
    historyOpen = false;
    panel.earlier.setAttribute("aria-expanded", "false");
    if (redraw) setItems(items, running);
  }

  // ---- Drawing the conversation --------------------------------------------------------------------------

  function setItems(next, isRunning) {
    items = next.slice();
    running = isRunning;
    nodes = [];
    panel.log.replaceChildren();
    if (!items.length) panel.log.append(welcome());
    items.forEach((_, index) => renderItem(index, false));
    renderControls();
    scrollToEnd(true);
  }

  /// Suggestions for an empty conversation.
  function welcome() {
    const suggestions = [t("Add a device for me"), t("What does my bridge run?"), t("Why is an accessory not responding?"), t("Turn off every light")];
    return el("div", { class: "chat-welcome" },
      sparkle(),
      el("h2", { text: t("What can I do for you?") }),
      el("p", { class: "muted", text: t("I can look at your bridge, set up a device with its plugin, or change a setting. I ask before I change anything.") }),
      el("div", { class: "chat-suggestions" }, suggestions.map((text) => el("button", { type: "button", text, onclick: () => submit(text) }))));
  }

  function renderItem(index, scroll = true) {
    const item = items[index];
    if (!item) return;
    panel.log.querySelector(".chat-welcome")?.remove();
    const node = itemNode(item);
    const old = nodes[index];
    if (old) old.replaceWith(node); else appendNode(node);
    nodes[index] = node;
    const group = node.parentElement?.closest(".chat-steps");
    if (group) paintSteps(group);
    renderControls();
    if (scroll) scrollToEnd();
  }

  // Streaming text is drawn once per frame, however many pieces arrive.
  const pendingText = new Set();
  function scheduleText(index) {
    if (!pendingText.size) requestAnimationFrame(() => {
      for (const i of pendingText) {
        const body = nodes[i]?.querySelector(".chat-text");
        if (body) body.replaceChildren(...markdown(items[i].text).childNodes);
      }
      pendingText.clear();
      scrollToEnd();
    });
    pendingText.add(index);
  }

  /// The tool steps between two messages, folded into one line ("11 steps · 1 failed") that opens to the list: the
  /// answer, not the steps, is what a person reads first. While one runs, the line says which.
  function appendNode(node) {
    if (!node.classList.contains("chat-step")) { panel.log.append(node); return; }
    let group = panel.log.lastElementChild?.classList.contains("chat-steps") ? panel.log.lastElementChild : null;
    if (!group) {
      group = el("details", { class: "chat-steps" }, el("summary", {}, el("span", { class: "chat-steps-text" })));
      panel.log.append(group);
    }
    group.append(node);
  }
  function paintSteps(group) {
    const steps = [...group.querySelectorAll(":scope > .chat-step")];
    const failed = steps.filter((step) => step.classList.contains("failed") || step.classList.contains("declined")).length;
    const running = steps.findLast((step) => step.classList.contains("running"));
    const text = running ? t("Working: {step}", { step: running.querySelector(".chat-step-title")?.textContent ?? "" })
      : [tn("{n} step", "{n} steps", steps.length), failed ? tn("{n} step failed", "{n} steps failed", failed) : null].filter(Boolean).join(" · ");
    group.querySelector(".chat-steps-text").textContent = text;
    group.classList.toggle("has-failed", failed > 0);
    group.classList.toggle("running", Boolean(running));
  }

  function itemNode(item) {
    switch (item.kind) {
    case "user":
      return el("div", { class: "chat-user" }, el("p", { text: item.text }));
    case "assistant":
      return el("div", { class: "chat-answer" }, el("div", { class: "chat-text md" }, ...markdown(item.text).childNodes));
    case "tool":
      return el("div", { class: `chat-step ${item.state}`, title: item.name },
        el("span", { class: "chat-step-mark", "aria-hidden": "true" }),
        el("span", {}, el("span", { class: "chat-step-title", text: item.title }), item.summary ? el("span", { class: "chat-step-summary", text: ` · ${item.summary}` }) : null),
        el("span", { class: "visually-hidden", text: ` ${{ running: t("(running)"), failed: t("(failed)"), declined: t("(not allowed)") }[item.state] ?? t("(done)")}` }));
    case "confirm":
      return confirmCard(item);
    case "setup":
      // A Setup the Assistant started, at a step the person finishes in the sheet: a password, a sign-in page, a button.
      return el("div", { class: "chat-setup" },
        el("p", { text: item.message ? t(item.message, item.values ?? {}) : t("This step continues in the Setup sheet.") }),
        el("button", { type: "button", class: "primary", actionIcon: "forward", text: t("Continue in the Setup sheet"),
          onclick: () => window.HomeswiftSetup?.resume(item) }));
    default:
      return el("p", { class: "chat-error", role: "alert", text: HomeswiftI18n.message(item.text) });
    }
  }

  /// The conversation as Markdown, to paste in a report when something went wrong: the messages, the steps and
  /// the changes asked for, without the tools' arguments or answers.
  function transcript() {
    const status = { running: t("(running)"), failed: t("(failed)"), declined: t("(not allowed)") };
    const lines = [`# ${t("Assistant")}${info.model ? ` · ${info.model}` : ""} · ${HomeswiftI18n.formatDate(new Date(), { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })}`, ""];
    for (const item of items) {
      switch (item.kind) {
      case "user": lines.push(`**${t("You")}:** ${item.text}`, ""); break;
      case "assistant": lines.push(`**${t("Assistant")}:** ${item.text}`, ""); break;
      case "tool": lines.push(`- ${item.title}${item.summary ? ` · ${item.summary}` : ""} \`${item.name}\` ${status[item.state] ?? t("(done)")}`); break;
      case "setup": lines.push(`- ${t("Continue in the Setup sheet")}: ${item.message ? t(item.message, item.values ?? {}) : ""}`.trimEnd()); break;
      case "confirm": lines.push(`- ${describe(item)} ${item.state === "pending" ? "" : item.state === "allowed" ? t("Allowed") : t("Not allowed")}`.trimEnd()); break;
      default: lines.push(`> ${HomeswiftI18n.message(item.text)}`, "");
      }
    }
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  let copiedTimer = null;

  /// The copy button as it is, or showing that it worked (a check, for two seconds).
  function showCopied(copied) {
    panel.copy.replaceChildren(icon(copied ? "check" : "copy"));
    panel.copy.setAttribute("aria-label", copied ? t("Copied") : t("Copy the conversation"));
  }

  async function copyConversation() {
    clearTimeout(copiedTimer);
    let note;
    if (!items.length) {
      note = t("Nothing to copy yet.");
    } else {
      try {
        await copyText(transcript());
        showCopied(true);
        note = t("Conversation copied: paste it where you report the problem.");
      } catch (e) {
        note = e.message;
      }
    }
    voiceNote = note;
    renderControls();
    // Only this note goes: one the mic wrote since stays.
    copiedTimer = setTimeout(() => {
      showCopied(false);
      if (voiceNote === note) { voiceNote = ""; renderControls(); }
    }, 2000);
  }

  /// A change the Assistant wants to make: what it is in words, the details on demand, and the choice.
  function confirmCard(item) {
    const pending = item.state === "pending";
    const answer = (allow) => async (event) => {
      event.currentTarget.closest(".chat-confirm").querySelectorAll("button").forEach((button) => { button.disabled = true; });
      try { await api("/api/assistant/chat/confirm", { method: "POST", body: { id: item.id, allow } }); } catch (e) { showError(e.message); }
    };
    const changes = changeList(item.preview);
    const details = el("details", {},
      el("summary", { text: changes ? t("The whole request") : item.preview !== undefined ? t("What would change") : t("Details") }),
      jsonView(changes ? item.arguments : item.preview ?? item.arguments));
    return el("div", { class: `chat-confirm ${item.state}` },
      el("div", { class: "chat-confirm-head" }, el("strong", { text: describe(item) }),
        pending ? null : el("span", { class: `pill status ${item.state === "allowed" ? "on" : "standby"}`, text: item.state === "allowed" ? t("Allowed") : t("Not allowed") })),
      el("p", { text: pending ? t("{title}. Nothing changes until you allow it.", { title: item.title }) : item.title }),
      changes,
      details,
      pending ? el("div", { class: "chat-confirm-actions" },
        el("button", { actionIcon: "close", type: "button", text: t("Don't allow"), onclick: answer(false) }),
        el("button", { actionIcon: "check", type: "button", class: "primary", text: t("Allow"), onclick: answer(true) })) : null);
  }

  /// What a config dry run would change, a line per setting with its new value; null for other previews.
  function changeList(preview) {
    if (!preview || !Array.isArray(preview.changes) || !preview.config) return null;
    const valueAt = (path) => path.match(/[^.[\]]+/g).reduce((value, key) => value?.[/^\d+$/.test(key) ? Number(key) : key], preview.config);
    const shown = (value) => value === undefined ? t("removed") : value === "__REDACTED__" ? t("(secret, kept)") : JSON.stringify(value);
    const lines = preview.changes.slice(0, 8).map((path) => el("li", {},
      el("code", { text: path.replace(/^platforms\[\d+\]\./, "") }), " ", el("span", { text: `→ ${shown(valueAt(path))}`.slice(0, 120) })));
    if (preview.changes.length > 8) lines.push(el("li", { class: "muted", text: tn("and {n} more", "and {n} more", preview.changes.length - 8) }));
    return lines.length ? el("ul", { class: "chat-changes" }, lines) : el("p", { class: "muted", text: t("Nothing would change.") });
  }

  /// A change in a sentence, from the tool and its arguments.
  function describe({ tool, arguments: args = {} }) {
    const settings = Object.keys(args.settings || {});
    switch (tool) {
    case "update_settings":
      if (args.accessories) return tn("Change the settings of one accessory?", "Change the settings of {n} accessories?", Object.keys(args.accessories).length);
      if (args.accessory) {
        return settings.length
          ? t("Change {settings} of {block}?", { settings: settings.join(", "), block: args.accessory })
          : t("Change the settings of {block}?", { block: args.accessory });
      }
      return settings.length
        ? t("Change {settings} of {block}?", { settings: settings.join(", "), block: args.plugin?.name || args.plugin?.platform })
        : t("Change the settings of {block}?", { block: args.plugin?.name || args.plugin?.platform });
    case "patch_config":
      return settings.length
        ? t("Change {settings} of {block}?", { settings: settings.join(", "), block: args.name || args.platform })
        : t("Change the settings of {block}?", { block: args.name || args.platform });
    case "update_config": return t("Replace the whole config.json? A backup is kept.");
    case "restore_config": return t("Restore config.json from {backup}?", { backup: args.backup });
    case "restart_bridge": return t("Restart homeswift? Connections drop for a few seconds.");
    case "set_security_accessory": return t("Set {characteristic} to {value} on {id}?", { characteristic: args.characteristic, value: JSON.stringify(args.value), id: args.id });
    default: return t("Allow {tool}?", { tool });
    }
  }

  function showError(text) {
    if (!panel) return;
    panel.log.append(el("p", { class: "chat-error", role: "alert", text }));
    scrollToEnd();
  }

  /// Keeps the newest line in view, unless the person scrolled up to read.
  function scrollToEnd(force = false) {
    const { log } = panel;
    if (force || log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight;
  }

  /// The send button turns into stop while the Assistant works; the glow turns around the panel meanwhile.
  function renderControls() {
    if (!panel) return;
    const { sheet, send, note, log } = panel;
    sheet.classList.toggle("working", running);
    sheet.classList.toggle("listening", listening());
    // Written down by the bridge: the voice is in, so stop has nothing left to do and the field waits for the words.
    const writing = Boolean(dictation?.writing);
    sheet.classList.toggle("transcribing", writing);
    panel.keep.disabled = writing;
    // The field shows what is said while the mic listens: typing there would be written over.
    panel.input.readOnly = listening();
    log.setAttribute("aria-busy", String(running));
    send.classList.toggle("stop", running);
    send.setAttribute("aria-label", running ? t("Stop") : t("Send"));
    send.title = running ? t("Stop") : t("Send (Enter)");
    const waiting = running && !items.some((item) => item.kind === "confirm" && item.state === "pending") && items[items.length - 1]?.kind !== "assistant";
    let thinking = log.querySelector(".chat-thinking");
    if (waiting && !thinking) log.append(thinking = el("p", { class: "chat-thinking", text: t("Thinking…") }));
    if (waiting) log.append(thinking);   // stays last
    if (!waiting) thinking?.remove();
    const provider = providerNames[info.provider] || info.provider || t("Assistant");
    const cost = usage && usage.cost != null && usage.cost > 0
      ? new Intl.NumberFormat(HomeswiftI18n.numberLocale, { style: "currency", currency: "USD", minimumFractionDigits: usage.cost < 0.01 ? 4 : 2, maximumFractionDigits: usage.cost < 0.01 ? 4 : 2 }).format(usage.cost) : null;
    note.textContent = dictation?.writing ? t("Writing down what you said…") : listening() ? t("Listening…") : voiceNote
      || (cost ? t("{provider} · {cost} so far. Changes always ask first.", { provider, cost }) : t("{provider}. Changes always ask first.", { provider }));
  }

  // ---- The model --------------------------------------------------------------------------------------------

  /// The provider's models (`/api/assistant/models`: `{ models: [{ id, name }], default, error? }`), asked once a page.
  let models = null;
  async function loadModels() {
    if (models) return models;
    try { models = await api("/api/assistant/models"); } catch (e) { return { models: [], error: e.message }; }
    showModel();
    return models;
  }

  /// The model under the title, by the provider's name for it when the list has one.
  function showModel() {
    if (!panel) return;
    const known = models?.models?.find((one) => one.id === info.model);
    panel.modelLabel.textContent = known?.name || info.model || "";
    panel.modelButton.setAttribute("aria-label", t("Model: {model}. Choose another", { model: known?.name || info.model || "" }));
  }

  /// The menu of models, the one answering ticked and the block's marked Default. A choice holds from the next message on.
  async function chooseModel(trigger, keyboard) {
    const listed = await loadModels();
    const list = [...(listed.models || [])];
    // A model the list does not name (a custom one in the block) stays choosable.
    for (const id of [info.model, info.defaultModel]) if (id && !list.some((one) => one.id === id)) list.unshift({ id });
    menu(trigger, [
      { heading: t("Model"), detail: listed.error ? t("The provider's list could not be read: {error}", { error: listed.error }) : providerNames[info.provider] || info.provider },
      ...list.map((one) => ({ label: one.name || one.id, count: one.id === info.defaultModel ? t("Default") : undefined, checked: one.id === info.model,
        onSelect: () => pickModel(one.id) })),
    ], { keyboard });
  }

  async function pickModel(id) {
    if (id === info.model) return;
    try {
      await api("/api/preferences", { method: "PUT", body: { assistantModel: id === info.defaultModel ? null : id } });
    } catch (e) { showError(e.message); return; }
    info.model = id;
    showModel();
  }

  // ---- Voice ------------------------------------------------------------------------------------------------

  // One dictation at a time: the browser's recognition, or the page's own recording for the bridge to write down. Each
  // has `original` (the field before it) and `stop(how)`: `send` sends what was said, `keep` leaves it in the field,
  // `discard` puts the field back as it was.
  let dictation = null;
  let dictationEndedAt = -Infinity;
  let voiceNote = "";
  const listening = () => Boolean(dictation);
  // iOS gives the microphone to one listener at a time: while recognition holds it, the waveform follows the speech.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  function setUpMic() {
    const { mic } = panel;
    if (!window.isSecureContext) {
      mic.classList.add("unavailable");
      mic.title = t("Voice needs HTTPS: turn on https in the HomeswiftUI settings, or open this page on localhost.");
    }
    // The mic gives way to the voice's row while it listens, so it only ever starts one.
    // A mouse starts on the press, so holding it down is push to talk. A finger starts on the tap (its click): Safari
    // lets a page listen only from a tap that ended, and a touch's press is not one, so it refused to start.
    // What pressed it: iOS Safari reports the click after a finger's tap as a mouse's, so the click goes by the press.
    let pressedWith = "";
    mic.addEventListener("pointerdown", (event) => {
      pressedWith = event.pointerType;
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      const pressedAt = event.timeStamp;
      startListening();
      // Held down and let go: push to talk. The mic is hidden by then, so the release is the window's. A click keeps
      // listening until stop, send or a pause.
      const release = (up) => {
        removeEventListener("pointerup", release);
        removeEventListener("pointercancel", release);
        if (up.type === "pointerup" && up.timeStamp - pressedAt > 400) stopListening("send");
      };
      addEventListener("pointerup", release);
      addEventListener("pointercancel", release);
    });
    mic.addEventListener("click", (event) => {
      // A mouse was handled on its press; a keyboard's Enter or Space below.
      const mouse = pressedWith === "mouse";
      pressedWith = "";
      if (mouse || event.detail === 0) return;
      startListening();
    });
    mic.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); startListening(); }
    });
  }

  function startListening() {
    if (!window.isSecureContext) {
      voiceNote = t("Voice needs HTTPS here: turn on https in Plugins › HomeswiftUI › Settings (or open the page on localhost).");
      renderControls();
      return;
    }
    // A press while an answer runs still listens: the words wait in the field until the answer is done.
    if (dictation) return;   // the last one is still finishing
    voiceNote = "";
    window.speechSynthesis?.cancel();
    transcribes() ? record() : recognize();
  }

  function stopListening(how) {
    dictation?.stop(how);
  }

  /// The voice's row takes the composer, a flat line at once until the microphone opens; a keyboard that started it
  /// lands on stop.
  function beginDictation(session) {
    dictation = session;
    panel.wave.start(() => -90);
    if (document.activeElement === panel.mic) panel.keep.focus();
    renderControls();
  }

  /// The voice's row goes, its focus back to the field. False when `session` ended already.
  function endDictation(session, note = "") {
    if (dictation !== session) return false;
    dictation = null;
    dictationEndedAt = performance.now();
    panel.wave.stop();
    voiceNote = note;
    if (panel.voice.contains(document.activeElement)) panel.input.focus();
    renderControls();
    return true;
  }

  const joined = (original, words) => words ? (original ? `${original} ${words}` : words) : original;

  /// What was said, into the field (or the field as it was), sent on when asked.
  function deliver(original, words, how) {
    panel.input.value = how === "discard" ? original : joined(original, words);
    grow();
    const send = how === "send" && Boolean(words);
    if (send && running) voiceNote = t("Your words are in the field: send them once the answer is done.");
    renderControls();
    const message = panel.input.value.trim();
    if (send && !running && message) submit(message, true);
  }

  /// How long a silence sends what was said: the browser's own end comes at the first breath.
  const silenceSends = 2000;

  /// The browser's recognition, its words in the field as they come. It listens through pauses: the browser ends a
  /// recognition at a short one, and the next starts at once, so a sentence is sent after two seconds of silence, or
  /// by the user's send or stop.
  function recognize() {
    let recognition = null;
    const session = { original: panel.input.value, how: "send", note: "", stopped: false, stop(how) {
      session.how = how;
      session.stopped = true;
      clearTimeout(quiet);
      how === "discard" ? recognition.abort() : recognition.stop();
    } };
    // What was heard: by the recognitions that ended (at a pause), and by the one listening. Safari on iOS often ends
    // without marking a result final, so the last words count either way.
    let before = "", heard = "", failed = false, speaking = false, restarted = false, quiet = null;
    const said = () => joined(before, heard.trim());
    let stopWave = () => {};
    const listen = () => {
      recognition = new Recognition();
      recognition.lang = voiceLanguage();
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.onresult = (event) => {
        if (session.how === "discard") return;
        let text = "";
        for (const result of event.results) {
          const transcript = result[0].transcript;
          // iOS repeats the earlier results inside the latest one in a continuous recognition.
          text = ios && text && transcript.trim().startsWith(text.trim()) ? transcript : text + transcript;
        }
        heard = text;
        panel.input.value = joined(session.original, said());
        grow();
        // Words, then two seconds without new ones: the sentence is done.
        clearTimeout(quiet);
        if (said()) quiet = setTimeout(() => { if (dictation === session && !session.stopped) session.stop("send"); }, silenceSends);
      };
      recognition.onerror = (event) => {
        // Our own stop or cancel: nothing to say.
        if (event.error === "aborted") return;
        // Silence after words, or a browser that will not listen again without a tap: what was said is sent.
        if (said() && (event.error === "no-speech" || (restarted && /not-allowed/.test(event.error)))) { session.stopped = true; return; }
        failed = true;
        session.note = event.error === "not-allowed" ? t("The browser did not allow the microphone for this page: allow it in the site's settings, then tap the mic again.")
          // Safari says so when Siri & Dictation is off, or when dictation is not offered where the page runs.
          : event.error === "service-not-allowed" ? t("Dictation is not available here. On an iPhone or iPad, turn on Enable Dictation in Settings › General › Keyboard; if this page was added to the Home Screen, try it in Safari.")
          : event.error === "audio-capture" ? t("No microphone was found.")
          : event.error === "network" ? t("Dictation could not reach its speech service. Check the connection and try again.")
          : event.error === "language-not-supported" ? t("Dictation does not support {language}: choose another Voice language from the Settings menu.", { language: recognition.lang })
          : event.error === "no-speech" ? t("Nothing was heard. Tap the mic and speak.") : t("Voice stopped: {error}.", { error: event.error });
      };
      // Whether a voice is heard, for the waveform where the page cannot open the microphone beside dictation.
      recognition.onspeechstart = () => { speaking = true; };
      recognition.onspeechend = () => { speaking = false; };
      recognition.onend = () => {
        if (dictation !== session) return;
        before = said();
        heard = "";
        speaking = false;
        // Ended by the browser at a pause after words: the next one listens on (the silence still sends them). Ended
        // before any, it is over, as the browser decided.
        if (!session.stopped && !failed && before) {
          restarted = true;
          try { listen(); return; } catch {}
        }
        clearTimeout(quiet);
        stopWave();
        if (!endDictation(session, session.note)) return;
        // A failure keeps what was heard in the field, unsent.
        deliver(session.original, before.trim(), failed && session.how === "send" ? "keep" : session.how);
      };
      recognition.start();
    };
    try {
      listen();
    } catch (e) {
      voiceNote = t("Voice did not start: {error}", { error: e.message });
      renderControls();
      return;
    }
    beginDictation(session);
    stopWave = waveBeside(session, () => speaking);
  }

  /// The waveform while the browser's recognition runs: the microphone's level, opened beside it. iOS gives the
  /// microphone to one of them at a time, so there, and wherever the page cannot open it, the bars follow whether a
  /// voice is heard. Returns what stops it.
  function waveBeside(session, speaking) {
    const { wave } = panel;
    const heard = () => speaking() ? -28 - Math.random() * 14 : -62 + Math.random() * 3;
    const current = () => dictation === session;
    if (ios || !navigator.mediaDevices?.getUserMedia) {
      wave.start(heard);
      return () => {};
    }
    // Made during the tap, before any wait: Safari starts an audio context only from one.
    const context = new AudioContext();
    let stream = null;
    // Its own microphone only: the waveform is the session's to stop (endDictation), and may be a newer one's by now.
    const release = () => {
      stream?.getTracks().forEach((track) => track.stop());
      context.close().catch(() => {});
    };
    HomeswiftCommon.openMicrophone().then(async (opened) => {
      stream = opened;
      if (!current()) return release();
      const { analyser } = await HomeswiftCommon.levelOf(context, stream);
      if (current()) wave.start(analyser);
    }).catch(() => { if (current()) wave.start(heard); });
    return release;
  }

  /// The page's own recording for the bridge: its level draws the waveform, its 16-bit samples wait here until stop,
  /// then go to the bridge to be written down.
  async function record() {
    const session = { original: panel.input.value, how: null, chunks: [], bytes: 0, writing: false, stop(how) {
      // Being written down: × lets the words go, ↑ sends them once they come.
      if (session.writing) {
        if (how === "discard") endDictation(session);
        else session.how = how;
        return;
      }
      if (session.how) return;
      session.how = how;
      // Still opening the microphone: it finishes once it is open.
      if (session.node || session.failed) finish(session);
    } };
    beginDictation(session);
    // Made during the tap, before any wait: Safari starts an audio context only from one.
    session.context = new AudioContext();
    HomeswiftCommon.talkWorklet(session.context);
    try {
      session.stream = await HomeswiftCommon.openMicrophone();
      if (session.how) return finish(session);
      const { node, analyser } = await HomeswiftCommon.listenTo(session.context, session.stream, { rate: VOICE_RATE, chunk: 100, onChunk: (data) => {
        if (session.how) return;
        session.chunks.push(new Uint8Array(data));
        session.bytes += data.byteLength;
        // The longest the bridge takes: what was said so far goes to the field.
        if (session.bytes >= VOICE_RATE * 2 * VOICE_SECONDS) session.stop("keep");
      } });
      session.node = node;
      if (session.how) return finish(session);
      panel.wave.start(analyser);
    } catch (error) {
      const refusal = HomeswiftCommon.microphoneRefusal(error);
      session.failed = refusal === "blocked" ? t("The browser did not allow the microphone for this page: allow it in the site's settings, then tap the mic again.")
        : refusal === "missing" ? t("No microphone was found.") : t("Voice did not start: {error}", { error: error?.message || String(error) });
      finish(session);
    }
  }

  /// Lets the microphone go, then has the bridge write down what was said: the row stays, its waveform still, until the
  /// words come.
  async function finish(session) {
    session.node?.port.close();
    session.stream?.getTracks().forEach((track) => track.stop());
    session.context?.close().catch(() => {});
    const short = session.bytes < VOICE_RATE * 2 * 0.3;
    if (session.failed || session.how === "discard" || short) {
      endDictation(session, session.failed || (session.how !== "discard" ? t("Nothing was heard. Tap the mic and speak.") : ""));
      return;
    }
    // One buffer for the request; the chunks go.
    const audio = new Uint8Array(session.bytes);
    let offset = 0;
    for (const chunk of session.chunks) { audio.set(chunk, offset); offset += chunk.length; }
    session.chunks = null;
    session.writing = true;
    panel.wave.freeze();
    // Stop, pressed from the keyboard, goes quiet: send is next.
    if (document.activeElement === panel.keep) panel.send.focus();
    renderControls();
    let words = "", note = "";
    try {
      ({ text: words } = await api("/api/assistant/transcribe", { method: "POST", body: { audio: HomeswiftCommon.base64(audio), sampleRate: VOICE_RATE, language: voiceLanguage() } }));
      words = (words || "").trim();
      if (!words) note = t("Nothing was heard. Tap the mic and speak.");
    } catch (error) {
      note = t("Voice transcription failed: {error}", { error: error.message });
    }
    // Discarded while it was written down: the words go.
    if (!endDictation(session, note) || !words) return;
    deliver(session.original, words, session.how);
  }

  /// An answer to a spoken message, read out: plain text, without Markdown's marks.
  function speak(text) {
    if (!text || !window.speechSynthesis) return;
    // Tables: the delimiter rows go, cells are read as a list.
    const plain = text.replace(/```[\s\S]*?```/g, "").replace(/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/gm, "").replace(/\s*\|\s*/g, ", ")
      .replace(/[*_`#>~]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
    const utterance = new SpeechSynthesisUtterance(plain);
    utterance.lang = voiceLanguage();
    speechSynthesis.speak(utterance);
  }

  // ---- The button in the header -----------------------------------------------------------------------------

  async function mount() {
    try {
      info = await api("/api/assistant");
    } catch { return; }
    if (!info.enabled) return;
    // The pages' own Assistant buttons (beside Status's Edit) appear now.
    document.dispatchEvent(new Event("homeswift-assistant"));
    const header = $("header");
    if (!header || document.querySelector(".chat-open")) return;
    const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl+K";
    trigger = el("button", {
      type: "button", class: "chat-open", "aria-expanded": "false", "aria-haspopup": "dialog", "aria-label": t("Assistant"), title: t("Ask the Assistant ({shortcut})", { shortcut }),
      "aria-keyshortcuts": "Meta+K Control+K", onclick: () => toggle(),
    }, sparkle());
    // It floats at the window's bottom right at every width, never in the header: the header is a bar of glass (a side
    // menu on a wide window, hidden in full screen), and fixed things inside it are placed in it, so the button lives in
    // #app (style.css floats it there). A page with its own (Status's and Energy's beside Edit, a phone's bar) hides it.
    ($("#app") ?? header).append(trigger);
    // Cmd+K (Ctrl+K elsewhere) opens the chat from anywhere, and closes it, as Glass UI's palette.
    document.addEventListener("keydown", (event) => {
      // Not from the sign-in screen: the button is in the hidden app then.
      if (!trigger?.isConnected || trigger.closest(".hidden") || document.querySelector("#app.hidden")) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k" && !event.isComposing) {
        event.preventDefault();
        toggle();
      }
    });
    phone.addEventListener("change", () => { if (isOpen()) { panel.scrim.hidden = !phone.matches; draw(openness.value); } });
  }

  /// Opens the chat with `text` typed in, for the person to finish and send.
  function ask(text) {
    toggle(true);
    panel.input.value = text;
    grow();
    setTimeout(() => { panel.input.focus(); panel.input.setSelectionRange(text.length, text.length); }, 60);
  }

  /// Signed out (app.js): the panel closes at once and forgets the conversation it shows, so whoever signs in next
  /// on this browser starts from their own.
  function signedOut() {
    session++;
    if (!panel) return;
    if (listening()) stopListening("keep");
    window.speechSynthesis?.cancel();
    cancelAnimationFrame(openness.frame);
    openness.value = 0;
    openness.velocity = 0;
    openness.target = 0;
    panel.sheet.hidden = true;
    panel.scrim.hidden = true;
    trigger?.setAttribute("aria-expanded", "false");
    closeHistory(false);
    items = [];
    nodes = [];
    running = false;
    usage = null;
    spoken = false;
    loaded = false;
    panel.input.value = "";
    panel.log.replaceChildren();
    renderControls();
  }

  /// The language chosen for voice, else the page's.
  const voiceLanguage = () => voiceChoice || HomeswiftI18n.locale || "en-US";

  window.HomeswiftChat = { mount, ask, signedOut, open: () => toggle(true), available: () => Boolean(info?.enabled) };
  // The UI's own page mounts it once signed in; a plugin page is signed in already.
  if (document.querySelector('meta[name="homeswift-plugin"]')) mount();
})();
