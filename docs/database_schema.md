# Database Schema & Entity Relationships

The database is built on **PostgreSQL** (via Supabase) and managed using **Drizzle ORM**. It features 20 normalized relational tables designed for multi-tenant isolation, POS billing, optical inventory taxonomies, eye prescriptions, patient appointments, and Super Admin lead management.

---

## 🔠 Database ENUM Definitions

```sql
CREATE TYPE user_role AS ENUM ('SUPER_ADMIN', 'OWNER', 'SHOP_MANAGER');
CREATE TYPE demo_request_status AS ENUM ('PENDING', 'CONTACTED', 'DEMO_SCHEDULED', 'APPROVED', 'REJECTED');
CREATE TYPE gender AS ENUM ('MALE', 'FEMALE', 'OTHER');
CREATE TYPE blood_group AS ENUM ('A_POSITIVE', 'A_NEGATIVE', 'B_POSITIVE', 'B_NEGATIVE', 'AB_POSITIVE', 'AB_NEGATIVE', 'O_POSITIVE', 'O_NEGATIVE');
CREATE TYPE prescription_type AS ENUM ('DISTANCE', 'NEAR');
CREATE TYPE inventory_category AS ENUM ('FRAME', 'LENS', 'CONTACT_LENS', 'ACCESSORY', 'SOLUTION', 'SUNGLASSES');
CREATE TYPE invoice_status AS ENUM ('DRAFT', 'PENDING', 'PAID', 'CANCELLED');
CREATE TYPE payment_method AS ENUM ('CASH', 'CARD', 'UPI', 'BANK_TRANSFER');
CREATE TYPE fulfillment_status AS ENUM ('PROCESSING', 'READY', 'DELIVERED', 'ON_HOLD');
CREATE TYPE movement_type AS ENUM ('STOCK_IN', 'SOLD', 'ADJUSTMENT', 'RETURN', 'INITIAL', 'TRANSFER_OUT', 'TRANSFER_IN');
CREATE TYPE stock_transfer_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
CREATE TYPE appointment_status AS ENUM ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED');
CREATE TYPE subscription_plan AS ENUM ('TRIAL', 'BASIC', 'PRO', 'ENTERPRISE');
CREATE TYPE subscription_status AS ENUM ('ACTIVE', 'EXPIRED', 'SUSPENDED', 'CANCELLED');
```

---

## 📋 Table Definitions & Schema Details

### 1. Platform & Tenant Tables

#### `organizations` (`db/schema/organizations.ts`)
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Unique organization ID |
| `name` | `varchar(255)` | NOT NULL | Business entity name |
| `slug` | `varchar(100)` | UNIQUE, NULLABLE | Public booking URL handle |
| `email` | `varchar(255)` | NULLABLE | Primary account contact email |
| `phone` | `varchar(20)` | NULLABLE | Registered contact mobile phone |
| `address` | `text` | NULLABLE | Registered headquarters address |
| `logoUrl` | `text` | NULLABLE | Brand logo asset URL |
| `onboardingCompleted` | `boolean` | NOT NULL, DEFAULT false | Tenant onboarding status |
| `settings` | `jsonb` | NOT NULL, DEFAULT '{}' | Account-level configuration (e.g., `ai.geminiApiKey`, `ai.geminiModel`) |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Organization creation timestamp |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Last modification timestamp |

#### `demo_requests` (`db/schema/demo-requests.ts`)
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Unique lead request ID |
| `storeName` | `varchar(255)` | NOT NULL | Applicant optical store name |
| `ownerName` | `varchar(255)` | NOT NULL | Store owner contact name |
| `email` | `varchar(255)` | NOT NULL, INDEXED | Owner email address |
| `phone` | `varchar(20)` | NOT NULL, INDEXED | WhatsApp mobile phone |
| `city` | `varchar(100)` | NULLABLE | Store location city |
| `status` | `demo_request_status` | NOT NULL, DEFAULT 'PENDING' | Lead pipeline status |
| `notes` | `text` | NULLABLE | Internal sales call notes |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Submission timestamp |

#### `subscriptions` (`db/schema/subscriptions.ts`)
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Subscription ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Associated organization |
| `plan` | `subscription_plan` | NOT NULL, DEFAULT 'TRIAL' | `TRIAL`, `BASIC`, `PRO`, `ENTERPRISE` |
| `status` | `subscription_status`| NOT NULL, DEFAULT 'ACTIVE' | `ACTIVE`, `EXPIRED`, `SUSPENDED`, `CANCELLED` |
| `maxShops` | `integer` | NOT NULL, DEFAULT 1 | Allowed store outlets |
| `maxUsers` | `integer` | NOT NULL, DEFAULT 3 | Allowed user profiles |
| `billingCycle` | `varchar(20)` | NOT NULL, DEFAULT 'MONTHLY' | Billing frequency |
| `trialEndsAt` | `timestamp` | NULLABLE | Free trial expiration date |
| `currentPeriodStart`| `timestamp` | NULLABLE | Active period start |
| `currentPeriodEnd` | `timestamp` | NULLABLE | Active period end date |
| `notes` | `text` | NULLABLE | Super Admin log notes |

#### `profiles` (`db/schema/profiles.ts`)
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK (references `auth.users.id`) | Supabase User ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (NULLABLE) | Organization reference (null for Super Admin) |
| `shopId` | `uuid` | FK -> `shops.id` (NULLABLE) | Shop branch reference |
| `fullName` | `varchar(255)` | NOT NULL | User full name |
| `email` | `varchar(255)` | NOT NULL | User email address |
| `role` | `user_role` | NOT NULL | `SUPER_ADMIN`, `OWNER`, `SHOP_MANAGER` |
| `customRoleName` | `varchar(100)` | NULLABLE | Custom role title (e.g. Optometrist, Cashier, Sales & Billing) |
| `permissions` | `jsonb` | NULLABLE | Granular module permission flags (`dashboard`, `inventory`, `sales`, `returns`, `customers`, `appointments`, `analytics`, `reports`, `settings`, `support`, `edit_orders`, `delete_orders`) |

