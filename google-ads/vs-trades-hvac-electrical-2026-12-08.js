/* VS Trades - HVAC & Electrical - Exact (Dec 8 2026). Built from GOOGLE-ADS-PLAYBOOK.md + HVAC-CAMPAIGN-PLAN-2026-11-25.md.
   Bradley (Dec 8): run ads to electrical and HVAC companies. Keep costs low, it's a test to see if the leads are qualified.
   Creates ONE campaign, $15/day total, ENABLED, Manual CPC, Google Search only. Touches nothing else. Safe to re-run.
     Ad group 1: HVAC Companies        -> /health-insurance-for-hvac-companies   bid $8
     Ad group 2: Electrical Contractors -> /health-insurance-for-electricians    bid $8
   Playbook: #1 coliseum = owner/company buyer-intent keywords only (best guess, no past data). #2 sell the click (hiring/
   retention pain), compliant claims. #3 exact + a few tight phrase keywords, negatives from day one (most "hvac insurance" /
   "electrical contractor insurance" searches are liability/workers comp, blocked). #4 manual CPC, Search only.
   #5 no PMax/broad/partners/auto-apply. Cost control: weekday business hours + Saturday morning only, when owners search.
   States: the 8 Bradley gave (FL GA IL KY MD MO OH TX), presence only, English. */

var SITE = "https://www.vshealthbenefits.com";
var REUSE_CALL_FROM = ["Trucker Core - Exact"];
var STATES = ["Florida", "Georgia", "Illinois", "Kentucky", "Maryland", "Missouri", "Ohio", "Texas"];
var LANGS = ["languageConstants/1000"];
var PHONE = "(954) 866-6872";
var SCHED = [["MONDAY", 7, 19], ["TUESDAY", 7, 19], ["WEDNESDAY", 7, 19], ["THURSDAY", 7, 19], ["FRIDAY", 7, 19], ["SATURDAY", 8, 14]];
var CAMP = { name: "Trades - HVAC & Electrical - Exact", budget: 15, slug: "trades-hvac-electrical" };

var GROUPS = [
  { name: "HVAC Companies", bid: 8, landing: "/health-insurance-for-hvac-companies", path: ["hvac", "group-benefits"],
    pin: "HVAC Company Health Insurance",
    exact: ["hvac company health insurance", "health insurance for hvac companies", "health insurance for hvac company",
      "hvac contractor health insurance", "group health insurance for hvac company", "group health insurance for hvac contractors",
      "hvac business health insurance", "hvac employee benefits", "employee benefits for hvac company",
      "health insurance for hvac employees", "benefits for hvac employees", "employee benefits insurance for hvac contractors",
      "small business health insurance for hvac company"],
    phrase: ["health insurance for hvac companies", "hvac company health insurance", "hvac employee benefits"],
    H: ["HVAC Company Health Insurance", "Keep Your Best HVAC Techs", "Losing Techs to Bigger Shops?", "Benefits That Help You Hire",
      "Group Plans for 2-50 Staff", "1,000+ Companies Assisted", "Licensed Benefits Advisors", "Cover Owners and Crews",
      "No Cost to Compare Plans", "Quote by Your Crew Size", "Health Plans for HVAC Crews", "HVAC Employee Benefits",
      "Talk to a Real Advisor", "Get a Group Quote Today", "5.0 Stars, 60 Google Reviews"],
    D: ["Techs leave for shops with benefits. A group health plan helps you hire and keep them.",
      "HVAC companies with 2 to 50 techs: compare group health plans side by side, at no cost.",
      "We have helped 1,000+ companies set up benefits. Plain-English advice from licensed pros.",
      "Tell us your crew size and ZIP. A licensed advisor walks you through your options."] },
  { name: "Electrical Contractors", bid: 8, landing: "/health-insurance-for-electricians", path: ["electrical", "group-benefits"],
    pin: "Electrical Contractor Benefits",
    exact: ["electrical contractor health insurance", "health insurance for electrical contractors", "health insurance for electrical company",
      "electrical company health insurance", "group health insurance for electrical contractors", "electrical contractor employee benefits",
      "employee benefits for electrical contractors", "health insurance for electrician employees", "electrician employee benefits",
      "health insurance for electrical business"],
    phrase: ["health insurance for electrical contractors", "electrical contractor health insurance", "electrical contractor benefits"],
    H: ["Electrical Contractor Benefits", "Keep Your Best Electricians", "Losing Journeymen to Unions?", "Compete With Union Benefits",
      "Group Plans for 2-50 Staff", "1,000+ Companies Assisted", "Licensed Benefits Advisors", "Cover Owners and Crews",
      "No Cost to Compare Plans", "Quote by Your Crew Size", "Health Plans for Electricians", "Plans for Apprentices Too",
      "Talk to a Real Advisor", "Get a Group Quote Today", "5.0 Stars, 60 Google Reviews"],
    D: ["Union shops lead with benefits. A group health plan helps you hire and keep electricians.",
      "Electrical contractors with 2 to 50 on the crew: compare group health plans side by side.",
      "We have helped 1,000+ companies set up benefits. Plain-English advice from licensed pros.",
      "Tell us your crew size and ZIP. A licensed advisor walks you through your options."] }
];
var SITELINKS = [["Get a Group Quote", "/quote?type=business&from=trades-ads", "Tell us your crew size", "Takes about 2 minutes"],
  ["Send Your Crew List", "/census", "Ages and ZIP codes only", "Secure online form"],
  ["Small Business Plans", "/small-business-health-insurance", "How group plans work", "Costs for 2 to 50 staff"],
  ["Meet the Team", "/meet-the-team", "Licensed benefits advisors", "English and Spanish"]];
