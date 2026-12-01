# 2026-12-01 - VS Road Fit (trucker fitness program) + workout blog

New pages
- /truckers/fitness - program landing page. Coach Detrone Jones (truck driver, hybrid/CrossFit-style athlete, per Bradley).
  Interactive "Road Fit app" phone preview: workouts by place (truck stop, cab/sleeper, band), a real 40/20 interval
  timer, a 4-week plan grid and a sample weekly check-in (preview only, nothing is saved or sent).
  JSON-LD: Service, BreadcrumbList, FAQPage (7). GA events: roadfit_preview_*.
- /truckers/fitness-apply - 7-step funnel on the trucker quote form design: goal, how you run + where you train,
  activity level + time, obstacle, current health insurance (+ free coverage check box, pre-ticked for No/Not sure),
  personalized plan preview + phone (partial lead -> /api/lead-draft), name/email/ZIP + SMS consent -> /api/lead-sync.
  Portal/GHL source: "Road Fit trucker fitness application"; tags trucker, road-fit, road-fit-apply, ins-*,
  wants-coverage-check. product=Trucker only when the coverage check is ticked. No new serverless function (api/ is at the 12 cap).
- /blog/truck-driver-workout-routine - 3 routines (sleeper 10 min, truck stop 18 min, band 20 min), workout builder,
  4-week plan, eating on the road, safety. FAQPage (7).
- Images: compressed/trucker-fitness-* (Bradley's photos), og-trucker-fitness.jpg.
- Source: .seo-work/roadfit/ (python3 build.py <repo>; shells: truckers/quote.html and the local/regional/OTR blog post).

Open items for Bradley: monthly price, how members pay (Stripe/GHL payment link), how the program is delivered,
a real photo of Detrone, written permission from Detrone to use his name, and rights to the stock-looking photos.
Links added: blog.html card, truck-driver-health-insurance hub, cdl-blood-pressure and sleep-apnea posts, sitemap, llms.txt, search-index.