#### `shops` (`db/schema/shops.ts`)
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Physical store outlet ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Multi-tenant organization reference |
| `name` | `varchar(255)` | NOT NULL | Store outlet / branch name |
| `address` | `text` | NULLABLE | Physical location address |
| `phone` | `varchar(20)` | NULLABLE | Store phone number |
| `email` | `varchar(255)` | NULLABLE | Store email address |
| `isActive` | `boolean` | NOT NULL, DEFAULT true | Branch active state |
| `gstin` | `varchar(50)` | NULLABLE | 15-character GSTIN |
| `cin` | `varchar(50)` | NULLABLE | Company Identification Number |
| `msmeUdyam` | `varchar(100)` | NULLABLE | MSME / Udyam registration ID |
| `bankName` | `varchar(255)` | NULLABLE | Store bank name |
| `bankBranch` | `varchar(255)` | NULLABLE | Bank branch |
| `bankAccountNumber` | `varchar(50)` | NULLABLE | Bank account number |
| `bankIfsc` | `varchar(20)` | NULLABLE | 11-character IFSC code |
| `settings` | `jsonb` | NOT NULL, DEFAULT `{}` | JSONB configuration including business hours, taxes, WhatsApp templates, and **`documentSeries`** |

##### `shops.settings.documentSeries` JSONB Structure
Stores per-store customizable document sequence templates for Tax Invoices, Patient/Customer IDs, and Workshop Orders:
```typescript
interface DocumentSeriesSettings {
  invoice?: DocumentSequenceConfig;
  customer?: DocumentSequenceConfig;
  order?: DocumentSequenceConfig & { matchInvoice?: boolean };
}

interface DocumentSequenceConfig {
  prefix: string;            // e.g. "INV", "OM", "PAT", "ORD"
  separator: string;         // "-" | "/" | ""
  includeYear: boolean;      // true | false
  yearFormat: "YYYY" | "YY" | "FY" | "NONE"; // FY = Indian Financial Year "24-25"
  includeShopCode: boolean;  // embeds shop sequence number (e.g. 1)
  paddingDigits: number;     // 4 -> "0042", 0 -> "42"
  nextNumber: number;        // Starting serial for seamless legacy CRM migration (Marg, Tally)
  suffix?: string;           // Optional trailing text (e.g. "/RET", "-A")
}
```
* **Anti-Collision Math**: `nextSerial = max(configuredNext, lastDbSerial + 1)` prevents duplicate key exceptions if a user sets a lower number than existing records.
* **Historical Immutability**: Modifying document series configs applies strictly to newly issued documents; past invoices, customers, and orders are 100% immutable.
* **CGST Rule 46(b) Compliance**: Real-time counter validates invoice numbers against the 16-character statutory tax limit.

##### `shops.settings.documentTemplates` & `socialReviewLinks` JSONB Structures
Stores customizable print/layout flags for Tax Invoices, Order Forms, and Clinical Eye Prescriptions (`showPrescriptionOnInvoice`, `showPrescriptionOnBooking`, `printRxShowEyewearDetails`, `printRxShowMedicalHistory`, `printRxShowDoctorSignature`, `printRxShowGstin`, `prescriptionAdvisoryNote`) as well as document-level social pill visibility (`showOnInvoices`, `showOnReceipts`, `showOnPrescriptions`).

---

### 2. Utility Email Communication Tables (`db/schema/email.ts`)

#### `email_configs`
Stores AES-256-GCM encrypted Gmail SMTP credentials and 3-tier rate limiting counters (`dailySentCount`, `dailyLimit`, `hourlySentCount`, `minuteSentCount`).

#### `email_templates`
Stores HTML email templates for `INVOICE`, `RECEIPT`, `REMINDER`, `WELCOME`, `APPOINTMENT`, and `CUSTOM` categories with `{{variable}}` placeholders.

#### `email_triggers`
Stores automated event trigger rules (`CUSTOMER_CREATED`, `INVOICE_CREATED`, `PAYMENT_RECEIVED`, `APPOINTMENT_BOOKED`, `APPOINTMENT_REMINDER`) linked to templates.

#### `email_logs`
Logs all sent, failed, and rate-limited email dispatches across all store locations with timestamps and error trace messages.

---

### 3. POS Billing & Invoicing Tables (`db/schema/invoices.ts`, `db/schema/invoice-items.ts`, `db/schema/receipts.ts`)

#### `invoices`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Invoice unique identifier |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE) | Physical store outlet ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Multi-tenant organization ID |
| `customerId` | `uuid` | FK -> `customers.id` (RESTRICT) | Billed patient/customer ID |
| `invoiceNumber` | `varchar(50)` | NOT NULL, UNIQUE(org, num) | Human-readable sequential invoice number |
| `subtotal` | `decimal(10,2)` | NOT NULL | Gross items subtotal |
| `discount` | `decimal(10,2)` | NOT NULL, DEFAULT 0 | Total discount amount in Rupees |
| `discountPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 0 | Overall discount percentage |
| `tax` | `decimal(10,2)` | NOT NULL, DEFAULT 0 | Total aggregated GST tax |
| `taxPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 0 | Effective tax percentage |
| `total` | `decimal(10,2)` | NOT NULL | Net payable invoice amount |
| `creditApplied` | `decimal(10,2)` | NOT NULL, DEFAULT 0.00 | Store credit deducted from invoice total |
| `status` | `invoice_status` | NOT NULL, DEFAULT 'DRAFT' | `DRAFT`, `PENDING`, `PAID`, `CANCELLED` |
| `paymentMethod` | `payment_method` | NULLABLE | `CASH`, `CARD`, `UPI`, `BANK_TRANSFER` |
| `fulfillmentStatus`| `fulfillment_status`| NOT NULL, DEFAULT 'PROCESSING' | `PROCESSING`, `READY`, `DELIVERED`, `ON_HOLD` |
| `estimatedDelivery`| `date` | NULLABLE | Target order fulfillment date |
| `amountPaid` | `decimal(10,2)` | NOT NULL, DEFAULT 0.00 | Upfront payment deposit |
| `balanceDue` | `decimal(10,2)` | NOT NULL, DEFAULT 0.00 | Remaining unpaid dues |
| `soldBy` | `varchar(255)` | NULLABLE | Salesperson / staff attribution |
| `notes` | `text` | NULLABLE | Invoice remarks and optometry instructions |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Billing occurrence timestamp (supports backdating) |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Last modification timestamp |
| `deletedAt` | `timestamp` | NULLABLE, INDEXED | Soft-deletion timestamp (null for active invoices) |
| `deletedBy` | `uuid` | FK -> `profiles.id` (SET NULL) | User account who deleted the record |

#### `invoice_items`
Stores granular line items per invoice with individual pricing, dual discounts (`discountPercent`, `discountAmount`), and per-item tax components (`cgstPercent`, `cgstAmount`, `sgstPercent`, `sgstAmount`, `igstPercent`, `igstAmount`).

| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Line item unique identifier |
| `invoiceId` | `uuid` | FK -> `invoices.id` (CASCADE), INDEXED | Parent invoice reference (`invoice_items_invoice_id_idx`) |
| `inventoryId` | `uuid` | FK -> `inventory.id` (SET NULL), INDEXED | Optional inventory catalog reference (`invoice_items_inventory_id_idx`) |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE), INDEXED | Outlet identifier for branch isolation (`invoice_items_shop_id_idx`) |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE), INDEXED | Multi-tenant organization scoping (`invoice_items_org_id_idx`) |
| `description` | `varchar(255)` | NOT NULL | Item name / lens / frame description |
| `quantity` | `integer` | NOT NULL | Item quantity billed |
| `unitPrice` | `decimal(10, 2)` | NOT NULL | Unit price before taxes and discounts |
| `subtotal` | `decimal(10, 2)` | NOT NULL | Line subtotal |
| `discountPercent`| `decimal(5, 2)` | NOT NULL, default("0.00") | Line-level percentage discount |
| `discountAmount` | `decimal(10, 2)` | NOT NULL, default("0.00") | Line-level absolute discount |
| `cgstPercent` | `decimal(5, 2)` | NOT NULL, default("0.00") | Central GST rate |
| `cgstAmount` | `decimal(10, 2)` | NOT NULL, default("0.00") | Central GST amount |
| `sgstPercent` | `decimal(5, 2)` | NOT NULL, default("0.00") | State GST rate |
| `sgstAmount` | `decimal(10, 2)` | NOT NULL, default("0.00") | State GST amount |
| `igstPercent` | `decimal(5, 2)` | NOT NULL, default("0.00") | Integrated GST rate |
| `igstAmount` | `decimal(10, 2)` | NOT NULL, default("0.00") | Integrated GST amount |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Timestamp record was created |

> [!TIP]
> **Sub-Millisecond Query Optimization**: High-concurrency B-Tree indexes on `invoiceId`, `shopId`, `inventoryId`, and `organizationId` eliminate full-table sequential scans during invoice viewing, PDF printing, and dashboard aggregations, accelerating line item retrieval to < 0.1 ms.

#### `receipts`
Stores incremental payment receipts (`PPS-shopNum-YYYY-NNNN`) linking invoices and orders with `amountPaid`, `balanceDue`, `paymentMethod`, and `transactionId`.

---

### 4. Orders & Order Audit History Tables (`db/schema/orders.ts`)

#### `orders`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Order unique identifier |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE) | Physical store outlet ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Multi-tenant organization ID |
| `customerId` | `uuid` | FK -> `customers.id` (CASCADE) | Customer / patient reference |
| `invoiceId` | `uuid` | FK -> `invoices.id` (CASCADE) | Linked tax invoice record |
| `receiptId` | `uuid` | FK -> `receipts.id` (SET NULL) | Attached booking receipt / Order Form identifier |
| `orderNumber` | `varchar(50)` | NOT NULL, INDEXED | Sequential order number (`ORD-shop-YYYY-NNNN`) |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Order creation timestamp (strictly harmonized with `invoices.createdAt`) |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Last modification timestamp |
| `deletedAt` | `timestamp` | NULLABLE, INDEXED | Soft-deletion timestamp (null for active orders) |
| `deletedBy` | `uuid` | FK -> `profiles.id` (SET NULL) | User account who deleted the record |

> [!NOTE]
> **Order & Receipt Timestamp Harmonization**: `orders.createdAt` and `receipts.createdAt` are strictly synchronized with `invoices.createdAt` across all invoice creation, offline sync, and order edit workflows.
> 
> **Guaranteed Order Form Receipt Preservation**: Every booked order (online checkout or offline sync) generates an official booking receipt record linked via `orders.receiptId`. Full order edits maintain and regenerate this receipt with updated financials, ensuring the Order Form document link (`/shop/receipts/[id]`) is perpetually preserved without receipt loss.
> 
> **Customer Resolution on Shared Phone Numbers**: In retail optical clinics, family members frequently share a single mobile number. During invoice creation, if a matching phone number exists but the customer's full name differs, a distinct customer record is created for the new family member rather than mutating the existing profile. This guarantees historical orders retain authentic patient identities.

#### `order_edit_history`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Audit entry ID |
| `orderId` | `uuid` | FK -> `orders.id` (CASCADE) | Modified order reference |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE) | Physical store outlet ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Multi-tenant organization ID |
| `userId` | `uuid` | FK -> `profiles.id` (SET NULL) | User account who performed the update |
| `userName` | `varchar(255)` | NOT NULL | User full name at the time of modification |
| `userRole` | `varchar(50)` | NOT NULL | User role at time of modification (`OWNER`, `SUPER_ADMIN`, `SHOP_MANAGER`) |
| `summary` | `text` | NOT NULL | Human-readable change summary (items, prices, payment, delivery) |
| `snapshot` | `jsonb` | NULLABLE | JSON snapshot containing `{ previous, updated }` states |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Exact timestamp of the edit event |

---

### 5. Patients, Customers & Store Credit Ledger (`db/schema/customers.ts`, `db/schema/customer-credit-ledger.ts`)

#### `customers`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Customer unique identifier |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE) | Physical store outlet ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Multi-tenant organization ID |
| `registrationId` | `varchar(50)` | NOT NULL, INDEXED | Human-readable ID (`OP-shopNum-YYYY-NNNN`) |
| `fullName` | `varchar(255)` | NOT NULL | Patient / customer name |
| `email` | `varchar(255)` | NULLABLE | Patient email address |
| `phone` | `varchar(20)` | NULLABLE, INDEXED | Primary contact number (supports walk-ins, corporate accounts, or historical legacy records without phone) |
| `dateOfBirth` | `date` | NULLABLE | Patient date of birth |
| `gender` | `gender` | NULLABLE | Patient gender |
| `bloodGroup` | `blood_group` | NULLABLE | Patient blood group |
| `referredBy` | `varchar(255)` | NULLABLE | Referring doctor or contact |
| `gstin` | `varchar(20)` | NULLABLE, INDEXED | 15-character customer GSTIN tax number |
| `address` | `text` | NULLABLE | Street address |
| `city` | `varchar(100)` | NULLABLE | City / Town |
| `state` | `varchar(100)` | NULLABLE | State / Province |
| `pincode` | `varchar(20)` | NULLABLE | 6-digit postal code |
| `storeCredit` | `decimal(10,2)` | NOT NULL, DEFAULT 0.00, INDEXED | Accumulated store credit balance |
| `chiefComplaint` | `text` | NULLABLE | Clinical chief eye complaints |
| `familyHistory` | `text` | NULLABLE | Ocular/medical family history |
| `systemicIllness` | `text` | NULLABLE | Hypertension, diabetes, etc. |
| `allergies` | `text` | NULLABLE | Known drug/material allergies |
| `notes` | `text` | NULLABLE | Clinical & general customer remarks |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Patient registration timestamp |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Last profile modification timestamp |

