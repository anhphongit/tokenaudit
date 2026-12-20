/**
 * Fast, zero-dependency token estimator calibrated for BPE tokenizers (cl100k_base / o200k_base / Claude).
 * Code and JSON tokenize denser (~3.4-3.6 chars/token) than English prose (~4.0 chars/token).
 */
export function estimateTokens(text) {
    if (!text)
        return 0;
    const trimmed = text.trim();
    if (!trimmed)
        return 0;
    // Detect code/JSON density by counting punctuation/symbols
    let symbolCount = 0;
    for (let i = 0; i < trimmed.length; i++) {
        const c = trimmed.charCodeAt(i);
        if ((c >= 33 && c <= 47) ||
            (c >= 58 && c <= 64) ||
            (c >= 91 && c <= 96) ||
            (c >= 123 && c <= 126)) {
            symbolCount++;
        }
    }
    const symbolRatio = symbolCount / trimmed.length;
    const charsPerToken = symbolRatio > 0.14 ? 3.4 : symbolRatio > 0.08 ? 3.7 : 4.0;
    return Math.max(1, Math.ceil(trimmed.length / charsPerToken));
}
export function estimateTokensFromBytes(bytes, isCodeLike = true) {
    if (bytes <= 0)
        return 0;
    return Math.ceil(bytes / (isCodeLike ? 3.5 : 4.0));
}
export function formatTokens(tokens) {
    if (tokens >= 1_000_000)
        return `${(tokens / 1_000_000).toFixed(2)}M`;
    if (tokens >= 1_000)
        return `${(tokens / 1_000).toFixed(1)}k`;
    return String(Math.round(tokens));
}
export function formatBytes(bytes) {
    if (bytes >= 1024 * 1024)
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}
