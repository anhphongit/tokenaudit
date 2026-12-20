import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens, formatTokens } from '../tokenizer.js';
const ALWAYS_LOADED_FILES = [
    'CLAUDE.md',
    'AGENTS.md',
    '.cursorrules',
    '.windsurfrules',
    '.clinerules',
    '.github/copilot-instructions.md',
    '.claude/CLAUDE.md',
];
const PROMPT_DIRS = ['.cursor/rules', 'prompts', '.claude/rules'];
const FILE_WARN_TOKENS = 1200;
const FILE_CRIT_TOKENS = 2500;
const TOTAL_WARN_TOKENS = 2500;
const TOTAL_CRIT_TOKENS = 5000;
function collectPromptFiles(rootDir) {
    const found = new Map();
    const tryRead = (absPath) => {
        try {
            const stat = fs.statSync(absPath);
            if (!stat.isFile() || stat.size > 2 * 1024 * 1024)
                return;
            const content = fs.readFileSync(absPath, 'utf8');
            const relPath = path.relative(rootDir, absPath) || path.basename(absPath);
            if (found.has(relPath))
                return;
            found.set(relPath, {
                relPath,
                tokens: estimateTokens(content),
                lines: content.split(/\r?\n/).length,
            });
        }
        catch {
            // ignore missing/unreadable
        }
    };
    for (const rel of ALWAYS_LOADED_FILES) {
        tryRead(path.join(rootDir, rel));
    }
    // Also check top-level system-prompt* files
    try {
        for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
            if (entry.isFile() && /^system[-_]?prompt.*\.(md|txt)$/i.test(entry.name)) {
                tryRead(path.join(rootDir, entry.name));
            }
        }
    }
    catch {
        // ignore
    }
    for (const relDir of PROMPT_DIRS) {
        const absDir = path.join(rootDir, relDir);
        try {
            if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory())
                continue;
            for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
                if (entry.isFile() && /\.(md|mdc|txt)$/i.test(entry.name)) {
                    tryRead(path.join(absDir, entry.name));
                }
            }
        }
        catch {
            // ignore
        }
    }
    return Array.from(found.values()).sort((a, b) => b.tokens - a.tokens);
}
export function analyzeContextFiles(rootDir) {
    const files = collectPromptFiles(rootDir);
    const totalTokens = files.reduce((sum, f) => sum + f.tokens, 0);
    const bloatedFiles = files.filter((f) => f.tokens >= FILE_WARN_TOKENS);
    const criticalFiles = files.filter((f) => f.tokens >= FILE_CRIT_TOKENS);
    if (files.length === 0) {
        return {
            id: 'bloated-context-files',
            title: 'Always-Loaded Context & Prompt Files',
            severity: 'PASS',
            scorePenalty: 0,
            estimatedWastePct: 0,
            summary: 'No bloated CLAUDE.md, .cursorrules, or system prompt files detected.',
            recommendation: 'Keep future repo instruction files under ~1,000 tokens and link to on-demand docs.',
            details: [],
            metrics: { filesScanned: 0, totalContextTokens: 0, bloatedFileCount: 0 },
        };
    }
    const details = files.slice(0, 6).map((f) => ({
        label: f.relPath,
        value: `~${formatTokens(f.tokens)} tokens (${f.lines} lines)${f.tokens >= FILE_CRIT_TOKENS
            ? ' [CRITICAL]'
            : f.tokens >= FILE_WARN_TOKENS
                ? ' [BLOATED]'
                : ''}`,
        path: f.relPath,
    }));
    if (totalTokens >= TOTAL_CRIT_TOKENS || criticalFiles.length > 0) {
        const excessTokens = Math.max(0, totalTokens - 1200);
        // Assume ~1,500 turns/month across active coding sessions
        const monthlyWastedTokens = excessTokens * 1500;
        const wastePct = Math.min(0.18, 0.08 + (excessTokens / 10000) * 0.1);
        return {
            id: 'bloated-context-files',
            title: 'Always-Loaded Context & Prompt Files',
            severity: 'HIGH',
            scorePenalty: 22,
            estimatedWastePct: Number(wastePct.toFixed(3)),
            summary: `Found ${files.length} context file(s) totaling ~${formatTokens(totalTokens)} tokens injected on every turn (~${formatTokens(monthlyWastedTokens)} excess tokens/mo at 1,500 turns).`,
            recommendation: 'Trim CLAUDE.md / .cursorrules to <= 800 tokens of high-signal rules. Move architecture notes, API schemas, and examples to on-demand docs loaded only when needed.',
            details,
            metrics: {
                filesScanned: files.length,
                totalContextTokens: totalTokens,
                bloatedFileCount: bloatedFiles.length,
                estimatedMonthlyExcessTokens: monthlyWastedTokens,
            },
        };
    }
    if (totalTokens >= TOTAL_WARN_TOKENS || bloatedFiles.length > 0) {
        const excessTokens = Math.max(0, totalTokens - 1000);
        const wastePct = Math.min(0.1, 0.04 + (excessTokens / 8000) * 0.06);
        return {
            id: 'bloated-context-files',
            title: 'Always-Loaded Context & Prompt Files',
            severity: 'MEDIUM',
            scorePenalty: 12,
            estimatedWastePct: Number(wastePct.toFixed(3)),
            summary: `${bloatedFiles.length} context file(s) exceed recommended 1.2k-token budget (total ~${formatTokens(totalTokens)} tokens loaded every turn).`,
            recommendation: 'Condense verbose prose into terse bullet rules and split task-specific rules into scoped files.',
            details,
            metrics: {
                filesScanned: files.length,
                totalContextTokens: totalTokens,
                bloatedFileCount: bloatedFiles.length,
            },
        };
    }
    return {
        id: 'bloated-context-files',
        title: 'Always-Loaded Context & Prompt Files',
        severity: 'PASS',
        scorePenalty: 0,
        estimatedWastePct: 0,
        summary: `${files.length} context file(s) totaling ~${formatTokens(totalTokens)} tokens — within lean budget.`,
        recommendation: 'Good discipline. Add a pre-commit token check so prompt files stay lean.',
        details,
        metrics: {
            filesScanned: files.length,
            totalContextTokens: totalTokens,
            bloatedFileCount: 0,
        },
    };
}
