import type { AuditReport, Severity } from '../types.js';

const USE_COLOR = !process.env.NO_COLOR && process.stdout.isTTY !== false;

const C = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  white: USE_COLOR ? '\x1b[37m' : '',
};

function badge(sev: Severity): string {
  switch (sev) {
    case 'HIGH':
      return `${C.red}${C.bold}[HIGH]${C.reset}`;
    case 'MEDIUM':
      return `${C.yellow}${C.bold}[MED ]${C.reset}`;
    case 'LOW':
      return `${C.cyan}[LOW ]${C.reset}`;
    case 'PASS':
      return `${C.green}[PASS]${C.reset}`;
  }
}

function fmtUsd(n: number): string {
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export function renderTerminalReport(report: AuditReport): string {
  const lines: string[] = [];
  const scoreColor =
    report.score >= 85 ? C.green : report.score >= 60 ? C.yellow : C.red;

  lines.push('');
  lines.push(`${C.bold}${C.cyan}TokenAudit v${report.version}${C.reset} ${C.dim}— Local AI Bill & Token Waste Audit${C.reset}`);
  lines.push(`${C.dim}Target: ${report.targetDir} | Logs: ${report.logFilesScanned} file(s), ${report.logEntriesAnalyzed} entries | ${report.durationMs}ms${C.reset}`);
  lines.push('─'.repeat(72));
  lines.push(
    `${C.bold}Efficiency Score:${C.reset} ${scoreColor}${C.bold}${report.score}/100 (Grade ${report.grade})${C.reset}`
  );
  lines.push('─'.repeat(72));
  lines.push('');

  for (const a of report.analyzers) {
    const wasteTag =
      a.estimatedWastePct > 0
        ? ` ${C.dim}(~${(a.estimatedWastePct * 100).toFixed(0)}% bill impact)${C.reset}`
        : '';
    lines.push(`${badge(a.severity)} ${C.bold}${a.title}${C.reset}${wasteTag}`);
    lines.push(`       ${a.summary}`);
    for (const d of a.details) {
      lines.push(`       ${C.dim}• ${d.label}: ${d.value}${C.reset}`);
    }
    if (a.severity !== 'PASS') {
      lines.push(`       ${C.cyan}Fix:${C.reset} ${a.recommendation}`);
    }
    lines.push('');
  }

  const s = report.savings;
  lines.push('─'.repeat(72));
  lines.push(
    `${C.bold}Estimated Monthly Savings${C.reset} ${C.dim}(based on ${fmtUsd(s.monthlySpendUsd)}/mo AI spend)${C.reset}`
  );
  lines.push(
    `  Conservative (${s.wastePercentLow}%):  ${C.bold}${fmtUsd(s.monthlySavingsLowUsd)}/mo${C.reset}`
  );
  lines.push(
    `  Expected     (${s.wastePercentExpected}%):  ${C.green}${C.bold}${fmtUsd(s.monthlySavingsExpectedUsd)}/mo${C.reset}  (${fmtUsd(s.annualSavingsExpectedUsd)}/yr)`
  );
  lines.push(
    `  Aggressive   (${s.wastePercentHigh}%):  ${C.bold}${fmtUsd(s.monthlySavingsHighUsd)}/mo${C.reset}`
  );
  if (s.proKitPaybackDays > 0) {
    lines.push(
      `  ${C.dim}Pro Kit ($19) payback: ~${s.proKitPaybackDays} day(s) of savings${C.reset}`
    );
  }
  lines.push('─'.repeat(72));
  lines.push(
    `${C.dim}Want automated fixes? TokenAudit Pro Kit ($19 early bird) adds a $0 Cloudflare Worker${C.reset}`
  );
  lines.push(
    `${C.dim}caching/routing proxy + budget circuit-breaker + lean templates — or book a 48h DFY Audit ($149).${C.reset}`
  );
  lines.push('');

  return lines.join('\n');
}
