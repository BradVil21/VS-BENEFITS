// Vercel serverless function: capture an ABANDONED / IN-PROGRESS quote "draft".
//
// Purpose: first-party abandoned/in-progress lead capture. The website auto-calls
// this from the /quote funnel as the visitor fills it in — even if they never press
// submit. It stores the partial info as a GoHighLevel contact tagged as a draft so
// Bradley can follow up. When the visitor later completes the full quote, the same
// email upserts the SAME contact (no duplicate lead).
//
// Security / privacy by design:
//   - POST only, JSON only, CORS locked to the site origin.
//   - Server-side validation + sanitisation of every field (never trust the client).
//   - Writes the partial to BOTH GoHighLevel and the admin portal board, so a
//     visitor who never pressed submit still shows up as a New Lead with a
//     number to call. The board write dedupes on phone/email, so finishing the
//     quote later updates that same card rather than opening a second one.
//   - Requires a valid phone OR email to write to the backend. Phone is the
//     primary dedup key because the /quote funnel now asks for ZIP + phone before
//     name and email, so an abandoned quote still arrives with a number to call.
//     GoHighLevel's upsert matches on phone (then email), so when the visitor
//     later finishes the quote it fills in the SAME contact, not a second one.
//   - Length caps to stop oversized/abusive payloads.
//   - Encrypted in transit (Vercel serves this over HTTPS/TLS only).
//   - Safe by design: if GHL_PIT_TOKEN is missing, the write is skipped
//     and the function still returns 200 so the site never breaks.
//
// See api/_lib.js for shared helpers and env vars.

const L = require("./_lib");
const LEADSYNC = require("./lead-sync");

// Only accept requests from our own site (defence-in-depth; the data is first-party).
const ALLOWED_ORIGINS = [
  "https://www.vshealthbenefits.com",
  "https://vshealthbenefits.com",
];

function pickOrigin(req) {
  const o = String((req.headers && req.headers.origin) || "");
  return ALLOWED_ORIGINS.indexOf(o) !== -1 ? o : ALLOWED_ORIGINS[0];
}

// Trim + hard length cap. Never store more than we need.
function clean(v, max) {
  return String(v == null ? "" : v).trim().slice(0, max || 120);
}

// Conservative server-side email check (mirrors the client, but the server is the
// source of truth). Returns a normalised lowercase email or "".
function validEmail(v) {
  const s = clean(v, 120).toLowerCase();
  const m = /^([^\s@]+)@([^\s@]+\.[a-z]{2,})$/.exec(s);
  if (!m) return "";
  if (/\.\.|^\.|\.$/.test(m[1])) return "";
  return s;
}

// Digits-only US phone, 10 digits (drops a leading country code). Returns "" if bad.
function validPhone(v) {
  let d = clean(v, 25).replace(/\D/g, "");
  if (d.length === 11 && d.charAt(0) === "1") d = d.slice(1);
  if (d.length !== 10) return "";
  if (/^(\d)\1{9}$/.test(d)) return "";               // all same digit
  if (d.slice(0, 3) === "555" || d.slice(3, 6) === "555") return "";
  // North American numbering rules. Without these, junk like 1423307434 or
  // 0123456789 opened a lead card and a CRM contact with nothing to call.
  const area = d.slice(0, 3), exch = d.slice(3, 6);
  if (area.charAt(0) === "0" || area.charAt(0) === "1") return "";
  if (exch.charAt(0) === "0" || exch.charAt(0) === "1") return "";
  if (area.charAt(1) === "9" && area.charAt(2) === "9") return "";   // reserved
  if (d === "1234567890" || d === "0123456789") return "";
  return d;
}

// A company name has to read like a name. Digits-only values were arriving as
// company names because the funnel falls back to the phone when the field is
// blank, which put a phone number on the board as the company.
function validCompany(v) {
  const c = clean(v, 120);
  if (!c) return "";
  if (!/[A-Za-z]{2}/.test(c)) return "";               // needs real letters
  if (/^\d[\d\s().+-]*$/.test(c)) return "";          // digits / phone shaped
  return c;
}

