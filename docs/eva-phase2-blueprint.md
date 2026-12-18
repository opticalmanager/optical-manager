# Eva — Owner AI Copilot (Phase 2: Transactional Read + Write Copilot) Blueprint

> **Status**: Architecture Blueprint (Pre-Implementation Review)  
> **Scope**: Phase 2 — Policy-Guarded Transactional Mutations, Editable Confirmation Cards, Audit Receipts, & Safe Undo  
> **Isolation Guarantee**: Strictly additive inside `eva/`, `app/api/eva/*`, `components/eva/`, and `db/schema/eva.ts` (`eva_*` tables only). Zero modifications to existing CRM pages, Shop UI, existing API routes, auth middleware, or business tables.

---

## 1. Verified Phase 1 Stack & Conventions

| Layer | Verified Implementation | Source |
| :--- | :--- | :--- |
| **DB Client & ORM** | `drizzle-orm` (`^0.40.1`) + `postgres` (`postgres-js` `^3.4.5`) over Supabase PostgreSQL (`db/schema/index.ts`). Atomic transactions execute via `await db.transaction(async (tx) => { ... })`. | `lib/drizzle.ts`, `services/*.service.ts` |
| **LLM SDK & Wrapper** | `@google/generative-ai` (`^0.24.1`) wrapped behind `EvaLlmProvider` (`GeminiEvaProvider`) using `GoogleGenerativeAI` + `generateContentStream`. Converts Zod schemas via `zodObjectToGeminiParameters` (`SchemaType.OBJECT/STRING/NUMBER/BOOLEAN/ARRAY`). *Schema note*: Gemini `FunctionDeclarationSchema` does **not** natively accept JSON Schema union `nullable` types; `unwrapZodType()` strips `ZodOptional`/`ZodNullable`/`ZodDefault`/`ZodEffects` cleanly so optional/nullable inputs serialize cleanly without schema rejection. | `eva/llm/provider.ts`, `package.json` |
| **Validation** | `zod` (`^3.24.4`) with `strictNoTenantFields` rejecting any LLM/client `organizationId` or `ownerUserId`. | `eva/tools/types.ts` |
| **Phase 1 Eva Layout** | Backend: `eva/security/contextGuard.ts`, `eva/repositories/evaStorage.ts`, `eva/tools/*`, `eva/llm/provider.ts`, `eva/orchestrator/*`, `eva/api/chatHandler.ts`, `eva/rateLimit.ts`<br>Routes: `app/api/eva/chat/route.ts`, `app/api/eva/conversations/route.ts`, `app/api/eva/conversations/[id]/route.ts`<br>UI: `app/(dashboard)/owner/eva/page.tsx`, `components/eva/*` | `eva/`, `app/api/eva/`, `components/eva/` |

---

## 2. Writable CRM Entities, Write Locations, Side Effects & Concurrency

