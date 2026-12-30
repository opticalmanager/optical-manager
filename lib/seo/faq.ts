/**
 * Single source of truth for the FAQ.
 *
 * The visible accordion (`components/landing/FaqSection.tsx`), the `/faq` page,
 * the `FAQPage` JSON-LD nodes and `/llms.txt` are all generated from this
 * array — Google penalises schema whose content is not visible on the page.
 *
 * Every answer is derived from capabilities already claimed on the landing
 * page or shipped in code. Do not add a claim that cannot be backed.
 */
export type FaqCategory =
  | "product"
  | "eva"
  | "pricing"
  | "compliance"
  | "hardware"
  | "operations";

export type FaqItem = {
  question: string;
  answer: string;
  category: FaqCategory;
  /** Rendered on the landing page (the highest-intent questions). */
  onLanding?: boolean;
};

export const FAQ_CATEGORY_LABELS: Record<FaqCategory, string> = {
  product: "Product",
  eva: "Eva AI and promotions",
  pricing: "Pricing & trial",
  compliance: "Compliance & data",
  hardware: "Hardware & printing",
  operations: "Day-to-day operations",
};

export const ALL_FAQ: FaqItem[] = [
  {
    question: "What is Optical Manager?",
    answer:
      "Optical Manager is cloud software for optical stores, eye clinics and opticians in India. It combines GST-compliant billing and POS, frame and lens inventory, patient and prescription records, and WhatsApp receipts in one platform.",
    category: "product",
    onLanding: true,
  },
  {
    question: "What is Eva AI and what does it do?",
    answer:
      "Eva is the AI assistant in the Optical Manager owner panel. It answers questions about sales, stock, orders and dues from your own shop records, reads supplier bills from a photo or PDF, and prepares a daily briefing with late orders, low stock and pending dues.",
    category: "eva",
    onLanding: true,
  },
  {
    question: "Can Eva change my shop's data without asking me?",
    answer:
      "Changes to stock, prices, payments, transfers and order stages only go through after you approve them on a confirmation card. Small edits you ask for, such as a note or a customer's contact details, are saved straight away and shown to you. Eva cannot delete records.",
    category: "eva",
    onLanding: true,
  },
  {
    question: "How does Optical Manager help me get more repeat customers?",
    answer:
      "The AI Growth Copilot in the owner panel groups customers who have a reason to return, such as a yearly eye test that is due, unused store credit or no visit in six months. It drafts a WhatsApp message for each group, and you choose who receives it.",
    category: "eva",
    onLanding: true,
  },
  {
    question: "What is the difference between the owner panel and the shop panel?",
    answer:
      "The owner panel shows every shop together, with reports, staff access, Eva AI and promotions. The shop panel is for managers and counter staff in one shop, with billing, stock, purchases, customers and appointments.",
    category: "product",
    onLanding: true,
  },
  {
    question: "Can I bring my existing customers and stock into Optical Manager?",
    answer:
      "Yes. You can import customers, stock, purchases and old invoices from CSV files, and check the rows before they are saved.",
    category: "operations",
  },
  {
    question: "How much does Optical Manager cost?",
    answer:
      "Optical Manager costs ₹499 per store per month on the monthly plan, or ₹4,999 per store per year on the annual plan. Pricing is per store, so multi-store chains pay only for the stores they operate.",
    category: "pricing",
    onLanding: true,
  },
  {
    question: "Is Optical Manager GST compliant?",
    answer:
      "Yes. Billing supports Indian GST with multiple tax rates per invoice, so frames, lenses and services can each carry their own HSN and tax rate.",
    category: "compliance",
    onLanding: true,
  },
  {
    question: "Does it work without internet?",
    answer:
      "Yes. Optical Manager is an installable progressive web app with an offline session mode, so billing can continue when the connection drops and sync when it returns.",
    category: "product",
    onLanding: true,
  },
  {
    question: "Can I print barcode labels for frames?",
    answer:
      "Yes. The built-in thermal barcode engine prints 81 × 12 mm dumbbell labels natively for TSC and Zebra thermal printers.",
    category: "hardware",
  },
  {
    question: "Does it store optical prescriptions?",
    answer:
      "Yes. Patient records store right and left eye prescriptions with sphere, cylinder, axis and add values in dioptres, linked to every invoice.",
    category: "operations",
  },
  {
    question: "Can I send invoices to customers on WhatsApp?",
    answer:
      "Yes. Optical Manager sends receipts through the WhatsApp Cloud API directly from the billing screen.",
    category: "operations",
  },
  {
    question: "Can I manage more than one store?",
    answer:
      "Yes. Optical Manager is multi-tenant: an owner account can operate multiple stores with separate inventory, staff and reporting under one login.",
    category: "product",
  },
  {
    question: "Is there a free trial?",
    answer:
      "Yes. New stores get a 14-day trial. Request access from the website and the team activates it for you on WhatsApp.",
    category: "pricing",
  },
  {
    question: "Do I pay per store or per user?",
    answer:
      "Pricing is per store. A single-store shop pays for one store; a chain pays for each store it operates. Store managers and counter staff work inside the store they are assigned to.",
    category: "pricing",
  },
  {
    question: "Is my store's data isolated from other stores?",
    answer:
      "Yes. Optical Manager is multi-tenant: every record is scoped to your organisation, and a store manager only sees the branch they are assigned to. Owners can see every store in their organisation.",
    category: "compliance",
  },
  {
    question: "Which thermal printers are supported?",
    answer:
      "TSC and Zebra thermal printers are supported natively through the TSPL2 and ZPL2 command sets, with 81 × 12 mm D-Gum flap tags as the default preset. Standard A4 and A5 sheet printing is also available.",
    category: "hardware",
  },
];

/** The highest-intent questions rendered on the landing page. */
export const LANDING_FAQ: FaqItem[] = ALL_FAQ.filter((item) => item.onLanding);

/**
 * Questions that appear ONLY on `/faq`.
 *
 * Emitting the same `FAQPage` payload on two URLs is duplicate structured
 * data, so `/faq` marks up only the questions the landing page does not.
 */
export const FAQ_PAGE_ONLY: FaqItem[] = ALL_FAQ.filter((item) => !item.onLanding);
