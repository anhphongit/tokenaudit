import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from './tokenizer.js';
const SKIP_DIRS = new Set([
    'node_modules',
    '.git',
    'dist',
    'build',
    '.next',
    'coverage',
    'vendor',
    '.venv',
    '__pycache__',
]);
function extractTextContent(content) {
    if (typeof content === 'string')
        return content;
    if (Array.isArray(content)) {
        return content
            .map((part) => {
            if (typeof part === 'string')
                return part;
            if (part && typeof part === 'object') {
                const obj = part;
                if (typeof obj.text === 'string')
                    return obj.text;
                if (typeof obj.content === 'string')
                    return obj.content;
            }
            return '';
        })
            .filter(Boolean)
            .join('\n');
    }
    return '';
}
function normalizeRole(role) {
    if (role === 'system' || role === 'developer')
        return 'system';
    if (role === 'user')
        return 'user';
    if (role === 'assistant')
        return 'assistant';
    if (role === 'tool')
        return 'tool';
    return 'unknown';
}
function parseLineToEntry(rawLine, sourceFile, lineNumber) {
    const trimmed = rawLine.trim();
    if (!trimmed || !trimmed.startsWith('{'))
        return null;
    let obj;
    try {
        obj = JSON.parse(trimmed);
    }
    catch {
        return null;
    }
    // Support OpenAI/Anthropic request logs AND Claude Code transcript entries
    const nestedMsg = obj.message && typeof obj.message === 'object'
        ? obj.message
        : null;
    const model = (typeof obj.model === 'string' && obj.model) ||
        (nestedMsg && typeof nestedMsg.model === 'string' && nestedMsg.model) ||
        '';
    const usage = (obj.usage && typeof obj.usage === 'object'
        ? obj.usage
        : null) ||
        (nestedMsg?.usage && typeof nestedMsg.usage === 'object'
            ? nestedMsg.usage
            : null);
    let systemPrompt = '';
    if (obj.system) {
        systemPrompt = extractTextContent(obj.system);
    }
    else if (typeof obj.system_prompt === 'string') {
        systemPrompt = obj.system_prompt;
    }
    const messages = [];
    let hasToolCalls = false;
    if (Array.isArray(obj.messages)) {
        for (const m of obj.messages) {
            if (!m || typeof m !== 'object')
                continue;
            const mObj = m;
            const role = normalizeRole(mObj.role);
            const content = extractTextContent(mObj.content);
            if (role === 'system' && !systemPrompt) {
                systemPrompt = content;
            }
            if (Array.isArray(mObj.tool_calls) ||
                role === 'tool' ||
                (Array.isArray(mObj.content) &&
                    mObj.content.some((p) => p &&
                        typeof p === 'object' &&
                        (p.type === 'tool_use' ||
                            p.type === 'tool_result')))) {
                hasToolCalls = true;
            }
            messages.push({ role, content });
        }
    }
    else if (nestedMsg) {
        const role = normalizeRole(nestedMsg.role ?? obj.type);
        const content = extractTextContent(nestedMsg.content);
        if (role === 'system' && !systemPrompt)
            systemPrompt = content;
        if (Array.isArray(nestedMsg.content) &&
            nestedMsg.content.some((p) => p &&
                typeof p === 'object' &&
                (p.type === 'tool_use' ||
                    p.type === 'tool_result'))) {
            hasToolCalls = true;
        }
        messages.push({ role, content });
    }
    else if (typeof obj.prompt === 'string') {
        messages.push({ role: 'user', content: obj.prompt });
    }
    if (Array.isArray(obj.tools) && obj.tools.length > 0 && messages.length > 0) {
        // Presence of tools alone doesn't mean the turn used tools, only actual calls or explicit flag
        if (obj.tool_calls || obj.stop_reason === 'tool_use') {
            hasToolCalls = true;
        }
    }
    // Skip lines that don't look like LLM log entries at all
    if (!model && !usage && messages.length === 0 && !systemPrompt) {
        return null;
    }
    const promptDetails = usage?.prompt_tokens_details && typeof usage.prompt_tokens_details === 'object'
        ? usage.prompt_tokens_details
        : null;
    const rawInputTokens = Number(usage?.input_tokens ?? usage?.prompt_tokens ?? 0) || 0;
    const rawOutputTokens = Number(usage?.output_tokens ?? usage?.completion_tokens ?? 0) || 0;
    const cacheReadTokens = Number(usage?.cache_read_input_tokens ??
        promptDetails?.cached_tokens ??
        usage?.cached_tokens ??
        0) || 0;
    const cacheWriteTokens = Number(usage?.cache_creation_input_tokens ?? 0) || 0;
    const estimatedInput = rawInputTokens > 0
        ? rawInputTokens
        : estimateTokens(systemPrompt) +
            messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
    const estimatedOutput = rawOutputTokens > 0
        ? rawOutputTokens
        : typeof obj.completion === 'string'
            ? estimateTokens(obj.completion)
            : 0;
    const sessionId = (typeof obj.session_id === 'string' && obj.session_id) ||
        (typeof obj.sessionId === 'string' && obj.sessionId) ||
        (typeof obj.conversation_id === 'string' && obj.conversation_id) ||
        path.basename(sourceFile);
    const timestamp = typeof obj.timestamp === 'string'
        ? obj.timestamp
        : typeof obj.created_at === 'string'
            ? obj.created_at
            : undefined;
    return {
        sourceFile,
        sessionId,
        lineNumber,
        timestamp,
        model: model || 'unknown',
        systemPrompt,
        messages,
        inputTokens: estimatedInput,
        outputTokens: estimatedOutput,
        cacheReadTokens,
        cacheWriteTokens,
        hasToolCalls,
    };
}
export function discoverLogFiles(rootDir, explicitLogsPath) {
    const results = new Set();
    const addIfJsonl = (filePath) => {
        const ext = path.extname(filePath).toLowerCase();
        if (ext === '.jsonl' || ext === '.ndjson') {
            results.add(path.resolve(filePath));
        }
    };
    const walk = (dir, depth) => {
        if (depth > 4 || results.size >= 50)
            return;
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            if (results.size >= 50)
                break;
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (SKIP_DIRS.has(entry.name))
                    continue;
                walk(fullPath, depth + 1);
            }
            else if (entry.isFile()) {
                addIfJsonl(fullPath);
            }
        }
    };
    if (explicitLogsPath) {
        const resolved = path.resolve(explicitLogsPath);
        if (fs.existsSync(resolved)) {
            const stat = fs.statSync(resolved);
            if (stat.isFile()) {
                results.add(resolved);
            }
            else if (stat.isDirectory()) {
                walk(resolved, 0);
            }
        }
    }
    walk(path.resolve(rootDir), 0);
    return Array.from(results);
}
export function loadLogEntries(logFiles) {
    const entries = [];
    for (const file of logFiles) {
        let content;
        try {
            const stat = fs.statSync(file);
            // Cap individual file read at 15MB to guarantee < 2s runtime
            if (stat.size > 15 * 1024 * 1024)
                continue;
            content = fs.readFileSync(file, 'utf8');
        }
        catch {
            continue;
        }
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            const parsed = parseLineToEntry(lines[i], file, i + 1);
            if (parsed)
                entries.push(parsed);
        }
    }
    return entries;
}
