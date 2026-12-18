# Eva — Owner AI Copilot (Phase 1: Read-Only Intelligence) Blueprint

> **Status**: Architecture Blueprint (Pre-Implementation Review)  
> **Scope**: Phase 1 — Read-Only Business Intelligence & Analytics for Organization Owners  
> **Isolation Guarantee**: Strictly additive (`eva/`, `app/api/eva/*`, `app/(dashboard)/owner/eva/*`, `db/schema/eva.ts`, `eva_*` tables). Zero modifications to Shop routes, existing APIs, auth middleware, or existing business tables.

---

## 1. Verified Codebase Inspection Findings

### 1.1 Tech Stack & Conventions
| Layer | Verified Technology / Pattern | Source |
| :--- | :--- | :--- |
| **Framework** | Next.js `16.2.4` (App Router, `proxy.ts` request guard) | `package.json`, `proxy.ts` |
| **Language & UI** | TypeScript `^5`, React `19.2.4`, Tailwind CSS `^4`, `lucide-react`, `@base-ui/react`, `@radix-ui/react-slot`, `recharts`, `sonner` | `package.json` |
| **ORM & Database** | `drizzle-orm` `^0.40.1` + `postgres` (`postgres-js`) `^3.4.5` targeting PostgreSQL (`public` schema), migrations in `./db/migrations`, schema barrel in `./db/schema/index.ts` | `drizzle.config.ts`, `db/schema/index.ts` |
| **Primary Key Style** | `uuid("id").primaryKey().defaultRandom()` across all domain tables (`profiles.id` references `auth.users.id`) | `db/schema/*.ts` |
| **Validation** | `zod` `^3.24.4` | `package.json` |
| **State Management** | Server Components + React hooks (`useState`, `useEffect`) + Dexie (`dexie` `^4.4.5`) / `OfflineProvider` | `components/owner/OwnerShell.tsx`, `package.json` |
| **Test Runner** | Node built-in `node:test` executed via `tsx --env-file=.env --test` | `package.json`, `tests/sequence-generation.test.ts` |

### 1.2 Auth & Multi-Tenancy
- **Server Session Resolution (`services/auth.service.ts`)**: `getCurrentUser()` (wrapped in React `cache()`) verifies the user via Supabase (`supabase.auth.getUser()`), falls back to HMAC-verified `opt_session_profile`/`opt_session_sig` or Supabase auth cookies if offline/timed out, and loads `role`, `organizationId`, `shopId`, `isActive` from `profiles`.
- **Route Proxy (`proxy.ts`)**: Refreshes Supabase auth cookies, redirects unauthenticated users to `/login`, routes `OWNER` to `/owner` and `SHOP_MANAGER` to `/shop/dashboard`, and protects `/admin/*` by subdomain + `SUPER_ADMIN` role.
- **Owner Layout Guard (`app/(dashboard)/owner/layout.tsx`)**: Server-side check `if (user.role !== "OWNER" || !user.organizationId)` — redirects `SHOP_MANAGER` to `/shop/dashboard` and others to `/login`.
- **Tenant & Shop Guards (`lib/tenant-guard.ts`)**: Provides `resolveAuthorizedShop`, `assertEntityAccess`, and `getInvoiceAccessCondition` scoping `SHOP_MANAGER` to `user.shopId` and `OWNER` strictly to shops matching `user.organizationId`.
- **RLS Status**: `db/migrations/*.sql` contains **no** `ROW LEVEL SECURITY` or `CREATE POLICY` definitions; multi-tenant isolation is enforced in the Drizzle ORM application layer via mandatory `organizationId` (and `shopId`) filters.