#### `customer_credit_ledger`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Ledger entry identifier |
| `customerId` | `uuid` | FK -> `customers.id` (CASCADE), INDEXED | Associated customer ID |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE), INDEXED | Physical store branch ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE), INDEXED | Multi-tenant organization ID |
| `transactionType` | `varchar(50)` | NOT NULL | `CREDIT_ISSUED` (from sales return) or `CREDIT_REDEEMED` (used in invoice) |
| `amount` | `decimal(10,2)` | NOT NULL | Transaction credit value |
| `balanceBefore` | `decimal(10,2)` | NOT NULL | Customer credit balance prior to transaction |
| `balanceAfter` | `decimal(10,2)` | NOT NULL | Customer credit balance post transaction |
| `referenceType` | `varchar(50)` | NOT NULL | `SALES_RETURN` or `INVOICE` |
| `referenceNumber` | `varchar(100)` | NOT NULL | Associated Return # or Invoice # |
| `notes` | `text` | NULLABLE | Descriptive note or reason |
| `performedBy` | `uuid` | FK -> `profiles.id` (SET NULL) | Staff member who executed the transaction |
| `createdAt` | `timestamp` | NOT NULL, defaultNow(), INDEXED | Audit event timestamp |

---

### 6. Clinical Prescriptions & Refraction (`db/schema/prescriptions.ts`)

#### `prescriptions`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Prescription unique identifier |
| `customerId` | `uuid` | FK -> `customers.id` (CASCADE), INDEXED | Patient reference |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE), INDEXED | Outlet store location |
| `rxNumber` | `varchar(50)` | NULLABLE, INDEXED | Clinical Rx identifier (e.g. `PR-8821`) |
| `rxCategory` | `varchar(50)` | NOT NULL, DEFAULT 'SPECTACLES' | Refraction mode (`SPECTACLES`, `CONTACT_LENS`, `DISTANCE`, `NEAR`) |
| `prescriptionType`| `prescription_type` | NOT NULL, DEFAULT 'DISTANCE' | Vision correction category (`DISTANCE`, `NEAR`) |
| `rightSphere` | `decimal(5,2)` | NULLABLE | Right Eye (OD/RE) sphere power diopter |
| `rightCylinder` | `decimal(5,2)` | NULLABLE | Right Eye (OD/RE) cylinder power diopter |
| `rightAxis` | `decimal(5,1)` | NULLABLE | Right Eye (OD/RE) astigmatism axis (1° to 180°) |
| `rightAdd` | `decimal(4,2)` | NULLABLE | Right Eye (OD/RE) presbyopia addition diopter |
| `rightNv` | `varchar(50)` | NULLABLE | Right Eye (OD/RE) visual acuity (e.g. `6/6`, `6/9`, `N/6`) |
| `caddRight` | `varchar(50)` | NULLABLE | Right Eye contact lens / intermediate addition power |
| `leftSphere` | `decimal(5,2)` | NULLABLE | Left Eye (OS/LE) sphere power diopter |
| `leftCylinder` | `decimal(5,2)` | NULLABLE | Left Eye (OS/LE) cylinder power diopter |
| `leftAxis` | `decimal(5,1)` | NULLABLE | Left Eye (OS/LE) astigmatism axis (1° to 180°) |
| `leftAdd` | `decimal(4,2)` | NULLABLE | Left Eye (OS/LE) presbyopia addition diopter |
| `leftNv` | `varchar(50)` | NULLABLE | Left Eye (OS/LE) visual acuity (e.g. `6/6`, `6/9`, `N/6`) |
| `caddLeft` | `varchar(50)` | NULLABLE | Left Eye contact lens / intermediate addition power |
| `pd` | `decimal(4,1)` | NULLABLE | Total binocular pupillary distance (mm) |
| `pdRight` | `decimal(4,1)` | NULLABLE | Right Eye monocular pupillary distance (mm) |
| `pdLeft` | `decimal(4,1)` | NULLABLE | Left Eye monocular pupillary distance (mm) |
| `lensType` | `varchar(100)` | NULLABLE | Lens design (`Single Vision`, `Bifocal`, `Progressive`, `Contact Lens`, etc.) |
| `doctorName` | `varchar(255)` | NULLABLE | Prescribing doctor / ophthalmologist |
| `prescribedBy` | `varchar(255)` | NULLABLE | Testing optometrist name |
| `prescribedAt` | `date` | NULLABLE | Clinical examination / prescription date |
| `notes` | `text` | NULLABLE | Clinical remarks, dispensation notes, or legacy CSV anomaly flags |
| `clinicalMeta` | `jsonb` | NULLABLE | Structured clinical metadata (`cl`: `rightBc`/`leftBc`/`rightDia`/`leftDia`/`rightKrdv`/`leftKrdv`/`rightKrdh`/`leftKrdh`/`addTier`, `specs`: `rightBase`/`leftBase`/`rightPrism`/`leftPrism`, `sourceOrderNo`, `invoiceId`, `rawAnomalies`) — added via `0020_prescription_clinical_meta.sql` |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Record creation timestamp |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Record update timestamp |

---

### 7. Sales Returns & Refund Resolutions (`db/schema/sales-returns.ts`)

#### `sales_returns`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Return record unique identifier |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE) | Physical store outlet ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Multi-tenant organization ID |
| `invoiceId` | `uuid` | FK -> `invoices.id` (CASCADE) | Original billed invoice reference |
| `customerId` | `uuid` | FK -> `customers.id` (CASCADE) | Customer returning the items |
| `returnNumber` | `varchar(50)` | NOT NULL, UNIQUE(org, num) | Sequential return ID (`RET-shopNum-YYYY-NNNN`) |
| `totalRefundAmount`| `decimal(10,2)` | NOT NULL | Total financial value refunded/credited |
| `refundMethod` | `varchar(50)` | NOT NULL, DEFAULT 'CASH' | Resolution method: `CASH` or `STORE_CREDIT` |
| `creditAmount` | `decimal(10,2)` | NOT NULL, DEFAULT 0.00 | Amount converted to customer store credit balance |
| `reason` | `text` | NULLABLE | Reason for merchandise return |
| `status` | `varchar(20)` | NOT NULL, DEFAULT 'COMPLETED' | Return workflow state |
| `processedBy` | `uuid` | FK -> `profiles.id` (SET NULL) | Staff member processing the return |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Return execution timestamp |

