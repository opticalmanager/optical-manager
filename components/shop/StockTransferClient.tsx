"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeftRight,
  ReceiptText,
  Bell,
  Barcode,
  Building2,
  ClipboardList,
  Inbox,
  Loader2,
  Minus,
  PackageCheck,
  Plus,
  PlusCircle,
  Search,
  Send,
  Trash2,
  AlertTriangle,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  computeTransferSummary,
  type TransferableInventoryItem,
} from "@/lib/stock-transfer-utils";
import type {
  TransferShopSummary,
  TransferPurchaseBillOption,
  StockTransferSummaryRecord,
  StockTransferDetailRecord,
} from "@/services/stock-transfer.service";
import {
  createStockTransferAction,
  loadPurchaseItemsForTransferAction,
  getStockTransferDetailAction,
  approveStockTransferAction,
  rejectStockTransferAction,
  cancelStockTransferAction,
  getStockTransferWorkspaceAction,
} from "@/actions/stock-transfer.actions";
import { TransferChallanModal } from "@/components/shop/TransferChallanModal";

interface StockTransferClientProps {
  initialData: {
    activeShop: TransferShopSummary | null;
    destinationShops: TransferShopSummary[];
    nextChallanNumber: string;
    purchaseBills: TransferPurchaseBillOption[];
    incomingTransfers: StockTransferSummaryRecord[];
    outgoingTransfers: StockTransferSummaryRecord[];
    pendingIncomingCount: number;
  };
  initialTab?: "dispatch" | "received" | "history";
  showBillToBill?: boolean;
}

interface TransferTableRow {
  rowKey: string;
  inventoryId: string | null;
  searchQuery: string;
  productName: string;
  productCode: string | null;
  sku: string | null;
  category: string;
  specSummary: string;
  availableQty: number;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
  suggestions: TransferableInventoryItem[];
  isSearching: boolean;
  showDropdown: boolean;
}

const CATEGORY_PILL_STYLES: Record<string, string> = {
  FRAME: "bg-blue-50 text-[#2563eb] border-blue-200",
  SUNGLASSES: "bg-indigo-50 text-indigo-700 border-indigo-200",
  LENS: "bg-cyan-50 text-cyan-700 border-cyan-200",
  CONTACT_LENS: "bg-violet-50 text-violet-700 border-violet-200",
  SOLUTION: "bg-teal-50 text-teal-700 border-teal-200",
  ACCESSORY: "bg-slate-100 text-slate-700 border-slate-200",
};

const STATUS_PILL_STYLES: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-200",
};

function createBlankTransferRow(): TransferTableRow {
  return {
    rowKey: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    inventoryId: null,
    searchQuery: "",
    productName: "",
    productCode: null,
    sku: null,
    category: "",
    specSummary: "",
    availableQty: 0,
    quantity: 1,
    costPrice: 0,
    sellingPrice: 0,
    suggestions: [],
    isSearching: false,
    showDropdown: false,
  };
}

function mapInventoryItemToRow(
  item: TransferableInventoryItem,
  requestedQty = 1
): TransferTableRow {
  const safeAvail = Math.max(0, Number(item.quantity) || 0);
  const clampedQty = safeAvail > 0 ? Math.min(safeAvail, Math.max(1, requestedQty)) : 0;
  return {
    rowKey: `row-${item.id}-${Math.random().toString(36).slice(2, 6)}`,
    inventoryId: item.id,
    searchQuery: item.name,
    productName: item.name,
    productCode: item.productCode,
    sku: item.sku,
    category: item.category,
    specSummary: item.specSummary,
    availableQty: safeAvail,
    quantity: clampedQty,
    costPrice: Number(item.costPrice || item.price || 0),
    sellingPrice: Number(item.price || item.costPrice || 0),
    suggestions: [],
    isSearching: false,
    showDropdown: false,
  };
}

function ensureTrailingBlank(rows: TransferTableRow[]): TransferTableRow[] {
  if (rows.length === 0) return [createBlankTransferRow()];
  const last = rows[rows.length - 1];
  if (last.inventoryId || last.searchQuery.trim()) {
    return [...rows, createBlankTransferRow()];
  }
  return rows;
}

