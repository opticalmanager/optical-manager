# API Endpoints Documentation

Optical Manager exposes RESTful API endpoints for data exporting, inventory quick search, global search, and public appointment booking.

---

## Endpoint Inventory

### 1. CSV Data Export APIs

#### `GET /api/orders/export`
- **Description**: Generates and downloads a CSV spreadsheet of orders and customer billing history matching the active multi-criteria filters. Supports smart search across order numbers, invoice numbers, customer names, mobile phone numbers, and product SKU/descriptions.
- **Query Parameters**:
  - `search` (optional): Free-text multi-criteria search keyword (strips leading `#`, matches digits or text).
  - `tab` (optional): `ALL` | `PAID` | `PARTIALLY_PAID` | `UNPAID`.
  - `timeframe`: `24h` | `yesterday` | `7d` | `30d` | `90d` | `12m` | `ytd` | `all` (bypassed for all-time matching when `search` is provided).
  - `filter` (optional): `ALL` | `DELIVERED` | `PENDING` | `READY` | `PROCESSING` | `ON_HOLD` | `DELAYED`.
  - `paymentMethod` (optional): `ALL` | `CASH` | `UPI` | `CARD` | `BANK_TRANSFER`.
  - `hasDues` (optional): `true` (filters orders with outstanding balance where `balanceDue > 0`).
- **Response**: `200 OK` with `Content-Type: text/csv` download header.

#### `GET /api/reports/export`
- **Description**: Exports detailed financial revenue reports, CA-standard GST statutory registers (GSTR-1 & GSTR-3B compliant), payment collections, day-wise ledgers, inventory valuation, and single-day customer transaction reports into either formatted Excel (`.xlsx`) or statutory CSV with UTF-8 BOM (`\uFEFF`). Automatically escapes potential formula injection characters (`=`, `+`, `-`, `@`) using `sanitizeCSVValue`. Uses live production URLs (`https://www.opticalmanager.in/share/invoice/[uuid]`) for public bill links and unambiguous `Date of Sale` (`DD-MMM-YYYY`) formatting to eliminate Excel cell overflow (`########`).
- **Query Parameters**:
  - `type`:
    - `all` / `gst-all` / `invoices`: Consolidated Master GST Register exporting ALL invoices (both B2B registered party sales and B2C retail consumer sales) in a single unified ledger with party classification badges.
    - `b2b`: Statutory B2B Invoices register with Recipient GSTIN, Place of Supply, Taxable value, CGST/SGST/IGST splits, and live public invoice share links (`https://www.opticalmanager.in/share/invoice/[uuid]`).
    - `b2c`: Retail B2C consumer invoices register with B2C-Large vs B2C-Small classification and tax breakdowns.
    - `gstr1` / `gstr1-portal`: Exact column layout matching the official GST Portal offline utility tool (Table 4A).
    - `hsn`: Statutory Table 12 HSN/SAC summary grouped by optical commodity codes (9003, 9004, 9001, etc.) with UQC units and tax splits.
    - `creditnotes`: Statutory Table 9A/9B credit notes register issued for sales returns and refunds.
    - `docsummary`: Statutory Table 13 document serial number continuity audit with sequence gap detection.
    - `sales`: Sales summary ledger.
    - `items`: Item-wise sales report.
    - `inventory`: Complete stock valuation and inventory health.
    - `payments`: Customer payment receipt collection register.
    - `appointments`: Patient optometry recall and visit log.
    - `daywise`: Daily settlement ledger with cash/UPI/card breakdowns.
    - `daily`: Single-day itemized customer transaction ledger.
    - `dues`: Accounts receivable and overdue balance aging.
    - `deadstock`: Zero-movement inventory audit for capital recovery.
  - `format` (optional): `xlsx` (default for UI downloads; formatted OpenXML spreadsheet with auto-calculated responsive column spacing) or `csv` (UTF-8 with BOM).
  - `from` (optional): Start date string (`YYYY-MM-DD`).
  - `to` (optional): End date string (`YYYY-MM-DD`).
  - `date` (optional): Specific date string (`YYYY-MM-DD`) for `type=daily` single-day customer transaction ledger export.
  - `shopId` (optional): Target store branch ID. For store owners (`OWNER`) and super administrators, defaults to `"all"` for consolidated multi-branch audits or accepts a specific branch UUID.
- **Response**: `200 OK` with either `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` (for `format=xlsx`) or `text/csv; charset=utf-8` (for `format=csv`) download headers and dynamic date-stamped filename (e.g. `All-Invoices-GST-Register-2026-10-01-to-2026-10-31.xlsx`).

---

### 2. POS & Global Search APIs

#### `GET /api/inventory/check-code`
- **Description**: Real-time uniqueness verification endpoint for product codes within the authenticated user's organization or scoped to a specific vendor.
- **Query Parameters**:
  - `code`: Product code string to check for uniqueness.
  - `vendor` / `vendorName` (optional): Vendor name to scope code uniqueness per vendor.
  - `excludeId` (optional): Inventory item ID to exclude from duplicate checks (used when editing existing items).
- **Authentication**: Session authenticated via `getCurrentUser()`.
- **Response**: `200 OK` JSON `{ exists: boolean }`.

#### `GET /api/inventory/search`
- **Description**: Fast dynamic search endpoint for POS checkout, invoice generation, and purchase bill ingestion.
- **Query Parameters**:
  - `q`: Search query string (`productCode`, `productName`, `name`, `brand`, `model`, `sku`).
  - `vendor` (optional): Vendor name to prioritize/filter items associated with the selected vendor.
- **Response**: `200 OK` JSON array of matching inventory items with stock levels and prices.

#### `GET /api/search`
- **Description**: Omnibox global search endpoint querying customers, orders, inventory SKUs, and appointments simultaneously.
- **Query Parameters**:
  - `q`: Global search keyword.
- **Response**: `200 OK` JSON object grouped by entity type.

---

### 2.1. Inward Supply & Purchase Ingestion APIs

