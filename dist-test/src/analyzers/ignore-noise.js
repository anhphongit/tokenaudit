import fs from 'node:fs';
import path from 'node:path';
import { estimateTokensFromBytes, formatBytes, formatTokens } from '../tokenizer.js';
const NOISY_DIR_NAMES = new Set([
    'node_modules',
    'dist',
    'build',
    '.next',
    'out',
    'coverage',
    'vendor',
    '.venv',
    '__pycache__',
    'target',
]);
const LOCKFILES = new Set([
    'package-lock.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'cargo.lock',
    'poetry.lock',
    'composer.lock',
    'gemfile.lock',
]);
const LARGE_DATA_EXTS = new Set(['.csv', '.sql', '.tsv', '.xml', '.svg', '.json', '.jsonl', '.log']);
const BINARY_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.mov', '.pdf', '.zip']);
function readIgnoreLines(filePath) {
    try {
        if (!fs.existsSync(filePath))
            return [];
        return fs
            .readFileSync(filePath, 'utf8')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith('#'));
    }
    catch {
        return [];
    }
}
function patternMatchesName(patterns, relPath, baseName) {
    const lowerRel = relPath.toLowerCase();
    const lowerBase = baseName.toLowerCase();
    for (const raw of patterns) {
        const p = raw.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
        if (!p)
            continue;
        if (p === lowerBase || p === lowerRel)
            return true;
        if (p.startsWith('*.') && lowerBase.endsWith(p.slice(1)))
            return true;
        if (lowerRel.startsWith(`${p}/`) || lowerRel.includes(`/${p}/`))
            return true;
    }
    return false;
}
export function analyzeIgnoreNoise(rootDir) {
    const gitignorePath = path.join(rootDir, '.gitignore');
    const cursorignorePath = path.join(rootDir, '.cursorignore');
    const claudeignorePath = path.join(rootDir, '.claudeignore');
    const hasCursorIgnore = fs.existsSync(cursorignorePath);
    const hasGitIgnore = fs.existsSync(gitignorePath);
    const gitPatterns = readIgnoreLines(gitignorePath);
    const aiIgnorePatterns = [
        ...readIgnoreLines(cursorignorePath),
        ...readIgnoreLines(claudeignorePath),
    ];
    const allIgnorePatterns = [...gitPatterns, ...aiIgnorePatterns];
    const noiseItems = [];
    let visited = 0;
    const MAX_VISITS = 1500;
    const walk = (dir, depth) => {
        if (depth > 4 || visited >= MAX_VISITS)
            return;
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            if (visited >= MAX_VISITS)
                break;
            visited++;
            if (entry.name === '.git')
                continue;
            const absPath = path.join(dir, entry.name);
            const relPath = path.relative(rootDir, absPath);
            const lowerName = entry.name.toLowerCase();
            if (entry.isDirectory()) {
                if (NOISY_DIR_NAMES.has(entry.name)) {
                    const isIgnored = patternMatchesName(allIgnorePatterns, relPath, entry.name);
                    if (!isIgnored) {
                        // Estimate directory footprint quickly without walking all of node_modules
                        noiseItems.push({
                            relPath: `${relPath}/`,
                            reason: 'Unignored build/dependency directory',
                            bytes: 500_000,
                            estTokens: 120_000,
                        });
                    }
                    continue; // Never recurse into noisy dirs
                }
                walk(absPath, depth + 1);
            }
            else if (entry.isFile()) {
                let size = 0;
                try {
                    size = fs.statSync(absPath).size;
                }
                catch {
                    continue;
                }
                const isAiIgnored = patternMatchesName(aiIgnorePatterns, relPath, entry.name);
                const isAnyIgnored = patternMatchesName(allIgnorePatterns, relPath, entry.name);
                if (LOCKFILES.has(lowerName) && !isAiIgnored && size > 10_000) {
                    noiseItems.push({
                        relPath,
                        reason: 'Lockfile not excluded in .cursorignore/.claudeignore',
                        bytes: size,
                        estTokens: estimateTokensFromBytes(size, true),
                    });
                    continue;
                }
                if (/(\.min\.js|\.min\.css|\.bundle\.js|\.map)$/i.test(lowerName) && !isAnyIgnored && size > 15_000) {
                    noiseItems.push({
                        relPath,
                        reason: 'Minified/generated bundle not ignored',
                        bytes: size,
                        estTokens: estimateTokensFromBytes(size, true),
                    });
                    continue;
                }
                const ext = path.extname(lowerName);
                if (LARGE_DATA_EXTS.has(ext) && !isAnyIgnored && size > 50_000) {
                    noiseItems.push({
                        relPath,
                        reason: `Large ${ext} data/dump file exposed to AI indexing`,
                        bytes: size,
                        estTokens: estimateTokensFromBytes(size, true),
                    });
                    continue;
                }
                if (BINARY_MEDIA_EXTS.has(ext) && !isAiIgnored && size > 250_000) {
                    noiseItems.push({
                        relPath,
                        reason: `Large binary/media asset (${ext})`,
                        bytes: size,
                        estTokens: 2000,
                    });
                }
            }
        }
    };
    walk(rootDir, 0);
    noiseItems.sort((a, b) => b.estTokens - a.estTokens);
    const totalNoiseBytes = noiseItems.reduce((s, i) => s + i.bytes, 0);
    const totalNoiseTokens = noiseItems.reduce((s, i) => s + i.estTokens, 0);
    const details = [];
    if (!hasCursorIgnore) {
        details.push({
            label: 'Missing .cursorignore',
            value: 'AI editors index lockfiles, generated files, and large datasets by default',
        });
    }
    if (!hasGitIgnore) {
        details.push({
            label: 'Missing .gitignore',
            value: 'Build artifacts and dependency folders are not ignored',
        });
    }
    for (const item of noiseItems.slice(0, 6)) {
        details.push({
            label: item.relPath,
            value: `${formatBytes(item.bytes)} (~${formatTokens(item.estTokens)} tokens) — ${item.reason}`,
            path: item.relPath,
        });
    }
    if (noiseItems.length >= 3 || totalNoiseTokens >= 100_000) {
        return {
            id: 'missing-ignore-noise',
            title: 'Unignored Repo Noise (.gitignore / .cursorignore)',
            severity: 'HIGH',
            scorePenalty: 18,
            estimatedWastePct: 0.11,
            summary: `Found ${noiseItems.length} high-token noise target(s) (~${formatTokens(totalNoiseTokens)} indexable tokens)${!hasCursorIgnore ? ' and no .cursorignore file' : ''}.`,
            recommendation: 'Add a strict .cursorignore (and .claudeignore) excluding lockfiles, dist/build outputs, fixtures, CSV/SQL dumps, and minified bundles.',
            details,
            metrics: {
                hasGitIgnore: hasGitIgnore ? 1 : 0,
                hasCursorIgnore: hasCursorIgnore ? 1 : 0,
                noiseItemCount: noiseItems.length,
                totalNoiseBytes,
                totalNoiseTokens,
            },
        };
    }
    if (!hasCursorIgnore || noiseItems.length > 0) {
        return {
            id: 'missing-ignore-noise',
            title: 'Unignored Repo Noise (.gitignore / .cursorignore)',
            severity: 'MEDIUM',
            scorePenalty: 9,
            estimatedWastePct: 0.05,
            summary: !hasCursorIgnore
                ? `No .cursorignore found (${noiseItems.length} noise item(s) detected, ~${formatTokens(totalNoiseTokens)} tokens).`
                : `${noiseItems.length} unignored noise file(s) (~${formatTokens(totalNoiseTokens)} tokens).`,
            recommendation: 'Create .cursorignore excluding lockfiles, generated code, and large data files so agent search tools never ingest them.',
            details,
            metrics: {
                hasGitIgnore: hasGitIgnore ? 1 : 0,
                hasCursorIgnore: hasCursorIgnore ? 1 : 0,
                noiseItemCount: noiseItems.length,
                totalNoiseBytes,
                totalNoiseTokens,
            },
        };
    }
    return {
        id: 'missing-ignore-noise',
        title: 'Unignored Repo Noise (.gitignore / .cursorignore)',
        severity: 'PASS',
        scorePenalty: 0,
        estimatedWastePct: 0,
        summary: 'Both .gitignore and .cursorignore are configured; no unignored high-token noise found.',
        recommendation: 'Keep ignore rules updated whenever adding generated assets or test datasets.',
        details: [],
        metrics: {
            hasGitIgnore: 1,
            hasCursorIgnore: 1,
            noiseItemCount: 0,
            totalNoiseBytes: 0,
            totalNoiseTokens: 0,
        },
    };
}
