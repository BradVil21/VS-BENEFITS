// Live inbox for the admin portal (added 2026-12-24).
//
// POST /api/inbox   (rewritten to /api/voice-lookup?op=inbox, so it doesn't count as a 13th function)
// Header: x-vs-admin-key: <INBOX_PASSCODE, or AI_PASSCODE if INBOX_PASSCODE isn't set>
// Body:   { action, ... }
//
//   list    { limit? }                                   -> recent GHL conversations (texts, web chat, FB/IG)
//   thread  { conversationId, contactId }                -> that conversation's messages + the contact's tags
//   send    { conversationId, contactId, channel, text }  -> sends the reply through GHL (SMS, Live_Chat, FB, IG, WhatsApp)
//   connect { conversationId, contactId, channel, agent } -> tags the contact "agent-connected" and posts
//                                                            "[Agent | Bradley.V] has connected."
//   end     { conversationId, contactId, channel, agent } -> posts "... has ended the chat." (web chat only),
//                                                            swaps the tag to "agent-ended", marks it read
//   history { contactId? , phone?, email? }              -> every GHL conversation with that person, merged (for profiles)
//   dnd     { contactId, on }                            -> turns Do Not Disturb on/off in GHL (all channels)
//
// Replies go out as Bradley's GHL user (GHL_AGENT_USER_ID), so the chat widget shows his profile picture (the VS logo).
// A second GHL workflow turns the AI back on: tag added = agent-ended -> Conversation AI status Active.
//
// Turning the AI off: GHL has no API switch for Conversation AI, so a GHL workflow does it:
//   Trigger "Contact Tag" added = agent-connected  ->  action "Update Conversation AI Bot and Status" = Inactive.
// Messages sent here are also "manual" messages, which put the bot to sleep if its Manual Message sleep setting is on.
//
// ENV: GHL_PIT_TOKEN (already set; needs the conversations read/write and contacts write scopes),
//      GHL_LOCATION_ID (optional), INBOX_PASSCODE or AI_PASSCODE.

const crypto = require("crypto");

const BASE = "https://services.leadconnectorhq.com";
const LOCATION = process.env.GHL_LOCATION_ID || "cNCy6JUURpb4eBDdb9bU";
const TAG_ON = "agent-connected";
const TAG_OFF = "agent-ended";
const ID = /^[A-Za-z0-9_-]{6,80}$/;
const CHANNELS = { SMS: 1, Live_Chat: 1, FB: 1, IG: 1, WhatsApp: 1 };
const AGENT_USER = process.env.GHL_AGENT_USER_ID || "hie0idoVLSwO5DZZd0m3"; // Bradley's GHL user
const DND_CH = ["SMS", "Call", "Email", "WhatsApp", "GMB", "FB"];

