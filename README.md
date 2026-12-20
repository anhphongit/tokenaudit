# `tokenaudit` — Local AI Bill & Token Waste CLI

Audit your AI coding repository and JSONL API/transcript logs locally in < 1 second — **zero API keys, zero network calls, zero dependencies**.

Built because our own AI subscription & API bill hit **$1,200+/month** and we needed an objective way to find where tokens were silently leaking.

## Quick Start

```bash
npx tokenaudit --dir . --monthly-spend 1200
```

Save a shareable Markdown report:

```bash
npx tokenaudit --dir . --logs ./logs --monthly-spend 1200 --out tokenaudit-report.md
```

Machine-readable JSON output (great for CI checks):

```bash
npx tokenaudit --dir . --json
```

## What It Audits (5 Silent Token Leaks)

1. **Always-Loaded Context Bloat:** Flags oversized `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.cursor/rules/*`, and `system-prompt*` files injected on every single turn.
2. **Unignored Repo Noise:** Detects missing `.cursorignore`/`.gitignore` rules exposing `node_modules`, `dist/`, lockfiles (`package-lock.json`, `pnpm-lock.yaml`), minified bundles, and large CSV/SQL/JSON dumps to AI indexing.
3. **Uncached Repeated System Prompts:** Parses OpenAI, Anthropic, and Claude Code JSONL logs to find repeated static system prompts missing `cache_read_input_tokens` / `cached_tokens` (75–90% cheaper when cached).
4. **Over-Provisioned Frontier Models:** Identifies short, mechanical prompts (commit messages, formatting, classification, quick summaries) hitting `claude-opus`, `gpt-4o`, or `o1`/`o3` instead of `haiku` / `gpt-4o-mini` / `flash`.
5. **Context Snowballing:** Flags unreset sessions growing past 15–22+ turns or 25k+ input tokens per turn (`O(N^2)` input cost explosion).

## Example Output

```text
TokenAudit v0.1.0 — Local AI Bill & Token Waste Audit
Target: ./fixtures/sample-bloated | Logs: 1 file(s), 24 entries | 4ms
────────────────────────────────────────────────────────────────────────
Efficiency Score: 5/100 (Grade F)
────────────────────────────────────────────────────────────────────────

[HIGH] Always-Loaded Context & Prompt Files (~17% bill impact)
       Found 2 context file(s) totaling ~10.1k tokens injected on every turn.
       • CLAUDE.md: ~7.1k tokens (184 lines) [CRITICAL]
       • .cursorrules: ~2.9k tokens (86 lines) [CRITICAL]

[HIGH] Over-Provisioned Frontier Models (~28% bill impact)
       8/24 calls (33%) sent short/mechanical tasks to premium models (Opus/GPT-4o/o1).
       • Logged cost delta: $1.8663 saveable out of $5.2225 logged (36%)

Estimated Monthly Savings (based on $1,200/mo AI spend)
  Conservative (39.4%):  $473/mo
  Expected     (60.5%):  $726/mo  ($8,712/yr)
  Aggressive   (70%):    $840/mo
```

## Want Automated Fixes?

- **TokenAudit Pro Kit ($19 early bird / $29 standard):** Drop-in Cloudflare Worker proxy ($0 free tier) with automatic prompt-caching headers, JSON rule-based model routing, daily/monthly budget circuit-breaker with Slack/Discord/Telegram webhook alerts, plus lean `CLAUDE.md` / `.cursorrules` / `.cursorignore` templates and a pre-commit bloat guard.
- **48h Done-For-You Audit ($149):** We audit your repo & AI logs and deliver a ready-to-merge PR + proxy config — full refund if we don't uncover at least 30% in actionable savings.

## License

MIT
