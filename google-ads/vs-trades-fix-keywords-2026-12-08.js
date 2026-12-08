/* Trades - HVAC & Electrical: step D fix (Dec 8 2026). The first run made the campaign and both ad groups, but Google rejected
   one keyword per group for "policy", so the whole step (keywords + ad) was rolled back. This adds each keyword ONE AT A TIME,
   logs any keyword Google refuses (and skips it), then adds the ad. Safe to re-run: skips keywords/ads that already exist. */
var SITE = "https://www.vshealthbenefits.com", CAMP = "Trades - HVAC & Electrical - Exact";
var G = {
  "HVAC Companies": { landing: "/health-insurance-for-hvac-companies", path: ["hvac", "group-benefits"], pin: "HVAC Company Health Insurance",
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
  "Electrical Contractors": { landing: "/health-insurance-for-electricians", path: ["electrical", "group-benefits"], pin: "Electrical Contractor Benefits",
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
};
function q(gaql) { var out = [], it = AdsApp.search(gaql); while (it.hasNext()) out.push(it.next()); return out; }
function errs(r) { try { return r.getErrorMessages().join(" | "); } catch (e) { return String(e); } }
function main() {
  var ok = 0, skipped = [];
  q("SELECT ad_group.name, ad_group.resource_name FROM ad_group WHERE campaign.name = '" + CAMP + "' AND ad_group.status != 'REMOVED'").forEach(function (r) {
    var name = r.adGroup.name, gRn = r.adGroup.resourceName, g = G[name]; if (!g) return;
    var have = {};
    q("SELECT ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type FROM ad_group_criterion WHERE ad_group.resource_name = '" + gRn + "' AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status != 'REMOVED'")
      .forEach(function (k) { have[k.adGroupCriterion.keyword.text + "|" + k.adGroupCriterion.keyword.matchType] = 1; });
    var list = g.exact.map(function (w) { return [w, "EXACT"]; }).concat(g.phrase.map(function (w) { return [w, "PHRASE"]; }));
    list.forEach(function (kw) {
      if (have[kw[0] + "|" + kw[1]]) return;
      var res = AdsApp.mutate({ adGroupCriterionOperation: { create: { adGroup: gRn, status: "ENABLED", keyword: { text: kw[0], matchType: kw[1] } } } });
      if (res.isSuccessful()) ok++; else { skipped.push(name + ": [" + kw[1] + "] " + kw[0]); Logger.log("!! REFUSED " + name + " [" + kw[1] + "] " + kw[0] + " -> " + errs(res)); }
    });
    var ads = q("SELECT ad_group_ad.ad.id FROM ad_group_ad WHERE ad_group.resource_name = '" + gRn + "' AND ad_group_ad.status != 'REMOVED'");
    if (!ads.length) {
      var heads = [g.pin].concat(g.H.filter(function (h) { return h !== g.pin; })).map(function (t, i) { return i === 0 ? { text: t, pinnedField: "HEADLINE_1" } : { text: t }; });
      var ra = AdsApp.mutate({ adGroupAdOperation: { create: { adGroup: gRn, status: "ENABLED", ad: { finalUrls: [SITE + g.landing],
        responsiveSearchAd: { headlines: heads, descriptions: g.D.map(function (t) { return { text: t }; }), path1: g.path[0], path2: g.path[1] } } } } });
      Logger.log((ra.isSuccessful() ? "OK  ad created: " : "!! AD FAILED: ") + name + (ra.isSuccessful() ? "" : " -> " + errs(ra)));
    } else Logger.log("Ad already exists: " + name);
  });
  Logger.log("Keywords added: " + ok + ". Refused: " + skipped.length + (skipped.length ? " -> " + skipped.join(" ; ") : ""));
}
