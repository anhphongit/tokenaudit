export interface ModelPricing {
  pattern: RegExp;
  tier: 'premium' | 'standard' | 'budget';
  inputPer1M: number;
  outputPer1M: number;
  cacheReadMultiplier: number; // e.g., 0.10 = 90% off
  recommendedBudgetAlternative: string;
  alternativeInputPer1M: number;
  alternativeOutputPer1M: number;
}

export const MODEL_PRICING: ModelPricing[] = [
  {
    pattern: /claude.*opus/i,
    tier: 'premium',
    inputPer1M: 15.0,
    outputPer1M: 75.0,
    cacheReadMultiplier: 0.1,
    recommendedBudgetAlternative: 'claude-haiku-4-5 / claude-sonnet-4',
    alternativeInputPer1M: 1.0,
    alternativeOutputPer1M: 5.0,
  },
  {
    pattern: /^(o1|o3)(-pro|-preview)?/i,
    tier: 'premium',
    inputPer1M: 15.0,
    outputPer1M: 60.0,
    cacheReadMultiplier: 0.5,
    recommendedBudgetAlternative: 'gpt-4o-mini / o3-mini',
    alternativeInputPer1M: 0.6,
    alternativeOutputPer1M: 2.4,
  },
  {
    pattern: /^gpt-4(o)?($|-|\/)/i,
    tier: 'premium',
    inputPer1M: 5.0,
    outputPer1M: 15.0,
    cacheReadMultiplier: 0.5,
    recommendedBudgetAlternative: 'gpt-4o-mini',
    alternativeInputPer1M: 0.15,
    alternativeOutputPer1M: 0.6,
  },
  {
    pattern: /gemini.*pro/i,
    tier: 'standard',
    inputPer1M: 2.5,
    outputPer1M: 10.0,
    cacheReadMultiplier: 0.25,
    recommendedBudgetAlternative: 'gemini-2.5-flash',
    alternativeInputPer1M: 0.3,
    alternativeOutputPer1M: 2.5,
  },
  {
    pattern: /claude.*sonnet/i,
    tier: 'standard',
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    cacheReadMultiplier: 0.1,
    recommendedBudgetAlternative: 'claude-haiku-4-5',
    alternativeInputPer1M: 0.8,
    alternativeOutputPer1M: 4.0,
  },
  {
    pattern: /(haiku|mini|flash|nano|small)/i,
    tier: 'budget',
    inputPer1M: 0.5,
    outputPer1M: 2.0,
    cacheReadMultiplier: 0.25,
    recommendedBudgetAlternative: 'already budget tier',
    alternativeInputPer1M: 0.5,
    alternativeOutputPer1M: 2.0,
  },
];

const DEFAULT_PRICING: ModelPricing = {
  pattern: /.*/,
  tier: 'standard',
  inputPer1M: 3.0,
  outputPer1M: 12.0,
  cacheReadMultiplier: 0.25,
  recommendedBudgetAlternative: 'budget model (Haiku / Mini / Flash)',
  alternativeInputPer1M: 0.5,
  alternativeOutputPer1M: 2.0,
};

export function lookupModelPricing(model: string): ModelPricing {
  const normalized = model.trim();
  // Check budget patterns first so "gpt-4o-mini" doesn't match "gpt-4o"
  const budgetMatch = MODEL_PRICING.find(
    (p) => p.tier === 'budget' && p.pattern.test(normalized)
  );
  if (budgetMatch) return budgetMatch;

  return MODEL_PRICING.find((p) => p.pattern.test(normalized)) ?? DEFAULT_PRICING;
}

export function estimateEntryCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens = 0
): number {
  const pricing = lookupModelPricing(model);
  const uncachedInput = Math.max(0, inputTokens - cacheReadTokens);
  const inputCost =
    (uncachedInput / 1_000_000) * pricing.inputPer1M +
    (cacheReadTokens / 1_000_000) * pricing.inputPer1M * pricing.cacheReadMultiplier;
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPer1M;
  return inputCost + outputCost;
}