function same(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

const hits = [];
function limited() {
  const now = Date.now();
  while (hits.length && now - hits[0] > 60000) hits.shift();
  if (hits.length >= 240) return true; // ~4/sec per instance: polling plus replies
  hits.push(now);
  return false;
}

async function ghl(path, method, body, version) {
  const token = process.env.GHL_PIT_TOKEN;
  if (!token) return { ok: false, status: 0, json: { message: "GHL_PIT_TOKEN is not set" } };
  try {
    const r = await fetch(BASE + path, {
      method: method || "GET",
      headers: {
        Authorization: "Bearer " + token,
        Version: version || "2021-04-15",
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* ignore */ }
    return { ok: r.ok, status: r.status, json };
  } catch (e) {
    return { ok: false, status: 0, json: { message: String((e && e.message) || e) } };
  }
}

function fail(res, r, what) {
  const msg = (r.json && (r.json.message || r.json.msg || r.json.error)) || ("GHL error " + r.status);
  const scope = r.status === 401 || r.status === 403;
  res.status(502).json({ error: what + ": " + (Array.isArray(msg) ? msg.join(", ") : msg), scope: scope });
}

function ms(v) {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  const n = Number(v);
  if (!isNaN(n)) return n;
  const t = Date.parse(v);
  return isNaN(t) ? 0 : t;
}

// GHL message type -> the channel a reply goes out on
function channelOf(t) {
  t = String(t || "").toUpperCase();
  if (/LIVE_CHAT/.test(t)) return "Live_Chat";
  if (/FACEBOOK|\bFB\b/.test(t)) return "FB";
  if (/INSTAGRAM|\bIG\b/.test(t)) return "IG";
  if (/WHATSAPP/.test(t)) return "WhatsApp";
  if (/EMAIL/.test(t)) return "Email";
  if (/CALL|VOICEMAIL/.test(t)) return "Call";
  return "SMS";
}

function agentName(a) {
  const s = String(a || "").replace(/[^A-Za-z .'-]/g, "").trim();
  if (!s) return "Bradley.V";
  const p = s.split(/\s+/);
  return p.length > 1 ? p[0] + "." + p[p.length - 1].charAt(0).toUpperCase() : p[0];
}

async function list(d, res) {
  const limit = Math.max(5, Math.min(50, Number(d.limit) || 30));
  const r = await ghl("/conversations/search?locationId=" + encodeURIComponent(LOCATION) +
    "&limit=" + limit + "&sort=desc&sortBy=last_message_date");
  if (!r.ok) return fail(res, r, "Couldn't load conversations");
  const rows = ((r.json && r.json.conversations) || []).map(function (c) {
    return {
      id: c.id,
      contactId: c.contactId,
      name: c.fullName || c.contactName || [c.firstName, c.lastName].filter(Boolean).join(" ") || c.phone || c.email || "Unknown",
      phone: c.phone || "",
      email: c.email || "",
      last: String(c.lastMessageBody || "").slice(0, 240),
      lastAt: ms(c.lastMessageDate || c.dateUpdated),
      lastType: c.lastMessageType || c.type || "",
      lastDir: c.lastMessageDirection || "",
      channel: channelOf(c.lastMessageType || c.type),
      unread: Number(c.unreadCount) || 0,
      tags: Array.isArray(c.tags) ? c.tags : [],
    };
  }).filter(function (c) { return c.id && c.contactId; });
  res.status(200).json({ conversations: rows, at: Date.now() });
}

function mapMsgs(raw) {
  return (Array.isArray(raw) ? raw : []).map(function (x) {
    const type = x.messageType || x.type || "";
    const info = /INFO|ACTIVITY/.test(String(type).toUpperCase());
    return {
      id: x.id,
      at: ms(x.dateAdded || x.dateUpdated),
      dir: x.direction || (info ? "system" : ""),
      body: String(x.body || (x.meta && x.meta.body) || "").slice(0, 4000),
      type: type,
      channel: channelOf(type),
      source: x.source || "",
      userId: x.userId || "",
      status: x.status || "",
      info: info,
      attachments: Array.isArray(x.attachments) ? x.attachments.slice(0, 5) : [],
    };
  }).filter(function (x) { return x.body || x.attachments.length || x.info; })
    .sort(function (a, b) { return a.at - b.at; });
}

function dndOf(ct) {
  const ds = (ct && ct.dndSettings) || {};
  const chans = Object.keys(ds).filter(function (k) { return ds[k] && String(ds[k].status).toLowerCase() === "active"; });
  return { on: !!(ct && ct.dnd) || chans.length > 0, channels: chans };
}

async function thread(d, res) {
  if (!ID.test(d.conversationId || "") || !ID.test(d.contactId || "")) { res.status(400).json({ error: "Bad conversation" }); return; }
  const [m, c] = await Promise.all([
    ghl("/conversations/" + d.conversationId + "/messages?limit=60"),
    ghl("/contacts/" + d.contactId, "GET", null, "2021-07-28"),
  ]);
  if (!m.ok) return fail(res, m, "Couldn't load messages");
  const raw = (m.json && m.json.messages && (m.json.messages.messages || m.json.messages)) || [];
  const msgs = mapMsgs(raw);
  const ct = (c.ok && c.json && (c.json.contact || c.json)) || {};
  res.status(200).json({
    messages: msgs,
    contact: {
      id: d.contactId,
      name: ct.contactName || [ct.firstName, ct.lastName].filter(Boolean).join(" ") || ct.name || "",
      phone: ct.phone || "",
      email: ct.email || "",
      tags: Array.isArray(ct.tags) ? ct.tags : [],
      dnd: dndOf(ct),
    },
    connected: Array.isArray(ct.tags) && ct.tags.indexOf(TAG_ON) >= 0,
    at: Date.now(),
  });
}

async function sendMsg(contactId, channel, text) {
  const body = { type: channel, contactId: contactId, message: text };
  if (ID.test(AGENT_USER)) body.userId = AGENT_USER; // shows as Bradley (his GHL photo) in the chat
  let r = await ghl("/conversations/messages", "POST", body, "2021-07-28");
  if (!r.ok && body.userId && (r.status === 400 || r.status === 422)) {
    delete body.userId; // GHL didn't take the user: send it anyway
    r = await ghl("/conversations/messages", "POST", body, "2021-07-28");
  }
  return r;
}

async function send(d, res) {
  const text = String(d.text || "").trim().slice(0, 1500);
  const channel = CHANNELS[d.channel] ? d.channel : "SMS";
  if (!ID.test(d.contactId || "") || !text) { res.status(400).json({ error: "Nothing to send" }); return; }
  const r = await sendMsg(d.contactId, channel, text);
  if (!r.ok) return fail(res, r, "Couldn't send");
  res.status(200).json({ ok: true, messageId: r.json && (r.json.messageId || r.json.id), conversationId: r.json && r.json.conversationId });
}

async function connect(d, res) {
  const channel = CHANNELS[d.channel] ? d.channel : "SMS";
  if (!ID.test(d.contactId || "")) { res.status(400).json({ error: "Bad contact" }); return; }
  const t = await ghl("/contacts/" + d.contactId + "/tags", "POST", { tags: [TAG_ON] }, "2021-07-28");
  await ghl("/contacts/" + d.contactId + "/tags", "DELETE", { tags: [TAG_OFF] }, "2021-07-28");
  const line = "[Agent | " + agentName(d.agent) + "] has connected.";
  const s = await sendMsg(d.contactId, channel, line);
  if (!s.ok) return fail(res, s, "Connected, but the message didn't send");
  res.status(200).json({ ok: true, tagged: t.ok, line: line });
}

async function end(d, res) {
  const channel = CHANNELS[d.channel] ? d.channel : "SMS";
  if (!ID.test(d.contactId || "")) { res.status(400).json({ error: "Bad contact" }); return; }
  let line = "";
  if (channel === "Live_Chat") {
    line = "[Agent | " + agentName(d.agent) + "] has ended the chat. Thanks for chatting with VS Health Benefits!";
    await sendMsg(d.contactId, channel, line);
  }
  await ghl("/contacts/" + d.contactId + "/tags", "DELETE", { tags: [TAG_ON] }, "2021-07-28");
  await ghl("/contacts/" + d.contactId + "/tags", "POST", { tags: [TAG_OFF] }, "2021-07-28");
  if (ID.test(d.conversationId || "")) {
    await ghl("/conversations/" + d.conversationId, "PUT", { locationId: LOCATION, unreadCount: 0 });
  }
  res.status(200).json({ ok: true, line: line });
}

async function findContact(d) {
  if (ID.test(d.contactId || "")) return d.contactId;
  const digits = String(d.phone || "").replace(/\D/g, "");
  const email = String(d.email || "").trim().toLowerCase();
  const tries = [];
  if (digits.length >= 10) tries.push("number=" + encodeURIComponent("+" + (digits.length === 10 ? "1" + digits : digits)));
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) tries.push("email=" + encodeURIComponent(email));
  for (let i = 0; i < tries.length; i++) {
    const r = await ghl("/contacts/search/duplicate?locationId=" + encodeURIComponent(LOCATION) + "&" + tries[i], "GET", null, "2021-07-28");
    const c = r.ok && r.json && r.json.contact;
    if (c && ID.test(c.id || "")) return c.id;
  }
  return "";
}

async function history(d, res) {
  const id = await findContact(d);
  if (!id) { res.status(200).json({ found: false, messages: [], conversations: [] }); return; }
  const [cv, c] = await Promise.all([
    ghl("/conversations/search?locationId=" + encodeURIComponent(LOCATION) + "&contactId=" + id + "&limit=10&sort=desc&sortBy=last_message_date"),
    ghl("/contacts/" + id, "GET", null, "2021-07-28"),
  ]);
  if (!cv.ok) return fail(res, cv, "Couldn't load conversations");
  const convs = ((cv.json && cv.json.conversations) || []).filter(function (x) { return ID.test(x.id || ""); }).slice(0, 4);
  const pages = await Promise.all(convs.map(function (x) { return ghl("/conversations/" + x.id + "/messages?limit=100"); }));
  let all = [];
  pages.forEach(function (m, i) {
    if (!m.ok) return;
    const raw = (m.json && m.json.messages && (m.json.messages.messages || m.json.messages)) || [];
    all = all.concat(mapMsgs(raw).map(function (x) { x.conv = convs[i].id; return x; }));
  });
  all.sort(function (a, b) { return a.at - b.at; });
  const ct = (c.ok && c.json && (c.json.contact || c.json)) || {};
  res.status(200).json({
    found: true,
    contact: {
      id: id,
      name: ct.contactName || [ct.firstName, ct.lastName].filter(Boolean).join(" ") || "",
      phone: ct.phone || "", email: ct.email || "",
      tags: Array.isArray(ct.tags) ? ct.tags : [],
      dnd: dndOf(ct),
    },
    conversations: convs.map(function (x) {
      return { id: x.id, contactId: id, channel: channelOf(x.lastMessageType || x.type), lastAt: ms(x.lastMessageDate || x.dateUpdated), last: String(x.lastMessageBody || "").slice(0, 240), unread: Number(x.unreadCount) || 0, name: x.fullName || x.contactName || "", phone: x.phone || "", email: x.email || "", tags: Array.isArray(x.tags) ? x.tags : [] };
    }),
    messages: all.slice(-300),
    at: Date.now(),
  });
}

async function dnd(d, res) {
  if (!ID.test(d.contactId || "")) { res.status(400).json({ error: "Bad contact" }); return; }
  const on = d.on === true;
  const st = { status: on ? "active" : "inactive", message: on ? "Turned on from the admin portal" : "Turned off from the admin portal", code: "" };
  const settings = {};
  DND_CH.forEach(function (k) { settings[k] = st; });
  let r = await ghl("/contacts/" + d.contactId, "PUT", { dnd: on, dndSettings: settings }, "2021-07-28");
  if (!r.ok && (r.status === 400 || r.status === 422)) r = await ghl("/contacts/" + d.contactId, "PUT", { dnd: on }, "2021-07-28");
  if (!r.ok) return fail(res, r, on ? "Couldn't turn DND on" : "Couldn't take DND off");
  const ct = (r.json && (r.json.contact || r.json)) || {};
  res.status(200).json({ ok: true, dnd: ct.dndSettings || ct.dnd != null ? dndOf(ct) : { on: on, channels: on ? DND_CH : [] } });
}

module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  const pass = process.env.INBOX_PASSCODE || process.env.AI_PASSCODE;
  if (!pass) { res.status(503).json({ error: "not_configured" }); return; }
  if (!same(req.headers && req.headers["x-vs-admin-key"], pass)) { res.status(401).json({ error: "bad_passcode" }); return; }
  if (limited()) { res.status(429).json({ error: "Too many requests, try again in a minute" }); return; }
  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  d = d || {};
  try {
    if (d.action === "list") return await list(d, res);
    if (d.action === "thread") return await thread(d, res);
    if (d.action === "send") return await send(d, res);
    if (d.action === "connect") return await connect(d, res);
    if (d.action === "end") return await end(d, res);
    if (d.action === "history") return await history(d, res);
    if (d.action === "dnd") return await dnd(d, res);
    res.status(400).json({ error: "Unknown action" });
  } catch (e) {
    res.status(500).json({ error: "Inbox error" });
  }
};
