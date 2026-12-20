import type { AuditReport } from '../types.js';

function fmtUsd(n: number): string {
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function renderMarkdownReport(report: AuditReport): string {
  const s = report.savings;
  const lines: string[] = [];

  lines.push(`# TokenAudit Report`);
  lines.push('');
  lines.push(`- **Scanned Directory:** \`${report.targetDir}\``);
  lines.push(`- **Scanned At:** ${report.scannedAt}`);
  lines.push(`- **JSONL Logs Audited:** ${report.logFilesScanned} file(s), ${report.logEntriesAnalyzed} call(s)`);
  lines.push(`- **Efficiency Score:** **${report.score}/100 (Grade ${report.grade})**`);
  lines.push(`- **Scan Duration:** ${report.durationMs}ms`);
  lines.push('');
  lines.push(`## Estimated Savings (at ${fmtUsd(s.monthlySpendUsd)}/month spend)`);
  lines.push('');
  lines.push(`| Scenario | Estimated Waste | Monthly Savings | Annual Savings |`);
  lines.push(`| --- | ---: | ---: | ---: |`);
  lines.push(
    `| Conservative | ${s.wastePercentLow}% | ${fmtUsd(s.monthlySavingsLowUsd)} | ${fmtUsd(s.monthlySavingsLowUsd * 12)} |`
  );
  lines.push(
    `| **Expected** | **${s.wastePercentExpected}%** | **${fmtUsd(s.monthlySavingsExpectedUsd)}** | **${fmtUsd(s.annualSavingsExpectedUsd)}** |`
  );
  lines.push(
    `| Aggressive | ${s.wastePercentHigh}% | ${fmtUsd(s.monthlySavingsHighUsd)} | ${fmtUsd(s.monthlySavingsHighUsd * 12)} |`
  );
  lines.push('');
  lines.push(`## Analyzer Findings`);
  lines.push('');

  for (const a of report.analyzers) {
    lines.push(`### [${a.severity}] ${a.title}`);
    lines.push('');
    lines.push(a.summary);
    lines.push('');
    if (a.details.length > 0) {
      for (const d of a.details) {
        lines.push(`- **${d.label}:** ${d.value}`);
      }
      lines.push('');
    }
    lines.push(`> **Recommendation:** ${a.recommendation}`);
    lines.push('');
  }

  lines.push(`---`);
  lines.push(
    `_Generated locally by **tokenaudit** (zero API keys, zero data uploaded). Automate prompt caching, model routing, and hard spend caps with **TokenAudit Pro Kit ($19 early bird)** or book a **48h Done-For-You Audit ($149)**._`
  );
  lines.push('');

  return lines.join('\n');
}
