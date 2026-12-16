# HVAC push (2026-12-16)

Goal: own "HVAC company health insurance", especially in Florida. Built around the four
existing HVAC pages (companies, technicians, HVAC employee benefits, Florida & Texas costs).

## New pages
| URL | Target searches | Notes |
|---|---|---|
| /hvac-health-insurance-florida | florida hvac company health insurance, hvac health insurance florida | Money page. Florida rules table, pain points, plan options, 6 regions with city links, FAQ + Service schema. Hero: hvac-condenser-unit-outdoor. |
| /hvac-turnover-cost-calculator | hvac technician turnover cost, cost to replace hvac technician | Linkable tool. Turnover cost vs. crew benefits, break-even, $/hr, $1 raise comparison, shareable link. WebApplication schema. Hero: hvac-mechanical-room. |
| /hvac-technician-job-description | hvac technician job description (template) | Job post builder (copy / .txt) + 6 role templates. WebApplication schema. Hero: hvac-techs-training-ac-unit. |
| /hvac-quote | hvac group health insurance quote | Upload photo/PDF/Excel/CSV or type ages; posts to the existing /api/census (lands in Business Leads + GHL like /census). Uses /vs-census-reader.js. |
| /blog/hvac-benefits-before-summer | when to set up employee health insurance, hvac hiring season | Month-by-month timeline. BlogPosting + FAQ schema. Hero: hvac-rooftop-technician-wide. |

New file: /vs-census-reader.js (browser census reader: OCR via Tesseract, PDF via pdf.js, Excel via SheetJS, all loaded from CDNs on demand).
New images: hvac-mechanical-room.webp/-900.jpg/-900.webp, hvac-condenser-unit-outdoor-900.webp, hvac-rooftop-technician-wide.webp/-900.webp.

## Updated pages
- HVAC sections (unique copy per city) added before the FAQ on: Miami, Fort Lauderdale, Tampa, Hialeah, Doral, Pembroke Pines, Hollywood small business pages.
- /health-insurance-for-hvac-companies: "HVAC owner toolkit" block + photo-upload option and Florida link in the top callout.
- /health-insurance-for-hvac-technicians: owner toolkit block.
- /blog/hvac-employee-benefits: links to job post builder and calculator.
- /blog/hvac-health-insurance-florida-texas: link to the Florida HVAC page (kept as the FL vs TX comparison to avoid cannibalizing).
- /group-health-insurance-by-industry: "HVAC companies in Florida" card.
- /florida-small-business-health-insurance: "HVAC and Trades" tag links to the Florida HVAC page.
- sitemap.xml (5 new URLs, lastmod on 13 updated), blog.html (new card), search-index.json, llms.txt.

## Sources used on the pages
BLS OEWS and OOH (HVAC mechanics and installers), Fla. Stat. 627.6699, Applause and FieldPro Max (turnover and replacement cost),
Simpro, ServiceTitan survey, ACHR News, EPA Section 608, HealthCare.gov SHOP participation, 29 CFR 2590.715-2708.

## To do after deploy
- Request indexing (Search Console) for the 5 new URLs, then `node indexnow.js`.
- Swap in fresh HVAC photos when available (the job builder hero reuses the FL/TX post photo).
