const URL_ = "http://localhost:4175/";

async function pickPage() {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch("http://127.0.0.1:9222/json")).json();
    const p = list.find((t) => t.type === "page");
    if (p) return p.webSocketDebuggerUrl;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("no page target");
}

async function main() {
  const wsUrl = await pickPage();
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method) events.push(msg);
  });
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (method, params = {}) =>
    new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  const evalx = async (expr, awaitPromise = false) => {
    const r = await send("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise,
    });
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 200 });

  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__lt = [];
      window.__et = [];
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) window.__lt.push({ s: Math.round(e.startTime), d: Math.round(e.duration), name: e.name });
        }).observe({ type: "longtask", buffered: true });
      } catch (e) {}
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) window.__et.push({ n: e.name, s: Math.round(e.startTime), d: Math.round(e.duration), proc: Math.round(e.processingEnd - e.processingStart), delay: Math.round(e.processingStart - e.startTime), target: e.target && e.target.className ? String(e.target.className).slice(0,60) : (e.target && e.target.tagName) || "" });
        }).observe({ type: "event", buffered: true, durationThreshold: 16 });
      } catch (e) {}
    `,
  });

  await send("Network.clearBrowserCache");
  await send("Network.setCacheDisabled", { cacheDisabled: true });

  await send("Profiler.start");
  await send("Page.navigate", { url: URL_ });
  await new Promise((r) => setTimeout(r, 9000));
  const prof = await send("Profiler.stop");

  const lt = await evalx("JSON.stringify(window.__lt)");
  const et = await evalx("JSON.stringify(window.__et)");
  const longTasks = JSON.parse(lt || "[]");
  const eventTimings = JSON.parse(et || "[]");

  const total = longTasks.reduce((a, e) => a + Math.max(0, e.d - 50), 0);
  console.log("=== LONG TASKS ===");
  for (const e of longTasks) console.log(`${e.s}ms  dur=${e.d}ms  block=${Math.max(0, e.d - 50)}`);
  console.log("TBT =", Math.round(total), "ms over", longTasks.length, "long tasks");
  console.log("=== EVENT TIMING ===");
  for (const e of eventTimings) console.log(JSON.stringify(e));

  // Aggregate CPU profile: native self time attributed to nearest JS ancestor
  const p = prof.result && prof.result.profile;
  if (p) {
    const byId = new Map(p.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
    const totalDelta = p.timeDeltas.reduce((a, b) => a + b, 0);
    const self = new Map();
    const W0 = Number(process.env.W0 || 0) * 1000;
    const W1 = Number(process.env.W1 || 999999) * 1000;
    let cum = 0;
    const JS_URL = /\.js(:|$)/;
    const isJs = (n) => n && n.callFrame && JS_URL.test(n.callFrame.url || "");
    for (let i = 0; i < p.samples.length; i++) {
      let node = byId.get(p.samples[i]);
      if (!node) continue;
      const d = p.timeDeltas[i] || 0;
      const at = cum; cum += d;
      if (at < W0 || at > W1) continue;
      if (!isJs(node)) {
        const nativeName = node.callFrame.functionName || node.callFrame.url || "";
        let up = node;
        while (up && !isJs(up)) {
          const pid = parent.get(up.id);
          if (pid === undefined) { up = null; break; }
          up = byId.get(pid);
        }
        if (!up) { const k = `(top) ${nativeName || "native"}`; self.set(k, (self.get(k) || 0) + d); continue; }
        const cf = up.callFrame;
        const key = `${isJs(node) ? "" : "[" + (nativeName || "native") + "] "}${cf.functionName || "(anon)"} @ ${(cf.url || "").split("/").pop()}:${cf.lineNumber + 1}`;
        self.set(key, (self.get(key) || 0) + d);
        continue;
      }
      const cf = node.callFrame;
      const key = `${cf.functionName || "(anon)"} @ ${(cf.url || "").split("/").pop()}:${cf.lineNumber + 1}`;
      self.set(key, (self.get(key) || 0) + d);
    }
    const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 45);
    console.log("=== SELF TIME ATTRIBUTED TO JS CALLER (ms) — total", Math.round(totalDelta / 1000), "===");
    for (const [k, v] of rows) console.log((v / 1000).toFixed(1).padStart(8), k);
  }
  ws.close();
}

main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});
