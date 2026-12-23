import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { shops } from "@/db/schema";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import { getInternalShopDisplayName } from "@/utils/shop-settings";
import {
  getAllowCustomProductOrder,
  getCustomizationSettings,
  isBillToBillEnabledForShop,
} from "@/services/customization.service";
import { shopScopeKey, resolveEffectivePreference } from "@/lib/ui-preferences";
import { getServerScopedPreference } from "@/lib/ui-preferences-server";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { BillToBillForm, type BillToBillShopOption } from "@/components/shop/BillToBillForm";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Bill to Bill Invoice | Optical Manager",
  description:
    "Create inter-branch B2B GST invoices at cost price reusing the store invoice series.",
};

export default async function BillToBillPage() {
  const user = await getCurrentUser();
  if (!hasModulePermission(user, "sales")) {
    return (
      <AccessDenied
        moduleName="Bill-to-Bill Invoice"
        userRole={user?.customRoleName || user?.role}
      />
    );
  }

  let shopId = "";
  if (user) {
    try {
      shopId = await resolveAuthorizedShop(user);
    } catch {
      shopId = "";
    }
  }

  if (!shopId || !user?.organizationId) {
    return (
      <div className="max-w-lg mx-auto my-16 bg-white border border-slate-300 rounded-2xl p-6 text-center shadow-sm space-y-3">
        <ShieldAlert className="h-10 w-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">No Active Branch</h1>
        <p className="text-xs text-slate-600">
          Please select an active store branch before creating a Bill-to-Bill invoice.
        </p>
      </div>
    );
  }

  const isEnabled = await isBillToBillEnabledForShop(user.organizationId, shopId);
  if (!isEnabled) {
    return (
      <div className="max-w-lg mx-auto my-16 bg-white border border-slate-300 rounded-2xl p-6 text-center shadow-sm space-y-3">
        <div className="h-12 w-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
          <ShieldAlert className="h-6 w-6 text-amber-600" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Bill-to-Bill Not Enabled</h1>
        <p className="text-xs text-slate-600 leading-relaxed">
          The Bill-to-Bill (inter-branch cost-price GST billing) feature is currently disabled for this branch. Ask your Organization Owner to enable it under{" "}
          <span className="font-bold text-slate-800">Settings → Customization → Invoices</span>.
        </p>
        <div className="pt-2 flex items-center justify-center gap-2">
          <Link
            href="/shop/orders"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Orders
          </Link>
          <Link
            href="/shop/invoices/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563eb] hover:bg-blue-700 text-xs font-bold text-white"
          >
            Open New Invoice
          </Link>
        </div>
      </div>
    );
  }

  const [orgShops, allowCustomProductOrder, custConfig, savedTaxRule] = await Promise.all([
    db
      .select({
        id: shops.id,
        name: shops.name,
        gstin: shops.gstin,
        phone: shops.phone,
        address: shops.address,
        settings: shops.settings,
      })
      .from(shops)
      .where(eq(shops.organizationId, user.organizationId))
      .orderBy(asc(shops.name)),
    getAllowCustomProductOrder(user.organizationId, shopId),
    getCustomizationSettings(user.organizationId, shopId),
    getServerScopedPreference(shopScopeKey(shopId), "billToBillTaxRule"),
  ]);

  const mappedShops: BillToBillShopOption[] = orgShops.map((s) => ({
    id: s.id,
    name: s.name,
    displayName: getInternalShopDisplayName(s, s.name),
    gstin: s.gstin || null,
    phone: s.phone || null,
    address: s.address || null,
  }));

  const sellerShop = mappedShops.find((s) => s.id === shopId) || null;
  const siblingBranches = mappedShops.filter((s) => s.id !== shopId);
  const initialTaxRule = resolveEffectivePreference(undefined, savedTaxRule, "INCLUDE");
  const allowCustomDateToggle = custConfig.invoices.items.find(
    (i) => i.id === "invoice_allow_custom_date"
  );
  const allowCustomDate = allowCustomDateToggle ? Boolean(allowCustomDateToggle.enabled) : true;

  if (!sellerShop) {
    return (
      <div className="max-w-lg mx-auto my-16 bg-white border border-slate-300 rounded-2xl p-6 text-center shadow-sm space-y-3">
        <ShieldAlert className="h-10 w-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Store Not Found</h1>
        <p className="text-xs text-slate-600">Unable to load your active store details.</p>
      </div>
    );
  }

  return (
    <BillToBillForm
      sellerShop={sellerShop}
      siblingBranches={siblingBranches}
      initialTaxRule={initialTaxRule}
      allowCustomProductOrder={allowCustomProductOrder}
      allowCustomDate={allowCustomDate}
    />
  );
}
