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
      window.__tl = [];
      window.__lt = [];
      const t0 = performance.now();
      const push = (label) => window.__tl.push({ t: Math.round(performance.now()), label });
      new PerformanceObserver((l)=>{for(const e of l.getEntries()) window.__lt.push({s:Math.round(e.startTime),d:Math.round(e.duration)});}).observe({type:"longtask",buffered:true});
      const mo = new MutationObserver((recs) => {
        for (const r of recs) {
          for (const n of r.addedNodes) {
            if (n.nodeType === 1) push("+" + n.tagName.toLowerCase() + (n.id ? "#" + n.id : "") + (n.className && typeof n.className === 'string' ? "." + n.className.split(" ")[0] : ""));
          }
          if (r.type === "attributes" && r.target.id === "koi-loading-screen") push("loader." + r.attributeName + "=" + (r.target.className || r.target.getAttribute(r.attributeName)));
          if (r.removedNodes.length && [...r.removedNodes].some(n => n.nodeType === 1 && n.id === "koi-loading-screen")) push("loader.removed");
        }
      });
      mo.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
      document.addEventListener("DOMContentLoaded", () => push("DOMContentLoaded"), { once: true });
      const f = () => { push("first-rAF"); };
      requestAnimationFrame(f);
      window.addEventListener("load", () => push("loadEventEnd"), { once: true });
    `,
  });
  await send("Page.navigate", { url: URL_ });
  await new Promise((r) => setTimeout(r, 7500));
  // click the theme toggle after load to capture the transition frame
  const btns = JSON.parse(await evalx("JSON.stringify([...document.querySelectorAll('button.ms-ctrl-btn--sys-time')].map(el=>{const r=el.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}}))")) || [];
  if (btns.length) {
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: btns[0].x, y: btns[0].y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: btns[0].x, y: btns[0].y, button: "left", clickCount: 1 });
    await new Promise((r) => setTimeout(r, 3000));
  }
  const marks = JSON.parse(await evalx("JSON.stringify(performance.getEntriesByType('mark').map(m=>({n:m.name,t:Math.round(m.startTime)})))") || "[]");
  console.log("--- marks ---");
  let pm = 0;
  for (const m of marks) { console.log(String(m.t).padStart(5), "(+" + String(m.t - pm).padStart(4) + ")", m.n); pm = m.t; }
  const tl = JSON.parse(await evalx("JSON.stringify(window.__tl)") || "[]");
  const lt = JSON.parse(await evalx("JSON.stringify(window.__lt)") || "[]");
  let prev = tl.length ? tl[0].t : 0;
  for (const e of tl) {
    if (/engineStart|beforePortfolio|beforePetal|beforeControls|afterCreate|afterUI|beforeObserv|beforeFonts|engineEnd|first-rAF|petal|canvas|DOMContent|layer-koi|loader\.|app:end|schedule:mokkotsu|loadEventEnd/.test(e.label)) console.log(String(e.t).padStart(5), "(+" + String(e.t - prev).padStart(4) + ")", e.label);
    prev = e.t;
  }
  console.log("--- long tasks ---");
  for (const e of lt) console.log(e.s, "dur", e.d);
  const nav = JSON.parse(await evalx("JSON.stringify(performance.getEntriesByType('navigation').pop())")) || {};
  const fcp = nav.firstContentfulPaint || 0;
  const loadEv = (tl.find(e => e.label === "loadEventEnd")?.t) || 0;
  console.log("--- timings ---");
  console.log("firstPaint:", nav.firstPaint, "fcp:", fcp, "loadEvent:", loadEv);
  const inWindow = lt.filter(e => e.s >= fcp && e.s < loadEv);
  console.log("long tasks in load window:", JSON.stringify(inWindow));
  console.log("load-window TBT:", Math.round(inWindow.reduce((a, e) => a + Math.max(0, e.d - 50), 0)));
  console.log("TBT (all):", Math.round(lt.reduce((a, e) => a + Math.max(0, e.d - 50), 0)));
  ws.close();
}
main().catch((e) => { console.error("ERR", e); process.exit(1); });
