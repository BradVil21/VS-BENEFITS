# Google Ads changes, Dec 8 2026 (HVAC + Electrical test)

Bradley: run ads to electrical and HVAC companies, keep costs low (testing lead quality). Built from GOOGLE-ADS-PLAYBOOK.md.

## Created: "Trades - HVAC & Electrical - Exact" (ENABLED)
- $15/day, Manual CPC, Google Search only (no partners/display), presence-only, English.
- States: FL GA IL KY MD MO OH TX. Schedule: Mon-Fri 7am-7pm, Sat 8am-2pm (account time). Sundays/nights off.
- 62 negatives (liability, workers comp, contractor/business insurance, jobs/training/union, utilities, Medicare/Medicaid...).
- Sitelinks: Get a Group Quote, Send Your Crew List (/census), Small Business Plans, Meet the Team. 5 callouts. Call asset (954) 866-6872.
- Ad group "HVAC Companies" ($8 bid) -> /health-insurance-for-hvac-companies. 12 exact + 2 phrase keywords.
- Ad group "Electrical Contractors" ($8 bid) -> /health-insurance-for-electricians. 9 exact + 3 phrase keywords.
- Google refused 3 keywords for policy (skipped): hvac employee benefits [exact + phrase], electrician employee benefits [exact].
- Scripts: vs-trades-hvac-electrical-2026-12-08.js (build), vs-trades-fix-keywords-2026-12-08.js (keywords one by one + ads).
- Success test after ~30 days: business leads (type=business, utm_campaign=trades-hvac-electrical) at $150 or less, and
  are they real 2+ employee companies? If nothing shows in week 1, raise bids 10-20% (playbook #3).

## 10:27 AM: HVAC rebuilt on the Sabri Suby script (vs-hvac-sabri-2026-12-08.js). Electrical untouched, budget still $15/day.
- #1/#4 New ad group "HVAC - Coliseum" ($12 bid, aim for position 1): [health insurance for hvac companies] [hvac company health insurance]
  [group health insurance for hvac contractors] [hvac contractor health insurance] [health insurance for hvac employees].
  Same 5 exact keywords PAUSED in "HVAC Companies" ($8, now the wider 20% net).
- #2 New "sell the click" ad (halo research: techs compare benefits before they jump, renewal bills skyrocketing, first helper,
  family coverage) in BOTH HVAC groups; the original ad keeps running in HVAC Companies for an A/B test. Path /hvac/keep-your-techs.
- #3 15 more negatives (homeowners/home insurance/AC unit/furnace/heat pump/duct/maintenance plan/service contract...). 77 total.
- #6 Competitor terms: not yet (only after the coliseum keywords spend the budget at ~85% impression share).
- Weekly: check search terms + impression share on the 5 coliseum keywords; raise the $12 bid 10-20% if they are not on top.
