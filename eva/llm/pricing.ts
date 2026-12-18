export interface ModelTokenRates {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

const DEFAULT_RATE: ModelTokenRates = {
  inputPerMillionUsd: 0.1,
  outputPerMillionUsd: 0.4,
};

const MODEL_RATE_TABLE: Record<string, ModelTokenRates> = {
  "gemini-3.5-flash-lite": { inputPerMillionUsd: 0.075, outputPerMillionUsd: 0.3 },
  "gemini-3.5-flash": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "gemini-3.5-pro": { inputPerMillionUsd: 1.25, outputPerMillionUsd: 5.0 },
  "gemini-3.1-flash": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
};

export function getModelTokenRates(modelName: string): ModelTokenRates {
  const clean = modelName.replace(/^models\//, "").trim().toLowerCase();
  if (MODEL_RATE_TABLE[clean]) return MODEL_RATE_TABLE[clean];
  if (clean.includes("pro")) return MODEL_RATE_TABLE["gemini-3.5-pro"];
  if (clean.includes("lite")) return MODEL_RATE_TABLE["gemini-3.5-flash-lite"];
  if (clean.includes("flash")) return MODEL_RATE_TABLE["gemini-3.5-flash"];
  return DEFAULT_RATE;
}

export function estimateTurnCostUsd(
  modelName: string,
  promptTokens = 0,
  completionTokens = 0
): number {
  const rates = getModelTokenRates(modelName);
  const inputCost = (Math.max(0, promptTokens) / 1_000_000) * rates.inputPerMillionUsd;
  const outputCost =
    (Math.max(0, completionTokens) / 1_000_000) * rates.outputPerMillionUsd;
  return Number((inputCost + outputCost).toFixed(6));
}
