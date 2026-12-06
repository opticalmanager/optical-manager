import { offlineDB, type CachedCustomer, type CachedInventory } from "./db";

const CACHE_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes cooldown unless forced
const BATCH_SIZE = 2500;
const inFlightWarmShops = new Set<string>();

async function withSingleFlightLock<T>(
  lockName: string,
  shopId: string,
  fn: () => Promise<T>,
  onBusy: () => T
): Promise<T> {
  if (inFlightWarmShops.has(shopId)) {
    return onBusy();
  }
  inFlightWarmShops.add(shopId);
  try {
    if (typeof navigator !== "undefined" && (navigator as any).locks?.request) {
      return await (navigator as any).locks.request(
        lockName,
        { ifAvailable: true },
        async (lock: any) => {
          if (!lock) return onBusy();
          return await fn();
        }
      );
    }
    return await fn();
  } finally {
    inFlightWarmShops.delete(shopId);
  }
}

export async function warmCache(
  shopId: string,
  force = false,
  onStart?: () => void
): Promise<{ success: boolean; message: string }> {
  if (typeof window === "undefined" || !navigator.onLine) {
    return { success: false, message: "Offline — cannot refresh cache" };
  }

  if (!shopId) {
    return { success: false, message: "No active shop ID provided" };
  }

  return withSingleFlightLock(
    `om-warm-cache-${shopId}`,
    shopId,
    async () => {
      try {
        const metaKey = `last_cache_warm_${shopId}`;
        const lastWarmRecord = await offlineDB.sync_metadata.get(metaKey);
        const lastSyncRecord = await offlineDB.sync_metadata.get(`last_sync_timestamp_${shopId}`);

        const existingCount = await offlineDB.cached_customers.where("shopId").equals(shopId).count();

        if (!force && lastWarmRecord?.value && existingCount > 0) {
          const lastWarmTime = new Date(lastWarmRecord.value).getTime();
          if (Date.now() - lastWarmTime < CACHE_COOLDOWN_MS) {
            return { success: true, message: "Cache is already up to date" };
          }
        }

        onStart?.();
        await offlineDB.ensureShopDataIsolation(shopId);

        const canDoIncremental = !force && existingCount > 0 && Boolean(lastSyncRecord?.value);

        // 1. Incremental sync (small delta in a single call)
        if (canDoIncremental) {
          const incUrl = `/api/offline/sync-all?since=${encodeURIComponent(lastSyncRecord!.value)}`;
          const syncRes = await fetch(incUrl, { cache: "no-store" });
          if (syncRes.ok) {
            const syncData = await syncRes.json();
            const customers: CachedCustomer[] = syncData.customers || [];
            const inventoryItems: CachedInventory[] = syncData.inventory || [];
            const appointments = syncData.appointments || [];
            const orders = syncData.orders || [];
            const invoices = syncData.invoices || [];
            const returns = syncData.returns || [];

            await offlineDB.bulkSaveAllShopData({
              shopId,
              shop: syncData.shop || null,
              organization: syncData.organization || null,
              customers,
              inventory: inventoryItems,
              appointments,
              orders,
              invoices,
              returns,
              isIncremental: true,
            });

            const syncIso = syncData.timestamp || new Date().toISOString();
            await commitSyncTimestamps(shopId, metaKey, syncIso, true);
            return {
              success: true,
              message: `Offline databank synchronized (${customers.length} patients, ${inventoryItems.length} products, ${appointments.length} appointments, ${orders.length} orders)`,
            };
          }
        }

        // 2. Full sync via chunked keyset-paginated batches so large chains (25k+ rows) never stall DB or browser UI
        const metaRes = await fetch("/api/offline/sync-all?mode=meta", { cache: "no-store" });
        if (metaRes.ok) {
          const metaData = await metaRes.json();
          const appointments = metaData.appointments || [];
          const orders = metaData.orders || [];
          const invoices = metaData.invoices || [];
          const returns = metaData.returns || [];

          await offlineDB.bulkSaveAllShopData({
            shopId,
            shop: metaData.shop || null,
            organization: metaData.organization || null,
            appointments,
            orders,
            invoices,
            returns,
            isIncremental: false,
            skipCustomerDelete: true,
            skipInventoryDelete: true,
          });

          // Stream customer directory in keyset batches
          let totalCustomers = 0;
          let custCursor: string | null = null;
          let custBatchIdx = 0;
          let custHasMore = true;
          let batchesComplete = true;

          while (custHasMore) {
            const qs = new URLSearchParams({
              mode: "customers",
              limit: String(BATCH_SIZE),
            });
            if (custCursor) qs.set("afterId", custCursor);

            const res = await fetch(`/api/offline/sync-all?${qs.toString()}`, { cache: "no-store" });
            if (!res.ok) {
              batchesComplete = false;
              break;
            }
            const json = await res.json();
            const batchCustomers: CachedCustomer[] = json.customers || [];

            await offlineDB.bulkSaveAllShopData({
              shopId,
              customers: batchCustomers,
              isIncremental: custBatchIdx > 0,
              skipCustomerDelete: custBatchIdx > 0,
              skipInventoryDelete: true,
            });

            totalCustomers += batchCustomers.length;
            custHasMore = Boolean(json.hasMore && json.nextCursor);
            custCursor = json.nextCursor || null;
            custBatchIdx++;

            if (custHasMore) {
              await new Promise((r) => setTimeout(r, 50));
            }
          }

          // Stream active inventory directory in keyset batches
          let totalInventory = 0;
          let invCursor: string | null = null;
          let invBatchIdx = 0;
          let invHasMore = batchesComplete;

          while (invHasMore) {
            const qs = new URLSearchParams({
              mode: "inventory",
              limit: String(BATCH_SIZE),
            });
            if (invCursor) qs.set("afterId", invCursor);

            const res = await fetch(`/api/offline/sync-all?${qs.toString()}`, { cache: "no-store" });
            if (!res.ok) {
              batchesComplete = false;
              break;
            }
            const json = await res.json();
            const batchInv: CachedInventory[] = json.inventory || [];

            await offlineDB.bulkSaveAllShopData({
              shopId,
              inventory: batchInv,
              isIncremental: invBatchIdx > 0,
              skipCustomerDelete: true,
              skipInventoryDelete: invBatchIdx > 0,
            });

            totalInventory += batchInv.length;
            invHasMore = Boolean(json.hasMore && json.nextCursor);
            invCursor = json.nextCursor || null;
            invBatchIdx++;

            if (invHasMore) {
              await new Promise((r) => setTimeout(r, 50));
            }
          }

          if (batchesComplete) {
            const syncIso = metaData.timestamp || new Date().toISOString();
            await commitSyncTimestamps(shopId, metaKey, syncIso, false);

            console.log(
              `[OfflineCache] Synchronized chunked full databank for shop ${shopId}: ` +
                `${totalCustomers} customers, ${totalInventory} inventory, ` +
                `${appointments.length} appointments, ${orders.length} orders`
            );

            const userSession = await offlineDB.getUserSessionOffline();
            precacheAppRoutes(userSession?.role).catch(() => {});

            return {
              success: true,
              message: `Offline databank synchronized (${totalCustomers} patients, ${totalInventory} products, ${appointments.length} appointments, ${orders.length} orders)`,
            };
          }
        }

        // Legacy fallback if meta/chunked flow failed
        const [custRes, invRes] = await Promise.all([
          fetch("/api/offline/customers", { cache: "no-store" }),
          fetch("/api/offline/inventory", { cache: "no-store" }),
        ]);

        if (!custRes.ok || !invRes.ok) {
          console.warn("[OfflineCache] Server databanks unavailable (status:", custRes.status, invRes.status, ")");
          return {
            success: false,
            message: "Offline databanks temporarily unavailable from cloud. Continuing with local offline storage.",
          };
        }

        const custData = await custRes.json();
        const invData = await invRes.json();

        const customers: CachedCustomer[] = (custData.customers || []).map((c: any) => ({
          id: c.id,
          shopId: c.shopId,
          organizationId: c.organizationId,
          registrationId: c.registrationId,
          fullName: c.fullName,
          email: c.email || null,
          phone: c.phone,
          dateOfBirth: c.dateOfBirth ? String(c.dateOfBirth) : null,
          gender: c.gender || null,
          bloodGroup: c.bloodGroup || null,
          referredBy: c.referredBy || null,
          address: c.address || null,
          city: c.city || null,
          state: c.state || null,
          pincode: c.pincode || null,
          storeCredit: c.storeCredit ? String(c.storeCredit) : "0.00",
          updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : new Date().toISOString(),
        }));

        const inventoryItems: CachedInventory[] = (invData.inventory || []).map((i: any) => ({
          id: i.id,
          shopId: i.shopId,
          organizationId: i.organizationId,
          name: i.name,
          category: i.category,
          brand: i.brand || null,
          model: i.model || null,
          sku: i.sku || null,
          price: i.price ? String(i.price) : "0.00",
          quantity: typeof i.quantity === "number" ? i.quantity : 0,
          isActive: Boolean(i.isActive),
          cgstPercent: i.cgstPercent ? String(i.cgstPercent) : "0.00",
          sgstPercent: i.sgstPercent ? String(i.sgstPercent) : "0.00",
          igstPercent: i.igstPercent ? String(i.igstPercent) : "0.00",
          updatedAt: i.updatedAt ? new Date(i.updatedAt).toISOString() : new Date().toISOString(),
        }));

        await offlineDB.bulkSaveAllShopData({
          shopId,
          customers,
          inventory: inventoryItems,
          isIncremental: false,
        });

        await commitSyncTimestamps(shopId, metaKey, new Date().toISOString(), false);

        const userSession = await offlineDB.getUserSessionOffline();
        precacheAppRoutes(userSession?.role).catch(() => {});

        return {
          success: true,
          message: `Offline databank updated (${customers.length} patients, ${inventoryItems.length} products)`,
        };
      } catch (error: any) {
        console.error("[OfflineCache] Cache warming failed:", error);
        return { success: false, message: error.message || "Failed to warm offline cache" };
      }
    },
    () => ({ success: true, message: "Offline sync already in progress" })
  );
}