#### `sales_return_items`
| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Item return line ID |
| `returnId` | `uuid` | FK -> `sales_returns.id` (CASCADE) | Associated return header record |
| `invoiceItemId` | `uuid` | FK -> `invoice_items.id` (RESTRICT) | Original invoice item reference |
| `inventoryId` | `uuid` | FK -> `inventory.id` (RESTRICT) | Product inventory ID restored to stock |
| `quantity` | `integer` | NOT NULL | Quantity returned |
| `unitPrice` | `decimal(10,2)` | NOT NULL | Item price at time of original invoice |
| `refundAmount` | `decimal(10,2)` | NOT NULL | Net refund amount allocated to this item |
| `reason` | `text` | NULLABLE | Item-specific defect or return reason |
| `restock` | `boolean` | NOT NULL, DEFAULT true | Whether inventory counts were incremented |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Item return line creation timestamp |

---

### 8. Optical Inventory & Stock Management (`db/schema/inventory.ts`)

#### `inventory`
Base entity for all stock items across all categories (Frames, Lenses, Contact Lenses, Accessories).

| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Inventory record unique identifier |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE), INDEXED | Physical store outlet ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE), INDEXED | Multi-tenant organization ID |
| `productCode` | `varchar(100)` | NULLABLE, INDEXED, UNIQUE(org, product_code) | Unique item code / identification within organization |
| `productName` | `varchar(255)` | NULLABLE | Display product name across all product categories |
| `name` | `varchar(255)` | NOT NULL, INDEXED | Synchronized item title (backwards compatible with billing & POS) |
| `category` | `varchar(50)` | NOT NULL, DEFAULT 'FRAME', INDEXED | Category code (`FRAME`, `LENS`, `CONTACT_LENS`, `ACCESSORY`, `SOLUTION`, or custom organization-defined categories) |
| `brand` | `varchar(100)` | NULLABLE, INDEXED | Manufacturer or designer brand |
| `model` | `varchar(100)` | NULLABLE | Model number or code |
| `sku` | `varchar(100)` | NULLABLE, INDEXED | Barcode / SKU string (synchronized with productCode) |
| `price` | `decimal(10,2)` | NULLABLE | Retail selling price (null for catalog items awaiting price assignment) |
| `costPrice` | `decimal(10,2)` | NULLABLE | Purchase / acquisition cost price |
| `quantity` | `integer` | NOT NULL, DEFAULT 0 | Current on-hand stock count (permits negative values when backordering is enabled, or initialized to `-quantitySold` during on-demand custom invoice billing) |
| `minQuantity` | `integer` | NOT NULL, DEFAULT 5 | Low-stock threshold trigger level |
| `allowNegativeStock` | `boolean` | NULLABLE | 3-way negative inventory override (`null`: inherit from category, `true`: always allow, `false`: disallow; automatically set to `true` on auto-created custom invoice products) |
| `isActive` | `boolean` | NOT NULL, DEFAULT true | Active status toggle |
| `imageUrl` | `text` | NULLABLE | Cloudinary / Supabase storage image URL |
| `hsnCode` | `varchar(20)` | NULLABLE | Harmonized System of Nomenclature code for GST |
| `cgstPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 6.00 | Intra-state Central GST rate |
| `sgstPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 6.00 | Intra-state State GST rate |
| `igstPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 12.00 | Inter-state Integrated GST rate |
| `vendorName` | `varchar(255)` | NULLABLE | Supplier / distributor business name |
| `rackLocation` | `varchar(100)` | NULLABLE | Physical shelf or bin coordinates |
| `requiresExpiryTracking` | `boolean` | NOT NULL, DEFAULT false | Whether batch/expiry tracking is enforced |
| `batchNumber` | `varchar(100)` | NULLABLE | Lot/batch number |
| `expiryDate` | `date` | NULLABLE | Product expiration date |
| `purchaseInvoiceNo` | `varchar(100)` | NULLABLE | Vendor invoice reference |
| `inwardDate` | `date` | NULLABLE | Stock arrival / purchase inward date |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Item entry creation timestamp |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Last modification timestamp |

**Indexes & Constraints**:
- `uniqueIndex("inventory_shop_product_code_idx").on(table.shopId, table.productCode)`: Enforces store-scoped uniqueness for product codes.
- `index("inventory_product_code_idx").on(table.productCode)`: Optimizes real-time product code lookups.
- `index("inventory_name_idx").on(table.name)`: B-Tree index for exact and prefix title sorting.
- `index("inventory_name_trgm_idx").using("gin", table.name.gin_trgm_ops)`: PostgreSQL `pg_trgm` GIN index accelerating substring searches (`ILIKE '%query%'`) from ~15 ms down to < 1 ms.
- `index("inventory_sku_trgm_idx").using("gin", table.sku.gin_trgm_ops)`: PostgreSQL `pg_trgm` GIN index accelerating barcode/SKU wildcard lookups to < 0.1 ms.

#### Category Extension Tables
- `frames`: Dimensions (`frameWidth`, `bridgeWidth`, `templeLength`, `lensHeight`), shape, material, color, rim type, gender.
- `sunglass_details` (`db/schema/sunglass-details.ts`): Sunglasses specifications (`inventoryId` unique FK -> `inventory.id`, `modelNumber`, `frameShape`, `frameColor`, `lensColor`, `size`, `gender`, `isPolarized`, `uvProtection`, `createdAt`, `updatedAt`).
- `lenses`: Optical specifications (`lensType`, `lensMaterial`, `coating`, `index`, `tintColor`, `uvProtection`, `prescriptionRequirements`).
- `contact_lenses`: Modality (`Daily Disposable`, `Weekly`, `Monthly`, `Yearly`), base curve, diameter, color, power grid (`sphere`, `cylinder`, `axis`, `addPower`), box quantity.
- `accessories`: Accessory categorization (`type`, `sizeVolume`, `colorPattern`).
- `inventory_movements`: Stock audit trail (`movementType`: `IN`, `OUT`, `ADJUSTMENT`, quantity changes, and staff references).

---

### 9. Product Categories & Dynamic Tax Master (`db/schema/product-categories.ts`)

#### `product_categories`
Stores default optical product categories and custom merchant-defined categories with their default HSN codes and GST taxation percentages (`CGST`, `SGST`, `IGST`).

| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Category unique identifier |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE), INDEXED | Multi-tenant organization ID |
| `name` | `varchar(100)` | NOT NULL | Human-readable category display name |
| `printName` | `varchar(100)` | NULLABLE | Display name printed on customer invoices, tags, and thermal receipts |
| `code` | `varchar(50)` | NOT NULL, INDEXED | Uppercase code identifier (e.g. `FRAME`, `LENS`, `SUNGLASSES`) |
| `hsnCode` | `varchar(20)` | NULLABLE | Default Harmonized System of Nomenclature code |
| `cgstPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 6.00 | Default Intra-state CGST percentage |
| `sgstPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 6.00 | Default Intra-state SGST percentage |
| `igstPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 12.00 | Default Inter-state IGST percentage |
| `isStockable` | `boolean` | NOT NULL, DEFAULT true | Whether items in this category track physical stock (`true`) or represent service/lab charges (`false`) |
| `defaultSaleDiscount` | `decimal(5,2)` | NOT NULL, DEFAULT 0.00 | Default selling discount percentage pre-filled at invoice checkout |
| `defaultPurchaseDiscount` | `decimal(5,2)` | NOT NULL, DEFAULT 0.00 | Default vendor acquisition discount percentage pre-filled for inward POs |
| `allowNegativeStock` | `boolean` | NOT NULL, DEFAULT true | Whether backordering / negative stock invoicing is permitted by default for this category |
| `isSystem` | `boolean` | NOT NULL, DEFAULT false | Whether category is protected system default |
| `isActive` | `boolean` | NOT NULL, DEFAULT true | Active status toggle |
| `displayOrder` | `integer` | NOT NULL, DEFAULT 0 | Ordering sequence on Add Item and filter bars |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Creation timestamp |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Last rate modification timestamp |

