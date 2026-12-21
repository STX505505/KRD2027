"use strict";
/* iCare admin console: quotas, pickup-round quotas, reservations (read-only). */

const TOKEN_KEY = "icare-admin-token";
const REFRESH_MS = 60000;
const PAGE = 50;
const FOOD = ["FOOD_SET"];
const TYPE_LABEL = { RESTAURANT: "Restaurant", FOOD_SET: "Food set", PICKUP: "Pickup" };
const STATUS_LABEL = { available: "Available", low: "Low", "sold-out": "Sold out", inactive: "Inactive", "not-set": "Total not set" };
const RES_LABEL = { CONFIRMED: "Confirmed", REDEEMED: "Served", CANCELLED: "Cancelled", DECLINED: "Declined" };
const MODE_LABEL = { SELF: "Self", PRIVATE_CAR: "Private car", MOTORCYCLE_OR_BICYCLE: "Motorbike / bicycle", CARPOOL: "Carpool", COMPANY_BUS: "Company bus", WALKING: "Walking", NOT_TRAVELING: "Not traveling", UNKNOWN: "Not given" };

const state = {
  token: sessionStorage.getItem(TOKEN_KEY),
  event: null,
  data: null,
  idx: null,
  tab: "restaurants",
  quotaView: { type: "ALL", status: "all", q: "", sort: "id", dir: 1, drift: false },
  roundView: { mode: "used", restaurant: "", problems: false },
  res: { status: "ACTIVE", q: "", quota_id: null, pickup_id: null, offset: 0 },
};

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("en-US"));
const pct = (a, b) => (b ? Math.round((a * 100) / b) : 0);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "vars") for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function level(used, cap, active = true) {
  if (!active) return "lv-off";
  if (!cap) return used > 0 ? "lv-full" : "lv-off";
  const r = used / cap;
  return r >= 1 ? "lv-full" : r >= 0.9 ? "lv-low" : r >= 0.7 ? "lv-mid" : "lv-ok";
}

function bar(used, cap, active = true) {
  const width = cap ? Math.min(100, (used * 100) / cap) : used > 0 ? 100 : 0;
  return h("div", { class: `bar-track ${level(used, cap, active)}`, "aria-hidden": "true" },
    h("span", { class: "bar-fill", vars: { width: `${width}%` } }));
}

function quotaStatus(q) {
  if (!q.is_active) return "inactive";
  if (q.total === null) return "not-set";
  const left = q.total - q.reserved;
  if (left <= 0) return "sold-out";
  if (left <= q.total * 0.1) return "low";
  return "available";
}

function time(iso, withDate = true) {
  if (!iso) return "—";
  const d = new Date(iso);
  return withDate
    ? d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleTimeString("en-GB");
}

/* ---------- API ---------- */
class ApiError extends Error {
  constructor(status, detail) { super(detail); this.status = status; }
}

async function api(path, params = {}) {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${state.token}` }, cache: "no-store" });
  if (res.ok) return res.json();
  let detail = `Request failed (${res.status})`;
  try { const body = await res.json(); if (typeof body.detail === "string") detail = body.detail; } catch { /* keep default */ }
  if (res.status === 401) { signOut("Your session expired. Sign in again."); }
  throw new ApiError(res.status, detail);
}

async function apiPost(path, payload) {
  const res = await fetch(new URL(path, location.origin), {
    method: "POST",
    headers: { Authorization: `Bearer ${state.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (res.ok) return res.json();
  let detail = `Request failed (${res.status})`;
  try { const body = await res.json(); if (typeof body.detail === "string") detail = body.detail; } catch { /* keep default */ }
  if (res.status === 401) { signOut("Your session expired. Sign in again."); }
  throw new ApiError(res.status, detail);
}

/* ---------- auth ---------- */
function showLogin(message) {
  $("app").hidden = true;
  $("bar-tools").hidden = true;
  $("login").hidden = false;
  $("login-error").hidden = !message;
  $("login-error").textContent = message || "";
}

function signOut(message) {
  sessionStorage.removeItem(TOKEN_KEY);
  state.token = null;
  state.data = null;
  showLogin(message);
}

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  button.disabled = true;
  $("login-error").hidden = true;
  try {
    const res = await fetch("/api/authenticate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: form.username.value.trim(), password: form.password.value }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Sign-in failed");
    if (!body.access_token) throw new Error("Server did not issue a session token.");
    state.token = body.access_token;
    sessionStorage.setItem(TOKEN_KEY, state.token);
    form.reset();
    await boot();
  } catch (err) {
    showLogin(err.message);
  } finally {
    button.disabled = false;
  }
});
$("logout").addEventListener("click", () => signOut());

/* ---------- loading ---------- */
async function boot() {
  if (!state.token) return showLogin();
  try {
    const me = await api("/admin/api/whoami");
    $("who").textContent = me.gid;
    $("who").title = me.gid;
  } catch (err) {
    if (err.status === 401) return;
    return signOut(err.message);
  }
  $("login").hidden = true;
  $("bar-tools").hidden = false;
  await loadSummary();
}

async function loadSummary() {
  try {
    const data = await api("/admin/api/summary", { event_code: state.event });
    state.data = data;
    state.event = data.event_code;
    state.idx = buildIndex(data);
    $("fatal").hidden = true;
    $("app").hidden = false;
    $("live").classList.remove("stale");
    renderAll();
    // Close the grow-in gate only after the first-load animations (600–900ms) have finished.
    setTimeout(() => document.body.classList.add("loaded"), 1000);
  } catch (err) {
    if (err.status === 401) return;
    $("live").classList.add("stale");
    $("app").hidden = false; // keep Refresh, the event picker and Sign out reachable even if the first load fails
    $("fatal").textContent = `Couldn't load data: ${err.message}`;
    $("fatal").hidden = false;
  }
}