async function commitSyncTimestamps(
  shopId: string,
  metaKey: string,
  syncIso: string,
  isIncremental: boolean
): Promise<void> {
  await offlineDB.sync_metadata.put({ key: metaKey, value: syncIso, updatedAt: syncIso });
  await offlineDB.sync_metadata.put({
    key: `last_sync_timestamp_${shopId}`,
    value: syncIso,
    updatedAt: syncIso,
  });
  await offlineDB.sync_metadata.put({
    key: "last_sync_timestamp",
    value: syncIso,
    updatedAt: syncIso,
  });

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("offline-databank-updated", {
        detail: { shopId, timestamp: syncIso, isIncremental },
      })
    );
  }
}

// Precache lightweight offline POS & paginated operational tabs while excluding heavy analytics/report SSR pages.
export const CORE_SHOP_ROUTES = [
  "/offline",
  "/shop/dashboard",
  "/shop/orders",
  "/shop/customers",
  "/shop/inventory",
  "/shop/appointments",
  "/shop/returns",
  "/shop/invoices/new",
  "/shop/patients/new",
];

export const CORE_OWNER_ROUTES = [
  "/offline",
  "/owner/shops",
  "/owner/settings",
  ...CORE_SHOP_ROUTES.filter((r) => r !== "/offline"),
];

export async function precacheAppRoutes(role?: string): Promise<void> {
  if (typeof window === "undefined" || !navigator.onLine || !("caches" in window)) {
    return;
  }

  // In development mode, Turbopack compiles every requested route on the fly.
  if (process.env.NODE_ENV === "development") {
    return;
  }

  try {
    const cache = await caches.open("optical-manager-html-v20");
    const routesToPrecache =
      role === "OWNER" ? CORE_OWNER_ROUTES : CORE_SHOP_ROUTES;

    for (const route of routesToPrecache) {
      try {
        const match = await cache.match(route);
        if (!match) {
          const res = await fetch(route);
          if (res && res.status === 200 && !res.redirected) {
            const contentType = res.headers.get("content-type") || "";
            if (contentType.includes("text/html")) {
              await cache.put(route, res);
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      } catch {}
    }
  } catch (err) {
    console.warn("[precacheAppRoutes] Warning:", err);
  }
}

export const precacheShopRoutes = precacheAppRoutes;
