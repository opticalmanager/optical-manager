import { db } from "@/lib/drizzle";
import {
  customers,
  inventory,
  orders,
  invoices,
  profiles,
  shops,
  vendors,
} from "@/db/schema";
import { eq, and, or, ilike, isNull, asc, desc } from "drizzle-orm";

export type ResolutionStatus = "exact" | "ambiguous" | "not_found";

export interface ResolvedCandidate<T> {
  id: string;
  label: string;
  sublabel?: string;
  record: T;
}

export interface EntityResolutionResult<T> {
  status: ResolutionStatus;
  candidates: Array<ResolvedCandidate<T>>;
  disambiguationPrompt?: string;
}

function toResolutionResult<T>(
  candidates: Array<ResolvedCandidate<T>>,
  entityName: string,
  query: string
): EntityResolutionResult<T> {
  if (candidates.length === 0) {
    return {
      status: "not_found",
      candidates: [],
      disambiguationPrompt: `No ${entityName} matched "${query}" in your organization.`,
    };
  }
  if (candidates.length === 1) {
    return {
      status: "exact",
      candidates,
    };
  }
  const numbered = candidates
    .slice(0, 8)
    .map((c, idx) => `${idx + 1}. ${c.label}${c.sublabel ? ` (${c.sublabel})` : ""}`)
    .join("\n");
  return {
    status: "ambiguous",
    candidates: candidates.slice(0, 8),
    disambiguationPrompt: `Multiple ${entityName} entries matched "${query}". Which one did you mean?\n${numbered}`,
  };
}

export async function resolveOrganizationShops(
  organizationId: string,
  query: string
) {
  const clean = query.trim();
  const rows = await db
    .select({
      id: shops.id,
      name: shops.name,
      address: shops.address,
      isActive: shops.isActive,
      settings: shops.settings,
    })
    .from(shops)
    .where(eq(shops.organizationId, organizationId))
    .orderBy(asc(shops.name));

  const lower = clean.toLowerCase();
  const matches = rows.filter((s) => {
    const nickname =
      s.settings && typeof s.settings === "object" && "nickname" in s.settings
        ? String((s.settings as { nickname?: string }).nickname || "")
        : "";
    return (
      s.name.toLowerCase().includes(lower) ||
      nickname.toLowerCase().includes(lower) ||
      (s.address || "").toLowerCase().includes(lower)
    );
  });

  const exact = matches.filter((s) => s.name.toLowerCase() === lower);
  const chosen = exact.length === 1 ? exact : matches;

  return toResolutionResult(
    chosen.map((s) => ({
      id: s.id,
      label: s.name,
      sublabel: s.address ? s.address.slice(0, 40) : s.isActive ? "Active" : "Inactive",
      record: s,
    })),
    "branch",
    clean
  );
}

export async function resolveInventoryItems(
  organizationId: string,
  query: string,
  shopId?: string
) {
  const clean = query.trim();
  const pattern = `%${clean}%`;
  const conditions = [
    eq(inventory.organizationId, organizationId),
    eq(inventory.isActive, true),
  ];
  if (shopId) {
    conditions.push(eq(inventory.shopId, shopId));
  }
  const searchCond = or(
    ilike(inventory.productCode, pattern),
    ilike(inventory.sku, pattern),
    ilike(inventory.name, pattern),
    ilike(inventory.model, pattern),
    ilike(inventory.brand, pattern)
  );
  if (searchCond) conditions.push(searchCond);

  const rows = await db
    .select({
      id: inventory.id,
      shopId: inventory.shopId,
      name: inventory.name,
      productCode: inventory.productCode,
      sku: inventory.sku,
      brand: inventory.brand,
      model: inventory.model,
      category: inventory.category,
      quantity: inventory.quantity,
      price: inventory.price,
    })
    .from(inventory)
    .where(and(...conditions))
    .orderBy(asc(inventory.name))
    .limit(12);

  const exactCode = rows.filter(
    (r) =>
      r.productCode?.toLowerCase() === clean.toLowerCase() ||
      r.sku?.toLowerCase() === clean.toLowerCase()
  );
  const chosen = exactCode.length === 1 ? exactCode : rows;

  return toResolutionResult(
    chosen.map((r) => ({
      id: r.id,
      label: `${r.productCode || r.sku || r.name} — ${r.name}`,
      sublabel: `Qty: ${r.quantity}, MRP: ₹${r.price || "0.00"}`,
      record: r,
    })),
    "inventory item",
    clean
  );
}