function buildIndex(data) {
  const byId = new Map(data.quotas.map((q) => [q.id, q]));
  const ofType = (t) => data.quotas.filter((q) => q.quota_type === t);
  const name = (id) => (byId.get(id) ? byId.get(id).name : id === null ? "—" : `#${id}`);
  const ownerOf = (q) => (q ? q.parent_id : null);
  return { byId, ofType, name, ownerOf, restaurants: ofType("RESTAURANT"), pickups: ofType("PICKUP") };
}

function renderAll() {
  const active = document.activeElement;
  const searchFocused = Boolean(active && active.matches && active.matches("#view-quotas input[type=search]"));
  const caret = searchFocused ? active.selectionStart : 0;
  const d = state.data;
  const select = $("event");
  select.replaceChildren(...d.events.map((e) => h("option", { value: e.event_code, selected: e.event_code === d.event_code }, e.event_code)));
  $("updated").textContent = `Updated ${time(d.generated_at, false)}`;
  renderBand();
  renderAttention();
  renderKpis();
  renderRestaurants();
  renderRedeem();
  renderRounds();
  renderQuotas();
  renderTravel();
  renderCoupons();
  if (state.tab === "reservations") loadReservations();
  if (searchFocused) {
    const el = document.querySelector("#view-quotas input[type=search]");
    el.focus();
    el.setSelectionRange(caret, caret);
  }
}

/* ---------- ring gauge & header band ---------- */
function ring(percent, levelClass, big, small) {
  const p = Math.max(1, Math.min(100, percent)); // always show a visible sliver, even at 0%
  return h("div", { class: `ring ${levelClass}`, vars: { "--p": String(p) }, role: "img", "aria-label": `${big}, ${small}` },
    h("span", {}, h("b", {}, big), h("small", {}, small)));
}

function renderBand() {
  const d = state.data, s = d.reservations.by_status;
  const seats = state.idx.restaurants.filter((q) => q.is_active && q.total !== null);
  const total = seats.reduce((a, q) => a + q.total, 0), used = seats.reduce((a, q) => a + q.reserved, 0);
  $("event-name").textContent = d.event_code;
  $("band-summary").textContent = `${fmt(s.CONFIRMED + s.REDEEMED)} active bookings · ${fmt(s.CONFIRMED)} waiting to be served`;
  $("seat-ring").replaceChildren(ring(pct(used, total), level(used, total), fmt(used), `of ${fmt(total)} seats`));
}

/* ---------- needs attention ---------- */
function attentionCounts(quotas, byStatus) {
  const count = (status) => quotas.filter((q) => quotaStatus(q) === status).length;
  return {
    soldOut: count("sold-out"),
    low: count("low"),
    waiting: byStatus.CONFIRMED,
    drift: quotas.filter((q) => q.reserved !== q.recount).length,
  };
}

function jumpToQuotas(patch) {
  Object.assign(state.quotaView, { type: "ALL", q: "", status: "all", drift: false }, patch);
  renderQuotas();
  selectTab("quotas");
}

function renderAttention() {
  const d = state.data;
  const c = attentionCounts(d.quotas, d.reservations.by_status);
  const box = $("attention");
  const sig = JSON.stringify(c);
  if (box.dataset.sig === sig) return; // unchanged: keep the buttons (and any focus on them) as they are
  box.dataset.sig = sig;
  const item = (cls, label, n, onclick) =>
    h("button", { type: "button", class: `${cls} ${n ? "" : "zero"}`, onclick },
      h("span", { class: "dot", "aria-hidden": "true" }), label, h("span", { class: "n" }, fmt(n)));
  const items = [
    item("a-full", "Sold out", c.soldOut, () => jumpToQuotas({ status: "sold-out" })),
    item("a-low", "Running low", c.low, () => jumpToQuotas({ status: "low" })),
    item("a-wait", "Waiting to be served", c.waiting, () => openReservations({ status: "CONFIRMED" })),
    item("a-drift", "Counter mismatch", c.drift, () => jumpToQuotas({ drift: true })),
  ];
  const clear = c.soldOut + c.low + c.waiting + c.drift === 0;
  $("attention").replaceChildren(...items, ...(clear ? [h("span", { class: "all-clear" }, "Nothing needs attention")] : []));
}

/* ---------- KPIs ---------- */
function renderKpis() {
  const d = state.data, s = d.reservations.by_status, idx = state.idx;
  const active = s.CONFIRMED + s.REDEEMED;
  const sum = (list, f) => list.filter((q) => q.is_active && q.total !== null).reduce((a, q) => a + f(q), 0);
  const seatTotal = sum(idx.restaurants, (q) => q.total), seatUsed = sum(idx.restaurants, (q) => q.reserved);
  const pickTotal = sum(idx.pickups, (q) => q.total), pickUsed = sum(idx.pickups, (q) => q.reserved);
  const days = d.reservations.by_day.slice(-21);
  const peak = Math.max(1, ...days.map(([, n]) => n));
  const kpi = (label, big, sub, cls = "") => h("div", { class: `stat ${cls}` }, h("span", { class: "label" }, label), h("span", { class: "big" }, big), h("span", { class: "sub" }, sub));
  $("kpis").replaceChildren(
    kpi("Active bookings", fmt(active), `${fmt(d.reservations.people)} people`),
    kpi("Served (coupon used)", fmt(s.REDEEMED), `${pct(s.REDEEMED, active)}% of active`),
    kpi("Waiting to be served", fmt(s.CONFIRMED), "confirmed, coupon not used"),
    kpi("Cancelled / declined", `${fmt(s.CANCELLED)} / ${fmt(s.DECLINED)}`, "cancel releases all counters"),
    kpi("Restaurant seats left", fmt(seatTotal - seatUsed), `${pct(seatUsed, seatTotal)}% of ${fmt(seatTotal)} used`),
    kpi("Pickup slots left", fmt(pickTotal - pickUsed), `${pct(pickUsed, pickTotal)}% of ${fmt(pickTotal)} used`),
    h("div", { class: "stat wide" },
      h("span", { class: "label" }, "New bookings per day"),
      h("div", { class: "spark", "aria-label": "Bookings per day" }, days.map(([day, n]) =>
        h("span", { title: `${day}: ${fmt(n)}`, vars: { height: `${(n * 100) / peak}%` } }))),
      h("div", { class: "spark-axis" }, h("span", {}, days.length ? days[0][0] : "no data"),
        h("span", {}, days.length ? `${days[days.length - 1][0]} · ${fmt(days[days.length - 1][1])}` : ""))),
  );
}