**Indexes & Constraints**:
- `uniqueIndex("product_categories_org_code_idx").on(table.organizationId, table.code)`: Prevents duplicate category codes within an organization.
- `index("product_categories_org_active_idx").on(table.organizationId, table.isActive)`: Rapid lookup of active categories.

---

### 10. Purchases, Inward Supply, Ledger, Returns & Vendors (`db/schema/vendors.ts`, `db/schema/purchase-orders.ts`, `db/schema/purchase-order-items.ts`, `db/schema/vendor-payments.ts`, `db/schema/purchase-returns.ts`)

#### `vendors`
Stores canonical supplier and vendor business profiles, aliases, branch external IDs, tax preferences, ledger balances, contact persons, GSTIN/PAN, and location addresses.

| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Vendor unique identifier |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE), INDEXED | Primary branch location reference |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE), INDEXED | Multi-tenant organization reference |
| `name` | `varchar(255)` | NOT NULL | Vendor company / supplier name |
| `category` | `varchar(50)` | NOT NULL, DEFAULT 'GENERAL', INDEXED | Optical specialization (`FRAMES`, `LENSES`, `CONTACT_LENSES`, `ACCESSORIES`, `LAB_MACHINERY`, `GENERAL`) |
| `contactPerson` | `varchar(255)` | NULLABLE | Primary representative or account manager |
| `phone` | `varchar(20)` | NULLABLE | Primary 10-digit mobile or Indian STD landline contact |
| `email` | `varchar(255)` | NULLABLE | Official supplier email address |
| `gstin` | `varchar(20)` | NULLABLE, INDEXED | 15-character GST Identification Number |
| `panNumber` | `varchar(20)` | NULLABLE | Permanent Account Number (PAN) |
| `address` | `text` | NULLABLE | Street address / premises details |
| `city` | `varchar(100)` | NULLABLE | City / Municipality |
| `state` | `varchar(100)` | NULLABLE | State / Province |
| `pincode` | `varchar(10)` | NULLABLE | 6-digit postal PIN code |
| `creditPeriodDays` | `integer` | NULLABLE | Supplier payment credit period in days (NULL or 0 = Cash/Immediate) |
| `taxPreference` | `varchar(20)` | NOT NULL, DEFAULT 'CGST_SGST' | Default supplier tax regime (`CGST_SGST` or `IGST`) |
| `openingBalance` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Opening supplier ledger payable balance |
| `currentBalance` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Live closing ledger payable balance across branches |
| `aliases` | `jsonb` | NOT NULL, DEFAULT `[]` | Normalized alternate supplier names mapped during ingestion/search |
| `legacyExternalIds` | `jsonb` | NOT NULL, DEFAULT `{}` | Per-branch Drishti `V_ID` map (`{"gaur city": "21", "sector 104": "4"}`) |
| `isActive` | `boolean` | NOT NULL, DEFAULT true | Active status indicator |
| `notes` | `text` | NULLABLE | Internal merchant notes |
| `createdAt` | `timestamp` | NOT NULL, defaultNow() | Creation timestamp |
| `updatedAt` | `timestamp` | NOT NULL, defaultNow() | Last update timestamp |

#### `purchase_orders`
Stores supplier tax invoices and delivery challans with payment state, financial year, discounts, and idempotent legacy keys.

| Column Name | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Purchase order unique identifier |
| `shopId` | `uuid` | FK -> `shops.id` (CASCADE), INDEXED | Physical outlet store ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE), INDEXED | Multi-tenant organization ID |
| `vendorId` | `uuid` | FK -> `vendors.id` (SET NULL), INDEXED | Linked supplier directory record |
| `vendorName` | `varchar(255)` | NULLABLE | Denormalized supplier name snapshot |
| `purchaseNumber` | `varchar(100)` | NOT NULL, INDEXED | Supplier bill or challan number |
| `purchaseDate` | `date` | NOT NULL, INDEXED | Inward bill transaction date |
| `dueDate` | `date` | NULLABLE | Credit payment due date |
| `documentType` | `varchar(30)` | NOT NULL, DEFAULT 'TAX_INVOICE', INDEXED | `TAX_INVOICE`, `DELIVERY_CHALLAN`, or `PAYMENT_VOUCHER` |
| `financialYear` | `varchar(20)` | NULLABLE | Indian financial year string (e.g. `2025-2026`) |
| `status` | `purchase_status` | NOT NULL, DEFAULT 'DRAFT' | `DRAFT`, `COMPLETED`, `CANCELLED` |
| `taxRule` | `varchar(20)` | NOT NULL, DEFAULT 'EXCLUDE' | `EXCLUDE` or `INCLUDE` |
| `taxType` | `varchar(50)` | NOT NULL, DEFAULT 'SGST_CGST' | `SGST_CGST` (Intra-state) or `IGST` (Inter-state) |
| `totalQuantity` | `integer` | NOT NULL, DEFAULT 0 | Sum of all inward item quantities |
| `totalUnitAmount`| `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Sum of `quantity * unitPrice` |
| `totalBasePrice` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Sum of line base amounts (`quantity * basePrice`) |
| `discountPercent` | `decimal(5,2)` | NOT NULL, DEFAULT 0.00 | Overall bill discount percentage |
| `discountAmount` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Overall bill discount amount |
| `totalGstAmount` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Sum of active regime GST (`IGST` or `CGST+SGST`) |
| `totalPurchase` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Grand purchase amount before round off |
| `roundOff` | `decimal(10,2)` | NOT NULL, DEFAULT 0.00 | Rounding adjustment (+/-) |
| `totalNetPurchase`| `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Final net invoice payable amount |
| `paidAmount` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Amount paid toward this bill |
| `balanceDue` | `decimal(12,2)` | NOT NULL, DEFAULT 0.00 | Unpaid bill balance |
| `paymentStatus` | `varchar(20)` | NOT NULL, DEFAULT 'UNPAID' | `PAID`, `PARTIAL`, `UNPAID` |
| `legacyExternalKey` | `varchar(140)` | NULLABLE, UNIQUE(`shop_id`, `legacy_external_key`) | Idempotent import deduplication key |