### 2.1 Existing Write Logic Mapping & Reuse Strategy
| Domain | Primary Table(s) | Existing Write Location | Eva Phase 2 Execution Strategy |
| :--- | :--- | :--- | :--- |
| **Customers / Patients** | `customers` | `services/customer.service.ts` (`createCustomer`, `updateCustomer`, `generateRegistrationId`) | **Direct Reuse** (`updateCustomer` for Tier 1/2; `generateRegistrationId` + `createCustomer` inside `tx` for new customer) |
| **Prescriptions (Rx)** | `prescriptions` | `services/prescription.service.ts` (`createPrescription`, `updatePrescription`) | **Direct Reuse** wrapped in `eva/executor/` with `assertCustomerBelongsToOrg` & `assertShopBelongsToOrg` |
| **Inventory & Specs** | `inventory`, `frame_details`, `lens_details`, `contact_lens_details`, `accessory_details`, `sunglass_details` | `actions/inventory.actions.ts` (`create*ItemAction`, `update*ItemAction`, `quickUpdateInventoryAction`) + `services/inventory.service.ts` (`recordStockMovement`, `cloneInventoryCompanionDetails`) + `services/barcode-series.service.ts` (`expandCodeRangeForUnits`) | **Replicate Exact Transactional Logic in `eva/executor/`** (because `actions/inventory.actions.ts` invokes `getCurrentUser()` and `revalidatePath()` directly) |
| **Stock Transfers** | `stock_transfers`, `stock_transfer_items` | `services/stock-transfer.service.ts` (`createStockTransfer`, `approveStockTransfer`, `rejectStockTransfer`, `cancelStockTransfer`) | **Direct Reuse** of `createStockTransfer` (validates org ownership internally) inside `eva/executor/` |
| **Purchases** | `purchase_orders`, `purchase_order_items` | `services/purchase.service.ts` (`createPurchaseOrder`, `updatePurchaseOrder`) | **Direct Reuse** for PO creation when needed; Phase 2 focuses on stock/price/transfer/payment mutations |
| **Sales, Invoices & Payments** | `invoices`, `invoice_items`, `receipts`, `orders` | `actions/invoice.actions.ts`, `actions/order.actions.ts` (`updateOrderStatusAction`, `recordPartialPaymentAction`, `settleDuesWithDiscountAction`, `updateFullOrderAction`), `services/invoice.service.ts` (`generateInvoiceNumber`), `services/receipt.service.ts` (`generateReceiptNumber`, `generateOrderNumber`) | **Replicate Exact Transactional Logic in `eva/executor/`** (mirroring `recordPartialPaymentAction` receipt + balance math, and `updateOrderStatusAction` delay/reschedule flags + `order_edit_history`) |
| **Lab Job Cards** | `lens_fittings`, `lens_fitting_items` | `services/lens-fitting.service.ts` (`upsertLensFittingRecord`, `generateNextJobCardNumber`) | **Direct Reuse** of `upsertLensFittingRecord` inside `eva/executor/` |
| **Vendors / Suppliers** | `vendors` | `services/vendor.service.ts` (`createVendor`, `updateVendor`, `toggleVendorActive`) | **Direct Reuse** inside `eva/executor/` |
| **Appointments** | `appointments` | `services/appointment.service.ts` (`createAppointmentBooking`, `updateAppointmentStatus`) | **Direct Reuse** inside `eva/executor/` |
| **Shops & Staff** | `shops`, `profiles` | `services/shop.service.ts` (`createShop`, `updateShop`), `services/shop-manager.service.ts` (`createShopStaffAccount`, `updateStaffPermissions`, `toggleStaffStatus`) | **Direct Reuse** inside `eva/executor/` (strictly Owner-scoped; `deleteStaffAccount` excluded by Zero Deletions Policy) |

