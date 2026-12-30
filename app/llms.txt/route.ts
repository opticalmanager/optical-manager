import {
  SITE_NAME,
  SITE_DESCRIPTION,
  CONTACT,
  PUBLIC_ROUTES,
  absoluteUrl,
} from "@/lib/seo/site";
import { ALL_FAQ } from "@/lib/seo/faq";
import { HOW_IT_WORKS } from "@/lib/seo/how-it-works";

export const revalidate = 86400;

/**
 * `/llms.txt` — the GEO/AEO index file (https://llmstxt.org).
 *
 * A single plain-text surface that answer engines can cite without parsing
 * the whole landing page. Every fact here is also stated on the site.
 */
export function GET() {
  const pages = PUBLIC_ROUTES.map(
    (route) => `- [${route.label}](${absoluteUrl(route.path)})`
  ).join("\n");

  const faq = ALL_FAQ.map(
    (item) => `### ${item.question}\n\n${item.answer}`
  ).join("\n\n");

  const steps = HOW_IT_WORKS.map(
    (step, index) => `${index + 1}. **${step.title}.** ${step.body}`
  ).join("\n");

  const body = `# ${SITE_NAME}

> ${SITE_DESCRIPTION}

## Key facts

- Product: ${SITE_NAME} — cloud software for optical stores, eye clinics and opticians.
- Market: India (GST billing, INR pricing).
- Pricing: ₹499 per store per month, or ₹4,999 per store per year.
- Two interfaces: an owner panel for all shops, and a shop panel for counter staff.
- Eva AI: answers questions from shop records, scans supplier bills and prepares a daily briefing; high-risk changes need owner approval.
- AI Growth Copilot: finds customers due to return and drafts WhatsApp messages the owner approves.
- Platform: installable progressive web app, works offline.
- Hardware: native thermal barcode printing for TSC and Zebra printers (81 × 12 mm labels).
- Contact: ${CONTACT.email} · ${CONTACT.phonePrimary} · ${CONTACT.addressLocality}, India.

## Pages

${pages}

## How it works

${steps}

## Frequently asked questions

${faq}
`;

  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=86400",
    },
  });
}
