// Vercel serverless function: the lead bridge between the website, the admin
// portal and GoHighLevel. It runs in two directions.
//
//   to-crm     (default)  portal / website form  ->  GoHighLevel contact
//                                                 AND the portal board
//   to-portal            GoHighLevel workflow    ->  admin portal pipeline
//   to-portal + sweep    poll GHL for anything the webhook missed
//
// Both live in one file because Vercel's Hobby plan allows 12 serverless
// functions per deployment and api/ is at the cap. They are otherwise
// unrelated; the direction is chosen once, at the top of the handler, and the
// two halves share nothing but the sanitisers.
//
// ── to-crm ─────────────────────────────────────────────────────────────────
// The replacement for the hidden HubSpot form endpoint that used to be pasted
// into half a dozen pages as `window.hubspotSyncLead`, plus the newsletter and
// "remind me before the deadline" forms. They all did the same thing - take an
// email and put a contact in the CRM - so they all post here instead, and the
// token stays server-side where it belongs.
//
//   admin.html            leads saved or imported in the admin portal
//   get-a-quote.html      quote funnel
//   quote/index.html      quote funnel
//   contact.html          contact form (in addition to the support ticket)
//   aca-subsidy-calculator.html
//   open-enrollment.html
//   newsletter / deadline-reminder forms on blog + landing pages
//
// ── to-portal ──────────────────────────────────────────────────────────────
//   POST /api/lead-sync?to=portal
//
// One inbound webhook for every lead that lands in GoHighLevel, routed into
// the right board of the admin portal:
//
//                                    business? -> vs_state/biz_leads  (Business Leads -> Prospect)
//                                    otherwise -> vs_state/leads      (Pipeline -> New Lead)
//
// Before this existed, only the website's own forms reached the portal. A lead
// GHL created some other way - the live chat bot, a GHL form or funnel, an ad
// lead, a missed call, a manual entry, a bulk import - lived in GHL and nowhere
// else. Point every GHL workflow here and let the routing happen server-side,
// so a new lead source later means a new workflow, not more code.
//
// Business vs individual is decided by TAG, in this order:
//   1. An explicit `pipeline` field on the payload ("business"/"individual").
//   2. Any tag on the contact in the business-tag list in api/_lib.js
//      (extendable through the GHL_BUSINESS_TAGS env var).
//   3. Otherwise the individual / family pipeline.
//
// Tags come from the payload when GHL sends them, but the contact is re-read
// from the GHL API whenever a contact id is present, because a workflow firing
// on "Contact Created" often runs before the tag is applied and the payload's
// tag list is then a lie. The API read is the source of truth.
//
// Duplicates: a contact already on a board is not added twice. It is matched on
// GHL contact id, then email, then phone, and the existing card stays where it
// is - blank fields get filled in and a dated line is added to its notes. The
// exception is a card in a closed stage (sold, lost, disqualified, ghosted),
// which means the old card is finished business and this is a new enquiry.
//
// ── sweep ──────────────────────────────────────────────────────────────────
//   POST /api/lead-sync?to=portal&sweep=1
//
// The backstop. Walks the most recently added GHL contacts and puts any that
// are missing onto the right board, so a paused workflow or an unwired lead
// source cannot silently swallow leads. Same dedupe rules, so running it often
// is harmless. See sweepPortal() for the window and limit.
//
// Safe by design: always returns 200 so a form never breaks and GHL never
// retry-loops, and skips quietly when there is nothing usable to write.
//
// ENV VARS:
//   GHL_PIT_TOKEN        required for CRM writes and the contact re-read;
//                        without it those steps no-op.
//   GHL_LOCATION_ID      optional, defaults to the VS Health Benefits sub-account
//   GHL_INBOUND_SECRET   shared secret for ?to=portal, sent as the
//                        `x-vs-webhook-secret` header or `?key=`. Falls back to
//                        WEBCHAT_WEBHOOK_SECRET. If neither is set the check is
//                        skipped, so you can test before locking it down.
//   GHL_BUSINESS_TAGS    optional, comma separated, added to the business tags
//                        listed in api/_lib.js.
//   RESEND_API_KEY / NOTIFY_EMAIL   see api/_lib.js (alert email)

const L = require("./_lib");
const FS = require("./_fs");

const LOCATION_ID = process.env.GHL_LOCATION_ID || "cNCy6JUURpb4eBDdb9bU";

// Stages that mean the old card is finished business, so a new enquiry from the
// same person deserves a new card rather than a merge.
const CLOSED_INDIVIDUAL = ["sold", "no_longer_interested", "disqualified", "ghosted", "dead"];
const CLOSED_BUSINESS = ["won", "lost", "dead"];

// The board renders a card by exact stage match, so a stage outside these lists
// means the card is in the data and in no column - invisible. Keep in step with
// czSTAGES and BIZ_STAGES in admin.html.
const VALID_STAGES = [
  "new_lead", "follow_up", "appointment_scheduled", "quoted", "pending_approval", "declined", "sixty_plus",
  "open_enrollment", "affordable_care_act", "ghosted", "no_longer_interested",
  "disqualified", "sold", "dead",
];
const VALID_BIZ_STAGES = ["prospect", "working", "contacted", "quoting", "proposal", "meeting", "won", "lost", "dead"];

// A note line written by a pre-submit capture (api/lead-draft). Recognisable so
// the merge can replace the previous one instead of appending another.
const AUTO_NOTE = /^Auto-captured before submit/;

// A card opened by a pre-submit capture says "(in progress)" in its source, or -
// when the lead was attributed to a channel - in its sourceDetail.
function isInProgress(x) {
  return /\(in progress\)/i.test(String((x && x.source) || "")) ||
         /\(in progress\)/i.test(String((x && x.sourceDetail) || ""));
}

// ---------- sanitisers ----------
function clean(v, max) {
  return String(v == null ? "" : v).trim().slice(0, max || 120);
}

function validEmail(v) {
  const s = clean(v, 120).toLowerCase();
  const m = /^([^\s@]+)@([^\s@]+\.[a-z]{2,})$/.exec(s);
  if (!m) return "";
  if (/\.\.|^\.|\.$/.test(m[1])) return "";
  return s;
}

