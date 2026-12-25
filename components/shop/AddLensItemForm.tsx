"use client";

import { useTransition, useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { 
  ArrowLeft, 
  Package, 
  DollarSign, 
  Sliders, 
  Image as ImageIcon, 
  Lock, 
  Loader2, 
  Info,
  Calendar,
  AlertCircle,
  Check
} from "lucide-react";
import { lensItemSchema } from "@/utils/validators";
import { createLensItemAction } from "@/actions/inventory.actions";
import { offlineDB } from "@/lib/offline/db";
import { enqueueOfflineMutation } from "@/lib/offline/mutation-queue";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ImageUpload } from "@/components/ui/image-upload";
import { LensPowerMatrix } from "@/components/shop/LensPowerMatrix";
import { CategoryItem } from "@/services/category.service";
import { InventoryAddCategoryTabs } from "@/components/shop/InventoryAddCategoryTabs";
import { handleEnterKeyNavigation } from "@/utils/form-navigation";
import {
  LENS_ADD_POWERS,
  isToricCylinder,
  formatDiopter,
  clampAxis,
  formatLensPowerSummary,
  getLensPowerBadge,
} from "@/utils/lens-power";

interface AddLensItemFormProps {
  shopId: string;
  categoryDefaults?: CategoryItem | null;
  categories?: CategoryItem[];
}

