#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CLI_VERSION, runAudit } from './audit.js';
import { renderMarkdownReport } from './reporters/markdown.js';
import { renderTerminalReport } from './reporters/terminal.js';
function printHelp() {
    console.log(`
TokenAudit v${CLI_VERSION} — Audit AI repos & JSONL logs for token waste (100% local, no API key)

Usage:
  tokenaudit [options]

Options:
  --dir <path>             Directory to scan (default: current directory)
  --logs <path>            Optional JSONL file or directory of AI logs to audit
  --monthly-spend <usd>    Your current monthly AI bill in USD (default: 500)
  --out <file.md>          Write a Markdown report to the given path
  --json                   Print machine-readable JSON output
  -v, --version            Show CLI version
  -h, --help               Show this help text

Examples:
  npx tokenaudit --dir . --monthly-spend 1200
  npx tokenaudit --dir . --logs ~/.claude/projects --monthly-spend 800 --out audit.md
`);
}
function main() {
    let values;
    try {
        const parsed = parseArgs({
            options: {
                dir: { type: 'string', default: '.' },
                logs: { type: 'string' },
                'monthly-spend': { type: 'string', default: '500' },
                out: { type: 'string' },
                json: { type: 'boolean', default: false },
                version: { type: 'boolean', short: 'v', default: false },
                help: { type: 'boolean', short: 'h', default: false },
            },
            allowPositionals: true,
        });
        values = parsed.values;
    }
    catch (err) {
        console.error(`Error: ${err.message}`);
        printHelp();
        process.exit(1);
    }
    if (values.help) {
        printHelp();
        process.exit(0);
    }
    if (values.version) {
        console.log(CLI_VERSION);
        process.exit(0);
    }
    const targetDir = path.resolve(String(values.dir || '.'));
    if (!fs.existsSync(targetDir)) {
        console.error(`Error: target directory does not exist: ${targetDir}`);
        process.exit(1);
    }
    const monthlySpend = Number(values['monthly-spend']);
    if (!Number.isFinite(monthlySpend) || monthlySpend <= 0) {
        console.error(`Error: --monthly-spend must be a positive number.`);
        process.exit(1);
    }
    const report = runAudit({
        dir: targetDir,
        logs: typeof values.logs === 'string' ? values.logs : undefined,
        monthlySpend,
    });
    if (typeof values.out === 'string' && values.out.trim()) {
        const outPath = path.resolve(values.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, renderMarkdownReport(report), 'utf8');
    }
    if (values.json) {
        console.log(JSON.stringify(report, null, 2));
    }
    else {
        console.log(renderTerminalReport(report));
        if (typeof values.out === 'string' && values.out.trim()) {
            console.log(`Markdown report written to ${path.resolve(values.out)}`);
        }
    }
}
main();
