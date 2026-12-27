"use client";

import React, { useState, useRef, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowLeftRight,
  Barcode,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Landmark,
  Loader2,
  MapPin,
  Phone,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
  User,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { handleEnterKeyNavigation } from "@/utils/form-navigation";
import {
  isValidGSTIN,
  normalizeGSTIN,
  getStateCodeFromGSTIN,
  GSTIN_STATE_MAP,
  INDIAN_STATES,
} from "@/utils/gstin";

function getStateNameFromGSTIN(gstin?: string | null): string | null {
  const code = getStateCodeFromGSTIN(gstin);
  return code ? GSTIN_STATE_MAP[code] || null : null;
}
import {
  computeBillToBillLineTax,
  computeBillToBillTotals,
  detectInterStateFromGstin,
  isMissingCostPrice,
  type BillToBillTaxRule,
} from "@/lib/bill-to-bill-helpers";
import {
  resolveSmartOpticalPricing,
  shouldDefaultToPairQuantity,
} from "@/lib/invoice-product-helpers";
import {
  shopScopeKey,
  saveClientUiPreference,
} from "@/lib/ui-preferences";
import { createBillToBillInvoiceAction } from "@/actions/bill-to-bill.actions";

export interface BillToBillShopOption {
  id: string;
  name: string;
  displayName: string;
  gstin: string | null;
  phone: string | null;
  address: string | null;
}

interface InventorySearchHit {
  id: string;
  name: string;
  productName?: string | null;
  productCode?: string | null;
  barcode?: string | null;
  sku?: string | null;
  category?: string | null;
  brand?: string | null;
  model?: string | null;
  price?: string | number | null;
  costPrice?: string | number | null;
  quantity: number;
  isActive?: boolean;
  cgstPercent?: string | number | null;
  sgstPercent?: string | number | null;
  igstPercent?: string | number | null;
}

interface BillToBillRow {
  rowKey: string;
  inventoryId: string | null;
  searchQuery: string;
  productCode: string | null;
  sku: string | null;
  category: string;
  description: string;
  quantity: number | "";
  unitPrice: number | "";
  retailMrp: number | null;
  availableStock: number | null;
  missingCostFlag: boolean;
  discountAmount: number | "";
  discountPercent: number | "";
  gstPercent: number;
  suggestions: InventorySearchHit[];
  isSearching: boolean;
}

interface PartySearchSuggestion {
  kind: "BRANCH" | "VENDOR" | "CUSTOMER";
  id: string;
  name: string;
  subtitle?: string | null;
  gstin?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  registrationId?: string | null;
}

interface BillToBillFormProps {
  sellerShop: BillToBillShopOption;
  siblingBranches: BillToBillShopOption[];
  initialTaxRule: BillToBillTaxRule;
  allowCustomProductOrder: boolean;
  allowCustomDate: boolean;
}

const CATEGORY_OPTIONS = [
  { value: "FRAME", label: "Frames" },
  { value: "SUNGLASSES", label: "Sunglasses" },
  { value: "LENS", label: "Lenses" },
  { value: "CONTACT_LENS", label: "Contact Lens" },
  { value: "SOLUTION", label: "Solution" },
  { value: "ACCESSORY", label: "Accessory" },
];

function getNowLocalDateTime(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
}

function createBlankRow(): BillToBillRow {
  return {
    rowKey: `b2b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    inventoryId: null,
    searchQuery: "",
    productCode: null,
    sku: null,
    category: "FRAME",
    description: "",
    quantity: 1,
    unitPrice: "",
    retailMrp: null,
    availableStock: null,
    missingCostFlag: false,
    discountAmount: "",
    discountPercent: "",
    gstPercent: 5,
    suggestions: [],
    isSearching: false,
  };
}

function defaultGstForCategory(cat: string): number {
  const upper = (cat || "").toUpperCase();
  if (upper === "SUNGLASSES" || upper === "ACCESSORY" || upper === "SOLUTION") return 18;
  if (upper === "LENS" || upper === "CONTACT_LENS") return 12;
  return 5;
}

export function BillToBillForm({
  sellerShop,
  siblingBranches,
  initialTaxRule,
  allowCustomProductOrder,
  allowCustomDate,
}: BillToBillFormProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Header & Party State
  const [invoiceDateTime, setInvoiceDateTime] = useState<string>(getNowLocalDateTime);
  const [buyerName, setBuyerName] = useState("");
  const [buyerGstin, setBuyerGstin] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [buyerAddress, setBuyerAddress] = useState("");
  const [buyerCity, setBuyerCity] = useState("");
  const [buyerState, setBuyerState] = useState("");
  const [buyerPincode, setBuyerPincode] = useState("");

  // Branch / Party Auto-Suggest Search State
  const [isPartyDropdownOpen, setIsPartyDropdownOpen] = useState(false);
  const [isSearchingParty, setIsSearchingParty] = useState(false);
  const [partyCustomerHits, setPartyCustomerHits] = useState<PartySearchSuggestion[]>([]);
  const [highlightedPartyIdx, setHighlightedPartyIdx] = useState(-1);
  const partySearchWrapperRef = useRef<HTMLDivElement>(null);
  const partyDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const partyAbortRef = useRef<AbortController | null>(null);
  const isSelectingPartyRef = useRef(false);

  // Tax Mode (defaults to INCLUDE, remembered per shop)
  const [taxRule, setTaxRule] = useState<BillToBillTaxRule>(initialTaxRule);
  const [manualInterState, setManualInterState] = useState<boolean | null>(null);

  // Product Rows
  const [rows, setRows] = useState<BillToBillRow[]>([createBlankRow()]);
  const [activeDropdownRowIdx, setActiveDropdownRowIdx] = useState<number | null>(null);
  const [dropdownCoords, setDropdownCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const searchTimersRef = useRef<Record<number, NodeJS.Timeout>>({});
  const searchSeqRef = useRef<Record<number, number>>({});
  const productInputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  // Payment & Footer
  const [paymentMethod, setPaymentMethod] = useState<"BANK_TRANSFER" | "CASH" | "CARD" | "UPI">("BANK_TRANSFER");
  const [paymentType, setPaymentType] = useState<"FULL" | "PARTIAL" | "PENDING">("FULL");
  const [amountPaidOverride, setAmountPaidOverride] = useState<string>("");
  const [soldBy, setSoldBy] = useState<string>("");
  const [invoiceNotes, setInvoiceNotes] = useState<string>("");
  const submitButtonRef = useRef<HTMLButtonElement>(null);

  // Derive Intra-State vs Inter-State automatically from GSTIN state codes
  const normalizedBuyerGstin = buyerGstin.trim() ? normalizeGSTIN(buyerGstin) : "";
  const isBuyerGstinPresent = normalizedBuyerGstin.length > 0;
  const isBuyerGstinValid = isBuyerGstinPresent && isValidGSTIN(normalizedBuyerGstin);
  const isSameGstinAsSeller = Boolean(
    sellerShop.gstin &&
      normalizedBuyerGstin &&
      normalizeGSTIN(sellerShop.gstin) === normalizedBuyerGstin
  );
  const autoInterState = detectInterStateFromGstin(sellerShop.gstin, normalizedBuyerGstin);
  const isInterState = manualInterState !== null ? manualInterState : Boolean(autoInterState);

  useEffect(() => {
    const updatePosition = () => {
      if (activeDropdownRowIdx === null) {
        setDropdownCoords(null);
        return;
      }
      const el = productInputRefs.current[activeDropdownRowIdx];
      if (!el) {
        setDropdownCoords(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      setDropdownCoords({
        top: rect.bottom + window.scrollY + 4,
        left: rect.left + window.scrollX,
        width: Math.max(rect.width, 360),
      });
    };
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [activeDropdownRowIdx, rows.length]);

  useEffect(() => {
    const handleOutsidePartyClick = (e: MouseEvent) => {
      if (
        partySearchWrapperRef.current &&
        !partySearchWrapperRef.current.contains(e.target as Node)
      ) {
        setIsPartyDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsidePartyClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsidePartyClick);
      if (partyDebounceRef.current) clearTimeout(partyDebounceRef.current);
      if (partyAbortRef.current) partyAbortRef.current.abort();
    };
  }, []);

  const matchingBranchSuggestions = useMemo<PartySearchSuggestion[]>(() => {
    const q = buyerName.trim().toLowerCase();
    return siblingBranches
      .filter((b) => {
        if (!q) return true;
        return (
          b.displayName.toLowerCase().includes(q) ||
          b.name.toLowerCase().includes(q) ||
          (b.gstin || "").toLowerCase().includes(q) ||
          (b.phone || "").includes(q) ||
          (b.address || "").toLowerCase().includes(q)
        );
      })
      .map((b) => ({
        kind: "BRANCH" as const,
        id: b.id,
        name: b.displayName || b.name,
        subtitle: b.address || null,
        gstin: b.gstin || null,
        phone: (b.phone || "").replace(/\D/g, "").slice(-10) || null,
        address: b.address || null,
        state: getStateNameFromGSTIN(b.gstin) || null,
      }));
  }, [siblingBranches, buyerName]);

  const combinedPartySuggestions = useMemo<PartySearchSuggestion[]>(() => {
    const branchNames = new Set(
      matchingBranchSuggestions.map((b) => b.name.trim().toLowerCase())
    );
    const dedupedCustomers = partyCustomerHits.filter((c) => {
      const nameLower = c.name.trim().toLowerCase();
      if (branchNames.has(nameLower)) return false;
      // Prefer explicit Vendor entry if same name+GSTIN appears in both
      if (
        c.kind === "CUSTOMER" &&
        partyCustomerHits.some(
          (v) =>
            v.kind === "VENDOR" &&
            v.name.trim().toLowerCase() === nameLower
        )
      ) {
        return false;
      }
      return true;
    });
    return [...matchingBranchSuggestions, ...dedupedCustomers];
  }, [matchingBranchSuggestions, partyCustomerHits]);

  const triggerPartySearch = (queryText: string) => {
    if (partyDebounceRef.current) clearTimeout(partyDebounceRef.current);
    if (partyAbortRef.current) partyAbortRef.current.abort();

    const trimmed = queryText.trim();
    if (isSelectingPartyRef.current) return;

    setIsPartyDropdownOpen(true);

    if (trimmed.length < 2) {
      setPartyCustomerHits([]);
      setIsSearchingParty(false);
      setHighlightedPartyIdx(matchingBranchSuggestions.length > 0 ? 0 : -1);
      return;
    }

    setIsSearchingParty(true);
    partyDebounceRef.current = setTimeout(async () => {
      const controller = new AbortController();
      partyAbortRef.current = controller;
      try {
        const [customerRes, vendorRes] = await Promise.all([
          fetch(
            `/api/search?q=${encodeURIComponent(trimmed)}&shopId=${encodeURIComponent(sellerShop.id)}`,
            { signal: controller.signal }
          ).catch(() => null),
          fetch(
            `/api/vendors/search?q=${encodeURIComponent(trimmed)}`,
            { signal: controller.signal }
          ).catch(() => null),
        ]);

        const vendorHits: PartySearchSuggestion[] = [];
        if (vendorRes && vendorRes.ok) {
          const vendorsData = await vendorRes.json();
          if (Array.isArray(vendorsData)) {
            for (const v of vendorsData) {
              vendorHits.push({
                kind: "VENDOR",
                id: v.id,
                name: v.name || "",
                subtitle: v.contactPerson || v.address || null,
                gstin: v.gstin || null,
                phone: (v.phone || "").replace(/\D/g, "").slice(-10) || null,
                address: v.address || null,
                city: v.city || null,
                state: v.state || getStateNameFromGSTIN(v.gstin) || null,
                pincode: v.pincode || null,
              });
            }
          }
        }

        const customerHits: PartySearchSuggestion[] = [];
        if (customerRes && customerRes.ok) {
          const data = await customerRes.json();
          for (const c of data.customers || []) {
            customerHits.push({
              kind: "CUSTOMER",
              id: c.id,
              name: c.fullName || c.name || "",
              subtitle: c.shopName || null,
              gstin: c.gstin || null,
              phone: (c.phone || "").replace(/\D/g, "").slice(-10) || null,
              address: c.address || null,
              city: c.city || null,
              state: c.state || getStateNameFromGSTIN(c.gstin) || null,
              pincode: c.pincode || null,
              registrationId: c.registrationId || null,
            });
          }
        }

        setPartyCustomerHits([...vendorHits, ...customerHits]);
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          setPartyCustomerHits([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingParty(false);
          setHighlightedPartyIdx(-1);
        }
      }
    }, 220);
  };

  const handleBuyerNameChange = (val: string) => {
    setBuyerName(val);
    triggerPartySearch(val);
  };

  const handleSelectPartySuggestion = (item: PartySearchSuggestion) => {
    isSelectingPartyRef.current = true;
    setManualInterState(null);
    setBuyerName(item.name);
    setBuyerGstin((item.gstin || "").toUpperCase());
    setBuyerPhone((item.phone || "").replace(/\D/g, "").slice(-10));
    setBuyerAddress(item.address || "");
    setBuyerCity(item.city || "");
    setBuyerState(item.state || getStateNameFromGSTIN(item.gstin) || "");
    setBuyerPincode(item.pincode || "");
    setIsPartyDropdownOpen(false);
    setHighlightedPartyIdx(-1);
    setTimeout(() => {
      isSelectingPartyRef.current = false;
    }, 180);
  };

  const handlePartyKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isPartyDropdownOpen || combinedPartySuggestions.length === 0) {
      if (e.key === "Escape") setIsPartyDropdownOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedPartyIdx((prev) => (prev + 1) % combinedPartySuggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedPartyIdx(
        (prev) => (prev - 1 + combinedPartySuggestions.length) % combinedPartySuggestions.length
      );
    } else if (e.key === "Enter") {
      if (highlightedPartyIdx >= 0 && highlightedPartyIdx < combinedPartySuggestions.length) {
        e.preventDefault();
        handleSelectPartySuggestion(combinedPartySuggestions[highlightedPartyIdx]);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsPartyDropdownOpen(false);
    }
  };

  const handleBuyerGstinChange = (raw: string) => {
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15);
    setBuyerGstin(cleaned);
    setManualInterState(null);
    if (cleaned.length >= 2) {
      const gstState = getStateNameFromGSTIN(cleaned);
      if (gstState) setBuyerState(gstState);
    }
  };

  const handleTaxRuleChange = (nextRule: BillToBillTaxRule) => {
    setTaxRule(nextRule);
    saveClientUiPreference(shopScopeKey(sellerShop.id), "billToBillTaxRule", nextRule);
  };

  const updateRow = (index: number, patch: Partial<BillToBillRow>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const runInventorySearch = (index: number, query: string) => {
    if (searchTimersRef.current[index]) {
      clearTimeout(searchTimersRef.current[index]);
    }
    const q = query.trim();
    if (q.length < 1) {
      updateRow(index, { suggestions: [], isSearching: false });
      if (activeDropdownRowIdx === index) setActiveDropdownRowIdx(null);
      return;
    }

    const seq = (searchSeqRef.current[index] || 0) + 1;
    searchSeqRef.current[index] = seq;
    updateRow(index, { isSearching: true });

    searchTimersRef.current[index] = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/inventory/search?q=${encodeURIComponent(q)}&shopId=${encodeURIComponent(sellerShop.id)}`
        );
        if (!res.ok) return;
        const data = await res.json();
        const items: InventorySearchHit[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.items)
          ? data.items
          : [];
        if (searchSeqRef.current[index] === seq) {
          updateRow(index, { suggestions: items, isSearching: false });
          setActiveDropdownRowIdx(index);
          setHighlightedIdx(0);
        }
      } catch {
        if (searchSeqRef.current[index] === seq) {
          updateRow(index, { isSearching: false });
        }
      }
    }, 180);
  };

  const applyInventoryItemToRow = (index: number, hit: InventorySearchHit) => {
    if (searchTimersRef.current[index]) {
      clearTimeout(searchTimersRef.current[index]);
    }
    searchSeqRef.current[index] = (searchSeqRef.current[index] || 0) + 1;
    setActiveDropdownRowIdx(null);
    setHighlightedIdx(0);

    // Check if same inventory item already exists on another row -> merge qty
    const existingIdx = rows.findIndex((r, i) => r.inventoryId === hit.id && i !== index);
    if (existingIdx !== -1) {
      setRows((prev) =>
        prev.map((r, i) =>
          i === existingIdx
            ? { ...r, quantity: (Number(r.quantity) || 0) + 1 }
            : i === index
            ? createBlankRow()
            : r
        )
      );
      toast.info(`Increased qty for "${hit.productName || hit.name}".`);
      setTimeout(() => productInputRefs.current[index]?.focus(), 20);
      return;
    }

    const rawCost = hit.costPrice;
    const missingCost = isMissingCostPrice(rawCost);
    const costNum: number | "" = missingCost ? "" : Number(Number(rawCost).toFixed(2));
    const mrpNum =
      hit.price !== null && hit.price !== undefined && hit.price !== ""
        ? Number(hit.price)
        : null;

    const totalGst =
      Number(hit.cgstPercent || 0) +
      Number(hit.sgstPercent || 0) +
      Number(hit.igstPercent || 0);
    // If igst is stored alongside cgst+sgst, avoid double-counting
    const cgstPlusSgst = Number(hit.cgstPercent || 0) + Number(hit.sgstPercent || 0);
    const resolvedGst =
      cgstPlusSgst > 0
        ? cgstPlusSgst
        : totalGst > 0
        ? totalGst
        : defaultGstForCategory(hit.category || "FRAME");

    const code = hit.productCode || hit.sku || "";
    const descParts = [hit.productName || hit.name, hit.model && !(hit.productName || hit.name).includes(hit.model) ? hit.model : ""].filter(Boolean);
    const smartPricing = resolveSmartOpticalPricing({
      price: typeof costNum === "number" ? costNum : 0,
      categories: [hit.category],
      inventoryId: hit.id,
      barcode: hit.barcode,
      productCode: hit.productCode,
      sku: hit.sku,
    });

    setRows((prev) => {
      const updated: BillToBillRow[] = prev.map((r, i) =>
        i === index
          ? {
              ...r,
              inventoryId: hit.id,
              searchQuery: code || hit.productName || hit.name,
              productCode: hit.productCode || null,
              sku: hit.sku || null,
              category: (hit.category || "FRAME").toUpperCase(),
              description: descParts.join(" ").slice(0, 255),
              quantity: smartPricing.defaultQuantity,
              unitPrice: costNum,
              retailMrp: mrpNum,
              availableStock: Number(hit.quantity ?? 0),
              missingCostFlag: missingCost,
              discountAmount: "",
              discountPercent: "",
              gstPercent: resolvedGst,
              suggestions: [],
              isSearching: false,
            }
          : r
      );
      if (index === prev.length - 1) {
        return [...updated, createBlankRow()];
      }
      return updated;
    });

    if (missingCost) {
      toast.warning(`"${hit.productName || hit.name}" has no Cost Price in inventory — please enter rate.`);
    } else if (index === rows.length - 1) {
      setTimeout(() => productInputRefs.current[index + 1]?.focus(), 40);
    }
  };

  const handleProductKeyDown = async (
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) => {
    const row = rows[index];
    const isDropdownOpen = activeDropdownRowIdx === index && row.suggestions.length > 0;

    if (isDropdownOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIdx((p) => (p + 1) % row.suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIdx((p) => (p - 1 + row.suggestions.length) % row.suggestions.length);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setActiveDropdownRowIdx(null);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        const picked = row.suggestions[highlightedIdx] || row.suggestions[0];
        if (picked) applyInventoryItemToRow(index, picked);
        return;
      }
    }

    if (e.key === "Enter") {
      const q = row.searchQuery.trim();
      if (q && !row.inventoryId) {
        e.preventDefault();
        e.stopPropagation();
        try {
          const res = await fetch(
            `/api/inventory/search?q=${encodeURIComponent(q)}&shopId=${encodeURIComponent(sellerShop.id)}`
          );
          if (res.ok) {
            const data = await res.json();
            const hits: InventorySearchHit[] = Array.isArray(data)
              ? data
              : Array.isArray(data?.items)
              ? data.items
              : [];
            const exact = hits.find(
              (h) =>
                (h.productCode || "").toLowerCase() === q.toLowerCase() ||
                (h.sku || "").toLowerCase() === q.toLowerCase()
            );
            if (exact) {
              applyInventoryItemToRow(index, exact);
              return;
            }
            if (hits.length === 1) {
              applyInventoryItemToRow(index, hits[0]);
              return;
            }
            if (hits.length > 1) {
              updateRow(index, { suggestions: hits, isSearching: false });
              setActiveDropdownRowIdx(index);
              setHighlightedIdx(0);
              return;
            }
          }
        } catch {
          // fall through to normal enter nav
        }
      }
      handleEnterKeyNavigation(e);
    }
  };

  const handleRemoveRow = (index: number) => {
    setRows((prev) => {
      if (prev.length === 1) return [createBlankRow()];
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleClearForm = () => {
    setBuyerName("");
    setPartyCustomerHits([]);
    setIsPartyDropdownOpen(false);
    setBuyerGstin("");
    setBuyerPhone("");
    setBuyerAddress("");
    setBuyerCity("");
    setBuyerState("");
    setBuyerPincode("");
    setManualInterState(null);
    setRows([createBlankRow()]);
    setPaymentMethod("BANK_TRANSFER");
    setPaymentType("FULL");
    setAmountPaidOverride("");
    setSoldBy("");
    setInvoiceNotes("");
    setInvoiceDateTime(getNowLocalDateTime());
    toast.info("Bill-to-Bill form cleared.");
  };

  // Compute live line taxes & totals
  const computedRows = useMemo(
    () =>
      rows.map((r) =>
        computeBillToBillLineTax({
          quantity: Number(r.quantity) || 0,
          unitPrice: Number(r.unitPrice) || 0,
          discountAmount: r.discountAmount === "" ? 0 : Number(r.discountAmount),
          discountPercent: r.discountPercent === "" ? 0 : Number(r.discountPercent),
          gstPercent: Number(r.gstPercent) || 0,
          taxRule,
          isInterState,
        })
      ),
    [rows, taxRule, isInterState]
  );

  const populatedRowIndices = useMemo(
    () =>
      rows
        .map((r, i) => ({ r, i }))
        .filter(
          ({ r }) =>
            Boolean(r.inventoryId) ||
            r.description.trim().length > 0 ||
            r.searchQuery.trim().length > 0
        )
        .map(({ i }) => i),
    [rows]
  );

  const totals = useMemo(
    () => computeBillToBillTotals(populatedRowIndices.map((i) => computedRows[i]), true),
    [populatedRowIndices, computedRows]
  );

  const finalAmountPaid =
    paymentType === "FULL"
      ? totals.grandTotal
      : paymentType === "PENDING"
      ? 0
      : Math.min(totals.grandTotal, Math.max(0, parseFloat(amountPaidOverride || "0") || 0));
  const finalBalanceDue = Math.max(
    0,
    Math.round((totals.grandTotal - finalAmountPaid + Number.EPSILON) * 100) / 100
  );

  const hasMissingCostRow = populatedRowIndices.some((i) =>
    isMissingCostPrice(rows[i].unitPrice)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!buyerName.trim()) {
      toast.error("Please select a receiving branch or enter a party name in TO.");
      return;
    }

    if (isBuyerGstinPresent && !isBuyerGstinValid) {
      toast.error(`Invalid GSTIN "${normalizedBuyerGstin}". Fix it or leave it blank.`);
      return;
    }

    if (populatedRowIndices.length === 0) {
      toast.error("Add at least one product line item to create a Bill-to-Bill invoice.");
      return;
    }

    for (const idx of populatedRowIndices) {
      const r = rows[idx];
      if (!r.description.trim() && !r.searchQuery.trim()) {
        toast.error(`Row ${idx + 1}: Please enter a product description.`);
        return;
      }
      if (!Number(r.quantity) || Number(r.quantity) < 1) {
        toast.error(`Row ${idx + 1}: Quantity must be at least 1.`);
        return;
      }
      if (isMissingCostPrice(r.unitPrice)) {
        toast.error(
          `Row ${idx + 1} ("${r.description || r.searchQuery}") is missing a Cost Price rate. Enter a value > ₹0.`
        );
        return;
      }
    }

    setIsSubmitting(true);
    const toastId = toast.loading("Creating Bill-to-Bill invoice...");

    try {
      const res = await createBillToBillInvoiceAction({
        buyer: {
          name: buyerName.trim(),
          gstin: normalizedBuyerGstin || null,
          phone: buyerPhone.trim() || null,
          address: buyerAddress.trim() || null,
          city: buyerCity.trim() || null,
          state: buyerState.trim() || null,
          pincode: buyerPincode.trim() || null,
        },
        invoiceDateTime: invoiceDateTime || null,
        taxRule,
        isInterState,
        paymentMethod,
        paymentType,
        amountPaid: finalAmountPaid,
        soldBy: soldBy.trim() || null,
        notes: invoiceNotes.trim() || null,
        items: populatedRowIndices.map((idx) => {
          const r = rows[idx];
          return {
            inventoryId: r.inventoryId,
            productCode: r.productCode,
            sku: r.sku,
            category: r.category || "FRAME",
            description: (r.description || r.searchQuery).trim(),
            quantity: Number(r.quantity) || 1,
            unitPrice: Number(r.unitPrice) || 0,
            discountAmount: r.discountAmount === "" ? 0 : Number(r.discountAmount),
            discountPercent: r.discountPercent === "" ? 0 : Number(r.discountPercent),
            gstPercent: Number(r.gstPercent) || 0,
          };
        }),
      });

      if (!res.success || !res.invoiceId) {
        toast.error(res.message || "Failed to create Bill-to-Bill invoice.", { id: toastId });
        setIsSubmitting(false);
        return;
      }

      toast.success(`Invoice ${res.invoiceNumber} created!`, { id: toastId });
      router.push(`/shop/invoices/${res.invoiceId}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Unexpected error while creating invoice.", { id: toastId });
      setIsSubmitting(false);
    }
  };

  const activeSuggestions =
    activeDropdownRowIdx !== null ? rows[activeDropdownRowIdx]?.suggestions || [] : [];

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => handleEnterKeyNavigation(e)}
      className="max-w-[1520px] mx-auto space-y-2.5 pb-10 select-none"
    >
      {/* TOP HEADER STRIP (Matches NewInvoiceForm) */}
      <div className="bg-white border border-slate-300 rounded-lg px-3 py-2 shadow-2xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-1 h-5 rounded-full bg-[#2563eb] shrink-0" />
          <ArrowLeftRight className="h-4 w-4 text-[#2563eb] shrink-0" />
          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-sm font-black tracking-tight text-slate-900">
              Bill to Bill Invoice
            </h1>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              / B2B Cost-to-Cost
            </span>
          </div>
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-[#2563eb] border border-blue-200">
            Store Series • Cost Rate
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-md px-2 h-7.5">
            <Calendar className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <input
              type="datetime-local"
              value={invoiceDateTime}
              disabled={!allowCustomDate}
              onChange={(e) => setInvoiceDateTime(e.target.value)}
              className="bg-transparent text-[11px] font-bold text-slate-800 focus:outline-none disabled:opacity-70"
            />
          </div>

          <Link
            href="/shop/invoices/new"
            className="h-7.5 px-2.5 rounded-md bg-white border border-slate-300 hover:bg-slate-50 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1"
          >
            <ArrowLeft className="h-3 w-3" />
            <span>Retail Invoice</span>
          </Link>

          <button
            type="button"
            onClick={handleClearForm}
            className="h-7.5 px-2.5 rounded-md bg-rose-50 border border-rose-200 hover:bg-rose-100 text-[11px] font-bold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* SECTION 1: FROM (SELLER STORE) | TO (RECEIVING BRANCH / PARTY) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        {/* FROM CARD */}
        <div className="lg:col-span-4 bg-white border border-slate-300 rounded-lg shadow-2xs overflow-hidden flex flex-col">
          <div className="py-1.5 px-3 bg-slate-50 border-b border-slate-300 flex items-center gap-2">
            <div className="w-1 h-4 rounded-full bg-emerald-600 shrink-0" />
            <Building2 className="h-3.5 w-3.5 text-emerald-600" />
            <h2 className="text-[11px] font-black uppercase tracking-wider text-slate-800">
              FROM (BILLING STORE)
            </h2>
          </div>
          <div className="p-3 space-y-2 text-xs flex-1">
            <div>
              <p className="text-[9.5px] font-extrabold uppercase text-slate-400 tracking-wider">
                Store Name
              </p>
              <p className="font-extrabold text-slate-900 text-sm">
                {sellerShop.displayName}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-[9.5px] font-extrabold uppercase text-slate-400 tracking-wider">
                  GSTIN
                </p>
                {sellerShop.gstin ? (
                  <p className="font-mono font-bold text-slate-800 text-[11px]">
                    {sellerShop.gstin}
                  </p>
                ) : (
                  <p className="text-[10.5px] font-semibold text-amber-700">
                    Not set in store settings
                  </p>
                )}
              </div>
              <div>
                <p className="text-[9.5px] font-extrabold uppercase text-slate-400 tracking-wider">
                  Phone
                </p>
                <p className="font-semibold text-slate-700 text-[11px]">
                  {sellerShop.phone || "—"}
                </p>
              </div>
            </div>
            <div>
              <p className="text-[9.5px] font-extrabold uppercase text-slate-400 tracking-wider">
                Address
              </p>
              <p className="text-[11px] text-slate-600 leading-snug">
                {sellerShop.address || "—"}
              </p>
            </div>
          </div>
        </div>

        {/* TO CARD (ALL FIELDS ALWAYS EDITABLE) */}
        <div className="lg:col-span-8 bg-white border border-slate-300 rounded-lg shadow-2xs overflow-visible">
          <div className="py-1.5 px-3 bg-slate-50 border-b border-slate-300 rounded-t-lg flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
              <User className="h-3.5 w-3.5 text-[#2563eb]" />
              <h2 className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                TO (RECEIVING BRANCH / B2B PARTY)
              </h2>
            </div>
            <span className="text-[10px] font-bold text-slate-400 hidden sm:inline-block">
              Type branch, vendor, or party name / GSTIN to auto-fill
            </span>
          </div>

          <div className="p-3 grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div ref={partySearchWrapperRef} className="sm:col-span-5 relative">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                Branch / Party Name <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  placeholder="Search branch, vendor, party, or GSTIN..."
                  value={buyerName}
                  onChange={(e) => handleBuyerNameChange(e.target.value)}
                  onFocus={() => {
                    if (combinedPartySuggestions.length > 0 || buyerName.trim().length >= 2) {
                      setIsPartyDropdownOpen(true);
                    }
                  }}
                  onKeyDown={handlePartyKeyDown}
                  className="w-full h-7.5 pl-6 pr-6 rounded border border-slate-300 bg-white text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb]"
                />
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-1.5 top-2 pointer-events-none" />
                {isSearchingParty && (
                  <Loader2 className="h-3.5 w-3.5 text-[#2563eb] animate-spin absolute right-2 top-2 pointer-events-none" />
                )}
              </div>

              {isPartyDropdownOpen && (
                <div
                  className="absolute left-0 top-full mt-1 w-full min-w-[290px] sm:min-w-[360px] max-w-md bg-white border border-slate-200/95 rounded-xl shadow-2xl z-50 max-h-64 overflow-y-auto divide-y divide-slate-100 ring-1 ring-black/5 animate-in fade-in-0 zoom-in-95 duration-100"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  {isSearchingParty && combinedPartySuggestions.length === 0 ? (
                    <div className="p-3 text-center flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 text-[#2563eb] animate-spin" />
                      <span>Searching branches &amp; parties...</span>
                    </div>
                  ) : combinedPartySuggestions.length > 0 ? (
                    <>
                      <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-400 select-none">
                        <span>
                          Branches, Vendors &amp; Parties ({combinedPartySuggestions.length})
                        </span>
                        <span className="font-normal text-[9.5px] text-slate-400 lowercase">
                          ↑↓ navigate, Enter select
                        </span>
                      </div>
                      {combinedPartySuggestions.map((item, idx) => {
                        const isHighlighted = idx === highlightedPartyIdx;
                        return (
                          <button
                            key={`${item.kind}-${item.id}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectPartySuggestion(item);
                            }}
                            onMouseEnter={() => setHighlightedPartyIdx(idx)}
                            className={`w-full text-left p-2.5 transition-colors flex items-center justify-between gap-2.5 group cursor-pointer ${
                              isHighlighted
                                ? "bg-blue-50/90 text-[#2563eb]"
                                : "hover:bg-slate-50/80"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`text-xs font-bold truncate ${
                                    isHighlighted
                                      ? "text-[#2563eb]"
                                      : "text-slate-900 group-hover:text-[#2563eb]"
                                  }`}
                                >
                                  {item.name}
                                </span>
                                <span
                                  className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded border shrink-0 ${
                                    item.kind === "BRANCH"
                                      ? "bg-blue-50 text-[#2563eb] border-blue-200"
                                      : item.kind === "VENDOR"
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      : "bg-slate-100 text-slate-600 border-slate-200"
                                  }`}
                                >
                                  {item.kind === "BRANCH"
                                    ? "Branch"
                                    : item.kind === "VENDOR"
                                    ? "Vendor"
                                    : "Party"}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 font-medium mt-0.5 truncate">
                                {item.gstin && (
                                  <span className="font-mono text-slate-700 font-semibold">
                                    {item.gstin}
                                  </span>
                                )}
                                {item.phone && (
                                  <>
                                    {item.gstin && <span>•</span>}
                                    <span className="font-mono">{item.phone}</span>
                                  </>
                                )}
                                {(item.city || item.state) && (
                                  <>
                                    {(item.gstin || item.phone) && <span>•</span>}
                                    <span className="truncate">
                                      {[item.city, item.state].filter(Boolean).join(", ")}
                                    </span>
                                  </>
                                )}
                                {!item.gstin && !item.phone && !item.city && item.subtitle && (
                                  <span className="truncate">{item.subtitle}</span>
                                )}
                              </div>
                            </div>
                            {item.registrationId && (
                              <span className="text-[9.5px] font-mono font-bold text-slate-400 shrink-0">
                                {item.registrationId}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </>
                  ) : (
                    <div className="p-3 text-center text-xs text-slate-400 font-medium">
                      No matching branch or party for &quot;{buyerName.trim()}&quot;
                      <span className="block text-[10px] text-slate-400 font-normal mt-0.5">
                        Continue typing to bill as a new B2B party
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="sm:col-span-4">
              <label className="flex items-center justify-between text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                <span className="flex items-center gap-1.5">
                  <span>GST Number (GSTIN)</span>
                  {isSameGstinAsSeller && (
                    <span className="text-[8.5px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300 normal-case">
                      Same as billing store (use Stock Transfer?)
                    </span>
                  )}
                </span>
                {isBuyerGstinPresent && (
                  <span
                    className={`text-[9px] font-extrabold ${
                      isBuyerGstinValid ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {isBuyerGstinValid ? "✓ Valid" : "Check 15-char"}
                  </span>
                )}
              </label>
              <input
                type="text"
                maxLength={15}
                placeholder="Auto-fills if saved, or enter GSTIN"
                value={buyerGstin}
                onChange={(e) => handleBuyerGstinChange(e.target.value)}
                className={`w-full h-7.5 px-2.5 rounded border bg-white text-xs font-mono font-bold text-slate-900 placeholder:font-sans placeholder:font-medium placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] ${
                  isBuyerGstinPresent && !isBuyerGstinValid
                    ? "border-rose-400 bg-rose-50/30"
                    : "border-slate-300"
                }`}
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                Phone (Optional)
              </label>
              <div className="relative">
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="10-digit mobile"
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  className="w-full h-7.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                />
                <Phone className="h-3 w-3 text-slate-400 absolute left-2 top-2 pointer-events-none" />
              </div>
            </div>

            <div className="sm:col-span-5">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                Address
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Shop address / billing street"
                  value={buyerAddress}
                  onChange={(e) => setBuyerAddress(e.target.value)}
                  className="w-full h-7.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                />
                <MapPin className="h-3 w-3 text-slate-400 absolute left-2 top-2 pointer-events-none" />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                City
              </label>
              <input
                type="text"
                placeholder="City"
                value={buyerCity}
                onChange={(e) => setBuyerCity(e.target.value)}
                className="w-full h-7.5 px-2 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                State
              </label>
              <div className="relative">
                <select
                  value={buyerState}
                  onChange={(e) => setBuyerState(e.target.value)}
                  className="w-full h-7.5 pl-2 pr-6 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] appearance-none cursor-pointer"
                >
                  <option value="">Select State</option>
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-1.5 top-2 pointer-events-none" />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                PIN Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="110001"
                value={buyerPincode}
                onChange={(e) => setBuyerPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full h-7.5 px-2 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: PRODUCT SELECTION TABLE (EXACT NewInvoiceForm LAYOUT) */}
      <div className="bg-white border border-slate-300 rounded-lg shadow-2xs overflow-hidden">
        <div className="py-1.5 px-3 bg-slate-50 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
            <ShoppingCart className="h-4 w-4 text-[#2563eb]" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
              PRODUCT SELECTION (COST PRICE)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="GST Mode"
              value={taxRule}
              onChange={(e) => handleTaxRuleChange(e.target.value as BillToBillTaxRule)}
              className="px-2 py-0.5 rounded-md text-[10px] font-extrabold border bg-white text-slate-700 border-slate-300 hover:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 cursor-pointer"
              title="Remembered per store for future Bill-to-Bill invoices"
            >
              <option value="INCLUDE">GST: Included</option>
              <option value="EXCLUDE">GST: Excluded</option>
            </select>

            <button
              type="button"
              onClick={() => setManualInterState((prev) => !(prev !== null ? prev : Boolean(autoInterState)))}
              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border cursor-pointer transition-colors ${
                isInterState
                  ? "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
              }`}
              title="Click to toggle Intra-State (CGST+SGST) vs Inter-State (IGST)"
            >
              {isInterState ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)"}
            </button>

            <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold border bg-slate-100 text-slate-700 border-slate-300">
              {populatedRowIndices.length} Item{populatedRowIndices.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[1020px]">
            <thead className="text-[10px] font-black text-slate-700 uppercase tracking-wider border-b border-slate-300">
              <tr>
                <th className="px-2.5 py-2 w-[170px]">Product</th>
                <th className="px-2 py-2 w-[115px]">Category</th>
                <th className="px-2 py-2 min-w-[190px]">Description</th>
                <th className="px-1.5 py-2 w-[62px] text-center">Qty</th>
                <th className="px-2 py-2 w-[108px] text-right">Cost Rate ₹</th>
                <th className="px-1.5 py-2 w-[72px] text-right">Disc ₹</th>
                <th className="px-1.5 py-2 w-[62px] text-right">D%</th>
                <th className="px-1.5 py-2 w-[68px] text-right">CGST</th>
                <th className="px-1.5 py-2 w-[68px] text-right">SGST</th>
                <th className="px-1.5 py-2 w-[68px] text-right">IGST</th>
                <th className="px-2.5 py-2 w-[90px] text-right">Total</th>
                <th className="px-1.5 py-2 w-[36px]"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map((row, idx) => {
                const calc = computedRows[idx];
                const isPopulated =
                  Boolean(row.inventoryId) ||
                  row.description.trim().length > 0 ||
                  row.searchQuery.trim().length > 0;
                const needsCost = isPopulated && isMissingCostPrice(row.unitPrice);

                return (
                  <tr
                    key={row.rowKey}
                    className={
                      needsCost
                        ? "!bg-amber-50/80 hover:!bg-amber-100/70 transition-colors"
                        : "hover:bg-blue-50/40 transition-colors"
                    }
                  >
                    {/* PRODUCT / BARCODE */}
                    <td className="px-2 py-1.5 align-top">
                      <div className="relative">
                        <input
                          ref={(el) => {
                            productInputRefs.current[idx] = el;
                          }}
                          type="text"
                          placeholder="Code / barcode *"
                          value={row.searchQuery}
                          onChange={(e) => {
                            const val = e.target.value;
                            const matchesCurrent =
                              row.inventoryId &&
                              ((row.productCode || "").toLowerCase() === val.trim().toLowerCase() ||
                                (row.sku || "").toLowerCase() === val.trim().toLowerCase());
                            updateRow(idx, {
                              searchQuery: val,
                              inventoryId: matchesCurrent ? row.inventoryId : null,
                              availableStock: matchesCurrent ? row.availableStock : null,
                              retailMrp: matchesCurrent ? row.retailMrp : null,
                            });
                            runInventorySearch(idx, val);
                          }}
                          onFocus={() => {
                            if (row.suggestions.length > 0) setActiveDropdownRowIdx(idx);
                          }}
                          onBlur={() => {
                            setTimeout(() => {
                              setActiveDropdownRowIdx((cur) => (cur === idx ? null : cur));
                            }, 160);
                          }}
                          onKeyDown={(e) => handleProductKeyDown(e, idx)}
                          className="w-full h-7.5 px-2 rounded border border-slate-300 bg-white text-[11px] font-mono font-bold text-slate-900 placeholder:font-sans placeholder:font-medium placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                        />
                        {row.isSearching && (
                          <Loader2 className="h-3 w-3 text-[#2563eb] animate-spin absolute right-2 top-2" />
                        )}
                      </div>
                      {row.availableStock !== null && (
                        <span className="text-[9.5px] font-semibold text-slate-500 mt-0.5 block">
                          Stock: {row.availableStock}
                        </span>
                      )}
                    </td>

                    {/* CATEGORY */}
                    <td className="px-1.5 py-1.5 align-top">
                      <select
                        value={row.category}
                        onChange={(e) => {
                          const cat = e.target.value;
                          const usePairDefault = shouldDefaultToPairQuantity([cat], {
                            inventoryId: row.inventoryId,
                            productCode: row.productCode,
                            sku: row.sku,
                          });
                          const shouldBumpQtyToTwo =
                            usePairDefault && (row.quantity === "" || Number(row.quantity) === 1);
                          updateRow(idx, {
                            category: cat,
                            gstPercent: row.inventoryId ? row.gstPercent : defaultGstForCategory(cat),
                            ...(shouldBumpQtyToTwo ? { quantity: 2 } : {}),
                          });
                        }}
                        className="w-full h-7.5 px-1.5 rounded border border-slate-300 bg-white text-[11px] font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] cursor-pointer"
                      >
                        {CATEGORY_OPTIONS.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* DESCRIPTION */}
                    <td className="px-1.5 py-1.5 align-top">
                      <input
                        type="text"
                        placeholder="Name, brand, model..."
                        value={row.description}
                        onChange={(e) => updateRow(idx, { description: e.target.value })}
                        className="w-full h-7.5 px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                      />
                    </td>

                    {/* QTY */}
                    <td className="px-1 py-1.5 align-top">
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={row.quantity}
                        onChange={(e) =>
                          updateRow(idx, {
                            quantity: e.target.value === "" ? "" : Math.max(1, parseInt(e.target.value, 10) || 1),
                          })
                        }
                        className="w-full h-7.5 px-1.5 rounded border border-slate-300 bg-white text-[11px] font-bold text-slate-900 text-center focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                      />
                    </td>

                    {/* COST RATE */}
                    <td className="px-1.5 py-1.5 align-top">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="Cost ₹"
                        value={row.unitPrice}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const val = raw === "" ? "" : Math.max(0, parseFloat(raw) || 0);
                          updateRow(idx, {
                            unitPrice: val,
                            missingCostFlag: isMissingCostPrice(val),
                          });
                        }}
                        className={`w-full h-7.5 px-1.5 rounded border text-[11px] font-bold text-right focus:outline-none focus:ring-1 ${
                          needsCost
                            ? "border-amber-500 bg-white text-amber-900 focus:ring-amber-500"
                            : "border-slate-300 bg-white text-slate-900 focus:ring-[#2563eb]"
                        }`}
                      />
                      {needsCost ? (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-extrabold text-amber-700 mt-0.5">
                          <AlertTriangle className="h-2.5 w-2.5" /> Enter cost
                        </span>
                      ) : row.retailMrp !== null ? (
                        <span className="text-[9px] font-semibold text-slate-400 block text-right mt-0.5">
                          MRP ₹{row.retailMrp.toLocaleString("en-IN")}
                        </span>
                      ) : null}
                    </td>

                    {/* DISC ₹ */}
                    <td className="px-1 py-1.5 align-top">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0"
                        value={row.discountAmount}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateRow(idx, {
                            discountAmount: raw === "" ? "" : Math.max(0, parseFloat(raw) || 0),
                            discountPercent: "",
                          });
                        }}
                        className="w-full h-7.5 px-1.5 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-800 text-right focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                      />
                    </td>

                    {/* DISC % */}
                    <td className="px-1 py-1.5 align-top">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.1"
                        placeholder="0"
                        value={row.discountPercent}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateRow(idx, {
                            discountPercent: raw === "" ? "" : Math.min(100, Math.max(0, parseFloat(raw) || 0)),
                            discountAmount: "",
                          });
                        }}
                        className="w-full h-7.5 px-1.5 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-800 text-right focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
                      />
                    </td>

                    {/* CGST */}
                    <td className="px-1.5 py-1.5 align-top text-right font-mono text-[10.5px]">
                      <div className="font-bold text-slate-700">{calc.cgstAmount.toFixed(2)}</div>
                      <div className="text-[9px] text-slate-400">{calc.cgstPercent.toFixed(1)}%</div>
                    </td>

                    {/* SGST */}
                    <td className="px-1.5 py-1.5 align-top text-right font-mono text-[10.5px]">
                      <div className="font-bold text-slate-700">{calc.sgstAmount.toFixed(2)}</div>
                      <div className="text-[9px] text-slate-400">{calc.sgstPercent.toFixed(1)}%</div>
                    </td>

                    {/* IGST */}
                    <td className="px-1.5 py-1.5 align-top text-right font-mono text-[10.5px]">
                      <div className="font-bold text-slate-700">{calc.igstAmount.toFixed(2)}</div>
                      <div className="text-[9px] text-slate-400">{calc.igstPercent.toFixed(1)}%</div>
                    </td>

                    {/* LINE TOTAL */}
                    <td className="px-2 py-1.5 align-top text-right font-mono font-extrabold text-slate-900 text-[11px] pt-3">
                      {calc.lineTotal.toFixed(2)}
                    </td>

                    {/* DELETE */}
                    <td className="px-1 py-1.5 align-top pt-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(idx)}
                        tabIndex={-1}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Remove row"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* TABLE FOOTER ACTIONS */}
        <div className="px-3 py-2 bg-slate-50/70 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const nextIdx = rows.length;
                setRows((prev) => [...prev, createBlankRow()]);
                setTimeout(() => productInputRefs.current[nextIdx]?.focus(), 30);
              }}
              className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-blue-50 hover:border-[#2563eb] text-[11px] font-bold text-slate-700 hover:text-[#2563eb] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add another item</span>
            </button>
            {!allowCustomProductOrder && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                Inventory Only (Lenses Exempt)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              const targetIdx = rows.findIndex((r) => !r.inventoryId && !r.description.trim());
              const focusIdx = targetIdx === -1 ? rows.length - 1 : targetIdx;
              productInputRefs.current[focusIdx]?.focus();
            }}
            className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:border-[#2563eb] text-[11px] font-bold text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Barcode className="h-3.5 w-3.5 text-[#2563eb]" />
            <span>Click here &amp; scan barcode...</span>
          </button>
        </div>
      </div>

      {/* SECTION 3: PAYMENT & SUMMARY (MATCHING NewInvoiceForm) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        <div className="lg:col-span-8 bg-white border border-slate-300 rounded-lg shadow-2xs p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* PAYMENT METHOD */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider mr-1">
                1. Method:
              </span>
              {(
                [
                  { id: "BANK_TRANSFER", label: "Bank", icon: Landmark },
                  { id: "CASH", label: "Cash", icon: Wallet },
                  { id: "UPI", label: "UPI", icon: Smartphone },
                  { id: "CARD", label: "Card", icon: CreditCard },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMethod(id)}
                  className={`h-7.5 px-2.5 rounded-md border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    paymentMethod === id
                      ? "bg-blue-50 border-[#2563eb] text-[#2563eb]"
                      : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* PAYMENT MODE */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider mr-1">
                2. Mode:
              </span>
              {(["FULL", "PARTIAL", "PENDING"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setPaymentType(m);
                    if (m !== "PARTIAL") setAmountPaidOverride("");
                  }}
                  className={`h-7.5 px-2.5 rounded-md border text-[11px] font-bold cursor-pointer transition-colors ${
                    paymentType === m
                      ? "bg-[#2563eb] border-[#2563eb] text-white"
                      : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {m === "FULL" ? "Full Payment" : m === "PARTIAL" ? "Partial" : "Credit / Pending"}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                Amount Paid (₹)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                disabled={paymentType !== "PARTIAL"}
                value={paymentType === "PARTIAL" ? amountPaidOverride : finalAmountPaid.toFixed(2)}
                onChange={(e) => setAmountPaidOverride(e.target.value)}
                className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white text-xs font-extrabold text-slate-900 disabled:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
              />
            </div>

            <div>
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                Balance Due (₹)
              </label>
              <div className="w-full h-8 px-2.5 rounded border border-slate-300 bg-slate-50 flex items-center text-xs font-extrabold text-slate-800">
                ₹{finalBalanceDue.toFixed(2)}
              </div>
            </div>

            <div>
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                Prepared By (Staff)
              </label>
              <input
                type="text"
                placeholder="Staff name"
                value={soldBy}
                onChange={(e) => setSoldBy(e.target.value)}
                className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
              Invoice Notes &amp; Remarks
            </label>
            <textarea
              rows={1}
              data-enter-advance="true"
              placeholder="e.g. Inter-branch B2B stock billing (Enter → Create Invoice, Shift+Enter → New line)"
              value={invoiceNotes}
              onChange={(e) => setInvoiceNotes(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                if (e.shiftKey && !e.ctrlKey && !e.metaKey) return;
                const btn = submitButtonRef.current;
                if (btn && !btn.disabled) {
                  e.preventDefault();
                  e.stopPropagation();
                  btn.focus();
                  btn.scrollIntoView({ block: "nearest", behavior: "smooth" });
                }
              }}
              className="w-full p-2 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] resize-none min-h-[34px] focus:min-h-[48px]"
            />
          </div>
        </div>

        {/* SUMMARY CARD */}
        <div className="lg:col-span-4 bg-white border border-slate-300 rounded-lg shadow-2xs p-3 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center gap-2 pb-2 border-b border-slate-200">
              <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
              <ReceiptText className="h-3.5 w-3.5 text-[#2563eb]" />
              <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                LINE ITEMS SUMMARY
              </h3>
            </div>

            <div className="py-2.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600 font-semibold">
                <span>Subtotal (Cost Basis)</span>
                <span className="font-bold text-slate-900">₹{totals.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600 font-semibold">
                <span className="flex items-center gap-1.5">
                  Total GST Taxes
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {taxRule === "INCLUDE" ? "Included" : "Excluded"}
                  </span>
                </span>
                <span className="font-bold text-slate-900">₹{totals.totalTax.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600 font-semibold">
                <span>Discount</span>
                <span className="font-bold text-emerald-600">-₹{totals.totalDiscount.toFixed(2)}</span>
              </div>
              {totals.roundOff > 0 && (
                <div className="flex justify-between text-slate-600 font-semibold">
                  <span>Round Off (Nearest ↑)</span>
                  <span className="font-bold text-slate-900">+₹{totals.roundOff.toFixed(2)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-300 flex justify-between items-baseline">
                <span className="text-[11px] font-black uppercase text-slate-800 tracking-wider">
                  Grand Total
                </span>
                <span className="text-xl font-black text-[#2563eb] tracking-tight">
                  ₹{totals.grandTotal.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            {hasMissingCostRow && (
              <div className="text-[10.5px] font-bold text-amber-800 bg-amber-50 border border-amber-300 rounded-md px-2.5 py-1.5 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Enter Cost Price on amber-highlighted row(s) before submitting.</span>
              </div>
            )}
            <Button
              ref={submitButtonRef}
              type="submit"
              disabled={isSubmitting || hasMissingCostRow}
              data-enter-submit="true"
              className="w-full h-9.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-bold rounded-lg shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Creating Invoice...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Create Bill-to-Bill Invoice</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* PORTAL AUTOCOMPLETE DROPDOWN */}
      {typeof document !== "undefined" &&
        activeDropdownRowIdx !== null &&
        dropdownCoords &&
        activeSuggestions.length > 0 &&
        createPortal(
          <div
            style={{
              position: "absolute",
              top: dropdownCoords.top,
              left: dropdownCoords.left,
              width: dropdownCoords.width,
              zIndex: 9999,
            }}
            className="bg-white border border-slate-300 rounded-xl shadow-2xl max-h-64 overflow-y-auto divide-y divide-slate-100"
          >
            {activeSuggestions.map((hit, i) => {
              const noCost = isMissingCostPrice(hit.costPrice);
              return (
                <button
                  key={hit.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyInventoryItemToRow(activeDropdownRowIdx, hit);
                  }}
                  onMouseEnter={() => setHighlightedIdx(i)}
                  className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer ${
                    highlightedIdx === i ? "bg-blue-50" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-[#2563eb] text-[11px]">
                        {hit.productCode || hit.sku || "NO-CODE"}
                      </span>
                      <span className="font-semibold text-slate-900 truncate">
                        {hit.productName || hit.name}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
                      <span>
                        {hit.brand ? `${hit.brand} • ` : ""}
                        {hit.category || "FRAME"} • Stock: {hit.quantity}
                      </span>
                      {hit.quantity <= 0 && (
                        <span className="px-1 py-0.2 rounded text-[8.5px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
                          Out of Stock
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {noCost ? (
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300">
                        No Cost
                      </span>
                    ) : (
                      <span className="font-mono font-extrabold text-slate-900 text-[11px] block">
                        Cost ₹{Number(hit.costPrice).toLocaleString("en-IN")}
                      </span>
                    )}
                    {hit.price !== null && hit.price !== undefined && (
                      <span className="text-[9.5px] text-slate-400">
                        MRP ₹{Number(hit.price).toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </form>
  );
}