/* ---------- restaurants ---------- */
function headroom(rest) {
  const idx = state.idx;
  const left = (q) => (q && q.is_active && q.total !== null ? Math.max(0, q.total - q.reserved) : 0);
  const limits = [["restaurant seats", left(rest)]];
  for (const t of FOOD) {
    const items = state.data.quotas.filter((q) => q.parent_id === rest.id && q.quota_type === t && q.is_active);
    limits.push([`${TYPE_LABEL[t].toLowerCase()}s`, items.reduce((a, q) => a + left(q), 0)]);
  }
  limits.push(["pickup slots", idx.pickups.reduce((a, q) => a + left(q), 0)]);
  return limits.reduce((m, l) => (l[1] < m[1] ? l : m));
}

function itemButton(q) {
  const meta = [
    h("span", {}, `${fmt(q.reserved)} / ${q.total === null ? "not set" : fmt(q.total)}`),
    h("span", {}, q.total === null ? "" : `${fmt(Math.max(0, q.total - q.reserved))} left`),
  ];
  return h("button", { type: "button", class: `item ${q.is_active ? "" : "off"}`, title: "Show reservations",
    onclick: () => openReservations({ quota_id: q.id }) },
    h("span", { class: "name" }, q.name, q.reserved !== q.recount ? h("span", { class: "drift", title: `Recount ${q.recount}` }, " ≠") : null),
    bar(q.reserved, q.total, q.is_active),
    h("span", { class: "meta" }, meta));
}

function category(rest, type) {
  const options = state.data.quotas.filter((q) => q.parent_id === rest.id && q.quota_type === type);
  return h("div", { class: `cat cat-${type.toLowerCase()}` },
    h("h4", {}, h("span", {}, TYPE_LABEL[type]), h("span", {}, options.length)),
    options.map((q) => itemButton(q)),
    options.length ? null : h("p", { class: "muted" }, "No options"));
}

function renderRestaurants() {
  const idx = state.idx;
  const cards = idx.restaurants.map((r) => {
    const [limitBy, n] = headroom(r);
    const status = quotaStatus(r);
    return h("article", { class: `card rest ${r.is_active ? "" : "inactive"}` },
      ring(pct(r.reserved, r.total), level(r.reserved, r.total, r.is_active),
        r.total === null ? "—" : `${pct(r.reserved, r.total)}%`, `${fmt(r.reserved)} / ${r.total === null ? "not set" : fmt(r.total)}`),
      h("div", { class: "rest-body" },
        h("div", { class: "rest-head" },
          h("div", {}, h("h3", {}, r.name, " ", h("span", { class: `badge ${status}` }, STATUS_LABEL[status])),
            h("p", { class: "headroom" }, r.is_active ? ["Can take ", h("b", {}, `≤ ${fmt(n)}`), ` more · tightest: ${limitBy}`] : "Inactive: not offered")),
          h("button", { type: "button", class: "link num", onclick: () => openReservations({ quota_id: r.id }) },
            fmt(r.reserved), h("small", {}, ` / ${r.total === null ? "not set" : fmt(r.total)}`))),
        h("div", { class: "cats" }, FOOD.map((t) => category(r, t)))));
  });
  $("view-restaurants").replaceChildren(
    h("div", { class: "side-head first" }, h("h3", {}, "Pickup points"), h("span", { class: "muted" }, "Event-level: every booking takes one")),
    h("div", { class: "pickup-grid" }, idx.pickups.map((p) => itemButton(p))),
    h("div", { class: "side-head" }, h("h3", {}, "Restaurants"), h("span", { class: "muted" }, `${idx.restaurants.length} for this event`)),
    h("div", { class: "rest-grid" }, cards.length ? cards : h("p", { class: "empty" }, "No restaurants for this event.")),
  );
}

/* ---------- redeem ---------- */
function serveBar(served, booked) {
  const width = booked ? Math.min(100, (served * 100) / booked) : 0;
  return h("div", { class: "bar-track serve", "aria-hidden": "true" }, h("span", { class: "bar-fill", vars: { width: `${width}%` } }));
}

function redeemItem(q) {
  const waiting = Math.max(0, q.picked - q.served_picks);
  return h("button", { type: "button", class: `item ${q.is_active ? "" : "off"}`, title: "Show who is still waiting",
    onclick: () => openReservations({ quota_id: q.id, status: "CONFIRMED" }) },
    h("span", { class: "name" }, q.name),
    serveBar(q.served_picks, q.picked),
    h("span", { class: "meta" }, h("span", { title: "served / booked" }, `${fmt(q.served_picks)} / ${fmt(q.picked)}`),
      h("span", { class: waiting ? "waiting" : "" }, waiting ? `${fmt(waiting)} wait` : "done ✓")));
}

