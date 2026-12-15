// Browser verification of the public explorer against its production runtime.
// node Scripts/design-system-check.mjs [screenshot directory]
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve, join, extname } from "node:path";

/// A value as a JavaScript literal for code run in the page: JSON, with the characters that could end a script or a
/// line early (<, >, /, U+2028, U+2029) escaped.
const literal = (value) => JSON.stringify(value).replace(/[<>\/\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const root = fileURLToPath(new URL("..", import.meta.url));
const out = resolve(process.argv[2] || "/tmp/homeswift-design-shots");
mkdirSync(out,{recursive:true});
const profile=mkdtempSync("/tmp/design-chrome-");
const requests=[];
const server=createServer((req,res)=>{
  // Mirror the public host: an iframe implementation must fail this check.
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests");
  res.setHeader("X-Frame-Options", "DENY");
  const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
  requests.push(pathname);
  const path=resolve(root,"site", "."+pathname+(pathname.endsWith("/")?"index.html":""));
  if(!path.startsWith(join(root,"site")+"/")){res.writeHead(403);res.end();return;}
  try{res.setHeader("Content-Type",({".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png"})[extname(path)]||"application/octet-stream");res.end(readFileSync(path));}
  catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,"127.0.0.1",done));
const base=`http://127.0.0.1:${server.address().port}`;
const chrome=spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",["--headless=new","--remote-debugging-port=9357",`--user-data-dir=${profile}`,"--hide-scrollbars","--no-first-run","about:blank"],{stdio:"ignore"});
const sleep=ms=>new Promise(done=>setTimeout(done,ms));
let socket;
try{
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch("http://127.0.0.1:9357/json/list")).json()).find((tab) => tab.type === "page"); } catch {}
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
    else if(message.method === "Log.entryAdded" && message.params.entry.level === "error") errors.push(message.params.entry);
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
      if (await evaluate(`!!document.querySelector(${literal(selector)})`)) { await sleep(200); return; }
      await sleep(100);
    }
    throw new Error(`Page did not render: ${path}`);
  };
  const shot = async (name, selector = "main") => {
    const clip = await evaluate(`(() => {
      const r = document.querySelector(${literal(selector)}).getBoundingClientRect();
      return { x: Math.max(0, r.x + scrollX), y: Math.max(0, r.y + scrollY), width: r.width, height: r.height, scale: 1 };
    })()`);
    if (["explorer", "characteristic", "dark"].includes(name)) clip.height = Math.min(clip.height, 1100);
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: selector !== ".menu", clip });
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
    console.log(`shot ${name}: ${Math.round(clip.width)} × ${Math.round(clip.height)}`);
  };
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
  await viewport(1440,1100);await appearance("light");
  await navigate("/design/", "#story-title");
  // A control in the Controls panel, by its label (which names its input). Defined again after each navigation.
  const installKnob = () => evaluate("window.knob=(name)=>[...document.querySelectorAll('#knobs .knob')].find(k=>k.querySelector('label').textContent===name)?.querySelector('input,select')");
  await installKnob();
  const waitFor = async expression => {for(let i=0;i<100;i++){if(await evaluate(expression))return;await sleep(25);}throw Error("Timed out: "+expression+"\n"+JSON.stringify(errors,null,2));};
  const canvas = expression => evaluate(`(()=>{const f=window;return (${expression})})()`);
  await waitFor("!!document.querySelector('.widget')");
  if(await evaluate("document.querySelectorAll('iframe').length"))throw Error("Public hosting blocks iframe previews");
  await shot("explorer", "body");
  await evaluate("location.hash='widget/light'");
  await waitFor("!!document.querySelector('.widget-light')");
  await evaluate("document.querySelector('#size-picker [data-size=medium]').click()");
  await waitFor("!!document.querySelector('.widget-light.size-medium .w-middle [role=slider]')");
  if (!await evaluate("document.querySelector('.light-shortcuts .swatches').firstElementChild.classList.contains('adaptive')")) throw Error("Adaptive Lighting must be the first shortcut");
  if (!await evaluate("getComputedStyle(document.querySelector('.light-shortcuts .swatches')).overflow === 'visible' && getComputedStyle(document.querySelector('.widget-light .w-middle')).overflow === 'visible'")) throw Error("Colour shortcut shadows must not be clipped");
  if (!await evaluate("document.querySelector('.widget-light .w-top .tile').getBoundingClientRect().width > 0")) throw Error("The accessory icon must remain visible");
  await shot("light-medium", "body");
  await appearance("dark");
  await evaluate("document.querySelector('.widget-light .level').dispatchEvent(new KeyboardEvent('keydown', {key:'End', bubbles:true}))");
  await waitFor("document.querySelector('.widget-light .level').getAttribute('aria-valuenow') === '100'");
  if (!await evaluate(`(() => {
    const slider = document.querySelector('.widget-light .level'), thumb = slider.querySelector('.level-thumb');
    const track = slider.getBoundingClientRect(), grip = thumb.getBoundingClientRect();
    const value = getComputedStyle(slider.querySelector('.level-text'));
    return grip.left >= track.left && grip.right <= track.right && value.color === 'rgb(255, 255, 255)' && value.right === '14px';
  })()`)) throw Error("Full brightness must keep its handle inside the track and its readout on the right");
  await shot("light-medium-full-dark", "body");
  await appearance("light");

  if(await evaluate("document.querySelectorAll('.story-link').length")!==268)throw Error("Incomplete story navigation");
  const checkBadges = async () => {
    const sizes = await evaluate("[...document.querySelectorAll('#size-picker button')].map(n=>{const r=n.getBoundingClientRect();return [r.width,r.height]})");
    if(sizes.length!==4 || sizes.some(([w,h])=>w<44||h<44||Math.abs(w-h)>.5))throw Error("Size badges need square 44px targets");
  };
  await checkBadges();
  await evaluate("document.querySelector('.story-link[href=\"#widget/climate\"]').focus()");
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});await sleep(100);
  if(!await evaluate("document.activeElement.matches('.story-link[aria-current=page]')"))throw Error("Story navigation lost desktop keyboard focus");
  const modes = await evaluate("[...knob('Target heater-cooler state').options].map(n=>n.textContent)");
  if(modes.join(',')!=="Auto (0),Heat (1),Cool (2)")throw Error("Mode names or raw values missing");
  const expected={gate:"garage-door",alarm:"security-system",switch:"toggle"};
  for(const story of await evaluate("HomeswiftDesignStories.widgets.map(w=>w.id)")){
    await evaluate(`location.hash=${literal(story)}`);await sleep(90);
    if(!await canvas("!!f.document.querySelector('.widget')"))throw Error("Missing widget "+story);
    const kind = await canvas(`f.HomeswiftWidgets.kindOf(f.HomeswiftDesignStories.widgets.find(w=>w.id===${literal(story)}).build()).kind`);
    const id = story.split("/")[1];
    if(kind!==(expected[id]||id))throw Error(`Wrong renderer ${story}: ${kind}`);
    for(const size of ["small","medium","large","xlarge"]){
      await evaluate(`document.querySelector('#size-picker [data-size=${size}]').click()`);await sleep(40);
      if(!await canvas(`!!f.document.querySelector('.widget.size-${size}')`))throw Error(`Missing ${size} for ${story}`);
    }
    if(story==='widget/camera')await waitFor("document.querySelector('.camera-still')?.naturalWidth > 0");
  }
  console.log("PASS: all 14 widget renderers in all four sizes");
  await evaluate("location.hash='characteristic/brightness'");await sleep(150);
  await shot("characteristic", "body");
  const ids=await evaluate("HomeswiftDesignCatalog.characteristics.map(c=>c.id)");
  for(const id of ids){
    await evaluate(`location.hash=${literal("characteristic/"+id)}`);await sleep(125);
    await waitFor(`document.querySelector('#fixture').textContent.includes('Design:${id}')`);
    await waitFor(`document.querySelector('.characteristic-demo')!==null`);
  }
  console.log("PASS: all "+ids.length+" characteristic stories render");
  await evaluate("location.hash='widget/light'");await sleep(150);
  await canvas("f.document.querySelector('.widget input[type=checkbox]').click()");await sleep(80);
  if(await evaluate("knob('On').checked"))throw Error("Production toggle did not update controls");
  if(!await evaluate("document.querySelector('#events').textContent.includes('On = false')"))throw Error("Write event missing");
  if(!await evaluate("document.querySelector('#last-event').textContent.includes('On = false')"))throw Error("Live action feedback missing");
  if(!await evaluate("document.querySelector('#preview').closest('.preview-card').contains(document.querySelector('#events'))"))throw Error("Events are detached from the canvas");
  await evaluate("document.querySelector('#event-details summary').click()");
  if(!await evaluate("document.querySelector('#event-details').open"))throw Error("Event log cannot open");
  await evaluate("document.querySelector('#clear-events').click()");
  if(await evaluate("document.querySelector('#event-count').textContent")!=="(0)")throw Error("Event count did not clear");
  await evaluate("(()=>{const n=knob('Brightness');n.value=43;n.dispatchEvent(new Event('change'));})()");await sleep(70);
  if(!await evaluate("document.querySelector('#fixture').textContent.includes('43')"))throw Error("Knob did not update");
  await evaluate("document.querySelector('#reset').click()");await sleep(70);
  if(await evaluate("knob('Brightness').value")!=="75")throw Error("Reset failed");
  const state = async value => {await evaluate(`document.querySelector('#state').value=${literal(value)};document.querySelector('#state').dispatchEvent(new Event('change'))`);await sleep(80);};
  await state("readonly");
  if(await canvas("!!f.document.querySelector('.widget input[type=checkbox]')"))throw Error("Read-only power is writable");
  await state("paused");
  if(!await canvas("!!f.document.querySelector('.widget.paused [inert]')"))throw Error("Paused controls not inert");
  await state("unavailable");
  await canvas("f.document.querySelector('.widget input[type=checkbox]').click()");await sleep(80);
  if(!await evaluate("document.querySelector('#events').textContent.includes('Rejected')"))throw Error("Failure missing from event log");
  if(!await canvas("f.document.querySelector('.widget input[type=checkbox]').checked"))throw Error("Failed write did not roll back");
  await state("normal");
  await canvas("f.document.querySelector('.menu-button').click()");await sleep(30);
  if(await canvas("f.document.querySelectorAll('.menu-choice-badge').length")!==4)throw Error("Missing size menu badges");
  await canvas("f.document.querySelector('.menu-choice-badge').click()");await sleep(80);
  if(await evaluate("document.querySelector('#size-picker [aria-pressed=true]').dataset.size")!=="small")throw Error("Size menu not connected");
  await evaluate("document.querySelector('#size-picker [data-size=xlarge]').click()");
  await evaluate("location.hash='characteristic/pairSetup'");await sleep(90);
  if(!await canvas("!!f.document.querySelector('.protocol-note')"))throw Error("Opaque protocol has an everyday control");
  await evaluate("document.querySelector('#search').value='nothingshouldmatchthis';document.querySelector('#search').dispatchEvent(new Event('input'))");
  if(await evaluate("document.querySelectorAll('.story-link').length")!==0)throw Error("Search filter failed");
  await evaluate("document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))");
  // Everyday words, HomeKit's service names and every spelling of a UUID find their story, widgets first.
  for (const [query, first] of [["thermostat", "#widget/climate"], ["lightbulb", "#widget/light"], ["garage", "#widget/gate"], ["door lock", "#widget/lock"], ["outlet", "#widget/switch"], ["00000025-0000-1000-8000-0026BB765291", "#widget/light"], ["00000025", "#widget/light"]]) {
    await evaluate(`document.querySelector('#search').value=${literal(query)};document.querySelector('#search').dispatchEvent(new Event('input'))`);
    if (await evaluate("document.querySelector('#stories .story-link')?.hash") !== first) throw Error(`Search for ${query} does not start with ${first}`);
  }
  await evaluate("document.querySelector('#search').value='';document.querySelector('#search').dispatchEvent(new Event('input'))");
  // A security target is set by the widget's hold, never straight from the Controls panel.
  await evaluate("location.hash='widget/lock'");await sleep(120);
  if(!await evaluate("knob('Lock target state').disabled"))throw Error("Lock target is writable from Controls");
  console.log("PASS: read-only, paused, failed write rollback, inline size menu, protocol fields and search");
  await evaluate("location.hash='foundations'");await sleep(70);await shot("foundations","body");
  await evaluate("location.hash='widget/climate';document.querySelector('#theme').click()");await sleep(150);await shot("dark","body");
  await viewport(393,1000);await evaluate("document.querySelector('#viewport').value='fit';document.querySelector('#viewport').dispatchEvent(new Event('change'))");await sleep(100);await shot("phone","body");
  if(await evaluate("document.querySelector('#story-browser').open"))throw Error("Mobile component list hides preview");
  await evaluate("document.querySelector('#story-browser summary').click()");
  if(!await evaluate("document.querySelector('#story-browser').open"))throw Error("Mobile component browser cannot open");
  await evaluate("document.querySelector('.story-link[href=\"#widget/light\"]').click()");await sleep(100);
  if(await evaluate("document.querySelector('#story-browser').open"))throw Error("Mobile component browser did not collapse after selection");
  if(await evaluate("document.activeElement.id")!=="story-title")throw Error("Mobile story selection did not focus the heading");
  await evaluate("(()=>{const input=knob('Brightness');input.value=62;input.dispatchEvent(new Event('change'));})()");
  // Choosing the already-selected story dismisses navigation without discarding edited demo values.
  await evaluate("document.querySelector('#story-browser summary').click();document.querySelector('.story-link[aria-current=page]').click()");
  if(await evaluate("document.querySelector('#story-browser').open") || await evaluate("document.activeElement.id")!=="story-title")throw Error("Current mobile story lost focus");
  if(await evaluate("knob('Brightness').value")!=="62")throw Error("Selecting the current story discarded demo values");
  await checkBadges();
  if(!await evaluate("[...document.querySelectorAll('#knobs input:not([type=checkbox]),#knobs select,.preview-toolbar select,#search,#language')].every(n=>parseFloat(getComputedStyle(n).fontSize)>=16)"))throw Error("Mobile fields are smaller than 16px");
  if(await evaluate("document.documentElement.scrollWidth>innerWidth"))throw Error("Phone overflow");
  for(const width of [320,393,768,1120]) {
    await viewport(width,1000);await sleep(50);
    if(await evaluate("document.documentElement.scrollWidth>innerWidth"))throw Error(`Layout overflow at ${width}`);
    if(width<700 && await evaluate("document.querySelector('#preview').getBoundingClientRect().top > 550"))throw Error("Mobile preview below the fold");
  }
  await viewport(393,1000);
  await evaluate("document.documentElement.style.fontSize='200%'");await sleep(100);
  if(await evaluate("parseFloat(getComputedStyle(document.querySelector('#search')).fontSize)")<32)throw Error("Explorer type does not scale");
  if(await evaluate("document.documentElement.scrollWidth>innerWidth"))throw Error("Text enlargement causes page overflow");
  await shot("large-text","body");
  await evaluate("document.documentElement.style.fontSize=''");
  console.log("PASS: keyboard focus, 44px targets, named modes, adjacent feedback and scalable mobile type");
  for(const lang of ["fr","es","pt"]){
    await navigate(`/design/?lang=${lang}#characteristic/brightness`,"#story-title");await sleep(150);
    const label=await evaluate("document.querySelector('#story-description').textContent");
    if(label.startsWith("The production"))throw Error("Missing translation "+lang);
    if((await canvas("f.document.documentElement.lang")).split("-")[0]!==lang)throw Error("Canvas language "+lang);
    await evaluate("document.querySelector('#search').value=document.querySelector('#story-title').textContent;document.querySelector('#search').dispatchEvent(new Event('input'))");
    if(!await evaluate("!!document.querySelector('.story-link[aria-current=page]')"))throw Error("Translated search failed "+lang);
  }
  if(requests.some(path=>path.startsWith('/api/')))throw Error("Demo contacted a real API");
  if(errors.length)throw Error(JSON.stringify(errors,null,2));
  console.log("PASS: controls, reset, themes, mobile, languages, isolated transport, no browser errors");
}finally{socket?.close();chrome.kill();await new Promise(done=>server.close(done));await sleep(250);rmSync(profile,{recursive:true,force:true});}
