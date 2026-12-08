import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
import { canUserEditOrders, hasModulePermission } from "@/utils/permissions";
import { getLensFittingWorkspaceData } from "@/services/lens-fitting.service";
import { LensFittingForm } from "@/components/shop/LensFittingForm";

export const metadata = {
  title: "Lens Fitting Job Card | Optical Manager",
  description: "Track lab lens fitting, dealer challan, QC checks, and delivery readiness.",
};

export default async function OrderLensFittingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();

  if (!user || !user.organizationId) {
    redirect("/login");
  }

  const canAccess =
    canUserEditOrders(user) ||
    hasModulePermission(user, "sales");

  if (!canAccess) {
    redirect("/shop/orders?error=unauthorized");
  }

  const data = await getLensFittingWorkspaceData(id, user.organizationId);
  if (!data) {
    redirect("/shop/orders?error=order_not_found");
  }

  if (user.role === "SHOP_MANAGER" && user.shopId && data.order.shopId !== user.shopId) {
    redirect("/shop/orders?error=sister_branch_read_only");
  }

  return <LensFittingForm initialData={data} />;
}
