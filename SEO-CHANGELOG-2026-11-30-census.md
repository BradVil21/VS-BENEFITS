# SEO changelog: 2026-11-30, employee census page goes public

/census was a private, noindexed page. It is now an indexable landing page
targeting "employee census", "employee census for health insurance" and
"group health insurance census" (distinct from /small-business-health-quote,
which targets "small business health insurance quotes").

## census.html
- Site chrome added: top bar, main nav with dropdowns, full footer (copied from contact.html).
- robots meta: noindex,nofollow -> index,follow,max-image-preview:large.
- Canonical https://www.vshealthbenefits.com/census (also covers the prefilled
  ?b=&e=&p=&n=&c= links sent to employers, so those URLs consolidate to /census).
- New title, meta description, Open Graph and Twitter tags.
- JSON-LD: WebPage, BreadcrumbList, Service (free quote Offer), FAQPage (7 Qs).
- Keyword-led H1 + intro, visible breadcrumb.
- New content below the form: "What is an employee census", what we need / don't need,
  3-step how it works, 7-question FAQ (matches schema), internal links to 7 small-business pages.
- Security messaging: hero card, trust strip, secure-submission note above the button.
  Claims match privacy.html (HTTPS, never sold). No HIPAA or encryption-strength claims.
- Form fields, IDs and /api/census submit logic unchanged.

## Other files
- vercel.json: removed X-Robots-Tag noindex headers for /census and /census.html.
- robots.txt: comment no longer lists /census as private.
- sitemap.xml: added /census (lastmod 2026-11-30, priority 0.8).
- llms.txt: added /census entry under small business.
- small-business-health-quote.html: contextual link to /census in the "employee list" step.

## After deploy
- DONE 2026-11-30: GSC URL Inspection -> Request indexing for /census ("Indexing requested", priority crawl queue). IndexNow ping for /census accepted (200).
- Backup of previous page: .seo-work/census.before-2026-11-30-sitechrome.html

## Update: step-by-step form (same day)
- Form rebuilt as a 3-step card matching /quote: business ZIP -> "Who's on your team?"
  (employee list with "+ Add employee"; each employee opens an editor with gender,
  DOB or age, ZIP and "+ Add spouse" / "+ Add child") -> contact info + submit.
- Same advisor photo / "safe & secure" / Google rating trust lines as /quote.
- Personal links that include ?z= skip straight to the team step; ?emp=N pre-creates N employees to fill in.
- Payload sent to /api/census is unchanged.
- Backup: .seo-work/census.before-2026-11-30-wizard.html

## Update: phone validation + admin portal lead (same day)
- Phone must be a real, dialable US number (valid area code/exchange, no 555-555-5555,
  123-456-7890, 555-01xx etc). Checked on the page (auto-formats as typed) and again in
  api/census.js, which returns 400 invalid_phone.
- api/census.js now adds every census to the admin portal Business Leads board
  (vs_state/biz_leads) as a "New" (prospect) card with the census attached
  (shows in the card's "Employee census" panel), source "Website census form".
  If the company already has an open card (same GHL contact, email or company name),
  the census is attached to that card and a dated note is added instead of a duplicate.
- Backup: .seo-work/census-api.before-2026-11-30-bizlead.js

## New blog post: /blog/group-health-insurance-quote-employee-census (same day)
- "What Is an Employee Census? How to Get a Group Health Insurance Quote Without the Paperwork".
  Targets informational searches (what is an employee census, what info is needed for a group
  health quote, census for health insurance) and funnels to /census (5 CTAs incl. sidebar).
  /census keeps the transactional "employee census for a group health insurance quote" intent.
- Facts sourced: CMS market rating reforms + 42 USC 300gg (age 3:1, tobacco 1.5:1, family size,
  geography; no health/gender/industry rating), 45 CFR 147.102 (rating area = business address,
  3 oldest children under 21), federal default age curve, 45 CFR 147.104 (Nov 15-Dec 15 window),
  KFF 2025 EHBS ($9,325 single / $26,993 family; $9,211 / $26,054 at 10-199 workers).
- Schema: Article, BreadcrumbList, FAQPage (7 Qs, generated from the on-page FAQ).
- Added to blog.html (top card), sitemap.xml, llms.txt, search-index.json.
- Internal links in: /census ("What is an employee census? (guide)"), minimum-participation
  post CTAs now go to /census, Florida set-up guide links "employee census" to the post.
- Census page: removed "Licensed agent · NPN" from the trust strip (footer license line kept).
- After push: request indexing in GSC for the post; IndexNow ping.
