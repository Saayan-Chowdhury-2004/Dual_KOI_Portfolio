const URL_ = "http://localhost:4175/";
const X = 1182;
const Y = Number(process.argv[2] || 82);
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
  await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 200 });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__lt = []; window.__et = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ s: Math.round(e.startTime), d: Math.round(e.duration) }); }).observe({ type: "longtask", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__et.push({ n: e.name, s: Math.round(e.startTime), d: Math.round(e.duration) }); }).observe({ type: "event", buffered: true, durationThreshold: 16 });
      window.__marks = [];
      for (const m of ["click"]) {}
    `,
  });
  await send("Network.clearBrowserCache");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Page.navigate", { url: URL_ });
  await new Promise((r) => setTimeout(r, 7000));

  const tStart = await evalx("Math.round(performance.now())");
  const beforeLt = JSON.parse(await evalx("JSON.stringify(window.__lt)") || "[]").length;
  await send("Profiler.start");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: X, y: Y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: X, y: Y, button: "left", clickCount: 1 });
  await new Promise((r) => setTimeout(r, 2500));
  const prof = await send("Profiler.stop");

  const et = JSON.parse(await evalx("JSON.stringify(window.__et)") || "[]").filter((e) => e.s >= tStart);
  const lt = JSON.parse(await evalx("JSON.stringify(window.__lt)") || "[]");
  const ltNew = lt.slice(beforeLt);
  console.log("click at y=" + Y);
  console.log("event timings:", JSON.stringify(et));
  console.log("long tasks:", JSON.stringify(ltNew));
  console.log("TBT in window:", Math.round(ltNew.reduce((a, e) => a + Math.max(0, e.d - 50), 0)), "ms");
  console.log("total long-task time:", ltNew.reduce((a, e) => a + e.d, 0), "ms");

  const p = prof.result && prof.result.profile;
  if (p) {
    const byId = new Map(p.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
    const self = new Map();
    const JS_URL = /\.js(:|$)/;
    const isJs = (n) => n && n.callFrame && JS_URL.test(n.callFrame.url || "");
    for (let i = 0; i < p.samples.length; i++) {
      let node = byId.get(p.samples[i]);
      if (!node) continue;
      const d = p.timeDeltas[i] || 0;
      const nativeName = !isJs(node) ? (node.callFrame.functionName || "native") : "";
      if (!isJs(node)) {
        let up = node;
        while (up && !isJs(up)) { const pid = parent.get(up.id); if (pid === undefined) { up = null; break; } up = byId.get(pid); }
        if (!up) { const k = `(top) ${nativeName}`; self.set(k, (self.get(k) || 0) + d); continue; }
        const cf = up.callFrame;
        const key = `[${nativeName}] ${cf.functionName || "(anon)"} @ ${(cf.url || "").split("/").pop()}:${cf.lineNumber + 1}`;
        self.set(key, (self.get(key) || 0) + d);
        continue;
      }
      const cf = node.callFrame;
      const key = `${cf.functionName || "(anon)"} @ ${(cf.url || "").split("/").pop()}:${cf.lineNumber + 1}`;
      self.set(key, (self.get(key) || 0) + d);
    }
    const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
    console.log("=== SELF TIME ATTRIBUTED (ms) ===");
    for (const [k, v] of rows) console.log((v / 1000).toFixed(1).padStart(8), k);
  }
  ws.close();
}
main().catch((e) => { console.error("ERR", e); process.exit(1); });