### 1.3 Optical CRM Domain Schema (Verified Tables)
| Domain | Exact Table Name(s) | Key Columns |
| :--- | :--- | :--- |
| **Organizations & Branches** | `organizations`, `shops` | `organizations`: `id`, `name`, `slug`, `settings` (jsonb); `shops`: `id`, `organizationId`, `name`, `isActive`, `gstin`, `settings` (jsonb incl. `nickname`) |
| **Sales, Billing & Payments** | `invoices`, `invoice_items`, `receipts`, `sales_returns`, `customer_credit_ledger` | `invoices`: `id`, `shopId`, `organizationId`, `customerId`, `invoiceNumber`, `subtotal`, `discount`, `tax`, `total`, `status` (`DRAFT`/`PENDING`/`PAID`/`CANCELLED`), `paymentMethod` (`CASH`/`CARD`/`UPI`/`BANK_TRANSFER`), `fulfillmentStatus` (`PROCESSING`/`READY`/`DELIVERED`/`ON_HOLD`), `amountPaid`, `creditApplied`, `balanceDue`, `soldBy`, `createdAt`, `deletedAt`; `invoice_items`: `invoiceId`, `inventoryId`, `description`, `quantity`, `unitPrice`, `subtotal`, tax amounts; `receipts`: `invoiceId`, `receiptNumber`, `amountPaid`, `balanceDue`, `paymentMethod`, `transactionId`, `createdAt` |
| **Inventory, Purchases & Vendors** | `inventory`, `frame_details`, `lens_details`, `contact_lens_details`, `sunglass_details`, `accessory_details`, `stock_movements`, `stock_transfers`, `purchase_orders`, `purchase_order_items`, `vendors`, `vendor_payments` | `inventory`: `id`, `shopId`, `organizationId`, `name`, `productName`, `productCode`, `category`, `brand`, `model`, `sku`, `price`, `costPrice`, `quantity`, `minQuantity`, `isActive`, `hsnCode`, `vendorId`, `vendorName`, `purchaseInvoiceNo`, `inwardDate`; `purchase_orders`: `id`, `shopId`, `organizationId`, `vendorId`, `vendorName`, `purchaseNumber`, `purchaseDate`, `status`, `totalQuantity`, `totalNetPurchase`, `paidAmount`, `balanceDue`, `paymentStatus` |
| **Orders & Lab Job Cards** | `orders`, `order_edit_history`, `lens_fittings`, `lens_fitting_items` | `orders`: `id`, `shopId`, `organizationId`, `customerId`, `invoiceId`, `receiptId`, `orderNumber`, `createdAt`, `deletedAt`; `lens_fittings`: `jobCardNumber`, `jobDate`, `dueDate`, `dealerName`, stage flags (`isOrdered`, `isReceived`, `isQcDone`, `isReady`, `isDelivered`), exception flags (`isCancelled`, `isReturned`, `isDamaged`), `totalQuantity`, `totalAmount` |
| **Customers & Rx** | `customers`, `prescriptions` | `customers`: `id`, `shopId`, `organizationId`, `registrationId`, `fullName`, `phone`, `email`, `city`, `storeCredit`, `createdAt`; `prescriptions`: `customerId`, `shopId`, `organizationId`, `prescriptionType` (`DISTANCE`/`NEAR`), `rxCategory`, `rightSphere`/`Cylinder`/`Axis`/`Add`, `leftSphere`/`Cylinder`/`Axis`/`Add`, `pd`, `doctorName`, `prescribedAt` |
| **Staff / Users** | `profiles` | `id` (UUID from `auth.users`), `organizationId`, `shopId`, `fullName`, `email`, `role` (`SUPER_ADMIN`/`OWNER`/`SHOP_MANAGER`), `customRoleName`, `permissions` (jsonb), `isActive` |

### 1.4 Owner Interface Structure
- **Route Prefix**: `/owner` mapped to `app/(dashboard)/owner/*` (e.g., `analytics`, `reports`, `shops`, `promotions`, `settings`).
- **Layout & Shell**: `app/(dashboard)/owner/layout.tsx` validates `OWNER` role + `organizationId` and renders `OwnerShell` (`components/owner/OwnerShell.tsx`).
- **Sidebar Navigation**: `components/owner/OwnerSidebar.tsx` renders `navItems` (lines 71–78). Shop users (`SHOP_MANAGER`) never mount `OwnerShell` and are redirected to `/shop/dashboard` by both `proxy.ts` and `OwnerLayout`.