module.exports = async (req, res) => {
  const origin = pickOrigin(req);
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  d = d || {};

  // 2026-12-11: partial (not-submitted) form captures are OFF. Bradley only wants a
  // lead once the visitor finishes the form: phone-only abandons were mostly not
  // real people. Finished forms still arrive through /api/lead-sync, and phone
  // calls (missed calls via the GHL webhook, the Voice AI via /api/voice-lead)
  // are untouched. The only thing still accepted here is a deliberate signup that
  // uses this endpoint as its submit (the open-enrollment reminder box).
  // To turn partial capture back on, set CAPTURE_PARTIAL_LEADS=1 in Vercel.
  {
    const completedSignup = d.capture === "oe-reminder";
    if (!completedSignup && process.env.CAPTURE_PARTIAL_LEADS !== "1") {
      res.status(200).json({ ok: true, skipped: "partial_capture_off" });
      return;
    }
  }

  // Blocked people (api/_lib.js guardBanned): checked here on the server, so a
  // ban holds even when the edge lets a request through or they change network.
  if (await L.guardBanned(req, res, d)) return;

  // 1) First-party auto-capture from our own /quote form: store partial (not-yet-
  //    submitted) quotes so an advisor can follow up. There is no opt-in checkbox
  //    anymore; a valid email (checked below) is the only hard requirement.
  const optIn = d.optIn === true || d.optIn === "true";

  // Junk filter (api/_lib.js): two or more bad signals drops the draft and
  // blocks the visitor, same as a full submission.
  {
    const j = L.junkSignals(d);
    if (j.junk) {
      const b = await L.autoBlockVisitor(L.visitorMeta(req, d), j.signals,
        [d.firstName, d.lastName, d.email, d.phone].filter(Boolean).join(" / "));
      res.status(200).json({ ok: true, skipped: "junk", blocked: !!b.ok });
      return;
    }
  }

  // 2) Validate the dedup key. Either a real phone or a real email will do.
  const email = validEmail(d.email || d.contactEmail);
  const phone = validPhone(d.phone || d.contactPhone || d.businessPhone);
  if (!email && !phone) {
    res.status(200).json({ ok: false, skipped: "no_valid_contact" });
    return;
  }

  // 3) Sanitise the rest.
  const firstName = clean(d.firstName || d.ownerFirstName, 60);
  const lastName = clean(d.lastName || d.ownerLastName, 60);
  const zip = clean(d.zip || d.businessZip, 10).replace(/\D/g, "").slice(0, 5);
  const address = clean(d.address || d.businessAddress, 160);
  const state = clean(d.state || d.businessState, 30);
  const company = validCompany(d.company);
  const type = d.type === "business" ? "business" : "individual";
  const step = clean(d.step, 20);
  // Whatever the funnel knows that is not a plain contact field - situation,
  // income band, employee count. It is what makes the card worth calling.
  const extras = clean(d.notes, 600);
  // Optional product funnel (the dental/vision quote). Labels the card
  // "<product>: <channel>" and tags the CRM contact so a workflow can pick it up.
  const product = clean(d.product, 40);
  const employees = clean(d.employees, 20);
  const requestedCoverage = clean(d.requestedCoverage, 80);
  const srcLabel = clean(d.source, 80);
  const tags = L.normTags(Array.isArray(d.tags) ? d.tags.slice(0, 6) : []);

  // 4) Upsert the contact (dedup by email) and tag it as a recoverable draft.
  let contactId = null;
  try {
    contactId = await L.upsertContact({
      email: email,                                  // may be "" on an early draft
      firstname: firstName,
      lastname: lastName,
      phone: phone ? "+1" + phone : "",              // E.164, so the completed
      company: company,                              // submission matches this
      state: state,                                  // same contact later
      address: address,
      zip: zip,
      // Business drafts carry "Business" in the source from the moment the GHL
      // contact exists, so the GHL webhook routes them to Business Leads too.
      website_lead_stage: type === "business" ? "Abandoned Business Quote — Recover" : "Abandoned Draft — Recover",
      lifecyclestage: "lead",
    });
  } catch (e) { /* non-fatal */ }

  // 5) Add a note so Bradley knows this is an in-progress recovery, not a finished lead.
  try {
    if (contactId) {
      const note =
        "<b>In-progress quote — auto-captured (visitor did NOT press submit)</b><br>" +
        [
          "Funnel: " + type,
          step ? "Reached: " + L.esc(step) : "",
          firstName || lastName ? "Name: " + L.esc((firstName + " " + lastName).trim()) : "",
          phone ? "Phone: " + L.esc(phone) : "",
          email ? "Email: " + L.esc(email) : "(no email yet — did not reach the last step)",
          zip ? "ZIP: " + L.esc(zip) + (state ? " (" + L.esc(state) + ")" : "") : "",
          company ? "Business: " + L.esc(company) : "",
          extras ? L.esc(extras) : "",
          "Opt-in checkbox: " + (optIn ? "yes" : "no (passive capture)"),
          "Source: " + (srcLabel ? L.esc(srcLabel) : "/quote autosave"),
        ].filter(Boolean).join("<br>");
      await L.addNoteToContact(contactId, note);
      const allTags = type === "business" ? tags.concat(["business-lead"]) : tags;
      if (allTags.length) await L.addTagsToContact(contactId, allTags);
      if (product) {
        const who = (firstName + " " + lastName).trim() || company || phone || email;
        await LEADSYNC.ensureOpportunity(contactId, product + " - " + who, srcLabel);
      }
    }
  } catch (e) { /* non-fatal */ }

  // 6) And onto the admin portal board, so the partial is a lead you can see
  //    and work, not just a contact record sitting in GoHighLevel.
  let board = "skipped";
  try {
    const r = await LEADSYNC.pushLeadToBoards({
      contactId: contactId || "",
      email: email,
      phone: phone,
      firstName: firstName,
      lastName: lastName,
      company: company,
      state: state,
      zip: zip,
      type: type,
      product: product,
      employees: employees,
      requestedCoverage: requestedCoverage,
      tags: tags,
      source: srcLabel || (type === "business"
        ? "Quote funnel — business (in progress)"
        : "Quote funnel (in progress)"),
      attribution: (d.attribution && typeof d.attribution === "object") ? d.attribution : null,
      // Visitor origin, read from the request headers rather than from anything
      // the browser posted. This is what fills the "Submission origin" panel on
      // the card and what the portal's Block button bans, and a half-finished
      // funnel is exactly the kind of lead worth checking the origin of.
      meta: L.visitorMeta(req, d),
      notes: "Auto-captured before submit" + (step ? " (" + step + ")" : "") +
             (firstName || lastName ? "" : " — no name given yet") + "." +
             (extras ? " " + extras : ""),
    });
    board = r && r.ok ? (r.action || "ok") : ((r && r.reason) || "error");
  } catch (e) { board = "exception"; }

  res.status(200).json({ ok: true, contactId: contactId || null, stored: !!contactId, board: board });
};