### 2.2 Transactional Side Effects & Optimistic Concurrency Columns
- **Concurrency Column Audit (`db/schema/*.ts`)**:
  - **Tables WITH `updatedAt` (`timestamp withTimezone`)**: `organizations`, `shops`, `profiles`, `customers`, `prescriptions`, `inventory`, `frame_details`, `lens_details`, `contact_lens_details`, `accessory_details`, `sunglass_details`, `invoices`, `receipts`, `orders`, `lens_fittings`, `stock_transfers`, `purchase_orders`, `purchase_order_items`, `vendors`, `vendor_payments`, `appointments`.
  - **Tables WITHOUT `updatedAt` (append-only or log/item tables)**: `invoice_items`, `stock_movements`, `stock_transfer_items`, `lens_fitting_items`, `order_edit_history`, `customer_credit_ledger`, `sales_return_items`, `purchase_return_items`.
  - **Strategy**: Every Tier 1/Tier 2 update captures `expectedUpdatedAt` (from the target row's `updatedAt`) **plus** a deterministic SHA-256 `snapshotHash` of the mutable fields at proposal time. On confirm, `eva/executor/` checks `updatedAt === expectedUpdatedAt` (or verifies `snapshotHash` inside `db.transaction(...)` with `SELECT ... FOR UPDATE`) and aborts with `409 Conflict` if stale.

- **Side-Effect Mapping**:
  - **Inventory Quantity Adjustment** -> updates `inventory.quantity` (or spawns `1-qty` serialized units via `expandCodeRangeForUnits` + `cloneInventoryCompanionDetails` when `unique_barcode_per_stock_unit` is ON) + inserts `stock_movements` (`ADJUSTMENT` / `INITIAL`).
  - **Stock Transfer Dispatch** -> inserts `stock_transfers` (`PENDING`) + `stock_transfer_items` + deducts source `inventory.quantity` + inserts `stock_movements` (`TRANSFER_OUT`).
  - **Invoice Partial Payment** -> updates `invoices.amountPaid`, `invoices.balanceDue`, `invoices.status` (`PENDING` -> `PAID`) + inserts `receipts` (using `generateReceiptNumber`) + optionally updates `orders.receiptId` & inserts `order_edit_history`.
  - **Order Fulfillment / Delivery Date Update** -> updates `invoices.fulfillmentStatus`, `invoices.estimatedDelivery`, `invoices.isRescheduled` + inserts `order_edit_history`.
  - **Lab Job Card Stage Update** -> updates `lens_fittings` stage booleans/dates (`isOrdered`, `isReceived`, `isQcDone`, `isReady`, `isDelivered`) + optionally syncs linked `invoices.fulfillmentStatus`.

---

## 3. 3-Tier Mutation Policy Classification

### Tier 1 — Low-Risk (Auto-Execute + Reversible Audit Receipt)
Single-record, non-financial, non-stock, non-credential updates that return a structured **Audit Receipt** with a 1-click **Undo**:
1. `update_customer_contact_or_notes`: Update customer `phone`, `email`, `address`, `city`, `pincode`, or `notes` (never touches `storeCredit`, `registrationId`, or billing).
2. `update_inventory_metadata`: Update item `rackLocation`, `minQuantity`, or `vendorName` (never touches `quantity`, `price`, `costPrice`, `sku`, or `productCode`).
3. `update_invoice_or_order_notes`: Update `invoices.notes` or `invoices.specialInstructions` (never touches totals, tax, status, or payments).
4. `update_appointment_status`: Update `appointments.status` (`PENDING` / `CONFIRMED` / `COMPLETED` / `CANCELLED` / `NO_SHOW`).

### Tier 2 — High-Risk (Mandatory Editable Confirmation Card)
LLM proposes a structured `eva_pending_actions` draft; **nothing mutates** until the Owner reviews, optionally edits fields in the UI card, and clicks **Confirm**:
1. `create_customer`: Create a new customer/patient in a verified branch (auto-generates `registrationId` via `generateRegistrationId`).
2. `create_prescription`: Record a new optical/contact-lens Rx (`prescriptions`) for an existing org customer.
3. `adjust_inventory_stock_or_price`: Adjust `inventory.quantity` (with `stock_movements` + per-unit serialization awareness), `price` (MRP), or `costPrice`.
4. `create_stock_transfer`: Dispatch stock from one org branch to another (`createStockTransfer`).
5. `update_order_fulfillment`: Update `fulfillmentStatus` (`PROCESSING`/`READY`/`DELIVERED`/`ON_HOLD`) or `estimatedDelivery` (records `order_edit_history`).
6. `record_invoice_payment`: Record a payment against an open invoice (`receipts` + `invoices.amountPaid`/`balanceDue`/`status`).
7. `update_lab_fitting_stage`: Advance or update a `lens_fittings` lab job card stage/due date (`upsertLensFittingRecord`).
8. `create_or_update_vendor`: Create a new supplier or update vendor contact/GSTIN/credit period (`vendors`).
9. `update_shop_profile_or_staff_status`: Update branch `name`, `phone`, `address`, `nickname`, or toggle staff `isActive` (`shop.service.ts` / `shop-manager.service.ts`).

### Tier 3 — Hard-Blocked (Zero Deletions Policy)
- **Strictly Forbidden**: Deleting invoices, orders, customers, prescriptions, inventory items, purchase orders, vendors, shops, or staff (`delete*`, `purge*`, `truncate*`, `drop*`).
- Any LLM or user request to delete records is intercepted by policy and refused politely, explaining Phase 2's **Zero Deletions Policy** (offering safe status updates like archiving/marking inactive via CRM UI if appropriate).

---

## 4. Domain Tool Routing Architecture

As Phase 2 expands beyond 8 tools (6 Phase 1 read tools + 13 Tier 1/2 write tools = 19 tools), `selectToolsForIntent()` in `eva/orchestrator/runEvaTurn.ts` will route by intent domain:
- `overview`: `list_organization_shops`, `compare_shops_performance`, `update_shop_profile_or_staff_status`
- `sales_billing`: `get_sales_summary`, `record_invoice_payment`, `update_invoice_or_order_notes`
- `inventory`: `get_inventory_overview`, `update_inventory_metadata`, `adjust_inventory_stock_or_price`, `create_stock_transfer`, `create_or_update_vendor`
- `orders_lab`: `search_orders`, `update_order_fulfillment`, `update_lab_fitting_stage`
- `customers_rx`: `get_customer_insights`, `update_customer_contact_or_notes`, `create_customer`, `create_prescription`, `update_appointment_status`

Maximum tools passed per Gemini turn: **6–8 tools** (matching the top 1–2 matched domains + core read lookup).

---

## 5. Additive Database Schema (`db/schema/eva.ts` + `0026_eva_phase2_actions.sql`)

Zero existing CRM tables modified. Adds `eva_pending_actions` and nullable Phase 2 audit columns on `eva_audit_logs`:

```ts
// New table: eva_pending_actions
export const evaPendingActions = pgTable("eva_pending_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  ownerUserId: uuid("owner_user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").notNull().references(() => evaConversations.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").references(() => evaMessages.id, { onDelete: "set null" }),
  toolName: varchar("tool_name", { length: 100 }).notNull(),
  tier: varchar("tier", { length: 10 }).notNull(), // "TIER_1" | "TIER_2"
  status: varchar("status", { length: 20 }).notNull().default("PENDING"), // "PENDING" | "CONFIRMED" | "REJECTED" | "EXPIRED" | "FAILED" | "UNDONE"
  targetTable: varchar("target_table", { length: 80 }).notNull(),
  targetRecordId: uuid("target_record_id"),
  proposedArgs: jsonb("proposed_args").$type<Record<string, unknown>>().notNull(),
  confirmedArgs: jsonb("confirmed_args").$type<Record<string, unknown>>(),
  beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
  afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown> | null>(),
  expectedUpdatedAt: timestamp("expected_updated_at", { withTimezone: true }),
  snapshotHash: varchar("snapshot_hash", { length: 64 }),
  idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Additive nullable columns on eva_audit_logs:
// - actionTier: varchar("action_tier", { length: 10 })          // "READ" | "TIER_1" | "TIER_2" | "BLOCKED"
// - pendingActionId: uuid("pending_action_id").references(() => evaPendingActions.id, { onDelete: "set null" })
// - beforeSnapshot: jsonb("before_snapshot")
// - afterSnapshot: jsonb("after_snapshot")
```

---

## 6. Phase 2 Executor & API Contracts

### 6.1 Isolated Modules (`eva/executor/`, `eva/policy/`)
- `eva/policy/mutationPolicy.ts`: Classifies tools into `READ`, `TIER_1`, `TIER_2`, `BLOCKED`, validates editable confirmation fields, and enforces Zero Deletions.
- `eva/executor/concurrency.ts`: `computeSnapshotHash()`, `verifyOptimisticConcurrency(expectedUpdatedAt, currentUpdatedAt, snapshotHash)`.
- `eva/executor/runPendingAction.ts`: Executes confirmed Tier 2 proposals (or auto-executed Tier 1 actions) inside `db.transaction(async (tx) => { ... })`, records `beforeSnapshot` / `afterSnapshot`, updates `eva_pending_actions` + `eva_audit_logs`, and returns an `AuditReceipt`.
- `eva/executor/undoAction.ts`: Reverts eligible Tier 1 (and reversible Tier 2 metadata) actions using `beforeSnapshot` after verifying no newer mutations occurred (`updatedAt` still matches `afterSnapshot.updatedAt`).

### 6.2 Owner-Only Phase 2 API Endpoints (`app/api/eva/actions/*`)
| Endpoint | Method | Request Body (Strict Zod) | Behavior & Response |
| :--- | :--- | :--- | :--- |
| `/api/eva/actions/[id]/confirm` | `POST` | `{ editedArgs?: Record<string, unknown>, idempotencyKey: string }` | Verifies Owner session + `organizationId`/`ownerUserId` ownership of `eva_pending_actions.id`, validates `PENDING` + non-expired, merges whitelisted `editedArgs`, checks optimistic concurrency (`409` on conflict), executes atomic `db.transaction`, returns `{ status: "CONFIRMED", receipt, afterSnapshot }`. |
| `/api/eva/actions/[id]/reject` | `POST` | `{ reason?: string }` | Marks `eva_pending_actions.status = "REJECTED"`, logs audit entry, returns `{ status: "REJECTED" }`. |
| `/api/eva/actions/[id]/undo` | `POST` | `{ idempotencyKey: string }` | Reverts eligible `CONFIRMED`/auto-executed Tier 1 mutation using `beforeSnapshot` if current row `updatedAt` matches `afterSnapshot.updatedAt` (`409` if modified since), marks `status = "UNDONE"`, returns `{ status: "UNDONE", restoredSnapshot }`. |

---

## 7. Phased Delivery Plan (Awaiting Approval)
- **Sub-Phase 2.1**: Additive DB schema (`eva_pending_actions` + `eva_audit_logs` columns), migration `0026_eva_phase2_actions.sql`, and `evaStorage` extensions.
- **Sub-Phase 2.2**: Mutation policy engine, optimistic concurrency helper, Tier 1 auto-execute tools + audit receipts + undo executor.
- **Sub-Phase 2.3**: Tier 2 transactional executors, `/api/eva/actions/[id]/confirm|reject|undo` routes, and domain-routed orchestrator SSE events (`confirmation_card`, `audit_receipt`).
- **Sub-Phase 2.4**: Isolated `components/eva/` Editable Confirmation Card, Audit Receipt + 1-click Undo UI, plus full Phase 2 security, concurrency, and regression test suite.