#### `POST /api/purchases`
- **Description**: Dedicated immutable REST endpoint for recording purchase orders (`status: "COMPLETED"`) and saving draft bills (`status: "DRAFT"`). Eliminates Next.js `"Failed to find Server Action"` hash-mismatch errors during active client sessions or background redeployments.
- **Payload**: Full `PurchaseOrderFormValues` structure containing `shopId`, `purchaseNumber`, `purchaseDate`, `vendorId`, `vendorName`, `vendorGstin`, `taxRule`, `taxType`, `roundOff`, `notes`, `status`, and `items` array with serial numbers, unit costs, GST breakdowns, and quantities.
- **Processing Logic**:
  - Validates active user session and RBAC permission (`user.permissions.purchases !== false`).
  - **Multi-Branch Owner Session Resolution**: Automatically resolves target shop ID if `user.shopId` is null (e.g. for store owners viewing branch accounts or when cookies time out), safely matching `body.shopId` or fallback organization outlets.
  - **Defensive Number & String Sanitization**: Cleans currency symbols, commas, and NaN edge cases across `quantity`, `unitPrice`, `basePrice`, `cgstAmount`, `sgstAmount`, `igstAmount`, and `totalPurchasePrice` before schema validation.
  - Auto-resolves or creates vendor records in `vendors` table.
  - Generates deterministic sequential shop SKUs via `getNextSkuSequenceBatch`.
  - Atomic stock updates and audit logging via `createPurchaseOrder` in `services/purchase.service.ts`.
  - Automatically revalidates paths `/shop/purchases` and `/shop/inventory`.
- **Response**: `200 OK` JSON `{ success: boolean, message: string, purchaseId?: string }`.

---

### 3. Public Patient & Authentication APIs

#### `GET /api/auth/callback`
- **Description**: Handles Supabase OAuth and magic link authentication callbacks, setting SSR session cookies and redirecting to `/shop/dashboard` or `/onboarding`.

#### `POST /api/auth/logout` & `GET /api/auth/logout`
- **Description**: Robust cloud & session logout handler that invalidates Supabase authentication tokens, explicitly destroys server cookies (`opt_session_profile`, `active_shop_context_id`, and `sb-*-auth-token`), and redirects to the landing page `/`.

#### `GET /book/[slug]`
- **Description**: Public store appointment booking interface for patients to view branch locations, operating hours, and schedule consultations.
- **Slug Resolution**: Dynamically matches organization by `organizations.slug` (or `organizations.id` if UUID), prioritizing active accounts with associated user profiles over legacy or archived organizations.
- **Branch Scoping**: Automatically retrieves and displays active store branches (`where(and(eq(shops.organizationId, org.id), eq(shops.isActive, true)))`) with authentic branch names, addresses, and contact numbers.
- **Submission Action**: `submitAppointmentAction` persists booking records scoped to the selected `shopId` and `organizationId`, with automatic cache revalidation for `/shop/appointments` and `/shop/dashboard`.

---

### 3.0. Public SEO / GEO / AEO Discovery Routes

All three are generated by Next.js metadata route conventions and are **not** authenticated. `sitemap.xml` and `robots.txt` are excluded by the `proxy.ts` matcher; `/llms.txt` is **not**, so it carries an explicit `publicRoutes` allowlist entry.

#### `GET /sitemap.xml` (`app/sitemap.ts`)
- **Description**: Lists every public marketing URL derived from `PUBLIC_ROUTES` in `lib/seo/site.ts` (`/`, `/how-it-works`, `/pricing`, `/faq`, `/about`, `/privacy-policy`, `/terms-of-service`) with absolute `https://` locs, per-route `changeFrequency` and `priority`.
- **`lastModified`**: Fixed `CONTENT_LAST_MODIFIED` date — never `new Date()`, which is a known crawl-budget anti-pattern.

