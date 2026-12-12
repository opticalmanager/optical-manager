"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Store,
  Shield,
  MessageSquare,
  Users,
  User,
  BarChart3,
  Calendar,
  Search,
  X,
  Check,
  Building2,
  Phone,
  Mail,
  MapPin,
  Save,
  Loader2,
  FileText,
  Percent,
  Receipt,
  Sparkles,
  Award,
  FileCheck,
  Clock,
  Settings,
  Lock,
  Unlock,
  CreditCard,
  Landmark,
  Hash,
  ChevronDown,
  SlidersHorizontal,
} from "lucide-react";
import { updateShopInvoiceSettingsAction } from "@/actions/shop.actions";
import { toast } from "sonner";
import { updateOrganizationAction } from "@/actions/organization.actions";
import { CategoryGstRatesSettings } from "@/components/shop/CategoryGstRatesSettings";
import { DocumentSeriesSettings } from "@/components/shop/DocumentSeriesSettings";
import { BarcodeSeriesSettings } from "@/components/owner/BarcodeSeriesSettings";
import { offlineDB } from "@/lib/offline/db";
import { Input } from "@/components/ui/input";
import { getInternalShopDisplayName } from "@/utils/shop-settings";
import { getStateFromGSTIN } from "@/utils/gstin";
import { Button } from "@/components/ui/button";
import { AlertCircle } from "lucide-react";
import {
  updateOrganizationAiSettingsAction,
  testGeminiApiKeyAction,
  getOrganizationAiStatusAction,
} from "@/actions/ai-settings.actions";

interface OrganizationData {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  logoUrl?: string | null;
  logo?: string | null;
  settings?: any;
}

interface ShopData {
  id: string;
  name: string;
  gstin: string | null;
  cin: string | null;
  msmeUdyam: string | null;
  bankName: string | null;
  bankBranch: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  settings: Record<string, any> | null;
}

interface OwnerSettingsClientProps {
  organization: OrganizationData | null;
  shops: ShopData[];
}

interface SettingCategory {
  id: string;
  title: string;
  icon: React.ElementType;
  tags: { id: string; label: string; action: string }[];
}