function redeemCategory(rest, type) {
  const options = state.data.quotas.filter((q) => q.parent_id === rest.id && q.quota_type === type);
  return h("div", { class: `cat cat-${type.toLowerCase()}` },
    h("h4", {}, h("span", {}, TYPE_LABEL[type]), h("span", {}, options.length)),
    options.map(redeemItem),
    options.length ? null : h("p", { class: "muted" }, "No options"));
}

function renderRedeem() {
  const idx = state.idx;
  const rests = idx.restaurants.filter((r) => r.is_active || r.picked);
  const totals = rests.reduce((a, r) => [a[0] + r.served_picks, a[1] + r.picked], [0, 0]);
  const card = (r) => {
    const waiting = Math.max(0, r.picked - r.served_picks);
    return h("article", { class: "card rest" },
      ring(pct(r.served_picks, r.picked), "serve", `${pct(r.served_picks, r.picked)}%`, `${fmt(r.served_picks)} / ${fmt(r.picked)} served`),
      h("div", { class: "rest-body" },
        h("div", { class: "rest-head" },
          h("div", {}, h("h3", {}, r.name, " ", h("span", { class: `badge ${waiting ? "REDEEMED" : "CONFIRMED"}` }, waiting ? `${pct(r.served_picks, r.picked)}% served` : "All served")),
            h("p", { class: "headroom" }, waiting ? [h("b", {}, fmt(waiting)), " still waiting for food"] : "Nobody waiting")),
          h("button", { type: "button", class: "link num", onclick: () => openReservations({ quota_id: r.id, status: "CONFIRMED" }) },
            fmt(r.served_picks), h("small", {}, ` / ${fmt(r.picked)} served`))),
        h("div", { class: "cats" }, FOOD.map((t) => redeemCategory(r, t)))));
  };
  $("view-redeem").replaceChildren(
    h("div", { class: "side-head first" }, h("h3", {}, `${fmt(totals[0])} of ${fmt(totals[1])} meals served · ${fmt(totals[1] - totals[0])} waiting`),
      h("span", { class: "muted" }, "Served = coupon redeemed. Click any dish to see who is still waiting.")),
    h("div", { class: "side-head" }, h("h3", {}, "Pickup points"), h("span", { class: "muted" }, "Where people still need to collect")),
    h("div", { class: "pickup-grid" }, idx.pickups.map(redeemItem)),
    h("div", { class: "side-head" }, h("h3", {}, "Restaurants"), h("span", { class: "muted" }, "Click any dish to see who is still waiting")),
    h("div", { class: "rest-grid" }, rests.length ? rests.map(card) : h("p", { class: "empty" }, "No restaurants for this event.")),
  );
}

