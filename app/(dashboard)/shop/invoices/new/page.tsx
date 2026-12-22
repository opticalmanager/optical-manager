import { getCurrentUser } from "@/services/auth.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { NewInvoiceForm } from "@/components/shop/NewInvoiceForm";
import { db } from "@/lib/drizzle";
import { shops } from "@/db/schema";
import { organizationAddons } from "@/db/schema/addons";
import { resolveShopTaxRule } from "@/utils/shop-settings";
import {
  getAllowCustomProductOrder,
  getRequireCustomerPhoneOnInvoice,
} from "@/services/customization.service";
import { shopScopeKey, resolveEffectivePreference } from "@/lib/ui-preferences";
import { getServerScopedPreference } from "@/lib/ui-preferences-server";
import { eq, and } from "drizzle-orm";

export const metadata = {
  title: "New Invoice | Optical Manager",
  description:
    "Load existing patients or register new ones and create a unified billing invoice checkout.",
};

export default async function NewInvoicePage() {
  const user = await getCurrentUser();
  if (!hasModulePermission(user, "sales")) {
    return (
      <AccessDenied
        moduleName="Create New Invoice"
        userRole={user?.customRoleName || user?.role}
      />
    );
  }

  let isGstAutofetchEnabled = false;
  let initialTaxRule: "EXCLUDE" | "INCLUDE" = "EXCLUDE";
  let allowCustomProductOrder = true;
  let requireCustomerPhone = true;
  let orgId = user?.organizationId;

  if (user?.shopId) {
    try {
      const [shop] = await db
        .select({
          organizationId: shops.organizationId,
          settings: shops.settings,
        })
        .from(shops)
        .where(eq(shops.id, user.shopId))
        .limit(1);
      if (shop) {
        if (!orgId && shop.organizationId) {
          orgId = shop.organizationId;
        }
        const shopDefaultTaxRule = resolveShopTaxRule(shop.settings);
        const savedTaxRule = await getServerScopedPreference(
          shopScopeKey(user.shopId),
          "invoiceTaxRule"
        );
        initialTaxRule = resolveEffectivePreference(
          undefined,
          savedTaxRule,
          shopDefaultTaxRule
        );
      }
    } catch (err) {
      console.error("[NewInvoicePage] Error resolving shop settings:", err);
    }
  }

  if (user?.role === "SUPER_ADMIN") {
    isGstAutofetchEnabled = true;
  } else if (orgId) {
    try {
      const [addon] = await db
        .select({ isEnabled: organizationAddons.isEnabled })
        .from(organizationAddons)
        .where(
          and(
            eq(organizationAddons.organizationId, orgId),
            eq(organizationAddons.addonKey, "GST_AUTOFETCH")
          )
        )
        .limit(1);
      isGstAutofetchEnabled = addon?.isEnabled || false;
    } catch (err) {
      console.error("[NewInvoicePage] Error fetching GST autofetch addon status:", err);
    }
  }

  if (orgId) {
    try {
      const [allowCustom, requirePhone] = await Promise.all([
        getAllowCustomProductOrder(orgId, user?.shopId),
        getRequireCustomerPhoneOnInvoice(orgId, user?.shopId),
      ]);
      allowCustomProductOrder = allowCustom;
      requireCustomerPhone = requirePhone;
    } catch (err) {
      console.error("[NewInvoicePage] Error resolving invoice customization policies:", err);
      allowCustomProductOrder = true;
      requireCustomerPhone = true;
    }
  }

  return (
    <div className="p-0">
      <NewInvoiceForm
        isGstAutofetchEnabled={isGstAutofetchEnabled}
        initialTaxRule={initialTaxRule}
        allowCustomProductOrder={allowCustomProductOrder}
        requireCustomerPhone={requireCustomerPhone}
        initialShopId={user?.shopId || undefined}
      />
    </div>
  );
}

