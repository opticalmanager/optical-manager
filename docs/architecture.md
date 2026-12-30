# System Architecture & Technical Design

**Optical Manager** is architected as a modern Next.js 16 App Router enterprise web application built on React 19, Supabase PostgreSQL, Drizzle ORM, and Supabase Auth.

---

## 🏗️ High-Level Architecture Diagram

```
┌───────────────────────────────────────────────────────────────────────────┐
│                               CLIENT LAYER                                │
│  React 19 Server & Client Components • TailwindCSS v4 • Recharts Telemetry │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │
                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                         NEXT.JS 16 APP ROUTER                             │
│   Server Actions (actions/) • Server Services (services/) • Proxy Auth    │
└───────────────────┬───────────────────────────────────┬───────────────────┘
                    │                                   │
                    ▼                                   ▼
┌───────────────────────────────────────┐ ┌─────────────────────────────────┐
│            SUPABASE AUTH              │ │       GMAIL SMTP SERVICE        │
│ SSR Cookie Sessions • JWT Tokens      │ │ Nodemailer • Rate Limiter       │
└───────────────────────────────────────┘ └─────────────────────────────────┘
                    │
                    ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                       DRIZZLE ORM / POSTGRESQL LAYER                      │
│     Type-Safe SQL Queries • Migrations • Supabase PgBouncer Connection    │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 🧩 Core Architectural Layers

### 1. App Router & Route Protection Layer (`proxy.ts`)
Routing and authentication handshakes are managed by Next.js 16 middleware (`proxy.ts`) using `@supabase/ssr`:

```ts
// Public routes bypassing session authentication (proxy.ts `publicRoutes`):
const publicRoutes = [
  "/", "/login", "/signup", "/offline", "/api/auth/callback",
  "/forgot-password", "/reset-password",
  "/privacy-policy", "/terms-of-service",
  "/pricing", "/faq", "/about", "/llms.txt",
  "/sw.js", "/manifest.webmanifest", "/manifest.json",
];

