import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import { db } from "@/lib/drizzle";
import { customers, inventory, invoices, shops } from "@/db/schema";
import { eq, and, or, ilike, ne, sql, isNull } from "drizzle-orm";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    
    if (!user || !user.organizationId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const query = (searchParams.get("q") ?? "").trim();
    const shopParam = searchParams.get("shopId");
    const includeSoldOut =
      searchParams.get("includeSoldOut") === "1" ||
      searchParams.get("includeSoldOut") === "true";

    let activeShopId: string | null = null;
    try {
      activeShopId = await resolveAuthorizedShop(user, shopParam);
    } catch (authErr: any) {
      return NextResponse.json({ error: authErr.message || "Forbidden" }, { status: 403 });
    }

    if (query.length < 1) {
      return NextResponse.json({ customers: [], inventory: [], invoices: [] });
    }

    // 1. Parallel Lookup: Search Patients (Customers) Org-Wide to prevent cross-branch duplicates
    const digitsOnly = query.replace(/\D/g, "");
    const customerOrs: any[] = [
      ilike(customers.fullName, `%${query}%`),
      ilike(customers.phone, `%${query}%`),
      ilike(customers.registrationId, `%${query}%`),
      ilike(customers.gstin, `%${query}%`),
    ];
    if (digitsOnly.length >= 4) {
      customerOrs.push(
        sql`regexp_replace(COALESCE(${customers.phone}, ''), '[^0-9]', '', 'g') LIKE ${`%${digitsOnly}%`}`
      );
    }

    const customerScope = and(
      eq(customers.organizationId, user.organizationId),
      or(...customerOrs)
    );

    const customerQuery = db
      .select({
        id: customers.id,
        shopId: customers.shopId,
        shopName: shops.name,
        name: customers.fullName,
        fullName: customers.fullName,
        phone: customers.phone,
        email: customers.email,
        registrationId: customers.registrationId,
        storeCredit: customers.storeCredit,
        dateOfBirth: customers.dateOfBirth,
        gender: customers.gender,
        bloodGroup: customers.bloodGroup,
        referredBy: customers.referredBy,
        gstin: customers.gstin,
        address: customers.address,
        city: customers.city,
        state: customers.state,
        pincode: customers.pincode,
        chiefComplaint: customers.chiefComplaint,
        familyHistory: customers.familyHistory,
        systemicIllness: customers.systemicIllness,
        allergies: customers.allergies,
      })
      .from(customers)
      .leftJoin(shops, eq(customers.shopId, shops.id))
      .where(customerScope)
      .orderBy(
        activeShopId
          ? sql`CASE WHEN ${customers.shopId} = ${activeShopId} THEN 0 ELSE 1 END`
          : customers.fullName,
        customers.fullName
      )
      .limit(15);

    // 2. Parallel Lookup: Search Stock Inventory (Frames, Lenses, etc.)
    const inventoryScope = and(
      eq(inventory.organizationId, user.organizationId),
      includeSoldOut ? sql`true` : ne(inventory.isActive, false),
      activeShopId
        ? or(
            eq(inventory.shopId, activeShopId),
            sql`${inventory.shopId} is null`
          )
        : sql`true`,
      or(
        ilike(inventory.name, `%${query}%`),
        ilike(inventory.productName, `%${query}%`),
        ilike(inventory.productCode, `%${query}%`),
        ilike(inventory.sku, `%${query}%`),
        ilike(inventory.brand, `%${query}%`),
        ilike(inventory.model, `%${query}%`)
      )
    );

    const inventoryQuery = db
      .select({
        id: inventory.id,
        name: inventory.name,
        productName: inventory.productName,
        productCode: inventory.productCode,
        sku: inventory.sku,
        category: inventory.category,
        brand: inventory.brand,
        model: inventory.model,
        price: inventory.price,
        sellingPrice: inventory.price,
        costPrice: inventory.costPrice,
        quantity: inventory.quantity,
        stockQuantity: inventory.quantity,
        stock_quantity: inventory.quantity,
        isActive: inventory.isActive,
        allowNegativeStock: inventory.allowNegativeStock,
        cgstPercent: inventory.cgstPercent,
        sgstPercent: inventory.sgstPercent,
        igstPercent: inventory.igstPercent,
      })
      .from(inventory)
      .where(inventoryScope)
      .limit(15);

    // 3. Parallel Lookup: Search Invoices Ledger (exclude soft-deleted invoices)
    const invoiceScope = activeShopId
      ? and(
          eq(invoices.shopId, activeShopId),
          isNull(invoices.deletedAt),
          ilike(invoices.invoiceNumber, `%${query}%`)
        )
      : and(
          eq(invoices.organizationId, user.organizationId),
          isNull(invoices.deletedAt),
          ilike(invoices.invoiceNumber, `%${query}%`)
        );

    const invoiceQuery = db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        total: invoices.total,
      })
      .from(invoices)
      .where(invoiceScope)
      .limit(10);

    // Execute queries in parallel to minimize response latency
    const [customerResults, inventoryResults, invoiceResults] = await Promise.all([
      customerQuery,
      inventoryQuery,
      invoiceQuery,
    ]);

    return NextResponse.json({
      customers: customerResults,
      inventory: inventoryResults,
      invoices: invoiceResults,
    });
  } catch (error: any) {
    console.error("Unified search route error:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error." },
      { status: 500 }
    );
  }
}
