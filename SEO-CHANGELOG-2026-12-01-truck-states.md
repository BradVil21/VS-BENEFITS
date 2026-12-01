# 2026-12-01 - Truck driver health insurance by state (blog + 3D rig tool)

New: /blog/truck-driver-health-insurance-by-state
- Target: "truck driver health insurance by state", "[state] truck driver health insurance", "OTR health insurance 2027".
- 33 states we quote (same list as the state pages). Per state: HealthCare.gov vs own marketplace
  (CO, GA, IL, KY, MD, MN, NV, VA), 2027 avg rate change (from blog/health-insurance-rate-increases-2027-by-state;
  MN, ND not tracked), main truck corridors, links to TX/FL/Atlanta/Indianapolis/Memphis/Dallas driver pages.
- Deadline: Dec 15, 2026 for Jan 1 (HealthCare.gov), OE to Jan 15, 2027. Banner counts down and removes itself after Dec 15.
- JSON-LD: BlogPosting (spatialCoverage = 33 states), BreadcrumbList, FAQPage (7 Qs, generated from the page).
- Every CTA goes to /truckers/quote?from=blog-truck-driver-health-insurance-by-state[-table|-3d-tool|-sidebar|-end].
- 3D tool "Rig & Route Coverage Check": /vs-truck3d.js (three.js r170 + OrbitControls bundled with esbuild,
  ~141 KB gzip). Lazy-loaded only when the tool nears the screen; renders only while visible. Paint, cab, trailer,
  front/side view, horn, drive animation with HUD. Coverage logic is inline in the page and works without WebGL.
  GA4 events: category rig_tool (paint, cab, trailer, horn, drive).
- Photos: the 3 photos Bradley supplied -> compressed/trucker-semi-yard-hero*, trucker-cab-door-portrait*, trucker-driving-smiling*.
  OG image: compressed/og-truck-driver-health-insurance-by-state.jpg (1200x630).
- Source to rebuild: .seo-work/blogtruckstates/ (python3 build.py <repo>; npx esbuild src/vs-truck3d.js --bundle --minify --format=iife --outfile=vs-truck3d.js).

Internal links added: blog.html (top card), truck-driver-health-insurance.html hub list,
blog/what-state-do-truck-drivers-buy-health-insurance, blog/health-insurance-rate-increases-2027-by-state,
blog/using-health-insurance-out-of-state-truck-drivers. Also sitemap.xml, llms.txt, search-index.json.
After deploy: IndexNow ping + GSC URL inspection.