#### `GET /robots.txt` (`app/robots.ts`)
- **Description**: Allows all crawlers on `/` while disallowing `/api/`, `/admin/`, `/shop/`, `/owner/`, `/login`, `/signup`, `/forgot-password`, `/reset-password` and `/offline`. Explicitly allows AI answer-engine agents (`GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, `ClaudeBot`, `Claude-User`, `Google-Extended`, `Applebot-Extended`) on the same terms. Emits `Sitemap:` and `Host:` directives.

#### `GET /llms.txt` (`app/llms.txt/route.ts`)
- **Description**: Plain-text GEO/AEO index following the llmstxt.org convention — product summary, key facts (pricing, market, hardware, contact), page list and the full FAQ.
- **Page list**: Emitted as `- [label](absoluteUrl)` markdown links from `PUBLIC_ROUTES`, using each route's `label` field and the `absoluteUrl()` helper — so the list can never drift from `app/sitemap.ts`.
- **FAQ**: Emits every entry from `ALL_FAQ` (not just the `LANDING_FAQ` subset), plus the four `HOW_IT_WORKS` steps, giving answer engines the complete long-tail question set in one fetch.
- **Response**: `200`, `content-type: text/plain; charset=utf-8`, `cache-control: public, max-age=0, s-maxage=86400` (`revalidate = 86400`).

#### `GET /opengraph-image` & `GET /twitter-image` (`app/opengraph-image.tsx`, `app/twitter-image.tsx`)
- **Description**: Statically generated 1200×630 PNG social cards rendered by `lib/seo/og-image.tsx` via `next/og` `ImageResponse`. Generated at build time and cached, so they add zero runtime cost. Because file-based metadata outranks the metadata object, `openGraph.images` / `twitter.images` are never declared in metadata.

---

### 3.1. Public Document Sharing & Customer Self-Service Routes

#### `GET /share/invoice/[id]`
- **Description**: Public zero-authentication portal for retail customers to view, print, and download official A4 Tax Invoices.
- **Identifier Resolution**: Accepts invoice UUID or human-readable invoice number (`INV-shopNum-YYYY-NNNN`).
- **Query Parameters**:
  - `mode` / `type` / `view` (optional): Set to `"RECEIPT"` to render the booking order form & payment receipt layout instead of the tax invoice.
- **Features**: Interactive zoom controls, multi-touch pinch-to-zoom for mobile/tablet, vector 300 DPI PDF generation with standardized naming (`[StoreName]_[DocNumber].pdf`).

#### `GET /share/receipt/[id]` & `GET /share/order/[id]`
- **Description**: Dedicated public zero-authentication portals for retail customers to inspect optical booking details, clinical Rx prescription powers (OD/OS), advance payments, pending balance, and estimated delivery dates.
- **Identifier Resolution**: Multi-level resolution against receipt ID/number, order ID/number, or invoice ID/number with automated fallback receipt synthesis for zero-advance bookings.
- **Features**: Live clinical optometry Rx grid (SPH, CYL, AXIS, ADD, NV, CADD, PD), payment transaction details, responsive mobile viewing, and 1-click PDF download.

#### `GET /share/prescription/[id]`
- **Description**: Public zero-authentication portal rendering standalone clinical A4 Eye Prescriptions (OD/OS distance & near optical powers, doctor attribution, optional price-free frame/lens specifications, and clinical advisory notes) with zero financial or billing amounts exposed.
- **Identifier Resolution**: Strict UUID lookup via `getPublicPrescriptionDocumentData` against `invoices.id`, `receipts.id`, `orders.id`, or `prescriptions.id` with visit-matched Distance/Near grouping (`resolveOrderPrescriptionPair`).
- **Features**: Fit-to-width mobile pinch-to-zoom viewer (`ResponsiveDocumentStage`), social review engagement pills (`showOnPrescriptions`), direct Print button, and A4 PDF export (`exportElementToA4Pdf`).

#### Prescription Template Server Action (`actions/shop-settings.actions.ts`)
- **Action**: `updateShopDocumentTemplatesAction(shopId, payload)`
- **Description**: Persists Clinical Eye Prescription print visibility toggles (`printRxShowEyewearDetails`, `printRxShowMedicalHistory`, `printRxShowDoctorSignature`, `printRxShowGstin`, `prescriptionAdvisoryNote`) into `shops.settings.documentTemplates` and `customization.invoices.items` without modifying Order Form or Tax Invoice settings, revalidating `/shop/settings`, `/shop/orders`, and `/shop/prescriptions`.

---

#### Shorthand Route Normalizer (`proxy.ts`)
- **Description**: Middleware normalizes root-level convenience endpoints (`/setting`, `/settings`, `/inventory`, `/orders`, `/customers`, `/patients`, `/reports`, `/analytics`, `/purchases`, `/returns`, `/appointments`, `/support`, `/dashboard`) to their canonical workspace routes based on the authenticated session role (`/owner/*` vs `/shop/*`), enforcing authorization guards on destination pages.

#### Server Action Authorization Guards (`actions/*.actions.ts`)
- **Description**: Mutating Server Actions enforce `hasModulePermission(user, moduleKey)` checks to prevent unauthorized data updates (e.g. `updateShopProfileAction` and `updateShopSettingsConfigAction` enforce `"settings"` permission). Returns `{ success: false, message: "Access denied." }` when unauthorized.

---

### 4. Offline Databank & Cloud Sync APIs

#### `GET /api/offline/customers`
- **Description**: Safely returns all customer profiles scoped to the authenticated user's active `shopId` (or all organization customers if `OWNER` without a specific shop) for local IndexedDB cache warming. Includes clinical medical history fields (`chiefComplaint`, `familyHistory`, `systemicIllness`, `allergies`).
- **Authentication**: Resilient auth via `getCurrentUser()` from `services/auth.service` supporting both `SHOP_MANAGER` and `OWNER` roles with cookie and token fallback.
- **Response**: `200 OK` JSON containing `{ shopId, customers: [...], timestamp }`.

#### `GET /api/offline/inventory`
- **Description**: Returns all active inventory items scoped to the authenticated user's active `shopId` (or all organization inventory if `OWNER` without a specific shop) for local IndexedDB cache warming.
- **Authentication**: Resilient auth via `getCurrentUser()` from `services/auth.service` supporting both `SHOP_MANAGER` and `OWNER` roles with cookie and token fallback.
- **Response**: `200 OK` JSON containing `{ shopId, inventory: [...], timestamp }`.

#### `GET /api/offline/sync-all`
- **Description**: High-performance unified offline databank export powering client-side IndexedDB caching. Authenticated via resilient `getCurrentUser()`. Dynamically adapts query scoping based on the user's authenticated role:
  - **`OWNER`**: Organization-wide multi-branch aggregation across all physical outlets (`organizationId`). Queries and exports all customers, inventory items, appointments, recent orders, invoices, and sales returns across all stores. Also bundles organization metadata, brand logo, full branch outlets directory (with GSTIN, CIN, MSME, bank accounts, and settings), appointment configuration rules, and active SaaS subscription tiers.
  - **`SHOP_MANAGER`**: Strictly scoped to the manager's assigned branch (`shopId`) and parent `organizationId` for tenant security and memory efficiency.
- **Query Parameters**:
  - `since` (Optional): ISO 8601 timestamp (e.g. `2026-09-11T05:30:00.000Z`). When provided, executes incremental/delta sync returning only records updated after this timestamp via `gt(table.updatedAt, sinceDate)`, saving client bandwidth and eliminating redundant IndexedDB rewrites.
- **Authentication**: Mandatory authenticated session with active shop manager or owner profile.
- **Response Structure**: `200 OK` JSON:
  - `success`: `true`
  - `isIncremental`: `boolean`
  - `shopId`: Active store identifier (or `"owner-all-shops"` when viewing multi-branch organization level).
  - `organizationId`: Parent organization UUID.
  - `shop`: Active branch profile, invoice terms, receipt headers/footers, and WhatsApp notification templates.
  - `organization`: Full organization entity containing `email`, `phone`, `address`, `logoUrl`, `shops` (all physical branch outlets with settings, contact info, and tax IDs), `appointmentConfig` (store hours, slot intervals, booking buffers), and `subscription` (plan status, cycle, limits).
  - `customers`: Array of customer profiles with DOB, contact details, and store credits.
  - `inventory`: Catalog of frames, lenses, contacts, and accessories with stock levels and GST slabs.
  - `appointments`: Scheduled and past appointments with patient associations and doctor details.
  - `orders`: Prescription sales orders with fulfillment status, items, and prescription links.
  - `invoices`: Tax invoices with payment receipts, tax breakdowns, and balance tracking.
  - `returns`: Sales returns and credit notes with itemized restock status.
  - `timestamp`: Current sync ISO timestamp saved as `lastSyncTimestamp` in client IndexedDB.

#### `GET /api/offline/ping` & `HEAD /api/offline/ping`
- **Description**: Zero-overhead lightweight probe endpoint used by the client-side `OfflineProvider` and service worker to verify active internet/server and database connectivity.
- **Query Parameters**:
  - `db=1` (Optional): Executes an end-to-end database probe (`SELECT 1`) with an extended 3,500ms timeout race to accommodate server cold-start compilation and Supabase pooler TLS handshakes without tripping false-offline states.
- **Client Resilience**: `OfflineProvider` performs a graceful 1,200ms retry during initial app mount before declaring offline, preventing UI flashing.
- **Response**: `200 OK` JSON `{ status: "ok", timestamp }` with `Cache-Control: no-store` headers.

#### `POST /api/sync/offline-invoices`
- **Description**: Batch cloud reconciliation endpoint accepting offline invoices stored in client device memory.
- **Dual-Role Support**: Supports both `SHOP_MANAGER` and `OWNER` roles. For owners, dynamically resolves `effectiveShopId` from the payload or session context rather than requiring a static `profile.shopId`.
- **Payload**: `{ shopId, invoices: [{ offlineQueueId, offlineInvoiceNumber, payload, createdAt }] }`.
- **Defensive Numeric & Date Sanitization (`lib/numeric-sanitize.ts`)**: Runs `sanitizeOfflinePayloadForSync` and `sanitizePrescriptionRow` both client-side before sync transmission and server-side prior to `patientVisitSchema` Zod parsing and PostgreSQL insertion, converting placeholder strings (`"-"`, `"--"`, `"N/A"`, `"Plano"`) and unit suffixes (`"90°"`, `"-1.25D"`, `"31.5mm"`) into strict `DECIMAL`/integer-compatible values (or `null`) to eliminate PostgreSQL `22P02` syntax and `22003` overflow sync failures. Also propagates local `QuickEditModal` edits (`fulfillmentStatus`, `estimatedDelivery`, `additionalDiscount`, `transactionId`, `creditApplied`) faithfully during cloud reconciliation.
- **Idempotency**: Embeds `[OFFLINE_QUEUE_ID:uuid]` into invoice metadata; duplicate submissions return the existing invoice record without re-billing or double-decrementing stock.
- **Targeted & Batch Modes**: Supports batch synchronization of all pending records or targeted single-bill push via `syncOfflineInvoices(shopId, targetQueueId)`.
- **Self-Healing Stale-Lock Recovery**: Automatically resets stale `"SYNCING"` locks back to `"PENDING"` if locked for >30s without completion.
- **Propagation**: Propagates official cloud invoice number (`INV-2026-XXXX`) into `cached_invoices` and `cached_orders`, transitioning local queue status to `"SYNCED"` and firing `"offline-databank-updated"` event.
- **Offline Outbox Hub (`/shop/invoices/offline`)**: Dedicated management interface for inspecting device bills, single/batch synchronization, offline document printing, and local discard.
- **Response**: `200 OK` JSON containing `{ results: [{ offlineQueueId, success, serverInvoiceId, serverInvoiceNumber }] }`.

#### `POST /api/sync/offline-mutations`
- **Description**: Batch cloud reconciliation endpoint for offline entity mutations created while disconnected (`PATIENT_CREATE`, `PATIENT_UPDATE`, `APPOINTMENT_CREATE`, `APPOINTMENT_STATUS`, `ORDER_STATUS_UPDATE`, `ORDER_PAYMENT_RECORD`, `ORDER_SETTLE_DUES`, `INVENTORY_CREATE`, `INVENTORY_UPDATE`, `STOCK_ADJUST`, `PRESCRIPTION_CREATE`, `RETURN_CREATE`).
- **Payload**: `{ shopId, mutations: [{ id, type, payload, createdAt }] }`.
- **Processing Logic**:
  - `PATIENT_CREATE`: Auto-deduplicates by patient phone number against existing database customers; generates clean registration ID (`OP-XXXX`); inserts customer profile.
  - `PATIENT_UPDATE`: Updates patient demographic details, contact info, clinical history, and notes offline, syncing cleanly to database.
  - `APPOINTMENT_CREATE`: Resolves or onboards patient, schedules appointment slot with store doctor.
  - `APPOINTMENT_STATUS`: Updates appointment status (`COMPLETED`, `CANCELLED`, `CONFIRMED`) with optimistic status reconciliation.
  - `ORDER_STATUS_UPDATE`: Reconciles order fulfillment status (`PROCESSING`, `READY`, `DELIVERED`, `ON_HOLD`) and estimated delivery date.
  - `ORDER_PAYMENT_RECORD`: Applies partial payment, generates formal receipt, updates invoice amount paid and balance due.
  - `ORDER_SETTLE_DUES`: Settles outstanding balance with optional discount waiver, marks invoice `PAID`, and generates corresponding receipt.
  - `INVENTORY_CREATE`: Ingests frame, lens, contact lens, or accessory stock items cataloged offline; assigns official sequential SKU; records initial stock movement.
  - `INVENTORY_UPDATE`: Updates item pricing, brand, model, and minimum alert thresholds offline without full-page reloads.
  - `STOCK_ADJUST`: Reconciles manual stock quantity adjustments (+/-) and writes audit stock movements.
  - `PRESCRIPTION_CREATE`: Saves multi-mode clinical refraction values (Distance, Near, and Contact Lens with `clinicalMeta` `BC/DIA/KRDV/KRDH`, OD/OS SPH, CYL, AXIS, ADD, V/N, monocular PD, CADD, Rx number, Rx category, lens type, doctor attribution, and notes) via shared `persistMultiModePrescriptions` cleanly across online server actions (`actions/patient.actions.ts`) and offline sync routes (`/api/sync/offline-invoices`, `/api/sync/offline-mutations`).
  - `RETURN_CREATE`: Processes product returns, restocks inventory, adjusts customer store credit ledgers, and logs non-restock audit movements.
- **Response**: `200 OK` JSON containing `{ results: [{ id, type, success, serverResultId, sku, registrationId, returnNumber, error }] }`.

---

### Category & Dynamic GST Server Actions (`actions/category.actions.ts`)

#### `getOrganizationCategoriesAction()`
- **Description**: Retrieves all active product categories configured for the authenticated user's organization (`FRAME`, `LENS`, `CONTACT_LENS`, `ACCESSORY`, `SOLUTION`, and any custom categories).
- **Return Type**: `{ success: boolean, categories: CategoryItem[], error?: string }`.

#### `saveCategoryGstRatesAction(categoriesData)`
- **Description**: Updates HSN codes and GST taxation percentages (`CGST`, `SGST`, `IGST`) across all categories for the organization. Revalidates paths `/shop/settings`, `/owner/settings`, `/shop/inventory/add`, `/shop/inventory`.
- **Payload**: `Array<{ id, name?, hsnCode?, cgstPercent, sgstPercent, igstPercent }>`.
- **Return Type**: `{ success: boolean, message: string }`.

#### `createCategoryAction(prevState, formData)`
- **Description**: Creates a new custom product category with auto-generated uppercase code, custom name, optional default HSN code, and configured GST rates.
- **Return Type**: `{ success: boolean, message: string, data?: CategoryItem }`.

#### `deleteCategoryAction(categoryId)`
- **Description**: Removes a merchant-created custom category from the organization (system default categories are protected and cannot be deleted).
- **Return Type**: `{ success: boolean, message: string }`.

---

### Purchases & Vendors APIs and Server Actions

#### `GET /api/vendors/search`
- **Description**: Autocomplete search endpoint for supplier directory lookup.
- **Query Parameters**:
  - `q`: Search keyword matching vendor name, contact person, phone number, or GSTIN.
- **Authentication**: Session authenticated via `createClient()` / `profiles.organizationId`.
- **Response**: `200 OK` JSON array of matching `Vendor` records (limit 20).

#### `createPurchaseAction(data)` (`actions/purchase.actions.ts`)
- **Description**: Finalizes an inward purchase bill and marks status `COMPLETED`. Updates inventory quantities atomically (`+qty`), updates cost and retail prices, links supplier invoice number and inward date, and logs `STOCK_IN` movements in `stock_movements`.
- **Payload**: `PurchaseOrderFormValues` (purchaseNumber, purchaseDate, vendorId, vendorName, taxRule, taxType, roundOff, items[]).
- **Return Type**: `{ success: boolean, message: string, purchaseId?: string }`.

#### `savePurchaseDraftAction(data)` (`actions/purchase.actions.ts`)
- **Description**: Saves an inward purchase bill with status `DRAFT`. Does not mutate live inventory stock levels.
- **Payload**: `PurchaseOrderFormValues`.
- **Return Type**: `{ success: boolean, message: string, purchaseId?: string }`.

#### `createVendorAction(data)` (`actions/purchase.actions.ts`)
- **Description**: Registers a new supplier in the organization's vendor directory directly from the purchase form modal.
- **Payload**: `VendorFormValues` (name, contactPerson, phone, email, gstin, panNumber, address, city, state, pincode).
- **Return Type**: `{ success: boolean, message: string, vendor?: Vendor }`.

#### Vendor Management Server Actions (`actions/vendor.actions.ts`)
- **`getVendorsAction(options?: GetVendorsOptions)`**: Branch-scoped (`scope: "SHOP" | "ORG"`) paginated and filtered retrieval of vendors with joined purchase order, challan, return, and closing balance aggregates plus synchronized KPIs.
- **`createVendorAction(data: VendorFormValues)`**: Validates and registers a new optical supplier with category specialization (`FRAMES`, `LENSES`, `CONTACT_LENSES`, `ACCESSORIES`, `LAB_MACHINERY`, `GENERAL`), tax preference (`CGST_SGST` vs `IGST`), optional credit period days / opening balance, and Indian 10-digit mobile or STD landline normalization.
- **`updateVendorAction(id: string, data: Partial<VendorFormValues>)`**: Updates supplier profile, tax details, location, and credit terms. Revalidates both `/shop/purchases/vendors` and `/shop/purchases/vendors/[id]`.
- **`toggleVendorStatusAction(id: string, isActive: boolean)`**: Activates or archives a vendor without breaking historical purchase order relationships.
- **`deleteVendorAction(vendorId: string)`**: Safe deletion safeguard. If the vendor has associated purchase bills, deletion is blocked to prevent breaking stock ledger records, prompting the user to Archive instead. If 0 orders, deletes the vendor permanently.
- **`getVendorDetailAction(vendorId: string, options?: { scope?: "SHOP" | "ORG"; limit?: number; offset?: number })`**: Returns complete supplier profile, branch-scoped or org-wide analytics, paginated purchase bills/challans (`25/page`), supplier payment ledger entries (`vendor_payments`), and purchase returns (`purchase_returns`).

#### `createPurchaseProductAction(data)` (`actions/purchase.actions.ts`)
- **Description**: Ingests a new catalog product directly from the purchase inline modal (SS3 design) with category tabs, pre-calculated GST splits, and attributes. Creates an inventory record with initial stock 0 (stock is credited upon purchase completion).
- **Payload**: `{ category, productCode, productName, brand?, gender?, color?, size?, type?, material?, hsnCode?, gstPercent, cgstPercent, sgstPercent, igstPercent, costPrice, retailPrice }`.
- **Return Type**: `{ success: boolean, message: string, item?: InventoryItem }`.

#### `createPurchaseFromCsvAction(payload)` (`actions/purchase.actions.ts`)
- **Description**: High-performance transactional batch ingestion endpoint for supplier purchase bills and catalog inventory imported via CSV (`/shop/inventory/import`). Performs smart catalog verification (matching existing store items by `productCode` vs creating new products with auto-generated SKUs), inserts frame/lens/contact-lens category specs, creates the master `purchaseOrders` and `purchaseOrderItems` records, recalculates tax splits, and writes audit trails into `stock_movements`.
- **Route**: Accessible via `/shop/inventory/import` (Step 4 of Bulk Purchase Wizard).
- **Payload**: `BulkPurchaseCsvPayload` (`vendorId?`, `vendorName`, `purchaseNumber`, `purchaseDate`, `taxRule`, `taxType`, `notes?`, `items: Array<CsvPurchaseItem>`).
- **Return Type**: `{ success: boolean, message: string, purchaseId?: string, purchaseNumber?: string, totalQuantity?: number, totalPurchase?: number, itemsCreated?: number, itemsUpdated?: number }`.

---

### Customer & Bulk Ingestion Actions (`actions/customer.actions.ts`)

#### `bulkImportCustomersAction(shopId, records)`
- **Description**: High-performance transactional batch ingestion endpoint for customer directories imported via CSV. Generates sequential `registrationId` values (`OP-shopNum-YYYY-NNNN`) in a single query batch and commits all valid rows atomically.
- **Route**: Accessible via `/shop/customers/import`.
- **Payload**: `shopId: string`, `records: Array<{ fullName, phone, email?, gender?, dateOfBirth?, address?, city?, state?, pincode?, referredBy?, notes? }>`.
- **Validation**: Enforces strict 10-digit numeric phone format, minimum name length, and email format.
- **Return Type**: `{ success: boolean, message: string, count?: number, firstRegId?: string, lastRegId?: string, errors?: string[] }`.

#### `bulkImportInvoicesAction(shopId, payload)` (`actions/invoice.actions.ts`)
- **Description**: High-performance transactional batch ingestion endpoint for historical sales invoices and billing records imported via CSV (`/shop/invoices/import`). Performs smart customer matching against the store directory by 10-digit phone number, automatically registers new customers with sequential `registrationId` values, preserves external legacy bill numbers or auto-assigns series numbers (`generateBatchInvoiceNumbers`), groups multi-item invoices, inserts `invoices`, `invoiceItems`, and `orders` records with historical timestamps, and writes payment receipts (`receipts`) for paid balances.
- **Route**: Accessible via `/shop/invoices/import` (Step 4 of Bulk Invoices Wizard).
- **Payload**: `BulkInvoiceImportPayload` (`shopId`, `records: Array<BulkInvoiceItemInput>`, `defaultDate?`, `defaultPaymentMethod?`, `defaultFulfillmentStatus?`, `autoCreateCustomers?`).
- **Return Type**: `{ success: boolean, message: string, invoicesCount?: number, itemsCount?: number, newCustomersCount?: number, existingCustomersCount?: number, totalRevenue?: number, firstInvoiceNum?: string, lastInvoiceNum?: string, errors?: string[] }`.

---

### Optical Manager Desktop Assistant Actions (`actions/desktop-wa.actions.ts`)

#### `generateShopPairingKeyAction(shopId?)`
- **Description**: Generates a deterministic Base64-encoded store pairing key (`OM_WA_...`) embedding store credentials and Supabase endpoints for pairing the local Electron Desktop Assistant to this counter.
- **Return Type**: `{ success: boolean, data?: ShopPairingInfo, error?: string }`.

#### `dispatchWhatsAppMessageAction(payload)`
- **Description**: Enqueues a WhatsApp utility notification into `whatsapp_dispatch_queue`. The local Desktop Assistant listening via Realtime Supabase WebSockets and periodic polling picks up and sends the message automatically.
- **Payload**: `DispatchWhatsAppPayload` (`phoneNumber`, `messageText`, `mediaUrl?`, `mediaType?`, `templateKey?`, `recipientName?`, `shopId?`, `metadata?`).
- **Return Type**: `{ success: boolean, queueId?: string, isDesktopOnline?: boolean, error?: string }`.

#### `checkDesktopAssistantStatusAction(shopId?)`
- **Description**: Inspects `whatsapp_dispatch_queue` for recent heartbeat updates (`updatedAt > 2 minutes ago`) and pending message counts to determine live online/offline state of the store's Desktop Assistant.
- **Return Type**: `{ isOnline: boolean, lastActiveAt?: string | null, pendingCount: number, metadata?: any }`.

---

### 5. High-Density Dashboard Service (`services/dashboard.service.ts`)

#### `getDashboardData(shopId, optsOrTimeframe, organizationId?)`
- **Description**: Unified server-side aggregation engine returning real-time metrics for `/shop/dashboard`. Executes parallelized SQL queries across `invoices`, `invoice_items`, `customers`, `inventory`, `sales_returns`, `stock_movements`, and `shops`.
- **Parameters**:
  - `shopId: string` — Target outlet identifier or `"all"` for organization-wide mode.
  - `optsOrTimeframe: TimeframeType | DashboardOptions` — Time window (`"24h"`, `"yesterday"`, `"7d"`, `"30d"`, `"90d"`, `"12m"`, `"ytd"`, `"all"`, or custom range).
  - `organizationId?: string` — Parent organization identifier.
- **Return Structure (`DashboardData`)**:
  - `kpis`: Revenue, collections, dues, pending orders, pickup orders, delayed orders, appointments today, low stock count.
  - `opticalKPIs`: Extended metrics with live comparison growth percentages (`revenueGrowth`, `salesInvoicesGrowth`, `accountsReceivableGrowth`, `activeCustomersGrowth`, `totalStoresCount`).
  - `customerBifurcation`: `{ onlyFrame, onlyFramePercent, onlyLens, onlyLensPercent, bothFrameAndLens, bothFrameAndLensPercent, totalCustomers }`.
  - `deadStock`: `{ count, percentageOfTotal, totalItems }` (inventory items with positive stock and zero activity in 90 days).
  - `stockValuation`: `{ totalValue, totalUnits, categories: [...] }` (asset distribution across Frames, Lenses, Contact Lenses, Sunglasses, Accessories, Solutions).
  - `returnRate`: `{ totalSales, returnedItems, returnRatePercent }`.
  - `salesBifurcation`: Multi-dimensional category breakdown across 5 tabs (`byLenses`, `byFrames`, `byBrands`, `byGender`, `byAge`) with individual slice counts, amounts, and percentages.
  - `retentionRate`: `{ totalCustomers, returningCustomers, retentionRatePercent }` (repeat patient ratio).
  - `recentTransactions`: Last 6-10 transactions with customer name, items summary string, formatted timestamp, total amount, and status.
  - `lowStockSummary`: `{ lowStockCount, items: [...] }`.

### Purchase Ledger & Inward Management Server Actions

#### `getPurchaseLedgerAction(options?: GetPurchaseOrdersOptions)`
- **Module**: `actions/purchase.actions.ts`
- **Description**: Retrieves paginated purchase order records with joined vendor GSTIN/phone and total count for the active shop.
- **Filters**: `status`, `vendorId`, `dateFrom`, `dateTo`, `taxRule`, `search` (matches bill # or vendor name), `limit`, `offset`.
- **Response**: `{ success: boolean, orders: PurchaseOrderWithVendor[], totalCount: number, message?: string }`.

#### `updatePurchaseAction(id: string, data: PurchaseOrderFormValues)`
- **Module**: `actions/purchase.actions.ts`
- **Description**: Atomically updates a purchase order and line items within a PostgreSQL transaction. If previously COMPLETED, rolls back previous inventory stock additions with `RETURN` movement logs, before applying updated line items and re-synchronizing stock levels.
- **Response**: `{ success: boolean, message: string, purchaseId?: string }`.

#### `deletePurchaseAction(id: string)`
- **Module**: `actions/purchase.actions.ts`
- **Description**: Safely deletes a purchase invoice. For COMPLETED orders, automatically reverses inward stock additions from `inventory` via `RETURN` movements before removing line items and the order header.
- **Response**: `{ success: boolean, message: string }`.


---

### 6. AI Growth Copilot Server Actions (`actions/ai-growth.actions.ts`)

#### `fetchGrowthDashboardAction(shopId?)`
- **Module**: `actions/ai-growth.actions.ts`
- **Description**: Single-pass aggregation across `customers`, `invoices`, and `prescriptions` mapping customers into 6 opportunity cohorts (`ANNUAL_RX_EXPIRY`, `VIP_HIGH_SPENDER`, `UNUSED_STORE_CREDIT`, `PROGRESSIVE_UPGRADE`, `HIGH_CYLINDER_CHECKUP`, `DORMANT_LAPSED`). Retrieves telemetry, branches, and live Desktop Assistant status.
- **Response**: `{ success: boolean, data: { telemetry, cards, shops, activeShopId, desktopAssistant } }`.

#### `fetchCohortPatientsAction(cohortType, shopId?)`
- **Module**: `actions/ai-growth.actions.ts`
- **Description**: Retrieves full sanitized patient roster for a specific cohort with reachability flags, E.164 phone validation, and 14-day anti-fatigue cooldown indicators.
- **Response**: `{ success: boolean, patients: SanitizedPatient[] }`.

#### `dispatchGrowthBroadcastAction(payload)`
- **Module**: `actions/ai-growth.actions.ts`
- **Description**: Validates selected patient IDs, filters out invalid phones, applies 3.5s - 6.8s randomized jitter pacing, inserts records into `whatsapp_dispatch_queue`, and logs campaign metrics in `promotion_campaigns`.
- **Response**: `{ success: boolean, campaignId, enqueuedCount, skippedCount, cooldownSkippedCount, invalidPhoneSkippedCount, isDesktopOnline, estimatedDeliveryTimeSeconds }`.

#### `refineGrowthCopyAction(options)`
- **Module**: `actions/ai-growth.actions.ts`
- **Description**: Uses Gemini 3.5 Flash to generate clinical optometry WhatsApp messages constrained to owner discount caps and ethical medical compliance. Fallback to pre-tuned clinical templates if API key is unconfigured.
- **Response**: `{ success: boolean, data: AiCampaignRefinementResult }`.

---

### 7. Official WhatsApp Business API (WABA) Server Actions (`actions/promotion.actions.ts`)

#### `verifyWabaTokenAction(payload)`
- **Module**: `actions/promotion.actions.ts`
- **Description**: Performs live token verification against official Cloud API endpoints before credential persistence:
  - For `META_CLOUD_API`: Pings Meta Graph API `https://graph.facebook.com/v21.0/{phoneNumberId}?fields=verified_name,code_verification_status,display_phone_number,quality_rating` with Bearer token, extracting verified business name, display phone number, quality rating, and verification status.
  - For `ZERNIO`: Authenticates against Zernio profiles API (`https://zernio.com/api/v1/profiles` or `profiles/{id}`) with Bearer token to verify active API key and channel status without mock stubs.
- **Payload**: `{ providerType: "META_CLOUD_API" | "ZERNIO", apiKey, phoneNumberId?, wabaId?, phoneNumber? }`.
- **Response**: `{ success: boolean, verifiedName?: string, qualityRating?: string, metadata?: object, error?: string }`.

#### `saveWhatsAppConfigAction(payload)`
- **Module**: `actions/promotion.actions.ts`
- **Description**: Validates and saves official WABA configuration into `whatsapp_configs` in PostgreSQL. Performs live handshake verification unless skipped, updates metadata, and revalidates `/owner/promotions` and `/owner/promotions/waba`.
- **Payload**: `SaveWhatsAppConfigPayload` (providerType, phoneNumber, businessName, apiKey, phoneNumberId, wabaId, webhookSecret).
- **Response**: `{ success: boolean, error?: string }`.

#### `testWhatsAppPingAction(recipientPhone)`
- **Module**: `actions/promotion.actions.ts`
- **Description**: Dispatches a live test WhatsApp ping message to a recipient phone number directly via Meta Cloud API or Zernio, allowing the owner to verify end-to-end receipt on their physical smartphone:
  - For `META_CLOUD_API`: Dispatches message via `https://graph.facebook.com/v21.0/{phoneNumberId}/messages`. If the destination recipient has not initiated a conversation within the last 24 hours (Meta error `131047`), it automatically falls back to sending Meta's pre-approved `hello_world` sample template in `en_US` so test verification always succeeds.
  - For `ZERNIO`: Dispatches message via `https://zernio.com/api/v1/inbox/conversations` with authentic HTTP status checking and error reporting.
- **Payload**: `recipientPhone: string`.
- **Response**: `{ success: boolean, messageId?: string, message?: string, error?: string }`.

#### `getWabaConfigAction()`
- **Module**: `actions/promotion.actions.ts`
- **Description**: Retrieves active organization WABA configuration with masked API keys (`••••••••`) for secure UI display.
- **Response**: `{ success: boolean, data?: WabaConfigData, error?: string }`.

#### `disconnectWhatsAppAction()`
- **Module**: `actions/promotion.actions.ts`
- **Description**: Updates `whatsapp_configs` status to `DISCONNECTED` and revalidates relevant paths.
- **Response**: `{ success: boolean, error?: string }`.

---

### 8. High-Volume Paginated Listing & Export Endpoints
- **`GET /api/customers/list` & `GET /api/customers/export`**: Server-paginated customer directory and RFC 4180 CSV export scoped to patients registered at OR having non-deleted invoices in the authorized `shopId`, with `hasModulePermission(user, "customers")` RBAC enforcement and interactive status, dues, doctor, and referral filters.
- **`GET /api/inventory/list` & `GET /api/inventory/export`**: Server-paginated optical inventory ledger and CSV export enforcing `hasModulePermission(user, "inventory")` and `isActive = true` by default with optional `includeInactive=true` toggle for historical/sold unique tags (`isActive = false`). Joins all 5 1:1 category detail tables (`frame_details`, `sunglass_details`, `lens_details`, `contact_lens_details`, `accessory_details`) to return canonical `modelNumber`, `colorCode`, `size`, `frameShape`, `material`, lens/contact-lens specs, and accessory metadata; search & pagination counts also match `frame_details.model_number`, `sunglass_details.model_number`, `frame_details.color_code`, and `sunglass_details.frame_color`.
- **`GET /api/prescriptions/list`**: Server-paginated clinical prescription ledger (`SPECTACLES` / `CONTACT_LENS`) enforcing `hasModulePermission(user, "customers") || hasModulePermission(user, "sales")`, joined with `customers` and real SQL KPIs.
- **`GET /api/dashboard/portion`**: Authenticated & RBAC-guarded (`analytics` or `dashboard` module permission; `"all"` chain scope restricted strictly to `OWNER`/`SUPER_ADMIN`) endpoint serving single-year All-Time telemetry slices (`mode=year&year=YYYY`) and exact cross-year deduplicated `DISTINCT` rollups (`mode=distinct-rollup`), backed by bounded LRU TTL caching (`lib/dashboard-cache.ts`).
- **Tenant Guard Hardening (`resolveAuthorizedShop`)**: `/api/inventory/search`, `/api/orders/export`, `/api/orders/deleted`, and `/api/returns/search-invoices` validate user sessions via `getCurrentUser()` and `resolveAuthorizedShop()` instead of raw `profiles.shopId` queries.
- **`GET /api/orders/deleted`**: RBAC-guarded (`canUserDeleteOrders(user)` + `resolveAuthorizedShop`) lazy-loading endpoint returning soft-deleted orders only when opening `DeletedRecordsModal`, keeping initial `/shop/orders` renders sub-second via `getDeletedOrdersCount`.
- **Org-Wide Customer Identity & Chunked Offline Sync (`lib/customer-identity.ts`, `lib/offline/cache-warmer.ts`)**: `/api/search`, `/api/offline/customers`, `/api/offline/sync-all`, `/api/sync/offline-invoices`, and `/api/sync/offline-mutations` resolve customers org-wide by normalized `(10-digit phone + fullName)` while keeping family members sharing a phone distinct. `/api/offline/sync-all` supports keyset-paginated batch modes (`?mode=meta`, `?mode=customers&afterId=...&limit=2500`, `?mode=inventory&afterId=...&limit=2500`) alongside `?since=` incremental deltas, allowing multi-branch orgs with 25k+ customers to sync without DB or browser main-thread freezes while enforcing `inventory.isActive = true` on full syncs.
- **Desktop Print Bridge Relay & Local Loopback (`actions/desktop-wa.actions.ts`, `lib/desktop-print.ts`)**:
  - `dispatchDesktopPrintJobAction(payload)`: Authenticated, tenant-scoped Server Action enqueuing cross-device remote print payloads (`status: "PRINT_PENDING"`, `templateKey: "PRINT_JOB"`) in `whatsapp_dispatch_queue` for execution by the paired counter Desktop Assistant without disturbing WhatsApp queue processing.
  - `checkDesktopAssistantStatusAction(shopId)`: Returns heartbeat readiness alongside configured `printerReady`, `defaultPrinterName`, and `printerEngineMode` metadata.
  - **Local Desktop Loopback API (`http://127.0.0.1:47821`)**: Exposes `GET /health`, `GET /printers`, `POST /print`, and `POST /test-print` directly from `optical-manager-desktop-wa` with CORS and `Access-Control-Allow-Private-Network: true` support.

---

### 9. AI Bill OCR & Settings REST Endpoints (`app/api/ai/scan-bill/route.ts`)
- **`GET /api/ai/scan-bill`**: Returns `{ success, isConfigured, model, maskedKey }` for the active organization over REST without Server Action hash sensitivity.
- **`POST /api/ai/scan-bill`**: Accepts `multipart/form-data` (`file`, `mimeType`) or JSON `base64Data` (max 10MB raw / 14MB base64), validates MIME/magic bytes (`JPG`, `PNG`, `WEBP`, `HEIC`/`HEIF`, `PDF`), runs `extractBillData` under a 26s shared serverless deadline across up to 3 prioritized Gemini models, recovers truncated multi-item JSON arrays if needed, and returns structured vendor/invoice/item extraction (`401`, `400`, `413`, `415`, `429`, `503`, `504` status mapping).
- **`PATCH /api/ai/scan-bill`**: Tests Gemini API key and model connectivity over REST.
- **`PUT /api/ai/scan-bill`**: Updates active organization's `organizations.settings.ai` (`geminiApiKey`, `geminiModel`) and revalidates `/owner/settings` and `/shop/purchases/new`.

---

### 10. Inter-Store Stock Transfers Endpoints & Server Actions
- **`GET /api/inventory/transfer-search?q=...`** (`app/api/inventory/transfer-search/route.ts`): RBAC & tenant-guarded (`hasModulePermission(user, "inventory")` + `resolveAuthorizedShop`) inventory autocomplete and barcode/SKU exact-match search returning enriched optical spec summaries (`specSummary`).
- **Server Actions (`actions/stock-transfer.actions.ts`)**:
  - `getStockTransferWorkspaceAction()`: Returns active store, active sibling branches, next sequential `TRF-YYYY-XXXX` challan number, completed purchase bills for import, incoming/outgoing transfers, and `pendingIncomingCount`.
  - `loadPurchaseItemsForTransferAction(purchaseOrderId)`: Resolves in-stock inventory items from a source purchase bill.
  - `createStockTransferAction(payload)`: Runs transactional `FOR UPDATE` stock lock, decrements source quantities, records `TRANSFER_OUT` movements, and dispatches a `PENDING` challan.
  - `approveStockTransferAction(transferId)`: Transitions `PENDING -> APPROVED` atomically, clones/increments destination `inventory` + companion detail tables (`frame_details`, `sunglass_details`, `lens_details`, `contact_lens_details`, `accessory_details`), and records `TRANSFER_IN`.
  - `rejectStockTransferAction(transferId, reason)` & `cancelStockTransferAction(transferId)`: Transitions `PENDING -> REJECTED | CANCELLED` and restores exact stock back to the source store with `RETURN` audit entries.

