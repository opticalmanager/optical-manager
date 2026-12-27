import { getCurrentUser } from "@/services/auth.service";
import { getInvoiceDocumentData } from "@/services/document.service";
import { InvoiceDocumentWorkspace } from "@/components/shop/InvoiceDocumentWorkspace";
import { shopScopeKey, resolveEffectivePreference } from "@/lib/ui-preferences";
import { getServerScopedPreference } from "@/lib/ui-preferences-server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { FileQuestion, ArrowLeft, Plus } from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Tax Invoice | Clarity Eyecare",
  description: "View and print clinical tax invoice details.",
};

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (id.startsWith("off-")) {
    redirect(`/shop/invoices/offline/${id}`);
  }

  // Auth check outside try/catch so Next.js NEXT_REDIRECT is never accidentally caught
  const user = await getCurrentUser();
  if (!user || !user.organizationId) {
    redirect("/login");
  }

  let data = null;
  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Invoice query timeout")), 8000)
    );
    data = await Promise.race([
      getInvoiceDocumentData(id, user.organizationId),
      timeoutPromise,
    ]);
  } catch (err: any) {
    if (err?.digest?.startsWith("NEXT_REDIRECT")) {
      throw err;
    }
    console.error("[InvoiceDetailPage] Database query error:", err);
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200/80 rounded-2xl shadow-md p-8 text-center space-y-4 animate-fade-in">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto shadow-inner">
            <FileQuestion className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-extrabold text-slate-900">Invoice Record Not Found</h1>
            <p className="text-xs text-slate-500">
              The requested invoice <span className="font-mono font-bold text-slate-700">#{id}</span> could not be found in this store database.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-4 justify-center">
            <Link
              href="/shop/orders"
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> All Orders &amp; Invoices
            </Link>
            <Link
              href="/shop/invoices/new"
              className="px-4 py-2.5 bg-[#0a52c3] hover:bg-[#0842a0] text-white font-bold rounded-xl text-xs inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" /> New Invoice
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const targetShopId = data.shop?.id || user.shopId || "";
  const savedFormat = await getServerScopedPreference(
    shopScopeKey(targetShopId),
    "invoicePaperFormat"
  );
  const initialFormat = resolveEffectivePreference(undefined, savedFormat, "A4");

  return (
    <div className="bg-slate-100 min-h-screen py-6 px-2 sm:px-4 flex flex-col items-center gap-6 print:bg-white print:py-0 print:px-0 print:m-0 print:min-h-0 print:block font-sans text-black w-full min-w-0">
      <InvoiceDocumentWorkspace
        data={data}
        shopId={targetShopId}
        initialFormat={initialFormat}
      />
    </div>
  );
}
