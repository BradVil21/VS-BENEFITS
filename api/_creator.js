// Creator dashboard API (added 2026-11-13). Powers vshealthbenefits.com/creator.
//
// POST /api/creator  (rewritten to /api/voice-lookup?op=creator)
//   { op:"login", email }        -> emails a one-time sign-in link (30 min).
//                                    Always answers ok, so it never reveals who
//                                    is or isn't a creator.
//   { op:"verify", t }           -> swaps that link token for a 30-day session.
//   { op:"stats", s }            -> the creator's own numbers.
//   { op:"click", code }         -> +1 link visit (sent once a day per browser
//                                    by vs-attribution.js).
//   { op:"setpw", s, username, password } -> creates / changes the creator's
//                                    username + password (needs a session).
//   { op:"pwlogin", user, password } -> username OR email + password -> session.
//   { op:"adminlink", id, n }    -> password reset link for the admin portal
//                                    (2026-12-02). Only answers when the portal
//                                    has just written resetReq {n, at} on that
//                                    creator's record (same check-the-record
//                                    model as /api/affiliate-event). The link
//                                    works 24 hours, once, and only the newest
//                                    one works.
//
// Passwords (2026-11-15) live in vs_state/creator_auth as scrypt hashes with a
// per-account salt, never in plain text, and never in the portal's affiliates
// record. 8 wrong passwords lock that account for 15 minutes. The email link
// keeps working as the "forgot password" route.
//
// What a creator sees: their link, visits, quote requests, qualified referrals,
// earned / paid / owed and payout history. NEVER who they referred: each
// referral is a date and a status, nothing else. These are health insurance
// leads and the creator isn't licensed.
//
// The portal (vs_state/affiliates) is the source of truth. The one write here is promote(): first sign-in moves Approved -> Active creator.
// A creator set to Declined loses access on their next page load.
//
// Tokens are HMAC-signed, stateless. Key: CREATOR_PORTAL_SECRET, or derived
// from GHL_PIT_TOKEN when that isn't set (both server-only).

const crypto = require("crypto");
const L = require("./_lib");
const F = require("./_fs");

const LINK_TTL = 30 * 60 * 1000;
const INVITE_TTL = 48 * 3600 * 1000; // first-time setup link sent with the approval (2026-11-15)
const SESSION_TTL = 30 * 24 * 3600 * 1000;
const RESET_TTL = 24 * 3600 * 1000;      // admin-made password reset link (2026-12-02)
const RESET_REQ_TTL = 10 * 60 * 1000;    // portal's resetReq must be this fresh
const OK_STAGES = { approved: 1, active: 1, paused: 1 };

function key() {
  const k = process.env.CREATOR_PORTAL_SECRET || "";
  if (k) return k;
  const base = process.env.GHL_PIT_TOKEN || process.env.RESEND_API_KEY || "";
  return base ? crypto.createHash("sha256").update("vs-creator-portal:" + base).digest("hex") : "";
}
function b64u(s) { return Buffer.from(s).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function unb64u(s) { return Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); }
function sign(obj) {
  const k = key(); if (!k) return "";
  const body = b64u(JSON.stringify(obj));
  return body + "." + crypto.createHmac("sha256", k).update(body).digest("base64url");
}
function check(tok, kind) {
  const k = key(); if (!k || !tok) return null;
  const parts = String(tok).split(".");
  if (parts.length !== 2) return null;
  const want = crypto.createHmac("sha256", k).update(parts[0]).digest("base64url");
  const a = Buffer.from(want), b = Buffer.from(parts[1]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let o = null; try { o = JSON.parse(unb64u(parts[0])); } catch (e) { return null; }
  if (!o || o.k !== kind || !o.i || !(o.e > Date.now())) return null;
  return o;
}

// Which kind a token claims to be (for a friendlier "expired" message). Unverified: never trusted for access.
function tokenKind(tok) { try { return JSON.parse(unb64u(String(tok).split(".")[0])).k || ""; } catch (e) { return ""; } }
function inviteUrl(c) {
  const t = sign({ k: "invite", i: c.id, e: Date.now() + INVITE_TTL });
  return t ? L.CFG.site.replace(/\/$/, "") + "/creator#t=" + t : "";
}

function normCode(v) { return String(v || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40); }
function refOf(l) {
  const a = l && l.attribution; let r = a && a.ref ? a.ref : "";
  if (!r && a && a.source) { const m = /^Partner\s+\S+\s+(.+)$/.exec(String(a.source)); if (m) r = m[1]; }
  return normCode(r);
}
// Referral name for the creator: first name + last initial only. Never contact
// details or anything about coverage.
function shortName(first, last, full) {
  let f = String(first || "").trim(), l = String(last || "").trim();
  if (!f && full) { const p = String(full).trim().split(/\s+/); f = p[0] || ""; l = l || p.slice(1).join(" "); }
  const cap = function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ""; };
  f = cap(f.split(/\s+/)[0]).slice(0, 24);
  const li = l ? l.replace(/[^A-Za-z]/g, "").charAt(0).toUpperCase() : "";
  return f ? f + (li ? " " + li + "." : "") : "Referral";
}
function day(ts) { return new Date(ts).toLocaleDateString("en-CA", { timeZone: "America/New_York" }); }

