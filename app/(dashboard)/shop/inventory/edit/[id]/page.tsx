import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
import { 
  getFrameItemDetails, 
  getLensItemDetails, 
  getContactLensItemDetails, 
  getAccessoryItemDetails, 
  getSunglassItemDetails,
  getInventoryItemById,
  getStockMovements
} from "@/services/inventory.service";
import { EditFrameItemForm } from "@/components/shop/EditFrameItemForm";
import { EditLensItemForm } from "@/components/shop/EditLensItemForm";
import { EditContactLensItemForm } from "@/components/shop/EditContactLensItemForm";
import { EditAccessoryItemForm } from "@/components/shop/EditAccessoryItemForm";
import { EditSunglassItemForm } from "@/components/shop/EditSunglassItemForm";
import { StockLedger } from "@/components/shop/StockLedger";

import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { resolveAuthorizedInventoryShop } from "@/lib/tenant-guard";

interface PageProps {
  params: Promise<{
    id: string;
  }>;
}

export const metadata = {
  title: "Edit Inventory Item | Optical Manager",
  description: "Edit metadata and restock clinical or retail inventory items.",
};

export default async function EditItemPage({ params }: PageProps) {
  const user = await getCurrentUser();
  
  if (!user || !user.organizationId) {
    redirect("/login");
  }

  if (!user.shopId && user.role !== "OWNER") {
    redirect("/login");
  }

  if (!hasModulePermission(user, "inventory")) {
    return (
      <AccessDenied
        moduleName="Edit Inventory Item"
        userRole={user.customRoleName || user.role}
      />
    );
  }

  // Await the route path parameters
  const { id } = await params;

  // Query base inventory item first to detect category with offline timeout protection
  let baseItem: any = null;
  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Inventory query timeout")), 8000)
    );
    baseItem = await Promise.race([
      getInventoryItemById(id, user.organizationId),
      timeoutPromise,
    ]);
  } catch {
    baseItem = null;
  }

  if (!baseItem) {
    redirect("/shop/inventory?error=offline_item_unavailable");
  }

  // Enforce cross-store inventory authorization when editing an item belonging to another store
  try {
    await resolveAuthorizedInventoryShop(user, baseItem.shopId);
  } catch {
    redirect("/shop/inventory?error=forbidden_store");
  }

  // Fetch details and movements in parallel
  let itemDetails: any = null;
  let movements: any[] = [];
  try {
    let itemDetailsPromise;
    if (baseItem.category === "LENS") {
      itemDetailsPromise = getLensItemDetails(id, user.organizationId);
    } else if (baseItem.category === "CONTACT_LENS") {
      itemDetailsPromise = getContactLensItemDetails(id, user.organizationId);
    } else if (baseItem.category === "ACCESSORY") {
      itemDetailsPromise = getAccessoryItemDetails(id, user.organizationId);
    } else if (baseItem.category === "SUNGLASSES") {
      itemDetailsPromise = getSunglassItemDetails(id, user.organizationId);
    } else {
      itemDetailsPromise = getFrameItemDetails(id, user.organizationId);
    }

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Inventory details query timeout")), 8000)
    );

    const [detailsRes, movementsRes] = (await Promise.race([
      Promise.all([
        itemDetailsPromise,
        getStockMovements(id, user.organizationId),
      ]),
      timeoutPromise,
    ])) as any[];

    itemDetails = detailsRes;
    movements = movementsRes || [];
  } catch {
    itemDetails = null;
    movements = [];
  }

  if (!itemDetails) {
    redirect("/shop/inventory?error=offline_item_unavailable");
  }

  const effectiveShopId = baseItem.shopId || user.shopId || "";

  if (baseItem.category === "LENS") {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <EditLensItemForm 
          initialData={itemDetails} 
          shopId={effectiveShopId} 
          itemId={id} 
        />
        <StockLedger movements={movements} inventoryItem={itemDetails} />
      </div>
    );
  }

  if (baseItem.category === "CONTACT_LENS") {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <EditContactLensItemForm 
          initialData={itemDetails} 
          shopId={effectiveShopId} 
          itemId={id} 
        />
        <StockLedger movements={movements} inventoryItem={itemDetails} />
      </div>
    );
  }

  if (baseItem.category === "ACCESSORY") {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <EditAccessoryItemForm 
          initialData={itemDetails} 
          shopId={effectiveShopId} 
          itemId={id} 
        />
        <StockLedger movements={movements} inventoryItem={itemDetails} />
      </div>
    );
  }

  if (baseItem.category === "SUNGLASSES") {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <EditSunglassItemForm 
          initialData={itemDetails} 
          shopId={effectiveShopId} 
          itemId={id} 
        />
        <StockLedger movements={movements} inventoryItem={itemDetails} />
      </div>
    );
  }

  // Default to Frame
  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <EditFrameItemForm 
        initialData={itemDetails} 
        shopId={effectiveShopId} 
        itemId={id} 
      />
      <StockLedger movements={movements} inventoryItem={itemDetails} />
    </div>
  );
}

