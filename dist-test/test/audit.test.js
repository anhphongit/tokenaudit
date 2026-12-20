import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { analyzeContextFiles, analyzeContextSnowball, analyzeIgnoreNoise, analyzeModelRouting, analyzeUncachedPrompts, estimateSavings, renderMarkdownReport, renderTerminalReport, runAudit, } from '../src/index.js';
function makeTempDir(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}
function buildLongSystemPrompt() {
    return ('You are an expert senior full-stack TypeScript engineer working on an enterprise monorepo. ' +
        'Follow every single architectural guideline, API contract, schema validation rule, error handling convention, ' +
        'and deployment checklist in strict detail.\n').repeat(25);
}
describe('tokenaudit analyzers', () => {
    it('flags bloated CLAUDE.md and .cursorrules files', () => {
        const dir = makeTempDir('tokenaudit-ctx-');
        try {
            const bloated = '# Coding Rules\n' + 'Always validate inputs and check edge cases thoroughly.\n'.repeat(280);
            fs.writeFileSync(path.join(dir, 'CLAUDE.md'), bloated, 'utf8');
            fs.writeFileSync(path.join(dir, '.cursorrules'), bloated.slice(0, 6000), 'utf8');
            const res = analyzeContextFiles(dir);
            assert.equal(res.severity, 'HIGH');
            assert.ok(res.scorePenalty >= 20);
            assert.ok(res.estimatedWastePct > 0.08);
            assert.equal(res.metrics.filesScanned, 2);
        }
        finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('passes lean CLAUDE.md within budget', () => {
        const dir = makeTempDir('tokenaudit-ctx-clean-');
        try {
            fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Rules\n- Keep functions small.\n- Run npm test.\n', 'utf8');
            const res = analyzeContextFiles(dir);
            assert.equal(res.severity, 'PASS');
            assert.equal(res.scorePenalty, 0);
            assert.equal(res.estimatedWastePct, 0);
        }
        finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('detects missing .cursorignore and unignored lockfiles / large dumps', () => {
        const dir = makeTempDir('tokenaudit-noise-');
        try {
            fs.writeFileSync(path.join(dir, 'package-lock.json'), '{"a":1}\n'.repeat(3000), 'utf8');
            fs.writeFileSync(path.join(dir, 'export.csv'), 'id,name,email\n'.repeat(6000), 'utf8');
            fs.mkdirSync(path.join(dir, 'dist'));
            const res = analyzeIgnoreNoise(dir);
            assert.equal(res.severity, 'HIGH');
            assert.equal(res.metrics.hasCursorIgnore, 0);
            assert.ok(Number(res.metrics.noiseItemCount) >= 3);
        }
        finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('passes when .gitignore and .cursorignore exclude noise', () => {
        const dir = makeTempDir('tokenaudit-noise-clean-');
        try {
            fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\ndist/\n*.csv\n', 'utf8');
            fs.writeFileSync(path.join(dir, '.cursorignore'), 'package-lock.json\ndist/\n*.csv\n', 'utf8');
            fs.writeFileSync(path.join(dir, 'package-lock.json'), '{"a":1}\n'.repeat(3000), 'utf8');
            fs.mkdirSync(path.join(dir, 'dist'));
            const res = analyzeIgnoreNoise(dir);
            assert.equal(res.severity, 'PASS');
            assert.equal(res.metrics.noiseItemCount, 0);
        }
        finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('detects repeated uncached system prompts in JSONL entries', () => {
        const sys = buildLongSystemPrompt();
        const entries = Array.from({ length: 8 }, (_, i) => ({
            sourceFile: 'usage.jsonl',
            sessionId: 'sess-1',
            lineNumber: i + 1,
            model: 'claude-3-5-sonnet-20241022',
            systemPrompt: sys,
            messages: [{ role: 'user', content: `Task ${i}` }],
            inputTokens: 2500,
            outputTokens: 200,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            hasToolCalls: false,
        }));
        const res = analyzeUncachedPrompts(entries);
        assert.equal(res.severity, 'HIGH');
        assert.equal(res.metrics.repeatedUncachedCalls, 7);
        assert.ok(res.estimatedWastePct >= 0.1);
    });
    it('passes when system prompts hit prompt cache', () => {
        const sys = buildLongSystemPrompt();
        const entries = Array.from({ length: 6 }, (_, i) => ({
            sourceFile: 'usage.jsonl',
            sessionId: 'sess-cached',
            lineNumber: i + 1,
            model: 'claude-sonnet-4',
            systemPrompt: sys,
            messages: [{ role: 'user', content: `Task ${i}` }],
            inputTokens: 2500,
            outputTokens: 200,
            cacheReadTokens: i === 0 ? 0 : 1800,
            cacheWriteTokens: i === 0 ? 1800 : 0,
            hasToolCalls: false,
        }));
        const res = analyzeUncachedPrompts(entries);
        assert.equal(res.severity, 'PASS');
        assert.equal(res.metrics.repeatedUncachedCalls, 0);
    });
    it('flags over-provisioned Opus / GPT-4o calls on short mechanical prompts', () => {
        const entries = [
            {
                sourceFile: 'usage.jsonl',
                sessionId: 's1',
                lineNumber: 1,
                model: 'claude-3-opus-20240229',
                systemPrompt: '',
                messages: [{ role: 'user', content: 'Write a 1-line commit message for fixing a typo.' }],
                inputTokens: 1200,
                outputTokens: 45,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
                hasToolCalls: false,
            },
            {
                sourceFile: 'usage.jsonl',
                sessionId: 's1',
                lineNumber: 2,
                model: 'gpt-4o',
                systemPrompt: '',
                messages: [{ role: 'user', content: 'Format this JSON object cleanly.' }],
                inputTokens: 900,
                outputTokens: 80,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
                hasToolCalls: false,
            },
            {
                sourceFile: 'usage.jsonl',
                sessionId: 's1',
                lineNumber: 3,
                model: 'claude-3-opus-20240229',
                systemPrompt: '',
                messages: [{ role: 'user', content: 'Refactor auth middleware across 5 services.' }],
                inputTokens: 18000,
                outputTokens: 1400,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
                hasToolCalls: true,
            },
        ];
        const res = analyzeModelRouting(entries);
        assert.equal(res.severity, 'HIGH');
        assert.equal(res.metrics.downgradeableCalls, 2);
        assert.ok(res.estimatedWastePct > 0.05);
    });
    it('detects context snowballing on long unreset sessions', () => {
        const entries = Array.from({ length: 24 }, (_, i) => ({
            sourceFile: 'usage.jsonl',
            sessionId: 'marathon-session',
            lineNumber: i + 1,
            model: 'claude-sonnet-4',
            systemPrompt: '',
            messages: [{ role: 'user', content: `Step ${i}` }],
            inputTokens: 3000 + i * 2200,
            outputTokens: 300,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            hasToolCalls: false,
        }));
        const res = analyzeContextSnowball(entries);
        assert.equal(res.severity, 'HIGH');
        assert.equal(res.metrics.snowballSessions, 1);
        assert.equal(res.metrics.maxSessionTurns, 24);
        assert.ok(Number(res.metrics.peakInputTokens) > 50_000);
    });
    it('caps combined estimated savings realistically and calculates payback days', () => {
        const fakeAnalyzers = [
            { id: 'bloated-context-files', title: '1', severity: 'HIGH', scorePenalty: 20, estimatedWastePct: 0.2, summary: '', recommendation: '', details: [], metrics: {} },
            { id: 'missing-ignore-noise', title: '2', severity: 'HIGH', scorePenalty: 20, estimatedWastePct: 0.15, summary: '', recommendation: '', details: [], metrics: {} },
            { id: 'uncached-system-prompts', title: '3', severity: 'HIGH', scorePenalty: 20, estimatedWastePct: 0.25, summary: '', recommendation: '', details: [], metrics: {} },
            { id: 'overprovisioned-models', title: '4', severity: 'HIGH', scorePenalty: 20, estimatedWastePct: 0.25, summary: '', recommendation: '', details: [], metrics: {} },
            { id: 'context-snowballing', title: '5', severity: 'HIGH', scorePenalty: 20, estimatedWastePct: 0.2, summary: '', recommendation: '', details: [], metrics: {} },
        ];
        const savings = estimateSavings(fakeAnalyzers, 1200);
        assert.ok(savings.wastePercentExpected <= 62);
        assert.ok(savings.monthlySavingsExpectedUsd > 400);
        assert.ok(savings.proKitPaybackDays >= 1 && savings.proKitPaybackDays <= 3);
    });
});
describe('tokenaudit CLI end-to-end', () => {
    it('audits sample-bloated fixture in < 2 seconds and outputs terminal + markdown reports', () => {
        const fixtureDir = path.resolve(import.meta.dirname, '../../fixtures/sample-bloated');
        const outFile = path.join(os.tmpdir(), `tokenaudit-e2e-${Date.now()}.md`);
        const binPath = path.resolve(import.meta.dirname, '../../dist/bin.js');
        try {
            const start = Date.now();
            const stdout = execFileSync(process.execPath, [binPath, '--dir', fixtureDir, '--monthly-spend', '1200', '--out', outFile], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
            const elapsed = Date.now() - start;
            assert.ok(elapsed < 2000, `CLI took ${elapsed}ms, expected < 2000ms`);
            assert.match(stdout, /TokenAudit v0\.1\.0/);
            assert.match(stdout, /Efficiency Score:/);
            assert.match(stdout, /Estimated Monthly Savings/);
            assert.match(stdout, /\[HIGH\]/);
            assert.ok(fs.existsSync(outFile), 'Markdown output file should be written');
            const md = fs.readFileSync(outFile, 'utf8');
            assert.match(md, /# TokenAudit Report/);
            assert.match(md, /\$1,200\.00\/month/);
            // Also verify library call directly
            const report = runAudit({ dir: fixtureDir, monthlySpend: 1200 });
            assert.ok(report.score < 50);
            assert.ok(report.logEntriesAnalyzed >= 20);
            assert.ok(renderTerminalReport(report).includes('TokenAudit'));
            assert.ok(renderMarkdownReport(report).includes('## Analyzer Findings'));
        }
        finally {
            if (fs.existsSync(outFile))
                fs.unlinkSync(outFile);
        }
    });
});