export function AddLensItemForm({ shopId, categoryDefaults, categories }: AddLensItemFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const initialCgst = categoryDefaults?.cgstPercent !== undefined ? parseFloat(categoryDefaults.cgstPercent) : 6;
  const initialSgst = categoryDefaults?.sgstPercent !== undefined ? parseFloat(categoryDefaults.sgstPercent) : 6;
  const initialIgst = categoryDefaults?.igstPercent !== undefined ? parseFloat(categoryDefaults.igstPercent) : 12;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(lensItemSchema),
    defaultValues: {
      productCode: "",
      productName: "",
      name: "",
      brand: "",
      costPrice: 0,
      price: 0,
      hsnCode: categoryDefaults?.hsnCode || "90015000",
      cgstPercent: initialCgst,
      sgstPercent: initialSgst,
      igstPercent: initialIgst,
      vendorName: "",
      rackLocation: "",
      purchaseInvoiceNo: "",
      inwardDate: "",
      quantity: 0,
      minQuantity: 5,
      requiresExpiryTracking: false,
      batchNumber: "",
      expiryDate: "",
      imageUrl: "",
      design: "Single Vision",
      refractiveIndex: "1.56",
      material: "CR-39",
      blankDiameter: 70,
      stockPower: "",
      sphere: "",
      cylinder: "",
      axis: "",
      addPower: "N/A",
      isUncoated: false,
      isAntiReflective: false,
      isBlueControl: false,
      isTinted: false,
      isPolarized: false,
      isHardCoat: false,
      isPhotochromic: false,
    },
  });

  const [isCheckingCode, setIsCheckingCode] = useState(false);
  const [isCodeDuplicate, setIsCodeDuplicate] = useState(false);

  // Watch fields for interactive live SKU preview and validation
  const productCode = watch("productCode");
  const brand = watch("brand");
  const requiresExpiry = watch("requiresExpiryTracking");
  const imageUrl = watch("imageUrl");

  // Real-time debounced uniqueness check for productCode
  useEffect(() => {
    if (!productCode || productCode.trim().length === 0) {
      setIsCodeDuplicate(false);
      setIsCheckingCode(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setIsCheckingCode(true);
        const res = await fetch(`/api/inventory/check-code?code=${encodeURIComponent(productCode.trim())}`);
        if (res.ok) {
          const result = await res.json();
          setIsCodeDuplicate(Boolean(result.exists));
        }
      } catch (err) {
        console.error("Duplicate check error:", err);
      } finally {
        setIsCheckingCode(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [productCode]);

  // Compute live SKU preview code
  const getSkuPreview = () => {
    if (productCode && productCode.trim().length > 0) {
      return productCode.trim().toUpperCase();
    }
    const b = (brand || "GEN")
      .replace(/[^A-Za-z]/g, "")
      .substring(0, 3)
      .toUpperCase()
      .padEnd(3, "X");
    return `LNS-${b}000000-000-###`;
  };

  const onSubmit = async (data: any) => {
    if (isCodeDuplicate) {
      toast.error("Code already exists. Please choose a unique product code.");
      return;
    }

    startTransition(async () => {
      const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
      const activeShopId =
        shopId ||
        (typeof window !== "undefined"
          ? localStorage.getItem("om_active_shop_id") || "active_shop"
          : "active_shop");

      const saveLocally = async () => {
        const b = (data.brand || "GEN")
          .replace(/[^A-Za-z]/g, "")
          .substring(0, 3)
          .toUpperCase()
          .padEnd(3, "X");
        const generatedSku = data.productCode || `LNS-${b}000000-${Math.floor(100 + Math.random() * 900)}`;
        const offlineItemId = `off-inv-${Date.now()}-${Math.random()
          .toString(36)
          .substring(2, 6)}`;

        const offlineRecord = {
          id: offlineItemId,
          shopId: activeShopId,
          organizationId: "offline_org",
          name: data.productName || data.name || data.productCode,
          productName: data.productName,
          productCode: data.productCode,
          category: "LENS",
          brand: data.brand || null,
          model: null,
          sku: generatedSku,
          price: (data.price || 0).toFixed(2),
          quantity: data.quantity || 0,
          isActive: true,
          cgstPercent: (data.cgstPercent || 6).toString(),
          sgstPercent: (data.sgstPercent || 6).toString(),
          igstPercent: (data.igstPercent || 12).toString(),
          updatedAt: new Date().toISOString(),
        };

        await offlineDB.cached_inventory.put(offlineRecord);
        await enqueueOfflineMutation(activeShopId, "INVENTORY_CREATE", {
          category: "LENS",
          ...data,
          sku: generatedSku,
          offlineItemId,
        });

        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("offline-databank-updated", {
              detail: { shopId: activeShopId, timestamp: new Date().toISOString() },
            })
          );
        }

        toast.success("Lens item saved locally (will sync automatically when online).");
        router.push("/shop/inventory");
      };

      if (isOffline) {
        try {
          await saveLocally();
        } catch (err: any) {
          console.error("Local save error:", err);
          toast.error("Failed to save lens locally.");
        }
        return;
      }

      try {
        const result = await createLensItemAction(undefined, data);
        if (result?.success) {
          toast.success(result.message || "Lens item saved successfully.");
          router.push("/shop/inventory");
        } else {
          toast.error(result?.message || "Failed to save lens item.");
        }
      } catch (err: any) {
        try {
          await saveLocally();
        } catch {
          console.error("Save error:", err);
          toast.error("An unexpected error occurred while saving.");
        }
      }
    });
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      onKeyDown={(e) => handleEnterKeyNavigation(e)}
      className="space-y-6"
    >
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => router.push("/shop/inventory")}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-600 transition-colors uppercase tracking-wider"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Inventory
          </button>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Inventory Management
            </h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
              LENSES INGESTION
            </span>
          </div>
          <p className="text-sm text-slate-500">
            Cataloging clinical and retail assets with premium precision.
          </p>
        </div>
      </div>

      {/* Category Tabs */}
      {categories && categories.length > 0 ? (
        <InventoryAddCategoryTabs
          categories={categories}
          activeCategoryCode="LENS"
        />
      ) : (
        <div className="flex flex-wrap gap-2 p-1.5 bg-slate-100/80 rounded-xl border border-slate-200/60 max-w-fit">
          <button
            type="button"
            onClick={() => router.push("/shop/inventory/add?category=frame")}
            className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-650 hover:bg-slate-200/60 bg-transparent rounded-lg flex items-center transition-all"
          >
            Frames
          </button>
          <button
            type="button"
            onClick={() => router.push("/shop/inventory/add?category=lens")}
            className="px-4 py-2 text-xs font-bold uppercase tracking-wider bg-indigo-600 text-white rounded-lg shadow-sm"
          >
            Lenses
          </button>
          <button
            type="button"
            onClick={() => router.push("/shop/inventory/add?category=contact_lens")}
            className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-650 hover:bg-slate-200/60 bg-transparent rounded-lg flex items-center transition-all"
          >
            Contact Lenses
          </button>
          <button
            type="button"
            onClick={() => router.push("/shop/inventory/add?category=accessory")}
            className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-650 hover:bg-slate-200/60 bg-transparent rounded-lg flex items-center transition-all"
          >
            Accessories
          </button>
          <button
            type="button"
            onClick={() => router.push("/shop/inventory/add?category=sunglasses")}
            className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-650 hover:bg-slate-200/60 bg-transparent rounded-lg flex items-center transition-all"
          >
            Sunglasses
          </button>
        </div>
      )}

      {/* Layout Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Side Fields: 8 columns */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Card: Basic Information */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                <Info className="h-4 w-4" />
              </div>
              <h2 className="text-xs font-bold uppercase tracking-widest text-slate-900">
                Basic Information
              </h2>
            </div>
            
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Product Code <span className="text-rose-500">*</span>
                    </label>
                    {isCheckingCode && (
                      <span className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" /> Checking...
                      </span>
                    )}
                    {!isCheckingCode && productCode && productCode.trim().length > 0 && !isCodeDuplicate && (
                      <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                        <Check className="h-3 w-3" /> Available
                      </span>
                    )}
                  </div>
                  <Input
                    type="text"
                    className={`h-11 border-slate-200 bg-white font-mono font-semibold ${
                      isCodeDuplicate ? "border-rose-500 focus-visible:ring-rose-200" : ""
                    }`}
                    {...register("productCode")}
                  />
                  {isCodeDuplicate && (
                    <p className="text-xs text-rose-500 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
                      Code already exists
                    </p>
                  )}
                  {errors.productCode && !isCodeDuplicate && (
                    <p className="text-xs text-rose-500 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="h-3 w-3" />
                      {errors.productCode.message as string}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Product Name <span className="text-rose-500">*</span>
                  </label>
                  <Input
                    type="text"
                    className="h-11 border-slate-200 bg-white"
                    {...register("productName")}
                  />
                  {errors.productName && (
                    <p className="text-xs text-rose-500 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="h-3 w-3" />
                      {errors.productName.message as string}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    SKU Identification (Auto)
                  </label>
                  <Input
                    type="text"
                    disabled
                    value={getSkuPreview()}
                    className="h-11 bg-slate-50 border-dashed border-slate-300 text-indigo-600 font-mono font-bold"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Auto-generated using category, brand and serial number.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Brand
                  </label>
                  <Input
                    type="text"
                    className="h-11 border-slate-200"
                    {...register("brand")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Design
                  </label>
                  <select
                    className="w-full h-11 px-3 border border-slate-200 rounded-lg text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-sm font-semibold"
                    {...register("design")}
                  >
                    <option value="Single Vision">Single Vision</option>
                    <option value="Bifocal">Bifocal</option>
                    <option value="Progressive">Progressive</option>
                    <option value="Executive">Executive</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Refractive Index
                  </label>
                  <select
                    className="w-full h-11 px-3 border border-slate-200 rounded-lg text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-sm font-semibold"
                    {...register("refractiveIndex")}
                  >
                    <option value="1.50">1.50</option>
                    <option value="1.56">1.56</option>
                    <option value="1.60">1.60</option>
                    <option value="1.67">1.67</option>
                    <option value="1.74">1.74</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Optical Material
                  </label>
                  <select
                    className="w-full h-11 px-3 border border-slate-200 rounded-lg text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-sm font-semibold"
                    {...register("material")}
                  >
                    <option value="CR-39">CR-39</option>
                    <option value="Polycarbonate">Polycarbonate</option>
                    <option value="Trivex">Trivex</option>
                    <option value="High-Index Plastic">High-Index Plastic</option>
                    <option value="Glass">Glass</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Blank Diameter (mm)
                  </label>
                  <Input
                    type="number"
                    className="h-11 border-slate-200 font-semibold"
                    {...register("blankDiameter")}
                  />
                  {errors.blankDiameter && (
                    <p className="text-xs text-rose-500 font-semibold mt-1">
                      {errors.blankDiameter.message as string}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Stock Power Range / Summary
                  </label>
                  <Input
                    type="text"
                    className="h-11 border-slate-200 font-semibold text-slate-800"
                    {...register("stockPower")}
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Auto-calibrated as you enter lens quantities in the power matrix below.
                  </p>
                </div>
              </div>

              {/* Structured Lens Optical Power (SPH / CYL / AXIS / ADD) */}
              {(() => {
                const curSph = watch("sphere") || "";
                const curCyl = watch("cylinder") || "";
                const curAxis = watch("axis") || "";
                const curAdd = watch("addPower") || "N/A";
                const lensBadge = getLensPowerBadge({
                  sphere: curSph,
                  cylinder: curCyl,
                  axis: curAxis,
                  addPower: curAdd,
                });
                const lensCylActive = isToricCylinder(curCyl);
                const syncPower = (s: string, c: string, ax: string, ad: string) => {
                  const summary = formatLensPowerSummary({
                    sphere: s,
                    cylinder: c,
                    axis: ax,
                    addPower: ad,
                  });
                  if (summary) setValue("stockPower", summary);
                };
                return (
                  <div
                    className={`rounded-xl border p-3.5 transition-colors ${
                      lensBadge.isHighlighted
                        ? "bg-blue-50/60 border-blue-200"
                        : "bg-slate-50/70 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                        Lens Power (Spherical / Toric / Progressive)
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                          lensBadge.isHighlighted
                            ? "bg-blue-50 text-[#2563eb] border-blue-200"
                            : "bg-white text-slate-500 border-slate-200"
                        }`}
                      >
                        {lensBadge.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                          Power (SPH)
                        </label>
                        <Input
                          type="text"
                          inputMode="decimal"
                          placeholder="-2.00"
                          className="h-10 bg-white border-slate-200 text-xs font-mono font-bold"
                          value={curSph}
                          onChange={(e) => {
                            setValue("sphere", e.target.value);
                            syncPower(e.target.value, curCyl, curAxis, curAdd);
                          }}
                          onBlur={(e) => {
                            const f = formatDiopter(e.target.value);
                            if (f !== "") {
                              setValue("sphere", f);
                              syncPower(f, curCyl, curAxis, curAdd);
                            }
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                          CYL <span className="text-[9px] font-semibold text-slate-400 normal-case">(Toric)</span>
                        </label>
                        <Input
                          type="text"
                          inputMode="decimal"
                          placeholder="-0.75"
                          className="h-10 bg-white border-slate-200 text-xs font-mono font-bold"
                          value={curCyl}
                          onChange={(e) => {
                            setValue("cylinder", e.target.value);
                            syncPower(curSph, e.target.value, curAxis, curAdd);
                          }}
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              setValue("cylinder", "");
                              setValue("axis", "");
                              syncPower(curSph, "", "", curAdd);
                              return;
                            }
                            const f = formatDiopter(raw);
                            setValue("cylinder", f);
                            const nextAx = isToricCylinder(f) ? curAxis : "";
                            if (!isToricCylinder(f)) setValue("axis", "");
                            syncPower(curSph, f, nextAx, curAdd);
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                          Axis <span className="text-[9px] font-semibold text-slate-400 normal-case">(1–180°)</span>
                        </label>
                        <Input
                          type="text"
                          inputMode="numeric"
                          placeholder={lensCylActive ? "180" : "—"}
                          maxLength={3}
                          className={`h-10 bg-white text-xs font-mono font-bold ${
                            lensCylActive ? "border-blue-300" : "border-slate-200"
                          }`}
                          value={curAxis}
                          onChange={(e) => {
                            const digits = e.target.value.replace(/\D/g, "");
                            setValue("axis", digits);
                            syncPower(curSph, curCyl, digits, curAdd);
                          }}
                          onBlur={() => {
                            if (!curAxis.trim()) return;
                            const c = clampAxis(curAxis);
                            setValue("axis", c);
                            syncPower(curSph, curCyl, c, curAdd);
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                          ADD <span className="text-[9px] font-semibold text-slate-400 normal-case">(Bifocal / Prog.)</span>
                        </label>
                        <select
                          value={LENS_ADD_POWERS.includes(curAdd as (typeof LENS_ADD_POWERS)[number]) ? curAdd : "N/A"}
                          onChange={(e) => {
                            setValue("addPower", e.target.value);
                            syncPower(curSph, curCyl, curAxis, e.target.value);
                          }}
                          className="w-full h-10 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          {LENS_ADD_POWERS.map((step) => (
                            <option key={step} value={step}>
                              {step}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Lens Power SPH / CYL Matrix Chart */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-800">
                      Lens Power Sphere &amp; Cylinder Stock Matrix
                    </label>
                    <p className="text-[11px] text-slate-400 font-medium">
                      Select plus/minus sphere chart mode and enter lens unit counts across SPH and CYL powers.
                    </p>
                  </div>
                </div>

                <LensPowerMatrix
                  onMatrixChange={({ totalQuantity, powerSummary }) => {
                    if (totalQuantity > 0) {
                      setValue("quantity", totalQuantity);
                      if (powerSummary) {
                        setValue("stockPower", powerSummary);
                      }
                    }
                  }}
                />
              </div>

              {/* Coatings & Enhancements */}
              <div className="pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">
                  Coatings & Enhancements
                </label>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {[
                    { name: "isUncoated", label: "Uncoated" },
                    { name: "isAntiReflective", label: "Anti-Reflective" },
                    { name: "isBlueControl", label: "Blue Control" },
                    { name: "isTinted", label: "Tinted" },
                    { name: "isPolarized", label: "Polarized" },
                    { name: "isHardCoat", label: "Hard Coat" },
                    { name: "isPhotochromic", label: "Photochromic" },
                  ].map((item) => (
                    <label
                      key={item.name}
                      className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 hover:border-indigo-500/50 hover:bg-slate-50/50 cursor-pointer select-none transition-all"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/25 cursor-pointer"
                        {...register(item.name as any)}
                      />
                      <span className="text-xs font-semibold text-slate-700">
                        {item.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

            </div>
          </div>

          {/* Card: Financial Calibration */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                <DollarSign className="h-4 w-4" />
              </div>
              <h2 className="text-xs font-bold uppercase tracking-widest text-slate-900">
                Financial Calibration
              </h2>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Acquisition Cost (₹)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-3 text-slate-400 text-sm font-semibold">₹</span>
                    <Input
                      type="number"
                      step="0.01"
                      className="h-11 pl-7 border-slate-200 font-semibold"
                      {...register("costPrice")}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Selling Retail Price (₹) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-3 text-slate-400 text-sm font-semibold">₹</span>
                    <Input
                      type="number"
                      step="0.01"
                      className="h-11 pl-7 border-slate-200 font-semibold"
                      {...register("price")}
                    />
                  </div>
                  {errors.price && (
                    <p className="text-xs text-rose-500 font-semibold mt-1 flex items-center gap-1">
                      <AlertCircle className="h-3 w-3" />
                      {errors.price.message as string}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="col-span-2 md:col-span-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    HSN/SAC Code
                  </label>
                  <Input
                    type="text"
                    className="h-11 border-slate-200"
                    {...register("hsnCode")}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    CGST (%)
                  </label>
                  <Input
                    type="number"
                    step="0.1"
                    className="h-11 border-slate-200"
                    {...register("cgstPercent")}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    SGST (%)
                  </label>
                  <Input
                    type="number"
                    step="0.1"
                    className="h-11 border-slate-200"
                    {...register("sgstPercent")}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-blue-700 mb-1.5">
                    IGST (%) <span className="text-[9px] text-blue-500 font-normal">(Auto Split)</span>
                  </label>
                  <Input
                    type="number"
                    step="0.1"
                    className="h-11 border-blue-300 bg-blue-50/20 text-blue-700 font-bold"
                    {...register("igstPercent", {
                      onChange: (e) => {
                        const num = parseFloat(e.target.value);
                        if (!isNaN(num)) {
                          const half = Number((num / 2).toFixed(2));
                          setValue("cgstPercent", half);
                          setValue("sgstPercent", half);
                        }
                      },
                    })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Vendor Name
                  </label>
                  <Input
                    type="text"
                    className="h-11 border-slate-200"
                    {...register("vendorName")}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Physical Rack/Bin Location
                  </label>
                  <Input
                    type="text"
                    className="h-11 border-slate-200"
                    {...register("rackLocation")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Purchase Invoice No.
                  </label>
                  <Input
                    type="text"
                    className="h-11 border-slate-200"
                    {...register("purchaseInvoiceNo")}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    Purchase Date
                  </label>
                  <Input
                    type="date"
                    className="h-11 border-slate-200"
                    {...register("inwardDate")}
                  />
                </div>
              </div>

            </div>
          </div>
        </div>

        {/* Right Side Columns: 4 columns */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* Card: Product Asset */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <ImageIcon className="h-4 w-4 text-indigo-600" />
              <h2 className="text-xs font-bold uppercase tracking-widest text-slate-900">
                Asset Upload
              </h2>
            </div>
            
            <ImageUpload
              shopId={shopId}
              value={imageUrl}
              onChange={(url) => setValue("imageUrl", url)}
            />
          </div>

          {/* Card: Inventory Control */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                <Sliders className="h-4 w-4" />
              </div>
              <h2 className="text-xs font-bold uppercase tracking-widest text-slate-900">
                Inventory Control
              </h2>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Initial Stock Count
                  </label>
                  <Input
                    type="number"
                    className="h-11 border-slate-200"
                    {...register("quantity")}
                  />
                  {errors.quantity && (
                    <p className="text-xs text-rose-500 font-semibold mt-1">
                      {errors.quantity.message as string}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Min Alert Level
                  </label>
                  <Input
                    type="number"
                    className="h-11 border-slate-200"
                    {...register("minQuantity")}
                  />
                  {errors.minQuantity && (
                    <p className="text-xs text-rose-500 font-semibold mt-1">
                      {errors.minQuantity.message as string}
                    </p>
                  )}
                </div>
              </div>

              {/* Requires Expiry Tracking Toggle */}
              <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="space-y-0.5">
                  <span className="block text-xs font-bold text-slate-800 uppercase tracking-wide">
                    Requires Expiry Tracking
                  </span>
                  <span className="block text-[10px] text-slate-400 leading-none">
                    For special therapeutic lenses
                  </span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    {...register("requiresExpiryTracking")}
                  />
                  <div className="w-10 h-6 bg-slate-200 rounded-full peer peer-focus:ring-2 peer-focus:ring-indigo-500/25 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              {/* Batch Number */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Batch/Lot Number
                </label>
                <Input
                  type="text"
                  disabled={!requiresExpiry}
                  className={`h-11 ${!requiresExpiry ? "bg-slate-50 border-dashed text-slate-400" : "border-slate-200"}`}
                  {...register("batchNumber")}
                />
              </div>

              {/* Expiry Date */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  Expiry Date
                </label>
                <Input
                  type="date"
                  disabled={!requiresExpiry}
                  className={`h-11 ${!requiresExpiry ? "bg-slate-50 border-dashed text-slate-450" : "border-slate-200"}`}
                  {...register("expiryDate")}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Button Actions */}
      <div className="flex justify-end items-center gap-4 pt-6 border-t border-slate-250">
        <button
          type="button"
          onClick={() => router.push("/shop/inventory")}
          className="text-xs font-bold uppercase tracking-wider text-slate-650 hover:text-slate-900 transition-colors"
        >
          Cancel Action
        </button>
        <Button
          type="submit"
          disabled={isPending}
          className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold h-11 px-6 rounded-xl flex items-center gap-1.5"
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving Record...
            </>
          ) : (
            <>
              <Package className="h-4 w-4" />
              Save Item Record
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
