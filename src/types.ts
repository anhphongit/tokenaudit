export type Severity = 'HIGH' | 'MEDIUM' | 'LOW' | 'PASS';

export type AnalyzerId =
  | 'bloated-context-files'
  | 'missing-ignore-noise'
  | 'uncached-system-prompts'
  | 'overprovisioned-models'
  | 'context-snowballing';

export interface FindingDetail {
  label: string;
  value: string;
  path?: string;
}

export interface AnalyzerResult {
  id: AnalyzerId;
  title: string;
  severity: Severity;
  scorePenalty: number; // 0..25
  estimatedWastePct: number; // 0..0.35 fractional share of monthly spend
  summary: string;
  recommendation: string;
  details: FindingDetail[];
  metrics: Record<string, number | string>;
}

export interface LogMessage {
  role: 'system' | 'user' | 'assistant' | 'tool' | 'unknown';
  content: string;
}

export interface NormalizedLogEntry {
  sourceFile: string;
  sessionId: string;
  lineNumber: number;
  timestamp?: string;
  model: string;
  systemPrompt: string;
  messages: LogMessage[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  hasToolCalls: boolean;
}

export interface SavingsEstimate {
  monthlySpendUsd: number;
  wastePercentLow: number;
  wastePercentExpected: number;
  wastePercentHigh: number;
  monthlySavingsLowUsd: number;
  monthlySavingsExpectedUsd: number;
  monthlySavingsHighUsd: number;
  annualSavingsExpectedUsd: number;
  proKitPaybackDays: number;
}

export interface AuditOptions {
  dir: string;
  logs?: string;
  monthlySpend?: number;
}

export interface AuditReport {
  version: string;
  scannedAt: string;
  targetDir: string;
  logFilesScanned: number;
  logEntriesAnalyzed: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  analyzers: AnalyzerResult[];
  savings: SavingsEstimate;
  durationMs: number;
}
