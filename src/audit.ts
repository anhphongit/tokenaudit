import path from 'node:path';
import { analyzeContextFiles } from './analyzers/context-files.js';
import { analyzeContextSnowball } from './analyzers/context-snowball.js';
import { analyzeIgnoreNoise } from './analyzers/ignore-noise.js';
import { analyzeModelRouting } from './analyzers/model-routing.js';
import { analyzeUncachedPrompts } from './analyzers/uncached-prompts.js';
import { computeScoreAndGrade, estimateSavings } from './estimator.js';
import { discoverLogFiles, loadLogEntries } from './log-parser.js';
import type { AuditOptions, AuditReport } from './types.js';

export const CLI_VERSION = '0.1.0';

export function runAudit(options: AuditOptions): AuditReport {
  const started = Date.now();
  const targetDir = path.resolve(options.dir || '.');
  const monthlySpend =
    typeof options.monthlySpend === 'number' && Number.isFinite(options.monthlySpend) && options.monthlySpend > 0
      ? options.monthlySpend
      : 500;

  const logFiles = discoverLogFiles(targetDir, options.logs);
  const logEntries = loadLogEntries(logFiles);

  const analyzers = [
    analyzeContextFiles(targetDir),
    analyzeIgnoreNoise(targetDir),
    analyzeUncachedPrompts(logEntries),
    analyzeModelRouting(logEntries),
    analyzeContextSnowball(logEntries),
  ];

  const { score, grade } = computeScoreAndGrade(analyzers);
  const savings = estimateSavings(analyzers, monthlySpend);

  return {
    version: CLI_VERSION,
    scannedAt: new Date().toISOString(),
    targetDir,
    logFilesScanned: logFiles.length,
    logEntriesAnalyzed: logEntries.length,
    score,
    grade,
    analyzers,
    savings,
    durationMs: Date.now() - started,
  };
}