async function creators() { const r = await F.readStore("affiliates"); return r.ok ? (r.items || []) : null; }

function json(res, code, o) { res.status(code).json(o); }

// First sign-in after approval: Approved (link sent) -> Active creator (2026-11-15).
// The only write this file makes to the portal's affiliates record, and only
// for that one stage change, with a dated note the portal shows.
async function promote(c) {
  if (!c || c.stage !== "approved") return;
  try {
    const now = Date.now();
    const when = new Date(now).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
    await F.appendRecord("affiliates", c, function (x) { return x && x.id === c.id; }, function (ex) {
      if (ex.stage !== "approved") return false;
      ex.stage = "active";
      ex.notes = "[" + when + "] Status: Active creator (signed in to their dashboard)\n" + (ex.notes || "");
      ex.updated = now;
      return true;
    });
    c.stage = "active";
  } catch (e) { /* never block sign-in */ }
}

// ---- username + password (2026-11-15) ----
const PW_MIN = 8, MAX_FAILS = 8, LOCK_MS = 15 * 60 * 1000;
function normUser(v) { return String(v || "").trim().toLowerCase(); }
function validUser(u) { return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(u); }
function hashPw(pw, salt) {
  return new Promise(function (ok, bad) {
    crypto.scrypt(String(pw), salt, 64, { N: 16384, r: 8, p: 1 }, function (e, k) { if (e) bad(e); else ok(k.toString("hex")); });
  });
}
function sameHex(a, b) {
  const x = Buffer.from(String(a), "hex"), y = Buffer.from(String(b), "hex");
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
async function auths(token) { const r = await F.readStore("creator_auth", token); return r.ok ? (r.items || []) : null; }

async function setpw(d, req, res) {
  const o = check(d.s, "sess");
  if (!o) return json(res, 401, { ok: false, error: "signed_out" });
  const username = normUser(d.username), password = String(d.password || "");
  if (!validUser(username)) return json(res, 200, { ok: false, error: "bad_username" });
  if (password.length < PW_MIN || password.length > 200) return json(res, 200, { ok: false, error: "weak_password" });
  const token = await F.fsToken();
  const [list, A] = await Promise.all([creators(), auths(token)]);
  if (!list || !A) return json(res, 503, { ok: false, error: "try_again" });
  const c = list.filter(function (x) { return x && x.id === o.i; })[0];
  if (!c || !OK_STAGES[c.stage]) return json(res, 401, { ok: false, error: "no_access" });
  // A username is one person's: not someone else's username, and not someone else's email.
  if (A.some(function (a) { return a && a.id !== c.id && a.username === username; }) ||
      list.some(function (x) { return x && x.id !== c.id && String(x.email || "").trim().toLowerCase() === username; })) {
    return json(res, 200, { ok: false, error: "username_taken" });
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await hashPw(password, salt);
  const now = Date.now();
  const w = await F.appendRecord("creator_auth", { id: c.id, username: username, salt: salt, hash: hash, fails: 0, lockUntil: 0, created: now, updated: now },
    function (x) { return x && x.id === c.id; },
    function (ex) { ex.username = username; ex.salt = salt; ex.hash = hash; ex.fails = 0; ex.lockUntil = 0; ex.updated = now; return true; });
  if (!w.ok) return json(res, 503, { ok: false, error: "try_again" });
  return json(res, 200, { ok: true, username: username });
}

async function pwlogin(d, req, res) {
  const user = normUser(d.user), password = String(d.password || "");
  const fail = function () { return json(res, 200, { ok: false, error: "bad_login" }); };
  if (!user || !password || password.length > 200) return fail();
  const token = await F.fsToken();
  const [list, A] = await Promise.all([creators(), auths(token)]);
  if (!list || !A) return json(res, 503, { ok: false, error: "try_again" });
  let c = null, a = null;
  if (user.indexOf("@") > 0) {
    c = list.filter(function (x) { return x && String(x.email || "").trim().toLowerCase() === user; })[0] || null;
    a = c ? (A.filter(function (x) { return x && x.id === c.id; })[0] || null) : null;
  } else {
    a = A.filter(function (x) { return x && x.username === user; })[0] || null;
    c = a ? (list.filter(function (x) { return x && x.id === a.id; })[0] || null) : null;
  }
  // Same work and same answer whether or not the account exists.
  const hash = await hashPw(password, (a && a.salt) || "no-such-account");
  if (!a || !c || !a.hash) return fail();
  if (a.lockUntil && a.lockUntil > Date.now()) return json(res, 200, { ok: false, error: "locked" });
  const good = sameHex(hash, a.hash);
  await F.appendRecord("creator_auth", a, function (x) { return x && x.id === a.id; }, function (ex) {
    if (good) { if (!ex.fails && !ex.lockUntil) return false; ex.fails = 0; ex.lockUntil = 0; }
    else { ex.fails = (Number(ex.fails) || 0) + 1; if (ex.fails >= MAX_FAILS) { ex.lockUntil = Date.now() + LOCK_MS; ex.fails = 0; } }
    return true;
  });
  if (!good) return fail();
  if (!OK_STAGES[c.stage] || !normCode(c.code)) return json(res, 200, { ok: false, error: "no_access" });
  await touch(c, true);
  await promote(c);
  return json(res, 200, { ok: true, s: sign({ k: "sess", i: c.id, e: Date.now() + SESSION_TTL }) });
}

// Sign-in tracking for the admin portal (2026-11-15). Kept in its own store,
// vs_state/creator_activity, so the portal's affiliates record is never written
// from here. { id, code, lastLogin, logins, lastSeen }
async function touch(c, isLogin) {
  try {
    const now = Date.now();
    await F.appendRecord("creator_activity",
      { id: c.id, code: normCode(c.code), lastLogin: isLogin ? now : 0, logins: isLogin ? 1 : 0, lastSeen: now },
      function (x) { return x && x.id === c.id; },
      function (ex) {
        if (!isLogin && ex.lastSeen && now - ex.lastSeen < 10 * 60 * 1000) return false; // at most one write per 10 min
        if (isLogin) { ex.lastLogin = now; ex.logins = (Number(ex.logins) || 0) + 1; }
        ex.lastSeen = now; ex.code = normCode(c.code);
        return true;
      });
  } catch (e) { /* tracking never blocks the dashboard */ }
}

async function login(d, req, res) {
  const email = String(d.email || "").trim().toLowerCase().slice(0, 160);
  const out = { ok: true };
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return json(res, 200, out);
  const list = await creators();
  const c = (list || []).filter(function (x) { return x && String(x.email || "").trim().toLowerCase() === email && OK_STAGES[x.stage] && normCode(x.code); })[0];
  if (!c) return json(res, 200, out); // same answer either way
  const t = sign({ k: "link", i: c.id, e: Date.now() + LINK_TTL });
  if (!t) return json(res, 200, out);
  const url = L.CFG.site.replace(/\/$/, "") + "/creator#t=" + t;
  const first = L.esc(String(c.firstName || "").split(" ")[0]);
  const html = L.shell(
    '<p style="margin:0 0 14px">Hi' + (first ? " " + first : "") + ',</p>' +
    '<p style="margin:0 0 18px">Tap below to open your VS Health Benefits creator dashboard. The link works for 30 minutes.</p>' +
    L.btn(url, "Open my dashboard") +
    '<p style="margin:18px 0 0;font-size:13px;color:#5a6b80">Didn\'t ask for this? You can ignore this email.</p>',
    "Your creator dashboard sign-in link");
  const sent = await L.sendEmail({ to: email, subject: "Your creator dashboard sign-in link", html: html });
  if (!sent.ok) {
    // Fall back to the GHL contact (text + email through "Affiliate - Send Update").
    try {
      const AE = require("./_affiliate-event");
      if (AE.notifyLogin) await AE.notifyLogin(c, url);
    } catch (e) { /* nothing else to try */ }
  }
  return json(res, 200, out);
}

async function adminlink(d, req, res) {
  const id = String(d.id || ""), n = String(d.n || "");
  if (!id || n.length < 16) return json(res, 400, { ok: false, error: "bad_request" });
  const list = await creators();
  if (!list) return json(res, 503, { ok: false, error: "try_again" });
  const c = list.filter(function (x) { return x && x.id === id; })[0];
  if (!c) return json(res, 404, { ok: false, error: "not_found" });
  const r = c.resetReq || {};
  if (r.n !== n || !(Date.now() - Number(r.at || 0) < RESET_REQ_TTL)) return json(res, 403, { ok: false, error: "not_requested" });
  if (!OK_STAGES[c.stage]) return json(res, 200, { ok: false, error: "no_access" });
  const t = sign({ k: "reset", i: c.id, n: n, t: Date.now(), e: Date.now() + RESET_TTL });
  if (!t) return json(res, 503, { ok: false, error: "not_configured" });
  return json(res, 200, { ok: true, url: L.CFG.site.replace(/\/$/, "") + "/creator#t=" + t, hours: 24 });
}

async function verify(d, req, res) {
  // A 30-minute email sign-in link, the 48-hour setup link from the approval message,
  // or a 24-hour password reset link made in the admin portal.
  const inv = check(d.t, "invite");
  const rst = inv ? null : check(d.t, "reset");
  const o = inv || rst || check(d.t, "link");
  if (!o) return json(res, 401, { ok: false, error: "expired", invite: tokenKind(d.t) === "invite", reset: tokenKind(d.t) === "reset" });
  const list = await creators();
  const c = (list || []).filter(function (x) { return x && x.id === o.i; })[0];
  if (!c || !OK_STAGES[c.stage]) return json(res, 401, { ok: false, error: "no_access" });
  if (rst) {
    // Only the newest reset link for this creator works, and only until a password is saved with it.
    if (!c.resetReq || c.resetReq.n !== rst.n) return json(res, 401, { ok: false, error: "reset_replaced", reset: true });
    const A = await auths();
    if (A && A.some(function (a) { return a && a.id === c.id && a.hash && Number(a.updated || 0) > Number(rst.t || 0); })) return json(res, 401, { ok: false, error: "reset_used", reset: true });
  }
  if (inv) {
    // The setup link is for the first visit only: once a password exists, it stops working.
    const A = await auths();
    if (A && A.some(function (a) { return a && a.id === c.id && a.hash; })) return json(res, 401, { ok: false, error: "invite_used" });
  }
  await touch(c, true);
  await promote(c);
  return json(res, 200, { ok: true, invite: !!inv, reset: !!rst, s: sign({ k: "sess", i: c.id, e: Date.now() + SESSION_TTL }) });
}

async function stats(d, req, res) {
  const o = check(d.s, "sess");
  if (!o) return json(res, 401, { ok: false, error: "signed_out" });
  const token = await F.fsToken();
  const [aff, ind, biz, clk, au] = await Promise.all([F.readStore("affiliates", token), F.readStore("leads", token), F.readStore("biz_leads", token), F.readStore("creator_clicks", token), F.readStore("creator_auth", token)]);
  if (!aff.ok) return json(res, 503, { ok: false, error: "try_again" });
  const c = (aff.items || []).filter(function (x) { return x && x.id === o.i; })[0];
  if (!c || !OK_STAGES[c.stage]) return json(res, 401, { ok: false, error: "no_access" });
  const code = normCode(c.code), reward = Number(c.reward) || 0, refs = c.refs || {};
  await touch(c, false);
  await promote(c); // creators who were already signed in before this change

  const list = [];
  (ind.items || []).forEach(function (l) { if (l && refOf(l) === code) list.push({ key: "ind:" + l.id, at: Number(l.created) || 0, name: shortName(l.firstName, l.lastName, l.name), dead: l.stage === "dead" }); });
  (biz.items || []).forEach(function (b) { if (b && refOf(b) === code) list.push({ key: "biz:" + b.id, at: Number(b.created) || 0, name: shortName(b.firstName, b.lastName, b.contact || b.company), dead: b.stage === "dead" }); });
  list.sort(function (a, b) { return b.at - a.at; });
  let q = 0, unpaid = 0, paidN = 0;
  const referrals = list.map(function (x, i) {
    const r = refs[x.key];
    // What the creator sees (2026-11-18): approved/paid when Bradley marks it qualified,
    // "not_selected" when the lead is moved to Dead Lead, "reviewing" when he flags it.
    const st = r && r.q ? (r.paid ? "paid" : "approved") : (x.dead ? "not_selected" : (r && r.rv ? "reviewing" : "requested"));
    if (r && r.q) { q++; if (r.paid) paidN++; else unpaid++; }
    return { n: list.length - i, name: x.name, date: x.at ? day(x.at) : "", status: st, type: x.key.slice(0, 3) === "biz" ? "Business" : "Individual" };
  });
  const payouts = (c.payouts || []).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); })
    .map(function (p) { return { date: p.at ? day(p.at) : "", amount: Number(p.amount) || 0, count: (p.keys || []).length, how: String(p.note || "").slice(0, 40) }; });
  const paidAmt = payouts.reduce(function (s, p) { return s + p.amount; }, 0);

  const cr = (clk.items || []).filter(function (x) { return x && x.code === code; })[0] || { total: 0, days: {} };
  const since = day(Date.now() - 29 * 864e5), today = day(Date.now());
  let clicks30 = 0; const spark = [];
  for (let i = 29; i >= 0; i--) { const dd = day(Date.now() - i * 864e5); const n = Number((cr.days || {})[dd]) || 0; spark.push(n); }
  Object.keys(cr.days || {}).forEach(function (dd) { if (dd >= since && dd <= today) clicks30 += Number(cr.days[dd]) || 0; });

  return json(res, 200, {
    ok: true,
    creator: { firstName: c.firstName || "", lastName: c.lastName || "", code: code, stage: c.stage, since: c.created ? day(c.created) : "" },
    account: (function () { const a = au.ok ? (au.items || []).filter(function (x) { return x && x.id === c.id && x.hash; })[0] : null; return { hasPassword: !!a, username: a ? a.username : "", ok: au.ok }; })(),
    link: L.CFG.site.replace(/\/$/, "") + "/" + code,
    reward: reward,
    totals: { clicks: Number(cr.total) || 0, clicks30: clicks30, spark: spark, requests: list.length, qualified: q, earned: q * reward, paid: paidAmt, owed: unpaid * reward, unpaid: unpaid },
    referrals: referrals.slice(0, 200),
    payouts: payouts,
  });
}

