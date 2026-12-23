import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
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

  if (!user || !user.organizationId || user.isActive === false) {
    redirect("/login");
  }

  const data = await getLensFittingWorkspaceData(id, user.organizationId);
  if (!data) {
    redirect("/shop/orders?error=order_not_found");
  }

  return <LensFittingForm initialData={data} />;
}