var CALLOUTS = ["Groups of 2 to 50", "No Cost to Compare", "1,000+ Companies Assisted", "Owner + Employee Plans", "English & Spanish"];

// Phrase negatives: liability / comp / trade-business insurance, jobs & training, individual & government programs, utilities.
var NEG = ["liability", "general liability", "contractor insurance", "contractors insurance", "business insurance", "commercial insurance",
  "workers comp", "workers compensation", "bond", "bonding", "surety", "license", "licensing", "tools", "equipment", "warranty",
  "home warranty", "repair", "ac repair", "near me", "installation", "jobs", "job", "hiring", "salary", "pay", "wage", "school",
  "training", "certification", "course", "union", "ibew", "local", "apprenticeship", "epa", "nate", "pension", "401k", "retirement",
  "medicare", "medicaid", "costco", "aarp", "free", "what is", "reddit", "auto insurance", "truck insurance", "inland marine",
  "electric bill", "electricity", "electric company", "utility", "fpl", "duke energy", "georgia power", "tool insurance"];
var NEG_EXACT = ["insurance", "health insurance", "hvac insurance", "electrical insurance"];

// ---------------------------------------------------------------- helpers (same as the Dec 4 build)
var CID, PREVIEW, tmp = -1, problems = [];
function T(type) { return "customers/" + CID + "/" + type + "/" + (tmp--); }
function say(m) { Logger.log(m); }
function bad(m) { problems.push(m); Logger.log("!! " + m); }
function chk(text, max, where) { if (String(text).length > max) bad("TOO LONG (" + String(text).length + ">" + max + ") " + where + ": " + text); return text; }
function q(gaql) { var out = [], it = AdsApp.search(gaql); while (it.hasNext()) out.push(it.next()); return out; }
function errs(r) { try { return r.getErrorMessages().join(" | "); } catch (e) { return String(e); } }
function quoteList(a) { return "(" + a.map(function (s) { return "'" + s.replace(/'/g, "\\'") + "'"; }).join(", ") + ")"; }
function run(label, ops) {
  if (!ops.length) return [];
  say(label + " (" + ops.length + " changes)...");
  var res = AdsApp.mutateAll(ops, { partialFailure: false });
  var fail = res.filter(function (r) { return !r.isSuccessful(); });
  if (fail.length) { fail.slice(0, 5).forEach(function (r) { bad(label + " error: " + errs(r)); }); return null; }
  say("OK  " + label + (PREVIEW ? " (preview: accepted)" : ""));
  return res;
}

function main() {
  CID = AdsApp.currentAccount().getCustomerId().replace(/-/g, "");
  PREVIEW = AdsApp.getExecutionInfo().isPreview();
  say((PREVIEW ? "PREVIEW" : "RUN") + " - account " + AdsApp.currentAccount().getName() + " (" + CID + ")");
  GROUPS.forEach(function (g) {
    g.H.forEach(function (h) { chk(h, 30, g.name + " headline"); });
    g.D.forEach(function (d) { chk(d, 90, g.name + " description"); });
    g.path.forEach(function (p) { chk(p, 15, g.name + " path"); });
    if (g.H.indexOf(g.pin) < 0) bad(g.name + ": pinned headline not in list");
    if (g.H.length !== 15 || g.D.length !== 4) bad(g.name + ": need 15 headlines and 4 descriptions");
  });
  SITELINKS.forEach(function (s) { chk(s[0], 25, "sitelink"); chk(s[2], 35, "sitelink d1"); chk(s[3], 35, "sitelink d2"); });
  CALLOUTS.forEach(function (s) { chk(s, 25, "callout"); });
  if (problems.length) { say("STOPPED: fix the copy above, nothing was changed."); return; }

  var existing = {};
  q("SELECT campaign.name, campaign.resource_name, campaign.status FROM campaign WHERE campaign.status != 'REMOVED'").forEach(function (r) { existing[r.campaign.name] = r.campaign; });
  var states = {};
  q("SELECT geo_target_constant.resource_name, geo_target_constant.name FROM geo_target_constant WHERE geo_target_constant.country_code = 'US' AND geo_target_constant.target_type = 'State' AND geo_target_constant.status = 'ENABLED'")
    .forEach(function (r) { states[r.geoTargetConstant.name] = r.geoTargetConstant.resourceName; });
  STATES.forEach(function (s) { if (!states[s]) bad("No geo target for " + s); });
  var callAsset = null;
  q("SELECT campaign.name, campaign_asset.asset FROM campaign_asset WHERE campaign_asset.status = 'ENABLED' AND campaign_asset.field_type = 'CALL' AND campaign.name IN " + quoteList(REUSE_CALL_FROM))
    .forEach(function (r) { if (!callAsset) callAsset = r.campaignAsset.asset; });
  say("Call asset: " + (callAsset ? "reusing Trucker Core's" : "none found, will create one"));
  if (problems.length) { say("STOPPED: nothing was changed."); return; }
  try { build(existing, states, callAsset); }
  catch (e) { bad("Script error: " + e.message + (e.stack ? " | " + String(e.stack).split("\n").slice(0, 3).join(" / ") : "")); }
  say(problems.length ? "DONE WITH " + problems.length + " WARNING(S) - see lines starting with !!" : "DONE. No errors.");
}

function build(existing, states, callAsset) {
  // Step A: budget + campaign (+ call asset if needed)
  var cRn = existing[CAMP.name] ? existing[CAMP.name].resourceName : null;
  if (!cRn) {
    var opsA = [], idx = {};
    if (!callAsset) { idx.call = opsA.length; opsA.push({ assetOperation: { create: { resourceName: T("assets"), callAsset: { countryCode: "US", phoneNumber: PHONE,
      callConversionReportingState: "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION" } } } }); }
    var bRn = T("campaignBudgets");
    opsA.push({ campaignBudgetOperation: { create: { resourceName: bRn, name: CAMP.name + " budget", amountMicros: Math.round(CAMP.budget * 1e6), deliveryMethod: "STANDARD", explicitlyShared: false } } });
    idx.camp = opsA.length;
    opsA.push({ campaignOperation: { create: {
      resourceName: T("campaigns"), name: CAMP.name, status: "ENABLED", advertisingChannelType: "SEARCH", campaignBudget: bRn,
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false },
      geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE", negativeGeoTargetType: "PRESENCE" },
      manualCpc: { enhancedCpcEnabled: false },
      finalUrlSuffix: "utm_source=google&utm_medium=cpc&utm_campaign=" + CAMP.slug + "&utm_term={keyword}",
      containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING" } } });
    var resA = run("Step A: create " + CAMP.name + " ($" + CAMP.budget + "/day)", opsA);
    if (resA === null) return;
    if (PREVIEW) { say("Preview: step A accepted. Click Run to apply."); return; }
    cRn = resA[idx.camp].getResourceName(); if (idx.call !== undefined) callAsset = resA[idx.call].getResourceName();
  } else say("Campaign already exists - adding only what is missing.");

  // Step B: states, language, schedule, negatives, assets (only if no locations yet)
  var hasLoc = q("SELECT campaign.name FROM campaign_criterion WHERE campaign_criterion.type = 'LOCATION' AND campaign.resource_name = '" + cRn + "'").length > 0;
  if (!hasLoc) {
    var opsS = [];
    SITELINKS.forEach(function (s) { opsS.push({ assetOperation: { create: { resourceName: T("assets"), finalUrls: [SITE + s[1]], sitelinkAsset: { linkText: s[0], description1: s[2], description2: s[3] } } } }); });
    CALLOUTS.forEach(function (s) { opsS.push({ assetOperation: { create: { resourceName: T("assets"), calloutAsset: { calloutText: s } } } }); });
    var resS = run("Sitelinks + callouts", opsS); if (!resS) return;
    var opsB = [];
    STATES.forEach(function (st) { opsB.push({ campaignCriterionOperation: { create: { campaign: cRn, location: { geoTargetConstant: states[st] } } } }); });
    LANGS.forEach(function (l) { opsB.push({ campaignCriterionOperation: { create: { campaign: cRn, language: { languageConstant: l } } } }); });
    SCHED.forEach(function (h) { opsB.push({ campaignCriterionOperation: { create: { campaign: cRn, adSchedule: { dayOfWeek: h[0], startHour: h[1], startMinute: "ZERO", endHour: h[2], endMinute: "ZERO" } } } }); });
    NEG.forEach(function (n) { opsB.push({ campaignCriterionOperation: { create: { campaign: cRn, negative: true, keyword: { text: n, matchType: "PHRASE" } } } }); });
    NEG_EXACT.forEach(function (n) { opsB.push({ campaignCriterionOperation: { create: { campaign: cRn, negative: true, keyword: { text: n, matchType: "EXACT" } } } }); });
    if (callAsset) opsB.push({ campaignAssetOperation: { create: { campaign: cRn, asset: callAsset, fieldType: "CALL" } } });
    resS.forEach(function (r, i) { opsB.push({ campaignAssetOperation: { create: { campaign: cRn, asset: r.getResourceName(), fieldType: i < SITELINKS.length ? "SITELINK" : "CALLOUT" } } }); });
    if (!run("Step B: 8 states, English, business-hours schedule, " + (NEG.length + NEG_EXACT.length) + " negatives, assets", opsB)) return;
  }

  // Step C/D: each ad group with its keywords and ad
  var have = {};
  q("SELECT ad_group.name, ad_group.resource_name FROM ad_group WHERE ad_group.status != 'REMOVED' AND campaign.resource_name = '" + cRn + "'").forEach(function (r) { have[r.adGroup.name] = r.adGroup.resourceName; });
  GROUPS.forEach(function (g) {
    if (have[g.name]) { say("Ad group exists (skipped): " + g.name); return; }
    var resG = run("Step C: ad group " + g.name, [{ adGroupOperation: { create: { resourceName: T("adGroups"), campaign: cRn, name: g.name, status: "ENABLED", type: "SEARCH_STANDARD", cpcBidMicros: Math.round(g.bid * 1e6) } } }]);
    if (!resG) return; var gRn = resG[0].getResourceName();
    var opsD = [];
    g.exact.forEach(function (w) { opsD.push({ adGroupCriterionOperation: { create: { adGroup: gRn, status: "ENABLED", keyword: { text: w, matchType: "EXACT" } } } }); });
    g.phrase.forEach(function (w) { opsD.push({ adGroupCriterionOperation: { create: { adGroup: gRn, status: "ENABLED", keyword: { text: w, matchType: "PHRASE" } } } }); });
    var heads = [g.pin].concat(g.H.filter(function (h) { return h !== g.pin; })).map(function (t, i) { return i === 0 ? { text: t, pinnedField: "HEADLINE_1" } : { text: t }; });
    opsD.push({ adGroupAdOperation: { create: { adGroup: gRn, status: "ENABLED", ad: { finalUrls: [SITE + g.landing],
      responsiveSearchAd: { headlines: heads, descriptions: g.D.map(function (t) { return { text: t }; }), path1: g.path[0], path2: g.path[1] } } } } });
    if (!run("Step D: " + g.name + " - " + g.exact.length + " exact + " + g.phrase.length + " phrase keywords, ad", opsD)) return;
    say("OK  " + g.name + "  bid $" + g.bid + "  -> " + SITE + g.landing);
  });
  say("OK  " + CAMP.name + "  $" + CAMP.budget + "/day  ENABLED  8 states  Mon-Fri 7am-7pm, Sat 8am-2pm");
}
