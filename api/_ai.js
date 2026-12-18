// AI helper for the admin portal (added 2026-12-18).
//
// POST /api/ai   (rewritten to /api/voice-lookup?op=ai, so it doesn't count as a 13th function)
// Header: x-vs-ai-key: <AI_PASSCODE>
// Body:   { task: "prep" | "draft", channel: "text" | "email", lang: "en" | "es", lead: { ...see below } }
// Reply:  { text } or { error }
//
// What it does
//   prep  → a short call-prep brief for one lead or business lead
//   draft → a follow-up text or email in Bradley's voice, for him to edit and send himself (nothing is sent)
//
// Privacy: the portal only sends the first name, stage, source, state and the notes/activity text, with
// phone numbers, emails, SSNs, birth dates, street addresses and last names removed before it leaves
// the browser. This file strips phones/emails/SSNs again as a second check. Nothing is stored here.
//
// ENV VARS (Vercel -> Project -> Settings -> Environment Variables), then redeploy:
//   ANTHROPIC_API_KEY   from console.anthropic.com -> API keys
//   AI_PASSCODE         any long phrase you choose; type the same phrase once in the portal
//   AI_MODEL            optional, default "claude-sonnet-5-5" (use "claude-haiku-5-5" for cheaper/faster)

const crypto = require("crypto");

const MODEL = process.env.AI_MODEL || "claude-sonnet-5-5";
const MAX_IN = 9000; // characters of lead context we accept

function same(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// second pass, in case anything slipped through the browser-side scrub
function scrub(s) {
  return String(s == null ? "" : s)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[ssn]")
    .replace(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[phone]")
    .slice(0, MAX_IN);
}

// simple per-instance limit so a stuck button can't run up the bill
const hits = [];
function limited() {
  const now = Date.now();
  while (hits.length && now - hits[0] > 60000) hits.shift();
  if (hits.length >= 20) return true;
  hits.push(now);
  return false;
}

const ABOUT =
  "You help Bradley Vilsaint, a licensed health insurance agent and owner of VS Health Benefits (Miami, Florida; licensed in 31 states). " +
  "He sells individual/family health plans (ACA and private PPO), plans for truck drivers and the self-employed, and small-business group health. " +
  "You get one lead's details from his CRM. Use only those details; never invent facts, prices, plan names or promises. " +
  "If something important is unknown, say so plainly.";

function prompt(task, channel, lang, leadText) {
  const spanish = lang === "es";
  if (task === "prep") {
    return {
      system: ABOUT + " Write a call-prep brief Bradley can read in 20 seconds before he dials. Plain text, no markdown headings.",
      user:
        "Lead details:\n" + leadText + "\n\n" +
        "Write exactly these 4 short lines (each under 25 words):\n" +
        "Who: who they are and what they want.\n" +
        "So far: what has happened (calls, quotes, objections), with dates if known.\n" +
        "Say: a natural opening line for this call.\n" +
        "Goal: the one outcome to get from this call (e.g. book a quote review, get the census, get the application signed).",
    };
  }
  const isEmail = channel === "email";
  return {
    system: ABOUT +
      " Write a follow-up " + (isEmail ? "email" : "text message") + " from Bradley to this lead" + (spanish ? ", in Spanish" : "") + ". " +
      "Warm, short, human, no pressure, no emojis overload (one at most). " +
      "Insurance rules: no guarantees, no specific premiums or savings unless the details already state them, no medical advice. " +
      "Use the person's first name only. End with \"- Bradley, VS Health Benefits\"" + (isEmail ? " and the phone number (954) 866-6872." : "."),
    user:
      "Lead details:\n" + leadText + "\n\n" +
      (isEmail
        ? "Write the email as:\nSubject: ...\n\n<body, 60-120 words>"
        : "Write one text message, under 300 characters. Only the message, nothing else.") +
      " Base it on where things stand (stage, last contact, notes) and ask one easy question that moves it forward.",
  };
}

module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }

  const key = process.env.ANTHROPIC_API_KEY;
  const pass = process.env.AI_PASSCODE;
  if (!key || !pass) {
    res.status(503).json({ error: "not_configured", missing: [!key && "ANTHROPIC_API_KEY", !pass && "AI_PASSCODE"].filter(Boolean) });
    return;
  }
  if (!same(req.headers && req.headers["x-vs-ai-key"], pass)) { res.status(401).json({ error: "bad_passcode" }); return; }
  if (limited()) { res.status(429).json({ error: "Too many requests, try again in a minute" }); return; }

  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  d = d || {};
  const task = d.task === "draft" ? "draft" : "prep";
  const channel = d.channel === "email" ? "email" : "text";
  const lang = d.lang === "es" ? "es" : "en";
  const lead = d.lead && typeof d.lead === "object" ? d.lead : {};
  const leadText = scrub(Object.keys(lead).map(function (k) {
    const v = lead[k];
    if (v == null || v === "") return "";
    return k + ": " + (Array.isArray(v) ? v.join("\n  - ") : typeof v === "object" ? JSON.stringify(v) : String(v));
  }).filter(Boolean).join("\n"));
  if (!leadText) { res.status(400).json({ error: "No lead details sent" }); return; }

  const p = prompt(task, channel, lang, leadText);
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 700, system: p.system, messages: [{ role: "user", content: p.user }] }),
    });
    let j = null;
    try { j = await r.json(); } catch (e) { /* ignore */ }
    if (!r.ok) {
      const msg = (j && j.error && j.error.message) || ("AI service error " + r.status);
      res.status(502).json({ error: msg });
      return;
    }
    const text = ((j && j.content) || []).filter(function (c) { return c && c.type === "text"; }).map(function (c) { return c.text; }).join("\n").trim();
    res.status(200).json({ text: text, model: MODEL });
  } catch (e) {
    res.status(502).json({ error: "Could not reach the AI service" });
  }
};