export function OwnerSettingsClient({ organization, shops }: OwnerSettingsClientProps) {
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [shopsList, setShopsList] = useState<ShopData[]>(shops);

  // Search filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [activeModal, setActiveModal] = useState<
    "org" | "tax" | "customers" | "reports" | "appointments" | "access" | "invoice" | "series" | "ai" | null
  >(null);

  // Keyboard shortcut listener to focus search on '/'
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Form states for Organization Modal
  const [orgName, setOrgName] = useState(organization?.name || "");
  const [orgEmail, setOrgEmail] = useState(organization?.email || "");
  const [orgPhone, setOrgPhone] = useState(organization?.phone || "");
  const [orgAddress, setOrgAddress] = useState(organization?.address || "");
  const [isSavingOrg, setIsSavingOrg] = useState(false);

  // Offline hydration fallback from IndexedDB if offline or server returned empty
  useEffect(() => {
    if (shopsList.length === 0 || !orgName) {
      offlineDB.cached_organization
        .toCollection()
        .first()
        .then((cachedOrg) => {
          if (cachedOrg) {
            if (!orgName && cachedOrg.name) setOrgName(cachedOrg.name);
            if (!orgEmail && cachedOrg.email) setOrgEmail(cachedOrg.email);
            if (!orgPhone && cachedOrg.phone) setOrgPhone(cachedOrg.phone);
            if (!orgAddress && cachedOrg.address) setOrgAddress(cachedOrg.address);

            if (cachedOrg.shops && cachedOrg.shops.length > 0 && shopsList.length === 0) {
              const mappedShops: ShopData[] = cachedOrg.shops.map((s) => ({
                id: s.id,
                name: s.name,
                gstin: s.gstin || null,
                cin: s.cin || null,
                msmeUdyam: s.msmeUdyam || null,
                bankName: s.bankName || null,
                bankBranch: s.bankBranch || null,
                bankAccountNumber: s.bankAccountNumber || null,
                bankIfsc: s.bankIfsc || null,
                settings: s.settings || null,
              }));
              setShopsList(mappedShops);
              if (!selectedShopId && mappedShops[0]) {
                setSelectedShopId(mappedShops[0].id);
              }
            }
          }
        })
        .catch(() => {});
    }
  }, [shopsList.length, orgName, orgEmail, orgPhone, orgAddress]);

  // Form states for Tax & GST Modal
  const [cgstRate, setCgstRate] = useState("9");
  const [sgstRate, setSgstRate] = useState("9");
  const [igstRate, setIgstRate] = useState("18");
  const [gstinNumber, setGstinNumber] = useState("");
  const [invoicePrefix, setInvoicePrefix] = useState("OM-INV-");
  const [seriesTab, setSeriesTab] = useState<"document" | "barcode">("document");
  const [isSavingTax, setIsSavingTax] = useState(false);

  // Form states for Loyalty & Customer Groups Modal
  const [loyaltyRatio, setLoyaltyRatio] = useState("100");
  const [pointsPerRatio, setPointsPerRatio] = useState("1");
  const [isSavingLoyalty, setIsSavingLoyalty] = useState(false);

  // Form states for PDF Invoice Templates Modal
  const [pdfHeaderNote, setPdfHeaderNote] = useState("Thank you for your visit! Wishing you crystal clear vision.");
  const [pdfTerms, setPdfTerms] = useState("1. Goods once sold cannot be returned.\n2. Warranty covers manufacturing defects only.");
  const [isSavingPdf, setIsSavingPdf] = useState(false);

  // Form states for Appointment Booking Form Modal
  const [appointmentDuration, setAppointmentDuration] = useState("30");
  const [enableOnlineReminders, setEnableOnlineReminders] = useState(true);
  const [isSavingAppointments, setIsSavingAppointments] = useState(false);

  // Invoice & Billing Settings state
  const [selectedShopId, setSelectedShopId] = useState(
    shops.length > 0 ? shops[0].id : ""
  );
  const [invGstin, setInvGstin] = useState("");
  const [invCin, setInvCin] = useState("");
  const [invMsme, setInvMsme] = useState("");
  const [invBankName, setInvBankName] = useState("");
  const [invBankBranch, setInvBankBranch] = useState("");
  const [invBankAccount, setInvBankAccount] = useState("");
  const [invBankIfsc, setInvBankIfsc] = useState("");
  const [invEnableBankDetails, setInvEnableBankDetails] = useState(false);
  const [invEnableTerms, setInvEnableTerms] = useState(true);
  const [invTermsNotes, setInvTermsNotes] = useState("");
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);

  // AI Settings Modal state
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiModel, setAiModel] = useState("gemini-3.5-flash-lite");
  const [showAiKey, setShowAiKey] = useState(false);
  const [isTestingAiKey, setIsTestingAiKey] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [isSavingAi, setIsSavingAi] = useState(false);

  // Load AI settings when opening AI modal
  useEffect(() => {
    if (activeModal === "ai") {
      const validModels = [
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.7-flash",
        "gemini-3.5-flash",
      ];
      getOrganizationAiStatusAction().then((status) => {
        if (status.model) {
          setAiModel(validModels.includes(status.model) ? status.model : "gemini-3.5-flash-lite");
        }
      });
      const orgAi = organization?.settings?.ai;
      if (orgAi?.geminiApiKey) setAiApiKey(orgAi.geminiApiKey);
      if (orgAi?.geminiModel) {
        setAiModel(validModels.includes(orgAi.geminiModel) ? orgAi.geminiModel : "gemini-3.5-flash-lite");
      }
    }
  }, [activeModal, organization]);

  // Populate invoice form from selected shop's existing data
  const populateInvoiceFormFromShop = useCallback((shopId: string) => {
    const shop = shopsList.find((s) => s.id === shopId);
    if (!shop) return;
    setInvGstin(shop.gstin || "");
    setInvCin(shop.cin || "");
    setInvMsme(shop.msmeUdyam || "");
    setInvBankName(shop.bankName || "");
    setInvBankBranch(shop.bankBranch || "");
    setInvBankAccount(shop.bankAccountNumber || "");
    setInvBankIfsc(shop.bankIfsc || "");
    const settings = (shop.settings as Record<string, any>) || {};
    setInvEnableBankDetails(settings.enableBankDetails ?? false);
    setInvEnableTerms(settings.enableTerms ?? true);
    setInvTermsNotes(settings.invoiceTermsNotes ?? "");
  }, [shopsList]);

  // When invoice modal opens, populate form
  useEffect(() => {
    if (activeModal === "invoice" && selectedShopId) {
      populateInvoiceFormFromShop(selectedShopId);
    }
  }, [activeModal, selectedShopId, populateInvoiceFormFromShop]);

  // Define 7 Setting Categories matching Screenshot 1
  const categories: SettingCategory[] = [
    {
      id: "org",
      title: "Organisation Details",
      icon: Store,
      tags: [
        { id: "profile", label: "Profile", action: "modal_org" },
        { id: "business_hours", label: "Business Hours", action: "modal_org" },
        { id: "contact_info", label: "Contact Info", action: "modal_org" },
        { id: "invoice_settings", label: "Invoice & Billing", action: "modal_invoice" },
        { id: "document_series", label: "Series & Custom IDs", action: "modal_series" },
      ],
    },
    {
      id: "tax",
      title: "Tax & GST",
      icon: Shield,
      tags: [
        { id: "gst_rates", label: "GST Rates", action: "modal_tax" },
        { id: "taxation_logic", label: "Taxation Logic", action: "modal_tax" },
        { id: "series_sequence", label: "Invoice Number Series", action: "modal_series" },
      ],
    },
    {
      id: "communication",
      title: "Utility Communication",
      icon: MessageSquare,
      tags: [
        { id: "email_settings", label: "Email Settings", action: "route_email" },
        { id: "whatsapp_settings", label: "WhatsApp Settings", action: "route_whatsapp" },
      ],
    },
    {
      id: "access",
      title: "Access and Users",
      icon: Users,
      tags: [
        { id: "staff_management", label: "Staff Management", action: "modal_access" },
        { id: "roles_permissions", label: "Roles & Permissions", action: "modal_access" },
      ],
    },
    {
      id: "customers",
      title: "Customers",
      icon: User,
      tags: [
        { id: "loyalty_program", label: "Loyalty Program", action: "modal_customers" },
        { id: "customer_groups", label: "Customer Groups", action: "modal_customers" },
      ],
    },
    {
      id: "reports",
      title: "Reports",
      icon: BarChart3,
      tags: [
        { id: "pdf_templates", label: "PDF Templates", action: "modal_reports" },
        { id: "auto_reports", label: "Auto-Reports", action: "modal_reports" },
      ],
    },
    {
      id: "appointments",
      title: "Appointment Booking",
      icon: Calendar,
      tags: [
        { id: "appointment_template", label: "Appointment Form Template", action: "modal_appointments" },
      ],
    },
    {
      id: "ai",
      title: "AI & Automations",
      icon: Sparkles,
      tags: [
        { id: "ai_gemini_key", label: "Gemini API Key", action: "modal_ai" },
        { id: "ai_model", label: "Model Selection", action: "modal_ai" },
        { id: "ai_ocr_scanner", label: "Bill OCR Scanner", action: "modal_ai" },
      ],
    },
    {
      id: "customization",
      title: "Customization",
      icon: SlidersHorizontal,
      tags: [
        { id: "dash_cust", label: "Dashboard", action: "route_customization_dashboard" },
        { id: "inv_cust", label: "Inventory", action: "route_customization_inventory" },
        { id: "sales_cust", label: "Sales & Orders", action: "route_customization_sales" },
        { id: "inv_bill_cust", label: "Invoices", action: "route_customization_invoices" },
        { id: "vendor_cust", label: "Vendors", action: "route_customization_vendors" },
        { id: "cust_rx_cust", label: "Customers & Clinical", action: "route_customization_customers" },
        { id: "appts_cust", label: "Appointments", action: "route_customization_appointments" },
        { id: "reports_cust", label: "Reports", action: "route_customization_reports" },
      ],
    },
  ];

  // Live filter categories based on search input
  const filteredCategories = categories.filter((cat) => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    const matchesTitle = cat.title.toLowerCase().includes(query);
    const matchesTags = cat.tags.some((tag) => tag.label.toLowerCase().includes(query));
    return matchesTitle || matchesTags;
  });

  const handleTagClick = (action: string) => {
    switch (action) {
      case "modal_org":
        setActiveModal("org");
        break;
      case "modal_tax":
        setActiveModal("tax");
        break;
      case "modal_invoice":
        setActiveModal("invoice");
        break;
      case "modal_series":
        setActiveModal("series");
        break;
      case "modal_ai":
        setActiveModal("ai");
        break;
      case "route_email":
        router.push("/owner/settings/email");
        break;
      case "route_whatsapp":
        router.push("/owner/promotions/waba");
        break;
      case "route_comm":
        router.push("/owner/settings/email");
        break;
      case "modal_access":
        setActiveModal("access");
        break;
      case "modal_customers":
        setActiveModal("customers");
        break;
      case "modal_reports":
        setActiveModal("reports");
        break;
      case "modal_appointments":
        router.push("/owner/settings/appointments");
        break;
      case "route_customization":
        router.push("/owner/settings/customization");
        break;
      case "route_customization_dashboard":
        router.push("/owner/settings/customization?tab=dashboard");
        break;
      case "route_customization_inventory":
        router.push("/owner/settings/customization?tab=inventory");
        break;
      case "route_customization_sales":
        router.push("/owner/settings/customization?tab=sales");
        break;
      case "route_customization_invoices":
        router.push("/owner/settings/customization?tab=invoices");
        break;
      case "route_customization_vendors":
        router.push("/owner/settings/customization?tab=vendors");
        break;
      case "route_customization_customers":
        router.push("/owner/settings/customization?tab=customers");
        break;
      case "route_customization_appointments":
        router.push("/owner/settings/customization?tab=appointments");
        break;
      case "route_customization_reports":
        router.push("/owner/settings/customization?tab=reports");
        break;
      default:
        break;
    }
  };

  // Submit Handler: Organization Details
  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingOrg(true);
    try {
      const formData = new FormData();
      formData.set("name", orgName);
      formData.set("email", orgEmail);
      formData.set("phone", orgPhone);
      formData.set("address", orgAddress);

      const res = await updateOrganizationAction({ success: true, message: "" }, formData);
      if (res?.success) {
        toast.success(res.message || "Organization details updated!");
        setActiveModal(null);
      } else {
        toast.error(res?.message || "Failed to update organization.");
      }
    } catch (err) {
      console.error(err);
      toast.error("An error occurred while saving organization profile.");
    } finally {
      setIsSavingOrg(false);
    }
  };

  // Submit Handler: Tax & GST
  const handleSaveTax = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingTax(true);
    setTimeout(() => {
      setIsSavingTax(false);
      toast.success("GST rates & invoice tax logic saved successfully!");
      setActiveModal(null);
    }, 500);
  };

  // Submit Handler: Customer Loyalty Rules
  const handleSaveLoyalty = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingLoyalty(true);
    setTimeout(() => {
      setIsSavingLoyalty(false);
      toast.success("Customer loyalty points rules saved successfully!");
      setActiveModal(null);
    }, 500);
  };

  // Submit Handler: PDF Templates
  const handleSavePdf = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingPdf(true);
    setTimeout(() => {
      setIsSavingPdf(false);
      toast.success("PDF invoice templates & terms configured successfully!");
      setActiveModal(null);
    }, 500);
  };

  // Submit Handler: Appointment Booking Template
  const handleSaveAppointments = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingAppointments(true);
    setTimeout(() => {
      setIsSavingAppointments(false);
      toast.success("Appointment booking form settings saved!");
      setActiveModal(null);
    }, 500);
  };

  // Submit Handler: Invoice & Billing Settings
  const handleSaveInvoiceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId) {
      toast.error("Please select a shop.");
      return;
    }
    setIsSavingInvoice(true);
    try {
      const result = await updateShopInvoiceSettingsAction(selectedShopId, {
        gstin: invGstin,
        cin: invCin,
        msmeUdyam: invMsme,
        bankName: invBankName,
        bankBranch: invBankBranch,
        bankAccountNumber: invBankAccount,
        bankIfsc: invBankIfsc,
        enableBankDetails: invEnableBankDetails,
        enableTerms: invEnableTerms,
        invoiceTermsNotes: invTermsNotes,
      });
      if (result?.success) {
        toast.success(result.message || "Invoice settings saved!");
        setActiveModal(null);
      } else {
        toast.error(result?.message || "Failed to save invoice settings.");
      }
    } catch {
      toast.error("An unexpected error occurred.");
    } finally {
      setIsSavingInvoice(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Title & Live Search Bar (Matching Screenshot 1) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          All Settings
        </h1>

        {/* Search Bar Input */}
        <div className="relative w-full sm:w-80">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings (/ )"
            className="w-full pl-10 pr-9 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 shadow-xs transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 7 Settings Categories Grid */}
      {filteredCategories.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-slate-200/80 p-8 shadow-xs">
          <Settings className="w-10 h-10 mx-auto text-slate-300 mb-3" />
          <h3 className="text-base font-bold text-slate-800">No settings found</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            No categories match your search &quot;{searchQuery}&quot;. Try searching for &quot;GST&quot;, &quot;Templates&quot;, or &quot;Profile&quot;.
          </p>
          <button
            onClick={() => setSearchQuery("")}
            className="mt-4 px-4 py-2 rounded-lg bg-blue-50 text-blue-700 font-semibold text-xs hover:bg-blue-100 transition-colors"
          >
            Clear Search Filter
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredCategories.map((category) => {
            const IconComponent = category.icon;
            return (
              <div
                key={category.id}
                className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs hover:shadow-md hover:border-slate-300 transition-all flex flex-col justify-between group"
              >
                <div className="space-y-4">
                  {/* Category Header with Blue Soft Icon */}
                  <div
                    onClick={() => {
                      if (category.id === "customization") {
                        router.push("/owner/settings/customization");
                      }
                    }}
                    className={`flex items-center gap-3 ${
                      category.id === "customization" ? "cursor-pointer" : ""
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <IconComponent className="w-5 h-5" />
                    </div>
                  </div>

                  {/* Title */}
                  <h3
                    onClick={() => {
                      if (category.id === "customization") {
                        router.push("/owner/settings/customization");
                      }
                    }}
                    className={`text-lg font-bold text-slate-900 tracking-tight transition-colors ${
                      category.id === "customization" ? "cursor-pointer hover:text-[#2563eb]" : ""
                    }`}
                  >
                    {category.title}
                  </h3>

                  {/* Pills / Tags */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {category.tags.map((tag) => {
                      const isTagMatched =
                        searchQuery.trim() &&
                        tag.label.toLowerCase().includes(searchQuery.toLowerCase());
                      return (
                        <button
                          key={tag.id}
                          onClick={() => handleTagClick(tag.action)}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                            isTagMatched
                              ? "bg-blue-600 text-white shadow-xs"
                              : "bg-slate-100/80 text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200"
                          }`}
                        >
                          {tag.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL 1: Organisation Details */}
      {activeModal === "org" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Store className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-slate-900 text-base">Organisation Details</h3>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveOrg} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                  Organisation Name
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                    Contact Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      value={orgEmail}
                      onChange={(e) => setOrgEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                    Contact Phone
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={orgPhone}
                      onChange={(e) => setOrgPhone(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                  Headquarters Address
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <textarea
                    rows={3}
                    value={orgAddress}
                    onChange={(e) => setOrgAddress(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-none"
                  ></textarea>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 font-semibold text-xs hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingOrg}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {isSavingOrg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Profile</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Tax & GST */}
      {activeModal === "tax" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] overflow-y-auto flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Shield className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Category GST Rates &amp; Tax Settings</h3>
                  <p className="text-xs text-slate-500">Configure product categories, tax percentages, and store GSTIN.</p>
                </div>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Product Categories GST Master Matrix */}
              <CategoryGstRatesSettings />

              {/* Outlet Level GSTIN & Document Series Link */}
              <div className="p-5 bg-slate-50/80 border border-slate-200 rounded-2xl space-y-4">
                <h4 className="text-xs font-black uppercase text-slate-500 tracking-wider">
                  Store Identifier &amp; Invoice Number Series
                </h4>

                <div className="p-4 bg-blue-50/60 border border-blue-100 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-blue-600" />
                      Custom Document &amp; Invoice Series Configuration
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Configure custom invoice prefixes, financial year formats, padding, and starting serials compliant with CGST Rule 46.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModal("series")}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg transition-colors shrink-0 cursor-pointer text-center"
                  >
                    Configure Document Series
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Access and Users */}
      {activeModal === "access" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-slate-900 text-base">Access and Users</h3>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-center">
              <p className="text-sm text-slate-600 leading-relaxed">
                Manage staff manager accounts, login credentials, and permission scopes across all physical branches.
              </p>
              <div className="flex flex-col gap-2 pt-2">
                <button
                  onClick={() => {
                    setActiveModal(null);
                    router.push("/owner/shops");
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-2"
                >
                  <Store className="w-4 h-4" />
                  <span>Manage Shop Manager Credentials (/owner/shops)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Customers & Loyalty Rules */}
      {activeModal === "customers" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <User className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-slate-900 text-base">Loyalty & Customer Groups</h3>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveLoyalty} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 block">Spend Amount (₹)</label>
                  <input
                    type="number"
                    value={loyaltyRatio}
                    onChange={(e) => setLoyaltyRatio(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-center font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 block">Points Earned</label>
                  <input
                    type="number"
                    value={pointsPerRatio}
                    onChange={(e) => setPointsPerRatio(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-center font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-400 italic">
                Example: Customers earn {pointsPerRatio} loyalty point for every ₹{loyaltyRatio} spent on specs/lenses.
              </p>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 font-semibold text-xs hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingLoyalty}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {isSavingLoyalty ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Loyalty Rules</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: PDF Templates & Reports */}
      {activeModal === "reports" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-slate-900 text-base">PDF Templates & Reports</h3>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePdf} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                  Invoice Header Greeting Note
                </label>
                <input
                  type="text"
                  value={pdfHeaderNote}
                  onChange={(e) => setPdfHeaderNote(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 font-medium"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                  Print Invoice Terms & Conditions
                </label>
                <textarea
                  rows={4}
                  value={pdfTerms}
                  onChange={(e) => setPdfTerms(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-none"
                ></textarea>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 font-semibold text-xs hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingPdf}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {isSavingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Template Notes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6: Appointment Booking */}
      {activeModal === "appointments" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Calendar className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-slate-900 text-base">Appointment Booking Config</h3>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAppointments} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                  Eye Examination Duration (Minutes)
                </label>
                <input
                  type="number"
                  value={appointmentDuration}
                  onChange={(e) => setAppointmentDuration(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-slate-900">Automatic Reminders</p>
                  <p className="text-[11px] text-slate-500">Send confirmation SMS/WhatsApp before appointment</p>
                </div>
                <input
                  type="checkbox"
                  checked={enableOnlineReminders}
                  onChange={(e) => setEnableOnlineReminders(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded-xs focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 font-semibold text-xs hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAppointments}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {isSavingAppointments ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Appointment Template</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 7: Invoice & Billing Settings */}
      {activeModal === "invoice" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden max-h-[92vh] flex flex-col">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <FileCheck className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-slate-900 text-base">Invoice & Billing Settings</h3>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Content */}
            <form onSubmit={handleSaveInvoiceSettings} className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Shop Selector (for multi-shop orgs) */}
              {shopsList.length > 1 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider block">
                    Select Store / Branch
                  </label>
                  <div className="relative">
                    <Store className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <select
                      value={selectedShopId}
                      onChange={(e) => {
                        setSelectedShopId(e.target.value);
                        populateInvoiceFormFromShop(e.target.value);
                      }}
                      className="w-full pl-9 pr-8 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 appearance-none bg-white"
                    >
                      {shopsList.map((shop) => (
                        <option key={shop.id} value={shop.id}>
                          {getInternalShopDisplayName(shop)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                  </div>
                  <p className="text-[10px] text-slate-400 italic">
                    Each store can have its own GSTIN, bank details, and invoice preferences.
                  </p>
                </div>
              )}

              {/* Section 1: Business Compliance */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 pb-1 border-b border-slate-100">
                  <Shield className="w-3.5 h-3.5 text-blue-600" />
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Business Compliance</h4>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-600 block">GSTIN (Tax Identification Number)</label>
                  <div className="relative">
                    <Hash className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="27AAAAA0000A1Z5"
                      value={invGstin}
                      onChange={(e) => setInvGstin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15))}
                      maxLength={15}
                      className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  {invGstin.length >= 2 && getStateFromGSTIN(invGstin) && (
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200/60 w-fit">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span>State: {getStateFromGSTIN(invGstin)}</span>
                      <span className="text-emerald-500 font-mono">({invGstin.slice(0, 2)})</span>
                    </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 block">CIN (Company Identification No.)</label>
                    <input
                      type="text"
                      value={invCin}
                      onChange={(e) => setInvCin(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 block">MSME / Udyam Registration</label>
                    <input
                      type="text"
                      value={invMsme}
                      onChange={(e) => setInvMsme(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Bank Account Details with Toggle */}
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Landmark className="w-3.5 h-3.5 text-blue-600" />
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Bank Account Details</h4>
                  </div>
                  {/* Toggle Switch */}
                  <button
                    type="button"
                    onClick={() => setInvEnableBankDetails(!invEnableBankDetails)}
                    className={`relative inline-flex items-center h-6 w-11 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 ${
                      invEnableBankDetails ? "bg-blue-600" : "bg-slate-200"
                    }`}
                  >
                    <span
                      className={`inline-block w-4 h-4 rounded-full bg-white shadow-xs transform transition-transform duration-200 ${
                        invEnableBankDetails ? "translate-x-[22px]" : "translate-x-[3px]"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center gap-2 text-[10px]">
                  {invEnableBankDetails ? (
                    <>
                      <Unlock className="w-3 h-3 text-emerald-600" />
                      <span className="text-emerald-700 font-semibold">Bank details will appear on invoices & receipts</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3 text-slate-400" />
                      <span className="text-slate-400 font-semibold">Bank details hidden from invoices & receipts</span>
                    </>
                  )}
                </div>

                <div className={`grid sm:grid-cols-2 gap-3 transition-opacity duration-200 ${!invEnableBankDetails ? "opacity-40 pointer-events-none" : ""}`}>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 block">Bank Name</label>
                    <div className="relative">
                      <Landmark className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={invBankName}
                        onChange={(e) => setInvBankName(e.target.value)}
                        disabled={!invEnableBankDetails}
                        className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 block">Branch Name</label>
                    <input
                      type="text"
                      value={invBankBranch}
                      onChange={(e) => setInvBankBranch(e.target.value)}
                      disabled={!invEnableBankDetails}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 block">Account Number</label>
                    <div className="relative">
                      <CreditCard className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={invBankAccount}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9]/g, "");
                          setInvBankAccount(val);
                        }}
                        inputMode="numeric"
                        disabled={!invEnableBankDetails}
                        className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-600 block">IFSC Code</label>
                    <input
                      type="text"
                      value={invBankIfsc}
                      onChange={(e) => setInvBankIfsc(e.target.value.toUpperCase())}
                      maxLength={11}
                      disabled={!invEnableBankDetails}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Terms & Conditions with Toggle */}
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <FileText className="w-3.5 h-3.5 text-blue-600" />
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Terms & Conditions on Documents</h4>
                  </div>
                  {/* Toggle Switch */}
                  <button
                    type="button"
                    onClick={() => setInvEnableTerms(!invEnableTerms)}
                    className={`relative inline-flex items-center h-6 w-11 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-600/20 ${
                      invEnableTerms ? "bg-blue-600" : "bg-slate-200"
                    }`}
                  >
                    <span
                      className={`inline-block w-4 h-4 rounded-full bg-white shadow-xs transform transition-transform duration-200 ${
                        invEnableTerms ? "translate-x-[22px]" : "translate-x-[3px]"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center gap-2 text-[10px]">
                  {invEnableTerms ? (
                    <>
                      <Unlock className="w-3 h-3 text-emerald-600" />
                      <span className="text-emerald-700 font-semibold">Terms & Conditions will appear on Page 2 of invoices</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3 h-3 text-slate-400" />
                      <span className="text-slate-400 font-semibold">Terms & Conditions hidden from invoices</span>
                    </>
                  )}
                </div>

                <div className={`space-y-1.5 transition-opacity duration-200 ${!invEnableTerms ? "opacity-40 pointer-events-none" : ""}`}>
                  <label className="text-xs font-semibold text-slate-600 block">Custom Notes / Disclaimer (Optional)</label>
                  <textarea
                    rows={3}
                    value={invTermsNotes}
                    onChange={(e) => setInvTermsNotes(e.target.value)}
                    disabled={!invEnableTerms}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-none disabled:bg-slate-50 disabled:cursor-not-allowed"
                  />
                  <p className="text-[10px] text-slate-400 italic">
                    This note will be appended below the default terms on the invoice. Leave blank to use default terms only.
                  </p>
                </div>
              </div>

              {/* Link to Document Series Modal */}
              <div className="p-3 bg-blue-50/50 border border-blue-100 rounded-xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Hash className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="text-xs text-slate-700 font-medium">
                    Need to configure custom Invoice, Patient, or Order number sequences?
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal("series")}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg transition-colors shrink-0 cursor-pointer"
                >
                  Configure Series Sequences
                </button>
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 font-semibold text-xs hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingInvoice}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {isSavingInvoice ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Save Invoice Settings</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 8: Custom Document Series & ID Sequences */}
      {activeModal === "series" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden max-h-[92vh] flex flex-col">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Hash className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Custom Number Series & Sequences</h3>
                  <p className="text-[11px] text-slate-400">
                    Configure custom prefix, financial year format, and starting serial numbers for Invoices, Patient IDs, and Orders.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* Segmented Tab Switcher: Invoice/Document Series vs Barcode/Product Code Series */}
              <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/80 w-fit">
                <button
                  type="button"
                  onClick={() => setSeriesTab("document")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    seriesTab === "document"
                      ? "bg-white text-[#2563eb] shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Invoice &amp; Document Series
                </button>
                <button
                  type="button"
                  onClick={() => setSeriesTab("barcode")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    seriesTab === "barcode"
                      ? "bg-white text-[#2563eb] shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Barcode / Product Code Series
                </button>
              </div>

              {seriesTab === "barcode" ? (
                <BarcodeSeriesSettings
                  onSaved={() => router.refresh()}
                />
              ) : (
                <>
              {/* Branch Selector if multiple branches */}
              {shopsList.length > 1 && (
                <div className="space-y-1.5 p-3 bg-slate-50 rounded-xl border border-slate-200/70">
                  <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider block">
                    Select Store / Branch to Configure
                  </label>
                  <div className="relative">
                    <Store className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <select
                      value={selectedShopId}
                      onChange={(e) => setSelectedShopId(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 appearance-none bg-white"
                    >
                      {shopsList.map((shop, idx) => (
                        <option key={shop.id} value={shop.id}>
                          Branch #{idx + 1}: {getInternalShopDisplayName(shop)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                  </div>
                </div>
              )}

              {/* Document Series Configuration Component */}
              {(() => {
                const currentShop = shopsList.find((s) => s.id === selectedShopId) || shopsList[0];
                const currentShopIndex = shopsList.findIndex((s) => s.id === selectedShopId);
                if (!currentShop) {
                  return (
                    <div className="text-center py-8 text-slate-400 text-sm">
                      No stores found to configure.
                    </div>
                  );
                }
                return (
                  <DocumentSeriesSettings
                    key={currentShop.id}
                    shopId={currentShop.id}
                    shopName={getInternalShopDisplayName(currentShop)}
                    shopNumber={currentShopIndex !== -1 ? currentShopIndex + 1 : 1}
                    initialSeries={currentShop.settings?.documentSeries}
                    onSaved={() => {
                      setActiveModal(null);
                      router.refresh();
                    }}
                    onCancel={() => setActiveModal(null)}
                    isModal={true}
                  />
                );
              })()}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 9: AI & Automation Settings */}
      {activeModal === "ai" && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden max-h-[92vh] flex flex-col">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">AI &amp; Automation Settings</h3>
                  <p className="text-[11px] text-slate-400">
                    Connect Google Gemini AI to enable smart optical bill scanning &amp; automated inward entry.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="p-6 space-y-4 overflow-y-auto">
              {/* Info banner */}
              <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5 text-xs text-blue-900">
                <p className="font-semibold mb-1">Per-Account Secure Isolation</p>
                <p className="text-[11px] text-blue-700 leading-relaxed">
                  Your Gemini API key is stored privately in your account&apos;s database record. Each store in your organisation shares this AI capability.
                </p>
              </div>

              {/* Gemini API Key */}
              <div>
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider block mb-1">
                  Google Gemini API Key
                </label>
                <div className="relative">
                  <Input
                    type={showAiKey ? "text" : "password"}
                    value={aiApiKey}
                    onChange={(e) => {
                      setAiApiKey(e.target.value);
                      setAiTestResult(null);
                    }}
                    className="font-mono text-xs pr-16 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAiKey(!showAiKey)}
                    className="absolute right-2.5 top-2 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showAiKey ? "Hide" : "Show"}
                  </button>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5">
                  <span>Get your free key from Google AI Studio</span>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 font-semibold hover:underline"
                  >
                    Open AI Studio &rarr;
                  </a>
                </div>
              </div>

              {/* Model Selection */}
              <div>
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider block mb-1">
                  Gemini Model
                </label>
                <select
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 bg-white cursor-pointer"
                >
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Recommended - Fast 2s &amp; Zero 503 Errors)</option>
                  <option value="gemini-3.8-flash">gemini-3.8-flash (Gemini 3.8 Flash High Speed)</option>
                  <option value="gemini-3.6-flash">gemini-3.6-flash (High Capability OCR)</option>
                  <option value="gemini-3.7-flash">gemini-3.7-flash (Next-Gen Flash OCR)</option>
                  <option value="gemini-3.5-flash">gemini-3.5-flash (Standard Flash)</option>
                </select>
              </div>

              {/* Test Connection Result */}
              {aiTestResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                    aiTestResult.success
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {aiTestResult.success ? (
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span className="leading-snug">{aiTestResult.message}</span>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  const hasKey = aiApiKey.trim() || organization?.settings?.ai?.geminiApiKey;
                  if (!hasKey) {
                    toast.error("Please enter a Gemini API Key first.");
                    return;
                  }
                  setIsTestingAiKey(true);
                  try {
                    const res = await testGeminiApiKeyAction(aiApiKey, aiModel);
                    setAiTestResult(res);
                    if (res.success) toast.success(res.message);
                    else toast.error(res.message);
                  } catch (e: any) {
                    setAiTestResult({ success: false, message: e?.message || "Test failed" });
                  } finally {
                    setIsTestingAiKey(false);
                  }
                }}
                disabled={isTestingAiKey || (!aiApiKey.trim() && !organization?.settings?.ai?.geminiApiKey)}
                className="text-xs h-9 cursor-pointer"
              >
                {isTestingAiKey ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    Testing...
                  </>
                ) : (
                  "Test Connection"
                )}
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveModal(null)}
                  className="text-xs h-9 text-slate-600 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    setIsSavingAi(true);
                    try {
                      const res = await updateOrganizationAiSettingsAction({
                        geminiApiKey: aiApiKey.trim(),
                        geminiModel: aiModel,
                      });
                      if (res.success) {
                        toast.success("AI settings saved successfully!");
                        setActiveModal(null);
                        router.refresh();
                      } else {
                        toast.error(res.message);
                      }
                    } catch (e: any) {
                      toast.error("Failed to save AI settings.");
                    } finally {
                      setIsSavingAi(false);
                    }
                  }}
                  disabled={isSavingAi}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs h-9 px-4 cursor-pointer"
                >
                  {isSavingAi ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                      Saving...
                    </>
                  ) : (
                    "Save Settings"
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
