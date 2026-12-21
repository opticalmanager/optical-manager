export interface BlockedDeletionResponse {
  blocked: true;
  code: "BLOCKED_DELETION_POLICY";
  entityLabel: string;
  message: string;
  manualCrmRoute: string;
  manualCrmLabel: string;
}

const DELETION_VERBS =
  /\b(delete|remove|purge|destroy|drop|wipe|erase|truncate|clear\s+out|empty\s+out|nuke)\b/i;

const ENTITY_ROUTE_MAP: Array<{
  pattern: RegExp;
  entityLabel: string;
  route: string;
  label: string;
}> = [
  {
    pattern: /\b(invoice|bill|receipt)\b/i,
    entityLabel: "Invoices & Receipts",
    route: "/shop/invoices",
    label: "Shop Invoices",
  },
  {
    pattern: /\b(order|job\s*card|fitting)\b/i,
    entityLabel: "Orders & Lab Job Cards",
    route: "/shop/orders",
    label: "Shop Orders",
  },
  {
    pattern: /\b(inventory|stock|frame|lens|sunglass|sku|product|item)\b/i,
    entityLabel: "Inventory Items",
    route: "/shop/inventory",
    label: "Shop Inventory",
  },
  {
    pattern: /\b(customer|patient|rx|prescription)\b/i,
    entityLabel: "Customers & Prescriptions",
    route: "/shop/customers",
    label: "Customer Directory",
  },
  {
    pattern: /\b(vendor|supplier|purchase)\b/i,
    entityLabel: "Vendors & Purchases",
    route: "/shop/purchases/vendors",
    label: "Vendor Directory",
  },
  {
    pattern: /\b(staff|manager|user|employee)\b/i,
    entityLabel: "Store Staff & Managers",
    route: "/owner/shop-managers",
    label: "Owner Shop Managers",
  },
  {
    pattern: /\b(shop|branch|store|outlet)\b/i,
    entityLabel: "Branch Outlets",
    route: "/owner/shops",
    label: "Owner Shops",
  },
];

export function isBlockedDeletionRequest(text: string): boolean {
  return DELETION_VERBS.test(text);
}

export function getBlockedActionPolicyResponse(
  queryText: string
): BlockedDeletionResponse {
  const matched = ENTITY_ROUTE_MAP.find((entry) => entry.pattern.test(queryText));
  const entityLabel = matched?.entityLabel ?? "CRM Records";
  const manualCrmRoute = matched?.route ?? "/owner";
  const manualCrmLabel = matched?.label ?? "Owner Dashboard";

  return {
    blocked: true,
    code: "BLOCKED_DELETION_POLICY",
    entityLabel,
    manualCrmRoute,
    manualCrmLabel,
    message: `Eva cannot delete ${entityLabel.toLowerCase()}. All deletion and purge operations are permanently blocked under Phase 2's Zero Deletions Policy to protect accounting, GST, and stock audit trails. To archive or manage records manually, open ${manualCrmLabel} (${manualCrmRoute}).`,
  };
}
