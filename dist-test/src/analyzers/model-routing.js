import { estimateEntryCostUsd, lookupModelPricing } from '../pricing.js';
import { estimateTokens } from '../tokenizer.js';
const SIMPLE_TASK_HINT = /\b(summarize|summary|format|lint|typo|commit message|rename|translate|classify|extract|json|convert|title|one-liner|short)\b/i;
function isSimpleEligibleTurn(entry) {
    if (entry.hasToolCalls)
        return false;
    const userMessages = entry.messages.filter((m) => m.role === 'user');
    const lastUserText = userMessages.length > 0 ? userMessages[userMessages.length - 1].content : '';
    const lastUserTokens = estimateTokens(lastUserText);
    const isShortPrompt = lastUserTokens > 0 && lastUserTokens <= 140;
    const isShortOutput = entry.outputTokens <= 300;
    const isSimpleKeyword = SIMPLE_TASK_HINT.test(lastUserText);
    // Eligible if prompt & output are compact, or explicitly a mechanical task without huge output
    return (isShortPrompt && isShortOutput) || (isSimpleKeyword && entry.outputTokens <= 500);
}
export function analyzeModelRouting(entries) {
    if (entries.length === 0) {
        return {
            id: 'overprovisioned-models',
            title: 'Over-Provisioned Frontier Models',
            severity: 'PASS',
            scorePenalty: 0,
            estimatedWastePct: 0,
            summary: 'No JSONL API/conversation logs found to audit model routing.',
            recommendation: 'Pass --logs <path-to-jsonl> to detect simple calls hitting Opus / GPT-4o / o1.',
            details: [],
            metrics: { entriesChecked: 0, premiumCalls: 0, downgradeableCalls: 0 },
        };
    }
    let totalCostUsd = 0;
    let potentialSavingsUsd = 0;
    let premiumCalls = 0;
    let downgradeableCalls = 0;
    const modelBreakdown = new Map();
    for (const entry of entries) {
        const pricing = lookupModelPricing(entry.model);
        const actualCost = estimateEntryCostUsd(entry.model, entry.inputTokens, entry.outputTokens, entry.cacheReadTokens);
        totalCostUsd += actualCost;
        if (pricing.tier === 'premium') {
            premiumCalls++;
            const stats = modelBreakdown.get(entry.model) ?? {
                total: 0,
                downgradeable: 0,
                alt: pricing.recommendedBudgetAlternative,
            };
            stats.total++;
            if (isSimpleEligibleTurn(entry)) {
                downgradeableCalls++;
                stats.downgradeable++;
                const altCost = (entry.inputTokens / 1_000_000) * pricing.alternativeInputPer1M +
                    (entry.outputTokens / 1_000_000) * pricing.alternativeOutputPer1M;
                potentialSavingsUsd += Math.max(0, actualCost - altCost);
            }
            modelBreakdown.set(entry.model, stats);
        }
    }
    if (downgradeableCalls === 0) {
        return {
            id: 'overprovisioned-models',
            title: 'Over-Provisioned Frontier Models',
            severity: 'PASS',
            scorePenalty: 0,
            estimatedWastePct: 0,
            summary: `Audited ${entries.length} calls (${premiumCalls} premium) — no trivial turns over-routed to frontier models.`,
            recommendation: 'Keep routing mechanical/short requests to Haiku / Mini / Flash tiers.',
            details: [],
            metrics: { entriesChecked: entries.length, premiumCalls, downgradeableCalls: 0 },
        };
    }
    const downgradeRatio = downgradeableCalls / Math.max(1, entries.length);
    const costSavingsRatio = totalCostUsd > 0 ? potentialSavingsUsd / totalCostUsd : downgradeRatio * 0.6;
    const estimatedWastePct = Number(Math.min(0.28, Math.max(0.05, costSavingsRatio * 0.85)).toFixed(3));
    const severity = downgradeRatio >= 0.25 || costSavingsRatio >= 0.2
        ? 'HIGH'
        : downgradeRatio >= 0.1
            ? 'MEDIUM'
            : 'LOW';
    const details = Array.from(modelBreakdown.entries())
        .filter(([, s]) => s.downgradeable > 0)
        .map(([model, s]) => ({
        label: model,
        value: `${s.downgradeable}/${s.total} calls look simple -> route to ${s.alt}`,
    }));
    details.push({
        label: 'Logged cost delta',
        value: `$${potentialSavingsUsd.toFixed(4)} saveable out of $${totalCostUsd.toFixed(4)} logged (${(costSavingsRatio * 100).toFixed(0)}%)`,
    });
    return {
        id: 'overprovisioned-models',
        title: 'Over-Provisioned Frontier Models',
        severity,
        scorePenalty: severity === 'HIGH' ? 22 : severity === 'MEDIUM' ? 12 : 6,
        estimatedWastePct,
        summary: `${downgradeableCalls}/${entries.length} calls (${(downgradeRatio * 100).toFixed(0)}%) sent short/mechanical tasks to premium models (Opus/GPT-4o/o1).`,
        recommendation: 'Add rule-based model routing: send short formatting, summarization, commit messages, and simple edits to Haiku / GPT-4o-mini / Flash (5x–20x cheaper).',
        details,
        metrics: {
            entriesChecked: entries.length,
            premiumCalls,
            downgradeableCalls,
            loggedSavingsPct: Number((costSavingsRatio * 100).toFixed(1)),
        },
    };
}
