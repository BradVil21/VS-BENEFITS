/* Trucker Core - Exact: let it spend (Dec 11 2026). Playbook #3/#4: the coliseum campaign makes sales (~$53/lead, ~$72/sale)
   but only showed 80 times in ~2 weeks on a $40/day budget, because it is exact match in FL + GA only. Budget stays $40/day.
     1. Adds states (licensed list): Texas, Ohio, Illinois, Missouri, Kentucky, Maryland (presence only, like FL + GA).
     2. Adds PHRASE match next to the 3 keywords that produced sales (exact versions stay).
     3. Raises ad group default bids and keyword bids by 15%.
   Touches nothing else. Safe to re-run (skips states/keywords that exist; bids only raised if RAISE_BIDS is true). */
var CAMP = "Trucker Core - Exact";
var ADD_STATES = ["Texas", "Ohio", "Illinois", "Missouri", "Kentucky", "Maryland"];
var WINNERS = ["health insurance for truck drivers", "truck driver health insurance", "health insurance for truckers"];
var RAISE_BIDS = true, RAISE = 1.15;

function q(gaql) { var out = [], it = AdsApp.search(gaql); while (it.hasNext()) out.push(it.next()); return out; }
function errs(r) { try { return r.getErrorMessages().join(" | "); } catch (e) { return String(e); } }
function m(label, op) { var r = AdsApp.mutate(op); Logger.log((r.isSuccessful() ? "OK  " : "!! FAILED ") + label + (r.isSuccessful() ? "" : " -> " + errs(r))); return r.isSuccessful(); }
function money(micros) { return "$" + (Number(micros) / 1e6).toFixed(2); }
function round10k(x) { return Math.round(x / 10000) * 10000; }

function main() {
  var c = q("SELECT campaign.resource_name, campaign.status FROM campaign WHERE campaign.name = '" + CAMP + "' AND campaign.status != 'REMOVED'");
  if (!c.length) { Logger.log("!! campaign not found: " + CAMP); return; }
  var cRn = c[0].campaign.resourceName;

  // 1. states
  var states = {};
  q("SELECT geo_target_constant.resource_name, geo_target_constant.name FROM geo_target_constant WHERE geo_target_constant.country_code = 'US' AND geo_target_constant.target_type = 'State' AND geo_target_constant.status = 'ENABLED'")
    .forEach(function (r) { states[r.geoTargetConstant.name] = r.geoTargetConstant.resourceName; });
  var haveLoc = {};
  q("SELECT campaign_criterion.location.geo_target_constant FROM campaign_criterion WHERE campaign.resource_name = '" + cRn + "' AND campaign_criterion.type = 'LOCATION' AND campaign_criterion.negative = FALSE")
    .forEach(function (r) { haveLoc[r.campaignCriterion.location.geoTargetConstant] = 1; });
  ADD_STATES.forEach(function (s) {
    if (!states[s]) { Logger.log("!! no geo target for " + s); return; }
    if (haveLoc[states[s]]) { Logger.log("Already targeted: " + s); return; }
    m("add state " + s, { campaignCriterionOperation: { create: { campaign: cRn, location: { geoTargetConstant: states[s] } } } });
  });

  // 2 + 3. keywords and bids per ad group
  q("SELECT ad_group.name, ad_group.resource_name, ad_group.cpc_bid_micros FROM ad_group WHERE campaign.resource_name = '" + cRn + "' AND ad_group.status = 'ENABLED'").forEach(function (g) {
    var gRn = g.adGroup.resourceName, gName = g.adGroup.name;
    var kws = q("SELECT ad_group_criterion.resource_name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.cpc_bid_micros, ad_group_criterion.status FROM ad_group_criterion WHERE ad_group.resource_name = '" + gRn + "' AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status != 'REMOVED'");
    var have = {};
    kws.forEach(function (k) { have[k.adGroupCriterion.keyword.text + "|" + k.adGroupCriterion.keyword.matchType] = k; });
    WINNERS.forEach(function (w) {
      var ex = have[w + "|EXACT"];
      if (!ex || ex.adGroupCriterion.status !== "ENABLED") return;           // only where the exact winner runs
      if (have[w + "|PHRASE"]) { Logger.log("Phrase exists: \"" + w + "\" in " + gName); return; }
      var op = { adGroup: gRn, status: "ENABLED", keyword: { text: w, matchType: "PHRASE" } };
      if (ex.adGroupCriterion.cpcBidMicros) op.cpcBidMicros = round10k(Number(ex.adGroupCriterion.cpcBidMicros) * (RAISE_BIDS ? RAISE : 1));
      m("add phrase \"" + w + "\" in " + gName, { adGroupCriterionOperation: { create: op } });
    });
    if (!RAISE_BIDS) return;
    var gb = Number(g.adGroup.cpcBidMicros || 0);
    if (gb) m("ad group bid " + gName + " " + money(gb) + " -> " + money(round10k(gb * RAISE)),
      { adGroupOperation: { update: { resourceName: gRn, cpcBidMicros: round10k(gb * RAISE) }, updateMask: "cpc_bid_micros" } });
    kws.forEach(function (k) {
      var b = Number(k.adGroupCriterion.cpcBidMicros || 0);
      if (!b || k.adGroupCriterion.status !== "ENABLED") return;
      m("keyword bid [" + k.adGroupCriterion.keyword.text + "] " + money(b) + " -> " + money(round10k(b * RAISE)),
        { adGroupCriterionOperation: { update: { resourceName: k.adGroupCriterion.resourceName, cpcBidMicros: round10k(b * RAISE) }, updateMask: "cpc_bid_micros" } });
    });
  });
  Logger.log("DONE. Budget unchanged ($40/day). Run once only: a second run would raise bids another 15% (set RAISE_BIDS = false first).");
}
