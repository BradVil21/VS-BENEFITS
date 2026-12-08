/* HVAC ads rebuilt on Sabri Suby's 6 hacks (Dec 8 2026). Only touches the HVAC side of "Trades - HVAC & Electrical - Exact".
   Electrical is left as is. Budget stays $15/day (cost kept low). Safe to re-run.
   #1 Coliseum keywords: new ad group "HVAC - Coliseum" with the 5 highest-intent owner keywords (best guess until data comes in;
      "group health insurance for hvac contractors" already ranks ~10 organically). Bid $12 so they win the top spot.
      The same 5 exact keywords are PAUSED in "HVAC Companies" so the two groups don't compete; that group becomes the 20% wider net.
   #2 Sell the click: a new ad written from halo research (owners' own words: techs compare benefits before they jump, renewal
      bills "skyrocket", covering a first helper, family coverage). Curiosity + benefit, no prices or guarantees. It also goes
      into "HVAC Companies" next to the first ad so Google can test old vs new.
   #3 Bonsai: 15 more negatives now (home-insurance / AC-unit searches). Daily: add ~5 keywords, 15-20 negatives.
   #4 Position 1: coliseum bid $12 vs $8 for the wider group, so most of the $15 goes to the coliseum keywords.
   #5 No PMax / broad / partners / auto-apply. #6 Competitor terms later, once the coliseum keywords spend the budget. */
var CAMP = "Trades - HVAC & Electrical - Exact", WIDE = "HVAC Companies", COL = "HVAC - Coliseum", COL_BID = 12;
var SITE = "https://www.vshealthbenefits.com", LANDING = "/health-insurance-for-hvac-companies";
var COLISEUM = ["health insurance for hvac companies", "hvac company health insurance", "group health insurance for hvac contractors",
  "hvac contractor health insurance", "health insurance for hvac employees"];
var PIN = "HVAC Company Health Insurance";
var H = [PIN, "Why Your Best Techs Leave", "What Top HVAC Shops Offer", "Renewal Bill Skyrocketed?", "Before Your Next Renewal",
  "The Real Cost of a Lost Tech", "Covering Your First Helper?", "Family Coverage Techs Want", "Group Plan or ICHRA?",
  "Compete With Bigger Shops", "Licensed Benefits Advisors", "5.0 Stars, 60 Google Reviews", "Quote by Your Crew Size",
  "Get a Group Quote Today", "Keep Techs From Jumping Ship"];
var D = ["Techs compare benefits before they jump. See what shops your size offer and what it costs.",
  "Renewal up again? We compare group plans and ICHRA options side by side, at no cost.",
  "Covering your first helper or a crew of 50? Tell us your crew size and ZIP to start.",
  "1,000+ companies helped with benefits. Plain-English answers from licensed advisors."];
var PATH = ["hvac", "keep-your-techs"];
var NEG = ["homeowners", "home insurance", "homeowners insurance", "renters", "ac unit", "air conditioner", "furnace", "heat pump",
  "duct", "maintenance plan", "service agreement", "service contract", "appliance", "ac insurance", "hvac unit"];

