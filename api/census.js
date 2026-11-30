// Vercel serverless function: handle a completed EMPLOYEE CENSUS submission
// from /census (the link Bradley sends to employers).
//
// On submit it:
//   1. Validates and cleans the census (employees + spouses/children with
//      gender, DOB or age, ZIP).
//   2. Creates/updates the employer as a GoHighLevel contact (name, business,
//      phone, email, ZIP), tags it census-received + business-lead and adds the
//      census as a note.
//   3. Adds the company to the admin portal's Business Leads board as a "New"
//      (prospect) card with the census attached, or attaches the census to the
//      company's existing open card.
//   3b. Emails Bradley (NOTIFY_EMAIL) the census table with a CSV attached.
//   4. Adding the census-received tag fires the GHL workflow
//      "Census Submitted - Notifications": it texts + emails the employer a
//      confirmation and texts Bradley.
//
// Safe by design: a missing token/key skips that step. Returns ok:true once the
// census is accepted, so a flaky text or email never loses a census on screen.

const L = require("./_lib");
const FS = require("./_fs");

const MAX_PEOPLE = 500;

function csvCell(s) {
  const v = String(s == null ? "" : s);
  return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}
function clean(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max || 120);
}
function e164(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return "";
}
// A real, dialable US number: 10 digits (a leading 1 is dropped), valid NANP
// area code and exchange (first digit 2-9, not N11, area code middle digit not 9),
// not one repeated digit, not 123-456-7890 and not a 555-01xx movie number.
function validUSPhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  if (d.length !== 10) return "";
  const area = d.slice(0, 3), exch = d.slice(3, 6);
  if (!/^[2-9][0-8]\d$/.test(area) || /^\d11$/.test(area)) return "";
  if (!/^[2-9]\d\d$/.test(exch) || /^\d11$/.test(exch)) return "";
  if (/^(\d)\1{9}$/.test(d) || d === "1234567890" || d === "2345678901") return "";
  if (exch === "555" && /^01\d\d$/.test(d.slice(6))) return "";
  return d;
}
function prettyPhone(p) {
  const d = String(p || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : p;
}
function ageFromDob(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || "");
  if (!m) return "";
  const now = new Date();
  let a = now.getFullYear() - +m[1];
  const mo = now.getMonth() + 1 - +m[2];
  if (mo < 0 || (mo === 0 && now.getDate() < +m[3])) a--;
  return a >= 0 && a < 120 ? a : "";
}
function usDate(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || "");
  return m ? m[2] + "/" + m[3] + "/" + m[1] : "";
}


