const URL_ = "http://localhost:4175/";
async function pickPage() {
  const list = await (await fetch("http://127.0.0.1:9222/json")).json();
  return list.find((t) => t.type === "page").webSocketDebuggerUrl;
}
async function main() {
  const wsUrl = await pickPage();
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evalx = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__lt = []; window.__et = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ s: Math.round(e.startTime), d: Math.round(e.duration) }); }).observe({ type: "longtask", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__et.push({ n: e.name, s: Math.round(e.startTime), d: Math.round(e.duration), target: e.target && e.target.className ? String(e.target.className).slice(0,50) : (e.target&&e.target.tagName)||"" }); }).observe({ type: "event", buffered: true, durationThreshold: 16 });
      window.__frames = [];
      (function tick(t){ window.__frames.push(t); requestAnimationFrame(tick); })(performance.now());
    `,
  });
  await send("Network.clearBrowserCache");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Page.navigate", { url: URL_ });
  await new Promise((r) => setTimeout(r, 7000));

  // steady-state frame timing over 2s
  const f0 = await evalx("(window.__frames.length)");
  const t0 = await evalx("performance.now()");
  await new Promise((r) => setTimeout(r, 2000));
  const frames = JSON.parse(await evalx("JSON.stringify(window.__frames)") || "[]");
  const t1 = await evalx("performance.now()");
  const win = frames.filter((t) => t >= t0);
  const gaps = win.slice(1).map((t, i) => t - win[i]);
  gaps.sort((a, b) => b - a);
  console.log("steady-state frames in 2s:", win.length, "= " + (win.length / 2).toFixed(1), "fps");
  console.log("worst frame gaps ms:", gaps.slice(0, 8).map((g) => Math.round(g)).join(", "));
  const ltIdle = JSON.parse(await evalx("JSON.stringify(window.__lt)") || "[]").filter((e) => e.s >= t0);
  console.log("long tasks during idle 2s:", JSON.stringify(ltIdle));

  // find control buttons
  const btns = await evalx(`JSON.stringify([...document.querySelectorAll('.ms-floating-controls *')].filter(el=>el.tagName==='BUTTON'||el.tagName==='IMG'||el.getAttribute('role')==='button').map(el=>{const r=el.getBoundingClientRect();return {t:el.tagName, c:String(el.className).slice(0,50), x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2), w:Math.round(r.width)};}))`);
  console.log("controls:", btns);
  const list = JSON.parse(btns || "[]").filter((b) => b.w > 0);
  for (const b of list.slice(0, 6)) {
    const before = JSON.parse(await evalx("JSON.stringify(window.__et)") || "[]").length;
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: b.x, y: b.y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: b.x, y: b.y, button: "left", clickCount: 1 });
    await new Promise((r) => setTimeout(r, 1200));
    const et = JSON.parse(await evalx("JSON.stringify(window.__et)") || "[]");
    const fresh = et.slice(before);
    console.log(`click ${b.c || b.t} @${b.x},${b.y}:`, JSON.stringify(fresh.filter(e=>e.s>0)));
  }
  const marks = JSON.parse(await evalx("JSON.stringify(performance.getEntriesByType('mark').map(m=>({n:m.name,t:Math.round(m.startTime)})))") || "[]");
  console.log("--- transition marks ---");
  let pm = 0;
  for (const m of marks) { if (/transitionFrame/.test(m.n)) console.log(String(m.t).padStart(5), "(+" + String(m.t - pm).padStart(4) + ")", m.n); pm = m.t; }
  const ltAll = JSON.parse(await evalx("JSON.stringify(window.__lt)") || "[]");
  console.log("long tasks after clicks:", JSON.stringify(ltAll.filter((e) => e.s > t0)));
  ws.close();
}
main().catch((e) => { console.error("ERR", e); process.exit(1); });
