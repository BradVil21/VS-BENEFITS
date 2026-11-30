// Vercel serverless function: handle a completed EMPLOYEE CENSUS submission
// from /census (the link Bradley sends to employers).
//
// On submit it:
//   1. Validates and cleans the census (employees + spouses/children with
//      gender, DOB or age, ZIP).
//   2. Creates/updates the employer as a GoHighLevel contact (name, business,
//      phone, email, ZIP), tags it census-received + business-lead and adds the
//      census as a note.
//   3. Emails Bradley (NOTIFY_EMAIL) the census table with a CSV attached.
//   4. Texts Bradley (NOTIFY_SMS) a short alert.
//   5. Texts the employer a confirmation from the GHL number (if they left the
//      SMS box checked) and emails them a confirmation.
//
// Safe by design: a missing token/key skips that step. Returns ok:true once the
// census is accepted, so a flaky text or email never loses a census on screen.

const L = require("./_lib");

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

async function textContact(contactId, message) {
  if (!contactId) return { ok: false, skipped: "no_contact" };
  const r = await L.ghl("/conversations/messages", "POST", {
    type: "SMS", contactId: contactId, message: String(message).slice(0, 600),
  });
  return { ok: r.ok, status: r.status, skipped: r.skipped };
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
  const smsOk = d.smsOk !== false;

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
  try { if (contactId) await L.addTagsToContact(contactId, ["census-received", "business-lead"]); } catch (e) { /* ignore */ }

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

  // ---- Text Bradley ----
  let alertSms = { skipped: "none" };
  try {
    alertSms = await L.sendAlertSms(
      "📋 New census: " + label + "\n" + emp + " employees, " + sp + " spouses, " + ch + " children (" + totalLives + " total)\n" +
      (contactName ? contactName + " " : "") + prettyPhone(phoneRaw) + "\nZIP " + zip + (bestTime ? " · best time: " + bestTime : "") +
      "\nFull census is in your email."
    );
  } catch (e) { /* ignore */ }

  // ---- Text the employer ----
  let leadSms = { skipped: smsOk ? "no_phone" : "opted_out" };
  try {
    if (smsOk && phone && contactId) {
      leadSms = await textContact(contactId,
        "Hi" + (first ? " " + first : "") + ", this is Bradley with VS Health Benefits. Your employee census" +
        (businessName ? " for " + businessName : "") + " has been submitted (" + totalLives + " people). " +
        "I'm preparing your group quote and will reach out shortly. Questions? Call or text (954) 866-6872. Reply STOP to opt out.");
    }
  } catch (e) { /* ignore */ }

  // ---- Email the employer ----
  try {
    if (email) {
      await L.sendEmail({
        to: email,
        subject: "Your employee census has been submitted",
        html: L.shell(
          '<h1 style="margin:0 0 14px;font-size:21px;font-weight:800">We\'ve got your census</h1>' +
          '<p style="margin:0 0 14px;font-size:15px;line-height:1.6">' + (first ? "Hi " + L.esc(first) + ", t" : "T") +
          "hanks for sending your employee census" + (businessName ? " for <b>" + L.esc(businessName) + "</b>" : "") +
          " (" + totalLives + " people). I'm preparing your group options now and will reach out shortly to review plans and pricing.</p>" +
          '<p style="margin:0 0 14px;font-size:15px;line-height:1.6">If anything changes, just reply to this email or call/text <b>(954) 866-6872</b>.</p>' +
          '<p style="margin:0;font-size:15px">Bradley Vilsaint<br>VS Health Benefits</p>',
          "Your census was received - quote on the way."
        ),
      });
    }
  } catch (e) { /* ignore */ }

  res.status(200).json({
    ok: true,
    totals: { employees: emp, spouses: sp, children: ch, totalLives: totalLives },
    email: mail && mail.ok ? "sent" : (mail && (mail.skipped || mail.status)) || "error",
    textBradley: alertSms && alertSms.ok ? "sent" : (alertSms && (alertSms.skipped || alertSms.status)) || "error",
    textEmployer: leadSms && leadSms.ok ? "sent" : (leadSms && (leadSms.skipped || leadSms.status)) || "error",
  });
};
