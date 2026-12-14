# 2026-12-13: VS Road Fit (trucker fitness) and Detrone Jones removed

Removed from the site (moved to _to_delete/roadfit-2026-12-13, which Vercel never deploys):
- /truckers/fitness, /truckers/fitness-apply, /blog/truck-driver-workout-routine
- 26 images in /compressed: detrone-jones-*, trucker-fitness-*, og-trucker-fitness.jpg

Links and listings removed: blog index card, trucker hub link list, link notes in the CDL blood pressure and
sleep apnea posts, sitemap.xml (3 URLs), search-index.json (2 entries), llms.txt (2 lines).

vercel.json: the 3 URLs (+ .html) 301 to /truck-driver-health-insurance so old links and Google results don't hit a 404.
Backups of edited files: .seo-work/roadfit-removal-2026-12-13/

Left as is: admin.html "Fitness Lead" label/notification code (only affects older Road Fit leads already in the pipeline).

## 2026-12-14
- admin.html: Fitness Lead label, pop-up, notification and lead-window badge removed (isFitnessLead gone).
  No show button kept (it shared the same block). Backup: .seo-work/admin.before-2026-12-14-nofitness.html
- Search Console > Removals (temporary, ~6 months while the 301s take over):
  prefix https://www.vshealthbenefits.com/truckers/fitness (covers /truckers/fitness-apply) and
  https://www.vshealthbenefits.com/blog/truck-driver-workout-routine. Both submitted, "Processing request".