export function StockTransferClient({
  initialData,
  initialTab = "dispatch",
  showBillToBill = false,
}: StockTransferClientProps) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState(initialData);
  const [activeTab, setActiveTab] = useState<"dispatch" | "received" | "history">(
    initialTab
  );

  // Dispatch Form State
  const [toShopId, setToShopId] = useState<string>(
    initialData.destinationShops[0]?.id || ""
  );
  const [transferNumber, setTransferNumber] = useState<string>(
    initialData.nextChallanNumber
  );
  const [transferDate, setTransferDate] = useState<string>(() =>
    new Date().toISOString().split("T")[0]
  );
  const [sourcePurchaseOrderId, setSourcePurchaseOrderId] = useState<string>("");
  const [dispatchNotes, setDispatchNotes] = useState<string>("");
  const [isLoadingPurchase, setIsLoadingPurchase] = useState(false);
  const [isDispatching, setIsDispatching] = useState(false);

  // Barcode quick scanner state
  const [barcodeInput, setBarcodeInput] = useState("");
  const [isScanningBarcode, setIsScanningBarcode] = useState(false);

  // Unified Table Rows
  const [rows, setRows] = useState<TransferTableRow[]>([createBlankTransferRow()]);

  // Inline Column-1 Portal Autocomplete State
  const searchTimersRef = useRef<Record<number, NodeJS.Timeout>>({});
  const rowSeqRef = useRef<Record<number, number>>({});
  const [dropdownTarget, setDropdownTarget] = useState<{
    index: number;
    rect: { top: number; bottom: number; left: number; width: number };
  } | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [isMounted, setIsMounted] = useState(false);

  // Incoming & Outgoing Filter KPIs + Detail Modal State
  const [incomingFilter, setIncomingFilter] = useState<
    "ALL" | "PENDING" | "APPROVED" | "REJECTED"
  >("ALL");
  const [outgoingFilter, setOutgoingFilter] = useState<
    "ALL" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED"
  >("ALL");
  const [selectedDetail, setSelectedDetail] =
    useState<StockTransferDetailRecord | null>(null);
  const [detailMode, setDetailMode] = useState<"incoming" | "outgoing">("incoming");
  const [isLoadingDetailId, setIsLoadingDetailId] = useState<string | null>(null);
  const [isModalProcessing, setIsModalProcessing] = useState(false);

  const prevShopIdRef = useRef<string | null>(initialData.activeShop?.id || null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Keep workspace synced after router.refresh() or Owner active branch switches
  useEffect(() => {
    setWorkspace(initialData);
    setTransferNumber(initialData.nextChallanNumber);
    const nextShopId = initialData.activeShop?.id || null;
    if (prevShopIdRef.current !== nextShopId) {
      prevShopIdRef.current = nextShopId;
      setRows([createBlankTransferRow()]);
      setSourcePurchaseOrderId("");
      setDispatchNotes("");
      setSelectedDetail(null);
    }
    if (
      initialData.destinationShops.length > 0 &&
      !initialData.destinationShops.some((s) => s.id === toShopId)
    ) {
      setToShopId(initialData.destinationShops[0].id);
    }
  }, [initialData, toShopId]);

  // Refresh workspace cleanly after mutations so counts, challan numbers, and sidebar badges stay synced
  const refreshWorkspace = async () => {
    const res = await getStockTransferWorkspaceAction();
    if (res.success && res.data) {
      setWorkspace(res.data);
      setTransferNumber(res.data.nextChallanNumber);
      if (!toShopId && res.data.destinationShops.length > 0) {
        setToShopId(res.data.destinationShops[0].id);
      }
    }
    router.refresh();
  };

  // Close autocomplete dropdown on outside click / resize / scroll
  useEffect(() => {
    if (!dropdownTarget) return;

    const syncCoords = () => {
      const el = document.querySelector(
        `input[data-transfer-search-index="${dropdownTarget.index}"]`
      ) as HTMLElement | null;
      if (!el) {
        setDropdownTarget(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) {
        setDropdownTarget(null);
      } else {
        setDropdownTarget({
          index: dropdownTarget.index,
          rect: { top: r.top, bottom: r.bottom, left: r.left, width: r.width },
        });
      }
    };

    const handleDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest(".transfer-autocomplete-cell") ||
        target.closest(".transfer-autocomplete-portal")
      ) {
        return;
      }
      setDropdownTarget(null);
    };

    window.addEventListener("scroll", syncCoords, true);
    window.addEventListener("resize", syncCoords);
    document.addEventListener("mousedown", handleDocClick);
    return () => {
      window.removeEventListener("scroll", syncCoords, true);
      window.removeEventListener("resize", syncCoords);
      document.removeEventListener("mousedown", handleDocClick);
    };
  }, [dropdownTarget]);

  const updateDropdownCoords = (index: number) => {
    const el = document.querySelector(
      `input[data-transfer-search-index="${index}"]`
    ) as HTMLElement | null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setDropdownTarget({
      index,
      rect: { top: r.top, bottom: r.bottom, left: r.left, width: r.width },
    });
  };

  const focusRowSearchInput = (targetIndex: number) => {
    if (typeof window === "undefined") return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = document.querySelector(
          `input[data-transfer-search-index="${targetIndex}"]`
        ) as HTMLInputElement | null;
        if (el) {
          el.focus();
        }
      });
    });
  };

  const addOrIncrementInventoryItem = (
    product: TransferableInventoryItem,
    qtyToAdd = 1,
    targetRowIndex?: number
  ) => {
    if (product.quantity <= 0) {
      toast.error(`"${product.name}" has 0 stock in the current store and cannot be transferred.`);
      return;
    }

    setRows((prev) => {
      const existingIdx = prev.findIndex((r) => r.inventoryId === product.id);
      if (existingIdx !== -1 && (targetRowIndex === undefined || existingIdx !== targetRowIndex)) {
        const currentRow = prev[existingIdx];
        const nextQty = currentRow.quantity + qtyToAdd;
        if (nextQty > product.quantity) {
          toast.warning(
            `Max available stock for "${product.name}" is ${product.quantity} units.`
          );
        }
        const updated = prev
          .map((r, i) =>
            i === existingIdx
              ? {
                  ...r,
                  availableQty: product.quantity,
                  quantity: Math.min(product.quantity, nextQty),
                }
              : r
          )
          // Remove redundant draft text from the row where the duplicate scan/search occurred
          .filter((_, i) => targetRowIndex === undefined || i !== targetRowIndex);
        return ensureTrailingBlank(updated);
      }

      const newRow = mapInventoryItemToRow(product, qtyToAdd);
      let nextRows: TransferTableRow[];
      if (targetRowIndex !== undefined && targetRowIndex >= 0 && targetRowIndex < prev.length) {
        nextRows = prev.map((r, i) => (i === targetRowIndex ? newRow : r));
      } else {
        const nonBlank = prev.filter((r) => Boolean(r.inventoryId));
        nextRows = [...nonBlank, newRow];
      }
      return ensureTrailingBlank(nextRows);
    });
  };

  // Column 1 Search Handler
  const handleRowSearchChange = (index: number, query: string) => {
    setRows((prev) =>
      prev.map((r, i) =>
        i === index
          ? {
              ...r,
              searchQuery: query,
              showDropdown: query.trim().length > 0,
              isSearching: query.trim().length > 0,
            }
          : r
      )
    );

    if (searchTimersRef.current[index]) {
      clearTimeout(searchTimersRef.current[index]);
    }

    if (!query.trim()) {
      rowSeqRef.current[index] = (rowSeqRef.current[index] || 0) + 1;
      setDropdownTarget(null);
      return;
    }

    const seq = (rowSeqRef.current[index] || 0) + 1;
    rowSeqRef.current[index] = seq;

    searchTimersRef.current[index] = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/inventory/transfer-search?q=${encodeURIComponent(query.trim())}`
        );
        if (rowSeqRef.current[index] !== seq) return;
        const json = await res.json();
        const suggestions: TransferableInventoryItem[] = json.items || [];
        setRows((prev) =>
          prev.map((r, i) =>
            i === index
              ? {
                  ...r,
                  suggestions,
                  isSearching: false,
                  showDropdown: true,
                }
              : r
          )
        );
        setHighlightedIdx(0);
      } catch {
        if (rowSeqRef.current[index] === seq) {
          setRows((prev) =>
            prev.map((r, i) => (i === index ? { ...r, isSearching: false } : r))
          );
        }
      }
    }, 180);
  };

  const handleSelectProduct = (
    index: number,
    product: TransferableInventoryItem
  ) => {
    if (product.quantity <= 0) {
      toast.error(`"${product.name}" is out of stock (0 available).`);
      return;
    }
    if (searchTimersRef.current[index]) {
      clearTimeout(searchTimersRef.current[index]);
    }
    rowSeqRef.current[index] = (rowSeqRef.current[index] || 0) + 1;
    setDropdownTarget(null);
    setHighlightedIdx(0);

    const isMergingDuplicate = rows.some(
      (r, idx) => r.inventoryId === product.id && idx !== index
    );
    addOrIncrementInventoryItem(product, 1, index);
    if (isMergingDuplicate) {
      focusRowSearchInput(index);
    } else if (index === rows.length - 1) {
      focusRowSearchInput(index + 1);
    }
  };

  const handleRowKeyDown = async (
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) => {
    const row = rows[index];
    const suggestions = row?.suggestions || [];
    const isDropdownOpen =
      Boolean(dropdownTarget?.index === index) && suggestions.length > 0;

    if (isDropdownOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDropdownTarget(null);
        return;
      }
    }

    if (e.key === "Enter") {
      e.preventDefault();
      // 1. If a dropdown suggestion is highlighted and exact match or highlighted item is valid
      if (suggestions.length > 0) {
        const picked = suggestions[highlightedIdx] || suggestions[0];
        if (picked) {
          handleSelectProduct(index, picked);
          return;
        }
      }

      // 2. Direct barcode/SKU scanner hit right inside Column 1
      const q = (row?.searchQuery || "").trim();
      if (!q) return;
      try {
        const res = await fetch(
          `/api/inventory/transfer-search?q=${encodeURIComponent(q)}`
        );
        const json = await res.json();
        const found: TransferableInventoryItem[] = json.items || [];
        const exact =
          found.find(
            (it) =>
              (it.sku || "").trim().toLowerCase() === q.toLowerCase() ||
              (it.productCode || "").trim().toLowerCase() === q.toLowerCase()
          ) || (found.length === 1 ? found[0] : null);

        if (exact) {
          handleSelectProduct(index, exact);
        } else if (found.length > 1) {
          setRows((prev) =>
            prev.map((r, i) =>
              i === index
                ? { ...r, suggestions: found, showDropdown: true, isSearching: false }
                : r
            )
          );
          updateDropdownCoords(index);
        } else {
          toast.error(`No active inventory item matched "${q}".`);
        }
      } catch {
        toast.error("Failed to search inventory.");
      }
    }
  };

  // Dedicated Top Barcode Scanner Ingestion
  const handleBarcodeQuickScan = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const code = barcodeInput.trim();
    if (!code || isScanningBarcode) return;

    setIsScanningBarcode(true);
    try {
      const res = await fetch(
        `/api/inventory/transfer-search?q=${encodeURIComponent(code)}`
      );
      const json = await res.json();
      const candidates: TransferableInventoryItem[] = json.items || [];
      const exact = candidates.find(
        (it) =>
          (it.sku || "").trim().toLowerCase() === code.toLowerCase() ||
          (it.productCode || "").trim().toLowerCase() === code.toLowerCase()
      );

      if (!exact) {
        toast.error(`No exact SKU / Tag No. match found for "${code}" in this store.`);
        return;
      }

      if (exact.quantity <= 0) {
        toast.error(`"${exact.name}" (${exact.sku || code}) has 0 available stock.`);
        return;
      }

      addOrIncrementInventoryItem(exact, 1);
      setBarcodeInput("");
      toast.success(`Added ${exact.name} (${exact.sku || exact.productCode || code})`);
    } catch {
      toast.error("Network error looking up barcode.");
    } finally {
      setIsScanningBarcode(false);
    }
  };

  // Load items from Source Purchase Bill
  const handleLoadPurchaseBill = async (poId: string) => {
    setSourcePurchaseOrderId(poId);
    if (!poId) return;

    setIsLoadingPurchase(true);
    try {
      const res = await loadPurchaseItemsForTransferAction(poId);
      if (!res.success || !res.items) {
        toast.error(res.error || "Could not load purchase bill items.");
        return;
      }
      if (res.items.length === 0) {
        toast.warning(`No remaining in-stock items left on Bill #${res.purchaseNumber}.`);
        return;
      }

      const loadedRows = res.items.map((item) =>
        mapInventoryItemToRow(item, item.suggestedQty)
      );
      setRows(ensureTrailingBlank(loadedRows));
      toast.success(
        `Loaded ${res.items.length} available items from Bill #${res.purchaseNumber}.`
      );
    } finally {
      setIsLoadingPurchase(false);
    }
  };

  const handleUpdateQty = (index: number, nextRaw: number, allowTemporaryEmpty = false) => {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== index) return r;
        if (allowTemporaryEmpty && nextRaw === 0) {
          return { ...r, quantity: 0 };
        }
        const clamped = Math.max(1, Math.min(r.availableQty || 1, Math.floor(nextRaw || 1)));
        if (nextRaw > r.availableQty && r.availableQty > 0) {
          toast.warning(`Max available stock is ${r.availableQty} units.`);
        }
        return { ...r, quantity: clamped };
      })
    );
  };

  const handleRemoveRow = (index: number) => {
    setRows((prev) => {
      const filtered = prev.filter((_, i) => i !== index);
      return ensureTrailingBlank(filtered);
    });
  };

  const activeRows = useMemo(
    () => rows.filter((r) => Boolean(r.inventoryId) && r.quantity > 0),
    [rows]
  );

  const summary = useMemo(
    () => computeTransferSummary(activeRows),
    [activeRows]
  );

  const handleDispatchTransfer = async () => {
    if (isDispatching) return;
    if (!toShopId) {
      toast.error("Please select a destination store.");
      return;
    }
    if (activeRows.length === 0) {
      toast.error("Please add at least one product to transfer.");
      return;
    }

    setIsDispatching(true);
    try {
      const res = await createStockTransferAction({
        toShopId,
        transferNumber: transferNumber.trim() || undefined,
        transferDate,
        sourcePurchaseOrderId: sourcePurchaseOrderId || null,
        dispatchNotes: dispatchNotes.trim() || null,
        items: activeRows.map((r) => ({
          sourceInventoryId: r.inventoryId!,
          quantity: r.quantity,
        })),
      });

      if (!res.success) {
        toast.error(res.error || "Failed to dispatch stock transfer.");
        return;
      }

      toast.success(res.message);
      setRows([createBlankTransferRow()]);
      setSourcePurchaseOrderId("");
      setDispatchNotes("");
      await refreshWorkspace();
      setActiveTab("history");
    } finally {
      setIsDispatching(false);
    }
  };

  // Open Receipt / Challan Detail Modal
  const handleOpenDetail = async (
    transferId: string,
    mode: "incoming" | "outgoing"
  ) => {
    setIsLoadingDetailId(transferId);
    try {
      const res = await getStockTransferDetailAction(transferId);
      if (!res.success || !res.data) {
        toast.error(res.error || "Could not load transfer details.");
        return;
      }
      setDetailMode(mode);
      setSelectedDetail(res.data);
    } finally {
      setIsLoadingDetailId(null);
    }
  };

  const handleApproveTransfer = async (transferId: string) => {
    setIsModalProcessing(true);
    try {
      const res = await approveStockTransferAction(transferId);
      if (!res.success) {
        toast.error(res.error || "Approval failed.");
        return;
      }
      toast.success(res.message);
      setSelectedDetail(null);
      await refreshWorkspace();
    } finally {
      setIsModalProcessing(false);
    }
  };

  const handleRejectTransfer = async (transferId: string, reason: string) => {
    setIsModalProcessing(true);
    try {
      const res = await rejectStockTransferAction(transferId, reason);
      if (!res.success) {
        toast.error(res.error || "Rejection failed.");
        return;
      }
      toast.success(res.message);
      setSelectedDetail(null);
      await refreshWorkspace();
    } finally {
      setIsModalProcessing(false);
    }
  };

  const handleCancelTransfer = async (transferId: string) => {
    setIsModalProcessing(true);
    try {
      const res = await cancelStockTransferAction(transferId);
      if (!res.success) {
        toast.error(res.error || "Cancellation failed.");
        return;
      }
      toast.success(res.message);
      setSelectedDetail(null);
      await refreshWorkspace();
    } finally {
      setIsModalProcessing(false);
    }
  };

  // Filtered Incoming & Outgoing Records
  const incomingKpis = useMemo(() => {
    const all = workspace.incomingTransfers;
    return {
      total: all.length,
      pending: all.filter((t) => t.status === "PENDING").length,
      approved: all.filter((t) => t.status === "APPROVED").length,
      rejected: all.filter((t) => t.status === "REJECTED").length,
    };
  }, [workspace.incomingTransfers]);

  const filteredIncoming = useMemo(() => {
    if (incomingFilter === "ALL") return workspace.incomingTransfers;
    return workspace.incomingTransfers.filter((t) => t.status === incomingFilter);
  }, [workspace.incomingTransfers, incomingFilter]);

  const outgoingKpis = useMemo(() => {
    const all = workspace.outgoingTransfers;
    return {
      total: all.length,
      pending: all.filter((t) => t.status === "PENDING").length,
      approved: all.filter((t) => t.status === "APPROVED").length,
      rejected: all.filter((t) => t.status === "REJECTED").length,
      cancelled: all.filter((t) => t.status === "CANCELLED").length,
    };
  }, [workspace.outgoingTransfers]);

  const filteredOutgoing = useMemo(() => {
    if (outgoingFilter === "ALL") return workspace.outgoingTransfers;
    return workspace.outgoingTransfers.filter((t) => t.status === outgoingFilter);
  }, [workspace.outgoingTransfers, outgoingFilter]);

  const activeDropdownRow =
    dropdownTarget && rows[dropdownTarget.index]
      ? rows[dropdownTarget.index]
      : null;

  return (
    <div className="space-y-4">
      <div className={selectedDetail ? "space-y-4 print:hidden" : "space-y-4"}>
        {/* Top Action Bar & Mode Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200/80 px-4 py-3.5 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <ArrowLeftRight className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  Stock Transfers
                </h1>
                {workspace.activeShop && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-[#2563eb] border border-blue-200">
                    <Building2 className="h-3 w-3" />
                    <span className="truncate max-w-[180px]">
                      {workspace.activeShop.name}
                    </span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                All-category inter-store stock dispatch, barcode scanning &amp; incoming approval
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showBillToBill && (
              <Link
                href="/shop/invoices/bill-to-bill"
                className="h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all border bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
              >
                <ReceiptText className="h-3.5 w-3.5" />
                <span>Bill to Bill</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setActiveTab("dispatch")}
              className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                activeTab === "dispatch"
                  ? "bg-[#2563eb] text-white border-[#2563eb] shadow-sm shadow-blue-500/20"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>New Transfer</span>
            </button>

            {/* Stock Received Button with Live Pending Notification Badge */}
            <button
              type="button"
              onClick={() => setActiveTab("received")}
              className={`relative h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                activeTab === "received"
                  ? "bg-[#2563eb] text-white border-[#2563eb] shadow-sm shadow-blue-500/20"
                  : workspace.pendingIncomingCount > 0
                  ? "bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 shadow-2xs"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {workspace.pendingIncomingCount > 0 ? (
                <Bell className="h-3.5 w-3.5 text-rose-600 animate-bounce" />
              ) : (
                <Inbox className="h-3.5 w-3.5" />
              )}
              <span>Stock Received</span>
              {workspace.pendingIncomingCount > 0 && (
                <span className="ml-0.5 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold shadow-xs">
                  {workspace.pendingIncomingCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer border ${
                activeTab === "history"
                  ? "bg-[#2563eb] text-white border-[#2563eb] shadow-sm shadow-blue-500/20"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>Sent Transfers</span>
              {workspace.outgoingTransfers.length > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-px rounded-full bg-slate-100 text-slate-700">
                  {workspace.outgoingTransfers.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Pending Incoming Banner inside New Transfer / History when receipts await action */}
        {workspace.pendingIncomingCount > 0 && activeTab !== "received" && (
          <div className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-xs text-amber-900">
              <Bell className="h-4 w-4 text-rose-600 shrink-0 animate-pulse" />
              <span>
                You have{" "}
                <strong>
                  {workspace.pendingIncomingCount} incoming stock transfer request
                  {workspace.pendingIncomingCount === 1 ? "" : "s"}
                </strong>{" "}
                waiting for review &amp; approval into{" "}
                <strong>{workspace.activeShop?.name || "this store"}</strong> inventory.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => setActiveTab("received")}
              className="h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Review Incoming Stock →
            </Button>
          </div>
        )}

        {/* ═══════════════ TAB 1: NEW TRANSFER DISPATCH ═══════════════ */}
        {activeTab === "dispatch" && (
          <div className="space-y-4">
            {workspace.destinationShops.length === 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <span className="font-bold">Single Store Active:</span> Only one
                  active branch is currently registered under this organization. Add a
                  second store in the <strong>Owner Portal → Branches / Shops</strong>{" "}
                  to transfer stock between stores.
                </div>
              </div>
            )}

            {/* Top Dispatch Metadata Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {/* From Store (Locked Active Store) */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    From Store (Source)
                  </label>
                  <div className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Building2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                    <span className="truncate">
                      {workspace.activeShop?.name || "Current Store"}
                    </span>
                  </div>
                </div>

                {/* To Store (Destination) */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    To Store (Destination) *
                  </label>
                  <select
                    value={toShopId}
                    onChange={(e) => setToShopId(e.target.value)}
                    disabled={workspace.destinationShops.length === 0}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                  >
                    {workspace.destinationShops.length === 0 ? (
                      <option value="">No other active branch</option>
                    ) : (
                      workspace.destinationShops.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Challan No. */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Transfer Challan No.
                  </label>
                  <input
                    type="text"
                    value={transferNumber}
                    onChange={(e) => setTransferNumber(e.target.value.toUpperCase())}
                    placeholder="TRF-2026-0001"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                  />
                </div>

                {/* Transfer Date */}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Transfer Date
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      value={transferDate}
                      onChange={(e) => setTransferDate(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                    />
                  </div>
                </div>
              </div>

              {/* Second Row: Barcode Scanner + Purchase Bill Pull + Dispatch Notes */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 pt-1 border-t border-slate-100">
                {/* Barcode / Tag No. Scanner */}
                <form
                  onSubmit={handleBarcodeQuickScan}
                  className="lg:col-span-5 flex items-end gap-2"
                >
                  <div className="flex-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Barcode / Tag No. Scanner
                    </label>
                    <div className="relative flex items-center">
                      <Barcode className="h-3.5 w-3.5 text-blue-600 absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        value={barcodeInput}
                        onChange={(e) => setBarcodeInput(e.target.value)}
                        placeholder="Scan barcode or enter SKU & press Enter..."
                        className="w-full h-9 pl-8 pr-3 rounded-lg border border-blue-200 bg-blue-50/30 text-xs font-mono font-bold text-slate-900 placeholder:font-sans placeholder:font-medium placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                      />
                    </div>
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={isScanningBarcode || !barcodeInput.trim()}
                    className="h-9 px-3 text-xs font-bold border-blue-200 text-[#2563eb] hover:bg-blue-50 cursor-pointer shrink-0"
                  >
                    {isScanningBarcode ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      "Scan / Add"
                    )}
                  </Button>
                </form>

                {/* Import from Source Purchase Bill (Optional) */}
                <div className="lg:col-span-4">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Import from Purchase Bill (Optional)
                  </label>
                  <div className="relative flex items-center gap-2">
                    <select
                      value={sourcePurchaseOrderId}
                      onChange={(e) => handleLoadPurchaseBill(e.target.value)}
                      disabled={isLoadingPurchase}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                    >
                      <option value="">-- Pull items from Purchase Bill --</option>
                      {workspace.purchaseBills.map((po) => (
                        <option key={po.id} value={po.id}>
                          #{po.purchaseNumber} · {po.vendorName || "Supplier"} ({po.purchaseDate})
                        </option>
                      ))}
                    </select>
                    {isLoadingPurchase && (
                      <Loader2 className="h-4 w-4 text-blue-600 animate-spin shrink-0" />
                    )}
                  </div>
                </div>

                {/* Notes / Courier Reference */}
                <div className="lg:col-span-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Dispatch / Courier Note
                  </label>
                  <input
                    type="text"
                    value={dispatchNotes}
                    onChange={(e) => setDispatchNotes(e.target.value)}
                    placeholder="e.g., Hand delivery via Ravi..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2563eb]"
                  />
                </div>
              </div>
            </div>

            {/* Unified All-Category Transfer Table */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Transfer Line Items (All Categories)
                  </span>
                  <span className="inline-flex px-2 py-0.5 rounded-full bg-blue-50 text-[#2563eb] text-[10px] font-bold">
                    {summary.totalItems} SKUs · {summary.totalQuantity} Units
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setRows((prev) => [...prev, createBlankTransferRow()])
                  }
                  className="text-xs font-bold text-[#2563eb] hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span>Add Row</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className="bg-slate-900 text-white text-[11px] font-bold uppercase tracking-wider">
                      <th className="py-2.5 px-3 w-[280px] border-r border-slate-700">
                        Product Search / Barcode / Tag
                      </th>
                      <th className="py-2.5 px-3 w-32 border-r border-slate-700">
                        Category
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-700">
                        Optical Specs / Batch
                      </th>
                      <th className="py-2.5 px-2.5 w-24 text-center border-r border-slate-700">
                        Avail.
                      </th>
                      <th className="py-2.5 px-2.5 w-32 text-center border-r border-slate-700">
                        Transfer Qty
                      </th>
                      <th className="py-2.5 px-3 w-28 text-right border-r border-slate-700">
                        Cost Rate
                      </th>
                      <th className="py-2.5 px-3 w-28 text-right border-r border-slate-700">
                        MRP / Sale
                      </th>
                      <th className="py-2.5 px-3 w-28 text-right border-r border-slate-700">
                        Value
                      </th>
                      <th className="py-2.5 px-2 w-10 text-center" />
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-200 text-xs">
                    {rows.map((row, index) => {
                      const codeToken = row.sku || row.productCode;
                      const lineVal = row.inventoryId
                        ? row.quantity * row.costPrice
                        : 0;
                      return (
                        <tr
                          key={row.rowKey}
                          className="hover:bg-blue-50/20 transition-colors"
                        >
                          {/* Col 1: Product Search / Barcode (NewInvoiceForm Style) */}
                          <td className="p-0 border-r border-slate-200 transfer-autocomplete-cell focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                            <div className="px-2.5 py-2 flex flex-col justify-center">
                              <div className="flex items-center gap-1.5">
                                <Search className="h-3 w-3 text-slate-400 shrink-0" />
                                <input
                                  type="text"
                                  role="combobox"
                                  aria-autocomplete="list"
                                  aria-expanded={Boolean(
                                    dropdownTarget?.index === index &&
                                      row.suggestions.length > 0
                                  )}
                                  data-transfer-search-index={index}
                                  value={row.searchQuery}
                                  onChange={(e) => {
                                    handleRowSearchChange(index, e.target.value);
                                    updateDropdownCoords(index);
                                  }}
                                  onKeyDown={(e) => handleRowKeyDown(e, index)}
                                  onFocus={() => {
                                    updateDropdownCoords(index);
                                    setHighlightedIdx(0);
                                  }}
                                  placeholder="Search item, SKU, brand, tag..."
                                  className="w-full bg-transparent border-0 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none p-0"
                                />
                                {row.isSearching && (
                                  <Loader2 className="h-3 w-3 text-[#2563eb] animate-spin shrink-0" />
                                )}
                              </div>
                              {codeToken && (
                                <div className="mt-1 flex items-center gap-1">
                                  <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-blue-700 bg-blue-50 px-1.5 py-px rounded border border-blue-200">
                                    <Barcode className="h-2.5 w-2.5 text-blue-600" />
                                    <span>{codeToken}</span>
                                  </span>
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Col 2: Category Badge */}
                          <td className="py-2 px-3 border-r border-slate-200">
                            {row.category ? (
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  CATEGORY_PILL_STYLES[row.category] ||
                                  CATEGORY_PILL_STYLES.ACCESSORY
                                }`}
                              >
                                {row.category.replace(/_/g, " ")}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Col 3: Dynamic Optical Specs / Batch */}
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-600 text-[11px]">
                            {row.specSummary || (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Col 4: Available Qty */}
                          <td className="py-2 px-2.5 border-r border-slate-200 text-center">
                            {row.inventoryId ? (
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                  row.availableQty > 0
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-rose-50 text-rose-700"
                                }`}
                              >
                                {row.availableQty}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Col 5: Transfer Qty Stepper + Numeric Only */}
                          <td className="py-2 px-2 border-r border-slate-200 text-center">
                            {row.inventoryId ? (
                              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                                <button
                                  type="button"
                                  disabled={row.quantity <= 1}
                                  onClick={() =>
                                    handleUpdateQty(index, row.quantity - 1)
                                  }
                                  className="h-7 w-7 flex items-center justify-center text-slate-600 hover:bg-slate-200/70 disabled:opacity-40 cursor-pointer rounded-l-lg"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={row.quantity === 0 ? "" : row.quantity}
                                  onKeyDown={(e) => {
                                    if (
                                      !/[0-9]|Backspace|Delete|ArrowLeft|ArrowRight|Tab/.test(
                                        e.key
                                      )
                                    ) {
                                      e.preventDefault();
                                    }
                                  }}
                                  onChange={(e) => {
                                    const clean = e.target.value.replace(/\D/g, "");
                                    if (clean === "") {
                                      handleUpdateQty(index, 0, true);
                                      return;
                                    }
                                    const num = parseInt(clean, 10);
                                    handleUpdateQty(index, isNaN(num) ? 1 : num);
                                  }}
                                  onBlur={() => {
                                    if (row.quantity <= 0) {
                                      handleUpdateQty(index, 1);
                                    }
                                  }}
                                  className="w-10 h-7 text-center text-xs font-extrabold text-slate-900 bg-white border-x border-slate-200 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={row.quantity >= row.availableQty}
                                  onClick={() =>
                                    handleUpdateQty(index, row.quantity + 1)
                                  }
                                  className="h-7 w-7 flex items-center justify-center text-slate-600 hover:bg-slate-200/70 disabled:opacity-40 cursor-pointer rounded-r-lg"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Col 6: Cost Rate */}
                          <td className="py-2 px-3 border-r border-slate-200 text-right font-semibold text-slate-700">
                            {row.inventoryId
                              ? `₹${row.costPrice.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                              : "—"}
                          </td>

                          {/* Col 7: Retail MRP */}
                          <td className="py-2 px-3 border-r border-slate-200 text-right font-semibold text-slate-600">
                            {row.inventoryId
                              ? `₹${row.sellingPrice.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                              : "—"}
                          </td>

                          {/* Col 8: Stock Value */}
                          <td className="py-2 px-3 border-r border-slate-200 text-right font-bold text-slate-900">
                            {row.inventoryId
                              ? `₹${lineVal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                              : "—"}
                          </td>

                          {/* Col 9: Remove */}
                          <td className="py-2 px-2 text-center">
                            {row.inventoryId && (
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(index)}
                                title="Remove line"
                                className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Dispatch Summary Footer */}
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <span>
                    Items: <strong className="text-slate-900">{summary.totalItems}</strong>
                  </span>
                  <span>
                    Total Units:{" "}
                    <strong className="text-[#2563eb]">{summary.totalQuantity} pcs</strong>
                  </span>
                  <span>
                    Total Cost Value:{" "}
                    <strong className="text-slate-900">
                      ₹{summary.totalCostValue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </strong>
                  </span>
                  <span>
                    Total Retail Value:{" "}
                    <strong className="text-slate-800">
                      ₹{summary.totalRetailValue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </strong>
                  </span>
                </div>

                <Button
                  type="button"
                  disabled={
                    isDispatching ||
                    activeRows.length === 0 ||
                    !toShopId ||
                    workspace.destinationShops.length === 0
                  }
                  onClick={handleDispatchTransfer}
                  className="h-9 px-5 bg-[#2563eb] hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
                >
                  {isDispatching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Send className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  <span>
                    {isDispatching
                      ? "Dispatching..."
                      : `Dispatch Stock Transfer (${summary.totalQuantity} units)`}
                  </span>
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 2: STOCK RECEIVED (INCOMING REQUESTS) ═══════════════ */}
        {activeTab === "received" && (
          <div className="space-y-3.5">
            {/* Interactive KPI Filter Cards (AGENTS.md Rule #3) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[
                {
                  key: "ALL" as const,
                  label: "Total Incoming",
                  value: incomingKpis.total,
                  badge: "All Challans",
                  badgeClass: "bg-blue-50 text-[#2563eb]",
                },
                {
                  key: "PENDING" as const,
                  label: "Pending Approval",
                  value: incomingKpis.pending,
                  badge: "Action Required",
                  badgeClass: "bg-amber-50 text-amber-700",
                },
                {
                  key: "APPROVED" as const,
                  label: "Approved & Added",
                  value: incomingKpis.approved,
                  badge: "In Inventory",
                  badgeClass: "bg-emerald-50 text-emerald-700",
                },
                {
                  key: "REJECTED" as const,
                  label: "Rejected",
                  value: incomingKpis.rejected,
                  badge: "Returned",
                  badgeClass: "bg-rose-50 text-rose-700",
                },
              ].map((card) => {
                const isSelected = incomingFilter === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => setIncomingFilter(card.key)}
                    className={`text-left bg-white rounded-2xl p-3.5 transition-all cursor-pointer ${
                      isSelected
                        ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
                        : "border border-slate-200 hover:border-slate-300 shadow-2xs"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-500">
                        {card.label}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${card.badgeClass}`}
                      >
                        {card.badge}
                      </span>
                    </div>
                    <div className="mt-1.5 text-2xl font-extrabold text-slate-900">
                      {card.value}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Incoming Transfers Table */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4">Challan No.</th>
                      <th className="py-2.5 px-4">From Store</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Dispatched By</th>
                      <th className="py-2.5 px-4 text-center">Items / Units</th>
                      <th className="py-2.5 px-4 text-right">Stock Value</th>
                      <th className="py-2.5 px-4 text-center">Status</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredIncoming.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-10 text-center text-slate-500"
                        >
                          <PackageCheck className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                          <div className="font-bold text-slate-700">
                            No incoming stock transfer requests
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            When another store transfers inventory to{" "}
                            {workspace.activeShop?.name || "this store"}, it will
                            appear here for your approval.
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredIncoming.map((t) => (
                        <tr
                          key={t.id}
                          className="hover:bg-blue-50/30 transition-colors"
                        >
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                            {t.transferNumber}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-800">
                            {t.fromShopName}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            {t.transferDate}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            {t.dispatchedByName || "Store Staff"}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <span className="font-bold text-slate-900">
                              {t.totalItems}
                            </span>{" "}
                            <span className="text-slate-400">/</span>{" "}
                            <span className="font-bold text-[#2563eb]">
                              {t.totalQuantity} pcs
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                            ₹{Number(t.totalValue).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                STATUS_PILL_STYLES[t.status]
                              }`}
                            >
                              {t.status === "PENDING" ? "Pending Receipt" : t.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant={t.status === "PENDING" ? "default" : "outline"}
                              disabled={isLoadingDetailId === t.id}
                              onClick={() => handleOpenDetail(t.id, "incoming")}
                              className={`h-8 text-xs font-bold cursor-pointer ${
                                t.status === "PENDING"
                                  ? "bg-[#2563eb] hover:bg-blue-700 text-white"
                                  : "text-slate-700"
                              }`}
                            >
                              {isLoadingDetailId === t.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                              ) : (
                                <Eye className="h-3.5 w-3.5 mr-1" />
                              )}
                              <span>
                                {t.status === "PENDING"
                                  ? "Review & Approve"
                                  : "View Challan"}
                              </span>
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════ TAB 3: OUTGOING TRANSFERS HISTORY ═══════════════ */}
        {activeTab === "history" && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[
                {
                  key: "ALL" as const,
                  label: "Total Sent",
                  value: outgoingKpis.total,
                  badge: "All Dispatches",
                  badgeClass: "bg-blue-50 text-[#2563eb]",
                },
                {
                  key: "PENDING" as const,
                  label: "In Transit / Pending",
                  value: outgoingKpis.pending,
                  badge: "Awaiting Receipt",
                  badgeClass: "bg-amber-50 text-amber-700",
                },
                {
                  key: "APPROVED" as const,
                  label: "Received & Approved",
                  value: outgoingKpis.approved,
                  badge: "Completed",
                  badgeClass: "bg-emerald-50 text-emerald-700",
                },
                {
                  key: "REJECTED" as const,
                  label: "Rejected / Restored",
                  value: outgoingKpis.rejected + outgoingKpis.cancelled,
                  badge: "Returned",
                  badgeClass: "bg-rose-50 text-rose-700",
                },
              ].map((card) => {
                const isSelected = outgoingFilter === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => setOutgoingFilter(card.key)}
                    className={`text-left bg-white rounded-2xl p-3.5 transition-all cursor-pointer ${
                      isSelected
                        ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
                        : "border border-slate-200 hover:border-slate-300 shadow-2xs"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-500">
                        {card.label}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${card.badgeClass}`}
                      >
                        {card.badge}
                      </span>
                    </div>
                    <div className="mt-1.5 text-2xl font-extrabold text-slate-900">
                      {card.value}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4">Challan No.</th>
                      <th className="py-2.5 px-4">To Store</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Purchase Ref</th>
                      <th className="py-2.5 px-4 text-center">Items / Units</th>
                      <th className="py-2.5 px-4 text-right">Stock Value</th>
                      <th className="py-2.5 px-4 text-center">Status</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredOutgoing.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-10 text-center text-slate-500"
                        >
                          <ArrowLeftRight className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                          <div className="font-bold text-slate-700">
                            No outgoing stock transfers yet
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Create a new transfer from the New Transfer tab to
                            dispatch inventory to another branch.
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredOutgoing.map((t) => (
                        <tr
                          key={t.id}
                          className="hover:bg-blue-50/30 transition-colors"
                        >
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                            {t.transferNumber}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-800">
                            {t.toShopName}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            {t.transferDate}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-500">
                            {t.sourcePurchaseNumber || "—"}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <span className="font-bold text-slate-900">
                              {t.totalItems}
                            </span>{" "}
                            <span className="text-slate-400">/</span>{" "}
                            <span className="font-bold text-[#2563eb]">
                              {t.totalQuantity} pcs
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                            ₹{Number(t.totalValue).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                STATUS_PILL_STYLES[t.status]
                              }`}
                            >
                              {t.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isLoadingDetailId === t.id}
                              onClick={() => handleOpenDetail(t.id, "outgoing")}
                              className="h-8 text-xs font-bold cursor-pointer"
                            >
                              {isLoadingDetailId === t.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                              ) : (
                                <Eye className="h-3.5 w-3.5 mr-1" />
                              )}
                              <span>View Challan</span>
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Portal Autocomplete Dropdown for Column 1 */}
      {isMounted &&
        dropdownTarget &&
        activeDropdownRow &&
        activeDropdownRow.showDropdown &&
        createPortal(
          <div
            className="transfer-autocomplete-portal fixed z-[90] rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in duration-100"
            style={{
              top: Math.min(dropdownTarget.rect.bottom + 4, window.innerHeight - 280),
              left: dropdownTarget.rect.left,
              width: Math.max(dropdownTarget.rect.width, 380),
              maxHeight: "270px",
              overflowY: "auto",
            }}
          >
            {activeDropdownRow.isSearching ? (
              <div className="p-3 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
                <span>Searching store inventory...</span>
              </div>
            ) : activeDropdownRow.suggestions.length === 0 ? (
              <div className="p-3 text-xs text-slate-500">
                No matching products found in{" "}
                <strong>{workspace.activeShop?.name || "this store"}</strong>.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeDropdownRow.suggestions.map((item, sIdx) => {
                  const isHighlighted = sIdx === highlightedIdx;
                  const outOfStock = item.quantity <= 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={outOfStock}
                      onMouseEnter={() => setHighlightedIdx(sIdx)}
                      onClick={() =>
                        handleSelectProduct(dropdownTarget.index, item)
                      }
                      className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        isHighlighted ? "bg-blue-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {item.name}
                          </span>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-px rounded-full border shrink-0 ${
                              CATEGORY_PILL_STYLES[item.category] ||
                              CATEGORY_PILL_STYLES.ACCESSORY
                            }`}
                          >
                            {item.category.replace(/_/g, " ")}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 truncate mt-0.5">
                          {(item.sku || item.productCode) && (
                            <span className="font-mono font-bold text-blue-700 mr-2">
                              {item.sku || item.productCode}
                            </span>
                          )}
                          {item.specSummary}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                            outOfStock
                              ? "bg-rose-50 text-rose-700"
                              : "bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {outOfStock ? "Out of stock" : `Qty: ${item.quantity}`}
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                          ₹{Number(item.costPrice || item.price || 0).toLocaleString("en-IN")}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>,
          document.body
        )}

      {/* Detailed Inspection, Approval & Printable Challan Modal */}
      <TransferChallanModal
        transfer={selectedDetail}
        mode={detailMode}
        isProcessing={isModalProcessing}
        onClose={() => setSelectedDetail(null)}
        onApprove={handleApproveTransfer}
        onReject={handleRejectTransfer}
        onCancel={handleCancelTransfer}
      />
    </div>
  );
}