async function click(d, req, res) {
  const code = normCode(d.code);
  if (!code) return json(res, 200, { ok: true });
  try {
    const list = await creators();
    if (!list || !list.some(function (x) { return x && normCode(x.code) === code && OK_STAGES[x.stage]; })) return json(res, 200, { ok: true });
    const dd = day(Date.now()), cut = day(Date.now() - 400 * 864e5);
    await F.appendRecord("creator_clicks", { code: code, total: 1, days: { [dd]: 1 } },
      function (x) { return x && x.code === code; },
      function (ex) {
        ex.total = (Number(ex.total) || 0) + 1;
        ex.days = ex.days || {};
        ex.days[dd] = (Number(ex.days[dd]) || 0) + 1;
        Object.keys(ex.days).forEach(function (k) { if (k < cut) delete ex.days[k]; });
        return true;
      });
  } catch (e) { /* a lost click is fine */ }
  // Answer only after the write: Vercel can freeze the function once it responds.
  return json(res, 200, { ok: true });
}

module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  d = d || {};
  const op = String(d.op || (req.query && req.query.action) || "");
  try {
    if (op === "login") return await login(d, req, res);
    if (op === "verify") return await verify(d, req, res);
    if (op === "stats") return await stats(d, req, res);
    if (op === "click") return await click(d, req, res);
    if (op === "setpw") return await setpw(d, req, res);
    if (op === "pwlogin") return await pwlogin(d, req, res);
    if (op === "adminlink") return await adminlink(d, req, res);
  } catch (e) { if (!res.headersSent) return json(res, 500, { ok: false, error: "server" }); return; }
  return json(res, 400, { ok: false, error: "bad_op" });
};
module.exports._sign = sign; module.exports._check = check; module.exports.inviteUrl = inviteUrl;
