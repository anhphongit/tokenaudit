import type { AnalyzerResult, SavingsEstimate } from './types.js';

const PRO_KIT_EARLY_PRICE_USD = 19;
const MAX_TOTAL_WASTE_PCT = 0.62;

export function computeScoreAndGrade(analyzers: AnalyzerResult[]): {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
} {
  const totalPenalty = analyzers.reduce((sum, a) => sum + a.scorePenalty, 0);
  const score = Math.max(5, Math.min(100, 100 - totalPenalty));

  let grade: 'A' | 'B' | 'C' | 'D' | 'F' = 'A';
  if (score < 45) grade = 'F';
  else if (score < 60) grade = 'D';
  else if (score < 75) grade = 'C';
  else if (score < 88) grade = 'B';

  return { score, grade };
}

export function estimateSavings(
  analyzers: AnalyzerResult[],
  monthlySpendUsd: number
): SavingsEstimate {
  // Combine independent waste ratios multiplicatively: 1 - Π(1 - w_i)
  let remaining = 1;
  for (const a of analyzers) {
    const w = Math.max(0, Math.min(0.4, a.estimatedWastePct));
    remaining *= 1 - w;
  }
  const combined = Math.min(MAX_TOTAL_WASTE_PCT, Math.max(0, 1 - remaining));

  const wastePercentExpected = Number((combined * 100).toFixed(1));
  const wastePercentLow = Number((combined * 0.65 * 100).toFixed(1));
  const wastePercentHigh = Number((Math.min(MAX_TOTAL_WASTE_PCT + 0.08, combined * 1.2) * 100).toFixed(1));

  const monthlySavingsExpectedUsd = Number(((monthlySpendUsd * wastePercentExpected) / 100).toFixed(2));
  const monthlySavingsLowUsd = Number(((monthlySpendUsd * wastePercentLow) / 100).toFixed(2));
  const monthlySavingsHighUsd = Number(((monthlySpendUsd * wastePercentHigh) / 100).toFixed(2));
  const annualSavingsExpectedUsd = Number((monthlySavingsExpectedUsd * 12).toFixed(2));

  const proKitPaybackDays =
    monthlySavingsExpectedUsd > 0
      ? Math.max(1, Math.ceil((PRO_KIT_EARLY_PRICE_USD / monthlySavingsExpectedUsd) * 30))
      : 0;

  return {
    monthlySpendUsd,
    wastePercentLow,
    wastePercentExpected,
    wastePercentHigh,
    monthlySavingsLowUsd,
    monthlySavingsExpectedUsd,
    monthlySavingsHighUsd,
    annualSavingsExpectedUsd,
    proKitPaybackDays,
  };
}