### 1.5 Existing AI / LLM Setup
- **SDK**: `@google/generative-ai` (`^0.24.1`) already installed in `package.json`.
- **Key & Model Resolution**: `getOrganizationAiConfig(organizationId)` in `services/organization.service.ts` resolves `organizations.settings.ai.geminiApiKey` with fallback to `process.env.GEMINI_API_KEY`, and `resolveGeminiModel()` in `utils/ai.utils.ts` defaults to `"gemini-3.5-flash-lite"` while blocking retired Gemini 1.x/2.x model IDs.
- **Gap**: No conversational streaming or tool-calling orchestrator exists yet; existing AI services (`services/ai-growth.service.ts`, `services/bill-scan.service.ts`) perform single-shot JSON generation.

---

## 2. Additive File & Module Layout (Zero Touch to Existing Code)

```text
db/schema/
  └── eva.ts                                  # New additive schema: eva_conversations, eva_messages, eva_audit_logs
  (export from db/schema/index.ts only when migration is authorized)

eva/
  ├── auth.ts                                 # Strict OWNER session + org/owner derivation guard
  ├── types.ts                                # Shared Zod schemas, tool contracts, message/stream types
  ├── prompts.ts                              # Read-only system prompt & optical domain grounding
  ├── orchestrator.ts                         # Gemini function-calling loop + SSE stream emitter + audit logger
  ├── repository.ts                           # Drizzle CRUD strictly for eva_conversations, eva_messages, eva_audit_logs
  └── tools/
      ├── index.ts                            # Tool registry, Zod argument validator, & safe JSON serializer
      ├── branches.tool.ts                    # get_branch_overview
      ├── sales.tool.ts                       # get_sales_summary, get_payment_collection_breakdown, get_top_performers
      ├── receivables.tool.ts                 # get_outstanding_dues
      ├── inventory.tool.ts                   # get_inventory_health, search_inventory_stock
      ├── orders-lab.tool.ts                  # get_lab_fitting_status
      ├── purchases.tool.ts                   # get_vendor_payables_summary
      └── customers.tool.ts                   # get_customer_rx_insights

app/api/eva/
  ├── chat/route.ts                           # POST streaming/JSON chat endpoint (OWNER-only)
  ├── conversations/route.ts                  # GET list / POST create conversation (OWNER-only)
  └── conversations/[id]/route.ts             # GET messages / DELETE archive conversation (OWNER-only)

app/(dashboard)/owner/eva/
  └── page.tsx                                # Server component page inside OwnerLayout

components/eva/
  ├── EvaWorkspace.tsx                        # Main split workspace (thread sidebar + chat + suggested prompts)
  ├── EvaMessageBubble.tsx                    # Markdown, KPI cards, & cited tool-data tables
  ├── EvaToolTraceBadge.tsx                   # Transparent read-only tool execution indicator
  └── EvaQuickPrompts.tsx                     # Curated optical owner starter questions

tests/
  └── eva-security-tools.test.ts              # Unit tests for OWNER guard, Zod validation, & org scoping
```

---

## 3. Additive Database Schema (`db/schema/eva.ts`)

Matches the repo's Drizzle PostgreSQL conventions (`uuid("id").primaryKey().defaultRandom()`, `withTimezone: true`, foreign keys to `organizations.id` and `profiles.id`, and explicit composite indexes). **Zero existing tables are altered.**

```ts
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { profiles } from "./profiles";

export const evaConversations = pgTable(
  "eva_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull().default("New Eva Chat"),
    isArchived: boolean("is_archived").notNull().default(false),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgOwnerLastIdx: index("eva_conversations_org_owner_last_idx").on(
      table.organizationId,
      table.ownerId,
      table.lastMessageAt
    ),
  })
);

export const evaMessages = pgTable(
  "eva_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => evaConversations.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).notNull(), // "user" | "assistant"
    content: text("content").notNull(),
    toolCalls: jsonb("tool_calls").$type<
      Array<{ toolName: string; args: Record<string, unknown>; durationMs: number }>
    >(),
    model: varchar("model", { length: 100 }),
    tokenCount: integer("token_count"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    convCreatedIdx: index("eva_messages_conv_created_idx").on(
      table.conversationId,
      table.createdAt
    ),
    orgIdx: index("eva_messages_org_idx").on(table.organizationId),
  })
);

export const evaAuditLogs = pgTable(
  "eva_audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => evaConversations.id, {
      onDelete: "set null",
    }),
    toolName: varchar("tool_name", { length: 100 }).notNull(),
    sanitizedArgs: jsonb("sanitized_args").$type<Record<string, unknown>>(),
    status: varchar("status", { length: 20 }).notNull(), // "SUCCESS" | "DENIED" | "ERROR"
    executionMs: integer("execution_ms").notNull().default(0),
    rowCount: integer("row_count").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgCreatedIdx: index("eva_audit_logs_org_created_idx").on(
      table.organizationId,
      table.createdAt
    ),
    ownerIdx: index("eva_audit_logs_owner_idx").on(table.ownerId),
  })
);
```

