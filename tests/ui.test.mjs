import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
// Run: npm run test:ui  (happy-dom + esbuild; no browser needed)
const { Window } = await import("happy-dom");
const win = new Window({ url: "https://imd-picks.imd.site/" });
for (const k of ["window", "document", "navigator", "localStorage", "sessionStorage", "location", "HTMLElement", "Element", "Node", "Event", "KeyboardEvent", "MouseEvent", "CustomEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "addEventListener", "removeEventListener", "dispatchEvent", "scrollTo"]) {
  try { Object.defineProperty(globalThis, k, { value: typeof win[k] === "function" && !/^[A-Z]/.test(k) ? win[k].bind(win) : win[k], configurable: true, writable: true }); } catch {}
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const now = Date.now();
const team = (n, ha) => ({ homeAway: ha, team: { displayName: n, abbreviation: n.slice(0, 3).toUpperCase() } });
const ev = (id, a, h, hrs) => ({ id: String(id), date: new Date(now + hrs * 3600e3).toISOString(), status: { type: { state: "pre", name: "STATUS_SCHEDULED" } }, competitions: [{ id: String(id), competitors: [team(h, "home"), team(a, "away")] }] });
const nba = Array.from({ length: 16 }, (_, i) => ev(1000 + i, `Away Team ${i}`, `Home Team ${i}`, 5 + i));
const nhl = [ev(2000, "Boston Bruins", "Toronto Maple Leafs", 6), ev(2001, "Seattle Kraken", "Vancouver Canucks", 30)];
globalThis.fetch = async (u) => {
  const url = String(u);
  const body = url.includes("deployment.json") ? { address: null, deployBlock: null }
    : url.includes("basketball/nba/scoreboard") ? { events: nba }
    : url.includes("hockey/nhl/scoreboard") ? { events: nhl } : { events: [] };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
};
import { mkdirSync } from "node:fs";
mkdirSync("test/scratch", { recursive: true });
const out = "test/scratch/harness.mjs";
await build({ entryPoints: ["tests/ui-harness.tsx"], bundle: true, format: "esm", platform: "browser", outfile: out, loader: { ".svg": "dataurl", ".css": "empty", ".woff2": "empty" }, jsx: "automatic", logLevel: "error", define: { "import.meta.env.DEV": "false" } });
const { mount, act } = await import(`${process.cwd()}/${out}`);
const root = document.createElement("div"); document.body.appendChild(root);
const flush = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); };
const q = (s) => [...document.querySelectorAll(s)];
const click = async (el) => { await act(async () => { el.dispatchEvent(new win.MouseEvent("click", { bubbles: true })); }); };
const byText = (sel, t) => q(sel).find((e) => e.textContent.includes(t));
const DISC = "IMD PICKS provides independent AI-powered sports analysis for informational purposes only. The Swarm delivers its best research-based predictions, but sports outcomes are unpredictable. No prediction guarantees success. IMD PICKS is not responsible for betting decisions or financial losses, to the extent permitted by law. Bet responsibly.";

test("home renders headline, games and the permanent disclaimer", async () => {
  mount(root); await flush(20);
  assert.equal(document.querySelector("h1").textContent, "You select the games. The Swarm does the thinking.");
  assert.equal(document.querySelector(".disclaimer").textContent, DISC);
  assert.equal(q(".event-btn").length, 18);
  assert.ok(!document.body.textContent.includes("IMD EDGE"));
});

test("select games, cap at 14, filter, search", async () => {
  const btns = q(".event-btn");
  await click(btns[0]);
  assert.equal(btns[0].getAttribute("aria-pressed"), "true");
  assert.match(document.querySelector(".games-head .muted").textContent, /^1 of 14 selected/);
  assert.ok(document.querySelector(".bar"), "mobile bar appears");
  await click(btns[0]);
  assert.equal(btns[0].getAttribute("aria-pressed"), "false", "second click removes");
  for (const b of btns.slice(0, 14)) await click(b);
  assert.match(document.querySelector(".games-head .muted").textContent, /^14 of 14/);
  const rest = q(".event-btn").filter((b) => b.getAttribute("aria-pressed") !== "true");
  assert.ok(rest.length === 4 && rest.every((b) => b.disabled), "15th game cannot be added");
  assert.equal(q(".slip-list li").length, 14);
  await click(byText(".chip", "NHL")); await flush(2);
  assert.equal(q(".event-btn").length, 2, "NHL filter");
  await click(byText(".chip", "All")); await flush(2);
  const input = document.querySelector(".search input");
  await act(async () => { const set = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value").set; set.call(input, "Kraken"); input.dispatchEvent(new win.Event("input", { bubbles: true })); });
  await flush(2);
  assert.equal(q(".event-btn").length, 1, "search filter");
  await act(async () => { const set = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value").set; set.call(input, ""); input.dispatchEvent(new win.Event("input", { bubbles: true })); });
});

test("checkout shows the split, stays closed without a deployed contract, edits the slip", async () => {
  await click(document.querySelector(".bar .btn")); await flush(5);
  const dlg = document.querySelector('[role="dialog"]');
  assert.ok(dlg, "dialog open");
  assert.match(dlg.textContent, /14 games/);
  assert.match(dlg.textContent, /Swarm research0\.50 IMD/);
  assert.match(dlg.textContent, /Developer0\.25 IMD/);
  assert.match(dlg.textContent, /Burned forever0\.25 IMD/);
  assert.match(dlg.textContent, /Payments open once the IMD PICKS contract is deployed/);
  const pay = [...dlg.querySelectorAll(".actions .btn")][0];
  assert.ok(pay.disabled, "no payment without a contract");
  await click(dlg.querySelector(".slip-list .x")); await flush(2);
  assert.match(document.querySelector('[role="dialog"]').textContent, /13 games/);
  await act(async () => { win.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape" })); });
  await flush(2);
  assert.equal(document.querySelector('[role="dialog"]'), null, "Escape closes");
});

test("routes: track record and how it works show no sample data", async () => {
  await act(async () => { win.location.hash = "#/record"; win.dispatchEvent(new win.HashChangeEvent("hashchange")); }); await flush(5);
  assert.equal(document.querySelector("h1").textContent, "Swarm track record");
  assert.match(document.body.textContent, /not deployed yet, so there are no predictions/);
  assert.equal(q(".ledger li").length, 0);
  assert.equal(document.querySelector(".disclaimer").textContent, DISC, "footer on every route");
  await act(async () => { win.location.hash = "#/how"; win.dispatchEvent(new win.HashChangeEvent("hashchange")); }); await flush(5);
  assert.match(document.body.textContent, /The burn, verified/);
  await act(async () => { win.location.hash = "#/picks"; win.dispatchEvent(new win.HashChangeEvent("hashchange")); }); await flush(5);
  assert.equal(document.querySelector("h1").textContent, "My analyses");
});

test("connect opens the wallet sheet", async () => {
  await click(byText(".top .btn", "Connect")); await flush(3);
  const dlg = document.querySelector('[role="dialog"]');
  assert.ok(dlg && /Coinbase Wallet/.test(dlg.textContent));
  setTimeout(() => process.exit(0), 50);
});
