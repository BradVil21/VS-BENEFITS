# Google Ads changes 2026-11-30 (account 294-975-7547, VS Health Benefits)

## Trucker campaigns launched
- Headlines updated in vs-trucker-rebuild-2026-11-25.js (and in the installed script
  "VS Trucker Rebuild (Nov 25) - builds PAUSED"): See Doctors in Any State -> PPO Plans That Travel With You;
  Nationwide PPO for Drivers -> Nationwide PPO Options; Covered Between Carriers -> Changing Jobs? Stay Covered;
  Talk to a Real Person -> 5.0 Stars on Google; Text or Call, Your Choice -> Can You Deduct Your Premium?;
  Coverage for Your Family Too -> Hablamos Español.
- Script authorized by Bradley, previewed (no errors), run. Built paused:
  Trucker Core - Exact ($40/day, $12 CPC) and Trucker Owner-Op & 1099 - Exact ($10/day, $10 CPC).
- ~2:00 PM ET: Bradley approved; both campaigns ENABLED (status Eligible). Ads "Under review" at launch.
- Account had no other enabled/paused campaigns. "VS Auto Bidding (daily)" only touches the OE 2027 /
  small business campaigns, not these. "VS Ads Sync (Marketing tab)" runs hourly (portal Ads tab).
- Conversion goals: Submit lead form (1 primary) + Phone call lead (1 primary), both "Needs attention"
  (no recent conversions while the account was off). "Contact" goal has 0 primary actions (misconfigured;
  harmless with manual CPC, clean up later).

## Monitoring (scheduled tasks, report only, no automatic changes)
- "Trucker Ads - morning check": daily 7:43 AM ET.
- "Trucker Ads - evening check (first week)": daily 6:17 PM ET through Dec 7, then tells Bradley to delete it.
- Both log to google-ads/trucker-monitor-log.md and send Bradley a summary. They use Chrome on Bradley's Mac,
  so the Mac and Chrome need to be on at those times.

## Call number fix (9:20 PM)
- Both trucker campaigns had a campaign-level call asset (954) 825-1009, copied by the build script from an
  old campaign. Removed it from both campaigns (the asset itself stays in the account). They now use the
  account-level call asset (954) 866-6872.
- vs-trucker-rebuild-2026-11-25.js: REUSE_CALL_FROM emptied so a fresh build creates a (954) 866-6872 call asset
  instead of copying an old one.
