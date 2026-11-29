const URL_ = "http://localhost:4175/";
const THROTTLE = Number(process.argv[2] || 1); // cpu slowdown multiplier
const LABEL = process.argv[3] || "";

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
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (method, params = {}) =>
    new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  const evalx = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  const errs = [];
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === "Runtime.exceptionThrown") errs.push(String(m.params.exceptionDetails.text) + " " + (m.params.exceptionDetails.exception?.description || ""));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errs.push("console.error: " + m.params.args.map(a => a.value || a.description).join(" "));
  });
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__lt = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ s: Math.round(e.startTime), d: Math.round(e.duration) }); }).observe({ type: "longtask", buffered: true });
    `,
  });
  await send("Network.clearBrowserCache");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  if (THROTTLE > 1) await send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });

  const t0 = Date.now();
  await send("Page.navigate", { url: URL_ });
  await new Promise((r) => setTimeout(r, 9000));
  const state = await evalx(`JSON.stringify({
    title: document.title,
    koiLayer: !!document.getElementById('layer-koi'),
    canvases: document.querySelectorAll('canvas').length,
    canvasW: (document.getElementById('canvas-koi')||{}).width,
    canvasH: (document.getElementById('canvas-koi')||{}).height,
    loader: !!document.getElementById('koi-loading-screen'),
    controls: document.querySelectorAll('.ms-floating-controls img').length,
    lt: window.__lt,
    vis: document.visibilityState,
    hasFocus: document.hasFocus(),
    dcl: (performance.getEntriesByType('navigation')[0]||{}).domContentLoadedEventEnd,
  })`);
  console.log("LABEL", LABEL, "THROTTLE", THROTTLE);
  console.log(state);
  const lt = JSON.parse(state || "{}").lt || [];
  console.log("TBT", Math.round(lt.reduce((a, e) => a + Math.max(0, e.d - 50), 0)), "ms; tasks:", JSON.stringify(lt));
  console.log("errors:", errs.length ? errs.slice(0, 5) : "none");
  await send("Emulation.setCPUThrottlingRate", { rate: 1 });
  ws.close();
}
main().catch((e) => { console.error("ERR", e); process.exit(1); });