/* ---------- pickup rounds matrix ---------- */
function renderRounds() {
  const d = state.data, idx = state.idx, view = state.roundView;
  const cells = new Map(d.rounds.map((r) => [`${r.quota_id}|${r.quota_type}|${r.pickup_id}`, r]));
  const pickupIds = [...new Set([...idx.pickups.map((p) => p.id), ...d.rounds.map((r) => r.pickup_id)])];
  const activePickups = new Set(idx.pickups.filter((p) => p.is_active).map((p) => p.id));
  const rows = new Map();
  const addRow = (quotaId, type, required) => {
    const key = `${quotaId}|${type}`;
    if (!rows.has(key)) rows.set(key, { quotaId, type, required: false });
    if (required) rows.get(key).required = true;
  };
  for (const r of d.rounds) addRow(r.quota_id, r.quota_type, false);
  for (const q of d.quotas) {
    const rest = idx.byId.get(q.parent_id);
    if (!FOOD.includes(q.quota_type) || !q.is_active || !rest || !rest.is_active) continue;
    addRow(q.id, q.quota_type, true);
  }
  const order = { FOOD_SET: 1 };
  const groups = new Map();
  for (const row of rows.values()) {
    const owner = idx.ownerOf(idx.byId.get(row.quotaId));
    row.cells = pickupIds.map((pid) => {
      const c = cells.get(`${row.quotaId}|${row.type}|${pid}`);
      return { pid, c, gap: !c && row.required && activePickups.has(pid) };
    });
    row.problem = row.cells.some(({ c, gap }) => gap || (c && (c.reserved !== c.recount || (c.capacity && c.reserved >= c.capacity * 0.9))));
    if (view.restaurant && String(owner) !== view.restaurant) continue;
    if (view.problems && !row.problem) continue;
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner).push(row);
  }
  const body = [];
  for (const [owner, list] of groups) {
    list.sort((a, b) => (order[a.type] || 99) - (order[b.type] || 99) || idx.name(a.quotaId).localeCompare(idx.name(b.quotaId)));
    body.push(h("tr", { class: "group" }, h("th", { class: "rowh", colspan: pickupIds.length + 2 }, owner ? idx.name(owner) : "No restaurant")));
    for (const row of list) {
      const q = idx.byId.get(row.quotaId);
      let used = 0, cap = 0;
      const tds = row.cells.map(({ pid, c, gap }) => {
        if (!c) return h("td", {}, h("span", { class: `cell ${gap ? "gap" : "none"}`, title: gap ? "No row: employees can't book this here" : "Not offered" }, gap ? "✕" : "·"));
        used += c.reserved; cap += c.capacity || 0;
        const left = (c.capacity || 0) - c.reserved;
        const tip = `${idx.name(row.quotaId)} @ ${idx.name(pid)}\nReserved ${c.reserved} / ${c.capacity} · left ${left}\nRecount ${c.recount} · served ${c.served}${c.is_provisional ? "\nProvisional" : ""}`;
        const cls = ["cell", level(c.reserved, c.capacity), c.is_provisional ? "prov" : "", c.reserved !== c.recount ? "drift" : ""].join(" ");
        return h("td", {}, h("button", { type: "button", class: cls, title: tip, vars: { "--p": pct(c.reserved, c.capacity) },
          onclick: () => openReservations({ quota_id: row.quotaId, pickup_id: pid }) },
          view.mode === "used" ? h("span", {}, `${fmt(c.reserved)}/${fmt(c.capacity)}`) : h("span", {}, fmt(left)),
          h("small", {}, view.mode === "used" ? `${pct(c.reserved, c.capacity)}%` : "left")));
      });
      body.push(h("tr", {},
        h("th", { class: "rowh", scope: "row" }, q ? q.name : `#${row.quotaId}`, h("span", { class: "type" }, TYPE_LABEL[row.type] || row.type)),
        tds,
        h("td", { class: "num total" }, cap ? `${pct(used, cap)}%` : "—")));
    }
  }
  const restOptions = [h("option", { value: "" }, "All restaurants"), ...idx.restaurants.map((r) => h("option", { value: String(r.id), selected: view.restaurant === String(r.id) }, r.name))];
  const problems = [...rows.values()].filter((r) => r.problem).length;
  $("view-rounds").replaceChildren(
    h("div", { class: "toolbar" },
      h("button", { type: "button", class: "chip", "aria-pressed": String(view.mode === "used"), onclick: () => { view.mode = "used"; renderRounds(); } }, "Reserved / capacity"),
      h("button", { type: "button", class: "chip", "aria-pressed": String(view.mode === "left"), onclick: () => { view.mode = "left"; renderRounds(); } }, "Seats left"),
      h("select", { "aria-label": "Restaurant", onchange: (e) => { view.restaurant = e.target.value; renderRounds(); } }, restOptions),
      h("button", { type: "button", class: "chip", "aria-pressed": String(view.problems), onclick: () => { view.problems = !view.problems; renderRounds(); } }, "Only rows needing attention", h("b", {}, problems)),
      h("span", { class: "legend" },
        h("span", {}, h("i", { class: "sw-ok" }), "<70%"),
        h("span", {}, h("i", { class: "sw-mid" }), "70–89%"),
        h("span", {}, h("i", { class: "sw-low" }), "≥90%"),
        h("span", {}, h("i", { class: "sw-full" }), "Full"),
        h("span", {}, h("i", { class: "sw-prov" }), "Provisional"),
        h("span", {}, h("i", { class: "sw-drift" }), "Drift"),
        h("span", {}, "✕ missing row"))),
    groups.size
      ? h("div", { class: "matrix-wrap" }, h("table", { class: "matrix" },
          h("thead", {}, h("tr", {}, h("th", { class: "rowh" }, "Food set  ╲  pickup"),
            pickupIds.map((pid) => {
              const p = idx.byId.get(pid);
              return h("th", { scope: "col" }, p ? p.name : pid === null ? "No pickup" : `#${pid}`,
                h("small", {}, p ? `${fmt(p.reserved)}/${fmt(p.total)}` : ""));
            }),
            h("th", { scope: "col" }, "Row used"))),
          h("tbody", {}, body)))
      : h("p", { class: "empty" }, view.problems ? "Nothing needs attention." : "No pickup-round rows for this event."),
  );
}