---

## 4. Read-Only Domain Tools (9 Tools Mapped to Live CRM Tables)

Every tool executes **strictly `SELECT` queries** scoped by server-verified `ctx.organizationId` (never accepting `organizationId` from LLM tool arguments). Optional `shopId` filters are validated against `shops.organizationId === ctx.organizationId` before querying.

| # | Tool Name | Source CRM Tables | Zod Input Contract | Output Contract |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `get_branch_overview` | `shops`, `profiles` | `{ includeInactive?: boolean }` | `{ branches: Array<{ id, name, nickname, isActive, gstin, staffCount }> }` |
| 2 | `get_sales_summary` | `invoices` (`deletedAt IS NULL`, `status != 'CANCELLED'`), `shops` | `{ startDate: YYYY-MM-DD, endDate: YYYY-MM-DD, shopId?: uuid }` | `{ totalRevenue, invoiceCount, totalCollected, totalPendingBalance, totalDiscount, byBranch: [...] }` |
| 3 | `get_payment_collection_breakdown` | `receipts`, `invoices`, `shops` | `{ startDate: YYYY-MM-DD, endDate: YYYY-MM-DD, shopId?: uuid }` | `{ totalCollected, byMethod: { CASH, CARD, UPI, BANK_TRANSFER }, byBranch: [...] }` |
| 4 | `get_outstanding_dues` | `invoices`, `customers`, `shops` | `{ shopId?: uuid, minBalance?: number, limit?: number (max 50) }` | `{ totalReceivable, openInvoiceCount, topPendingInvoices: Array<{ invoiceNumber, branchName, customerName, phone, total, balanceDue, createdAt }> }` |
| 5 | `get_inventory_health` | `inventory`, `shops` | `{ shopId?: uuid, category?: string }` | `{ activeSkus, totalUnits, lowStockCount, outOfStockCount, stockValueAtCost, stockValueAtMrp, byCategory: [...], lowStockSample: [...] }` |
| 6 | `search_inventory_stock` | `inventory`, `shops` | `{ query: string, shopId?: uuid, inStockOnly?: boolean, limit?: number (max 30) }` | `{ matches: Array<{ productCode, name, brand, model, category, branchName, quantity, price, costPrice }> }` |
| 7 | `get_lab_fitting_status` | `lens_fittings`, `orders`, `shops` | `{ shopId?: uuid, stage?: "ORDERED" \| "RECEIVED" \| "QC_DONE" \| "READY" \| "DELIVERED" \| "OVERDUE", limit?: number (max 30) }` | `{ summaryCounts: { totalOpen, ordered, received, qcDone, ready, overdue }, jobs: Array<{ jobCardNumber, dealerName, branchName, dueDate, stageLabel }> }` |
| 8 | `get_vendor_payables_summary` | `purchase_orders`, `vendors`, `shops` | `{ startDate?: YYYY-MM-DD, endDate?: YYYY-MM-DD, shopId?: uuid, unpaidOnly?: boolean }` | `{ totalPurchased, totalPaid, totalPayableDue, byVendor: Array<{ vendorName, billCount, totalNetPurchase, balanceDue }> }` |
| 9 | `get_customer_rx_insights` | `customers`, `prescriptions`, `invoices` | `{ startDate?: YYYY-MM-DD, endDate?: YYYY-MM-DD, shopId?: uuid, rxDueDays?: number }` | `{ totalCustomers, newCustomersInPeriod, totalRxCount, repeatCheckupCandidatesCount, topCities: [...] }` |