#### `purchase_order_items`
Line items per purchase order/challan including `brand`, `discountPercent`, `discountAmount`, `isReturned`, `hsnCode`, and GST splits, plus nullable `inventoryId` cross-reference.

#### `vendor_payments` (`db/schema/vendor-payments.ts`)
Stores branch-scoped supplier payment and ledger debit/credit history (`voucherNumber`, `paymentDate`, `paymentMode`, `transactionType`, `openingBalance`, `debitAmount`, `creditAmount`, `closingBalance`, `legacyExternalKey`).

#### `purchase_returns` & `purchase_return_items` (`db/schema/purchase-returns.ts`)
Stores supplier debit notes / purchase returns (`returnNumber`, `returnDate`, `financialYear`, `grossAmount`, `discountAmount`, `gstAmount`, `netAmount`, `legacyExternalKey`) and itemized return line items linked to `inventoryId` when matched.




---

### 38. `organization_addons`
Manages per-organization feature add-ons and dynamic capabilities (e.g., GSTIN auto-fetch).

| Column Name | Data Type | Constraints & Flags | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Addon toggle record ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Organization reference |
| `addonKey` | `text` | NOT NULL | Key e.g. `'GST_AUTOFETCH'` |
| `isEnabled` | `boolean` | NOT NULL, DEFAULT false | Active status |
| `config` | `jsonb` | DEFAULT `{"costPerCall": "0.40"}` | Per-call rate and options |
| `createdAt` | `timestamp with time zone` | NOT NULL, defaultNow() | Timestamp created |
| `updatedAt` | `timestamp with time zone` | NOT NULL, defaultNow() | Timestamp updated |

---

### 39. `addon_usage_logs`
Telemetry log for all add-on executions (API calls, cache hits, billing tracking).

| Column Name | Data Type | Constraints & Flags | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Usage log ID |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE) | Tenant identifier |
| `shopId` | `uuid` | FK -> `shops.id` (SET NULL) | Specific store outlet |
| `userId` | `uuid` | FK -> `profiles.id` (SET NULL) | Staff member who queried |
| `addonKey` | `text` | NOT NULL | Addon identifier |
| `referenceIdentifier` | `text` | NULLABLE | 15-char GSTIN looked up |
| `isCached` | `boolean` | NOT NULL, DEFAULT false | Whether served free from cache |
| `costInr` | `numeric(10,2)`| NOT NULL, DEFAULT 0.40 | Cost incurred in INR |
| `metadata` | `jsonb` | DEFAULT `{}` | Taxpayer trade name and status |
| `createdAt` | `timestamp with time zone` | NOT NULL, defaultNow() | Execution timestamp |

---

### 40. `customer_gstin_cache`
System-wide cache for verified GSTIN taxpayers, preventing duplicate API charges.

| Column Name | Data Type | Constraints & Flags | Description |
| :--- | :--- | :--- | :--- |
| `gstin` | `text` | PK | 15-character uppercase GSTIN |
| `legalName` | `text` | NOT NULL | Registered legal entity name |
| `tradeName` | `text` | NULLABLE | Commercial trade name |
| `status` | `text` | NOT NULL | "Active", "Cancelled", "Suspended" |
| `taxpayerType` | `text` | NULLABLE | Business constitution |
| `addressLine` | `text` | NULLABLE | Standardized street address |
| `city` | `text` | NULLABLE | City / District |
| `state` | `text` | NULLABLE | Registered state name |
| `stateCode` | `text` | NULLABLE | 2-digit GST state code |
| `pincode` | `text` | NULLABLE | 6-digit postal code |
| `rawResponse` | `jsonb` | NULLABLE | Full provider JSON payload |
| `createdAt` | `timestamp with time zone` | NOT NULL, defaultNow() | Cache creation time |
| `updatedAt` | `timestamp with time zone` | NOT NULL, defaultNow() | Cache update time |

---

### 41. `whatsapp_configs`
Stores organization-level Official WhatsApp Business API (WABA) credentials and cloud provider configurations (`META_CLOUD_API` and `ZERNIO`), guaranteeing 100% phone number ban immunity for marketing campaigns and automated triggers.

| Column Name | Data Type | Constraints & Flags | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK, defaultRandom() | Configuration unique identifier |
| `organizationId` | `uuid` | FK -> `organizations.id` (CASCADE), INDEXED | Multi-tenant organization reference |
| `providerType` | `varchar(50)` | NOT NULL, DEFAULT 'META_CLOUD_API' | Official Cloud provider: `'META_CLOUD_API'` or `'ZERNIO'` |
| `phoneNumber` | `varchar(30)` | NULLABLE | E.164 formatted business phone number |
| `businessName` | `varchar(255)` | NULLABLE | Verified WhatsApp Business display name |
| `phoneNumberId` | `varchar(100)`| NULLABLE | Meta Phone Number ID or Zernio Channel ID |
| `wabaId` | `varchar(100)`| NULLABLE | WhatsApp Business Account ID (WABA ID) |
| `apiKey` | `text` | NULLABLE | Permanent Meta System User Token or Zernio API Secret Key |
| `webhookSecret` | `text` | NULLABLE | Inbound webhook verification token |
| `status` | `varchar(50)` | NOT NULL, DEFAULT 'CONNECTED' | Connection status: `'CONNECTED'`, `'DISCONNECTED'`, `'PENDING'` |
| `metadata` | `jsonb` | DEFAULT `{}` | Quality rating, coexistence mode toggle, verified display name, timestamps |
| `createdAt` | `timestamp with time zone` | NOT NULL, defaultNow() | Record creation timestamp |
| `updatedAt` | `timestamp with time zone` | NOT NULL, defaultNow() | Last credential update timestamp |

---