/* ---------- all quotas ---------- */
function renderQuotas() {
  const d = state.data, idx = state.idx, v = state.quotaView;
  const types = ["ALL", "RESTAURANT", "FOOD_SET", "PICKUP"];
  const statuses = ["all", "available", "low", "sold-out", "inactive", "not-set"];
  const enriched = d.quotas.map((q) => ({
    ...q, status: quotaStatus(q), left: q.total === null ? null : q.total - q.reserved,
    used: q.total ? q.reserved / q.total : null,
    owner: idx.name(idx.ownerOf(q)),
  }));
  const byType = enriched.filter((q) => v.type === "ALL" || q.quota_type === v.type);
  const needle = v.q.trim().toLowerCase();
  let rows = byType.filter((q) => (v.status === "all" || q.status === v.status) && (!v.drift || q.recount !== q.reserved) && (!needle || `${q.name} ${q.owner} ${q.id}`.toLowerCase().includes(needle)));
  rows = rows.sort((a, b) => {
    const x = a[v.sort], y = b[v.sort];
    if (x === y) return a.id - b.id;
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * v.dir;
  });
  const th = (key, label, cls = "") => h("th", { "data-sort": key, class: cls, "aria-sort": v.sort === key ? (v.dir > 0 ? "ascending" : "descending") : null,
    onclick: () => { v.dir = v.sort === key ? -v.dir : key === "used" || key === "reserved" ? -1 : 1; v.sort = key; renderQuotas(); } }, label);
  const search = h("input", { type: "search", placeholder: "Search name, restaurant, ID", value: v.q, "aria-label": "Search quotas",
    oninput: (e) => { v.q = e.target.value; clearTimeout(renderQuotas.t); renderQuotas.t = setTimeout(() => { renderQuotas(); const el = document.querySelector("#view-quotas input[type=search]"); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 200); } });
  $("view-quotas").replaceChildren(
    h("div", { class: "toolbar" }, types.map((t) => h("button", { type: "button", class: "chip", "aria-pressed": String(v.type === t), onclick: () => { v.type = t; renderQuotas(); } },
      t === "ALL" ? "All types" : TYPE_LABEL[t], h("b", {}, t === "ALL" ? d.quotas.length : d.quotas.filter((q) => q.quota_type === t).length)))),
    h("div", { class: "toolbar" }, statuses.map((s) => h("button", { type: "button", class: "chip", "aria-pressed": String(v.status === s), onclick: () => { v.status = s; renderQuotas(); } },
      s === "all" ? "Any status" : STATUS_LABEL[s], h("b", {}, s === "all" ? byType.length : byType.filter((q) => q.status === s).length))),
      h("button", { type: "button", class: "chip", "aria-pressed": String(v.drift), onclick: () => { v.drift = !v.drift; renderQuotas(); } },
        "Counter mismatch", h("b", {}, byType.filter((q) => q.recount !== q.reserved).length)), search),
    h("div", { class: "table-wrap" }, h("table", { class: "data" },
      h("thead", {}, h("tr", {}, th("id", "ID"), th("name", "Name"), th("quota_type", "Type"), th("owner", "Restaurant"),
        th("total", "Total", "num"), th("reserved", "Reserved", "num"), th("recount", "Recount", "num"), th("picked", "Picked", "num"), th("served", "Served", "num"),
        th("left", "Left", "num"), th("used", "Used"), th("status", "Status"))),
      h("tbody", {}, rows.length ? rows.map((q) => h("tr", {},
        h("td", { class: "num" }, q.id),
        h("td", {}, h("button", { type: "button", class: "link", onclick: () => openReservations({ quota_id: q.id }) }, q.name)),
        h("td", {}, TYPE_LABEL[q.quota_type] || q.quota_type),
        h("td", {}, q.quota_type === "RESTAURANT" || q.quota_type === "PICKUP" ? "—" : q.owner),
        h("td", { class: "num" }, q.total === null ? "not set" : fmt(q.total)),
        h("td", { class: "num" }, fmt(q.reserved)),
        h("td", { class: "num" }, q.recount === q.reserved ? h("span", { class: "muted", title: "Matches reservations" }, "✓") : h("span", { class: "drift" }, fmt(q.recount))),
        h("td", { class: "num" }, fmt(q.picked)),
        h("td", { class: "num" }, fmt(q.served)),
        h("td", { class: "num" }, fmt(q.left)),
        h("td", { class: "usage" }, q.used === null ? "—" : [`${Math.round(q.used * 100)}%`, bar(q.reserved, q.total, q.is_active)]),
        h("td", {}, h("span", { class: `badge ${q.status}` }, STATUS_LABEL[q.status])),
      )) : h("tr", {}, h("td", { colspan: 12, class: "empty" }, "No quotas match."))))),
    h("p", { class: "muted", vars: { "margin-top": ".5rem", "font-size": ".8rem" } },
      "Reserved = counter in quotas. Recount = rebuilt from reservations (✓ = equal). Picked = active bookings that chose it. Served = coupons redeemed."),
  );
}

/* ---------- reservations ---------- */
function openReservations(filter) {
  Object.assign(state.res, { quota_id: null, pickup_id: null, status: "ACTIVE", q: "", offset: 0 }, filter);
  selectTab("reservations");
}

async function loadReservations() {
  const r = state.res, view = $("view-reservations"), idx = state.idx;
  if (!view.firstChild) buildReservationShell();
  view.querySelector("input[type=search]").value = r.q;
  view.querySelector("select").value = r.status || "";
  const chips = view.querySelector(".active-filters");
  chips.replaceChildren(
    ...[["quota_id", "Quota"], ["pickup_id", "Pickup"]].filter(([k]) => r[k] !== null).map(([k, label]) =>
      h("span", { class: "filter-chip" }, `${label}: ${idx.name(r[k])}`,
        h("button", { type: "button", "aria-label": `Remove ${label} filter`, onclick: () => { r[k] = null; r.offset = 0; loadReservations(); } }, "×"))));
  const tbody = view.querySelector("tbody");
  tbody.setAttribute("aria-busy", "true");
  try {
    const data = await api("/admin/api/reservations", {
      event_code: state.event, status: r.status, q: r.q.trim(), quota_id: r.quota_id, pickup_id: r.pickup_id, limit: PAGE, offset: r.offset,
    });
    const n = (q) => (q === null ? "—" : idx.name(q));
    tbody.replaceChildren(...(data.rows.length ? data.rows.map((x) => {
      const snap = x.travel_snapshot || {};
      const leg = (mode, trip) => {
        const details = trip ? [trip.routeCode, trip.tripCode].filter(Boolean).join(" ") : "";
        return [MODE_LABEL[mode] || mode || "—", details ? h("small", { class: "muted" }, ` · ${details}`) : null];
      };
      return h("tr", {},
        h("td", { class: "num" }, x.id),
        h("td", { class: "emp" }, h("b", {}, x.name || x.employee_gid), h("small", {}, `${x.employee_gid}${x.department ? ` · ${x.department}` : ""}`)),
        h("td", {}, n(x.restaurant_id)), h("td", {}, n(x.food_set_id)), h("td", {}, n(x.pickup_id)),
        h("td", {}, h("div", {}, "In: ", leg(x.travel_in_mode, snap.inbound)), h("div", {}, "Out: ", leg(x.travel_out_mode, snap.outbound))),
        h("td", {}, h("span", { class: `badge ${x.status}` }, RES_LABEL[x.status] || x.status),
          x.redeemed_at ? h("div", { class: "muted" }, time(x.redeemed_at)) : null),
        h("td", { class: "num" }, time(x.updated_at), h("div", { class: "muted" }, `v${x.version}`)));
    }) : [h("tr", {}, h("td", { colspan: 8, class: "empty" }, "No reservations match."))]));
    const total = data.total ?? r.offset;
    view.querySelector(".pager-text").textContent = data.rows.length
      ? `Showing ${fmt(r.offset + 1)}–${fmt(r.offset + data.rows.length)} of ${fmt(total)}`
      : `0 of ${fmt(total)}`;
    view.querySelector(".prev").disabled = r.offset === 0;
    view.querySelector(".next").disabled = r.offset + data.rows.length >= total;
  } catch (err) {
    if (err.status !== 401) tbody.replaceChildren(h("tr", {}, h("td", { colspan: 8, class: "empty" }, `Couldn't load reservations: ${err.message}`)));
  } finally {
    tbody.removeAttribute("aria-busy");
  }
}

function buildReservationShell() {
  const r = state.res;
  let timer;
  $("view-reservations").replaceChildren(
    h("div", { class: "toolbar" },
      h("input", { type: "search", placeholder: "Search GID, name, email, department", "aria-label": "Search reservations",
        oninput: (e) => { clearTimeout(timer); timer = setTimeout(() => { r.q = e.target.value; r.offset = 0; loadReservations(); }, 350); } }),
      h("select", { "aria-label": "Status", onchange: (e) => { r.status = e.target.value || null; r.offset = 0; loadReservations(); } },
        h("option", { value: "ACTIVE" }, "Active (confirmed + served)"),
        h("option", { value: "CONFIRMED" }, "Confirmed, not served yet"),
        h("option", { value: "REDEEMED" }, "Served"),
        h("option", { value: "CANCELLED" }, "Cancelled"),
        h("option", { value: "DECLINED" }, "Declined"),
        h("option", { value: "" }, "All statuses")),
      h("span", { class: "active-filters" })),
    h("div", { class: "table-wrap" }, h("table", { class: "data" },
      h("thead", {}, h("tr", {}, ["#", "Employee", "Restaurant", "Food set", "Pickup", "Travel", "Status", "Updated"].map((t) => h("th", {}, t)))),
      h("tbody", {}))),
    h("div", { class: "pager" }, h("span", { class: "pager-text muted" }),
      h("span", {},
        h("button", { type: "button", class: "btn prev", onclick: () => { r.offset = Math.max(0, r.offset - PAGE); loadReservations(); } }, "← Prev"), " ",
        h("button", { type: "button", class: "btn next", onclick: () => { r.offset += PAGE; loadReservations(); } }, "Next →"))),
  );
}

/* ---------- travel ---------- */
function renderTravel() {
  const t = state.data.travel;
  const list = (title, counts) => {
    const entries = Object.entries(counts);
    const max = Math.max(1, ...entries.map(([, n]) => n));
    const total = entries.reduce((a, [, n]) => a + n, 0);
    return h("div", { class: "card" }, h("h3", {}, title),
      entries.length ? entries.map(([mode, n]) => h("div", { class: "hbar" }, h("span", {}, MODE_LABEL[mode] || mode),
        h("div", { class: "bar-track" }, h("span", { class: "bar-fill", vars: { width: `${(n * 100) / max}%` } })),
        h("span", { class: "num" }, `${fmt(n)} · ${pct(n, total)}%`))) : h("p", { class: "muted" }, "No data"));
  };
  $("view-travel").replaceChildren(
    h("div", { class: "two" }, list("Coming in (active bookings)", t.inbound), list("Going home (active bookings)", t.outbound)),
    h("div", { class: "side-head" }, h("h3", {}, "Company bus: riders per route and trip"), h("span", { class: "muted" }, `${t.bus.length} route/trip combinations`)),
    h("div", { class: "table-wrap" }, h("table", { class: "data" },
      h("thead", {}, h("tr", {}, h("th", {}, "Direction"), h("th", {}, "Route"), h("th", {}, "Trip"), h("th", { class: "num" }, "Riders"))),
      h("tbody", {}, t.bus.length ? t.bus.map((b) => h("tr", {}, h("td", {}, b.direction === "inbound" ? "In" : "Out"),
        h("td", {}, b.route_name, b.route_name !== b.route ? h("div", { class: "muted" }, b.route) : null), h("td", {}, h("code", {}, b.trip || "—")), h("td", { class: "num" }, fmt(b.count))))
        : h("tr", {}, h("td", { colspan: 4, class: "empty" }, "No company-bus riders."))))),
  );
}

/* ---------- coupons control ---------- */
const COUPON_META = [
  { key: "snack", title: "Snack", subtitle: "ของว่างรองท้อง", column: "snack_status" },
  { key: "crispy", title: "Crispy", subtitle: "ของว่างกรุบกรอบ", column: "crispy_status" },
  { key: "fun", title: "Fun & Ice Cream", subtitle: "เกม & ไอศกรีม", column: "fun_status" },
];

async function releaseCoupon(meta, count, button) {
  if (!state.event || !state.token) return;
  const ok = window.confirm(
    `Release "${meta.title}" (${meta.column} = 'R') for all ${fmt(count)} confirmed reservations in ${state.event}?\n\nOnce released, this action cannot be run again.`
  );
  if (!ok) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Releasing…";
  try {
    await apiPost("/admin/api/coupons/release", { event_code: state.event, coupon: meta.key });
    $("fatal").hidden = true;
    await loadSummary();
  } catch (err) {
    if (err.status !== 401) {
      $("fatal").textContent = `Couldn't release ${meta.title}: ${err.message}`;
      $("fatal").hidden = false;
      $("fatal").scrollIntoView({ block: "nearest" });
      button.disabled = false;
      button.textContent = label;
    }
  }
}

function renderCoupons() {
  const coupons = state.data.coupons || {};
  const cards = COUPON_META.map((meta) => {
    const info = coupons[meta.key] || { total: 0, closed: 0, ready: 0, redeemed: 0, released: false };
    const locked = Boolean(info.released);
    const empty = !locked && info.closed === 0;
    const btn = h(
      "button",
      {
        type: "button",
        class: locked || empty ? "btn" : "btn primary",
        disabled: locked || empty,
        onclick: (e) => releaseCoupon(meta, info.closed, e.currentTarget),
      },
      locked ? "Already released (locked)" : empty ? "No confirmed bookings" : `Release to all (${fmt(info.closed)})`
    );
    return h(
      "article",
      { class: `card coupon-card${locked ? " dim" : ""}`, "aria-disabled": locked ? "true" : null },
      h(
        "div",
        { class: "coupon-head" },
        h("div", {}, h("h3", {}, meta.title), h("p", { class: "muted" }, meta.subtitle, " · ", h("code", {}, meta.column))),
        h("span", { class: `badge ${locked ? "inactive" : "CONFIRMED"}` }, locked ? "Released" : "Not released")
      ),
      h(
        "dl",
        { class: "coupon-counts" },
        h("div", {}, h("dt", {}, "Not open (NULL)"), h("dd", { class: "num" }, fmt(info.closed))),
        h("div", {}, h("dt", {}, "Ready (R)"), h("dd", { class: "num" }, fmt(info.ready))),
        h("div", {}, h("dt", {}, "Used (Y)"), h("dd", { class: "num" }, fmt(info.redeemed)))
      ),
      h(
        "div",
        { class: "coupon-actions" },
        btn,
        locked ? h("p", { class: "muted" }, "Dimmed & locked because records already have status R or Y.") : null
      )
    );
  });
  $("view-coupons").replaceChildren(
    h(
      "div",
      { class: "side-head first" },
      h("h3", {}, "Release coupons"),
      h("span", { class: "muted" }, "Set status to R for all confirmed reservations at each coupon's scheduled release time")
    ),
    h("div", { class: "coupon-grid" }, cards)
  );
}

/* ---------- tabs & wiring ---------- */
async function downloadCsv(button, path, fallbackPrefix) {
  const eventCode = state.event || $("event").value;
  if (!eventCode || !state.token) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Downloading…";
  try {
    const url = new URL(path, location.origin);
    url.searchParams.set("event_code", eventCode);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${state.token}` }, cache: "no-store" });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try { const body = await res.json(); if (typeof body.detail === "string") detail = body.detail; } catch { /* keep default */ }
      if (res.status === 401) { signOut("Your session expired. Sign in again."); return; }
      throw new ApiError(res.status, detail);
    }
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : `${fallbackPrefix}-${eventCode}.csv`;
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const link = h("a", { href, download: filename });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    $("fatal").hidden = true;
  } catch (err) {
    if (err.status !== 401) {
      $("fatal").textContent = `Couldn't download CSV: ${err.message}`;
      $("fatal").hidden = false;
      $("fatal").scrollIntoView({ block: "nearest" });
    }
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function selectTab(tab) {
  state.tab = tab;
  for (const b of document.querySelectorAll(".side [role=tab]")) {
    const on = b.dataset.tab === tab;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
  for (const v of document.querySelectorAll(".view")) v.hidden = v.dataset.view !== tab;
  $("export-csv").hidden = tab !== "restaurants";
  $("export-unbooked-csv").hidden = tab !== "restaurants";
  if (tab === "reservations") loadReservations();
  const view = document.querySelector(`.view[data-view="${tab}"]`);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; // prefers-reduced-motion
  const headerHeight = narrowNav.matches ? document.querySelector(".side-wrap").offsetHeight : 0; // sticky nav only on narrow screens
  window.scrollTo({ top: Math.max(0, view.getBoundingClientRect().top + window.scrollY - headerHeight - 12), behavior: reduce ? "auto" : "smooth" });
}

const narrowNav = window.matchMedia("(max-width: 900px)");
function syncTabOrientation() {
  document.querySelector(".side").setAttribute("aria-orientation", narrowNav.matches ? "horizontal" : "vertical");
}
narrowNav.addEventListener("change", syncTabOrientation);
syncTabOrientation();

const tabButtons = [...document.querySelectorAll(".side [role=tab]")];
for (const b of tabButtons) {
  b.tabIndex = b.getAttribute("aria-selected") === "true" ? 0 : -1;
  b.addEventListener("click", () => selectTab(b.dataset.tab));
  b.addEventListener("keydown", (e) => {
    const horizontal = narrowNav.matches;
    const next = e.key === (horizontal ? "ArrowRight" : "ArrowDown") ? 1 : e.key === (horizontal ? "ArrowLeft" : "ArrowUp") ? -1 : 0;
    if (!next) return;
    e.preventDefault();
    const target = tabButtons[(tabButtons.indexOf(b) + next + tabButtons.length) % tabButtons.length];
    target.focus();
    selectTab(target.dataset.tab);
  });
}
$("refresh").addEventListener("click", loadSummary);
$("export-csv").addEventListener("click", () => downloadCsv($("export-csv"), "/admin/api/reservations.csv", "reservations"));
$("export-unbooked-csv").addEventListener("click", () => downloadCsv($("export-unbooked-csv"), "/admin/api/unbooked-employees.csv", "unbooked-employees"));
$("event").addEventListener("change", (e) => {
  state.event = e.target.value;
  Object.assign(state.res, { quota_id: null, pickup_id: null, offset: 0 });
  loadSummary();
});
setInterval(() => {
  if ($("auto").checked && state.token && state.data && document.visibilityState === "visible") loadSummary();
}, REFRESH_MS);

boot();
