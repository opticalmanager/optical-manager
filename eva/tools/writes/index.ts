import type { EvaAnyWriteToolDefinition } from "@/eva/tools/writes/types";
import {
  updateCustomerContactOrNotesTool,
  createCustomerTool,
  createPrescriptionTool,
  updateAppointmentStatusTool,
} from "@/eva/tools/writes/customers/customerWriteTools";
import {
  updateInventoryMetadataTool,
  adjustInventoryStockOrPriceTool,
  createStockTransferTool,
  createVendorTool,
  updateVendorTool,
} from "@/eva/tools/writes/inventory/inventoryWriteTools";
import {
  updateOrderFulfillmentTool,
  updateLabFittingStageTool,
} from "@/eva/tools/writes/orders/orderWriteTools";
import {
  updateInvoiceOrOrderNotesTool,
  recordInvoicePaymentTool,
} from "@/eva/tools/writes/billing/billingWriteTools";
import {
  updateShopProfileTool,
  toggleStaffStatusTool,
} from "@/eva/tools/writes/shops/shopWriteTools";
import { draftCreatePurchaseOrderTool } from "@/eva/tools/writes/purchases/purchaseWriteTools";
import {
  draftBulkPriceUpdateTool,
  draftBulkStockRebalanceTool,
} from "@/eva/tools/writes/bulk/bulkWriteTools";

const FORBIDDEN_WRITE_NAME_PATTERN = /(delete|drop|purge|truncate|destroy|wipe|remove)/i;

export class WriteToolRegistry {
  private readonly toolsMap: Map<string, EvaAnyWriteToolDefinition>;

  constructor(tools: EvaAnyWriteToolDefinition[]) {
    this.toolsMap = new Map();
    for (const tool of tools) {
      if (FORBIDDEN_WRITE_NAME_PATTERN.test(tool.name)) {
        throw new Error(
          `WriteToolRegistrySecurityError: Forbidden destructive tool name "${tool.name}" violates Zero Deletions Policy.`
        );
      }
      if (tool.operationType !== "create" && tool.operationType !== "update") {
        throw new Error(
          `WriteToolRegistrySecurityError: Invalid operationType "${String(tool.operationType)}" on tool "${tool.name}".`
        );
      }
      if (tool.riskTier !== "tier_1_low" && tool.riskTier !== "tier_2_high") {
        throw new Error(
          `WriteToolRegistrySecurityError: Invalid riskTier "${String(tool.riskTier)}" on tool "${tool.name}".`
        );
      }
      this.toolsMap.set(tool.name, tool);
    }
  }

  get(name: string): EvaAnyWriteToolDefinition | undefined {
    return this.toolsMap.get(name);
  }

  list(): EvaAnyWriteToolDefinition[] {
    return Array.from(this.toolsMap.values());
  }
}

export const EVA_WRITE_TOOLS: EvaAnyWriteToolDefinition[] = [
  updateCustomerContactOrNotesTool,
  createCustomerTool,
  createPrescriptionTool,
  updateAppointmentStatusTool,
  updateInventoryMetadataTool,
  adjustInventoryStockOrPriceTool,
  createStockTransferTool,
  createVendorTool,
  updateVendorTool,
  updateOrderFulfillmentTool,
  updateLabFittingStageTool,
  updateInvoiceOrOrderNotesTool,
  recordInvoicePaymentTool,
  updateShopProfileTool,
  toggleStaffStatusTool,
  draftCreatePurchaseOrderTool,
  draftBulkPriceUpdateTool,
  draftBulkStockRebalanceTool,
];

export const writeToolRegistry = new WriteToolRegistry(EVA_WRITE_TOOLS);
