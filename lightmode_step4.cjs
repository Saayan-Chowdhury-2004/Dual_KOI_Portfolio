const URL_ = "http://localhost:4175/";
async function pickPage() {
  const list = await (await fetch("http://127.0.0.1:9222/json")).json();
  return list.find((t) => t.type === "page").webSocketDebuggerUrl;
}
async function main() {
  const wsUrl = await pickPage();
  const ws = new WebSocket(wsUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise((r) => ws.addEventListener("open", r));
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evalx = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__lt=[]; window.__frames=[];
      new PerformanceObserver((l)=>{for(const e of l.getEntries()) window.__lt.push({s:Math.round(e.startTime),d:Math.round(e.duration)});}).observe({type:"longtask",buffered:true});
      (function tick(t){window.__frames.push(t);requestAnimationFrame(tick);})(performance.now());
    `,
  });
  await send("Network.clearBrowserCache");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Page.navigate", { url: URL_ });
  await new Promise((r) => setTimeout(r, 7000));

  async function sample(label, ms) {
    const t0 = await evalx("performance.now()");
    await new Promise((r) => setTimeout(r, ms));
    const frames = JSON.parse(await evalx("JSON.stringify(window.__frames)") || "[]").filter((t) => t >= t0);
    const gaps = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => b - a);
    const lt = JSON.parse(await evalx("JSON.stringify(window.__lt)") || "[]").filter((e) => e.s >= t0);
    console.log(label, "fps=" + (frames.length / (ms / 1000)).toFixed(1), "worst gaps:", gaps.slice(0, 6).map((g) => Math.round(g)).join(","), "| TBT:", Math.round(lt.reduce((a, e) => a + Math.max(0, e.d - 50), 0)), "ms tasks:", JSON.stringify(lt));
  }
  await sample("dark  ", 2000);
  // click theme toggle -> light
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 1182, y: 82, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 1182, y: 82, button: "left", clickCount: 1 });
  await sample("t+0-2s", 2000);
  await sample("t+2-4s", 2000);
  await sample("t+4-6s", 2000);
  await sample("t+6-8s", 2000);
  await sample("t+8-10s", 2000);
  ws.close();
}
main().catch((e) => { console.error("ERR", e); process.exit(1); });