// Dynamic public pattern routes:
// - /share/invoice/[id]
// - /share/receipt/[id]
// - /share/order/[id]
// - /share/prescription/[id]
// - /book/[slug]
```

> **Hardcoded allowlist:** `publicRoutes` is a literal array, not a pattern match. Any new public route returns a 307 to `/login` unless it is added to this array in the same commit. The proxy `matcher` already excludes `sitemap.xml`, `robots.txt`, `manifest.*`, `sw.js` and static file extensions, so `app/sitemap.ts` and `app/robots.ts` need no allowlist entry. `/llms.txt` is **not** excluded by the matcher and therefore does require one. See [`docs/landing-seo-uiux-plan.md`](./landing-seo-uiux-plan.md) for the full SEO/GEO/AEO roadmap.

When a request arrives:
1. `proxy.ts` inspects the request cookies using `@supabase/ssr`.
2. If the user accesses protected dashboard routes (`/shop/*`, `/owner/*`) without a valid session cookie, they are redirected to `/login`.
3. If an authenticated user visits `/login` or `/signup`, they are redirected to their active workspace dashboard.

### 1.1 Public Marketing & SEO Layer (`lib/seo/`, `app/(marketing)/`)

The public marketing surface is a self-contained, server-rendered layer with no dependency on the authenticated app.

```
lib/seo/
  site.ts        SITE_URL, SITE_NAME, SITE_TITLE, SITE_DESCRIPTION, CONTACT,
                 SOCIAL_PROFILES, PUBLIC_ROUTES, CONTENT_LAST_MODIFIED, absoluteUrl()
  faq.ts         ALL_FAQ (categorised entries, incl. `eva`) → LANDING_FAQ + FAQ_PAGE_ONLY
  how-it-works.ts  HOW_IT_WORKS: the four steps shared by `/`, `/how-it-works`, HowTo JSON-LD, llms.txt
  nav.ts         NAV_LINKS (5) + FOOTER_LINKS
  pricing.ts     PRICING (monthly/annual) + PRICING_MATRIX
  schema.ts      Organization / WebSite / SoftwareApplication / Offer / FAQPage /
                 BreadcrumbList / Product / AboutPage / HowTo graph builders
  og-image.tsx   Shared 1200×630 ImageResponse renderer

components/seo/JsonLd.tsx        Native <script type="application/ld+json"> (escapes `<` → \u003c)
components/landing/FaqSection.tsx  Visible accordion, server component, zero JS
components/landing/FaqList.tsx     The one <details> accordion (/, /faq, /pricing)
components/landing/Navbar.tsx, Footer.tsx   One chrome for every public page
components/landing/PageBackdrop.tsx  Canvas net, section colours, pointer glow, Lenis wheel scrolling
components/landing/ui.tsx          Section, SectionHeading, button and card classes, accent and tone names
components/landing/Reveal.tsx      Reveal (enter once) + Stage (preview animations), DOM writes only
components/landing/landing.css     Keyframes; every element rests in its finished state
components/landing/useAutoAdvance.ts  Timed tabs: stop on click, pause on hover/focus, off under reduced motion

app/sitemap.ts                   Derived from PUBLIC_ROUTES, fixed lastmod
app/robots.ts                    Allows AI answer-engine agents, disallows private paths
app/opengraph-image.tsx          File-convention 1200×630 card (build-time static)
app/twitter-image.tsx            File-convention 1200×630 card (build-time static)
app/llms.txt/route.ts            GEO/AEO plain-text index (revalidate 86400)

app/(marketing)/layout.tsx       Shared Navbar + Footer for /how-it-works, /pricing, /faq, /about
app/(marketing)/how-it-works/page.tsx  Four animated steps; HowTo + BreadcrumbList
app/(marketing)/pricing/page.tsx Product + Offer + BreadcrumbList
app/(marketing)/faq/page.tsx     All questions by category; FAQPage for FAQ_PAGE_ONLY only
app/(marketing)/about/page.tsx   AboutPage + BreadcrumbList, factual only
```

**Invariants:**

- `lib/seo/site.ts` is the only place a URL is hardcoded. Every metadata block, sitemap entry, JSON-LD node and `llms.txt` line derives from it.
- `PUBLIC_ROUTES` drives both `app/sitemap.ts` and the `/llms.txt` page list, so a new marketing page is registered in exactly one place (plus the `proxy.ts` allowlist).
- No `Review`, `AggregateRating` or `LocalBusiness` markup is emitted — the previous testimonials were not verifiable third-party reviews (AGENTS.md rule 14).
- The same `FAQPage` payload is never emitted on two URLs: `/` marks up `LANDING_FAQ`, `/faq` marks up `FAQ_PAGE_ONLY`.
- `openGraph.images` / `twitter.images` are never declared in metadata — the file-based `opengraph-image.tsx` / `twitter-image.tsx` conventions outrank the metadata object in Next.js 16.
- `app/(marketing)/*` and `app/(legal)/*` ship zero `framer-motion`. On `/` the hero and the sliding tab markers (`EvaDemo`, `GrowthExplorer`, `WorkspaceExplorer`) use it; everything else animates with CSS from `landing.css`.
- `PageBackdrop` is mounted once in `app/page.tsx` and in the marketing and legal layouts. It owns the only animation loop and pointer listener. Lenis runs only with a mouse and never under reduced motion.
- Marketing previews use real field names and statuses with grey bars for values. They never show invented customers, amounts or results (AGENTS.md rule 14).
- Marketing copy must not claim automated promotion triggers or scheduled campaigns while `CampaignsTab`, `TemplatesTab` and `TriggersTab` render sample rows.

### 2. Service & Action Layer Architecture

The codebase cleanly separates mutation handling from data fetching:

- **Service Layer (`services/*.service.ts`)**: Server-only modules (`"use server"`) containing database queries using Drizzle ORM. Examples:
  - `auth.service.ts`: User session retrieval (`getCurrentUser`) and profile verification.
  - `dashboard.service.ts`: Multi-period KPI telemetry, exact live operational metrics (pending orders, pickup-ready, delayed deliveries, today's appointments), and unified cross-table operational activity aggregation (`getShopRecentActivities` across invoices, purchases, returns, stock movements, appointments, and WhatsApp dispatches).
  - `inventory.service.ts`: Low stock query logic and SKU CRUD.
  - `email.service.ts`: Nodemailer Gmail SMTP client with 3-tier rate limiting and AES-256 password encryption.
  - `email-trigger.service.ts`: Non-blocking fire-and-forget event trigger service for automated email dispatches.
  - `invoice.service.ts`: Sequential invoice generation (`generateInvoiceNumber`) using store-specific document series templates, financial year formats, numerical length-first sorting (`sql'length(invoice_number) DESC', invoice_number DESC`), active organization-scoped collision probing, and transaction-level retry protection against unique constraint collisions.
  - `customer.service.ts`: Profile aggregations, lifetime order values, clinical history grouping, store credit ledgers, sequential registration ID generation (`generateRegistrationId`) with numerical length sorting and proactive collision probing, and strictly bounded temporal visit calculations (`max(...) <= NOW()`) ensuring future order/prescription bookings never inflate customer visit history.
  - `customization.service.ts`: Organization-wide defaults and shop-level override configurations for the 8 core optical modules (Dashboard, Inventory, Sales & Orders, Invoices, Vendors & Purchases, Customers & Clinical, Appointments, Reports & Analytics) stored in JSONB settings.
  - `receipt.service.ts`: Sequential receipt (`generateReceiptNumber`) and order number generation (`generateOrderNumber`) supporting numerical length sorting, active collision probing, and synchronized invoice matching (`matchInvoice`).
  - `order.service.ts`: Order fulfillment telemetry, payment balancing, and customer order history.
- **Action Layer (`actions/*.actions.ts`)**: Next.js Server Actions invoked by client forms for data mutations. Executes validation (`zod`), concurrency retry loops (handling Postgres `23505` conflicts gracefully), and invalidates Next.js cache using `revalidatePath`. Example: `registerPatientAndInvoiceAction` and `updateShopDocumentSeriesAction`.
- **Utility Layer (`utils/document-series.ts`)**: Pure TypeScript helper routines for formatting document numbers, calculating Indian financial years (`getIndianFinancialYear`), and extracting trailing serial integers (`extractTrailingSerial`).

### 3. Database Connection & Dynamic Pooling (`lib/drizzle.ts`)
Database interactions use Drizzle ORM over a pooled PostgreSQL connection managed by Supabase Supavisor / PgBouncer:

```ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";

const connectionString = process.env.DATABASE_URL!;

declare global {
  var __postgresClient: postgres.Sql | undefined;
}

// Configurable connection ceiling: defaults to 4 in production (serverless safety) and 8 in development
const maxConnections = process.env.DB_MAX_CONNECTIONS
  ? parseInt(process.env.DB_MAX_CONNECTIONS, 10)
  : process.env.NODE_ENV === "production"
    ? 4
    : 8;

const client =
  globalThis.__postgresClient ||
  postgres(connectionString, {
    prepare: false, // Required for Supabase pgbouncer in transaction mode
    max: maxConnections, // Optimized for serverless concurrency without exhausting Supavisor pooler
    idle_timeout: 20,
    connect_timeout: 10,
  });

if (process.env.NODE_ENV !== "production") {
  globalThis.__postgresClient = client;
}

export const db = drizzle(client, { schema });
```
- `prepare: false` is required for Supavisor transaction pooling mode (`port 6543`).
- **Dynamic Connection Ceiling**: Automatically throttles connection acquisition to `max: 4` per worker in production, guaranteeing that up to 40 concurrent AWS Amplify serverless workers can execute concurrently without ever exceeding Supavisor's 200 client connection lobby. Supports instant runtime tuning via `DB_MAX_CONNECTIONS`.
- `globalThis.__postgresClient` singleton prevents connection leaks across Next.js Hot Module Replacement (HMR) reloads, eliminating `(EMAXCONN) max client connections reached` errors.
- `DIRECT_DATABASE_URL` (`port 5432`) is used for schema migrations via `drizzle-kit`.

### 3.1 POS Line Item Ledger & Tax Computation Architecture (`NewInvoiceForm.tsx`)
The POS billing engine features an 11-column high-density ERP ledger grid designed for multi-device responsiveness and seamless tax compliance:
- **Inline Predictive Patient Intake & 0ms Local Hydration (`NewInvoiceForm.tsx`)**: Replaced the separate modal dialog and button with debounced autocomplete dropdowns on Full Name ($\ge 2$ characters) and Mobile Number ($\ge 3$ digits). Queries online `/api/search` and offline Dexie.js databank in parallel, instantly auto-populating patient personal details, store credit, and past clinical prescriptions upon selection, with a quick `Patient Linked` pill badge and unlink option.
- **State-Aware Automated GST Engine & Deterministic 37-State GSTIN Auto-Detection (`utils/gstin.ts`)**: Dynamically calculates whether an order is Intra-State (CGST + SGST) or Inter-State (IGST) by comparing the customer's state against the store's state. When entering a 15-character GSTIN on Patient Registration (`PatientRegistrationForm.tsx`), Quick Invoice Patient (`NewInvoiceForm.tsx`), Vendor Creation (`PurchaseVendorCombobox.tsx`), Purchase Management (`PurchaseAddForm.tsx`, `PurchaseDetailClient.tsx`), or Store Settings (`SettingsPageClient.tsx`, `OwnerSettingsClient.tsx`), the system extracts digits 1-2 and automatically detects and pre-fills the official Indian State / Union Territory (all 37 official codes: 01 to 38, plus legacy codes 25 and 28, and special territories 97 and 99) in 0ms with zero API cost. An instant pulse badge (`State: Maharashtra (27)`) provides immediate visual confirmation, and vendor state vs store state matching automatically selects Intra-State (`SGST_CGST`) vs Inter-State (`IGST`) taxation.
- **Bi-Directional Dual-Editable Tax Ledger**: CGST, SGST, and IGST fields are completely editable per row item. Both the calculated Rupee amount (`amount`) and rate (`percent`) feature bi-directional reactivity (changing percent recalculates amount, and changing amount recalculates percent). No currency glyphs (`₹`) appear inside input fields, preventing visual clutter and typing obstructions.
- **Separation of Item Code & Description**: The Product Search column cleanly displays the search input and exclusively the active item code badge (Barcode, Product Code, or SKU). Product name, brand, model, and clinical specifications are formatted into the Item Description column with `title` hover tooltips to avoid text clipping.
- **Bi-Directional Discount & Price Engine**: Computes row totals reactively from `unitPrice`, `quantity`, `discountPercent`, `discountAmount`, `cgstPercent`, `sgstPercent`, and `igstPercent`. Discount percentage is strictly clamped between 0% and 100%, and discount amount cannot exceed line subtotal.
- **Bi-Directional Total Price Entry & Reverse Tax Back-Calculation**: The Row Total column (`Column 11`) is an interactive, directly editable decimal input. Entering a total price directly (e.g. ₹1,000 all-inclusive retail price) automatically back-calculates the taxable base price (`unitPrice` / `taxableSubtotal`) and breaks down statutory GST amounts (`cgstAmount`, `sgstAmount`, `igstAmount`) based on the selected category's GST rate and intra-state/inter-state rules with 0-paisa rounding precision (`taxableSubtotal + taxes === rowTotal`). If the category is switched after entering the total price, the total price is preserved while base price and GST amounts re-adjust automatically. Entering unit price directly preserves traditional forward calculation.
- **Strict Input Constraints & Multi-Device Responsiveness**: Numerical enforcement via `inputMode="numeric"` / `inputMode="decimal"` and clean integer/decimal parsing. The table wrapper enforces `min-w-[1280px]` with horizontal scrolling, guaranteeing that no columns or input texts become clipped on smaller viewports.

### 3.2 Negative Inventory (Backordering) & Stock Movement Architecture
Optical retail counters frequently book customer orders for frames or ophthalmic lenses that are physically present in clinic trays or en route from optical labs before the purchase inward receipt is formally registered. Optical Manager implements an industry-standard 3-tier backordering cascade:

1. **3-Tier Cascade Permission Engine (`services/inventory.service.ts` -> `resolveNegativeStockPermission`)**:
   - **Tier 1 (Item Override)**: `inventory.allowNegativeStock` (`null`: inherit from category, `true`: always allow, `false`: disallow). Configurable in all product edit and creation forms.
   - **Tier 2 (Category Default)**: `product_categories.allowNegativeStock` (default `true` for all categories). Configurable per category in Category GST & HSN Master (`CategoryGstRatesSettings.tsx`) and Add Category modal.
   - **Tier 3 (Organization Customization)**: Global store-wide fallback configured under `/owner/settings/customization?tab=inventory` (`allow_negative_stock` toggle).
2. **Atomic Uncapped Stock Decrements**:
   - Replaced restrictive `GREATEST(0, ...)` clamping in `decrementInventoryStock` with atomic SQL `quantity - qty`, enabling inventory counts to transition into negative numbers (`0 - 1 = -1`) without data loss or blocking.
3. **Audit Trail & Stock Ledger (`stock_movements`)**:
   - Every stock movement records exact `balanceAfter`. When `balanceAfter < 0`, movements are automatically annotated with `(Backordered / Negative Stock)` for audit visibility.
4. **Billing UI & POS Backorder Badging (`NewInvoiceForm.tsx`)**:
   - When adding an item with `stock <= 0` or exceeding available stock: if permitted by the 3-tier cascade, the billing form issues a non-blocking amber warning toast and displays an amber pill badge `⚠️ Backorder (X on hand)`. Submission is permitted without interruption. If disallowed, strict hard blocking is enforced.
5. **Real-Time Inventory Dashboard & Filtering (`InventoryDashboardClient.tsx`)**:
   - Identifies negative inventory units (`quantity < 0`), renders high-density purple pill badges (`BACKORDERED (-X Units)`), and provides a 1-click `Backordered` KPI counter and filter state alongside Low Stock and Out of Stock.

### 3.3 Category Master & Commercial Defaults Architecture (`CategoryGstRatesSettings.tsx`)
Store managers and owners configure standardized optical taxonomy rules via the Category Master:
1. **Curated Commercial & Inventory Attributes**:
   - **Unified Category Name**: Eliminates redundant "Print Name" inputs by synchronizing display and invoice printing names 1-to-1.
   - **Track as Stockable (`isStockable`)**: Classifies category items as physical inventory (e.g. Frames, Contact Lenses) versus services or non-stock lab charges (e.g. Fitting Charges, Consultation, Frame Repairs).
   - **Default Commercial Discounts**: Pre-populates category-specific selling discounts (`defaultSaleDiscount`) and purchase inward discounts (`defaultPurchaseDiscount`).
   - **Smart 50/50 GST Tax Split**: Single-click tax presets (`0% Exempt`, `5%`, `12%`, `18%`, `28%`) automatically divide into statutory CGST and SGST rates with instant re-calculation.
2. **Retroactive Product Synchronization**:
   - When modifying category tax rates, HSN codes, or discounts, users can toggle `applyToExistingProducts`, triggering transactional propagation across all active items cataloged under that category code.
3. **High-Density, Zero-Scroll Ergonomics**:
   - **Zero Vertical Scroll Modal (`max-w-xl`)**: Proportional 2-column layout fits all required inputs comfortably within ~420px height on standard laptop viewports without scrolling.
   - **Zero Horizontal Scroll Table**: Streamlined into 7 high-density columns with combined Name/Code badges, removing redundant CGST, SGST, and Tax Slab columns so the table naturally fits within standard screen containers without horizontal scrollbars.

### 3.4 On-Demand Custom Product Ingestion Architecture (`services/inventory.service.ts` -> `ingestCustomProductToInventory`)
When billing products on new invoices (`/shop/invoices/new` and offline invoice sync) that do not already exist in the inventory catalog (`inventoryId: null`):
1. **Intelligent Deduplication**: Checks within the shop for any existing inventory item matching the exact trimmed description and category (or custom barcode/code). If found, reuses the item and decrements its stock quantity.
2. **Auto-Catalog Provisioning**: If not found, generates a collision-free unique product code (`CUST-XXXXXXXX-XXX`), inserts a new product record in `inventory` with initial stock equal to `-quantitySold` (e.g. `-1` or `-2`), and sets `allowNegativeStock = true`.
3. **Immutable Audit Movement Ledger**: Inserts a `SOLD` movement into `stock_movements` with `quantityChange: -quantity`, `balanceAfter: -quantity`, reference to the sale invoice, customer name, and user ID.
4. **Relational Integrity**: Links `invoice_items.inventoryId` directly to the newly provisioned/updated inventory item, eliminating orphaned non-inventory line items and maintaining 100% catalog integrity across sales reports, order forms, and inventory valuations.

### 3.5 POS Category Normalization & 2-Tier GST Rate Hierarchy (`NewInvoiceForm.tsx`)
During invoice creation (`/shop/invoices/new`), line items adhere to an enterprise-grade taxonomy and tax calculation hierarchy:
1. **Dynamic Category Default Rates**:
   - Initial blank rows and added rows dynamically pull active tax rates from Category Master settings for the default category ("Frames" or organization-configured default) rather than relying on hardcoded percentages.
   - Synchronizes seamlessly whenever store categories finish loading from local IndexedDB or remote server.
2. **Canonical Category Code-to-Name Normalization**:
   - Database catalog records store category codes (`FRAME`, `LENS`, `CONTACT_LENS`, `ACCESSORY`, `SUNGLASSES`, `SOLUTION`) while user interfaces display localized names (`Frames`, `Lenses`, `Contact Lenses`, `Accessories`, `Sunglasses`).
   - The canonical category resolver normalizes uppercase codes, singulars, and plurals to the matching category's display name, guaranteeing that selecting any product via autocomplete search or barcode scanning immediately and accurately selects its category in the table dropdown.
3. **2-Tier GST Rate Inheritance Hierarchy**:
   - **Tier 1 (Product-Level Specific GST)**: When an item is selected from inventory, the billing engine inspects `product.cgstPercent`, `product.sgstPercent`, and `product.igstPercent`. If the item has explicitly configured non-zero GST rates, those item-specific rates take precedence.
   - **Tier 2 (Category-Level Fallback GST)**: If the item does not have specific GST rates defined (or set to 0.00), the billing engine falls back to the configured rates of that product's category in the store's Category Master.
   - **Statutory Distribution**: For intra-state transactions, total tax is divided equally into CGST and SGST (`igstPercent = 0`). For inter-state transactions, the total tax applies entirely to IGST (`cgstPercent = 0`, `sgstPercent = 0`).

### 4. PWA & Offline-First Storage Architecture (`lib/offline/`)

Optical Manager implements an enterprise-grade client-side offline layer allowing POS checkout, patient onboarding, appointment scheduling, dues settlement, and full shop operations to survive network drops without interruption:

- **Dexie.js IndexedDB Databank (`lib/offline/db.ts`) (Schema Version 5)**:
  - `cached_customers`: Mirrored patient records scoped to active `shopId` or entire `organizationId` with compound multi-index query support.
  - `cached_inventory`: Mirrored active inventory items with instant SKU, brand, and name lookup.
  - `cached_appointments`: Mirrored scheduled and walk-in appointment records.
  - `cached_orders`: Mirrored store orders, billing statuses, and fulfillment tracking records.
  - `cached_invoices`: Mirrored clinical invoices for offline viewing, printing, and PDF downloading.
  - `cached_returns`: Mirrored return authorizations, refund records, and credit ledger.
  - `cached_shop_profile`: Mirrored store metadata, address, contact numbers, GSTIN, and WhatsApp notification templates (stores all branches for `OWNER`).
  - `cached_organization`: Mirrored organizational configuration, multi-branch listings with rich outlet settings, appointment booking config, subscription status, and currency settings.
  - `offline_invoices_queue`: Queue storing offline transactions with status `PENDING`, `SYNCING`, `SYNCED`, `FAILED`.
  - `offline_mutations_queue`: Queue storing offline entity mutations (`PATIENT_CREATE`, `PATIENT_UPDATE`, `APPOINTMENT_CREATE`, `APPOINTMENT_STATUS`, `ORDER_STATUS_UPDATE`, `ORDER_PAYMENT_RECORD`, `ORDER_SETTLE_DUES`, `INVENTORY_CREATE`, `INVENTORY_UPDATE`, `STOCK_ADJUST`, `PRESCRIPTION_CREATE`, `RETURN_CREATE`) with optimistic local updates.
  - `sync_metadata`: Tracks cache warming timestamps, sequence counters, and active tenant IDs.
- **Offline Mutation Queue (`lib/offline/mutation-queue.ts`)**:
  - Automatically captures patient registration/updates, prescriptions, appointment booking, stock item creation, stock adjustments, order status updates, partial payments, dues settlements, and sales returns in IndexedDB when offline.
  - Synchronizes to `POST /api/sync/offline-mutations` prior to invoice sync so newly created customers, appointments, inventory items, and order updates exist before dependent invoices are committed. Reconciles local temporary IDs with server-assigned UUIDs and official sequential SKUs upon sync.
- **Data Isolation Guard (`ensureShopDataIsolation`)**: Automatically purges client cache if a different shop or user logs into the device for `SHOP_MANAGER` role. For `OWNER` users with multi-branch networks, cross-shop data is preserved across all branches.
- **Service Worker (`public/sw.js`) (v12) & Native Web Manifest (`app/manifest.ts`)**:
  - **Cross-Origin Security & WAN Isolation**: Restricts interception strictly to same-origin requests (`url.origin === self.location.origin`), preventing synthetic response poisoning on external probes (e.g. `gstatic.com` network ping, Supabase API).
  - **Fast Network-Race Engine (800ms - 2,500ms Timeout)**: Navigations and React Server Component (`_rsc`) requests race against adaptive network timeouts. If network is slow or dropping, worker serves the cached page shell immediately in 0ms without hanging the browser.
  - **Cache-First Static Asset Delivery**: Immutable hashed chunks (`/_next/static/*`) serve instantly in 0ms from Cache Storage.
  - **Zero-Crash Offline App Router Transitions**: Dynamic Next.js flight requests (`_rsc`) are served from cached flight streams using `ignoreSearch: true`. If uncached, the worker responds with a `307 Temporary Redirect` (`x-nextjs-redirect`) back to the clean pathname, triggering Next.js to render the cached HTML document shell smoothly without throwing 504 errors or halting navigation.
  - **Comprehensive Route Precaching (`lib/offline/cache-warmer.ts`)**: Automatically pre-caches HTML shells and RSC flight payloads for both Shop (`/shop/dashboard`, `/shop/orders`, `/shop/customers`, `/shop/inventory`, `/shop/appointments`, `/shop/returns`, `/shop/invoices`, `/shop/invoices/new`, `/shop/patients/new`, `/shop/returns/new`, `/shop/inventory/add`) and Owner routes (`/owner`, `/owner/shops`, `/owner/reports`, `/owner/analytics`, `/owner/promotions`, `/owner/settings`, `/owner/settings/appointments`, `/owner/settings/email`, `/owner/shop-managers`, `/owner/support`).
  - **Module-Specific Offline Navigation Fallbacks**: Offline navigations fall back cleanly to module section hubs (e.g. `/shop/customers/*` -> `/shop/customers`, `/shop/invoices/*` -> `/shop/invoices`, `/shop/orders/*` -> `/shop/orders`) rather than hijacking the user back to the dashboard.
  - Handles background sync (`sync-offline-invoices`) events.
- **Strict Online/Offline Execution Separation & Real-Time Topbar Status**:
  - **Online Mode**: Server components execute natural database queries directly with fast-fail 500ms–1,000ms timeout races (`Promise.race`), falling back gracefully to empty defaults if DB is unreachable.
  - **Offline Mode**: Client components (`InventoryDashboardClient`, `CustomerRecordsClient`, `AppointmentsWorkspaceClient`, `OrdersTableClient`, `OwnerShopsClient`, `OwnerSettingsClient`) strictly activate and render from local IndexedDB databanks, auto-updating on `offline-databank-updated` window events.
  - **Accurate Online/Offline State Verification**: `OfflineProvider` runs lightweight HEAD probe against `/api/offline/ping?db=1` (with a 4,000ms timeout race and single cold-start retry) on `online` and `focus` events, eliminating false-positive "Online" status when Wi-Fi is connected but WAN internet is absent.
  - **Real-Time Topbar Controls (`SyncStatusControls`)**: Rendered next to the primary action buttons in both Shop Manager (`topbar.tsx`) and Owner (`OwnerHeader.tsx`) headers:
    - **Online / Offline Pill**: Green badge with pulsing dot when online; amber badge when offline.
    - **Syncing... / Synced Indicator**: Green badge showing `Syncing...` with animated spinner during databank sync, transitioning to `Synced` with checkmark once synchronized (with one-click manual re-sync).
    - **Pending Records Badge**: Displays count of uncommitted offline invoices and mutations with one-click push to cloud.
- **Offline Invoices & Receipts Viewing**:
  - Offline invoice detail viewer (`/shop/invoices/offline/[id]`) and fallback handler in `/shop/invoices/[id]` dynamically load invoices from `offlineDB.cached_invoices` or `offlineDB.offline_invoices_queue` with 0ms latency. Allows full viewing, printing, and offline PDF generation (`window.print()`).
- **Universal WhatsApp Utility Routing & Optical Manager Tool Integration**:
  - **3-Way Dispatch Routing (`utils/whatsapp-parser.ts` -> `sendUniversalWhatsAppMessage`)**: Checks active store configuration (`whatsappDispatchMode`: `desktop_assistant` | `whatsapp_web` | `official_api`) across all UI triggers (`OrdersWhatsAppAction` on Orders table, `DocumentActionBar` on document viewers, `QuickEditModal`, order status transitions, dues settlements, and payment updates).
  - **Online-First Setting Resolution & Write-Through Caching**: `getShopSettingsAction(requestedShopId)` dynamically authorizes and retrieves the live branch profile for both `SHOP_MANAGER` and `OWNER` sessions. Updating settings in `SettingsPageClient` immediately writes through to local IndexedDB `cached_shop_profile` and broadcasts `offline-databank-updated`, ensuring zero cache lag across the dashboard and immediate activation of the selected WhatsApp dispatch mode.
  - **Optical Manager Desktop Assistant (`desktop_assistant`)**: 1-click background dispatch engine. Enqueues messages to `whatsapp_dispatch_queue` via `dispatchWhatsAppMessageAction`, which the local counter Electron/Baileys assistant picks up in real-time over Supabase WebSocket + 8s polling and silently dispatches to customer WhatsApp without leaving the POS or Orders screen. If the assistant is offline at the moment of dispatch, messages are safely queued in `whatsapp_dispatch_queue` and sent automatically on reconnect.
  - **Accurate 3-State Connection Health Architecture**: Evaluates heartbeats within a 45-second threshold and confirms active socket authentication (`metadata.isWaConnected`):
    - 🟢 `CONNECTED_READY`: Desktop app running (< 45s heartbeat) AND WhatsApp socket actively authenticated with verified phone number.
    - 🟡 `APP_ONLINE_WA_DISCONNECTED`: Desktop assistant process open, but awaiting mobile WhatsApp QR code scan.
    - ⚪ `OFFLINE`: Desktop app not running or disconnected.
  - **Bi-Directional State Synchronization & Remote Disconnect**: Synchronizes live connection status to both `whatsapp_dispatch_queue` and `whatsapp_configs`. Clicking "Disconnect" on the web app issues an atomic `CMD_DISCONNECT` command via Supabase Realtime, immediately triggering `baileysEngine.logout()` and resetting the assistant to QR scan mode.
  - **Anti-Flapping & Signal Integrity Engine**: Clean socket teardown with WebSocket termination to prevent duplicate session collisions (`440 Connection Replaced`), standardized `Browsers.windows("Desktop")` identity, serialized credential persistence queue (`saveCredsQueue`) preventing file corruption, passive keep-alive (eliminating invasive presence ping conflicts with mobile devices), fault-tolerant `onWhatsApp` checks with normalized JID fallback, and 10s timeout protection on media downloads.
  - **WhatsApp Web Fallback (`whatsapp_web`)**: Direct browser/app launcher with pre-filled variables via `openWhatsAppChat`.
  - **Official Cloud API (`official_api` / WABA Engine)**: Enterprise Meta WhatsApp Cloud API and Zernio gateway integration. Specifically dedicated to Owner Promotions, automated event triggers, and mass broadcasts (`/owner/promotions`, `/owner/promotions/waba`) with zero phone number ban risk and optional mobile coexistence mode.
  - **Resilient Document Resolvers**: `getInvoiceById`, `getReceiptById`, and public share routes support both database UUIDs and human-readable identifiers (`INV-1-2026-0001`, `PPS-1-2026-0001`) with strict null-safety for walk-in transactions.

---

## 🔒 Multi-Tenant Security & Isolation Model

Data isolation is guaranteed at the database service layer by embedding mandatory `organizationId` and `shopId` scoping parameters into all Drizzle query conditions:

```ts
// Multi-Tenant Query Isolation Example
export async function getShopInvoices(shopId: string, organizationId: string) {
  return db
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      total: invoices.total,
      status: invoices.status,
      customerName: customers.fullName,
    })
    .from(invoices)
    .leftJoin(customers, eq(invoices.customerId, customers.id))
    .where(
      and(
        eq(invoices.shopId, shopId),
        eq(invoices.organizationId, organizationId)
      )
    )
    .orderBy(desc(invoices.createdAt));
}
```

---

## 🛡️ Role-Based Access Control (RBAC) & Module Permission Architecture

Optical Manager implements strict, multi-tiered authorization spanning navigation UI, direct URL navigation, Server Components, and Server Actions.

### 1. Permission Matrix & Granular Modules
User profiles store custom module access within the `permissions` JSONB column:
- `inventory`: Frame catalog, lens stock, inventory adjustments, and SKU management.
- `sales`: Invoice POS creation, orders table, invoice viewing, and payment settlements.
- `customers`: Customer directory, clinical history, prescription cards, and patient onboarding.
- `appointments`: Consultation booking, clinical queue, and appointment schedules.
- `purchases`: Purchase bills, vendor directory, supplier purchase orders.
- `returns`: Customer returns, credit notes, item restocks.
- `reports`: Financial reports, GST tax breakdowns, and cash summaries.
- `analytics`: Multi-period KPI analytics, revenue trajectories, lens category distribution.
- `settings`: Store compliance, invoice headers/footers, banking details, and WhatsApp utility settings.
- `support`: Helpdesk tickets and live customer assistance.

### 2. Centralized Permission Helpers (`utils/permissions.ts`)
- `hasModulePermission(user, moduleKey)`: Automatically grants full access to `OWNER` and `SUPER_ADMIN` roles. For `SHOP_MANAGER` and other staff roles, validates against `user.permissions[moduleKey]`. Sensitive modules (`settings`, `edit_orders`, `delete_orders`) strictly default to `false` unless explicitly granted.
- `canAccessRoute(user, pathname)`: Resolves any shop route path to its respective module key and validates access.

### 3. Server Component Route Guards (`AccessDenied.tsx`)
Every module page under `app/(dashboard)/shop/*` executes a server-side permission check. If unauthorized:
- Renders the high-density, branded `<AccessDenied />` component.
- Displays an active role indicator badge, clear permission notice, and intuitive "Return to Dashboard" / "Go Back" recovery buttons.
- Prevents leaking confidential business data, inventory metrics, or financial revenue reports.

### 4. Server Action Safeguards (`actions/*.actions.ts`)
Mutating Server Actions (e.g. `updateShopProfileAction`, `updateShopSettingsConfigAction`) enforce `hasModulePermission(user, "moduleKey")` on execution, rejecting unauthorized client mutations even if invoked directly.

### 5. Shorthand Route Normalizer (`proxy.ts`)
The proxy middleware intercepts top-level shorthand URLs (such as `/setting`, `/settings`, `/inventory`, `/orders`, `/reports`) and normalizes them to their canonical protected paths (e.g. `/shop/settings` or `/owner/settings`), guaranteeing they pass through server authorization checks.

---

## ⚡ Super Admin Platform Control Plane & Theme Isolation Architecture

The Super Admin Control Plane (`/admin`) is designed as an isolated multi-tenant management cockpit for platform operators:

1. **Strict Data-Theme Isolation (`[data-admin-theme="dark"]`)**:
   - The admin shell (`app/(admin)/admin/layout.tsx`) binds `data-admin-theme="dark"`.
   - Scoped global rules in `app/globals.css` override default light-mode table and card rules (`table`, `thead`, `thead th`, `tbody`, `tbody tr`, `.card`), preventing light-mode POS CSS leaks and enforcing consistent `#0b0f17` (obsidian canvas), `#111827` (elevated panels), `#0F172A` (table headers), and `#1E293B` (grid borders).

2. **Executive Multi-Tier Navigation (`AdminSidebar.tsx`)**:
   - Organized into 5 operational tiers:
     - `PLATFORM CONTROL`: Platform Overview (`/admin`), Renewals & Churn Radar (`/admin?view=renewals`) with live badge
     - `TENANT MANAGEMENT`: Tenant Store Chains (`/admin/organizations`), Subscriptions & Billing (`/admin/organizations?tab=subscriptions`), Add-on Quotas & APIs (`/admin/organizations?tab=addons`)
     - `GROWTH & PIPELINE`: Demo Requests CRM (`/admin/leads`) with dynamic live pending leads badge
     - `ADMIN CONTROLS`: Global Command Palette trigger (`Ctrl+K`), Platform Announcement Broadcast modal, and 1-click Telemetry CSV exporter
     - `STORE SHORTCUTS`: Direct links into POS Billing (`/shop/dashboard`) and Owner Hub (`/owner`)
   - Bottom Super Admin profile badge with user initials, active email, and 1-click logout.

3. **High-Density Interactive Telemetry & Churn Radar (`AdminDashboardClient.tsx`)**:
   - High-density KPI cards (`p-3.5` to `p-4`) displaying Estimated MRR & ARR, Active Outlets & Chains, Renewals Radar (expiring in $\le 14$ days), and Platform GMV with active selection states (`border-2 border-blue-500 scale-[1.01] bg-[#162238]`).
   - Operational Velocity Bar tracking Invoices Today, Prescriptions Logged, WhatsApp Dispatches, and GSTIN Add-on Costs.
   - Dedicated Expiring Subscriptions Radar section with 1-click WhatsApp renewal messaging (`wa.me/+91...`) and quick extension chips.
   - Platform Activity Pulse: Live real-time audit feed streaming database events (store onboardings, demo leads, add-on queries).
   - Tenant Chains Data Ledger with instant search and status tabs (`ALL`, `ACTIVE`, `TRIAL`, `EXPIRING SOON`, `SUSPENDED`).

4. **Tenant Chains & Subscriptions Management (`AdminOrganizationsClient.tsx`)**:
   - Dual-tab workflow (`Tenant Chains` vs `Subscriptions & Billing`).
   - Quick renewal duration chips (`+1 Mo`, `+3 Mo`, `+6 Mo`, `+1 Yr`, `+2 Yrs`) calculating exact ISO extension dates.
   - 2-Step interactive tenant onboarding modal with automatic slug creation, password hashing, and default store provisioning.

5. **Demo Requests & Lead Conversion CRM (`AdminLeadsClient.tsx`)**:
   - Status pipeline tabs (`All`, `Pending`, `Contacted`, `Demo Scheduled`, `Approved`).
   - 1-click WhatsApp launcher for verified demo outreach.
   - 1-click Lead-to-Store approval modal prefilling organization and owner records.

---

## 📁 Complete Directory Structure

```
optical-manager/
├── actions/                  # Next.js Server Actions (auth, inventory, invoice, etc.)
├── app/                      # Next.js App Router routes & API endpoints
│   ├── (admin)/              # Super Admin control panel (/admin, /admin/leads, /admin/organizations/[id])
│   ├── (auth)/               # Auth routes (/login, /signup, /forgot-password)
│   ├── (dashboard)/          # Dashboard routes (/shop/*, /owner/*)
│   ├── (legal)/              # Legal pages (/privacy-policy, /terms-of-service)
│   ├── api/                  # REST endpoints (/api/orders/export, /api/offline/*, /api/sync/*)
│   ├── book/[slug]/          # Public appointment booking page
│   └── share/invoice/[id]/   # Public digital invoice viewer
├── components/               # UI components & client views
│   ├── admin/                # Super Admin Client components (Dashboard, Leads, Organizations, Detail)
│   ├── layout/               # Sidebar, Topbar, Layout Client wrappers, SyncStatusControls
│   ├── providers/            # OfflineProvider, ServiceWorkerRegistrar
│   ├── shop/                 # Analytics, Inventory, Invoices, Support Client components
│   └── ui/                   # Primitive design system components (buttons, badges)
├── db/                       # Drizzle ORM database setup
│   └── schema/               # 20 Relational schema table definitions (including demo_requests)
├── docs/                     # Comprehensive system documentation
├── lib/                      # Drizzle instance, Supabase client, offline Dexie DB, utility helpers
│   └── offline/              # db.ts (Dexie v4 schema), cache-warmer.ts, invoice-queue.ts, mutation-queue.ts, search.ts
├── proxy.ts                  # Route protection middleware logic & subdomain routing
├── services/                 # Core business services & Drizzle queries (admin, auth, inventory, etc.)
└── types/                    # TypeScript type interfaces
```

---

## 8. ⚡ Offline Databank & Desktop PWA Architecture

Optical Manager features an offline-first architecture designed for uninterrupted clinical POS billing, inventory lookups, and customer search during internet outages.

### Core Components:
1. **Dual-Role Service Worker (`public/sw.js` - v20 - Smart White Brand Assets & Fail-Safe Offline Engine)**:
   - **Static Shell Precaching & Brand Assets**: On install, the Service Worker strictly precaches only immutable static shell assets (`/`, `/manifest.webmanifest`, `/favicon.ico`, `/favicon-32x32.png`, `/favicon-16x16.png`, `/apple-touch-icon.png`, PWA app icons, and `/logo.svg`). The primary SVG logo assets (`public/logo.svg`, `public/optical-manager logo.svg`) incorporate a smart circular white background backdrop (`viewBox="0 0 475 475"` with `<circle cx="237.5" cy="237.5" r="198" fill="#FFFFFF" />`) strictly inside the circular emblem area while keeping the surrounding canvas 100% transparent, ensuring vivid contrast and readability across dark browser tabs, dark taskbars, and dark footers without any enclosing box. Original transparent assets are safely preserved in `public/logo-transparent.svg` and `public/optical-manager logo-transparent.svg`. The default stock Next.js starter favicon (`app/favicon.ico`) is replaced with an authentic multi-resolution Optical Manager ICO (16x16, 32x32, 48x48) and mirrored at `public/favicon.ico`, permanently eliminating the stock Next.js triangle logo from browser title bars.
   - **Dynamic Runtime Caching & Fail-Safe Navigation Passthrough**: When online, page navigations and RSC requests pass through directly to the live server for all HTTP status codes (200, 301, 302, 304, 307, 308, 401, 404), ensuring auth redirects (`proxy.ts`) and headers function unimpeded. Caching is guarded with `.catch()` to prevent `TypeError: Redirected response cannot be stored`, and all `event.respondWith` execution is protected by top-level fallback handlers that guarantee the fetch promise NEVER rejects (completely preventing `ERR_FAILED` crashes).
   - **Offline Navigation & Zero-Crash RSC Handling**: Serves precached desktop shell when disconnected. When Next.js App Router client navigation requests dynamic React Server Component (`RSC: 1` / `?_rsc=...`) chunks while offline:
     - First attempts direct match and match with `ignoreSearch: true` to match cached flight streams regardless of build hashes.
     - If uncached in offline mode, returns a clean `503 Service Unavailable (Offline)` response instead of a `307` redirect with Location, preventing the client router from dumping raw RSC flight JSON payloads (`0:{"f":...}`) on a blank screen.
     - Navigating to un-cached subroutes falls back cleanly to their respective section listings rather than hijacking the user to `/shop/dashboard`.
     - Offline HTML fallback explicitly provides `charset=utf-8` header to guarantee correct unicode symbol rendering (`⚡`).
   - **Cache Busting**: Versioned registration (`CACHE_VERSION = "v20"`) with automatic older cache bucket purging (`optical-manager-*-v1` through `v19`) ensures instant client upgrades without stale worker persistence.

2. **Resilient Server Component & Session Timeouts (`services/*`, `app/(dashboard)/*`)**:
   - All shop and owner dashboard pages wrap database queries in a `Promise.race` with generous 8,000ms timeout guards.
   - `services/auth.service.ts` uses 8,000ms timeout guards for Supabase `getUser()` and profile lookups, ensuring session profiles and active shop context (`shopId`) are never prematurely stripped after inactivity or cold starts.
   - Zod validators (`utils/validators.ts`) and server actions (`actions/patient.actions.ts`, `actions/inventory.actions.ts`, `app/api/sync/offline-invoices/route.ts`) accept nullable DB columns and sanitize client non-UUID IDs (`pat_off_...`, `off-inv-...`, `""`), ensuring zero validation crashes.

3. **Development-Safe Sequential Route Warming (`lib/offline/cache-warmer.ts`)**:
   - In development mode (`NODE_ENV === "development"`), background route pre-fetching is completely bypassed to prevent Turbopack from triggering simultaneous on-demand route compilations.
   - In production environments, routes are warmed sequentially with an 800ms idle delay between requests, ensuring zero strain on server memory and Neon Postgres connection pools.

4. **Dexie v5 IndexedDB Databanks (`lib/offline/db.ts`)**:
   - Stores `cached_customers`, `cached_inventory`, `cached_appointments`, `cached_orders`, `cached_invoices`, `cached_returns`, `cached_shop_profile`, `cached_organization`, and `offline_invoices_queue`.
   - Indexed by both `shopId` and `organizationId` for high-performance multi-index querying.
   - Strictly isolated by `shopId` for `SHOP_MANAGER` accounts while preserving multi-branch networks for `OWNER` accounts.
   - **Persistent across browser restarts**: Cached data remains intact in IndexedDB when the user closes and reopens the browser.
   - Non-blocking writes: Table writes yield micro-ticks to the browser event loop to prevent UI stutter during large sync operations.

5. **Incremental / Delta Synchronization (`lib/offline/cache-warmer.ts`)**:
   - Uses `?since=ISO_TIMESTAMP` on `/api/offline/sync-all`.
   - When local records already exist, the server queries only records where `table.updatedAt > sinceDate` via Drizzle ORM.
   - Merges delta updates via `Dexie.bulkPut` without wiping existing patient or catalog tables.

6. **Bi-Directional Resilient Invoicing & Mutations (`components/shop/NewInvoiceForm.tsx`, `lib/offline/mutation-queue.ts`)**:
   - Online creation attempts direct PostgreSQL server action.
   - When offline or upon network drop, transactions write to `offline_invoices_queue` with client UUIDs (`OFF-2026-XXXX`) and mutations write to `offline_mutations_queue`.
   - Automatically synchronizes queued mutations and invoices via `/api/sync/offline-mutations` and `/api/sync/offline-invoices` upon reconnect with idempotent conflict handling.

7. **Dual-Source Orders Table Hydration (`app/(dashboard)/shop/orders/OrdersTableClient.tsx`)**:
   - Removes network barrier checks (`if (navigator.onLine) return;`) so that client hydration ALWAYS merges live server-rendered orders with any locally queued offline invoices stored in Dexie IndexedDB (`offlineDB.offline_invoices_queue`).
   - Locally queued offline invoices are prepended at the top of the Orders table with distinctive `[Device]` badges and live synchronization statuses:
     - `Stored in Device` (Soft amber pill with Clock icon): queued and awaiting transmission.
     - `Syncing...` (Soft blue pill with spinning Refresh icon): active transmission in progress.
     - `Sync Paused` (Soft rose pill with Alert icon & error tooltip): validation issue or temporary network block.
   - Renders inline single-order `[Sync]` push action in the Actions column and a direct "View Bill" button in the Documents column linking to `/shop/invoices/offline/[id]`.
   - Listens to `"offline-databank-updated"` custom DOM events to re-hydrate seamlessly the instant synchronization completes.

8. **Self-Healing Sync Engine, Payload Sanitization & Queued Quick Actions (`lib/offline/invoice-queue.ts`, `lib/numeric-sanitize.ts`, `QuickEditModal.tsx`)**:
   - `recoverStaleSyncLocks()` automatically scans the local queue for any records stranded in `"SYNCING"` status for >30 seconds (due to network timeout, tab closing, or battery death) and resets them back to `"PENDING"`.
   - `sanitizeOfflinePayloadForSync()` and `sanitizePrescriptionRow()` sanitize client Rx fields (converting `"-"`, `"--"`, `"nil"`, unit wrappers like `"90°"`/`"31.5mm"` into PostgreSQL `DECIMAL`-safe values) both on queue ingestion, client sync retry, and server reconciliation (`POST /api/sync/offline-invoices`, `actions/patient.actions.ts`, `services/prescription.service.ts`), allowing legacy `FAILED` (`Sync Paused`) bills to self-heal automatically on reconnect.
   - `updateOfflineQueuedInvoice()` enables `QuickEditModal` to apply fulfillment status, expected delivery, partial payments, full balance payments, and discount waivers directly onto un-synced `isOfflinePending` Dexie queue items (syncing to Cloud immediately when online) instead of calling Postgres actions with un-synced local UUIDs.
   - Resilient shop ID matching (`inv.shopId === shopId || !inv.shopId`) ensures offline invoices created before active shop context resolved are never orphaned.
   - On successful sync, the server invoice number and order ID are propagated into `cached_invoices` and `cached_orders` before the queue entry is marked `"SYNCED"`.

9. **Dedicated High-Density Offline Invoices Outbox (`/shop/invoices/offline`)**:
   - Dedicated management hub for store staff and business owners to inspect, filter, retry, print, and purge device-stored offline bills.
   - 4 Interactive High-Density KPI Cards: *Total in Device*, *Synced to Cloud*, *Pending Sync*, *Attention Needed*.
   - Tab filtering (`ALL`, `PENDING`, `FAILED`, `SYNCED`) with live search by invoice number, customer name, and phone.
   - Row-level actions: Single-click cloud push (`Sync`), offline thermal/A4 preview (`Print Bill`), and local discard with confirmation modal.
   - Bulk action: Global **"Sync All to Cloud Now"** push button in page header.
   - Accessible via the Orders table header dropdown menu (*Offline Outbox*).

---

## 9. 📄 Responsive A4 Document Rendering, Public Sharing & PDF Generation (`/share/invoice/[id]` & `/share/receipt/[id]`)

Optical Manager renders official tax invoices and booking order forms as authentic physical A4 documents (`210mm x 297mm`) accessible directly across both desktop and mobile viewports with zero layout shifts or separate simplified mobile views.

### Architectural Highlights:
1. **Direct Authentic A4 Rendering & Single-Page Retail Format (`components/shop/InvoiceDocument.tsx`)**:
   - **Strict Single-Page A4 Guarantee**: Formatted to industry optical retail standards (Titan Eyeplus / Lenskart standard), containing the complete transaction onto exactly 1 sheet of A4 paper (`210mm x 297mm`) without spilling over into Page 2. Bulky multi-page legal terms, terms & conditions, and redundant authorized signatory blocks have been removed from the invoice mode to maximize vertical content density while ensuring clean, computer-generated tax compliance.
   - **Responsive & Table-Fixed 11-Column Items Ledger**: Replaces the previous overflowing 14-column layout with a strict `table-fixed w-full` 11-column budget totaling exactly 100% (`Sr. 4%`, `Order Details 14%`, `Product Description 24%`, `Qty 5%`, `Rate 8%`, `Sub Total 8%`, `Disc. 7%`, `Taxable 8%`, `GST % 7%`, `GST Amt 7%`, `Amount 8%`). Word wrapping (`break-words`) prevents text blowout. Product descriptions strictly display product titles and compact HSN badges (`HSN: 90049000`), completely avoiding cluttered prescription text or redundant raw blocks.
   - **Authentic Multi-Tier HSN Resolution (`services/document.service.ts`)**: Resolves HSN codes with zero mock fallbacks using a strict 3-tier database hierarchy: (1) item-level `inventory.hsn_code`, (2) category statutory HSN via `product_categories.hsn_code` matched against the tenant organization's active category list, and (3) domain-inferred category matching (`resolveOpticalCategory`). If no valid database HSN exists, it remains null without injecting arbitrary hardcoded strings.
   - **Configurable Clinical Prescription Presentation (`services/customization.service.ts`, `lib/document-config.ts`, `lib/prescription-helpers.ts`, `components/shop/PrescriptionClinicalTable.tsx`)**:
     - **Invoice Prescription Toggle (`print_show_prescription_invoice`)**: Configurable under `/owner/settings/customization?tab=invoices`, default **OFF** (`false`). When enabled, renders a dedicated clinical optical Rx table (Eye, SPH, CYL, AXIS, ADD, NV, CADD, PD) in a compact, responsive high-density grid positioned above the ledger table.
     - **Booking Form Prescription Toggle (`print_show_prescription_booking`)**: Configurable under `/owner/settings/customization?tab=invoices`, default **ON** (`true`). Renders the clinical optical Rx details on the receipt / booking order document.
     - **Unified 2-Row Type-Aware & Multi-Mode Prescription Logic (`ClinicalPrescriptionCard.tsx`, `lib/prescription-helpers.ts`, `lib/prescription-server.ts`, `PrescriptionClinicalTable.tsx`, `InvoiceDocument.tsx`, `OfflineInvoiceView.tsx`)**: Preserves the compact 2-row (`RE (OD)` / `LE (OS)`) clinical card UI for Spectacles/Distance/Near while conditionally displaying a high-density Contact Lens fitting strip (`BC`, `DIA`, `KRDV`, `KRDH`) exclusively on the `CL` tab and populated CL records/printouts. Independent modality buffers (`Specs` -> `SPECTACLES`, `CL` -> `CONTACT_LENS`, `Dist` -> `DISTANCE`, `Near` -> `NEAR` with live `Dist SPH + ADD` derivation via `deriveNearFromDistance`) persist cleanly via `prescriptions.clinicalMeta` (including `sourceOrderNo` and `invoiceId` linkage stamped via `linkPrescriptionsToOrder`). When hydrating historical exams in `NewInvoiceForm`, `touchedModes` and `hydratedFromPast` isolate only the active/edited modalities so untouched old tabs never leak into a new invoice, and all three printable views (`INVOICE`, `RECEIPT`/Order Form, and `PRESCRIPTION`) resolve sections uniformly via `resolvePrescriptionDisplaySections` + `PrescriptionClinicalTable` (prioritizing exact order/invoice linkage and transaction timestamp clusters before historical visit fallback). Also normalizes `EditOrderForm` billing timestamps to ISO-8601 UTC (`safeToISOTimestamp`) so server-side order updates never introduce local timezone skew.
   - **Universal Multi-Device Responsiveness**: The document canvas is housed inside a responsive `overflow-x-auto` wrapper, ensuring mobile and tablet users can pan and inspect full-bleed A4 layout smoothly with zero viewport clipping.
   - **Statutory GST Tax Summary**: Full breakdown of CGST, SGST, IGST per optical category slab positioned directly below line items alongside bank transfer details and payment settlement logs.

2. **Zero-Login Public Document Sharing (`/share/invoice/[id]`, `/share/receipt/[id]`, `/share/order/[id]`)**:
   - **Authentication Bypass for Public Access**: Public sharing endpoints live outside the `(dashboard)` route group, allowing customers to open order forms, booking receipts, and tax invoices directly without facing login redirects.
   - **Resilient Multi-Key Document Resolvers (`services/document.service.ts`)**: `getPublicInvoiceDocumentData` and `getPublicReceiptDocumentData` resolve records against UUIDs, human-readable numbers (`INV-shopNum-YYYY-NNNN`, `PPS-shopNum-YYYY-NNNN`, `ORD-shopNum-YYYY-NNNN`), or linked order identifiers with automated fallback receipt synthesis.
   - **Context-Aware WhatsApp Utility Dispatch**: When clicking "Send on WhatsApp" from an Order Form / Receipt, the system transmits the public `/share/receipt/[id]` link and attaches the receipt media document, preventing invoice URL collisions.

3. **Touch-Responsive Pinch-to-Zoom & Pan Viewer (`components/shop/SharedInvoiceViewer.tsx`)**:
   - **Auto-Fit Viewport Scaling**: On mount and window resize, calculates screen width relative to A4 (794px). On mobile devices, automatically scales the document (e.g. 0.46x on ~390px screens) so the full A4 sheet fits horizontally with comfortable padding.
   - **Multi-Touch Gestures**: Listens to 2-finger touch events (`touchstart`, `touchmove`, `touchend`) to calculate real-time hypotenuse distances, enabling fluid pinch-to-zoom (0.35x to 2.5x).
   - **Double-Tap Quick Toggle**: Double tapping seamlessly toggles between fit-to-screen and 100% full scale.
   - **Interactive Quick Zoom Toolbar**: Floating sticky controls for Zoom In (`+`), Zoom Out (`-`), Zoom percentage pill, `Fit`, and `100%`.
   - **Dynamic Sizer Geometry**: Parent container measures unscaled document dimensions via `ResizeObserver` and adjusts parent bounds dynamically (`width: contentWidth * scale`, `height: contentHeight * scale`), eliminating phantom vertical scrolling or clipping.

4. **Direct High-Resolution PDF Download & Clean Print Engine**:
   - **Direct Browser File Download**: Utilizes client-side `html2canvas-pro` (with native support for modern CSS `oklab` / `oklch` color functions and 2x retina scaling) and `jsPDF` (A4 portrait) in an isolated off-screen sandbox (`width: 794px`), directly triggering `pdf.save(pdfFileName)` to download the `.pdf` file to the customer's device with zero browser print preview panel interruption.
   - **Decoupled Sandbox Rendering**: Clones the document into an off-screen sandbox decoupled from the viewport zoom/scale, eliminating mobile pinch-to-zoom distortions and screen flicker.
   - **Notification & Toaster Suppression**: Strictly prevents toast notifications during PDF export and hides Sonner toast containers (`[data-sonner-toaster]`, `.toaster`) completely in print CSS (`@media print`).
   - **Modern Color Support & Graceful Fallback**: `html2canvas-pro` parses modern CSS color models (`oklab()`, `oklch()`) without throwing parser crashes. If client canvas generation is blocked by strict environment security policies, gracefully falls back to native `window.print()`.
   - **Standardized Enterprise File Naming**: Generated PDF files are strictly formatted as `[Organization_Or_Store_Name]_[Document_Number].pdf` (e.g. `Eye_Care_Opticals_INV-2026-0042.pdf` or `Eye_Care_Opticals_PPS-1-2026-0015.pdf`).
   - **Native Print Integration**: Dedicated `handlePrint()` updates `document.title` to the standardized filename before calling `window.print()`, so browser "Save as PDF" dialogs also pre-populate the exact standardized file name. In `@media print`, all transforms, zoom controls, and toast notifications are suppressed for 100% physical A4 printing.

---

## 10. 📦 Add Purchase Ledger, AI Bill Extraction & Auto-Vendor Onboarding Engine

The **Add Purchase** workflow (`/shop/purchases/new`) integrates Gemini multimodal AI bill parsing with a zero-loss bidirectional purchase calculation engine and automatic vendor master onboarding.

### Architectural Highlights:
1. **Purchase Cost Driven Math Engine (`components/shop/PurchaseAddForm.tsx`)**:
   - Treats supplier billed rates as net **Purchase Cost** (`purchasePrice`) per unit.
   - Automatically back-calculates **Base Price** ($\text{unitPrice} = \frac{\text{purchasePrice}}{1 + \text{gstPercent}/100}$) and exact CGST/SGST/IGST tax splits, ensuring zero fractional round-off error between line totals and sum of base + taxes.
   - Bidirectional recalculation vectors:
     - User edits **Total Purchase Cost** (Column 10): $\text{purchasePrice} = \frac{\text{Total Cost}}{\text{Qty}} \to \text{unitPrice} \to \text{Taxes}$.
     - User edits **Purchase Cost** (Column 8): $\text{unitPrice} \to \text{Total Cost}$.
     - User edits **Base Price** (Column 5): $\text{purchasePrice} \to \text{Total Cost}$.
     - User switches Category / HSN: Keeps `purchasePrice` constant and recalculates `unitPrice` with new statutory GST rate.
2. **AI Bill Extraction & Fallback Rules (`actions/bill-scan.actions.ts`)**:
   - Injects store's live Category Master (`productCategories`) into Gemini prompts with statutory HSN codes and GST rates.
   - **Product Code Fallback**: If an uploaded bill lacks an explicit "Product Code" column, extracts structured codes from "Description of Goods" (e.g. `SI-20050,50-15-135,F900`) and preserves the full string to avoid variant collisions.
   - **HSN Auto-Detection**: Matches 4/6/8-digit HSN codes against store categories (e.g., `9003` $\to$ Frames, `900410` $\to$ Sunglasses, `9001` $\to$ Lenses, `3307` $\to$ Solutions).
   - **Retail Price Isolation**: Strictly keeps retail price blank (0), preventing supplier bills from polluting retail selling prices.
3. **Automated Vendor Master Onboarding (`actions/purchase.actions.ts`)**:
   - In both `createPurchaseAction` and `savePurchaseDraftAction`, vendor names are checked against `vendors`.
   - If a vendor does not yet exist in the organization, it is automatically created with `shopId`, `organizationId`, name, GSTIN, and active status, linking the purchase order seamlessly without manual master entry.
4. **Purchase Ledger Hub & Transaction Audit Subsystem (`/shop/purchases` & `/shop/purchases/[id]`)**:
   - **Optimized Data Layer (`services/purchase.service.ts`)**:
     - `getPurchaseOrders`: Executes multi-predicate querying (`status`, `vendorId`, `dateFrom`, `dateTo`, `taxRule`, `search`) with `count(*)` pagination and vendor GSTIN joins in one round-trip.
     - `getPurchaseLedgerKPIs`: Instant 1-query aggregation extracting total orders count, net inward valuation (₹), current month inward count, and top supplier name using PostgreSQL conditional filters (`filter (where purchase_date >= ...)`).
     - `updatePurchaseOrder`: Atomically modifies order headers and line items. If existing order was `COMPLETED`, rolls back prior stock additions with `RETURN` stock movement entries before re-applying updated items.
     - `deletePurchaseOrder`: Safely deletes purchase transactions and cascades to items. Reverses inward inventory additions for `COMPLETED` orders via `RETURN` movements with cost preservation.
   - **Shared Barcode Utility & Label Printing Subsystem (`utils/barcode.utils.ts`)**:
     - **Dual-Mode Barcode Printing Architecture**:
       1. **Strict Integer-Dot Browser Print View (HTML / CSS / SVG)**:
          - Employs an isolated print stylesheet (`@media print`) locking `@page { size: 81mm 12mm; margin: 0mm !important; }` without orientation keywords, completely eliminating Chromium's 90° CCW auto-rotation bug on landscape tags.
          - Enforces a precise 3-Zone horizontal layout for standard 81x12 mm eyewear barbell / rat-tail tags on 203.2 DPI printheads (648 × 96 dots):
            - **Zone 1: Left Text Flap (0.0 – 25.0 mm)**: Displays Shop Name (5.5pt bold), Category (7.0pt extra bold), Model/Variant (5.2pt bold), and Price (7.5pt extra bold) with >= 0.8 mm bottom clearance to prevent currency symbol clipping.
            - **Fold Perforation Line (X = 25.0 mm)**: High-contrast dashed line (`0.25mm dashed #000000`).
            - **Zone 2: Middle Barcode Flap (25.0 – 50.0 mm)**: Flex-centered container with Crisp Integer-Dot SVG Barcode and human-readable SKU monospace text below.
            - **Zone 3: Right Rat-Tail (50.0 – 81.0 mm)**: 100% empty rat-tail zone (31 mm width).
          - **Crisp Integer-Dot Code 128 Engine (`buildCrispIntegerDotBarcodeSvg`)**: Employs `<svg shape-rendering="crispEdges">` where 1 module strictly equals 1 printer dot (0.125 mm @ 203.2 DPI), eliminating non-integer raster scaling and 0-dot white space collapse. Features automated Code 128 Subset C compression for 4+ consecutive numeric digit pairs on SKUs > 12 characters (keeping modules <= 160 dots / 20.0 mm).
          - **Orientation Compensation**: Includes a 180° flip toggle (`transform: rotate(180deg)`) for workstations configured with driver direction `0,0`.
       2. **Native Direct TSPL / TSPL2 Thermal Generator (`generateOpticalTagTSPL` & `downloadTSPLPrnFile`)**:
          - Employs native TSPL2 commands (`SIZE 81 mm, 12 mm`, `GAP 2 mm, 0 mm`, `DIRECTION 0,0`, `BARCODE 420,82,"128",52,1,180,1,2`) bypassing Windows GDI driver rotation and dithering entirely.
          - Outputs direct `.PRN` files compatible with raw Windows spooling (`COPY /B file.prn \\computer\\printer`), WebUSB, and QZ Tray.
     - **Multi-Label Layout Presets**:
       - `81x12 mm (D-Gum Tag)`: Eyewear Barbell / Rat-tail 3-Zone tag (Left Text 25mm, Middle Barcode 25mm, Right Tail 31mm).
       - `100x15 mm (Tag)`: Dual-Wing Butterfly Frame Tag with temple fold bridge.
       - `50x25 mm (Standard)`: Standard Retail Box & Case Label.
       - `38x25 mm (Compact Jewel)`: Lens & Blister Pack Tag.
       - `40x30 mm (Medium Box)`: Medium Eyewear Box & Accessory Label.
     - `buildBulkLabelsHtml`: Multiplies labels by inward quantity ($n \times \text{qty}$) and spools them into an `@page` print stylesheet with zero latency.
     - `generateBulkOpticalTagsTSPL`: Batch generates raw TSPL2 spool streams for multi-item inventory purchase inward receipts.





---

### 11. Fail-Safe Optical Error Boundary & Diagnostic Architecture

- **`app/global-error.tsx`**: Root layout fail-safe with self-contained HTML emergency recovery, cache clearing, and log export.
- **`app/error.tsx`**: Root runtime exception boundary with optical aberration recalibration controls and smart classifier.
- **`app/not-found.tsx`**: Global 404 focal point scanner with continuous industrial grid, fuzzy route command search, and "Did You Mean?" predictions.
- **`app/(dashboard)/error.tsx`**: Dashboard-scoped boundary reassuring store staff of IndexedDB databank safety and 1-click return to POS billing.
- **`app/(dashboard)/not-found.tsx`**: In-dashboard missing optical entity state with fuzzy search and ledger return actions.
- **`components/ui/ErrorBoundary.tsx`**: Class-based isolated component boundary protecting individual widgets.
- **`components/ui/ErrorStateView.tsx`**: Shared animated SVG/Framer Motion optical reticle view with live system health strip (WAN, Cloud DB latency, IndexedDB safe status), 1-click WhatsApp support, and `.json` log export.
- **`components/ui/NotFoundSearchClient.tsx` & `utils/optical-routes.ts`**: Fuzzy command bar and Levenshtein route predictor for instantaneous navigation from broken URLs.

---

### 12. Bulletproof AI Bill Scanning & Ingestion Subsystem

The AI Bill Scanning engine digitizes complex supplier invoices (multi-page PDFs, mobile photos, thermal slips) into structured purchase orders:

```
┌────────────────────────────────────────────────────────────────────────┐
│               AI BILL SCANNING ARCHITECTURE OVERVIEW                  │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Dedicated REST Endpoint (`app/api/ai/scan-bill/route.ts`):          │
│    - Fully immune to Next.js Server Action bundler collisions & digests│
│    - Configured with `maxDuration = 60` for dense 30+ line item bills   │
│    - Clean HTTP status codes (200, 400, 401, 429, 500, 503)            │
│                                                                        │
│ 2. Unified Pure Service Layer (`services/bill-scan.service.ts`):       │
│    - Magic byte sniffing (PDF `JVBERi0`, JPEG `/9j/`, PNG `iVBORw0`)   │
│    - Evergreen model cascade: gemini-3.5-flash-lite (primary),         │
│      gemini-3.8-flash, gemini-flash-latest, gemini-flash-lite-latest   │
│    - Fully purged retired models (gemini-2.5-flash, gemini-2.0-flash)  │
│    - Deterministic Indian tax math engine (Section 31 CGST Act)        │
│    - Automatic supplier matching via 15-digit GSTIN or fuzzy name      │
│    - Statutory optical HSN categorization (9003, 9004, 9001, 3307)     │
│                                                                        │
│ 3. Client Batch Queue Drawer (`BillScanDrawer.tsx`):                   │
│    - 1800px Canvas downscale with aspect-ratio preservation            │
│    - Multi-file sequential processing with isolated error recovery     │
│    - 1-click single-file retry without losing other scanned bills      │
│    - Multi-file item aggregation and live table hydration              │
└────────────────────────────────────────────────────────────────────────┘
```


---

## 8. Enterprise Security, Multi-Tenant Isolation & Hardening Architecture

1. **Cryptographically Signed Offline Session Tokens (`lib/offline-auth.ts`)**:
   - Replaced plain client-side cookie trust with HMAC-SHA256 authenticated sessions (`opt_session_sig`).
   - Generates a constant-time verified cryptographic digest over the session profile payload using `ENCRYPTION_SECRET`.
   - Enforces 7-day expiration (`exp`) and active user status verification (`isActive !== false`), completely neutralizing cookie tampering and privilege escalation attacks when offline.
2. **Central Tenant & Branch Authorization Guard (`lib/tenant-guard.ts`)**:
   - `resolveAuthorizedShop`: Restricts `SHOP_MANAGER` sessions strictly to their assigned `shopId`. Client-supplied foreign shop IDs in API parameters or query strings are rejected with `403 Forbidden`. Restricts `OWNER` sessions to branch outlets verified to belong to their `organizationId`.
   - `assertEntityAccess`: Validates entity organization and shop ownership across record reads and mutations.
   - `getInvoiceAccessCondition`: Dynamically applies branch-level isolation to `SHOP_MANAGER` operations across all order actions (`actions/order.actions.ts`).
3. **Offline Mutation Idempotency Engine (`lib/mutation-idempotency.ts`)**:
   - Memory-bounded, 24-hour TTL idempotency cache keyed by `organizationId:shopId:mutationId`.
   - Idempotently absorbs retried sync packets from offline clients, preventing duplicate financial transactions (payments, dues settlements, returns, stock adjustments).
4. **Authoritative Server-Side Financial Recalculation (`/api/sync/offline-invoices`)**:
   - Strips client-supplied subtotals, GST distributions, and balance amounts on incoming offline bills. Authoritatively recalculates item subtotals (`qty * unitPrice`), discount caps, statutory CGST/SGST/IGST splits, and accounts receivable balances on the server.
5. **Strict Return Valuation Capping (`actions/return.actions.ts`)**:
   - Calculates the maximum returnable value of each item based on the original invoice item's billed subtotal and quantity. Caps custom refund amounts to the verified item valuation, preventing arbitrary refund inflation.
6. **Public Document Exposure Protection (`services/document.service.ts`)**:
   - Restricts public invoice and booking receipt sharing (`/share/invoice/[id]`, `/share/receipt/[id]`) strictly to 128-bit cryptographically random UUIDs. Completely blocks sequential invoice/receipt number enumeration.
7. **Public Appointment Anti-Tampering (`services/appointment.service.ts`)**:
   - Enforces branch ownership verification in `createAppointmentBooking` to confirm that `shopId` belongs to `organizationId`. Scopes `updateAppointmentStatus` by organization and branch.
8. **OWASP CSV Formula Injection Shield (`lib/csv-security.ts`)**:
   - Neutralizes formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`) in order and report CSV exports by prepending a single quote (`'`), neutralizing spreadsheet macro execution in Excel and Google Sheets.
9. **Zero-Trust AI Scan Bill Upload Protection (`app/api/ai/scan-bill`)**:
   - Enforces strict 10MB payload size limits and a MIME type whitelist (`image/jpeg`, `image/png`, `image/webp`, `image/heic`, `application/pdf`) with deactivated user blocking.
10. **Defense-in-Depth HTTP Security Headers (`next.config.ts`)**:
    - `X-Frame-Options: SAMEORIGIN`
    - `X-Content-Type-Options: nosniff`
    - `Referrer-Policy: strict-origin-when-cross-origin`
    - `X-XSS-Protection: 1; mode=block`
    - `Permissions-Policy: camera=(self), microphone=(), geolocation=()`


## 12. GST Statutory Audit & CA Reporting Architecture

Optical Manager includes a statutory taxation module built for Indian GST compliance (GSTR-1 & GSTR-3B):

- **Core Library (`lib/gst-utils.ts` & `utils/gstin.ts`)**: Maps 37 statutory Indian state codes (01-38), performs regex validation on 15-character GSTINs with automatic typo normalization (correcting uppercase letter 'O' to digit '0' for state codes 01-09), derives Place of Supply strictly from authentic customer data (GSTIN state code or customer address) or the store's verified location under Section 10(1)(c) of the IGST Act for over-the-counter retail sales without pre-assuming or hardcoding dummy states, determines Intra-State vs Inter-State supply, and maps optical retail HSN codes (9003 frames, 9004 sunglasses, 9001 lenses, 3307 solutions).

- **B2B vs B2C Segmentation**: Invoices are classified into B2B (GSTR-1 Table 4A) when a valid 15-character recipient GSTIN is present, and B2C (Table 7/8) otherwise. B2C transactions are subdivided into B2C-Large (> ₹2.5L inter-state) and B2C-Small.

- **Credit / Debit Notes (Table 9A/9B)**: Sales returns from `salesReturns` and `salesReturnItems` are tracked as credit notes.

- **HSN / SAC Summary (Table 12)**: Aggregates line items by HSN code with UQC `"NOS"`, total quantities, taxable valuation, and CGST/SGST/IGST tax splits.

- **Document Serial Continuity (Table 13)**: Continuously checks outgoing invoice numbers for sequential numbering gaps.

- **Strict B2B vs B2C Statutory Segregation**: B2B reports and exports strictly filter registered business invoices with valid GSTINs (GSTR-1 Table 4A), while B2C reports and exports strictly filter retail consumer sales (Table 7/8), preventing data mixing and meeting exact Chartered Accountant statutory filing boundaries.

- **Strict Real Data & Zero Dummy State Guarantee**: Completely eliminated all hardcoded state fallbacks (such as dummy "27-Maharashtra"). In B2C exports and tables, the customer's authentic entered state is displayed in a dedicated `Customer State` column (showing `"Not Provided (Walk-in)"` when cashiers leave the optional state selector unpopulated at retail checkout), while statutory `Place of Supply` correctly reflects the store's authentic jurisdiction under Section 10(1)(c) of the IGST Act.

- **Dual-Engine Spreadsheet Export Architecture (`.xlsx` & `.csv`)**: Provides styled Microsoft Excel (`.xlsx`) workbooks powered by SheetJS with dynamic column auto-width calculation (`wch`), eliminating Excel column overflow errors (`########`) and text truncation, alongside RFC-compliant statutory CSV exports prepended with UTF-8 BOM (`\uFEFF`).

- **Canonical Unified Public Invoice, Receipt & Prescription URLs**: Resolves all public invoice, order receipt, and clinical eye prescription share links across WhatsApp dispatch, clipboard copying, and Excel/CSV exports through a single unified engine (`getLivePublicInvoiceUrl`, `getLivePublicReceiptUrl`, `getLivePublicPrescriptionUrl`). It automatically strips internal infrastructure and staging domains (AWS Amplify `*.amplifyapp.com`, `localhost`, `127.0.0.1`), strictly outputting the authentic branded Optical Manager live domain (`https://www.opticalmanager.in/share/...`).

- **Date of Sale Uniformity**: Standardizes all invoice date representations to unambiguous `Date of Sale` (`DD-MMM-YYYY`, e.g. `08-Oct-2026`) across UI tables, CSVs, and Excel sheets to prevent regional date confusion and Excel numeric date clamping.

- **Header Period Selector**: Replaces static date dropdowns with a horizontal period control matching store accountant workflows (`[This Month]`, `[Last Month]`, `[Month ▾]`, `[Year / FY ▾]`, and `[Custom Dates]`).

### 23. Organization Add-ons & GSTIN Verification Engine
- **3-Tier Zero-Cost Hybrid Verification Architecture**:
  1. **Tier 1 (0ms, ₹0)**: Strict offline pre-flight validation using structural pattern matching (`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[0-9A-Z]{2}$`), Luhn Modulo 36 checksum calculation, and standard state/entity decoding in `utils/gstin.ts`. Any typographical errors or invalid checksums are strictly rejected offline in 0ms at ₹0 cost, preventing wasted API calls and unwanted charges.
  2. **Tier 2 (2ms, ₹0)**: PostgreSQL local cache table `customer_gstin_cache`. Recurring customer visits or shared optical suppliers are auto-populated from database with zero API cost.
  3. **Tier 3 (Live API)**: Appyflow taxpayer verification API (`https://appyflow.in/api/verifyGST`) executed securely via Server Action `actions/gst-lookup.actions.ts`. API key handling includes automatic sanitization to prevent escaped quote and backslash errors.
- **Admin Add-ons Management**: Super Admin controls add-ons per organization in `/admin/organizations/[id]` using `OrganizationAddonsCard.tsx`. Includes one-click enable/disable toggles, period-filtered consumption telemetry, active call audits, and accrued cost tracking (@ ₹0.40/call).
- **Extensibility**: Database schema (`organization_addons`, `addon_usage_logs`) is architected with dynamic JSONB configs to support future modular add-ons including WhatsApp Marketing Automation, Government e-Invoicing (IRN & QR), and Transactional SMS alerts.

---

### 24. Org-Wide Customer Identity, Sister-Branch Read-Only Access & Historical SKU Isolation
1. **Cross-Store Customer Identity Engine (`lib/customer-identity.ts`)**:
   - Normalizes Indian 10-digit mobile numbers (`normalizePhone10`) and patient names (`normalizeFullName`), resolving customers organization-wide (`organizationId`) without fuzzy-merging spelling variants or colliding family members sharing one mobile number.
   - Guarantees offline POS search (`lib/offline/search.ts`) and offline sync (`/api/sync/offline-invoices`, `/api/sync/offline-mutations`) preserve valid cross-branch `customerId` references.
2. **Branch-Aware Read-Only Visibility for `SHOP_MANAGER`**:
   - `/shop/customers` lists branch-registered AND branch-visiting customers via paginated SQL queries (`getCustomersPaginated`).
   - `/shop/customers/[id]` displays full org-wide Prescriptions and Orders tagged with Branch Badges, while UI controls (`CustomerOrdersSection`), `/shop/orders/[id]/edit`, and order mutation Server Actions (`actions/order.actions.ts`) strictly keep sister-branch orders read-only for `SHOP_MANAGER`.
3. **Active vs Historical/Sold Tag Guard (`inventory.isActive`)**:
   - All operational POS, low-stock, dashboard, owner layout, and full-sync queries filter `inventory.isActive = true` so historical sold unique tags (`isActive = false`, `quantity = 0`, `minQuantity = 0`) remain intact for SKU analytics while hidden from active stock counts unless explicitly toggled in `/shop/inventory`.
4. **Length-First Sequence Generators**:
   - `generateBatchRegistrationIds` (`services/customer.service.ts`) and `generateReturnNumber` (`services/return.service.ts`) use `length(...) DESC` sorting + `extractTrailingSerial` + org-level scoping for collision-free numbering beyond 9,999 records.

---

### 25. SQL Push-Down Analytics & Portioned Multi-Year "All Time" Streaming Architecture
1. **Zero Full-Table Hydration (`services/dashboard.service.ts`)**:
   - All dashboard and analytics metrics (period revenue, collections, receivable balances, `DATE_TRUNC` hourly/daily/monthly revenue trajectories, `customerBifurcation` CTEs, `GROUPING SETS` 5-dimension `salesBifurcation`, lifetime `retentionRate` CTEs, `stockValuation`, and `deadStock` `NOT EXISTS` counts) execute completely inside PostgreSQL, returning compact aggregated buckets instead of hydrating tens of thousands of invoice/line-item rows into Node.js memory.
2. **Progressive Year-by-Year Portion Streaming (`hooks/usePortionedDashboard.ts`, `lib/dashboard-portions.ts`, `/api/dashboard/portion`)**:
   - When `timeframe=all` is selected on `/owner`, `/owner/analytics`, `/shop/dashboard`, or `/shop/analytics`, initial SSR renders **only the latest active calendar-year portion** alongside global operational KPIs (`portionStrategy: "latest-year-first"`), preventing 8-second SSR timeouts on high-volume multi-year chains.
   - The client controller streams earlier disjoint year portions (`2025`, `2024`, ..., `2017`) sequentially with `AbortController` cleanup, merges additive metrics incrementally (`mergeDashboardPortions`), allows instant isolated inspection of any individual year via `PortionedTimeframeBar`, and executes one final cross-year `DISTINCT` rollup (`applyDistinctRollup`) so unique-customer counts remain exact without double-counting.
3. **Bounded LRU Portion Cache (`lib/dashboard-cache.ts`)**:
   - Caches immutable closed historical year slices for 5 minutes and active-year/distinct rollups for 20 seconds (capped at 250 entries), eliminating repeat DB CPU/RAM overhead across branch and year switches.
4. **Orders Search & Runtime Lock Hardening (`services/order.service.ts`, `services/organization.service.ts`, `lib/offline/db.ts`)**:
   - Order search (`buildOrderFilters`) uses a 5-branch `UNION` candidate `invoice_id` subquery scoped to `shopId` and backed by `pg_trgm` GIN indexes (`0019_search_and_perf_indexes.sql`), eliminating global 77k-row `invoice_items` × 67k-row `inventory` scans; `OrdersDashboardPage` fetches only a partial-indexed `getDeletedOrdersCount` while lazy-loading full deleted records on demand via `/api/orders/deleted`; CSV exports index items in an $O(1)$ `Map` and chunk `IN` queries at 1,000 IDs.
   - Eliminated runtime `ALTER TABLE "organizations"` DDL from `ensureOrganizationSettingsColumn()` so serverless cold starts never acquire `ACCESS EXCLUSIVE` locks on `organizations`, and persisted the `postgres.js` pool singleton on `globalThis.__postgresClient` across environments.
   - Offline full sync streams customers and active inventory in 2,500-row keyset-paginated batches (`?mode=meta|customers|inventory`), guarded by single-flight `navigator.locks`, writing to Dexie IndexedDB in 500-row `chunkedBulkPut` transactions with 16ms UI-thread yields and precaching core paginated shop routes (`/offline`, `/shop/dashboard`, `/shop/orders`, `/shop/customers`, `/shop/inventory`, `/shop/appointments`, `/shop/returns`, `/shop/invoices/new`, `/shop/patients/new`) into `optical-manager-html-v20` while excluding heavy analytics/report SSR routes.
5. **Super Admin Telemetry & N+1 Elimination (`services/admin.service.ts`)**:
   - `getPlatformStats()` runs parallel `Promise.all` aggregations with single-pass `FILTER (WHERE ...)` metrics across `invoices` and `demo_requests` and derives MRR/expiring/active counts from a single `subscriptions` scan, eliminating 13 sequential round-trips and redundant full-table scans.
   - `getAllOrganizations()`, `getExpiringSubscriptions()`, and `getPlatformAddonsOverview()` use bulk `GROUP BY` / `Map` joins (`fetchOwnerProfilesMap`, `organization_id` aggregates) instead of per-tenant `N+1` `Promise.all` query loops, keeping `/admin` SSR well within AWS CloudFront origin timeouts (`0022_admin_perf_indexes.sql`).

---

### 26. Desktop Assistant Native Barcode Print Bridge & Dynamic Thermal Architecture (`lib/desktop-print.ts`, `utils/barcode.utils.ts`, `optical-manager-desktop-wa`)
1. **Local Windows Print Bridge (`127.0.0.1:47821`)**:
   - The Electron companion app (`optical-manager-desktop-wa`) exposes an embedded local HTTP server (`src/services/local-print-server.js`) with CORS and Chromium Private Network Access (`Access-Control-Allow-Private-Network: true`) headers, serving `/health`, `/printers`, `/print`, and `/test-print` cleanly for both offline and online counter printing.
   - Dual-mode `PrintEngine` (`src/services/print-engine.js`) supports **Engine A** direct Windows `winspool.drv` `RAW` byte spooling (`OpenPrinterW`/`WritePrinter` for TSPL2/ZPL2 thermal commands) and **Engine B** hidden Electron `BrowserWindow` silent exact-millimeter printing (`silent: true`, `margins: { marginType: "none" }`, `scaleFactor: 100`, exact micron `pageSize`) across any Windows thermal, inkjet, or laser printer.
2. **Isolated Cloud Print Relay (`PRINT_PENDING`)**:
   - `supabase-bridge.js` handles `status = "PRINT_PENDING"` (`template_key = "PRINT_JOB"`) rows before `PENDING` WhatsApp messages in `whatsapp_dispatch_queue`, strictly keeping `baileys-engine.js` and WhatsApp messaging completely isolated.
3. **Dynamic Multi-Preset TSPL2, ZPL2 & Vector PDF Barcode Engine**:
   - Removed all legacy `81×12 mm` hardcoding across `LABEL_SPECS["100x15 mm (D-Gum Flap Tag)"]`, `generateOpticalTagTSPL`, `generateBulkOpticalTagsTSPL`, `BarcodeDesignerModal.tsx`, and `PurchaseBulkBarcodeModal.tsx`.
   - `generateBulkOpticalTagsTSPL`, `generateBulkOpticalTagsZPL`, and `resolvePrintPageDimensionsMm` dynamically calculate `SIZE`, dot coordinates (`203` vs `300` DPI), and multi-column (`2-Up`/`3-Up`) pitches across all 12 label presets without altering any existing visual label/barcode HTML format.
   - `lib/barcode-pdf.ts` (`generateBulkBarcodesPdfBytes`, `downloadBulkBarcodesPdf`, `computePdfSheetGridLayout`) powers **Download PDF** in `PurchaseBulkBarcodeModal.tsx`, rendering vector Code 128/Code 39 bars via `jsPDF` locked to 1:1 physical millimeter dimensions across both Continuous Thermal Rolls (1-Up, 2-Up, 3-Up) and A4/A5 multi-page sticker sheets.

---

### 27. Inter-Store Stock Transfer & Two-Phase Receipt Approval Engine (`services/stock-transfer.service.ts`)
- **Transactional Dispatch (`PENDING`)**: `createStockTransfer` acquires `FOR UPDATE` row locks on source `inventory` rows, captures 1:1 optical companion attributes (`frame_details`, `sunglass_details`, `lens_details`, `contact_lens_details`, `accessory_details`) into `stock_transfer_items.spec_snapshot`, decrements source stock, and inserts `TRANSFER_OUT` rows in `stock_movements`.
- **Transactional Approval & Restoration**: `approveStockTransfer` guards concurrent double-clicks with `WHERE status = 'PENDING'`, upserts/clones items + optical companion details into the receiving branch, and logs `TRANSFER_IN`. `rejectOrCancelStockTransfer` restores source stock and logs `RETURN`.
- **Sidebar & Notification Architecture**: `app/(dashboard)/shop/layout.tsx` queries `getPendingIncomingTransferCount` (1.5s timeout-resilient) to show live pending receipt badges on **Inventory -> Stock Transfers** in `Sidebar.tsx` and on the **Stock Received** button inside `StockTransferClient.tsx`.

---

### 28. Store Taxation Mode Resolution & Inclusive GST Integrity (`utils/shop-settings.ts`, `NewInvoiceForm.tsx`, `EditOrderForm.tsx`, `InvoiceDocument.tsx`)
- **Resilient Shop Settings Unwrapping (`parseShopSettings`, `resolveShopTaxRule`)**: Safely unwraps `shops.settings` whether stored as a JSONB object, stringified JSON, or character-indexed object across server pages (`app/(dashboard)/shop/invoices/new/page.tsx`, `app/(dashboard)/shop/orders/[id]/edit/page.tsx`), settings/shop actions (`actions/shop-settings.actions.ts`, `actions/shop.actions.ts`), invoice number generators (`services/invoice.service.ts`), and offline IndexedDB sync (`offlineDB.cached_shop_profile`).
- **Default GST Mode Enforcement**: Stores configured with `settings.taxationLogic === "inclusive"` automatically initialize `NewInvoiceForm` and `EditOrderForm` with `taxRule = "INCLUDE"` so inventory selling prices already containing GST are never marked up with extra GST during checkout or editing (while preserving `"EXCLUDE"` defaults for exclusive/unconfigured stores).
- **Synced Inclusive Invoice Rendering (`isNetTaxableSubtotalInvoice`, `resolveInvoiceLineDisplay`)**: `InvoiceDocument.tsx` (both Invoice and Order Form/Receipt modes) and `EditOrderForm.tsx` detect Drishti-synced invoices whose `subtotal` already stores post-discount taxable value so discounts are never subtracted twice and totals reconcile cleanly with `roundOff = 0.00`.
- **Entered Price Preservation & Upward Rupee Round-Off (`NewInvoiceForm.tsx`, `lib/invoice-product-helpers.ts`, `actions/patient.actions.ts`, `app/api/sync/offline-invoices/route.ts`)**: When editing a line item's `rowTotal` on an already-priced row, `recalculateInvoiceLineItem` preserves the user's entered `sellingPrice` / `unitPrice` (absorbing any adjustment into `discountAmount`/`discountPercent`) instead of back-calculating a mutated price (e.g., `2988` → `2987.78`). Final invoice totals across client checkout, server creation, and offline sync smartly round **up** to the nearest higher whole rupee via `roundUpToNearestRupee` (paise-normalized to prevent floating-point phantom `+₹1` rounding) and surface a `Round Off` line in the billing summary whenever `roundOff > 0`.
- **Internal Store Nickname Segregation (`getShopNickname`, `getInternalShopDisplayName`)**: Stores can configure `shops.settings.nickname` from Owner Store Management (`OwnerShopsClient`, `OutletConfigurePanel`, `ShopManagerSettings`) and Shop Details (`SettingsPageClient`). Internal CRM panes (store cards, `ShopLayoutClient`/`Sidebar`/`Topbar`, owner branch switchers, customer branch badges, and stock transfer branch selectors) display `nickname || name`, while all customer-facing documents (`InvoiceDocument`, `PrescriptionPrintDocument`, `/share/*`), public booking (`/book/[slug]`), barcodes, emails, and WhatsApp notifications continue using the legal registered `shops.name`.

---

### 29. Optical Lens Fitting Job Card Engine (`services/lens-fitting.service.ts`, `lib/lens-fitting-utils.ts`, `components/shop/LensFittingForm.tsx`)
- **Lens Order Detection (`isLensLineItem`, `hasLensProductInOrder`)**: Detects orders containing spectacle/ophthalmic lens items (`LENS` category or lens descriptors such as index/coating/brand terms while excluding frames, sunglasses, solutions, and accessories) during `getOrdersPaginated` and `QuickEditModal`.
- **Transactional Job Card Persistence (`upsertLensFittingRecord`, `saveLensFittingAction`)**: Atomically upserts 1:1 `lens_fittings` (`onConflictDoUpdate` on `invoice_id`) and replaces child `lens_fitting_items`, computes totals via `computeLensFittingTotals`, enforces sister-branch read-only & RBAC checks, and optionally synchronizes `invoices.fulfillmentStatus` (`PROCESSING` / `READY` / `DELIVERED`).

---

### 30. Custom / Non-Inventory Product Order Booking Policy (`lib/order-inventory-policy.ts`, `services/customization.service.ts`)
- **Configurable Org/Shop Toggle (`sales.allow_custom_product_order`)**: Configured in `/owner/settings/customization` under **Sales & Orders** (default `true` for full backwards compatibility; supports both Organization-wide defaults and per-Shop overrides via `getAllowCustomProductOrder`).
- **Dual Client + Server Enforcement (`NewInvoiceForm.tsx`, `actions/patient.actions.ts`)**: When turned OFF, `validateOrderItemAgainstInventoryPolicy` blocks booking non-inventory (`inventoryId === null`) or out-of-stock/insufficient-stock items on `/shop/invoices/new` and inside `registerPatientAndInvoiceAction`. Additionally, `validateFirstColumnProductIdentifier` requires a first-column barcode/product code/inventory selection on all non-lens categories while allowing blank first-column entries exclusively for **Lenses** (`isExemptCustomLensCategory`).

---

### 31. Zero-Flicker Scoped User UI Preference Persistence (`lib/ui-preferences.ts`, `lib/ui-preferences-server.ts`)
- **Shop & Org Scoped Cookie (`om_ui_prefs`)**: Persists user selections per store (`shop:<shopId>`) and per organization (`org:<orgId>`) in a compact, sanitized, LRU-capped cookie readable directly on SSR via `getServerScopedPreference` and updated synchronously on client selection via `saveClientUiPreference` (zero hydration flash, zero extra round-trips).
- **Precedence (`resolveEffectivePreference`)**: Explicit URL query param -> remembered user preference for that store/org -> system/store default. Applied across Orders (`/shop/orders`), Shop Dashboard (`/shop/dashboard`), Shop Analytics (`/shop/analytics`), Owner Dashboard (`/owner`), Owner Analytics (`/owner/analytics`), and New Invoice GST mode (`invoiceTaxRule`: `"EXCLUDE"` | `"INCLUDE"`).


---

## Cross-Store Inventory Switcher & Local Sync Isolation

- **Domain Scope & Tenant Authorization (`lib/inventory-store-scope.ts`, `lib/tenant-guard.ts`)**:
  - `resolveCrossStoreInventoryAccess` determines whether the store selector dropdown is shown (`orgShops.length > 1 && allowCrossStoreToggle`) and validates requested `shopId` parameters strictly against the user's organization branches.
  - `resolveAuthorizedInventoryShop` enforces multi-tenant isolation across `/api/inventory/list`, `/api/inventory/export`, `/shop/inventory/edit/[id]`, and mutating inventory server actions (`update*ItemAction`, `deleteInventoryItemAction`, `quickUpdateInventoryAction`), verifying `organizationId` ownership and checking product code uniqueness against the target item's own `shopId`.
- **Owner Customization Toggle (`services/customization.service.ts`, `components/owner/CustomizationSettingsClient.tsx`)**:
  - Organization-level setting `inventory.items["allow_cross_store_inventory_view"]` defaults to `true` (ON) for multi-store chains and is automatically hidden in `/owner/settings/customization` for single-store organizations (`shops.length <= 1`).
- **Strict Local IndexedDB Isolation (`components/shop/InventoryDashboardClient.tsx`)**:
  - Local offline sync (`offlineDB.cached_inventory`) remains strictly scoped to the user's own assigned `shopId` so multi-branch catalogs never bloat browser storage or freeze client PCs at scale.
  - Switching to another branch fetches paginated data and KPIs live from `/api/inventory/list?shopId=...` without writing to or reading from IndexedDB; if offline while viewing another branch, an explicit live-cloud-required banner is shown with a one-click return to the user's own store.


---

## B2B & B2C GST Excel Export & Classification Integrity

- **Strict B2B vs B2C Classification (`lib/gst-report-helpers.ts` -> `classifyGSTCustomer`)**:
  - Any invoice whose customer carries a non-placeholder GSTIN (`URP`, `UNREGISTERED`, `N/A`, `NA`, `NONE`, `NIL`, `NULL`, `-`, `0` excluded) is strictly classified as **B2B** (`isB2B = true`), preventing B2B customers with minor GSTIN format typos from leaking into B2C reports while preserving `isInvalidGstin` warnings for CA review.
- **2-Sheet B2B & B2C Excel Workbooks (`services/report.service.ts` -> `exportReportToExcel`)**:
  - **Sheet 1 (`B2B Invoices` / `B2C Invoices`)**: Invoice-level GST register with `Products Sold`, `Categories`, and `HSN Codes` summary columns alongside exact invoice totals (zero double-counting).
  - **Sheet 2 (`B2B Products & HSN` / `B2C Products & HSN`)**: Line-item breakdown with 1 row per product sold including `Product / Item Sold`, `Category` (resolved via `formatReportItemCategory` from `inventory.category` or HSN/description fallback for custom items), `HSN Code`, `Qty`, `Unit Rate (₹)`, `Discount (₹)`, `Taxable Value (₹)`, `GST Rate (%)`, `CGST (₹)`, `SGST (₹)`, `IGST (₹)`, `Total Tax (₹)`, and `Line Total (₹)`.


---

## Salesmen Report & Detailed Salesperson Ledger

- **Attribution Logic (`lib/salesmen-report.ts`)**:
  - Aggregates invoices strictly from `invoices.soldBy` (entered during billing), normalizing whitespace/casing (`normalizeSalespersonName`) and picking the most frequent capitalization (`resolvePreferredDisplayName`).
  - Never substitutes the logged-in store manager's name; blank/placeholder entries stay explicitly grouped under `Unassigned (No Staff Entered)` (`__unassigned__`).
- **Service & Exports (`services/report.service.ts`, `app/api/reports/export/route.ts`)**:
  - `getSalesmenReport()` aggregates total sales, invoice count, units sold, sales share %, average bill, discount, tax, collected, and balance due per salesperson across the selected period.
  - `getSalespersonDetailReport()` returns the full invoice ledger, itemized line items (with `Category` and `HSN Code`), category breakdown, and payment mode breakdown.
  - Supports Excel (`.xlsx`) and CSV exports for both `type=salesmen` (summary) and `type=salesperson&salesperson=<key>` (2-sheet workbook: Invoices + Products Sold Breakdown).
- **Shop & Owner Routes**:
  - Summary tab under **Reports -> Representative -> Salesmen Report** on both `/shop/reports` and `/owner/reports` (with branch switcher support on Owner).
  - Clickable salesperson rows open dedicated detail pages at `/shop/reports/salesmen/[name]` and `/owner/reports/salesmen/[name]` with period filtering, Invoice/Itemized view toggle, **Export Excel (.xlsx)**, and **Export PDF** (`window.print()` with `print:hidden` chrome isolation).


---

## Customer Mobile Number Requirement on Invoices (`invoice_require_customer_phone`)

- **Customization Setting (`services/customization.service.ts`)**:
  - Added `invoices.items["invoice_require_customer_phone"]` (**"Require Customer Mobile Number on Invoices"**, `scope: "all"`, **`enabled: true` by default**).
  - Because `getCustomizationSettings()` deep-merges `DEFAULT_CUSTOMIZATION_CONFIG` with persisted organization/shop settings, all existing and newly created organizations automatically default to `true` (ON), while allowing organization-wide or per-shop overrides.
- **Shared Validation & Schema (`lib/invoice-customer-policy.ts`, `utils/validators.ts`)**:
  - `validateInvoiceCustomerPhone(rawPhone, requirePhone)` enforces 10-digit mobile numbers when `requirePhone` is `true`, permits empty/null phone when `false`, and still rejects malformed partial numbers if non-empty.
  - `buildPatientVisitSchema(requireCustomerPhone)` toggles between `patientVisitSchema` (strict) and `patientVisitOptionalPhoneSchema` (nullable/empty phone).
- **Server & Offline Sync Enforcement (`actions/patient.actions.ts`, `app/api/sync/offline-invoices/route.ts`, `components/shop/NewInvoiceForm.tsx`)**:
  - `registerPatientAndInvoiceAction` and `/api/sync/offline-invoices` resolve `getRequireCustomerPhoneOnInvoice(orgId, shopId)`, skip `findOrgCustomerByPhoneAndName` when phone is omitted (preventing false customer merges), and persist `customers.phone = null` cleanly.
  - `/shop/invoices/new` passes `requireCustomerPhone` to `NewInvoiceForm` to display `*` vs `(Optional)` and enforce matching client-side validation.


---

## Large-Desktop Responsive Display Scaling (`app/globals.css`)

- **Zero Impact Below `1680px`**: `--ui-scale` defaults to `1` (`html { font-size: 16px }`), keeping all mobile, tablet, and 13"–15" laptop views pixel-for-pixel identical to baseline.
- **Stepped Large-Monitor Multiplier (`@media screen` Only)**:
  - `1680px–1919px`: `--ui-scale: 1.0625` (`17px` root, `+6.25%`)
  - `1920px–2239px`: `--ui-scale: 1.125` (`18px` root, `+12.5%`)
  - `2240px–2559px`: `--ui-scale: 1.1875` (`19px` root, `+18.75%`)
  - `≥ 2560px`: `--ui-scale: 1.25` (`20px` root cap, `+25%`)
- **Lockstep Arbitrary Tiny-`px` Scaling**: Scales Tailwind v4's fixed-pixel utilities (`.text-\[9px\]`, `.text-\[9\.5px\]`, `.text-\[10px\]`, `.text-\[10\.5px\]`, `.text-\[11px\]`, `.text-\[13px\]`) via `calc(<px> * var(--ui-scale))` on `≥ 1680px` screens without `!important` and guarded with `:not([class*="sm:text-"])...` so responsive breakpoint overrides (`sm:text-xs`, `md:text-sm`, etc.) remain intact.
- **Proportional Container Widening**: Scales fixed-pixel workspace wrappers (`.max-w-\[1300px\]`, `.max-w-\[1380px\]`, `.max-w-\[1400px\]`, `.max-w-\[1440px\]`, `.max-w-\[1520px\]`) by `var(--ui-scale)` on `≥ 1680px` screens so enlarged tables and cards breathe naturally without squeezed columns or excessive dead gutters.
- **Preview & Print Isolation**: Locks `--ui-scale: 1` inside on-screen physical document/label previews (`#invoice-print-area`, `[data-shared-canvas="true"]`, `[data-fixed-scale]`), and `@media print` explicitly resets `--ui-scale: 1 !important` and locks `html, body { font-size: 16px !important; }` so thermal labels, barcode stickers, and A4 invoices are unaffected.
- **Accessibility Brace Fix**: Moved `@media (prefers-reduced-motion: reduce)` out of `@media print` to top-level scope so reduced-motion preference works properly on screen.


---

## Industrial Crisp Contrast UI Theme (`app/globals.css`)

- **3-Tier Slate Border Hierarchy (Replaces Flattened `#E5E7EB` Override)**:
  - Tier 1 (inner subtle dividers, `.border-slate-100`, `.divide-slate-100`): `#D8E0EA`.
  - Tier 2 (card/panel/layout boundaries, `.border-slate-200*`, `.border-border`, `--border`, `--sidebar-border`): `#C1CCD9`.
  - Tier 3 (form inputs, selects, strong controls, `.border-slate-300`, `--input`): `#9FB0C4`.
  - All overrides use `:not([data-admin-theme="dark"] *)` so the dark admin console stays completely preserved.
- **Surface Separation & Table Readability**:
  - App canvas updated to `#EDF1F6` (Shop & Owner shells aligned) so pure `#FFFFFF` cards (`box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05)`) stand out crisply on budget counter LCD monitors viewed straight-on.
  - Table headers (`thead`, `thead th`) darkened to `#E5ECF4` with `#BAC7D6` borders and `#1E293B` text; row hover uses `#EFF5FF`.
  - `@media print` remains pure `#FFFFFF` with zero canvas tinting.


---

## Bill-to-Bill Inter-Branch Cost-Price GST Billing (`enable_bill_to_bill`)

- **Feature Gate & Multi-Branch Selection (`services/customization.service.ts`, `components/owner/CustomizationSettingsClient.tsx`)**:
  - Added `invoices.items["enable_bill_to_bill"]` (`scope: "org_only"`, **`enabled: false` by default**, `enabledShopIds: []`) with inline multi-select branch chips (`Select All` / `Clear` + individual store chips) so Owners enable Bill-to-Bill strictly for chosen branches in one click.
  - `isBillToBillEnabledForShop(organizationId, shopId)` gates both the **Orders dropdown** (`OrderHeaderActions.tsx`), the **Stock Transfers header** (`StockTransferClient.tsx`), the server page (`/shop/invoices/bill-to-bill`), and the mutating Server Action (`createBillToBillInvoiceAction`).
- **Dedicated Page & Reusable Primitives (`/shop/invoices/bill-to-bill`, `components/shop/BillToBillForm.tsx`, `lib/bill-to-bill-helpers.ts`)**:
  - Zero DB migrations; reuses `invoices`, `invoice_items`, `orders`, `receipts`, `stock_movements`, `generateInvoiceNumber()`, `InvoiceDocument`, `handleEnterKeyNavigation`, and `gstin.ts` state detection.
  - Defaults to `GST: Included` (remembered per shop via `billToBillTaxRule` in `om_ui_prefs`) and `FULL` / `BANK_TRANSFER` payment; auto-populates `inventory.costPrice` and highlights missing/zero cost rows in amber (blocking submit until rate > 0).
  - Deduplicates B2B buyer rows in `customers` by `(organizationId, normalized GSTIN)` (or `(shopId, normalized fullName)` when GSTIN is blank), deducts stock atomically from the billing branch, backs out tax-exclusive base rate/subtotal when `INCLUDE` is active so `InvoiceDocument` and GSTR-1 reconcile exactly, and creates zero auto-entry on the receiving branch.


---

## Lens Fitting Access Across All Orders & Sister Branches

- **Universal Quick Action Availability (`app/(dashboard)/shop/orders/QuickEditModal.tsx`)**:
  - The **Lens Fitting Job Card** action card is rendered on all orders in the Quick Action modal so staff can open or create a fitting job card for any order (including frame-only, custom lens, or consultation orders).
- **Unrestricted Organization-Wide Access (`utils/permissions.ts`, `app/(dashboard)/shop/orders/[id]/lens-fitting/page.tsx`, `actions/lens-fitting.actions.ts`, `services/lens-fitting.service.ts`)**:
  - Lens Fitting (`/shop/orders/[id]/lens-fitting` and `saveLensFittingAction`) has no module-permission (`sales`, `edit_orders`, `switch_branches`) or branch restrictions: any active authenticated user within the organization can view, create, and update lens fitting job cards across any branch order in their organization while preserving strict `organizationId` tenant isolation.


---

## Branch-Switching Read/Write Permissions (`switch_branches`)

- **Full Sister-Branch Read & Write (`lib/tenant-guard.ts`, `actions/order.actions.ts`, `services/auth.service.ts`)**:
  - When a `SHOP_MANAGER` has `permissions.switch_branches === true`, switching branches via the topbar dropdown sets their active `user.shopId` to the selected sister branch (while keeping `user.homeShopId` locked to their permanent home branch for offline IndexedDB isolation).
  - `resolveAuthorizedShop`, `assertEntityAccess`, `getInvoiceAccessCondition`, and order edit/delete/restore actions (`editOrderDetailsAction`, `deleteOrderAction`, `restoreOrderAction`) grant full read/write access across all branches belonging to `user.organizationId` when `canUserSwitchBranches(user)` is `true`, while continuing to isolate managers without `switch_branches` to their own `shopId` and rejecting all foreign-organization access.


---

## Bill-to-Bill Branch & Party Auto-Suggest Search

- **Inline Party & Branch Search (`components/shop/BillToBillForm.tsx`)**:
  - Removed the separate `Select branch to auto-fill...` header dropdown on the `TO (RECEIVING BRANCH / B2B PARTY)` card.
  - Replaced it with a unified inline auto-suggest search directly inside the **Branch / Party Name** field:
    - Matches sister branches (`siblingBranches`) locally by name, display nickname, GSTIN, phone, or address (even on initial focus).
    - Queries `/api/search?q=...&shopId=...` (customers/parties) and `/api/vendors/search?q=...` (saved vendors) in parallel with 220ms debounce and `AbortController` cancellation (`fullName`/`name`, `phone`, `gstin`, `registrationId`).
    - Supports full keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`) and auto-fills `Name`, `GSTIN`, `Phone`, `Address`, `City`, `State`, and `PIN Code` upon selection.
