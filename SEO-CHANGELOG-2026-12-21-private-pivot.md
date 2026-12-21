# 2026-12-21: Search Console review + private-plan pivot (export Sep 20 - Dec 20)

Site: 1,642 clicks, 262,695 impressions over 3 months. Last 30 days vs first 30: clicks 280 -> 670, impressions 28.7k -> 132k.

## Where the clicks go
| Topic | Clicks | Impressions |
|---|---|---|
| ACA / Marketplace / COBRA / open enrollment pages | 726 (44%) | 30% |
| Small business / group | 278 (17%) | 18% |
| Brand (home, Bradley, team) | 201 (12%) | 2% |
| Trucker | 159 (10%) | 16% |
| Self-employed / gig | 38 (2%) | 5% |
| PPO / private / family | 17 (1%) | 6% |

Money searches still rank on page 3+: "health insurance for truck drivers" pos 36 (1,828 impr), owner-operator searches pos 28-36,
"small business health insurance" searches pos 39-59, "self employed health insurance" pos 61-68, "ppo insurance" pos 60.

## Decision (Bradley, 2026-12-21)
Private-market only. Keep the ACA pages (they bring the traffic) but make their quote boxes pitch private plans. No new ACA content.
Focus: small business, self-employed/1099/gig, truckers.

## Changed
1. Quote boxes: 23 "we check your subsidy / every plan and tax credit / Marketplace and private" sentences now pitch private plans
   (45 pages, incl. /blog/aca-income-limits-2027, /aca-subsidy-calculator, husband-and-wife, uber/doordash, trucker blog posts).
   Article content not touched. Script: .seo-work/apply-private-cta-2026-12-21.py. Backups: .seo-work/before-2026-12-21-private-cta/.
2. /self-employed-health-insurance: in-text links added on 12 related pages (uber, doordash, husband-and-wife, 1099, real estate agents,
   private, PPO, between jobs, owner-operator deduction, 1099 vs W-2, benefits of private, small business owners). Linking pages 14 -> 26.
   Script: .seo-work/link-selfemployed-2026-12-21.py. Backups: .seo-work/before-2026-12-21-selfemployed-links/.
3. sitemap.xml lastmod -> 2026-12-21 for the 50 changed pages.

## Not changed on purpose
- /quote, /truckers/quote, /truckers/cotizar: still ask income and mention subsidies. Part of the Phase 2 form plan (waiting on approval).
- Titles on pages retitled Dec 3-13: re-check in the early-January export.
- Menu items "Subsidy Calculator" / "Open Enrollment 2027" (on ~260 pages): kept so the ACA pages keep their rankings.

## Next (needs Bradley)
- Approve Phase 2 (private-plan qualifier + phone check on the quote forms, copy on /truckers/quote).
- Rankings for money searches need links from other sites: trucking associations/partners, chamber of commerce, local business directories,
  Google Business Profile reviews. On-site linking is already heavy (~370 pages link to the trucker and small-business hubs).
- Search Console: request indexing for /self-employed-health-insurance and /blog/aca-income-limits-2027 after deploy, then `node indexnow.js`.