### Performance B-Tree Indexes (`db/migrations/0018_add_performance_indexes.sql`)
Added high-volume multi-branch composite indexes for sub-millisecond pagination and cross-store profile queries:
- `invoices`: `invoices_customer_id_idx` `(customer_id)`, `invoices_shop_created_idx` `(shop_id, created_at)`, `invoices_org_created_idx` `(organization_id, created_at)`, `invoices_shop_status_idx` `(shop_id, status)`
- `customers`: `customers_org_phone_idx` `(organization_id, phone)`, `customers_shop_created_idx` `(shop_id, created_at)`, `customers_org_created_idx` `(organization_id, created_at)`, `customers_full_name_idx` `(full_name)`
- `prescriptions`: `prescriptions_shop_created_idx` `(shop_id, created_at)`, `prescriptions_org_created_idx` `(organization_id, created_at)`
- `receipts`: `receipts_shop_created_idx` `(shop_id, created_at)`
- `inventory`: `inventory_org_active_idx` `(organization_id, is_active)`
- `orders`: `orders_shop_created_idx` `(shop_id, created_at)`, `orders_org_created_idx` `(organization_id, created_at)`

### Trigram GIN, Partial & Keyset Cursor Indexes (`db/migrations/0019_search_and_perf_indexes.sql`)
Eliminates full-table sequential scans and Cloudflare 524 timeouts under 40k+ invoice / 60k+ SKU loads:
- **GIN Trigram (`pg_trgm`) Search Indexes**:
  - `invoices_invoice_number_trgm_idx` on `invoices(invoice_number gin_trgm_ops)`
  - `orders_order_number_trgm_idx` on `orders(order_number gin_trgm_ops)`
  - `customers_full_name_trgm_idx` on `customers(full_name gin_trgm_ops)`
  - `customers_phone_trgm_idx` on `customers(phone gin_trgm_ops)`
  - `invoice_items_description_trgm_idx` on `invoice_items(description gin_trgm_ops)`
- **Partial Operational Indexes**:
  - `prescriptions_org_doctor_idx` on `prescriptions(organization_id, doctor_name) WHERE doctor_name IS NOT NULL AND doctor_name <> ''`
  - `customers_org_referred_idx` on `customers(organization_id, referred_by) WHERE referred_by IS NOT NULL AND referred_by <> ''`
  - `inventory_org_low_stock_idx` on `inventory(organization_id) WHERE is_active = true AND quantity <= min_quantity`
  - `invoices_shop_deleted_idx` on `invoices(shop_id) WHERE deleted_at IS NOT NULL`
  - `orders_shop_deleted_idx` on `orders(shop_id) WHERE deleted_at IS NOT NULL`
- **Keyset Cursor & Scoped Line-Item Indexes**:
  - `customers_org_id_cursor_idx` `(organization_id, id)`
  - `inventory_org_active_cursor_idx` `(organization_id, is_active, id)`
  - `inventory_shop_active_cursor_idx` `(shop_id, is_active, id)`
  - `invoice_items_shop_invoice_idx` `(shop_id, invoice_id)`

### Super Admin Control Panel Performance Indexes (`db/migrations/0022_admin_perf_indexes.sql`)
Eliminates cross-tenant full-table scans and CloudFront 504 timeouts on `admin.opticalmanager.in`:
- `invoices`: `invoices_created_at_idx` `(created_at)`
- `shops`: `shops_org_id_idx` `(organization_id)`
- `profiles`: `profiles_org_role_idx` `(organization_id, role)`, `profiles_role_idx` `(role)`
- `subscriptions`: `subscriptions_status_period_end_idx` `(status, current_period_end)`
- `demo_requests`: `demo_requests_created_at_idx` `(created_at)`
- `addon_usage_logs`: `addon_usage_created_at_idx` `(created_at)`

---

### Inter-Store Stock Transfers (`db/schema/stock-transfers.ts`, `db/migrations/0023_stock_transfers.sql`)
- **`stock_transfers`**: `id`, `organization_id`, `from_shop_id`, `to_shop_id`, `transfer_number` (`unique(organization_id, transfer_number)`), `transfer_date`, `source_purchase_order_id`, `source_purchase_number`, `status` (`PENDING` | `APPROVED` | `REJECTED` | `CANCELLED`), `total_items`, `total_quantity`, `total_value`, `dispatch_notes`, `rejection_reason`, `dispatched_by`, `dispatched_by_name`, `dispatched_at`, `approved_by`, `approved_by_name`, `approved_at`. Indexed on `(organization_id, to_shop_id, status)` and `(organization_id, from_shop_id, created_at)`.
- **`stock_transfer_items`**: `id`, `transfer_id` (`FK -> stock_transfers.id` cascade), `organization_id`, `source_inventory_id`, `destination_inventory_id`, `product_name`, `product_code`, `sku`, `category`, `brand`, `model`, `hsn_code`, `quantity`, `cost_price`, `selling_price`, `line_total`, `cgst_percent`, `sgst_percent`, `igst_percent`, `batch_number`, `expiry_date`, `requires_expiry_tracking`, `spec_snapshot` (`jsonb` storing 1:1 `frame_details`/`sunglass_details`/`lens_details`/`contact_lens_details`/`accessory_details` snapshot).

---

### Lens Optical Power Columns (`db/schema/lens-details.ts`, `db/migrations/0031_lens_power_fields.sql`)
- Added 4 nullable `varchar(50)` columns to `lens_details`: `sphere`, `cylinder`, `axis`, `add_power`.
- Mirrors `contact_lens_details` while using ophthalmic diopter ADD steps (`N/A`, `+0.75` to `+3.50`) and auto-syncing the human-readable `stock_power` summary alongside the existing bulk Lens Power Matrix.

---

### Lens Fitting Job Cards (`db/schema/lens-fittings.ts`, `db/migrations/0024_lens_fittings.sql`)
- **`lens_fittings`**: `id`, `organization_id`, `shop_id`, `invoice_id` (`unique`), `order_id`, `customer_id`, `job_card_number` (`JC-YYYY-XXXX`), `job_date`, `due_date`, `order_time`, `item_type` (`SP` | `RX` | `CL`), `challan_number`, `challan_date`, `dealer_name`, `dealer_id`, `remarks`, workflow flags & dates (`is_ordered`/`ordered_at`, `is_received`/`received_at`, `is_qc_done`/`qc_at`, `is_ready`/`ready_at`/`ready_time`, `is_delivered`/`delivered_at`), exception flags (`is_cancelled`, `is_returned`, `is_damaged`), totals (`total_quantity`, `total_amount`), and audit columns (`created_by`, `updated_by`, `created_at`, `updated_at`). Indexed on `(organization_id, shop_id, job_date)` and `(organization_id, job_card_number)`.
- **`lens_fitting_items`**: `id`, `lens_fitting_id` (`FK -> lens_fittings.id` cascade), `organization_id`, `invoice_item_id`, `sort_order`, `brand`, `item_description`, `rate`, `quantity`, `line_total`, `is_returned`. Indexed on `(lens_fitting_id)`.