export async function resolveCustomers(
  organizationId: string,
  query: string,
  shopId?: string
) {
  const clean = query.trim();
  const pattern = `%${clean}%`;
  const conditions = [eq(customers.organizationId, organizationId)];
  if (shopId) conditions.push(eq(customers.shopId, shopId));

  const searchCond = or(
    ilike(customers.fullName, pattern),
    ilike(customers.phone, pattern),
    ilike(customers.registrationId, pattern)
  );
  if (searchCond) conditions.push(searchCond);

  const rows = await db
    .select({
      id: customers.id,
      shopId: customers.shopId,
      registrationId: customers.registrationId,
      fullName: customers.fullName,
      phone: customers.phone,
      city: customers.city,
    })
    .from(customers)
    .where(and(...conditions))
    .orderBy(asc(customers.fullName))
    .limit(12);

  return toResolutionResult(
    rows.map((c) => ({
      id: c.id,
      label: c.fullName,
      sublabel: `${c.registrationId || "No RegID"} · ${c.phone ? `****${c.phone.slice(-4)}` : "No phone"}`,
      record: c,
    })),
    "customer",
    clean
  );
}

export async function resolveOrders(
  organizationId: string,
  query: string,
  shopId?: string
) {
  const clean = query.trim();
  const pattern = `%${clean}%`;
  const conditions = [
    eq(orders.organizationId, organizationId),
    isNull(orders.deletedAt),
    isNull(invoices.deletedAt),
  ];
  if (shopId) conditions.push(eq(orders.shopId, shopId));

  const searchCond = or(
    ilike(orders.orderNumber, pattern),
    ilike(invoices.invoiceNumber, pattern),
    ilike(customers.fullName, pattern),
    ilike(customers.phone, pattern)
  );
  if (searchCond) conditions.push(searchCond);

  const rows = await db
    .select({
      orderId: orders.id,
      invoiceId: invoices.id,
      shopId: orders.shopId,
      orderNumber: orders.orderNumber,
      invoiceNumber: invoices.invoiceNumber,
      fulfillmentStatus: invoices.fulfillmentStatus,
      balanceDue: invoices.balanceDue,
      customerName: customers.fullName,
    })
    .from(orders)
    .innerJoin(invoices, eq(orders.invoiceId, invoices.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(and(...conditions))
    .orderBy(desc(orders.createdAt))
    .limit(12);

  return toResolutionResult(
    rows.map((o) => ({
      id: o.invoiceId,
      label: `${o.orderNumber} / ${o.invoiceNumber}`,
      sublabel: `${o.customerName} · ${o.fulfillmentStatus} · Due ₹${o.balanceDue}`,
      record: o,
    })),
    "order/invoice",
    clean
  );
}

export async function resolveStaffProfiles(
  organizationId: string,
  query: string
) {
  const clean = query.trim();
  const pattern = `%${clean}%`;
  const rows = await db
    .select({
      id: profiles.id,
      shopId: profiles.shopId,
      fullName: profiles.fullName,
      email: profiles.email,
      role: profiles.role,
      isActive: profiles.isActive,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.organizationId, organizationId),
        eq(profiles.role, "SHOP_MANAGER"),
        or(ilike(profiles.fullName, pattern), ilike(profiles.email, pattern))
      )
    )
    .orderBy(asc(profiles.fullName))
    .limit(12);

  return toResolutionResult(
    rows.map((p) => ({
      id: p.id,
      label: p.fullName,
      sublabel: `${p.email} · ${p.isActive ? "Active" : "Inactive"}`,
      record: p,
    })),
    "staff member",
    clean
  );
}

export async function resolveVendors(
  organizationId: string,
  query: string
) {
  const clean = query.trim();
  const pattern = `%${clean}%`;
  const rows = await db
    .select({
      id: vendors.id,
      shopId: vendors.shopId,
      name: vendors.name,
      category: vendors.category,
      phone: vendors.phone,
    })
    .from(vendors)
    .where(
      and(
        eq(vendors.organizationId, organizationId),
        or(ilike(vendors.name, pattern), ilike(vendors.phone, pattern))
      )
    )
    .orderBy(asc(vendors.name))
    .limit(12);

  return toResolutionResult(
    rows.map((v) => ({
      id: v.id,
      label: v.name,
      sublabel: `${v.category} · ${v.phone || "No phone"}`,
      record: v,
    })),
    "vendor",
    clean
  );
}