// E.164 for the CRM half, which is what GHL wants on a contact.
function validPhoneE164(v) {
  const d = tenDigits(v);
  return d ? "+1" + d : "";
}

// Bare 10 digits for the portal half, which is what the boards store.
function tenDigits(v) {
  let d = clean(v, 25).replace(/\D/g, "");
  if (d.length === 11 && d.charAt(0) === "1") d = d.slice(1);
  if (d.length !== 10) return "";
  if (/^(\d)\1{9}$/.test(d)) return "";
  if (d.slice(0, 3) === "555" || d.slice(3, 6) === "555") return "";
  // North American numbering: area code and exchange cannot start with 0 or 1.
  // (101) 111-1111 was getting through and landing on a card as a callable number.
  if (/^[01]/.test(d.slice(0, 3)) || /^[01]/.test(d.slice(3, 6))) return "";
  if (d === "1234567890" || d === "9876543210") return "";
  return d;
}

function lastTen(v) { return String(v == null ? "" : v).replace(/\D/g, "").slice(-10); }

// Tags must be safe to create in bulk: lowercase, hyphenated, no surprises.
function normTag(v) {
  return clean(v, 40).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function todayStr() { return new Date().toISOString().slice(0, 10); }

// ---- GoHighLevel opportunity: Marketing Pipeline -> New Lead ----
// Product funnels (dental/vision) open an opportunity for the contact so the
// lead shows up in GHL's pipeline, not just as a contact. Only ever CREATES:
// if the contact already has an opportunity in this pipeline it is left where
// it is, so a lead Bradley has moved to Contacted is never dragged back.
const GHL_PIPELINE_ID = process.env.GHL_PIPELINE_ID || "AV0Va9ERjPnSxa7VywZO";          // Marketing Pipeline
const GHL_NEW_LEAD_STAGE = process.env.GHL_NEW_LEAD_STAGE_ID || "60830209-7195-4fdb-b4a8-45973f043b70"; // New Lead
async function ensureOpportunity(contactId, name, source) {
  if (!contactId) return { ok: false, skipped: "no_contact" };
  try {
    const q = "/opportunities/search?location_id=" + encodeURIComponent(LOCATION_ID) +
      "&pipeline_id=" + encodeURIComponent(GHL_PIPELINE_ID) +
      "&contact_id=" + encodeURIComponent(contactId) + "&status=all&limit=1";
    const found = await L.ghl(q, "GET");
    const list = found.json && (found.json.opportunities || found.json.data);
    if (found.ok && Array.isArray(list) && list.length) return { ok: true, action: "exists", id: list[0].id };
    const r = await L.ghl("/opportunities/", "POST", {
      locationId: LOCATION_ID,
      pipelineId: GHL_PIPELINE_ID,
      pipelineStageId: GHL_NEW_LEAD_STAGE,
      contactId: contactId,
      name: clean(name, 120) || "Dental/Vision lead",
      status: "open",
      source: clean(source, 80),
    });
    const o = r.json && (r.json.opportunity || r.json);
    return { ok: r.ok, action: r.ok ? "created" : "error", status: r.status, id: o && o.id };
  } catch (e) { return { ok: false, action: "exception" }; }
}

// A funnel for one product (d.product, e.g. "Dental/Vision") labels its leads
// "<product>: <channel>" - "Dental/Vision: Google Ads" - so the board says both
// WHAT they asked about and WHERE they came from in one glance.
function productSource(d, channel) {
  const product = clean(d && d.product, 40);
  if (!product) return channel;
  const attrChannel = clean(d.attribution && d.attribution.source, 80);
  return product + ": " + (attrChannel || "Website");
}

// ══════════════════════════════════════════════════════════════════════════
// to-crm : website / portal  ->  GoHighLevel
// ══════════════════════════════════════════════════════════════════════════
async function toCrm(d, req, res) {
  const p = {
    firstName: clean(d.firstName || d.first_name || d.firstname, 60),
    lastName:  clean(d.lastName  || d.last_name  || d.lastname,  60),
    email:     validEmail(d.email),
    phone:     validPhoneE164(d.phone),
    company:   clean(d.company || d.businessName, 120),
    state:     clean(d.state, 4).toUpperCase(),
    zip:       clean(d.zip || d.zipCode, 12),
    // GHL's source field gets the channel too, so the CRM and the board agree.
    source:    productSource(d, clean(d.attribution && d.attribution.source, 80) ||
               clean(d.source || d.leadSource, 80) || "Website"),
    notes:     clean(d.notes, 1500),
  };

  if (!p.email && !p.phone) {
    res.status(200).json({ ok: true, skipped: "no_email_or_phone" });
    return;
  }

  const out = { ok: true, direction: "to-crm" };

  const body = { locationId: LOCATION_ID, source: p.source };
  if (p.email) body.email = p.email;
  if (p.phone) body.phone = p.phone;
  if (p.firstName) body.firstName = p.firstName;
  if (p.lastName) body.lastName = p.lastName;
  if (p.firstName || p.lastName) body.name = (p.firstName + " " + p.lastName).trim();
  if (p.company) body.companyName = p.company;
  if (p.state) body.state = p.state;
  if (p.zip) body.postalCode = p.zip;

  let contactId = null;
  try {
    const up = await L.ghl("/contacts/upsert", "POST", body);
    const c = up.json && (up.json.contact || up.json.data || up.json);
    if (up.ok && c && c.id) contactId = c.id;
    else out.contactError = up.status || up.skipped;
  } catch (e) { out.contactError = "exception"; }
  out.contactId = contactId;

  if (contactId) {
    const tags = ["website-lead"];
    const raw = Array.isArray(d.tags) ? d.tags : (d.tag ? [d.tag] : []);
    raw.slice(0, 8).forEach(function (t) { const n = normTag(t); if (n) tags.push(n); });
    // Affiliate / creator / partner links (?ref=code): tag who sent them so the
    // creator can be credited and paid. Same normalisation as vs-attribution.js
    // and the portal's Affiliates tab.
    try {
      const ref = String((d.attribution && d.attribution.ref) || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
      if (ref) { tags.push("affiliate-referral"); tags.push("aff-" + ref); out.affiliate = ref; }
    } catch (e) { /* never block a lead on this */ }
    try {
      const t = await L.ghl("/contacts/" + contactId + "/tags", "POST", { tags: tags });
      out.tagged = Boolean(t.ok);
      out.tags = tags;
    } catch (e) { out.tagged = false; }
    // Tell the creator someone used their link (never who). See api/_affiliate-event.js
    if (out.affiliate) out.affiliateNotice = await affiliateHeadsUp(out.affiliate, contactId);
    // Note on the GHL contact: which creator, and the pages they viewed first.
    if (out.affiliate) {
      try {
        const j = Array.isArray(d.attribution && d.attribution.journey) ? d.attribution.journey.slice(-30) : [];
        const fmt = function (t) { try { return new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; } };
        const body = "CREATOR REFERRAL: came in through vshealthbenefits.com/" + out.affiliate +
          (j.length ? "\nPages viewed before submitting:\n" + j.map(function (x) { return "- " + fmt(x.t) + "  " + clean(x.p, 120); }).join("\n") : "");
        await L.ghl("/contacts/" + contactId + "/notes", "POST", { body: body });
      } catch (e) { /* non-fatal */ }
    }

    if (p.notes) {
      try { await L.ghl("/contacts/" + contactId + "/notes", "POST", { body: p.notes }); out.noted = true; }
      catch (e) { out.noted = false; }
    }

    if (clean(d.product, 40)) {
      const who = (p.firstName + " " + p.lastName).trim() || p.company || p.phone || p.email;
      const opp = await ensureOpportunity(contactId, clean(d.product, 40) + " - " + who, p.source);
      out.opportunity = opp.action;
    }
  }

  // ---- and straight onto the portal board ----
  // A website form used to create the GHL contact and stop there, leaving the
  // portal to find out later through the webhook or the sweep. That made the
  // pipeline depend on a GHL workflow existing and staying published, for a
  // lead this function is already holding in its hand. So write both.
  //
  // Skipped when the admin portal is the caller, because that lead is already
  // on the board - it is what triggered this call. Without the guard, saving a
  // lead in the portal would bounce straight back into it.
  const fromAdmin = /^admin portal/i.test(p.source);
  if (!fromAdmin) {
    try {
      // Pass the caller's ORIGINAL source through, not p.source. p.source has
      // already had the attribution channel folded into it for GHL's benefit,
      // so handing it back to normalize made sourceDetail read "Google Ads"
      // instead of the form that produced the lead - losing the one field that
      // says WHICH form it was.
      const n = normalize(
        { id: contactId, email: p.email, phone: p.phone, companyName: p.company,
          firstName: p.firstName, lastName: p.lastName, state: p.state, postalCode: p.zip },
        Object.assign({}, d, { notes: p.notes })
      );
      const board = await syncToBoards(n);
      out.board = board && board.ok ? (board.action || "ok") : ((board && board.reason) || "error");
      out.pipeline = n.business ? "business" : "individual";
      // Every finished website form or calculator alerts Bradley by email and
      // text - a new card, or a returning visitor merged into an existing one.
      if (board && board.ok && (board.action === "created" || board.action === "merged")) {
        try { out.alert = await alertNewLead(n, "website"); } catch (e) { out.alert = "exception"; }
      }
    } catch (e) { out.board = "exception"; }
  } else {
    out.board = "skipped_admin_origin";
  }

  res.status(200).json(out);
}

// ══════════════════════════════════════════════════════════════════════════
// to-portal : GoHighLevel  ->  admin portal boards
// ══════════════════════════════════════════════════════════════════════════
async function ghlGetContact(contactId) {
  if (!contactId) return null;
  try {
    const r = await L.ghl("/contacts/" + encodeURIComponent(contactId), "GET");
    if (!r.ok) return null;
    return (r.json && (r.json.contact || r.json.data || r.json)) || null;
  } catch (e) {
    return null;
  }
}

// Normalise a contact into the shape the boards are built from. It arrives
// three ways - a webhook payload, an API read of that contact, or a row from
// the sweep's contact list - and they disagree about field names, so this is
// the one place that reconciles them. The API record wins wherever both have a
// value, because a webhook payload can be a snapshot from before the
// workflow's earlier steps ran.
// A contact the live chat widget created carries these markers. GHL does not
// put anything in `source`, so without this a chat lead lands on the board
// looking like it came from nowhere.
function isWebchatContact(c) {
  if (!c) return false;
  const by = c.createdBy || {};
  if (String(by.sourceId || "").indexOf("live-chat") >= 0) return true;
  if (String(by.source || "").toUpperCase() === "CONVERSATIONS") return true;
  return Boolean(c.visitorId);
}

// The widget names a contact "Guest Visitor a1b2c" until the visitor says who
// they are. That is a placeholder, not a name, and it should not become the
// title of a card on the board.
function isGuestPlaceholder(first, last) {
  return /^guest$/i.test(String(first || "").trim()) &&
         /^visitor\b/i.test(String(last || "").trim());
}

function normalize(c, d) {
  c = c || {}; d = d || {};

  const contactId = clean(c.id || d.contactId || d.contact_id || d.id || d.ghl_contact_id, 60);
  const tags = L.normTags(
    (c.tags && c.tags.length ? c.tags : null) || d.tags || d.tag || d.contact_tags
  );

  let firstName = clean(c.firstName || d.firstName || d.first_name || d.firstname, 60);
  let lastName = clean(c.lastName || d.lastName || d.last_name || d.lastname, 60);
  if (!firstName && !lastName) {
    const full = clean(c.contactName || d.full_name || d.fullName || d.name, 120);
    if (full) {
      const parts = full.split(/\s+/);
      firstName = parts[0] || "";
      lastName = parts.slice(1).join(" ");
    }
  }

  if (isGuestPlaceholder(firstName, lastName)) { firstName = ""; lastName = ""; }

  const email = validEmail(c.email || d.email || d.contactEmail);
  const phone = tenDigits(c.phone || d.phone || d.phoneNumber || d.contactPhone);
  const company = clean(c.companyName || d.company || d.businessName || d.company_name, 120);

  // Webchat wins over whatever `source` says, so the board shows where the lead
  // actually came from rather than a blank or a stale funnel name.
  const webchat = isWebchatContact(c) ||
    /webchat|live[- ]?chat/i.test(String(d.source || d.leadSource || ""));

  // Attribution, when the browser sent it, is the better answer to "where did
  // this lead come from" than the name of the form they happened to fill in.
  // "index-funnel" says which page; "Google Ads" says which channel, and the
  // channel is what you decide a budget on. Both are kept - the form name
  // moves to sourceDetail rather than being thrown away.
  const formSource = clean(c.source || d.source || d.leadSource, 80);
  // A lead Bradley types into the portal himself is not a website visit, and
  // the browser attribution attached to that page would label it "Direct" and
  // bury the real answer. His own entry wins.
  const attr = (d.attribution && typeof d.attribution === "object" &&
                !/^admin portal/i.test(formSource)) ? d.attribution : null;
  const product = clean(d.product, 40);
  // A contact GoHighLevel created from a phone call has no source of its own,
  // only the IVR menu tags ("general inquiry", "ivr ...") - label it so the
  // board says where it came from instead of "GoHighLevel" (Bradley, 2026-12-16).
  const inboundCall = !webchat && !product && !attr &&
    (!formSource || /^gohighlevel$/i.test(formSource)) &&
    tags.some(function (t) { return /\bivr\b|general inquiry|inbound call|missed call|phone call/i.test(String(t)); });
  const source = inboundCall ? "Inbound call" : webchat
    ? "Website live chat"
    : product
      ? product + ": " + (clean(attr && attr.source, 80) || "Website")
      : (clean(attr && attr.source, 80) || formSource || "GoHighLevel");

  return {
    webchat: webchat,
    attribution: attr,
    sourceDetail: ((attr || product) && formSource) ? formSource : "",
    contactId: contactId,
    tags: tags,
    affiliateApp: /^affiliate \/ creator/i.test(formSource),
    firstName: firstName,
    lastName: lastName,
    email: email,
    phone: phone,
    company: company,
    state: clean(c.state || d.state, 40),
    zip: clean(c.postalCode || d.zip || d.postalCode || d.zipCode, 12),
    employees: clean(d.employees || d.employeeCount || d.numEmployees || d.num_employees, 20),
    source: source,
    notesIn: clean(d.notes || d.message || d.summary || d.transcript, 3000),
    dob: clean(d.dob || d.dateOfBirth, 20),
    niche: clean(d.niche || d.industry, 60),
    requestedCoverage: clean(d.requestedCoverage || d.coverage, 80),
    currentlyInsured: clean(d.currentlyInsured, 40),
    coverageStart: clean(d.coverageStart, 40),
    meta: (d.meta && typeof d.meta === "object") ? d.meta : null,
    // Product funnels (dental/vision) always land in the main pipeline's New
    // Lead column, business or family - they are worked like any new lead.
    // A business source (business quote, census, abandoned business quote) also
    // counts, so a business lead that left only a phone number never lands in
    // the individual pipeline (Bradley, 2026-11-15).
    business: product ? false : (L.isBusinessLead(d.pipeline || d.leadType || d.coverageType || d.type, tags) ||
      (!/^(individual|family|personal)$/i.test(String(d.pipeline || d.leadType || d.coverageType || d.type || "").trim()) &&
       /business quote|census received|quote funnel . business/i.test(formSource))),
    fullName: (firstName + " " + lastName).trim() || company || email || phone,
  };
}

// Put one normalised contact on the right board. Returns the appendRecord
// result: { ok, action: "created"|"merged"|"unchanged", total, id }.
//
// opts.createIfMissing false means "update a card if one exists, but do not
// open a new one". The sweep uses it for contacts that were merely edited, so
// editing an old contact in GHL cannot resurrect it into New Lead.
//
// opts.reopenClosed decides what a match in a closed stage means. For a webhook
// or a form submission it is true: the person just raised their hand again, so
// an old Sold or Lost card is finished business and this deserves a fresh one.
// For the sweep it is false - the sweep is backfill, walking contacts that may
// be months old, and treating a closed card as "no match" there would resurrect
// settled clients into New Lead every time it ran.
async function syncToBoards(n, opts) {
  // Bradley's own alert contact (see sendAlertSms in _lib.js) is not a lead.
  if (n && ((Array.isArray(n.tags) && n.tags.indexOf(L.ALERT_TAG) >= 0) ||
            (n.phone && L.alertPhone() && String(n.phone).replace(/\D/g, "").slice(-10) === L.alertPhone().replace(/\D/g, "").slice(-10)))) {
    return { ok: true, action: "unchanged", skipped: "internal_alert_contact" };
  }
  // Creator / affiliate applicants live on the Affiliates board (vs_state/affiliates),
  // never on the regular lead pipeline (Bradley, 2026-11-15).
  if (n && n.affiliateApp) return { ok: true, action: "unchanged", skipped: "affiliate_applicant" };
  const reopenClosed = !opts || opts.reopenClosed !== false;
  const createIfMissing = !opts || opts.createIfMissing !== false;
  const now = Date.now();
  const today = todayStr();

  const noteLines = [];
  if (n.source) noteLines.push("Source: " + n.source + (n.sourceDetail ? " (" + n.sourceDetail + ")" : ""));
  if (n.attribution) {
    const a = n.attribution;
    if (a.landing) noteLines.push("Landed on: " + a.landing);
    if (a.referrer) noteLines.push("Referrer: " + a.referrer);
    if (a.utm_campaign) noteLines.push("Campaign: " + a.utm_campaign);
    if (a.lastSource && a.lastSource !== a.source) noteLines.push("Last touch: " + a.lastSource);
    if (a.visits > 1) noteLines.push("Visits before enquiring: " + a.visits);
  }
  if (n.tags.length) noteLines.push("GHL tags: " + n.tags.join(", "));
  if (n.contactId) noteLines.push("GHL contact: " + n.contactId);
  if (n.notesIn) noteLines.push(n.notesIn);
  const notes = noteLines.join("\n");

  function sameContact(x) {
    if (n.contactId && x.ghlContactId && x.ghlContactId === n.contactId) return true;
    if (n.email && String(x.email || "").toLowerCase() === n.email) return true;
    if (n.phone && lastTen(x.phone) && lastTen(x.phone) === n.phone) return true;
    return false;
  }

  // Someone already on the Business Leads board is a business lead. A GHL
  // webhook or sweep about them never opens an individual card (2026-11-15).
  if (!n.business && opts && opts.fromGhl) {
    const biz = await FS.readStore("biz_leads");
    if (biz.ok && (biz.items || []).some(sameContact)) {
      return { ok: true, action: "unchanged", skipped: "on_business_board" };
    }
  }

  if (n.business) {
    // ---- Business Leads board, Prospect column ----
    if (!createIfMissing) {
      const seen = await FS.readStore("biz_leads");
      if (seen.ok && !seen.items.some(sameContact)) {
        return { ok: true, action: "unchanged", skipped: "not_on_board" };
      }
    }
    return FS.appendRecord(
      "biz_leads",
      {
        id: "ghl_" + now.toString(36) + Math.random().toString(36).slice(2, 8),
        company: n.company || n.fullName,
        contact: (n.firstName + " " + n.lastName).trim(),
        niche: n.niche,
        employees: n.employees,
        requestedCoverage: n.requestedCoverage,
        currentlyInsured: n.currentlyInsured,
        coverageStart: n.coverageStart,
        stage: "prospect",
        email: n.email,
        phone: n.phone,
        source: n.source,
        sourceDetail: n.sourceDetail,
        attribution: n.attribution || null,
        meta: n.meta || null,
        nextFollowUp: today,
        notes: notes,
        ghlContactId: n.contactId,
        created: now,
        updated: now,
      },
      function (x) {
        if (reopenClosed && CLOSED_BUSINESS.indexOf(x.stage) >= 0) return false;
        return sameContact(x);
      },
      function (existing) {
        if (!existing.ghlContactId && n.contactId) existing.ghlContactId = n.contactId;
        if (!existing.email && n.email) existing.email = n.email;
        if (!existing.phone && n.phone) existing.phone = n.phone;
        // A card opened by a partial capture has no name on it yet - the funnel
        // asks for the name last. Filling these is the whole point of the merge.
        if (!existing.firstName && n.firstName) existing.firstName = n.firstName;
        if (!existing.lastName && n.lastName) existing.lastName = n.lastName;
        const bizContact = (n.firstName + " " + n.lastName).trim();
        if (bizContact && !String(existing.contact || "").trim()) existing.contact = bizContact;
        if (n.company && !String(existing.company || "").trim()) existing.company = n.company;
        if (!existing.state && n.state) existing.state = n.state;
        if (!existing.employees && n.employees) existing.employees = n.employees;
        if (!existing.requestedCoverage && n.requestedCoverage) existing.requestedCoverage = n.requestedCoverage;
        if (n.meta && n.meta.ip && !(existing.meta && existing.meta.ip)) existing.meta = n.meta;
        if (n.attribution && (!existing.attribution || (n.attribution.ref && !existing.attribution.ref))) existing.attribution = n.attribution; // a creator link wins over an older, uncredited source
        // The card was opened by a pre-submit capture, whose source says
        // "(in progress)". They are not in progress any more.
        if (n.source === "Inbound call" && /^gohighlevel$/i.test(String(existing.source || ""))) existing.source = "Inbound call";
        if (n.source && isInProgress(existing) && !isInProgress(n)) {
          existing.source = n.source;
          if (n.sourceDetail) existing.sourceDetail = n.sourceDetail;
        }
        if (!existing.stage || VALID_BIZ_STAGES.indexOf(existing.stage) < 0) existing.stage = "prospect";
        const bizLine = "[" + today + "] New inbound from GoHighLevel (" + n.source + ")";
        let bizPrev = String(existing.notes || "");
        if (AUTO_NOTE.test(String(n.notesIn || ""))) {
          bizPrev = bizPrev.split("\n").filter(function (l) { return !AUTO_NOTE.test(l.trim()); }).join("\n");
          if (n.notesIn) bizPrev = (bizPrev ? bizPrev + "\n" : "") + n.notesIn;
        } else if (n.notesIn && bizPrev.indexOf(n.notesIn) < 0) {
          // The finished form knows what the partial did not (name, email, the
          // final answers). Keep it on the card instead of only the arrival line.
          bizPrev = (bizPrev ? bizPrev + "\n" : "") + n.notesIn;
        }
        if (bizPrev.indexOf(bizLine) < 0) bizPrev = (bizPrev ? bizPrev + "\n" : "") + bizLine;
        existing.notes = bizPrev;
        existing.updated = now;
        return true;
      }
    );
  }

  // ---- Individual / family pipeline, New Lead column ----
  if (!createIfMissing) {
    const seen = await FS.readStore("leads");
    if (seen.ok && !seen.items.some(sameContact)) {
      return { ok: true, action: "unchanged", skipped: "not_on_board" };
    }
  }
  return FS.appendRecord(
    "leads",
    {
      id: "ghl_" + now.toString(36) + Math.random().toString(36).slice(2, 8),
      firstName: n.firstName,
      lastName: n.lastName,
      email: n.email,
      phone: n.phone,
      dob: n.dob,
      address: "",
      state: n.state,
      zipCode: n.zip,
      company: n.company,
      notes: notes,
      quoteValue: 0,
      status: "new",
      stage: "new_lead",
      followUpDue: today,
      lastContact: today,
      createdAt: today,
      created: now,
      updated: now,
      source: n.source,
      sourceDetail: n.sourceDetail,
      attribution: n.attribution || null,
      meta: n.meta || null,
      ghlContactId: n.contactId,
      activity: [{ ts: now, type: "created", text: "Arrived from " + n.source }],
    },
    function (x) {
      if (reopenClosed && CLOSED_INDIVIDUAL.indexOf(x.stage) >= 0) return false;
      return sameContact(x);
    },
    function (existing) {
      if (!existing.ghlContactId && n.contactId) existing.ghlContactId = n.contactId;
      if (!existing.email && n.email) existing.email = n.email;
      if (!existing.phone && n.phone) existing.phone = n.phone;
      if (!existing.zipCode && n.zip) existing.zipCode = n.zip;
      // The browser-written cards spell it zipcode; keep both in step so the
      // board shows the ZIP whichever field it reads.
      if (!existing.zipcode && n.zip) existing.zipcode = n.zip;
      if (!existing.state && n.state) existing.state = n.state;
      // A partial card has no name on it - the funnel and the calculator both
      // ask for the name last, so this is what turns "(no name yet)" into a
      // person once they finish.
      if (!existing.firstName && n.firstName) existing.firstName = n.firstName;
      if (!existing.lastName && n.lastName) existing.lastName = n.lastName;
      const fullName = (n.firstName + " " + n.lastName).trim();
      if (fullName && !String(existing.name || "").trim()) existing.name = fullName;
      if (!existing.dob && n.dob) existing.dob = n.dob;
      if (n.notesIn && String(existing.notes || "").indexOf(n.notesIn) < 0) {
        // A pre-submit capture posts again at every step, each time knowing a
        // little more. Keep the latest of those lines rather than stacking six
        // near-identical ones on the card.
        let prev = String(existing.notes || "");
        if (AUTO_NOTE.test(n.notesIn)) {
          prev = prev.split("\n").filter(function (l) { return !AUTO_NOTE.test(l.trim()); }).join("\n");
        }
        existing.notes = (prev ? prev + "\n" : "") + n.notesIn;
      }
      if (n.meta && n.meta.ip && !(existing.meta && existing.meta.ip)) existing.meta = n.meta;
      if (n.attribution && (!existing.attribution || (n.attribution.ref && !existing.attribution.ref))) existing.attribution = n.attribution; // a creator link wins over an older, uncredited source
      // The quote funnel writes its own card straight to Firestore without a
      // stage, so a card we merge into can be one the board cannot place - it
      // renders in no column at all. admin.html repairs that on load, but only
      // once somebody opens the portal. Repair it here too, so a lead is on the
      // board from the moment it lands rather than from the next time it is
      // looked at.
      // The card was opened by a pre-submit capture, whose source says
      // "(in progress)". They are not in progress any more.
      if (n.source === "Inbound call" && /^gohighlevel$/i.test(String(existing.source || ""))) existing.source = "Inbound call";
      if (n.source && isInProgress(existing) && !isInProgress(n)) {
        existing.source = n.source;
        if (n.sourceDetail) existing.sourceDetail = n.sourceDetail;
      }
      if (existing.stage === "guaranteed_issue") existing.stage = "declined"; // column removed 2026-12-01
      if (!existing.stage || VALID_STAGES.indexOf(existing.stage) < 0) existing.stage = "new_lead";
      existing.lastContact = today;
      existing.updated = now;
      existing.activity = (existing.activity || []).concat([
        { ts: now, type: "note", text: "New inbound from GoHighLevel (" + n.source + ")" },
      ]);
      return true;
    }
  );
}

function secretOk(req) {
  const expected = process.env.GHL_INBOUND_SECRET || process.env.WEBCHAT_WEBHOOK_SECRET;
  if (!expected) return true; // not configured yet - allow, so you can test first
  const got = String(
    (req.headers && req.headers["x-vs-webhook-secret"]) ||
    (req.query && req.query.key) || ""
  );
  return got === expected;
}

async function toPortal(d, req, res) {
  if (!secretOk(req)) { res.status(401).json({ error: "Unauthorized" }); return; }

  const contactId = clean(d.contactId || d.contact_id || d.id || d.ghl_contact_id, 60);
  const n = normalize(await ghlGetContact(contactId), d);

  if (!n.email && !n.phone) {
    res.status(200).json({ ok: true, skipped: "no_email_or_phone" });
    return;
  }

  // A dry run classifies and reports back without writing anything - it is how
  // the routing gets verified against a real payload without littering the
  // boards with test cards.
  const dryRun = String((req.query && req.query.dryRun) || d.dryRun || "") === "1" ||
                 (req.query && req.query.dryRun) === "true" || d.dryRun === true;
  if (dryRun) {
    res.status(200).json({
      ok: true, dryRun: true, direction: "to-portal",
      pipeline: n.business ? "business" : "individual",
      tags: n.tags, contactId: n.contactId || null,
      parsed: {
        firstName: n.firstName, lastName: n.lastName, email: n.email, phone: n.phone,
        company: n.company, state: n.state, zip: n.zip, employees: n.employees, source: n.source,
      },
    });
    return;
  }

  // ?keepClosed=1 (sent by the GHL "Portal Sync - All Leads" workflow, which also
  // fires on every SMS reply): a reply from a Sold / Lost client updates their
  // existing card instead of opening a fresh New Lead card for them.
  const keepClosed = String((req.query && req.query.keepClosed) || d.keepClosed || "") === "1";
  const result = await syncToBoards(n, keepClosed ? { reopenClosed: false, fromGhl: true } : { fromGhl: true });

  if (result && result.ok && result.action === "created") {
    try { await alertNewLead(n); } catch (e) { /* non-fatal */ }
  }

  res.status(200).json({
    ok: true,
    direction: "to-portal",
    pipeline: n.business ? "business" : "individual",
    action: (result && result.action) || "failed",
    portal: result || null,
    tags: n.tags,
    contactId: n.contactId || null,
  });
}

// ══════════════════════════════════════════════════════════════════════════
// sweep : catch anything the webhook missed
// ══════════════════════════════════════════════════════════════════════════
// POST /api/lead-sync?to=portal&sweep=1
//
// Walks recent GoHighLevel contacts and puts any that are missing onto the
// right board. It is the backstop for the webhook: if a workflow is paused, a
// webhook step errors, or a lead is created by a route nobody wired up, the
// sweep still finds it.
//
// It matches on when a contact was last TOUCHED, not just when it was created,
// because the live chat widget creates a nameless "Guest Visitor" the moment
// someone opens the chat and only fills in a phone or email later. Those
// contacts keep their original dateAdded, so a created-only sweep would walk
// straight past every webchat lead.
//
// Safe to run as often as you like - syncToBoards matches on contact id, email
// and phone, so a contact already on a board is merged, never duplicated. The
// window is deliberately short (24h by default) so it never turns into a bulk
// import of the whole CRM history.
//
//   hours   how far back a contact must have been created OR updated to count.
//           Default 24, max 168 (a week).
//   limit   most cards to create or merge in one run. Default 25, max 100.
//
// Walking is bounded separately: at most 300 contacts, 5 pages, and never
// further back than 30 days of dateAdded, whatever `hours` says.
//
// No per-lead alert emails here - a sweep that finds ten leads should not send
// ten emails. The portal raises its own in-app notification for each new card.
async function sweepPortal(d, req, res) {
  if (!secretOk(req)) { res.status(401).json({ error: "Unauthorized" }); return; }

  const q = (req.query || {});
  const hours = Math.min(Math.max(parseInt(d.hours || q.hours || 24, 10) || 24, 1), 168);
  const limit = Math.min(Math.max(parseInt(d.limit || q.limit || 25, 10) || 25, 1), 100);
  const cutoff = Date.now() - hours * 3600 * 1000;

  // How far back we are willing to WALK, which is not the same as how far back
  // we are willing to SYNC. A live-chat visitor is created as a nameless guest
  // the moment they open the widget and only becomes a real lead later, when
  // they type a phone number - at which point the contact is updated but its
  // dateAdded still points at whenever the chat window was opened. Walking only
  // by dateAdded would miss exactly those, which are the webchat leads.
  const WALK_BACK_MS = 30 * 24 * 3600 * 1000;
  const MAX_SCAN = 300;

  const out = {
    ok: true, direction: "to-portal", mode: "sweep",
    hours: hours, limit: limit,
    scanned: 0, considered: 0, created: 0, merged: 0, skipped: 0, failed: 0, webchat: 0,
    createdLeads: [],
  };

  const pageSize = 100;
  let path = "/contacts/?locationId=" + encodeURIComponent(LOCATION_ID) + "&limit=" + pageSize;
  let pages = 0;

  while (path && pages < 5 && out.scanned < MAX_SCAN && out.created + out.merged < limit) {
    pages++;
    const r = await L.ghl(path, "GET");
    if (!r.ok) { out.ok = false; out.error = "ghl_" + (r.status || r.skipped); break; }
    const contacts = (r.json && r.json.contacts) || [];
    if (!contacts.length) break;

    let walkedPastWindow = false;
    for (const c of contacts) {
      if (out.created + out.merged >= limit) break;
      out.scanned++;

      const added = Date.parse(c.dateAdded || "") || 0;
      const updated = Date.parse(c.dateUpdated || "") || 0;

      // The list is newest-first by dateAdded, so once we are past the walk-back
      // horizon there is nothing left worth checking.
      if (added && added < Date.now() - WALK_BACK_MS) { walkedPastWindow = true; break; }

      // Touched inside the window either way round: created recently, or created
      // a while ago and updated recently.
      const touched = Math.max(added, updated);
      if (touched < cutoff) continue;
      out.considered++;

      const n = normalize(c, {});
      if (!n.email && !n.phone) { out.skipped++; continue; }
      if (n.webchat) out.webchat++;

      // A brand new contact is a lead and earns a card. So does a webchat
      // contact that was updated, because that IS the webchat pattern - the
      // guest was created empty when the widget opened and has only now handed
      // over a number. Any other contact that was merely edited gets its card
      // updated if it has one, but never a new one: editing an old client in
      // GHL should not drop them back into New Lead.
      const isNew = added >= cutoff;
      const lateWebchat = n.webchat && updated >= cutoff;

      try {
        const result = await syncToBoards(n, {
          fromGhl: true,
          reopenClosed: false,
          createIfMissing: isNew || lateWebchat,
        });
        if (!result || !result.ok) { out.failed++; continue; }
        if (result.action === "created") {
          out.created++;
          out.createdLeads.push({
            name: n.fullName,
            pipeline: n.business ? "business" : "individual",
            source: n.source,
            contactId: n.contactId,
          });
        } else { out.merged++; }
      } catch (e) { out.failed++; }
    }

    if (walkedPastWindow) break;
    const meta = (r.json && r.json.meta) || {};
    path = meta.startAfter && meta.startAfterId
      ? "/contacts/?locationId=" + encodeURIComponent(LOCATION_ID) + "&limit=" + pageSize +
        "&startAfter=" + meta.startAfter + "&startAfterId=" + encodeURIComponent(meta.startAfterId)
      : null;
  }

  res.status(200).json(out);
}

// Internal alert for a single new lead.
async function alertNewLead(n, origin) {
  const fromLabel = origin === "website" ? "your website" : "GoHighLevel";
  const formName = n.sourceDetail || n.source || "";
  const rows = [
    ["Name", n.fullName],
    ["Phone", n.phone || "—"],
    ["Email", n.email || "—"],
    ["Company", n.company || "—"],
    ["Employees", n.employees || "—"],
    ["Tags", n.tags.join(", ") || "—"],
    ["Source", n.source + (n.sourceDetail && n.sourceDetail !== n.source ? " (" + n.sourceDetail + ")" : "")],
  ];
  const table =
    '<table style="border-collapse:collapse;font:15px/1.5 system-ui,sans-serif">' +
    rows.map(function (r) {
      return '<tr><td style="padding:4px 14px 4px 0;color:#5a6b80">' + L.esc(r[0]) +
             '</td><td style="padding:4px 0"><b>' + L.esc(r[1]) + "</b></td></tr>";
    }).join("") + "</table>";
  const sms = "New " + (n.business ? "business " : "") + "lead: " + (n.fullName || "—") +
    (n.phone ? " · " + n.phone : "") + (n.email ? " · " + n.email : "") +
    (formName ? " · " + formName : "") + " · vshealthbenefits.com/admin";
  let text = { skipped: "error" };
  try { text = await L.sendAlertSms(sms); } catch (e) { /* non-fatal */ }
  const mail = await L.sendEmail({
    to: L.CFG.notify,
    subject: (n.business ? "🏢 New business lead: " : "New lead: ") + n.fullName,
    html: L.shell(
      '<h2 style="margin:0 0 12px;color:' + L.CFG.navy + '">' +
      (n.business ? "New business lead" : "New lead") + " from " + fromLabel + "</h2>" + table +
      '<p style="margin-top:16px;color:#5a6b80;font-size:13px">Added to your ' +
      (n.business ? "Business Leads board (Prospect)" : "Pipeline (New Lead)") + ".</p>" +
      L.btn("https://www.vshealthbenefits.com/admin", "Open admin portal"),
      (n.business ? "New business lead" : "New lead") + ": " + n.fullName
    ),
    replyTo: n.email || undefined,
  });
  return {
    email: mail && mail.ok ? "sent" : (mail && mail.skipped) || "error",
    text: text && text.ok ? "sent" : (text && text.skipped) || "error",
  };
}

// ══════════════════════════════════════════════════════════════════════════
// Shared with api/lead-draft.js, which captures a quote or calculator that was
// never submitted. Those partials belong on the same board as finished leads —
// a name is the one thing they are missing, and a phone number and a ZIP are
// enough to work. syncToBoards dedupes on contact id, then email, then phone,
// so when the visitor comes back and finishes, the completed lead merges into
// the card the partial opened instead of adding a second one.
//
// Not a serverless function of its own: this is a require() from lead-draft, so
// the api/ directory stays inside the 12-function limit.
async function pushLeadToBoards(d) {
  const contact = {
    id: d.contactId || "",
    email: d.email || "",
    phone: d.phone || "",
    firstName: d.firstName || "",
    lastName: d.lastName || "",
    state: d.state || "",
    postalCode: d.zip || "",
    companyName: d.company || "",
  };
  return syncToBoards(normalize(contact, d));
}


// "Someone just used your link" to the creator behind ?ref=code. Capped at 5s
// so a slow CRM never holds up the lead. Keyed on the referred contact, so the
// same person re-submitting doesn't text the creator twice in a row.
async function affiliateHeadsUp(code, referredContactId) {
  try {
    const AE = require("./_affiliate-event");
    const job = (async function () {
      const c = await AE.findCreator(function (x) { return x && String(x.code || "").toLowerCase() === code; });
      if (!c || !AE.valid("referral", c, "")) return "no_active_creator";
      const r = await AE.notify(c, "referral", referredContactId || "");
      return r.sent ? "sent" : (r.skipped || "not_sent");
    })();
    return await Promise.race([job, new Promise(function (r) { setTimeout(function () { r("timeout"); }, 5000); })]);
  } catch (e) { return "error"; }
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-vs-webhook-secret");
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  d = d || {};

  // Default stays to-crm so every existing caller keeps working untouched.
  const to = String((req.query && req.query.to) || d.to || d.direction || "").toLowerCase();
  const inbound = to === "portal" || to === "to-portal" || to === "pipeline";

  const isSweep = String((req.query && req.query.sweep) || d.sweep || "") === "1" ||
                  (req.query && req.query.sweep) === "true" || d.sweep === true;

  // Visitor origin (IP, city, ISP, device) for the "Submission origin" panel on
  // the lead card, and the value the Block button bans.
  //
  // Only on the to-crm direction, which is a browser posting a form. On
  // to-portal the caller is GoHighLevel's server, so x-forwarded-for would be
  // GHL's data centre - stamping that on a lead would be worse than useless,
  // because banning it would ban every CRM-sourced lead at once. Whatever meta
  // that payload carries is left exactly as it arrived.
  //
  // Nor when the admin portal is the caller. Bradley saving a lead he typed in
  // himself is HIS browser posting, so the headers describe him, not the lead.
  // Stamping that on the card would put his own IP under "Submission origin" -
  // one Block click away from banning himself from his own website.
  const fromPortal =
    /^admin portal/i.test(String(d.sourceDetail || "")) ||
    /^admin portal/i.test(String(d.source || d.leadSource || "")) ||
    (Array.isArray(d.tags) && d.tags.indexOf("admin-lead") >= 0);

  // Blocked people (api/_lib.js guardBanned): checked server-side before
  // anything is saved. Not on portal saves or CRM->portal syncs.
  if (!inbound && !fromPortal) {
    if (await L.guardBanned(req, res, d)) return;
  }

  if (!inbound && !fromPortal) {
    const m = L.visitorMeta(req, d);
    if (m) d.meta = m;
  }

  // Junk filter (see junkSignals in api/_lib.js). Two or more bad signals: drop
  // the lead silently and block the visitor. One: let it through, flagged.
  if (!inbound && !fromPortal) {
    const j = L.junkSignals(d);
    if (j.junk) {
      const b = await L.autoBlockVisitor(d.meta, j.signals,
        [d.firstName, d.lastName, d.email, d.phone].filter(Boolean).join(" / "));
      res.status(200).json({ ok: true, skipped: "junk", blocked: !!b.ok });
      return;
    }
    if (j.suspect) {
      d.tags = (Array.isArray(d.tags) ? d.tags.slice(0, 7) : (d.tag ? [d.tag] : [])).concat(["suspect-lead"]);
      d.notes = (d.notes ? String(d.notes) + "\n" : "") + "Flagged by junk filter: " + j.signals.join("; ");
    }
  }

  try {
    if (inbound && isSweep) await sweepPortal(d, req, res);
    else if (inbound) await toPortal(d, req, res);
    else await toCrm(d, req, res);
  } catch (e) {
    // Never let a lead form see a 500.
    if (!res.headersSent) res.status(200).json({ ok: true, error: "exception" });
  }
};

module.exports.pushLeadToBoards = pushLeadToBoards;
module.exports.ensureOpportunity = ensureOpportunity;
