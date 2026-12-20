import crypto from 'node:crypto';
import { estimateTokens, formatTokens } from '../tokenizer.js';
const MIN_CACHEABLE_PROMPT_TOKENS = 400;
export function analyzeUncachedPrompts(entries) {
    if (entries.length === 0) {
        return {
            id: 'uncached-system-prompts',
            title: 'Uncached Repeated System Prompts',
            severity: 'PASS',
            scorePenalty: 0,
            estimatedWastePct: 0,
            summary: 'No JSONL API/conversation logs found to check prompt caching.',
            recommendation: 'Pass --logs <path-to-jsonl> to audit prompt cache hit rates across real API calls.',
            details: [],
            metrics: { entriesChecked: 0, repeatedUncachedCalls: 0, wastedTokens: 0 },
        };
    }
    const promptGroups = new Map();
    let totalInputTokens = 0;
    for (const entry of entries) {
        totalInputTokens += entry.inputTokens;
        if (!entry.systemPrompt)
            continue;
        const promptTokens = estimateTokens(entry.systemPrompt);
        if (promptTokens < MIN_CACHEABLE_PROMPT_TOKENS)
            continue;
        const hash = crypto
            .createHash('sha1')
            .update(entry.systemPrompt.trim())
            .digest('hex')
            .slice(0, 10);
        const existing = promptGroups.get(hash) ?? {
            tokens: promptTokens,
            totalCalls: 0,
            uncachedCalls: 0,
            cachedCalls: 0,
            preview: entry.systemPrompt.trim().replace(/\s+/g, ' ').slice(0, 68),
        };
        existing.totalCalls++;
        if (entry.cacheReadTokens > 0) {
            existing.cachedCalls++;
        }
        else {
            existing.uncachedCalls++;
        }
        promptGroups.set(hash, existing);
    }
    let repeatedUncachedCalls = 0;
    let uncachedRepeatedTokens = 0;
    const offenders = [];
    for (const [hash, group] of promptGroups.entries()) {
        // First call pays full write/input cost; repeats >= 2 without cache_read are wasted
        if (group.totalCalls >= 2 && group.uncachedCalls >= 2) {
            const repeats = group.uncachedCalls - 1;
            const wasted = repeats * group.tokens;
            repeatedUncachedCalls += repeats;
            uncachedRepeatedTokens += wasted;
            offenders.push({
                hash,
                tokens: group.tokens,
                repeats,
                wastedTokens: wasted,
                preview: group.preview,
            });
        }
    }
    offenders.sort((a, b) => b.wastedTokens - a.wastedTokens);
    if (repeatedUncachedCalls === 0) {
        return {
            id: 'uncached-system-prompts',
            title: 'Uncached Repeated System Prompts',
            severity: 'PASS',
            scorePenalty: 0,
            estimatedWastePct: 0,
            summary: `Checked ${entries.length} log entries — no repeated uncached system prompts >= ${MIN_CACHEABLE_PROMPT_TOKENS} tokens found.`,
            recommendation: 'Ensure cache_control breakpoints stay pinned at the end of static system prompts.',
            details: [],
            metrics: {
                entriesChecked: entries.length,
                repeatedUncachedCalls: 0,
                wastedTokens: 0,
            },
        };
    }
    const shareOfInput = totalInputTokens > 0 ? Math.min(1, uncachedRepeatedTokens / totalInputTokens) : 0;
    // Prompt caching cuts repeated prefix cost by ~75-90%
    const estimatedWastePct = Number(Math.min(0.24, Math.max(0.05, shareOfInput * 0.75)).toFixed(3));
    const severity = repeatedUncachedCalls >= 5 || shareOfInput >= 0.2
        ? 'HIGH'
        : repeatedUncachedCalls >= 2
            ? 'MEDIUM'
            : 'LOW';
    const details = offenders.slice(0, 4).map((o) => ({
        label: `Prompt #${o.hash} (~${formatTokens(o.tokens)} tok)`,
        value: `Sent uncached ${o.repeats + 1}x -> ~${formatTokens(o.wastedTokens)} cacheable tokens ("${o.preview}...")`,
    }));
    return {
        id: 'uncached-system-prompts',
        title: 'Uncached Repeated System Prompts',
        severity,
        scorePenalty: severity === 'HIGH' ? 22 : 12,
        estimatedWastePct,
        summary: `${repeatedUncachedCalls} repeated call(s) resent static system prompts without prompt caching (~${formatTokens(uncachedRepeatedTokens)} tokens, ${(shareOfInput * 100).toFixed(0)}% of logged input).`,
        recommendation: 'Enable Anthropic cache_control: { type: "ephemeral" } (90% off cached reads) or route via a caching proxy that keeps static prefixes deterministic.',
        details,
        metrics: {
            entriesChecked: entries.length,
            repeatedUncachedCalls,
            wastedTokens: uncachedRepeatedTokens,
            shareOfInputPct: Number((shareOfInput * 100).toFixed(1)),
        },
    };
}