function q(gaql) { var out = [], it = AdsApp.search(gaql); while (it.hasNext()) out.push(it.next()); return out; }
function errs(r) { try { return r.getErrorMessages().join(" | "); } catch (e) { return String(e); } }
function m(label, op) { var r = AdsApp.mutate(op); Logger.log((r.isSuccessful() ? "OK  " : "!! FAILED ") + label + (r.isSuccessful() ? "" : " -> " + errs(r))); return r.isSuccessful() ? r : null; }
function rsa(gRn) {
  return { adGroupAdOperation: { create: { adGroup: gRn, status: "ENABLED", ad: { finalUrls: [SITE + LANDING],
    responsiveSearchAd: { headlines: H.map(function (t, i) { return i === 0 ? { text: t, pinnedField: "HEADLINE_1" } : { text: t }; }),
      descriptions: D.map(function (t) { return { text: t }; }), path1: PATH[0], path2: PATH[1] } } } } };
}
function hasHaloAd(gRn) {
  return q("SELECT ad_group_ad.ad.responsive_search_ad.headlines FROM ad_group_ad WHERE ad_group.resource_name = '" + gRn + "' AND ad_group_ad.status != 'REMOVED'")
    .some(function (r) { return JSON.stringify(r.adGroupAd.ad.responsiveSearchAd.headlines || []).indexOf("Why Your Best Techs Leave") >= 0; });
}
function main() {
  var bad = 0;
  H.forEach(function (h) { if (h.length > 30) { bad++; Logger.log("!! headline too long: " + h); } });
  D.forEach(function (d) { if (d.length > 90) { bad++; Logger.log("!! description too long: " + d); } });
  PATH.forEach(function (p) { if (p.length > 15) { bad++; Logger.log("!! path too long: " + p); } });
  if (bad) { Logger.log("STOPPED, nothing changed."); return; }
  var c = q("SELECT campaign.resource_name FROM campaign WHERE campaign.name = '" + CAMP + "' AND campaign.status != 'REMOVED'");
  if (!c.length) { Logger.log("!! campaign not found"); return; }
  var cRn = c[0].campaign.resourceName, groups = {};
  q("SELECT ad_group.name, ad_group.resource_name FROM ad_group WHERE campaign.resource_name = '" + cRn + "' AND ad_group.status != 'REMOVED'")
    .forEach(function (r) { groups[r.adGroup.name] = r.adGroup.resourceName; });

  // #1 + #4: coliseum ad group
  var colRn = groups[COL];
  if (!colRn) {
    var r = m("ad group " + COL + " ($" + COL_BID + " bid)", { adGroupOperation: { create: { campaign: cRn, name: COL, status: "ENABLED", type: "SEARCH_STANDARD", cpcBidMicros: COL_BID * 1e6 } } });
    if (!r) return; colRn = r.getResourceName();
  } else Logger.log("Ad group exists: " + COL);
  var have = {};
  q("SELECT ad_group_criterion.keyword.text FROM ad_group_criterion WHERE ad_group.resource_name = '" + colRn + "' AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status != 'REMOVED'")
    .forEach(function (k) { have[k.adGroupCriterion.keyword.text] = 1; });
  COLISEUM.forEach(function (w) { if (!have[w]) m("coliseum keyword [" + w + "]", { adGroupCriterionOperation: { create: { adGroup: colRn, status: "ENABLED", keyword: { text: w, matchType: "EXACT" } } } }); });
  if (!hasHaloAd(colRn)) m("halo ad in " + COL, rsa(colRn)); else Logger.log("Halo ad already in " + COL);

  // pause the same exact keywords in the wide group (no internal competition)
  var wideRn = groups[WIDE];
  if (wideRn) {
    q("SELECT ad_group_criterion.resource_name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.status FROM ad_group_criterion WHERE ad_group.resource_name = '" + wideRn + "' AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status = 'ENABLED'")
      .forEach(function (k) {
        var kw = k.adGroupCriterion.keyword;
        if (kw.matchType === "EXACT" && COLISEUM.indexOf(kw.text) >= 0)
          m("pause [" + kw.text + "] in " + WIDE, { adGroupCriterionOperation: { update: { resourceName: k.adGroupCriterion.resourceName, status: "PAUSED" }, updateMask: "status" } });
      });
    // #2: halo ad next to the original ad (A/B)
    if (!hasHaloAd(wideRn)) m("halo ad in " + WIDE, rsa(wideRn)); else Logger.log("Halo ad already in " + WIDE);
  } else Logger.log("!! " + WIDE + " not found");

  // #3: negatives
  var negHave = {};
  q("SELECT campaign_criterion.keyword.text FROM campaign_criterion WHERE campaign.resource_name = '" + cRn + "' AND campaign_criterion.negative = TRUE AND campaign_criterion.type = 'KEYWORD'")
    .forEach(function (n) { negHave[n.campaignCriterion.keyword.text] = 1; });
  var added = 0;
  NEG.forEach(function (n) { if (!negHave[n] && m("negative \"" + n + "\"", { campaignCriterionOperation: { create: { campaign: cRn, negative: true, keyword: { text: n, matchType: "PHRASE" } } } })) added++; });
  Logger.log("DONE. Negatives added: " + added + ". Electrical ad group untouched. Budget unchanged ($15/day).");
}
