"use client";

import React, { useState } from "react";
import type { DocumentData } from "@/services/document.service";
import { DocumentActionBar } from "@/components/shop/DocumentActionBar";
import { InvoiceDocument } from "@/components/shop/InvoiceDocument";
import {
  shopScopeKey,
  saveClientUiPreference,
  type SavedInvoicePaperFormat,
} from "@/lib/ui-preferences";

interface InvoiceDocumentWorkspaceProps {
  data: DocumentData;
  shopId: string;
  initialFormat?: SavedInvoicePaperFormat;
}

export function InvoiceDocumentWorkspace({
  data,
  shopId,
  initialFormat = "A4",
}: InvoiceDocumentWorkspaceProps) {
  const [paperFormat, setPaperFormat] = useState<SavedInvoicePaperFormat>(initialFormat);

  const handleFormatChange = (next: SavedInvoicePaperFormat) => {
    setPaperFormat(next);
    saveClientUiPreference(shopScopeKey(shopId), "invoicePaperFormat", next);
  };

  return (
    <>
      <DocumentActionBar
        documentType="Invoice"
        data={data}
        paperFormat={paperFormat}
        onPaperFormatChange={handleFormatChange}
      />
      <InvoiceDocument data={data} mode="INVOICE" format={paperFormat} />
    </>
  );
}
