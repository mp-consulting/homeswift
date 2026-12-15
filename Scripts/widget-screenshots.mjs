// Retakes docs/images/widgets using demonstration fixtures and the production widget scripts/styles.
// A throwaway localhost server and headless Chrome: no bridge or physical device is contacted.
// Usage: node Scripts/widget-screenshots.mjs [output directory]
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const web = join(root, "Sources/HomeswiftUI/Web");
const out = resolve(process.argv[2] || join(root, "docs/images/widgets"));
const profile = mkdtempSync("/tmp/widget-chrome-");
mkdirSync(out, { recursive: true });
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/style.css"><script src="/i18n.js"></script>
<style>body{padding:0}main{max-width:1200px;margin:auto;padding:24px 16px}
.accessory-walls{width:100%}.page-head{margin-bottom:20px}</style>
<body><div id="app"><main id="view" class="accessory-walls"></main></div>
<script src="/common.js"></script><script src="/remote.js"></script>
<script src="/widgets.js"></script><script src="/groups.js"></script><script src="/home.js"></script><script src="/admin.js"></script><script src="/preview.js"></script></body></html>`;
const writes = [];
const server = createServer((request, response) => {
  try {
    const path = new URL(request.url, "http://localhost").pathname;
    if (path.startsWith("/api/")) {
      response.setHeader("Content-Type", "application/json");
      if (request.method === "GET") { response.end("{}"); return; }
      let body = "";
      request.on("data", (data) => { body += data; });
      request.on("end", () => { writes.push({ path, body: JSON.parse(body) }); response.end("{}"); });
      return;
    }
    const file = path === "/preview.js" ? join(root, "Scripts/fixtures/widgets.js")
      : path.startsWith("/site/") ? root + path : web + path;
    const types = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8",
      css: "text/css; charset=utf-8", svg: "image/svg+xml", png: "image/png" };
    response.setHeader("Content-Type", types[path.split(".").pop()] || "text/html; charset=utf-8");
    response.end(path === "/" ? html : readFileSync(file));
  } catch { response.writeHead(404); response.end(); }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new",
  "--remote-debugging-port=9351", `--user-data-dir=${profile}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let socket;
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch("http://127.0.0.1:9351/json/list")).json()).find((tab) => tab.type === "page"); } catch {}
    if (!target) await sleep(200);
  }
  if (!target) throw new Error("Headless Chrome did not start");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener("open", done));
  let sequence = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    // A reply to one of our requests (a numbered one still waiting), nothing else.
    const done = typeof message.id === "number" && pending.has(message.id) ? pending.get(message.id) : null;
    if (typeof done === "function") { pending.delete(message.id); done(message); }
    else if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails);
  });
  const send = (method, params = {}) => new Promise((done) => {
    const id = ++sequence;
    pending.set(id, done);
    socket.send(JSON.stringify({ id, method, params }));
  }).then((message) => {
    if (message.error) throw new Error(message.error.message);
    return message.result;
  });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const appearance = (theme) => send("Emulation.setEmulatedMedia", { features: [
    { name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" },
  ] });
  const viewport = (width, height = 1500) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  const navigate = async (path, selector) => {
    await send("Page.navigate", { url: base + path });
    for (let i = 0; i < 50; i++) {
      if (await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) { await sleep(200); return; }
      await sleep(100);
    }
    throw new Error(`Page did not render: ${path}`);
  };
  const open = async (mode, width = 1272) => {
    await viewport(width);
    await navigate(`/?mode=${mode}`, ".widget");
  };
  const shot = async (name, selector = "main") => {
    const clip = await evaluate(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: Math.max(0, r.x + scrollX), y: Math.max(0, r.y + scrollY), width: r.width, height: r.height, scale: 1 };
    })()`);
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: selector !== ".menu", clip });
    // Extra visual checks stay temporary unless the caller requested a preview directory.
    const directory = !process.argv[2] && (name.startsWith("site-") || name === "phone-dark" || name === "menu-phone") ? profile : out;
    writeFileSync(!process.argv[2] && name.startsWith("notifications") ? join(root, `docs/images/${name}.png`) : join(directory, `${name}.png`), Buffer.from(data, "base64"));
    console.log(`shot ${name}: ${Math.round(clip.width)} × ${Math.round(clip.height)}`);
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await appearance("light");
  for (const width of [375, 1272]) {
    await open("climate", width);
    const failed = await evaluate(`(() => {
      for (const tile of document.querySelectorAll('.widget-climate')) {
        const box=tile.getBoundingClientRect();
        const menu=tile.querySelector('.menu-button').getBoundingClientRect();
        for (const control of tile.querySelectorAll('.climate-dial, .setpoint, .climate-modes, .climate-airflow')) {
          const r=control.getBoundingClientRect(); if(!r.width || !r.height) continue;
          if(r.left<box.left || r.right>box.right+1 || r.top<box.top || r.bottom>box.bottom+1) return tile.className+' '+control.classList+' outside tile '+JSON.stringify({box:box.toJSON(),r:r.toJSON()});
          if(r.left<menu.right && r.right>menu.left && r.top<menu.bottom && r.bottom>menu.top) return tile.className+' '+control.classList+' overlaps menu '+JSON.stringify({r:r.toJSON(),menu:menu.toJSON()});
        }
        for(const button of tile.querySelectorAll('.round')) {
          const r=button.getBoundingClientRect(); if(Math.abs(r.width-r.height)>1) return 'non-circular button';
        }
      }
      return '';
    })()`);
    if(failed) throw Error(`Climate ${width}: ${failed}`);
    await evaluate(`document.querySelector('.size-large .climate-modes button').click()`);
    const targets = await evaluate(`document.querySelectorAll('.size-large .setpoint:not([hidden])').length`);
    if(targets!==2) throw Error('Auto must show both temperature targets');
    await evaluate(`document.querySelector('.size-medium .climate-dial').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);
    const target = await evaluate(`document.querySelector('.size-medium .climate-dial').getAttribute('aria-valuenow')`);
    if(Number(target)!==22) throw Error('Climate gauge keyboard target failed: '+target);
    await shot(`climate-${width}`);
  }
  console.log('PASS: climate sizes, menu clearance, round buttons, Auto targets and keyboard gauge');
  await evaluate(`document.querySelector('main').replaceChildren(HomeswiftWidgets.card(previewThermostat, {size:'medium'}))`);
  // Its power is the head's switch, as on other tiles.
  const power = `document.querySelector('.w-head > .switch input')`;
  if (!await evaluate(`document.querySelector('.climate-dial').getAttribute('role') === 'slider' && ${power}.checked === false`)) throw Error('Off thermostat must retain its target gauge and power switch');
  for (const value of [2, 0, 2]) {
    const start = writes.length;
    await evaluate(`${power}.click()`);
    for (let attempt = 0; writes.length === start && attempt < 50; attempt++) await sleep(20);
    const written = writes.slice(start);
    if (written.length !== 1 || written[0].body.characteristic !== 'Target Heating Cooling State' || written[0].body.value !== value) throw Error('Thermostat must toggle off and resume its supported cooling mode: '+JSON.stringify(written));
    if (!await evaluate(`${power}.checked === ${value !== 0} && document.querySelector('.widget').classList.contains('powered-off') === ${value === 0}`)) throw Error('Thermostat power appearance disagrees with its mode');
  }
  console.log('PASS: off thermostat gauge and power resume supported cooling mode');

  writes.length = 0;
  await open("phone", 393);
  await shot("phone");
  const geometry = await evaluate(`[...document.querySelectorAll('.widget')].map(node => ({
    size: node.classList.contains('size-medium') ? 'medium' : node.classList.contains('size-small') ? 'small' : 'large',
    width: node.offsetWidth, height: node.offsetHeight,
  }))`);
  const small = geometry.find((one) => one.size === "small"), medium = geometry.find((one) => one.size === "medium");
  if (small.width !== medium.width || Math.abs(medium.height - (2 * small.height + 10)) > 1) throw new Error("Compact/tall alignment failed");
  await open("sizes");
  await shot("sizes");
  const natural = await evaluate("({rows:+document.querySelector('.size-xlarge').style.getPropertyValue('--card-rows'),height:document.querySelector('.size-xlarge').offsetHeight})");
  if (natural.rows >= 5) throw new Error('Sparse XL light still reserves five rows');
  await evaluate("(()=>{const extra=document.createElement('div');extra.id='optional-preview-control';extra.style.height='180px';document.querySelector('.size-xlarge .w-body').append(extra)})()");
  await sleep(150);
  if (await evaluate("document.querySelector('.size-xlarge').offsetHeight") <= natural.height) throw new Error('XL did not grow for optional controls');
  await evaluate("document.getElementById('optional-preview-control').remove()");
  await sleep(150);
  if (await evaluate("document.querySelector('.size-xlarge').offsetHeight") !== natural.height) throw new Error('XL did not shrink after optional controls disappeared');
  if (await evaluate("!!document.querySelector('.widget-measuring')")) throw new Error('Measurement copy was left on the page');
  // The battery tile at each size, light and dark; a tap opens All controls (it is read only).
  await open("battery");
  await evaluate("document.querySelector('.wall.battery-small .w-hit').click()");
  await sleep(250);
  if (!(await evaluate("!!document.querySelector('dialog.widget-sheet[open]')"))) throw new Error('Battery tile tap did not open All controls');
  await evaluate("document.querySelector('dialog.widget-sheet').close()");
  for (const [theme, suffix] of [["light", ""], ["dark", "-dark"]]) {
    await appearance(theme);
    await open("battery");
    for (const size of ["small", "medium", "large", "xlarge"]) await shot(`battery-${size}${suffix}`, `.wall.battery-${size} .widget`);
  }
  await appearance("light");
  // Power stations retain their output controls and share the liquid battery at every size.
  for (const width of [375, 1272]) {
    await open("station", width);
    for (const [value, tone] of [[0, "low"], [25, "medium"], [72, "high"], [100, "high"]]) {
      await evaluate(`HomeswiftWidgets.event({ id: "station", characteristic: "Battery Level", value: ${value} })`);
      const readings = await evaluate(`[...document.querySelectorAll('.battery-gauge')].map(g => ({value: g.getAttribute('aria-valuenow'), tone: g.dataset.charge, transform: g.closest('.widget').querySelector('.bat-liquid').style.transform}))`);
      if (readings.length !== 4 || readings.some(g => +g.value !== value || g.tone !== tone || g.transform !== `translateY(${100-value}%)`)) throw Error('Battery level/colour mismatch');
    }
    await evaluate(`HomeswiftWidgets.event({ id: "station", characteristic: "Charging State", value: 2 })`);
    if (await evaluate(`!!document.querySelector('.battery-graphic.charging')`)) throw Error('Not chargeable shown as charging');
    await evaluate(`HomeswiftWidgets.event({ id: "station", characteristic: "Battery Level", value: 25 })`);
    const overflow = await evaluate(`[...document.querySelectorAll('.battery-gauge')].some(g => { const a=g.getBoundingClientRect(), b=g.closest('.widget').getBoundingClientRect(); return a.bottom > b.bottom || a.right > b.right; })`);
    if (overflow) throw Error('Battery gauge exceeds tile');
    if (await evaluate(`[...document.querySelectorAll('.bat-wave')].some(w => getComputedStyle(w).animationName !== 'none')`)) throw Error('Battery ignores reduced motion');
    if (width === 375) await shot('battery-station');
  }
  console.log('PASS: battery fill, colour, charging state and station sizes');
  // Sensors and a remote: a press lights its key and names it in the status line, and pressed twice the same way it
  // counts twice (the event repeats its value).
  await open("sensors");
  const press = (n, value) => evaluate(`HomeswiftWidgets.event({ id: "remote", subtype: "button:${n}", characteristic: "Programmable Switch Event", value: ${value} })`);
  await press(2, 1);
  await sleep(30);
  if (!(await evaluate("document.querySelector('.remote-sizes .size-large .remote-key:nth-child(2)').classList.contains('pressed')"))) throw new Error("A remote's press did not light its key");
  if (!(await evaluate("document.querySelector('.remote-sizes .size-medium').textContent.includes('Button 2 · Double press')"))) throw new Error("A remote's press is not in its status line");
  await shot("sensors", ".wall.sensors");
  await shot("remote", ".wall.remote-sizes");
  // The Weather plugin's accessory at small, medium and large.
  await open("weather");
  await shot("weather", ".wall.weather-sizes");
  // Every condition the Weather plugin reports, its sky by day and by night.
  await open("skies");
  await shot("skies-day", ".wall.skies-day");
  await shot("skies-night", ".wall.skies-night");
  console.log('PASS: XL fits its contents and grows/shrinks with optional controls');
  if (process.argv[2]) { await open("sizes", 1272); await shot("s-m-l-xl", ".wall"); }
  await open("wall");
  await shot("wall");

  // Check actual handlers against the fixture server, including the click emitted when a hold is released.
  await evaluate("document.querySelector('[data-id=pendant] .w-hit').click()");
  await sleep(50);
  if (writes.length !== 1 || writes[0].body.value !== false) throw new Error("Tall light toggle failed");
  await evaluate("document.querySelector('[data-id=gate]').scrollIntoView({block:'center'})");
  const point = await evaluate(`(() => {
    const r = document.querySelector('[data-id=gate] .w-hit').getBoundingClientRect();
    return { x: r.x + 20, y: r.y + 20 };
  })()`);
  const mouse = (type, at = point) => send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  await mouse("mousePressed"); await sleep(100); await mouse("mouseReleased");
  if (writes.length !== 1) throw new Error("Gate opened on a short tap");
  await mouse("mousePressed"); await sleep(1100); await mouse("mouseReleased"); await sleep(100);
  if (writes.length !== 2 || writes[1].body.value !== 0) throw new Error("Completed gate hold must send just one open command");
  await evaluate("document.querySelector('[data-id=sensor] .w-hit').click()");
  if (!await evaluate("!!document.querySelector('dialog[open] .widget-full')")) throw new Error("Full controls missing");
  console.log("PASS: tile alignment, light toggle, short tap, completed hold, full controls");

  for (const mode of ["sizes-more", "paused", "sheet", "edit", "adaptive"]) {
    await open(mode);
    await shot(mode, mode === "sheet" ? "dialog" : mode === "adaptive" ? ".widget" : "main");
  }
  // The expanded purifier keeps its options and menu in separate lanes at both widths.
  for (const width of [1000, 375]) {
    await open("sizes-more", width);
    await evaluate(`(() => {
      const a = structuredClone(previewAccessories.find(a => a.id === 'purifier'));
      document.querySelector('main').replaceChildren(HomeswiftWidgets.card(a, {size:'xlarge'}));
      document.querySelector('.widget').style.width = '100%';
    })()`);
    const footer = await evaluate(`(() => {
      const menu = document.querySelector('.w-footer .menu-button').getBoundingClientRect();
      const chips = document.querySelector('.w-footer .chips').getBoundingClientRect();
      const body = document.querySelector('.w-body').getBoundingClientRect();
      const last = document.querySelector('.w-body > :last-child').getBoundingClientRect();
      return {circle:menu.width === menu.height, gap:menu.left - chips.right, full:Math.abs(body.right-last.right)<1};
    })()`);
    if (!footer.circle || footer.gap < 8 || !footer.full) throw new Error('Purifier footer spacing failed');
    if (width === 375) await shot('purifier-footer-phone', '.widget');
  }
  console.log('PASS: purifier footer circle, separation and full-width body at desktop and phone widths');
  await open("wall");
  await evaluate(`(() => {
    const a = structuredClone(previewAccessories.find(a => a.id === 'pendant'));
    a.mirroredFrom = 'Apple Home';
    document.querySelector('main').replaceChildren(HomeswiftWidgets.card(a, {size:'xlarge', actions:()=>[]}));
  })()`);
  await shot("wingman-adaptive", ".widget");
  await open("edit");
  await evaluate("document.querySelectorAll('.widget').forEach(n=>n.append(HomeswiftCommon.el('button',{class:'resize-handle',text:'◢','aria-label':'Resize'})))");
  await shot("grid-editing");
  await open("wall");
  await evaluate(`(async () => {
    delete window.PushManager;
    const settings = {
      channels: Object.fromEntries(['webhook','ntfy','pushover','telegram','browser'].map(k=>[k,{enabled:false}])),
      subscriptions: [], dailyDigestTime: '08:00', assistant: false,
      // NotificationEvent's names and labels, as /api/notifications lists them.
      events: [['bridgeStarted','Homeswift started'],['bridgeStopped','Homeswift stopped'],['pluginError','A plugin reported an error'],['accessoryOffline','An accessory stopped responding'],['energyInsight','Something stands out in the energy use'],['sceneFailed','An automation failed'],['automationMessage','A message from an automation'],['backupFailed','The scheduled backup failed'],['backupSucceeded','The scheduled backup was saved'],['dailyDigest','Daily digest from the Assistant']].map(([name,label])=>({name,label,enabled:!['dailyDigest','backupSucceeded'].includes(name)}))
    };
    const context = {views:{}, api:async()=>settings, show:(main,...nodes)=>main.replaceChildren(...nodes),
      pageHead:(title,subtitle)=>HomeswiftCommon.el('div',{class:'page-head'},HomeswiftCommon.el('h1',{text:title}),HomeswiftCommon.el('p',{text:subtitle}))};
    HomeswiftHome.install(context);
    // A tab of Settings, under its row of pages.
    await HomeswiftHome.notificationsView(document.querySelector('main'), HomeswiftAdmin.subnav('notifications'));
  })()`);
  await shot("notifications");
  // Its History view: the Notification History, with one of each outcome.
  await evaluate(`(async () => {
    const at = (minutes) => new Date(Date.UTC(2026, 4, 12, 19, 30) - minutes * 60000).toISOString();
    const entries = [
      {ts: at(3), event: 'automationMessage', automation: 'Power limit warning', automationId: 'demo', title: 'Power close to the limit', message: 'The house is drawing more than 27 A. Turn something off.', outcome: 'sent', channels: [{channel: 'browser', ok: true}, {channel: 'ntfy', ok: true}]},
      {ts: at(41), event: 'pluginError', subject: 'Demo Lights', title: 'Demo Lights: error', message: 'Could not reach the hub at 192.0.2.10: timed out', outcome: 'cooldown', earlier: at(52)},
      {ts: at(52), event: 'pluginError', subject: 'Demo Lights', title: 'Demo Lights: error', message: 'Could not reach the hub at 192.0.2.10: timed out', outcome: 'partlySent', channels: [{channel: 'browser', ok: true}, {channel: 'ntfy', ok: false, error: 'HTTP 500'}]},
      {ts: at(118), event: 'accessoryOffline', title: 'Hallway Lamp is not responding', message: 'Hallway Lamp has answered No Response for 5 minutes.', outcome: 'sent', channels: [{channel: 'browser', ok: true}]},
      {ts: at(240), event: 'test', title: 'Test notification', message: 'Notifications from Homeswift are working.', outcome: 'failed', channels: [{channel: 'ntfy', ok: false, error: 'HTTP 403'}]},
      {ts: at(300), event: 'bridgeStarted', title: 'Homeswift started', message: 'Homeswift is running with 24 accessories.', outcome: 'noChannel'},
    ];
    const settings = {events: [['bridgeStarted','Homeswift started'],['pluginError','A plugin reported an error'],['accessoryOffline','An accessory stopped responding'],['automationMessage','A message from an automation']].map(([name,label])=>({name,label,enabled:true}))};
    const context = {views:{}, api:async(path)=>path.includes('/history') ? {total: entries.length, entries, kept: entries.length, days: 14, counts: {outcomes: {sent: 2, partlySent: 1, failed: 1, noChannel: 1, cooldown: 1}, events: {automationMessage: 1, pluginError: 2, accessoryOffline: 1, test: 1, bridgeStarted: 1}}} : settings, show:(main,...nodes)=>main.replaceChildren(...nodes),
      pageHead:(title,subtitle)=>HomeswiftCommon.el('div',{class:'page-head'},HomeswiftCommon.el('h1',{text:title}),HomeswiftCommon.el('p',{text:subtitle}))};
    HomeswiftHome.install(context);
    await HomeswiftHome.notificationsView(document.querySelector('main'), HomeswiftAdmin.subnav('notifications'), 'history');
  })()`);
  await shot("notifications-history");
  await open("wall");
  await evaluate(`(() => {
    const layout = {groups: []};
    window.releaseGroups = HomeswiftGroups.mount({all: previewAccessories.map(a => ({...a, room: "Living room"})), rooms: ["Living room", "Bedroom"], layout, persist: async () => {}, refresh: () => {}, setGroupRoom: async () => {}});
    const card = releaseGroups.card({id:'group:preview',name:'Living room lights',members:['spots','pendant']}, false);
    document.querySelector('main').replaceChildren(HomeswiftCommon.el('div', {class:'wall'}, card));
  })()`);
  await shot("group-controls", ".accessory-group");
  // Lights grouped look like one light: its brightness and colours, a change written to each of them.
  const groupLook = await evaluate("({sliders: [...document.querySelectorAll('.accessory-group [role=slider]')].map(n=>n.getAttribute('aria-label')), swatches: document.querySelectorAll('.accessory-group .swatches > *').length, light: document.querySelector('.accessory-group').classList.contains('widget-light')})");
  if (!groupLook.light || !groupLook.sliders.includes('Brightness') || !groupLook.swatches) throw new Error('Grouped lights must be drawn as a light, with its brightness and colours');
  const groupWriteStart = writes.length;
  await evaluate(`(async () => {
    const brightness = [...document.querySelectorAll('.accessory-group [role=slider]')].find(n=>n.getAttribute('aria-label')==='Brightness');
    brightness.dispatchEvent(new KeyboardEvent('keydown', {key:'End', bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve, 600));
  })()`);
  const groupWrites = writes.slice(groupWriteStart);
  if (groupWrites.length !== 2 || groupWrites.some(w=>w.body.characteristic !== 'Brightness' || w.body.value !== 100)) throw new Error('Group brightness must be written to both lights');
  console.log('PASS: grouped lights drawn as one light, its brightness written to both');
  await evaluate(`(() => {
    releaseGroups.edit(['spots', 'pendant']);
  })()`);
  // The dialog fades in: wait for the end of its animations, or the shot is taken half transparent.
  await evaluate("Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))");
  await sleep(100);
  await shot("group-picker", "dialog");
  await open("wall");
  await evaluate(`(() => {
    const accessory = previewAccessories.find(a=>a.id==='pendant');
    accessory.supportsIdentify = false;
    document.querySelector('main').replaceChildren(HomeswiftWidgets.card(accessory));
    document.querySelector('.menu-button').click();
  })()`);
  if (await evaluate("[...document.querySelectorAll('[role=menuitem]')].some(n=>n.textContent==='Identify')")) throw new Error('Unsupported accessory exposes Identify');
  await evaluate(`(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true}));
    const accessory = previewAccessories.find(a=>a.id==='pendant');
    accessory.supportsIdentify = true;
    document.querySelector('main').replaceChildren(HomeswiftWidgets.card(accessory));
    document.querySelector('.menu-button').click();
  })()`);
  if (!await evaluate("[...document.querySelectorAll('[role=menuitem]')].some(n=>n.textContent==='Identify')")) throw new Error('Supported accessory is missing Identify');
  console.log('PASS: Identify is offered only for accessories with a handler');
  await open("phone", 393);
  await viewport(393, 852);
  await evaluate("HomeswiftCommon.tabBar({active:'/accessories'}); document.querySelector('.mobile-nav-toggle').click()");
  await shot("mobile-navigation", ".mobile-nav-panel");
  await open("wall");
  await evaluate("document.querySelector('[data-id=pendant] .menu-button').click()");
  const badges = await evaluate("[...document.querySelectorAll('.menu-choice-badge')].map(node => ({label:node.textContent,checked:node.getAttribute('aria-checked'),width:node.offsetWidth,height:node.offsetHeight}))");
  if (badges.length !== 4 || badges.map(one => one.label).join(',') !== 'S,M,L,XL' || badges[1].checked !== 'true' || badges.some(one => one.width !== badges[0].width || one.height !== badges[0].height || one.height < 32)) throw new Error('Size segmented control failed');
  await evaluate("document.querySelector('.menu-choice-badge').focus()");
  await send("Input.dispatchKeyEvent", {type:"keyDown", key:"ArrowRight", code:"ArrowRight"});
  if (await evaluate("document.activeElement.textContent") !== 'M') throw new Error('Size badge keyboard navigation failed');
  await evaluate("document.querySelector('.menu-choice-badge[aria-label=\"Extra large\"]').click()");
  if (!await evaluate("!!document.querySelector('[data-id=pendant].size-xlarge')")) throw new Error('XL menu selection failed');
  console.log('PASS: four equal size segments, selected state, keyboard navigation and XL selection');
  await sleep(250);
  await evaluate("document.querySelector('[data-id=pendant] .menu-button').click()");
  await evaluate("document.querySelector('.menu:not(.closing)').focus()");
  await sleep(300); // past the menu's entrance, so the shot is not taken half faded in
  await shot("menu", ".menu");
  if (process.argv[2]) {
    await open("phone", 393);
    await evaluate("document.querySelector('[data-id=pendant] .menu-button').click()");
    await evaluate("document.querySelector('.menu:not(.closing)').focus()");
    const phoneBadges = await evaluate("[...document.querySelectorAll('.menu-choice-badge')].map(node => [node.offsetWidth,node.offsetHeight])");
    if (phoneBadges.length !== 4 || phoneBadges.some(([width,height]) => width !== phoneBadges[0][0] || height !== phoneBadges[0][1])) throw new Error('Phone size segments must be equal');
    await sleep(300);
    await shot("menu-phone", ".menu");
  }
  await open("slide");
  const cover = await evaluate(`(() => {
    const r = document.querySelector('[data-id=cover] .w-hit').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height * .7 };
  })()`);
  await mouse("mousePressed", cover);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cover.x, y: cover.y - 45, button: "left", buttons: 1 });
  await shot("slide", ".widget");
  await mouse("mouseReleased", { x: cover.x, y: cover.y - 45 });

  for (const width of [320, 768, 1280]) {
    await open("phone", width);
    if (await evaluate("document.documentElement.scrollWidth > innerWidth")) throw new Error(`Widgets overflow at ${width}px`);
  }
  await appearance("dark");
  await open("phone", 393);
  await shot("phone-dark");
  await appearance("light");
  for (const width of [393, 1280]) {
    await viewport(width);
    await navigate("/site/index.html", ".house .w");
    if (await evaluate("document.documentElement.scrollWidth > innerWidth")) throw new Error(`Website overflows at ${width}px`);
    await shot(`site-${width}`, ".house");
  }
  await navigate("/site/bridge.html", ".stage .wall .w");
  await shot("site-bridge", ".stage .wall");
  if (errors.length) throw new Error(JSON.stringify(errors));
} finally {
  socket?.close(); chrome.kill(); server.close();
  await new Promise((done) => chrome.exitCode !== null || chrome.signalCode !== null ? done() : chrome.once("exit", done));
  rmSync(profile, { recursive: true, force: true });
}
