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
- GSC: URL Inspection -> Request indexing for https://www.vshealthbenefits.com/census.
- Backup of previous page: .seo-work/census.before-2026-11-30-sitechrome.html

## Update: step-by-step form (same day)
- Form rebuilt as a 3-step card matching /quote: business ZIP -> "Who's on your team?"
  (employee list with "+ Add employee"; each employee opens an editor with gender,
  DOB or age, ZIP and "+ Add spouse" / "+ Add child") -> contact info + submit.
- Same advisor photo / "safe & secure" / Google rating trust lines as /quote.
- Personal links that include ?z= skip straight to the team step; ?emp=N pre-creates N employees to fill in.
- Payload sent to /api/census is unchanged.
- Backup: .seo-work/census.before-2026-11-30-wizard.html