---

## 5. Security & Anti-IDOR Strategy

1. **Server-Derived Identity (`eva/auth.ts`)**:
   - `requireEvaOwnerContext()` calls `getCurrentUser()` (`services/auth.service.ts`) and enforces:
     - `user !== null && user.isActive !== false`
     - `user.role === "OWNER"` (rejects `SHOP_MANAGER` and `SUPER_ADMIN` with `403 Forbidden`)
     - `Boolean(user.organizationId)`
   - `organizationId` and `ownerId` (`user.id`) are bound once on the server and passed via an immutable `EvaExecutionContext` into every repository and tool call.
2. **Zero Client/LLM Tenant Spoofing**:
   - Client payloads only accept `{ conversationId?, message }` — any `organizationId`, `ownerId`, or `role` sent in JSON body is ignored/rejected by strict Zod `.strict()` schemas.
   - Tool schemas never expose `organizationId`. Any optional `shopId` supplied by the LLM is verified via `shops` lookup (`and(eq(shops.id, shopId), eq(shops.organizationId, ctx.organizationId))`) before executing the query.
3. **Conversation Ownership (Anti-IDOR)**:
   - Every `/api/eva/conversations/[id]` and chat continuation query filters by `and(eq(evaConversations.id, conversationId), eq(evaConversations.organizationId, ctx.organizationId), eq(evaConversations.ownerId, ctx.ownerId))` — preventing cross-org or cross-owner thread access.
4. **Read-Only Query Enforcement**:
   - Tool modules import only read-only Drizzle query builders (`db.select(...)` + `eq`, `and`, `gte`, `lte`, `isNull`, `ilike`, `sql`, `desc`) and **never** import `insert`/`update`/`delete` against business tables.
   - Every tool invocation (success, denied shop, or error) is recorded in `eva_audit_logs`.
5. **Result Bound & PII Minimization**:
   - All list/search tools enforce hard `LIMIT` caps (`<= 50`) to prevent context bloat or mass data exfiltration, and exclude sensitive credentials/bank tokens.

---

## 6. Exact 1-Line Owner Navigation Integration Point

In [OwnerSidebar.tsx](file:///c:/Users/Gaurav/Desktop/optical-manager/components/owner/OwnerSidebar.tsx#L71-L78), `Sparkles` is already imported on line 18. Adding **Eva** to the Owner sidebar requires **only 1 line** inside `navItems`:

```ts
  const navItems = [
    { name: "Dashboard", href: "/owner", icon: LayoutDashboard },
    { name: "Shops", href: "/owner/shops", icon: Store },
    { name: "Reports", href: "/owner/reports", icon: TrendingUp },
    { name: "Analytics", href: "/owner/analytics", icon: BarChart3 },
    { name: "Promotion", href: "/owner/promotions", icon: Megaphone, hasDropdown: true },
    { name: "Eva AI", href: "/owner/eva", icon: Sparkles }, // <-- exact 1-line Owner nav integration
    { name: "Settings", href: "/owner/settings", icon: Settings },
  ];
```

- Zero changes to `ShopSidebar`, `/shop/*`, `OwnerShell`, `OwnerHeader`, or `proxy.ts`.

---

## 7. Implementation Checklist (Awaiting Approval)
1. Create `db/schema/eva.ts`, export in `db/schema/index.ts`, and generate/push the additive `eva_*` migration (`npx drizzle-kit generate` / `migrate`).
2. Build `eva/auth.ts`, `eva/types.ts`, `eva/prompts.ts`, `eva/repository.ts`, and the 9 read-only tools under `eva/tools/`.
3. Build `eva/orchestrator.ts` using `@google/generative-ai` + `getOrganizationAiConfig(ctx.organizationId)`.
4. Expose `/api/eva/chat`, `/api/eva/conversations`, and `/api/eva/conversations/[id]`.
5. Build `components/eva/*`, `app/(dashboard)/owner/eva/page.tsx`, and add the 1-line link in `components/owner/OwnerSidebar.tsx`.
6. Run `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run audit:selectors`, and verify `git status` shows zero unintended edits to existing files.