module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method !== "POST") { res.status(405).json({ ok: false, error: "Method not allowed" }); return; }

  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  d = d || {};

  // Honeypot: bots fill the hidden "website" field. Pretend success, do nothing.
  if (clean(d.website)) { res.status(200).json({ ok: true }); return; }

  if (await L.guardBanned(req, res, d)) return;

  const businessName = clean(d.businessName);
  const zip = clean(d.businessZip || d.zip, 10);
  const contactName = clean(d.contactName, 80);
  const email = clean(d.email).toLowerCase();
  const phoneRaw = clean(d.phone, 30);
  const phone = e164(phoneRaw);
  const bestTime = clean(d.bestTime, 30);
  const notes = clean(d.notes, 500);

  const raw = Array.isArray(d.employees) ? d.employees.slice(0, MAX_PEOPLE) : [];
  const people = raw.map((p) => {
    p = p || {};
    const dob = /^\d{4}-\d{2}-\d{2}$/.test(String(p.dob || "")) ? String(p.dob) : "";
    let age = dob ? ageFromDob(dob) : String(p.age == null ? "" : p.age).replace(/\D/g, "").slice(0, 3);
    return {
      relationship: clean(p.relationship || "Employee", 20),
      linkedTo: clean(p.linkedTo, 30),
      name: clean(p.name, 80),
      gender: clean(p.gender, 20),
      dob: dob,
      age: age === "" ? "" : Number(age),
      zip: clean(p.zip, 10) || zip,
    };
  }).filter((p) => p.gender || p.dob || p.age !== "" || p.name);

  if (!people.length) { res.status(400).json({ ok: false, error: "No people in census" }); return; }
  if (!email && !phone) { res.status(400).json({ ok: false, error: "Missing contact info" }); return; }
  if (!validUSPhone(phoneRaw)) { res.status(400).json({ ok: false, error: "invalid_phone" }); return; }

  let emp = 0, sp = 0, ch = 0;
  people.forEach((p) => {
    const rel = p.relationship.toLowerCase();
    if (rel.indexOf("spouse") >= 0) sp++;
    else if (rel.indexOf("child") >= 0 || rel.indexOf("depend") >= 0) ch++;
    else emp++;
  });
  const totalLives = people.length;
  const label = businessName || contactName || email || "employer";

  // ---- CSV ----
  const cols = ["Employee #", "Relationship", "Name", "Gender", "Date of Birth", "Age", "ZIP"];
  const csv = [cols.map(csvCell).join(",")].concat(people.map((p) =>
    [p.linkedTo, p.relationship, p.name, p.gender, usDate(p.dob), p.age, p.zip].map(csvCell).join(","))).join("\n");
  const safeBiz = (businessName || "employer").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");
  const filename = "Employee-Census-" + safeBiz + "-" + new Date().toISOString().slice(0, 10) + ".csv";

  // ---- GoHighLevel contact ----
  const first = contactName.split(/\s+/)[0] || "";
  const last = contactName.split(/\s+/).slice(1).join(" ");
  let contactId = clean(d.contactId || d.c, 60) || null;
  try {
    const id = await L.upsertContact({
      email: email || undefined, phone: phone || phoneRaw || undefined,
      firstname: first, lastname: last, company: businessName, zip: zip,
      website_lead_stage: "Census Received - Ready to Quote",
    });
    if (id) contactId = id;
  } catch (e) { /* ignore */ }
  // GHL workflow "Census 2 - Census Received" fires on tag ADDED, so clear the
  // tag first: a repeat census from the same employer must fire it again.
  try {
    if (contactId) {
      await L.ghl("/contacts/" + contactId + "/tags", "DELETE", { tags: ["census-received"] });
      await L.addTagsToContact(contactId, ["census-received", "business-lead"]);
    }
  } catch (e) { /* ignore */ }

  const th = (h) => '<th style="padding:7px 8px;border:1px solid #e5ebf2;background:#f2f6fb;text-align:left;font-size:12px">' + h + "</th>";
  const td = (v) => '<td style="padding:7px 8px;border:1px solid #e5ebf2">' + L.esc(v) + "</td>";
  const table =
    '<table style="border-collapse:collapse;width:100%;font-size:13px"><tr>' + cols.map(th).join("") + "</tr>" +
    people.map((p) => {
      const dep = p.relationship !== "Employee";
      return '<tr style="' + (dep ? "background:#fafbfd" : "") + '">' +
        [p.linkedTo, (dep ? "↳ " : "") + p.relationship, p.name, p.gender, usDate(p.dob), p.age, p.zip].map(td).join("") + "</tr>";
    }).join("") + "</table>";
  const summary = emp + " employees · " + sp + " spouses · " + ch + " children · <b>" + totalLives + " total people</b>";

  try {
    if (contactId) {
      await L.addNoteToContact(contactId,
        "<b>Employee census submitted</b><br>Business: " + L.esc(businessName) + "<br>Contact: " + L.esc(contactName) +
        " · " + L.esc(prettyPhone(phoneRaw)) + " · " + L.esc(email) + "<br>ZIP: " + L.esc(zip) + " · " + summary +
        (bestTime ? "<br>Best time: " + L.esc(bestTime) : "") + (notes ? "<br>Notes: " + L.esc(notes) : "") + "<br><br>" + table);
    }
  } catch (e) { /* ignore */ }

  // ---- Admin portal: Business Leads board ----
  // A census lands as a "New" (prospect) card with the census attached, in the
  // shape admin.html's censusBlock() reads: one entry per employee with the
  // spouse and children nested. If the company already has an open card (it
  // came through the business quote form first), the census is added to that
  // card instead of creating a duplicate.
  const G = (g) => (/^m/i.test(g) ? "M" : /^f/i.test(g) ? "F" : "");
  const census = [];
  const byTag = {};
  people.forEach((p) => {
    const rel = p.relationship.toLowerCase();
    if (rel.indexOf("spouse") < 0 && rel.indexOf("child") < 0 && rel.indexOf("depend") < 0) {
      const e = { age: p.age, gender: G(p.gender), zip: p.zip, spouse: null, children: [] };
      census.push(e); byTag[p.linkedTo] = e;
    }
  });
  people.forEach((p) => {
    const e = byTag[p.linkedTo]; if (!e) return;
    const rel = p.relationship.toLowerCase();
    if (rel.indexOf("spouse") >= 0) e.spouse = { age: p.age, gender: G(p.gender) };
    else if (rel.indexOf("child") >= 0 || rel.indexOf("depend") >= 0) e.children.push({ age: p.age, gender: G(p.gender) });
  });
  const A = (d.attribution && typeof d.attribution === "object") ? d.attribution : null;
  const aStr = (v, n) => String(v == null ? "" : v).trim().slice(0, n || 80);
  const attribution = A ? {
    source: aStr(A.source), lastSource: aStr(A.lastSource), landing: aStr(A.landing, 200),
    utm_source: aStr(A.utm_source), utm_medium: aStr(A.utm_medium), utm_campaign: aStr(A.utm_campaign),
    utm_term: aStr(A.utm_term, 120), gclid: aStr(A.gclid, 200), firstSeen: aStr(A.firstSeen, 20),
    ref: String(A.ref || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40),
  } : null;
  const channel = attribution && attribution.source ? attribution.source : "";
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const censusNote = "Employee census received: " + emp + " employees, " + sp + " spouses, " + ch + " children (" + totalLives + " lives). Ready to quote.";
  const prettyPh = prettyPhone(phoneRaw);
  let board = { ok: false, reason: "not_attempted" };
  try {
    board = await FS.appendRecord(
      "biz_leads",
      {
        id: "cen_" + now.toString(36) + Math.random().toString(36).slice(2, 8),
        company: businessName || contactName || email,
        contact: contactName,
        employees: String(emp),
        stage: "prospect",
        email: email,
        phone: prettyPh,
        source: "Website census form" + (channel ? " · " + channel : ""),
        attribution: attribution,
        nextFollowUp: today,
        census: census,
        notes: [
          censusNote,
          "Business ZIP: " + zip,
          bestTime ? "Best time to reach: " + bestTime : "",
          notes ? "Notes: " + notes : "",
          d.smsOk !== false ? "OK to text." : "Did not opt in to texts.",
          attribution && attribution.utm_campaign ? "Campaign: " + attribution.utm_campaign : "",
          attribution && attribution.utm_term ? "Keyword: " + attribution.utm_term : "",
          attribution && attribution.landing ? "Landing page: " + attribution.landing : "",
          attribution && attribution.gclid ? "gclid: " + attribution.gclid : "",
          attribution && attribution.ref ? "Affiliate / partner link: " + attribution.ref : "",
        ].filter(Boolean).join("\n"),
        ghlContactId: contactId || "",
        meta: L.visitorMeta(req, d),
        created: now,
        updated: now,
      },
      function (x) {
        if (x.stage === "won" || x.stage === "lost" || x.stage === "dead") return false;
        if (contactId && x.ghlContactId && x.ghlContactId === contactId) return true;
        if (email && String(x.email || "").toLowerCase() === email) return true;
        if (businessName && String(x.company || "").trim().toLowerCase() === businessName.toLowerCase()) return true;
        return false;
      },
      function (existing) {
        existing.census = census;
        existing.employees = String(emp);
        if (!existing.ghlContactId && contactId) existing.ghlContactId = contactId;
        if (!existing.email && email) existing.email = email;
        if (!existing.phone && prettyPh) existing.phone = prettyPh;
        if (!existing.contact && contactName) existing.contact = contactName;
        if (!existing.attribution && attribution) existing.attribution = attribution;
        const m = L.visitorMeta(req, d);
        if (m && m.ip) existing.meta = m;
        existing.nextFollowUp = today;
        existing.notes = (existing.notes ? existing.notes + "\n" : "") + "[" + today + "] " + censusNote;
        existing.updated = now;
        return true;
      }
    );
  } catch (e) { board = { ok: false, reason: "exception" }; }

  // ---- Email Bradley (with CSV) ----
  const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York" });
  const inner =
    '<div style="background:linear-gradient(135deg,#16447f,#0f2f5c);margin:-30px -30px 22px;padding:22px 30px">' +
    '<span style="color:#fff;font-size:20px;font-weight:800">New employee census</span>' +
    '<span style="color:#9fc0ef;font-size:13px;display:block;margin-top:3px">' + L.esc(when) + " ET</span></div>" +
    '<p style="margin:0 0 4px;font-size:17px"><b>' + L.esc(businessName || "(no business name)") + "</b></p>" +
    '<p style="margin:0 0 4px;font-size:14px">' + L.esc(contactName) +
    (phoneRaw ? ' · <a href="tel:' + L.esc(phone || phoneRaw) + '" style="color:#2f7de0">' + L.esc(prettyPhone(phoneRaw)) + "</a>" : "") +
    (email ? ' · <a href="mailto:' + L.esc(email) + '" style="color:#2f7de0">' + L.esc(email) + "</a>" : "") + "</p>" +
    (bestTime ? '<p style="margin:0 0 4px;font-size:14px">Best time to reach: <b>' + L.esc(bestTime) + "</b></p>" : "") +
    '<p style="margin:0 0 14px;font-size:14px">Business ZIP: <b>' + L.esc(zip) + "</b> · " + summary + "</p>" +
    (notes ? '<p style="margin:0 0 14px;font-size:14px;background:#fff8e6;border:1px solid #f5e1a8;border-radius:8px;padding:10px">Notes: ' + L.esc(notes) + "</p>" : "") +
    table +
    '<p style="margin:16px 0 0;font-size:13px;color:#5a6b80">The census is attached as ' + L.esc(filename) + " (opens in Excel).</p>";

  let mail = { skipped: "no_notify" };
  try {
    mail = await L.sendEmail({
      to: L.CFG.notify,
      replyTo: email || undefined,
      subject: "📋 New census: " + label + " (" + totalLives + " people)",
      html: L.shell(inner, "New census from " + label + " - " + totalLives + " people"),
      attachments: [{ filename: filename, content: Buffer.from(csv, "utf8").toString("base64") }],
    });
  } catch (e) { /* ignore */ }

  // Texts to Bradley and the employer, and the employer's confirmation email,
  // are sent by the GoHighLevel workflow "Census Submitted - Notifications",
  // which fires when the census-received tag is added above. Only the email
  // with the full census data (which GHL can't build) is sent from here.

  res.status(200).json({
    ok: true,
    totals: { employees: emp, spouses: sp, children: ch, totalLives: totalLives },
    email: mail && mail.ok ? "sent" : (mail && (mail.skipped || mail.status)) || "error",
    ghlContact: contactId ? "ok" : "none",
    adminBoard: board && board.ok ? board.action : (board && board.reason) || "error",
  });
};
