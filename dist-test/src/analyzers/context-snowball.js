import { formatTokens } from '../tokenizer.js';
const TURN_WARN_LIMIT = 15;
const TURN_HIGH_LIMIT = 22;
const INPUT_TOKEN_SPIKE = 25_000;
export function analyzeContextSnowball(entries) {
    if (entries.length === 0) {
        return {
            id: 'context-snowballing',
            title: 'Context Snowballing (Unreset Long Sessions)',
            severity: 'PASS',
            scorePenalty: 0,
            estimatedWastePct: 0,
            summary: 'No JSONL session logs found to check context snowballing.',
            recommendation: 'Start a fresh session or run /compact every ~12-15 turns when switching tasks.',
            details: [],
            metrics: { sessionsAnalyzed: 0, snowballSessions: 0, maxSessionTurns: 0, peakInputTokens: 0 },
        };
    }
    const sessions = new Map();
    for (const entry of entries) {
        const list = sessions.get(entry.sessionId) ?? [];
        list.push(entry);
        sessions.set(entry.sessionId, list);
    }
    let snowballSessions = 0;
    let maxSessionTurns = 0;
    let peakInputTokens = 0;
    let excessTailTokens = 0;
    let totalTokensAll = 0;
    const offenders = [];
    for (const [sessionId, list] of sessions.entries()) {
        const turns = list.length;
        if (turns > maxSessionTurns)
            maxSessionTurns = turns;
        let sessionPeak = 0;
        let sessionTail = 0;
        list.forEach((e, idx) => {
            totalTokensAll += e.inputTokens;
            if (e.inputTokens > sessionPeak)
                sessionPeak = e.inputTokens;
            if (e.inputTokens > peakInputTokens)
                peakInputTokens = e.inputTokens;
            // Tokens paid past turn 15 or above 25k/turn represent snowballing overhead
            if (idx >= TURN_WARN_LIMIT || e.inputTokens > INPUT_TOKEN_SPIKE) {
                sessionTail += Math.max(0, e.inputTokens - 8000);
            }
        });
        if (turns >= TURN_WARN_LIMIT || sessionPeak >= INPUT_TOKEN_SPIKE) {
            snowballSessions++;
            excessTailTokens += sessionTail;
            offenders.push({
                sessionId,
                turns,
                peakInput: sessionPeak,
                tailTokens: sessionTail,
            });
        }
    }
    if (snowballSessions === 0) {
        return {
            id: 'context-snowballing',
            title: 'Context Snowballing (Unreset Long Sessions)',
            severity: 'PASS',
            scorePenalty: 0,
            estimatedWastePct: 0,
            summary: `Analyzed ${sessions.size} session(s) (max ${maxSessionTurns} turns, peak ~${formatTokens(peakInputTokens)} input tokens) — no runaway sessions.`,
            recommendation: 'Great session hygiene. Continue resetting context between unrelated tasks.',
            details: [],
            metrics: {
                sessionsAnalyzed: sessions.size,
                snowballSessions: 0,
                maxSessionTurns,
                peakInputTokens,
            },
        };
    }
    offenders.sort((a, b) => b.tailTokens - a.tailTokens);
    const tailShare = totalTokensAll > 0 ? excessTailTokens / totalTokensAll : 0;
    const severity = maxSessionTurns >= TURN_HIGH_LIMIT || peakInputTokens >= 45_000 || tailShare >= 0.3
        ? 'HIGH'
        : 'MEDIUM';
    const estimatedWastePct = Number(Math.min(0.22, Math.max(0.05, tailShare * 0.6)).toFixed(3));
    const details = offenders.slice(0, 4).map((o) => ({
        label: `Session ${o.sessionId}`,
        value: `${o.turns} turns, peak ~${formatTokens(o.peakInput)} input tok/turn (~${formatTokens(o.tailTokens)} tail overhead)`,
    }));
    return {
        id: 'context-snowballing',
        title: 'Context Snowballing (Unreset Long Sessions)',
        severity,
        scorePenalty: severity === 'HIGH' ? 20 : 11,
        estimatedWastePct,
        summary: `${snowballSessions}/${sessions.size} session(s) snowballed up to ${maxSessionTurns} turns / ~${formatTokens(peakInputTokens)} input tokens per turn (quadratic O(N^2) cost growth).`,
        recommendation: 'Reset or /compact sessions every 12–15 turns, summarize state into a 20-line handoff note, and enforce max-context warnings in your proxy.',
        details,
        metrics: {
            sessionsAnalyzed: sessions.size,
            snowballSessions,
            maxSessionTurns,
            peakInputTokens,
            tailOverheadSharePct: Number((tailShare * 100).toFixed(1)),
        },
    };
}
