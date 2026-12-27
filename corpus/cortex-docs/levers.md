# nexus-cortex settings reference (every environment variable)

Every setting of the nexus-cortex harness is an environment variable: 520 are documented here, grouped as the shipped defaults file groups them. Each section gives what the variable does and its shipped default. A line that is active in the shipped defaults is the default; a variable whose line is commented out is not set by default and the built-in default applies (the value shown is the documented or example value). How the layers combine (process environment, `~/.cortex/.env`, profiles) is explained in the configuration guide (docs/configuration.md). API keys can also live in the encrypted secrets vault (docs/secrets.md).

## API KEYS

### ANTHROPIC_API_KEY

A model is only available if its provider's key is set. Leave the rest blank.
Claude (Anthropic) — Fable / Opus / Sonnet / Haiku

**Shipped default:** empty (unset)

### OPENAI_API_KEY

OpenAI — GPT / o-series

**Shipped default:** empty (unset)

### GOOGLE_API_KEY

Gemini (legacy key; GEMINI_API_KEY takes priority when both are set)

**Shipped default:** empty (unset)

### GEMINI_API_KEY

Gemini (preferred key; falls back to GOOGLE_API_KEY)

**Shipped default:** empty (unset)

### XAI_API_KEY

xAI — Grok

**Shipped default:** empty (unset)

### DEEPSEEK_API_KEY

DeepSeek (the default model's provider)

**Shipped default:** empty (unset)

### NVIDIA_API_KEY

Nvidia (no standalone NVIDIA cards registered yet — currently reached via Cloudflare)

**Shipped default:** empty (unset)

### INCEPTION_API_KEY

Inception Labs (Mercury diffusion models — mercury-2, mercury-2.5, mercury-3 [2026-10-19: 1M ctx, 131K out, list $0.20/$0.70, launch −50%])

**Shipped default:** empty (unset)

### CLOUDFLARE_API_TOKEN

Cloudflare Workers AI (@cf/* models). Requires CLOUDFLARE_ACCOUNT_ID.

**Shipped default:** empty (unset)

### CLOUDFLARE_ACCOUNT_ID

Cloudflare account id (paired with the token above)

**Shipped default:** empty (unset)

### DASHSCOPE_API_KEY

Alibaba Qwen (DashScope) — qwen-* models

**Shipped default:** empty (unset)

### MINIMAX_API_KEY

MiniMax — minimax-* models

**Shipped default:** empty (unset)

### MOONSHOT_API_KEY

Moonshot AI (Kimi) — moonshot-* / kimi-* models

**Shipped default:** empty (unset)

### ZHIPU_API_KEY

Zhipu AI (GLM) — glm-* models

**Shipped default:** empty (unset)

## Hugging Face Inference Providers

### HUGGINGFACE_API_KEY

Run the harness (and/or helper) on a hosted open model with just a token.
1. Set a token below — HF_TOKEN, HUGGINGFACE_API_KEY, and HUGGINGFACE_TOKEN
are all accepted (HF_TOKEN is the `hf` CLI / hosting-platform standard).
2. Set HF_MODEL_ID to a SERVED repo id (e.g.
openai/gpt-oss-120b — optional :fastest/:cheapest/:provider suffix).
3. Use that same id as DEFAULT_MODEL_ID / HELPER_MODEL_ID (see MODEL CONFIGURATION).
HF serverless hosts mostly larger popular models; for small models use a local one.

**Shipped default:** empty (unset)

### HUGGINGFACE_TOKEN

**Shipped default:** empty (unset)

### HF_MODEL_ID

**Shipped default:** empty (unset)

### HF_MODEL_CONTEXT_WINDOW

Optional — match the chosen model's specs (affects compaction). Defaults: 32768 / 4096.

**Shipped default:** empty (unset)

### HF_MODEL_MAX_OUTPUT

**Shipped default:** empty (unset)

## HuggingFace Gradio Space (self-hosted model, native hf-space transport)

### HF_SPACE_ID

Serve a model from a HF Gradio Space (free GPU via ZeroGPU on PRO). Deploy the
template at scripts/hf-space-template/, then set HF_SPACE_ID and select it with
DEFAULT_MODEL_ID=hf-space (or HELPER_MODEL_ID=hf-space). Needs HF_TOKEN.

**Shipped default:** empty (unset)

### HF_SPACE_MODEL_ID

Optional: custom registry id (default 'hf-space'), specs, reasoning, tool support.

**Shipped default:** empty (unset)

### HF_SPACE_CONTEXT_WINDOW

**Shipped default:** empty (unset)

### HF_SPACE_MAX_OUTPUT

**Shipped default:** empty (unset)

### HF_SPACE_REASONING

**Shipped default:** empty (unset)

### HF_SPACE_AUTO_LIFECYCLE

When the hf-space model is the chosen model, the server auto-resumes the Space
on startup and pauses it on shutdown so a paid dedicated GPU never bills while
idle. Set to 'false' to leave the Space lifecycle entirely to you.

**Shipped default:** empty (unset)

### HF_SPACE_CANDIDATES

Ready-made per-model Space cards (Qwen3 0.6B/1.7B, Qwen3.5 0.8B/4B, SmolLM3 3B,
Phi-4-mini, LFM2.5 350M). Set HF_SPACE_ID_<SLUG> to a Space serving that model
(one Space per model, callable in parallel), e.g.:
HF_SPACE_ID_QWEN3_0_6B=  HF_SPACE_ID_QWEN3_1_7B=  HF_SPACE_ID_QWEN3_5_0_8B=
HF_SPACE_ID_QWEN3_5_4B=  HF_SPACE_ID_SMOLLM3_3B=  HF_SPACE_ID_PHI_4_MINI=
HF_SPACE_ID_LFM2_5_350M=
Or set HF_SPACE_CANDIDATES=true to point ALL of them at the shared HF_SPACE_ID
above (serial use; swap the Space's MODEL_ID variable between models). The
transport verifies the Space's [MODEL=...] prefix against each card and errors
on mismatch, so a card can never silently answer with the wrong model.

**Shipped default:** empty (unset)

## Local / self-hosted inference

### LOCAL_MODEL_ENDPOINT

Run the harness (and/or helper) on your own OpenAI-compatible server — LM Studio,
llama-server, vLLM, Ollama. Select it via DEFAULT_MODEL_ID=local or HELPER_MODEL_ID=local.
Run the server with tool parsing ON (e.g. llama-server --jinja, vLLM
--enable-auto-tool-choice) so it returns native tool_calls the harness understands.
Blank endpoint = LM Studio default (http://localhost:1234/v1/chat/completions).

**Shipped default:** empty (unset)

### LOCAL_MODEL_API_KEY

**Shipped default:** empty (unset)

### LOCAL_MODEL_CONTEXT_WINDOW

Optional — match your loaded model's specs (affects compaction). Defaults: 32768 / 4096.

**Shipped default:** empty (unset)

### LOCAL_MODEL_MAX_OUTPUT

**Shipped default:** empty (unset)

### LOCAL_MODEL_REASONING

Set true for a reasoning model that emits a separate reasoning_content field (run it
with thinking on). Off by default. Mirrors DeepSeek/CF reasoner handling.

**Shipped default:** empty (unset)

### ANTHROPIC_AUTH_METHOD

Authentication method for Anthropic: auto (try OAuth first, fall back to API key),
oauth (OAuth only), api-key (API key only). Options: auto, oauth, api-key

**Shipped default:** `api-key`

### CLAUDE_CODE_OAUTH_TOKEN

OAuth token override (alternative to ~/.claude/.credentials.json)

**Shipped default:** empty (unset)

### CORTEX_ANTHROPIC_KEY_NOTE

CORTEX_ANTHROPIC_KEY_NOTE — HARNESS-SET, do not set it yourself (2026-11-02, AnthropicCredentialService): when ANTHROPIC_API_KEY holds a
Claude subscription OAuth token (sk-ant-oat01-…, e.g. from `claude setup-token`) the harness records why it was not used as an API key here
and prefixes the "No Anthropic credentials found" error with it.

**Shipped default:** not set (commented out in the defaults file)

## MODEL CONFIGURATION

### DEFAULT_MODEL_ID

Default model for new sessions (any registry ID or alias — `cortex models list`)
Optimal TB2 apprentice tier — pairs with the pro MENTORSHIP_HELPER_MODEL (stronger mentor).

**Shipped default:** `deepseek-flash`

### HELPER_MODEL_ID

Cheaper model for context compaction & auxiliary helper calls (web-fetch summary, error guidance,
the ReadImage/describeImage vision hand-off). VISION-CAPABLE default (2026-09-09): flash-vision-exp
is SAME cost ($0.14/$0.28), near-identical text (bench-arm parity flash vs flash-vision), + adds
vision so ONE helper card also serves the image hand-off (VISION_HELPER_MODEL can collapse into it).
🔴 LATENT: compaction + tool-result summarization currently FLATTEN image blocks to text before the
helper (handleToolResultOverflow JSON.stringify's content; renderBlock has no image case → drops it),
so vision only helps the explicit describeImage path TODAY. Realizing it for tool-results/compaction
needs a follow-up that emits image parts (HelperMiddlewareAdapter already supports `image` blocks).
Mentor roles override this via MENTORSHIP_HELPER_MODEL below (stay deepseek-v4-pro).

**Shipped default:** `deepseek-flash`

### CORTEX_HELPER_MATCH_PROVIDER

CORTEX_HELPER_MATCH_PROVIDER — R217 (4.124.44, 2026-10-02). HELPER_MODEL_ID and MENTORSHIP_HELPER_MODEL both default to deepseek-flash, so
every action model got DeepSeek as its judge / planner / mentor / wall-summarizer / title writer. on = when a role model is NOT explicitly
set, it resolves from the ACTION model's provider via the selectHelperModel map (anthropic→claude-haiku-4-5, openai→gpt-4.1-mini,
google→gemini-2.5-flash-lite, xai→grok-4.3, deepseek→deepseek-flash; unmapped providers keep deepseek-flash). Explicit settings always
win. "Explicit" is decided by VALUE (.env.defaults loads into process.env, so presence cannot tell): a value equal to the shipped
default (deepseek-flash) counts as defaulted — to pin deepseek-flash for a non-DeepSeek action model, leave this off. Routed: every
HelperModelMiddleware helper/mentor call (generateGuidance = all mentor surfaces + web summary + wall summary + error guidance; doctrine
curation; session title; turn summary/prediction; frame-candidate author). Not routed: compaction / context rejection (already
provider-mapped), vision hand-off (VISION_HELPER_MODEL), sub-agent model, orchestrator-side labels. off/unset (default) = byte-identical.

**Shipped default:** not set (commented out in the defaults file)

### WEB_TOOLS_MODEL

Model that backs WebSearch / WebFetch tools. Provider auto-detected from ID prefix.
When unset, auto-picks based on available API keys (Gemini > DeepSeek > Anthropic > XAI > OpenAI),
falling back to DuckDuckGo HTML scrape if no provider key configured.

Gemini models (uses @google/genai SDK — googleSearch grounding + urlContext):
gemini-2.5-flash       — fast, free-tier friendly, good grounding with citations
gemini-2.5-flash-lite  — cheapest, fewer grounding chunks but still functional
gemini-2.5-pro         — best grounding quality (most chunks/supports), slower
gemini-3.5-flash       — latest GA flash, strong agentic grounding, search + url context
gemini-3.1-pro-preview — latest pro preview, rich grounding, slowest
gemini-3-flash-preview — preview alias for gemini-3.5-flash

Other providers (provider-native search APIs with citations):
claude-haiku-4-5          — Anthropic web_search server tool (inline source citations)
grok-4-fast-non-reasoning — XAI Responses API web_search (URL citations)
grok-4.3                  — XAI Responses API web_search (reasoning model, URL citations)
deepseek-flash            — DeepSeek Search/Fetch API (2026-10-18): the engine's own result summaries + page Markdown, no
model in the loop; $0.75 per 1,000 successful calls, 5 QPS; endpoint override DEEPSEEK_TOOLS_BASE_URL
PRODUCTION DEFAULT: unset (auto-pick by the user's available key: Gemini > DeepSeek > Anthropic > xAI > OpenAI, else DuckDuckGo).
Cost per search (verified 2026-10-18): DeepSeek $0.00075 · xAI web_search $0.005 (x_search $5/1k posts) · Anthropic $0.01 + tokens ·
OpenAI $0.01 + tokens · Gemini 2.5 Flash free ≤1,500/day then $0.035 · Gemini 3.x 5,000 free/month then $0.014.
A local Gemini override lives in the LOCAL-ONLY section at the bottom of this file.

**Shipped default:** empty (unset)

### ENABLE_WEBTOOLS

Web surface mode — auto | true | false (default auto).
auto  — WebFetch stays ON (works keyless via the helper-summarizer ladder); WebSearch, Browse,
nexus-browser MCP tools and the provider-native hosted search (web_search / x_search)
turn ON only when a search-capable key is present (GOOGLE_API_KEY / GEMINI_API_KEY
for Gemini grounding, XAI_API_KEY, OPENAI_API_KEY). Keyless installs — the wall-page +
hallucination-pressure population (keyless A/B 2026-08-31) — get search off with no
configuration; keyed installs get everything with no configuration.
true  — everything on.  false — everything off: stripped from EVERY tool surface (factory
choke point, MCP assembly seam, hosted-search injection, SearchTools discovery,
{{toolNames}} prompt vars) AND refused at dispatch.
🔴 Bench arms must PIN true/false explicitly: keyed bench containers carry job tokens for every
provider, so auto resolves ON there. Hot-toggleable.

**Shipped default:** `auto`

### WEB_SEARCH_PROVIDERS

WebSearch comparative mode (2026-10-19) — auto | all | csv of google,deepseek,anthropic,xai,openai (default auto).
auto — one backend (the WEB_TOOLS_MODEL auto-pick above).
all  — every provider you hold a key for is queried IN PARALLEL and merged into one answer: a section per provider plus the
sources two or more providers agree on. Latency = the slowest provider; cost = the sum of their per-search fees (table above).
The 2026-10-18 head-to-head showed the providers win on different ground (Google on established docs, DeepSeek on hours-old
content), so comparative mode is the hedge for high-stakes or fast-moving facts, not the everyday default.
The WebSearch tool's per-call `providers` parameter overrides this (e.g. providers: ['all'] or ['google','deepseek']).
PRODUCTION DEFAULT: auto.

**Shipped default:** `auto`

## SYSTEM SETTINGS

### DEBUG

Verbose debug logging (system-message assembly, routes). Toggle at runtime via /debug.

**Shipped default:** `false`

### USE_EMOJI

Allow emoji in CLI output (false = plain text)

**Shipped default:** `false`

### PROJECT_PATH

Project root the tools operate on. Leave EMPTY to use the launch cwd (the cwd
model, like Claude Code): cd into your project and run cortex. Only set this for
headless setups where the server's cwd is not the project. When set, it becomes
canonical and PROJECT_ROOT is derived from it (they can never diverge).

**Shipped default:** empty (unset)

## REACTIVE MENTORSHIP (AI-to-AI self-improvement)

### MENTORSHIP_ENABLED

Master switch for the mentorship system. ON = a stronger MENTORSHIP_HELPER_MODEL mentors
the primary model (AskForAdvice hints on thrash). Only meaningful when the primary
(DEFAULT_MODEL_ID) is WEAKER than the helper — a same-tier pair adds nothing.

**Shipped default:** `true`

### CORTEX_MENTOR_FORCE

Forced-tool_choice backstop (AskForAdvice v2): on HIGH-confidence thrash, FORCE the model to
call AskForAdvice for one turn. Voluntary heed is ~0 (0/47 lifted transcripts), so forcing is
what actually makes the mentor fire. OFF by default — the v2 forcing path is not yet TB2-validated.
🔴 MASTER GATE for the ENTIRE v2 forced-choice chain. Setting this =true (with MENTORSHIP_ENABLED=true)
is the ONLY thing that produces a forced tool_choice, which in turn activates ALL of the v2 provider
fixes for that forced turn: DeepSeek thinking-mode disable, tools-array restriction to the forced tool,
and parallel_tool_calls off. With this =false, every one of those paths is inert and request behavior
is byte-identical to pre-v2 (verified end-to-end 2026-08-29) — the code ships DARK. Flip to true only
after the forced-consult efficacy bench confirms it actually breaks the retry-loop.

**Shipped default:** `false`

### CORTEX_THRASH_FAILS

Thrash-detector tuning (feeds the forced-consult trigger above; inert while it is off).
Windowed density: CORTEX_THRASH_FAILS (default 4) failures within CORTEX_THRASH_WINDOW
(default 6) recent calls, after CORTEX_THRASH_MIN_TURNS (default 5) total calls.
CUMULATIVE (dilution-immune): real retry-loops interleave successful probes between
failing attempts (measured live: 15 fails/108 calls but max 2 per 6-window — the
windowed condition alone NEVER fires on them). CORTEX_THRASH_CUM_FAILS (default 12)
trips on total session failures instead. NOTE: pass/fail failure-count distributions
OVERLAP (the model grinds through 9-18 failures to genuine passes), so this is a
SOFT-steering trigger, not a stop signal — tune per deployment.

**Shipped default:** not set (commented out in the defaults file); the documented value is `4`

### CORTEX_THRASH_WINDOW

**Shipped default:** not set (commented out in the defaults file); the documented value is `6`

### CORTEX_THRASH_MIN_TURNS

**Shipped default:** not set (commented out in the defaults file); the documented value is `5`

### CORTEX_THRASH_CUM_FAILS

**Shipped default:** not set (commented out in the defaults file); the documented value is `12`

### CORTEX_MENTOR_AUTO

AUTO-CONSULT (the DeepSeek-safe retry-loop breaker): on high-confidence thrash the
ORCHESTRATOR consults the mentor itself and injects the hint as a system-reminder on
the failing tool result — no dependence on the model calling AskForAdvice and no
forced tool_choice (which DeepSeek IGNORES whenever the history holds a prior
tool_call — provider echo defect, mapped 2026-08-30). Rate-limited by the same
per-session consult cap as the tool path. OFF by default — flip after the efficacy bench.

**Shipped default:** `false`

### CORTEX_MENTOR_TEMPLATE

Ablation-ladder rung 1 (no-LLM mentor): when the auto/voluntary consult reaches a
real rung, inject a FIXED self-interrogation template instead of calling the helper
model — same trigger/ladder/rate-limit, zero cost. For pricing the mentor's
specificity margin (bench arms); not a production default.

**Shipped default:** `false`

### CORTEX_EFFORT_PULSE

EFFORT PULSE ('think harder' ablation arm): on the same cumulative-thrash trigger,
escalate reasoning effort for the next N continuation requests (introspective
contrast to the mentor's fresh-context consult; independent of MENTOR_AUTO).
Cache-safe (verified: prefix cache survives mid-chain effort switches).

**Shipped default:** `false`

### CORTEX_EFFORT_PULSE_TURNS

Pulse depth/level (continuations at elevated effort per trigger; level none|low|medium|high)

**Shipped default:** not set (commented out in the defaults file); the documented value is `2`

### CORTEX_EFFORT_PULSE_LEVEL

**Shipped default:** not set (commented out in the defaults file); the documented value is `high`

### CORTEX_EFFORT_TAIL

EFFORT TAIL (finish-discipline half): bounce the FIRST EndTurn of a turn once
("verify at depth") and run the re-attestation cycle at the elevated effort —
structure forces the check (the gate), effort funds it. REQUIRES
CORTEX_ENDTURN_GATE=true (EndTurn must be offered); no-op otherwise.

**Shipped default:** `false`

### CORTEX_EFFORT_TAIL_TURNS

**Shipped default:** not set (commented out in the defaults file); the documented value is `2`

### CORTEX_ACTION_EFFORT

ACTION EFFORT — static reasoning effort for the PRIMARY (action) model. Fills the request
param when unset, so it overrides the model CARD's default but NOT an explicit request param
or the dynamic effort-pulse. Mentor levers (LIFT_PLAN/ENDTURN_RESOLVER/DEADLINE_EXIT *_EFFORT)
are SEPARATE and stay at max. Values: low | medium | high | max (provider-dependent). Unset =
the card decides (deepseek cards = medium). Enables the pro-track "wide effort delta" A/B:
pro@low-action + pro@max-mentors (cheap decisive executor, deliberation quarantined to mentors).

**Shipped default:** not set (commented out in the defaults file)

### MENTORSHIP_TRIGGER_ON_ERROR

Trigger helper-model review on tool errors (only applies when mentorship is enabled)

**Shipped default:** `false`

### MENTORSHIP_ERROR_THRESHOLD

Minimum error severity to trigger. Options: low, medium, high

**Shipped default:** `medium`

### MENTORSHIP_KEYWORDS_ENABLED

React to @ultrathink / @analyze / @rethink keywords

**Shipped default:** `false`

### MENTORSHIP_CUSTOM_KEYWORDS

Additional trigger keywords (comma-separated, e.g. @help,@stuck)

**Shipped default:** empty (unset)

### MENTORSHIP_HELPER_MODEL

Model used for mentorship guidance (overrides HELPER_MODEL_ID).
MUST be a STRONGER model than the primary/apprentice model: the mentor gives HINTS the
weaker model cannot produce on its own (AskForAdvice), so a same-tier helper adds nothing.
SHIPPED DEFAULT = deepseek-flash (single provider, every role on the one key; the mentor is the SAME model as the
apprentice unless you set this). The bench bundle sets deepseek-v4-pro here (the stronger DeepSeek tier, still
single-provider) — see the 2026-09-02 LEDGER below for why a same-strength mentor adds nothing on a weak apprentice.
(deepseek-flash is multimodal; the old deepseek-v4-flash-vision-exp name is a RETIRED alias served by the same model.)

**Shipped default:** `deepseek-v4-pro`

## MENTOR ROLE (2026-09-10, training/mentorRole.ts) — the bounded single-shot judges/planners are a ROL

### CORTEX_MENTOR_REASONING

the HELPER role (HELPER_MODEL_ID: compaction/summaries/vision, thinking OFF). Model = MENTORSHIP_HELPER_MODEL above;
per-surface effort/budget/timeout = CORTEX_LIFT_PLAN_* / CORTEX_ENDTURN_RESOLVER_* / CORTEX_DEADLINE_EXIT_MENTOR_* /
CORTEX_LOOP_TOOL_BLOCK_* (below, in their sections); role-level switches here. Every mentor event banks
`mentor:{model,thinking,effort,budget}` = what the wire carried, so a ledger can prove the config.
CORTEX_MENTOR_REASONING — on|none. Whether the MENTOR surfaces (lift planner, EndTurn resolver, deadline exit,
loop-exit planner — the ones that pass an explicit *_EFFORT, default max) send that effort on the wire (thinking ON),
or keep the helper-role thinking-OFF behaviour (`none`). The AskForAdvice consult and all helper-role calls stay
thinking-off regardless (08-30: thinking-on hints came back blank — reasoning ate the small budget).

**Shipped default:** not set (commented out in the defaults file); the documented value is `on`

### CORTEX_MENTOR_CONSULT_REASONING

CORTEX_MENTOR_CONSULT_REASONING — on|none. The AskForAdvice consult hint (400-token budget). Default none: the
08-30 measurement — thinking-on hints came back BLANK (reasoning ate the budget); the m88 results were thinking-off.

**Shipped default:** not set (commented out in the defaults file); the documented value is `none`

### CORTEX_MENTOR_EFFORT

CORTEX_MENTOR_EFFORT — low|medium|high|max. ONE effort for every planner surface (the mentor-effort A/B lever); a
surface's own *_EFFORT (CORTEX_LIFT_PLAN_EFFORT etc.), when explicitly set, wins over it. Empty = per-surface (max).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ASK_FOR_ADVICE

CORTEX_ASK_FOR_ADVICE — true|false. Include the model-initiated AskForAdvice consult tool while mentorship is on.
=false drops it (and the forced-consult path) so a mentor effort/model A/B carries no consult confound.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_MENTOR_TEMPERATURE

CORTEX_MENTOR_TEMPERATURE — optional sampling temperature for mentor calls (0-2); empty = adapter default 0.7.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MENTOR_REASONING_ALLOWANCE

CORTEX_MENTOR_REASONING_ALLOWANCE — integer tokens. HB-MENTOR-BUDGET (4.106.0): DeepSeek counts reasoning tokens INSIDE
max_tokens, so a thinking-on mentor call sends max_tokens = content budget (e.g. 4000) + this allowance; empty = the
per-effort table low 4000 / medium 8000 / high 12000 / max 24000 (capped by the card's outputTokens). A thinking-on call
that still returns EMPTY content is re-issued ONCE thinking-off and the event banks truncated/retriedThinkingOff.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MENTOR_THINKING_TIMEOUT_MS

CORTEX_MENTOR_THINKING_TIMEOUT_MS — integer ms (4.106.2). A thinking-on mentor call (lift planner / EndTurn resolver / loop-exit
planner) races against max(surface timeout, this); the FIRST request is aborted at 60% of it so the thinking-off retry always
fits, and the event banks abortedFirstCall. Empty = per-effort table low 120000 / medium 180000 / high 240000 / max 300000.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LIFT_PLAN_REASONING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LIFT_PLAN_DOCTRINE

CORTEX_LIFT_PLAN_DOCTRINE — planner doctrine version: v1 (default; the 4.107.0 PLANNER_SYSTEM) | v2 (adds the four
cell-n-r1 census bullets: ONE INSTALL LAYER/uv, LONG WAITS ≤60 s polls, EXACT-OUTPUT byte-level, EXPECTED LITERALS ARE
LAW + graders re-parameterize). Prompt-only.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LIFT_PLAN_TOOL_ROUNDS

CORTEX_LIFT_PLAN_TOOL_ROUNDS / CORTEX_LIFT_PLAN_TOOL_ROUND_BUDGET_MS — R171 HB-LIFT-PLAN-TOOL-LOOP (4.118.0, 2026-09-18). The spec's
§2.2 v2 ("adaptive tool-using planner … so the mentor can cat a test file it just discovered"), built the R170 way: with ROUNDS > 1
the planner persona + closing instruction offer `INVESTIGATE` + `CHECK: <read-only cmd>` + `READ: <path>[:a-b]`; the harness runs
them (isInvestigateCommandAllowed denylist, readFileSlice inside the workspace), appends an EVIDENCE block and asks again; the last
round withdraws the option; an INVESTIGATE after withdrawal = no plan (fail-open, the junior proceeds unplanned, banked as
investigateAfterWithdraw). Turn-capped, never token-capped (spec §2.4); aggregate ROUND_BUDGET_MS 240 s and never more than half of
the remaining wall budget. Why the planner and not (only) the judge: the judge's limit was self-authored evidence against a hidden
grader; the planner's limit is planning from a snapshot — and every later steering surface anchors to that plan. Event lift_plan +=
{toolRounds, roundsUsed, investigateChecks, investigateReads, investigateRefused, investigateAfterWithdraw, roundLatencyMs,
evidenceChars}. Default 1 = 4.117.3 byte-for-byte.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LIFT_PLAN_TOOL_ROUND_BUDGET_MS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_RESOLVER_REASONING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DEADLINE_EXIT_MENTOR_REASONING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LOOP_TOOL_BLOCK_REASONING

**Shipped default:** not set (commented out in the defaults file)

### VISION_HELPER_MODEL

**Shipped default:** `deepseek-flash`

### VISION_HANDOFF_MAX

Per-turn cap on ReadImage→vision-helper hand-offs (0 = unlimited). Past the cap ReadImage returns a
"consolidate your reads into ONE labeled montage / change approach" reminder instead of another vision call.

**Shipped default:** `8`

### MENTORSHIP_TURN_BASED_ENABLED

Periodic mentorship review every N turns

**Shipped default:** `false`

### MENTORSHIP_TURN_INTERVAL

Turns between periodic reviews (1-50)

**Shipped default:** `10`

### MENTORSHIP_INTERLEAVED_THINKING

Inject thinking assistance for non-reasoning models

**Shipped default:** `false`

### MENTORSHIP_PATTERN_DETECTION

Detect and alert on repeated failure patterns.
⚠️ PENDING DEPRECATION (backlog def-8ee006743f): superseded by the unified-outcome
layer (exact-input prior + family/approach lenses + near-dup breaker + auto-consult).
This legacy Phase-2 detector keys on RAW is_error, so it is BLIND to bash exit!=0
retry-loops (the #1 class). Do NOT enable or extend it — leave false; slated for removal.

**Shipped default:** `false`

### MENTORSHIP_PATTERN_THRESHOLD

Number of similar errors to trigger pattern detection (2-10). (Part of the pending-
deprecation MENTORSHIP_PATTERN_DETECTION feature above — no effect while that is false.)

**Shipped default:** `3`

### TURN_SUMMARY_PREDICTION

Post-turn summary + next-action prediction via the helper model

**Shipped default:** `false`

## CONTEXT MANAGEMENT

### ANTHROPIC_PROMPT_CACHING

Anthropic prompt caching (up to ~90% input-token savings)

**Shipped default:** `true`

### THINKING_AS_TEXT_FALLBACK

Context selection strategy is derived from the model card per-model
(compaction.behavior.compactOlder -> preserve-critical, else sliding-window)
and is not env-configurable.
Render prior thinking blocks as visible <prior_reasoning> text on the
chat/completions path (recall for resumed reasoning-heavy sessions).

**Shipped default:** `false`

## SESSION CONFIGURATION

### SESSION_STORAGE_DIR

Where JSONL session files are written

**Shipped default:** `.cortex/sessions`

### MCP_AUTO_INJECT

Auto-inject connected MCP servers' tools into every turn

**Shipped default:** `false`

### AUTORESEARCH_AGENTS

Auto-research subagents. off = disabled (PM never told; main context stays clean).
native = PM delegates to autoresearch-agent subagents that run experiments with the
internal tools. mcp = the subagents route experiment-running to the external
configured auto-research MCP server instead (MCP integration ships separately). Options: off, native, mcp

**Shipped default:** `off`

### SYSTEM_MESSAGE_DOC_MAX_BYTES

Cap on bytes per injected project doc (CORTEX.md, MEMORY.md, etc.). 0 = unlimited.

**Shipped default:** `0`

### MEMORY_ARCHIVE_MAX_BYTES

Archive-prune cap for MEMORY.md: when over cap, older overflow MOVES to a sibling
MEMORY.archive.md (never dropped) and MEMORY.md is bounded — fixes unbounded growth
+ full-file injection without losing memories. 0 = off. ~10000 recommended.

**Shipped default:** `10000`

## LOOP CONTROL

### MAX_TOOL_ITERATIONS

Maximum tool executions per turn

**Shipped default:** `1000`

### MAX_CONSECUTIVE_ERRORS

Stop the turn after this many consecutive all-error iterations

**Shipped default:** `6`

### TOOL_BUDGET_SOFT

Soft per-turn tool-call budget (R29b brake: escalating reminders, hard cap at 2x)
0 disables budget pressure entirely (R64)

**Shipped default:** `400`

### TOOL_TIMEOUT_MS

Per-tool execution timeout in milliseconds (2 minutes). With TOOL_TIMEOUT_MODE=auto this is the
PROMOTE threshold in headless sessions (the command keeps running in the background), the KILL
deadline in interactive ones.

**Shipped default:** `120000`

### TOOL_TIMEOUT_MODE

**Shipped default:** `auto`

### MAX_LOOP_REPETITIONS

Identical tool calls before loop detection breaks the turn

**Shipped default:** `5`

### LOOP_REMIND_AT

Unified outcome ladder (4.70.0): failing near-duplicate approaches escalate
remind -> diversify -> graceful break (docs/UNIFIED_OUTCOME_LADDER.md).

**Shipped default:** not set (commented out in the defaults file); the documented value is `2`

### LOOP_DIVERSIFY_AT

**Shipped default:** not set (commented out in the defaults file); the documented value is `4`

### LOOP_BREAK_AT

**Shipped default:** not set (commented out in the defaults file); the documented value is `6`

### CORTEX_BASH_PIPEFAIL

Bench/server profiles: wrap bash commands with `set -o pipefail` so
`failing-cmd | tail` classifies as a failure instead of masking behind the
pipe's exit 0. NEVER default-on (changes user command semantics).

**Shipped default:** `true`

### CORTEX_ALLOW_CMD_SUBSTITUTION

Lift the Bash $() command-substitution block entirely (sandboxed profiles,
e.g. bench containers — an OPERATOR decision; the check is a security
control). $(( )) arithmetic is never flagged regardless of this setting.

**Shipped default:** `true`

### CORTEX_INACTION_NUDGE

Inaction guard (ladder's inverse, 4.70.0): one bounded "act first" retry on a
long actless first-turn response in a tool-capable request. Default OFF.

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_INACTION_MIN_CHARS

Response length (chars) above which the inaction guard may fire.

**Shipped default:** not set (commented out in the defaults file); the documented value is `4000`

## PROVIDER TOOLING (server-side tools / API surface)

### ENABLE_SERVER_SIDE_TOOLS

Inject server-side tools (web_search, x_search, code_execution) into XAI/OpenAI requests.
When true, overrides to the Responses API at request time regardless of XAI_API_MODE.
R37/R38 benchmarks: hybrid (true) is 20-26% faster than client-only with equal accuracy.

**Shipped default:** `true`

### XAI_API_MODE

Default API pattern for XAI models at registration time (ENABLE_SERVER_SIDE_TOOLS=true
overrides at request time). Options: messages | responses | chat
chat = https://api.x.ai/v1/chat/completions (Bearer XAI_API_KEY) through the SAME chat/completions builder DeepSeek uses
(append-only prefix cache, reasoning_content replay, x-grok-conv-id header). Client tools only: a chat-mode card registers
no server-side tools, so ENABLE_SERVER_SIDE_TOOLS never re-routes it to /v1/responses. reasoning_effort is sent only for
cards that declare an effort (grok-4.3-class; request/CORTEX_ACTION_EFFORT wins, max→high) — never grok-build-0.1 (400).
Applies only to UN-PINNED xAI cards (grok-4.6 / grok-build-0.1 pin messages). Bench arms should select the pinned cards
instead: `grok-4.3-chat` / `grok-build-0.1-chat`. Streaming usage needs CORTEX_STREAM_USAGE=on (same as DeepSeek); the
system prompt rides CORTEX_DELIVER_SYSTEM_PROMPT (same R63 gate as every chat/completions provider).

**Shipped default:** `messages`

### OPENAI_API_MODE

OpenAI request surface. Options: chat/completions | responses (opt into hosted tools)

**Shipped default:** empty (unset)

### ENABLE_DEFERRED_TOOL_LOADING

Only load essential tools initially; the model discovers the rest via SearchTools.
R43 benchmark: 77% input-token reduction on the first turn.

**Shipped default:** `true`

### CORTEX_LIFT_NUDGE

A′ experiment (deferred-loading arm refinements — default OFF, opt-in per arm):
CORTEX_LIFT_NUDGE — at the anchor-lift boundary, append a ONE-LINE system-reminder
pointing the model at SearchTools (to reach the tools the deferred filter hides) and,
when mentorship is active, AskForAdvice. Turn 1 stays a pristine narrow door; the
pointer lands only after the model has acted. No-op when deferred loading is off.
GLOBAL BASELINE for models WITHOUT a card opinion (harness serves 17 models / 7 providers).
The per-model CARD OVERRIDES this (precedence: card > this env > default). ALL THREE deepseek
cards (flash/pro/vision) ship liftNudge:true — so this baseline NEVER touched the deepseek k=5
reson run (card-forced true regardless of env). Where it DOES apply: un-carded providers
(grok / gpt / gemini / claude). It exists to compensate deepseek's boot-minimal preset, which
drops TOOL_USAGE_GUIDE so the model otherwise never learns discovery tools exist; models that
ship the full tool guide need it less. A card can still opt a specific model out.

**Shipped default:** `true`

### CORTEX_LIFT_PLAN

CORTEX_LIFT_PLAN — mentor-as-bounded-planner (LIFT_MENTOR_PLANNER spec). At the same anchor-lift
boundary, a bounded max-reasoning mentor plans the task ONCE: adversarial analysis of the prompt
+ confirm the REAL grader criteria (not the model's own tests) + a criteria-anchored numbered
plan, or a RETIRE plan for a doomed task. Delivered as a system-reminder on the first tool_result
(orchestrator-direct-invoke — NOT a forced tool call, which DeepSeek ignores post-turn-0). The
narrow-door model resumes into the plan; the overthinking is quarantined in the mentor's single
bounded call. Targets the two measured failure classes: grind-to-wall (14/22 flash fails → RETIRE)
+ self-graded success (5-7 convertible near-misses → criteria correction). Precedence: card > env > false.
Runs pro @ MAX reasoning (bounded single-shot planner can't grind → max is safe + best here).
INTERACTIVE GATE: fires only in headless/one-shot/bench sessions (autoApproveActions=true); in an
interactive TUI a ~30-60s silent pause reads as a frozen UI, so it is SUPPRESSED unless a thinking-
indicator is wired and CORTEX_LIFT_PLAN_INTERACTIVE=true.
Tuning (defaults chosen from the 2026-09-04 isolated eval): CORTEX_LIFT_PLAN_EFFORT (default max),
CORTEX_LIFT_PLAN_BUDGET_TOKENS (default 4000 — 🔴 at max reasoning a smaller budget is consumed
entirely by reasoning_content and returns an EMPTY plan: max+1200=0 chars, max+4000=clean 2727-char
plan; never token-cap tighter), CORTEX_LIFT_PLAN_TIMEOUT_MS (default 90000 — max reasoning took ~54s;
fail-open to no-plan on timeout), CORTEX_LIFT_PLAN_INTERACTIVE (default false),
CORTEX_LIFT_PLAN_RECON_TIMEOUT_MS (default 8000 — v1.1: before planning, the orchestrator runs a
bounded read-only ENV RECON (tooling present, installed pip/npm packages, disk/mem, test files) and
feeds it to the planner so it steers installs (uv/bun for MISSING packages, beyond bare boxes) and
per-step Bash timeouts from the box's REAL resources; fail-open to observations alone).

**Shipped default:** `true`

### CORTEX_LIFT_PLAN_EFFORT

**Shipped default:** not set (commented out in the defaults file); the documented value is `max`

### CORTEX_LIFT_PLAN_BUDGET_TOKENS

**Shipped default:** not set (commented out in the defaults file); the documented value is `4000`

### CORTEX_LIFT_PLAN_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `90000`

### CORTEX_LIFT_PLAN_INTERACTIVE

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_LIFT_PLAN_RECON_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `8000`

### CORTEX_LIFT_TOOL_SURFACE

CORTEX_LIFT_TOOL_SURFACE — DARK (default off; values on | off). At the turn-1 lift the narrow door opens and the tools of PINNED MCP servers
(CORTEX_MCP_AUTOCONNECT, the desktop surface, the optional NEXUS_LIBRARIAN / NEXUS_ONTOLOGY surfaces) enter the tools array — but the lift
note named only the DEFERRED tools and the lift planner was given the shell tooling only, so a plan could send the action model hunting for a CLI
with Bash while the tool the user named sat in its array (seen live: the user asked for a library tool on turn 1; the plan knew nothing about it).
`on` does two things, both tail-only at the lift (no change to request 1, the system prompt, the door, the tools array or any tool schema):
(1) the PLANNER prompt gains ONE section after the environment report — "TOOLS THE AGENT CAN CALL DIRECTLY (besides the shell ...)": the DIRECT
(essential-tier) tools of pinned servers as `<server>__<tool> — <first sentence, <= 90 chars>`, grouped by server, <= 24 tools / 1,800 chars,
with "+N more via SearchTools" for the server's deferred tools — and the planner persona gains ONE clause (only with the section): if the task
names one of these tools or plainly asks for what one does, the plan's step is to CALL THAT TOOL by its exact name, not a shell search;
(2) the lift NOTE gains ONE sentence at its tail: "Now directly callable: <server>__<tool>, ... (+N more from these servers via SearchTools). If the
request named one of them, call it now." (<= 12 names then a count; needs CORTEX_LIFT_NUDGE and deferred loading, as the note itself does).
Nothing is added when no pinned server has direct tools, so the lever is inert on plain shell-and-edit tasks and on every bench cell that connects no server.
Needs CORTEX_LIFT_PLAN (part 1) / CORTEX_LIFT_NUDGE (part 2) as today. In no profile.
FAILURE + TRIGGERING POPULATION: turns in which a pinned MCP server's tool is the right first move — interactive sessions with browser / desktop /
library / data surfaces; headless tasks whose solution needs a connected tool. NOT plain shell-and-edit repair tasks (there it must be inert).
MEASURED BY: engagement — decisions.jsonl `lift_plan.toolSurface {servers, tools, chars}` + `planNamesTool` (the plan text contains a listed exact
name), `lift_tool_note {servers, tools, directTotal, chars}`, and the FIRST tool call after the lift (name + input); outcome — an interactive
first-turn named-tool check (did the model call the tool the user named, or search the shell?); bench — must not move `standard` when no pinned
server is connected (request bodies byte-identical to the build before, dark = control).
Default hypothesis: NO LIFT until measured on its own population.

**Shipped default:** not set (commented out in the defaults file); the documented value is `off`

### CORTEX_HOME

CORTEX_HOME — relocates the user-config dir: `<CORTEX_HOME>/.cortex` instead of `~/.cortex` (keys file, bin dir, onboarding marker, logs).
The bin always honored it for the server log path; since 2026-10-17 the library's getGlobalConfigDir honors it too, so every surface
(CLI, server, TUIs, `cortex setup`) reads the SAME directory — and tests / sandboxes isolate a throwaway home with it. Unset = $HOME.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_INTERACTIVE_PROFILE

CORTEX_INTERACTIVE_PROFILE — R219 HB-INTERACTIVE-PROFILE (DARK, 2026-10-02). The headless levers behind the TB4.0 gains live only in
the bench cell env, so an interactive TUI (neoncortex / fuzzycortex / `cortex` on a terminal) runs without every DARK one. A named
profile, resolved in ONE place (packages/core/src/config/interactiveProfile.ts, applied by bootstrapEnv), turns a curated set on for
INTERACTIVE sessions only (stdin AND stdout are TTYs — the orchestrator's own test) and only for levers you did not set: it sits
ABOVE this shipped file and BELOW the real env, ./.env, <pkg>/.env and ~/.cortex/.env (.env.local still overrides). Filled keys are
recorded in CORTEX_INTERACTIVE_PROFILE_APPLIED (harness-set) and show source `profile` in GET /health/config. Applied at launch.
off (default; unset = byte-identical) | bench-lite =
CORTEX_LOOP_TOOL_BLOCK=true  CORTEX_EMPTY_TURN_CONTINUE=true  CORTEX_WALL_DROP=on  CORTEX_WALL_SUMMARY=on
CORTEX_REASONING_EXHAUST_BACKOFF=false  CORTEX_STEER_INPUTS=full  CORTEX_ORIENT_V2=1
(failure-path-only or steering-input levers: no deadline assumption, no task-tree writes, no new pause before the first action).
Already ON for every session via this file (not the profile's job): ENDTURN_GATE/REQUIREMENTS/RESOLVER(+ABSTAIN), ORIENT_BOOTSTRAP,
SLICE_NUDGE, MENTORSHIP_ENABLED; ENDTURN_TIER=essential and LIFT_PLAN_DOCTRINE=v1 are code defaults.
NOT in bench-lite — NEEDS-ADAPTATION (follow-ups): the lift plan in interactive sessions (CORTEX_LIFT_PLAN_INTERACTIVE stays the only
opener: silent 30-110 s mentor call after the first tool result with no planning-status event to the TUIs, one-shot per orchestrator
so only the first request of a chat is planned, grader-oriented persona); LIFT_PLAN_SCOPE (repair-task edit scope); INVENTORY (whole-tree
walk through execSync blocks the TUI event loop); TURN_STATUS (deadline clock; auto is a no-op without a deadline); VERIFY_SCALE and
RULE_INPUTS/INTERP/HOLDOUT/INDEP (more EndTurn-judge vetoes against a human who wants to stop); ACTION_EFFORT (the TUIs have their own
effort selector). BENCH-ONLY: WORKSPACE_CLEAN (moves project memory out of the project), ORIENT_BASELINE (repair-task revert baseline),
PID1_GUARD (container PID 1 assumption), PLATEAU_STOP (optimisation-task measurement).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_INTERACTIVE_PROFILE_APPLIED

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PROFILE

CORTEX_PROFILE — the shipped LEVER PROFILE (2026-10-17, operator: "flip everything that is going to be helpful for users in their personal
interactive tui sessions and headless sessions"). Resolved in packages/core/src/config/interactiveProfile.ts, applied by bootstrapEnv to
EVERY session kind, to levers no user layer set (real env / ./.env / <pkg>/.env / ~/.cortex/.env win; .env.local still overrides; a feature
payload rule may take a profile-filled key). Filled keys are recorded in CORTEX_INTERACTIVE_PROFILE_APPLIED and show source `profile`.
off       = byte-identical to this file (the pre-10-17 behaviour).
standard  = SHIPPED DEFAULT: CORTEX_LOOP_TOOL_BLOCK=true CORTEX_EMPTY_TURN_CONTINUE=true CORTEX_WALL_DROP=on CORTEX_WALL_SUMMARY=on
CORTEX_REASONING_EXHAUST_BACKOFF=false CORTEX_STEER_INPUTS=full CORTEX_ORIENT_V2=1 (the R219 safe set) + CORTEX_OUTER_TOOL_TIMEOUT_MS=600000
(field-validated 09-14: 0 outer-abort kills vs 5) + CORTEX_WALL_RETRY_LADDER=65536,16384 CORTEX_WALL_FORCE_ACTION_AT=2 (wire-proven,
failure path only) + CORTEX_LIFT_PLAN_SCOPE=task (10-03 task-conditioned scope; inert interactively) + CORTEX_MENTOR_REASONING_ALLOWANCE=16000
(cell-m-r1). Every one is failure-path-only, input-sizing, or a floor — no deadline assumption, no task-tree writes, no new pause.
bench-tb4 = OPT-IN REPRODUCTION of the Terminal-Bench 4.0 cells (docs/REPRODUCING_BENCH_RESULTS.md): standard + the bench-only levers
(STANDARD_BUNDLE.env w stack: TURN_STATUS=auto, veto cap 3, second-attempt chain max 2 widened trigger; task rules L1-L4 +
VERIFY_SCALE; INVENTORY, ORIENT_BASELINE, WORKSPACE_CLEAN, PID1_GUARD, PLATEAU_STOP=status; OUTPUT_CAP 65536; MEETS_CONFIRM=false;
ACTION_EFFORT=high; mentor deepseek-v4-pro thinking on allowance 60000; resolver deepseek-flash thinking none, tier essential;
lift plan budget 6000 doctrine v1; git context / slash hint / web tools off). The cells ran the ADAPTER second-attempt chain
(TB2_SECOND_ATTEMPT); the library chain stands in (mechanism parity, outcome gap open — r-tb4-replicate-2026-10-09.md).
bench-lite = legacy R219 set, TTY sessions only (kept for configs naming it).
container  = alias of standard (4.125.3): the hosted sandbox images exported CORTEX_PROFILE=container before this lever existed; without
the alias every hosted MCP / autoresearch session resolved to OFF (found 10-17 verifying 4.125.2 in a fresh sandbox).
KEPT DARK on purpose (evidence undetermined/negative or bench-only): task rules + verify-scale (t4r 3/11 vs 6/11), turn status (needs a
deadline), veto cap 3 (costs passes on short tasks), inventory (blocks the TUI loop), workspace clean, second-attempt chain (would redo a
human's finish), output cap (any cap < 63K reaches passing calls), meets-confirm (null), orient baseline / PID1 guard / plateau stop.

**Shipped default:** `user-hybrid`

### CORTEX_FEATURES

CORTEX_FEATURES — R262 FEATURE PAYLOAD LAYER (2026-10-15; design .cortex/research/feature-flags-parity-design-2026-10-15.md). A
GrowthBook-format payload {features: {KEY: {defaultValue, rules: [{id, condition, force, variations, weights, coverage, key}]}}}
evaluated OFFLINE at launch by bootstrapEnv (packages/core/src/config/featurePayload.ts; @growthbook/growthbook 1.8.0 with no
apiHost/clientKey — no network path). A rule that FIRES (source force | experiment) writes its lever only when no user layer set it;
defaultValue results write nothing. Precedence: real env / ./.env / <pkg>/.env / ~/.cortex/.env > feature rules > CORTEX_INTERACTIVE_PROFILE
(a rule may take a profile-filled key) > this shipped file. Filled keys show source `feature` (+ rule id / experiment / variation) in
GET /health/config and `cortex features show`. No payload set = byte-identical behaviour.
CORTEX_FEATURES        on (default) | off — off = the layer never runs (= Claude Code DISABLE_GROWTHBOOK).
CORTEX_FEATURES_FILE   payload path (wins over the inline form). Template of every reported lever: config/features.json (GENERATED by
`npm run sync:features`, inside sync:env — never hand-edit; rules start empty, secrets are excluded).
CORTEX_FEATURES_JSON   inline payload JSON.
CORTEX_FEATURE_ATTRS   JSON targeting attributes merged OVER the auto attributes {surface: CORTEX_SURFACE|cli, model: DEFAULT_MODEL_ID,
run: TB2_RUN, arm: TB2_ARM, task: TB2_TASK, id: TB2_TASK|CORTEX_SESSION_ID|session} (id = experiment hash attribute).
CORTEX_FEATURES_HASH   REPORTED (harness-set, read-only): sha256 of the canonical (sorted-keys) payload; also in the once-per-session
`feature_exposure` decision event {featuresHash, applied}. CORTEX_FEATURES_APPLIED (harness-set) = JSON list of
the levers the layer wrote.

**Shipped default:** not set (commented out in the defaults file); the documented value is `on`

### CORTEX_FEATURES_FILE

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FEATURES_JSON

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FEATURE_ATTRS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SURFACE

CORTEX_SURFACE — which surface is running (fuzzycortex | neoncortex | cortexserver | cli). The TUIs pass it in code; this env is the
fallback for other callers. Selects `<surface>.autoApprove` in the USER's ~/.cortex/config.json (core config/approvalSettings.ts) and the
`surface` feature attribute. Unset → the top-level autoApprove key only / feature surface "cli".

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ARTIFACT_PORTS

CORTEX_ARTIFACT_PORTS — ports an artifact sandbox may bind (comma list). Unset: on Replit (REPL_ID) the externally mapped ports, anywhere else
3001–3099. 4000/4001 are always excluded (server + dashboard).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FEATURES_HASH

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FEATURES_APPLIED

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_RESOLVER

CORTEX_ENDTURN_RESOLVER — the finish-side twin of the lift planner: AFTER the mechanical EndTurn gate
accepts, a bounded max-reasoning mentor adjudicates "does the work product meet the task's real
requirements?" MEETS finishes; GAP vetoes with a fix plan (the narrow-door model executes it instead of
reasoning its way out of a mechanical rejection). Reuses the lift planner's env recon. Recommended
pairing: GATE + RELAXED + resolver — the smart wrong-artifact judgment strict reached for, minus strict's
bugs (likely makes strict unnecessary). Interactive-gated (same as the lift planner). Precedence card > env > false.
Tuning: CORTEX_ENDTURN_RESOLVER_EFFORT (max), CORTEX_ENDTURN_RESOLVER_BUDGET_TOKENS (4000),
CORTEX_ENDTURN_RESOLVER_MAX_REJECTS (2 GAP vetoes → then fallback-accept, liveness), CORTEX_ENDTURN_RESOLVER_TIMEOUT_MS (90000).

**Shipped default:** `true`

### CORTEX_ENDTURN_RESOLVER_EFFORT

**Shipped default:** not set (commented out in the defaults file); the documented value is `max`

### CORTEX_ENDTURN_RESOLVER_BUDGET_TOKENS

**Shipped default:** not set (commented out in the defaults file); the documented value is `4000`

### CORTEX_ENDTURN_RESOLVER_MAX_REJECTS

**Shipped default:** not set (commented out in the defaults file); the documented value is `2`

### CORTEX_ENDTURN_RESOLVER_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `90000`

### CORTEX_ENDTURN_RESOLVER_ABSTAIN

CORTEX_ENDTURN_RESOLVER_ABSTAIN — offer the judge a third verdict, RETIRE, for a structurally
UNCLOSABLE finish (missing capability, wrong-approach loop, impossible constraint) and HONOR it:
accept the finish + STOP the reject cycles instead of burning pro@max re-rejecting a task the
junior can't fix. Confidence gate is in the prompt (when in doubt → GAP). Ships DARK.

**Shipped default:** `true`

### CORTEX_JUDGE_DELTA

CORTEX_JUDGE_DELTA / CORTEX_JUDGE_RUN_CHECK — HB-JUDGE-GROUNDING (2026-09-10): the done/not-done judges (EndTurn
resolver, deadline exit planner) receive the ARTIFACT: a bounded workspace delta (files changed this task + heads),
a FRESH environment recon at judge time (was a cached start-of-task snapshot), the LATEST tool outputs (was the
oldest 4K), and — resolver only — the result of an evident check entry point (Makefile test / test.sh / pytest) run
by the harness. The judge prompts already demanded an adversarial check against the task's real criteria; this
delivers the evidence they assumed. _CHECK_TIMEOUT_MS caps the check run; _DELTA_MAX_FILES / _DELTA_HEAD_LINES bound
the delta.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_JUDGE_RUN_CHECK

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_JUDGE_CHECK_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `45000`

### CORTEX_JUDGE_DELTA_MAX_FILES

**Shipped default:** not set (commented out in the defaults file); the documented value is `8`

### CORTEX_JUDGE_DELTA_HEAD_LINES

**Shipped default:** not set (commented out in the defaults file); the documented value is `60`

### CORTEX_EMPTY_TURN_CONTINUE

CORTEX_EMPTY_TURN_CONTINUE — the HB-ENDTURN-TERMINAL fix (operator design 2026-09-08). The EndTurn
gate's terminal "you stopped — write your answer, do NOT call any tools" reminder can fire on a
reasoning-only mid-recon turn (the model thought but emitted no tool call yet), forbidding recovery
and cutting a build one turn short — the dominant DeepSeek premature-surrender pattern. When on, a
reasoning-only empty turn that STILL HAS BUDGET (<60% of the per-turn wall-clock deadline AND <60% of
max tool-iterations) is classified `reasoning_only_active` (mirrors the D-E `truncated` carve-out) and
gets a bounded (×3) "continue with tools — you still have budget" nudge instead of the terminal
surrender. Applies to both the non-stream and stream loops (stream reuses the EndTurn gate's
re-request mechanism). NOT the loop-block lever (proven: the terminal reminder fires in control arms;
loop_tool_block fired 0× in k5v2). Flag off = byte-identical.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_DEADLINE_EXIT_MENTOR

CORTEX_DEADLINE_EXIT_MENTOR — the "smart deadline". At the WARN rung (~0.9 of the per-turn
wall-clock deadline, where residual still exists), a bounded mentor decides what to do with the
time left: CONTINUE (on-track/closing-in — let it run; do NOT truncate a late win), FINISH
(already meets criteria → end now), ACTION (one minimal step closes it → inject + finish), or
RETIRE (stuck/unclosable → end cleanly). Replaces the dumb "wrap up" nudge; the hard-floor break
at the deadline stays as the failsafe. Residual-scaled call budget (never eats the residual it
preserves). Tuning: _EFFORT (max), _BUDGET_TOKENS cap (2000), _TIMEOUT_MS cap (45000),
_RESIDUAL_FRAC (0.4 of remaining ms).

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_DEADLINE_EXIT_MENTOR_EFFORT

**Shipped default:** not set (commented out in the defaults file); the documented value is `max`

### CORTEX_DEADLINE_EXIT_MENTOR_BUDGET_TOKENS

**Shipped default:** not set (commented out in the defaults file); the documented value is `2000`

### CORTEX_DEADLINE_EXIT_MENTOR_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `45000`

### CORTEX_DEADLINE_EXIT_MENTOR_RESIDUAL_FRAC

**Shipped default:** not set (commented out in the defaults file); the documented value is `0.4`

### CORTEX_HEADLESS_DROP_ASKUSER

CORTEX_HEADLESS_DROP_ASKUSER — in NON-INTERACTIVE sessions (stateless /v1/messages,
headless API, piped oneshot) there is no human to answer AskUserQuestion, so it is a
stall trap; drop it at the tool source. Kept in interactive TUIs.
GLOBAL BASELINE for un-carded models; the per-model card overrides (precedence: card > env >
default). ALL THREE deepseek cards ship headlessDropAskUser:true — so this baseline never touched
the deepseek k=5 reson run. Where it applies: un-carded providers (grok/gpt/gemini/claude). Only
fires in NON-INTERACTIVE sessions (stateless /v1/messages, headless API, piped oneshot) where no
human can answer AskUserQuestion — interactive TUIs always keep the tool.

**Shipped default:** `true`

### ENABLE_PTC

Programmatic Tool Calling (compose tool calls in a script) — experimental

**Shipped default:** `false`

### ENABLE_LOCAL_CODE_EXECUTION

Allow local code-execution tooling

**Shipped default:** `false`

## MODEL ROUTER (auto model selection)

### MODEL_ROUTER_ENABLED

Auto-select a model based on task type + benchmark history (routes model="auto")

**Shipped default:** `false`

### MODEL_ROUTER_STRATEGY

Routing strategy: auto (classify the prompt) | matrix-only (require explicit task type)

**Shipped default:** `auto`

### MODEL_ROUTER_RECORD

Record turn metrics to .cortex/router-matrix.jsonl (independent of routing being enabled)

**Shipped default:** `false`

### MODEL_ROUTER_EXCLUDE

Models the router must NEVER auto-select (cost/policy bans), comma-separated.
A trailing '*' is a prefix wildcard: 'grok*' excludes EVERY xAI model (present and
future) so exploration can never route a sub-agent to a grok model — honors the
standing cost constraint.

**Shipped default:** `grok*`

### MODEL_ROUTER_EXPLORATION

Opt-in explore/exploit (Thompson sampling) for model='auto'. OFF = conservative greedy
trust-gated routing. ON = posterior-sample each model and route to the sampled-argmax,
so thinly-sampled models get a chance and the matrix stops being self-confirming.

**Shipped default:** `false`

### ROUTER_MIN_CONFIDENCE

Trust gate for sub-agent model='auto' dispatch (works even when ENABLED=false — passing
'auto' is the orchestrator's explicit per-dispatch opt-in):
Min task-classification confidence (0-1) before 'auto' routes; else inherits parent model

**Shipped default:** `0.3`

### ROUTER_MIN_SAMPLES

Min real benchmark samples a task type needs before 'auto' trusts the matrix
recommendation; else inherits parent. Met as MODEL_ROUTER_RECORD accumulates data.

**Shipped default:** `3`

## END-OF-TURN AUDIT / TRAINING SUBSTRATE (opt-in)

### CORTEX_ENDTURN_GATE

Mandatory EndTurn pre-delivery self-audit + Stage 2/3 verifiers. Default OFF; ON =
graded cortex-channel training records (the tool is hidden when off).

**Shipped default:** `true`

### CORTEX_ENDTURN_TIER

CORTEX_ENDTURN_TIER — EndTurn discovery tier: essential (DEFAULT since 4.107.3; in the turn-1 tool set, no SearchTools
hunt for the mandatory finish tool) | standard (deferred behind SearchTools; the 4.107.0 baseline, for A/Bs).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_RESUME

CORTEX_COMPACTION_RESUME — resume memory across PROACTIVE compaction (4.108.0, HB-COMPACTION-RESUME). Before 4.108.0 the orchestrator
silently DROPPED the oldest message groups at the compaction threshold (~747K tokens on a 1M card) — no summary, no event, no trace,
and the task statement itself could be lost. true (default): the helper model summarizes the dropped messages into a resume memory,
the original task is pinned verbatim, both are prepended as a <system-reminder>, a `compaction` event lands in decisions.jsonl, the
reminder is appended to the session JSONL, and .cortex/memory/resume-<session>.md is written. false = the old silent drop.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_HANDOFF_QA

CORTEX_COMPACTION_CHECKPOINT_PCT / _STEP — the PRESSURE RUNG (4.108.2): the resume memory of the WHOLE conversation is written by the
helper model at PCT (default 0.75) of the compaction threshold — BEFORE any drop, the way the operator's resume-session routine checkpoints
at ~85% of the window — and refreshed every STEP (default 0.10). At compaction a checkpoint younger than 15% of the threshold is reused
(no second helper call); otherwise the dropped messages are summarized. The memory uses the resume-session template (WORK ORDER verbatim,
DONE, OUTSTANDING with next commands, DECISIONS/REJECTED, ARTIFACTS, TRAPS, CURRENT WORK) and the reminder ends with the REBUILD PROTOCOL.
CORTEX_COMPACTION_HANDOFF_QA / _MAX_QUESTIONS — R143 HB-HANDOFF-QA-SUMMARY (4.108.19), from Terminus 2's three-step handoff: after the checkpoint
memory is written, (2) a history-FREE helper call is given the task + the summary + the workspace state and asks up to N gap questions a
successor would need answered; (3) a helper call WITH the covered history answers them (verbatim values; "not recorded" when unknown); the
memory gets a `## GAPS (Q/A)` section. Banked on the compaction row as handoffQA {questions, answered, notRecorded, cost}; any failure keeps
the plain memory. DARK (default false) — an A/B on the compaction proof task decides it (rig must be rebuilt; recipe in the 4.108.3 lines).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_HANDOFF_QA_MAX_QUESTIONS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_CHECKPOINT_PCT

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_TARGET_PCT

R256 (10-14): a proactive compaction keeps this fraction of the THRESHOLD (default 0.5, clamp 0.1–1) — hysteresis; see the LEDGER.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TOOL_RESULT_PRUNE_AT

R258 (10-14): aged tool-result pruning of the request copy — start fraction of the compaction threshold (0.5), newest turns kept (3),
hard-clear age (10). Ported from Claude Code's keep-recent microcompaction after the claude-code-variables deep dive; see the LEDGER.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TOOL_RESULT_PRUNE_KEEP_TURNS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TOOL_RESULT_PRUNE_HARD_AGE

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_CHECKPOINT_STEP

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_THRESHOLD_TOKENS

CORTEX_COMPACTION_THRESHOLD_TOKENS — TEST/OPS OVERRIDE of the compaction threshold (4.108.3). Unset (default) = the threshold is derived
from the model card's context window (the ~747K/1M rung). Set = that many tokens becomes the compaction threshold and the kept-history
budget is half of it, so the whole compaction path (checkpoint rung → helper resume memory → proactive drop → reminder + rebuild protocol)
can be exercised in minutes on a small task instead of after hours of an 8-h bench task. NOT a tuning lever for production: a low value
discards history the model still needs. The resume memory is sized to ~10% of the threshold (clamp 1500–6000 tokens) so a small threshold
does not produce a memory larger than the history it replaces.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_STATE_DIR

CORTEX_STATE_DIR — explicit runtime-state root (4.108.6, HB-READONLY-WORKDIR / R131). Unset (default) = <project>/.cortex, but the root
is PROBED for writability once per project: a read-only or foreign-owned working directory (a task image that runs the agent as `nobody`
in a root-owned /app) falls back to ~/.cortex/projects/<hash>, then <tmpdir>/nexus-cortex/<hash>, with ONE warning. Every runtime writer
(tmux metadata/locks, artifact registry, sessions, decisions.jsonl, training samples, resume memory) routes through it, so state
persistence is never a boot precondition. Set it to pin the root explicitly (containers, benches, shared checkouts).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DELEGATION_HINT

CORTEX_DELEGATION_HINT — DARK (4.108.1, HB-DELEGATION-DOCTRINE). true = the boot-minimal prompt gains ONE clause naming the Task tool for
large / independent / output-heavy sub-tasks (delegate with a self-contained prompt, continue from the summary). The Task tool is
essential-tier but the bash-edit anchor strips it on turn 1 and the ~400-byte door never mentions it — 0 Task calls in every bench run
to date. Every Task dispatch now banks a `task_spawn` decisions.jsonl event regardless of this lever (mechanism-engagement evidence).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SUBAGENT_TIMEOUT_MS

CORTEX_SUBAGENT_TIMEOUT_MS / CORTEX_SUBAGENT_TIMEOUT_MAX_MS — R133 HB-SUBAGENT-TIMEOUT (4.108.8). The Task sub-agent's wall-clock limit was a
hardcoded 300 s regardless of the parent's budget: on the TB4.0 definitive run 3 of 6 delegates were cut at 300.0 s (one after 62 turns and
6 files modified, the parent redid the work). Now: the Task input `timeout_ms` wins (clamped to [60 s, remaining-30 s]); else a parent turn
deadline (CORTEX_TURN_DEADLINE_MS, set per task by the bench adapter) gives 90% of the REMAINING budget minus 30 s, capped by
CORTEX_SUBAGENT_TIMEOUT_MAX_MS if set; else CORTEX_SUBAGENT_TIMEOUT_MS; else 300000. The child receives the same limit as ITS turn deadline
only when a real deadline exists. A TIMEOUT result still carries the partial response + Files Modified (inspect on-disk state, don't redo).
The outer per-batch abort now honors the resolved Task/Browse limit (it was a Bash-only 150 s cap that killed delegates first).
task_spawn decision rows bank timeoutMs[] + remainingMs. Unset = derived as above.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_TIMEOUT_MS

CORTEX_BROWSE_TIMEOUT_MS — the Browse delegate's own wall-clock limit (default 600000 = 10 min; floor 60000). Used when the Browse call
names no timeout_ms; a parent turn deadline still caps it (same R133 rule as Task).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_DIRECT_NUDGE_CALLS

CORTEX_BROWSE_DIRECT_NUDGE_CALLS — Browse mode "direct": after this many nexus-browser calls in one turn the model is told ONCE to close
its session and hand the rest to Browse({task}) (the delegate). Default 15; 0 = off. The Browse description also says direct = short work.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_DIRECT_CONFIRM

CORTEX_BROWSE_DIRECT_CONFIRM — the FIRST Browse mode "direct" request in a turn whose task reads as multi-step (≥3 distinct action verbs or
≥240 chars) is answered with the reason to delegate instead of connecting; asking for direct again connects. Default on; off disables.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_DIRECT

CORTEX_BROWSE_DIRECT — Browse mode "direct" availability: auto (default) = only when a person is watching (interactive TUIs); headless
sessions (cortex agent, the API, benches) are not offered it — the Browse schema loses `mode`, a stray direct call runs as a delegate.
always | never override. Rationale = the ledger's own record: soft nudges are ignored (HB-SLICE-BLOCK: ~80%), withheld tools are not.

**Shipped default:** not set (commented out in the defaults file); the documented value is `auto`

### CORTEX_STREAM_HEADER_TIMEOUT_MS

CORTEX_STREAM_HEADER_TIMEOUT_MS — a STREAMING provider request (OpenAI-compatible / Anthropic via cortexProxyFetch) with no response
headers after this many ms is aborted so the SDK retries it. Default 120000; 0 = off. Non-streaming requests are untouched (long thinking
turns return headers only when done). The client's total timeout derives from max_tokens (DeepSeek 393,216 × 20 ms ≈ 131 min).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_CHECK_RUN

CORTEX_CHECK_RUN — not a setting you set: the harness puts CORTEX_CHECK_RUN=1 in the environment of every check command it runs to verify a
finished turn (the EndTurn reviewer's named checks, spec checks). A script whose plain form has a side effect (marks mail read, consumes a
queue) can test for it and switch to its read-only form. Checks that send / post / publish / deploy / upload / push, or still contain a
template placeholder, are refused outright.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MCP_TOOL_TIMEOUT_MS

CORTEX_MCP_TOOL_TIMEOUT_MS — per-call MCP tool timeout (ms), default 300000. The SDK default (60 s) is shorter than the nexus-browser's
own tool budgets (browse / solve_captcha 240 s, run_code 300 s), so a slow-but-working challenge solve returned MCP -32001 and the model
retried it.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DEBUG_FULL_REQUESTS

CORTEX_DEBUG_FULL_REQUESTS — with DEBUG=true, default (off) logs per provider request ONE summary line (model, conversation key, message
count, +new, tools, ~tokens) plus only the messages new since that conversation's previous request (index = canonical row order). The
canonical append-only session record (.cortex/sessions/<id>.jsonl) is the source for content. true = the old full dump every round.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SUBAGENT_TIMEOUT_MAX_MS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_OUTER_TOOL_TIMEOUT_MS

CORTEX_OUTER_TOOL_TIMEOUT_MS — R133b (4.108.10): FLOOR (ms) for the orchestrator's outer per-batch tool abort. The abort was
TOOL_TIMEOUT_MS (120 s) + 30 s grace = 150 s and honored only Bash's requested timeout (TB2.x fix) — every other tool was killed at 150 s:
the TB4.0 definitive run shows 5 `Tool execution timeout after 150000ms` (3 Task delegates mid-turn, 2 CreateArtifactTool persistent
launches in ctr-optimization). R133 made Task/Browse contribute their own limit; this lever floors everything else:
deadline = max(computed, floor) + grace. Unset = no floor (byte-identical to before). Bench COMMON under an 8-h budget: 600000.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_API_NETWORK_RETRY_MS

CORTEX_API_NETWORK_RETRY_MS — R150 HB-API-CONNECTION-RESILIENCE (4.108.20): wall-clock BUDGET (ms) for retrying NETWORK-CLASS API faults
(OpenAI-SDK "Connection error.", undici "terminated"/"other side closed", ECONNRESET, 5xx) on an exponential ladder capped at 60 s per wait.
Before: those two SDK messages were not in ErrorClassificationMiddleware's network list → not retryable → RetryMiddleware threw on attempt 1 →
the tool loop exited → the R29a synthesis also failed → `endturn_gate_fallback abnormal-exit-bypass` shipped the turn. tb4-flash-v2: a ~2-min
transport blip at 8:36 AM PT 09-14 ended 3 lanes at once (wdm-design at iteration 141 mid-optimization — v1 PASSED it at 409 min; uefi-bootkit
255; vpp-loss-divergence 8) + formal-crypto earlier; v1 had zero. Even a retryable class was 3 attempts ≈ 7 s. Default 600000 (10 min);
0 = legacy attempt cap. Rate limits keep their own lower cap. The bypass event now banks the error text (detail.error).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BUDGET_VISIBILITY

CORTEX_BUDGET_VISIBILITY / CORTEX_BUDGET_CONTINUE_MIN_REMAINING — R151 HB-BUDGET-VISIBILITY (4.108.21). The model was never told its
wall budget: on TB4.0's 8-hour tasks 45 of 49 fails ended in under 2 h (median 43 min), 43 of them with self-declared open items
("did not get to execute it within budget" at 2 h of 8); the only time signal was the 90% WARN rung, which no failing session
reached. VISIBILITY (default on when CORTEX_TURN_DEADLINE_MS is set): a one-line WALL BUDGET total/elapsed/remaining reminder is
appended to the tool result each time elapsed crosses a 10% band (<=10 per turn; steering_injected kind budget_visibility).
CONTINUE_MIN_REMAINING (default 0.5; 0 = off): a finish whose draft lists open/unverified/unexecuted items while >= that fraction
of the budget remains gets ONE continue-with-budget nudge per turn (event budget_continue_nudge; rides the surrender-guard plumbing,
surrender takes precedence). Without a deadline both are silent (byte-identical to before). Same release: Bash doctrine edits —
no idle re-polling of background jobs, history-mining prohibition extended to filesystem grader hunts, and a new unprivileged-
verifier paragraph (never build at import; world-readable deliverables; re-run the checks as nobody) from vf2 59/60 + wal 94/97.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BUDGET_CONTINUE_MIN_REMAINING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TURN_STATUS

CORTEX_TURN_STATUS — HB-TURN-STATUS (DARK, 2026-09-29). TB4.0 early self-finish root-cause (r-tb4-early-finish-rootcause-2026-09-29):
141/162 fails finished with >50% of the budget left; the model's sense of elapsed time ran 6-10x fast and it gave up "out of time"
at <1 h of 8 h — the only clock it saw was the R151 WALL BUDGET line, once per 10% band. off (default; unset = byte-identical requests)
| auto (on when CORTEX_TURN_DEADLINE_MS > 0 — the bench always sets it) | on (always; elapsed only without a deadline). On EVERY
tool-result round (sendMessage + streamMessage, every handleToolCalls path) one line is appended to the TAIL of the round's newest
tool_result: <system-reminder>STATUS: elapsed 0h12m of 7h12m (3%), ~7h00m left; context ~84K of 1M tokens (8%); bg: <id> "<cmd>"
4m12s running</system-reminder> (context = last API prompt_tokens + request growth, R132 anchor; bg = the 3 most recent entries of
executors' BackgroundProcessRegistry — the Bash run_in_background / BashOutput / KillShell registry). CACHE: persisted in the in-memory
history like the band line, so every earlier request is a byte-identical prefix; only the new tail varies. The band line stays.
Event: one turn_status row per turn {lines, mode, streaming}.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_EFFORT_RAMP

CORTEX_EFFORT_RAMP — HB-EFFORT-RAMP (DARK, 2026-09-30). TB4.0 t4cw traces: the action model hit the 65,536-token output wall right
after reading the task (photonic r2 call 3, protein r1 call 6), trying to solve the routing plan / hidden rule in its head before writing
code; it only started acting once forced to low. A window of MAIN action calls (counted from 1 per turn, 1 = initial request; retry/
synthesis calls don't count) runs at the ramp level, then the configured effort returns. off (default) | <level>:<from>-<to> (low:2-8)
| <level>:<n> (calls 2..n+1) | on (= low:2-8). The initial call is NEVER ramped: with the window at call 1 the 4.124.35 smoke skipped
the boot prompt's orient step in 2 of 3 runs (0 of 1 without). DeepSeek levels are low | high | max (medium = high). Precedence: R153
backoff > effort pulse > ramp > request param > card. Events: effort_ramp {phase start|end}. CAUTION: GLOBAL low was harmful on TB4.0
(e6: 3/29 vs high 10/29) — this lever covers only the window.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPUTE_NUDGE

CORTEX_COMPUTE_NUDGE / _TOKENS / _COOLDOWN / _MAX — HB-COMPUTE-NUDGE (DARK, 2026-09-30). Same traces: steps that DID act often carried
35K-52K reasoning tokens first; photonic r2's productive stretch began when it ran the task's checker. After a round whose response
reasoned past _TOKENS (default 16000), one line is appended to the tail of the newest tool_result (the HB-TURN-STATUS carrier — earlier
request prefixes stay byte-identical): "COMPUTE, DON'T DELIBERATE: your last step spent ~NK reasoning tokens ... write and run a short
script or the task's own checker ...". Cooldown _COOLDOWN rounds (3), cap _MAX per turn (6). off (default) | on. Event compute_nudge.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPUTE_NUDGE_TOKENS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_REASONING_EXHAUST_BACKOFF

CORTEX_HERDR_REPORTING / CORTEX_HERDR_AGENT_NAME — R145 HB-HERDR-LIFECYCLE (4.108.14). Inside a herdr-managed pane (HERDR_ENV=1, HERDR_PANE_ID set,
`herdr` on PATH or HERDR_BIN) the orchestrator reports its lifecycle to herdr — `pane report-agent <pane> --source custom:nexus-cortex --agent
<name> --state working|idle|blocked` at turn start/end and around approval waits, `pane report-metadata … --token summary=turn:<n>|tool:<name>|
waiting-approval` — fire-and-forget, deduped, 250 ms throttled, self-disables with one [WARN] on failure. Makes herdr's status AUTHORITATIVE
for nexus-cortex (sidebar rollups, `agent wait --until idle`). REPORTING=false disables; AGENT_NAME defaults to `cortex`. Companion R144: the
herdr agent skill is bundled at .cortex/skills/herdr (upstream skills/herdr/SKILL.md @ b99002ac, byte-identical to `herdr --skill` 0.9.0) and
gated by the new SkillTool `requires-env: HERDR_ENV=1` frontmatter — hidden outside herdr.
CORTEX_REASONING_EXHAUST_BACKOFF / CORTEX_REASONING_EXHAUST_BACKOFF_TURNS — R153 HB-REASONING-EXHAUSTION (4.109.0, 2026-09-16). The
tb4-flash-v3 sweep found 58 assistant turns in 23 of 63 sessions (a21h 8/7, a21l 4/4) that ended at EXACTLY 65536 output tokens with
100-180K chars of reasoning, no text, no tool call — 3.8M output tokens burned — every one logged as reasoning_only_active and
nudged "take your next action", which re-ran the same derivation into the cap again; after 3 the turn ended (coq-block-bound: over at
iteration 10 with 97% of 8 h left). ROOT CAUSE: both tool loops passed the TURN'S FIRST stop reason to the empty-response classifier,
so the D-E `truncated` carve-out never saw a continuation's finish_reason=length (plus the streaming reassembly hardcoded stop/tool_calls).
FIX: lastStopReason is refreshed per response; streamed finish_reason survives; a truncated reasoning-only turn now (a) gets an
exhaustion nudge that says the budget was wasted and to act, and (b) arms BACKOFF: the next TURNS continuations (default 2) run one
reasoning-effort level lower (max/high → medium → low; repeat exhaustion steps down again); event kind reasoning_exhaustion
{iteration, outputTokens, from, level, turns}. Precedence: backoff > effort pulse > request param > card. 'false' keeps the nudge but not
the backoff. Streaming loop: the finish_reason=length break is now a warn (the truncation path handles it).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_REASONING_EXHAUST_BACKOFF_TURNS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_REASONING_EXHAUST_LADDER

CORTEX_REASONING_EXHAUST_LADDER — R153c (2026-09-30, DEFAULT CHANGE). The R153 backoff stepped high/max → 'medium', which DeepSeek
runs as HIGH (reasoning_effort ladder low | high | max) — the first backoff was a NO-OP on DeepSeek (t4cw photonic r2: wall at high,
"medium" wall again, only then low). provider (default): step down the provider's real ladder (DeepSeek high → low, max → high; others
unchanged low | medium | high) | legacy: the pre-R153c steps. reasoning_exhaustion events now carry {ladder, provider}.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_WALL_DROP

CORTEX_WALL_DROP — HB-WALL-DROP (DARK, 2026-10-01). c22: 69 reasoning-exhaustion walls in ~19.6K calls; each walled turn's ~65K of
reasoning stayed in history and rode along in every later call (photonic r2 +196K after three walls) and the retry re-read it uncached.
on: the walled assistant turn (reasoning only, no text, no tool call) is removed from the IN-MEMORY history before the retry (the session
file keeps it) and the nudge is carried at the tail of the newest tool_result (HB-TURN-STATUS carrier) → the retry is the exact pre-wall
prefix + the nudge. A turn with a tool call is never dropped. No tool_result before the wall → the nudge is pushed as a user message.
Event wall_drop {iteration, droppedChars, carrier, streaming}. Pairs with CORTEX_REASONING_EXHAUST_BACKOFF=false: post-wall recovery acts
~90% at high OR low (t4cw 17/19 at high vs c22 59/64 at low) while the low step costs a mostly-uncached re-read (effort is in DeepSeek's
cache key: post-wall low call hit 0.25 vs high 0.77).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_OUTPUT_CAP_TOKENS

CORTEX_OUTPUT_CAP_TOKENS — HB-OUTPUT-CAP (DARK, 2026-10-01). Per-call output cap for the action model (fills maxTokens only when the request
did not set one; helper/mentor calls unaffected). c22 acting calls' reasoning: p99 14K, p99.9 40K, 7 of 19,337 above 48K → a wall costs
~48K instead of 65,536 output tokens and minutes of decode. 48000 REJECTED by the 10-01 banked scan (see ledger below). Not part of the
prompt, so expected cache-neutral (verify).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_WALL_RETRY_LADDER

CORTEX_WALL_RETRY_LADDER / CORTEX_WALL_FORCE_ACTION_AT — HB-WALL-RETRY-LADDER (R241/R265, 2026-10-06, DARK). Under the 393,216 cap every
wall of the 10-05 TB4 cell was a degenerate repetition loop (40/40) and the retry re-looped from its first tokens at full price; DeepSeek has
no server-side cycle breaker in thinking mode (probed 10-06: penalties deprecated, temperature inert, stop sequences never reach
reasoning_content). LADDER = max_tokens for the retry after the n-th exhaustion wall of a turn ("65536,16384": wall 1 → 65,536, wall 2+ →
16,384; last rung repeats; never above the request's own cap). FORCE_ACTION_AT (default 2) = from that wall on the retry carries
tool_choice:required, which the gateway turns into thinking OFF on DeepSeek → the model must emit a tool call (probed 10-06: works
mid-conversation, thinking resumes next call; costs ONE uncached prefix read). Exhaustion kinds only, never a no-tools nudge. R265 rides
along: the retry's usage is now counted in the session ledger. Events: wall_retry_ladder {wallIndex, cap, forceAction, iteration}.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_WALL_FORCE_ACTION_AT

**Shipped default:** not set (commented out in the defaults file); the documented value is `2`

### CORTEX_SECOND_ATTEMPT

CORTEX_SECOND_ATTEMPT / _MAX / _MIN_REMAINING / _TRIGGER / _RESERVE_MS / _FLOOR_MS / _OUT_DIR — HB-SECOND-ATTEMPT (R239 / unification plan
P4, 2026-10-07, DARK). The R194 second-attempt chain, moved from the bench adapter into the LIBRARY (operator 10-06: "the library IS the
harness; the adapter must never decide"). After a finish whose LAST endturn_resolver action is in TRIGGER (default accept-with-gap,
accept-low-confidence; add accept to retry confident finishes; add none to retry a give-up = a turn with no verdict), while >= MIN_REMAINING
(0.5) of the ORIGINAL deadline remains on the wall clock and remaining − RESERVE (5 min) >= FLOOR (15 min), and fewer than MAX (1) extra
attempts ran: the workspace is restored to its task-start snapshot (shadow git outside the tree, vendor dirs + files > 20 MB excluded) and a
FRESH orchestrator (own decisions.jsonl via OrchestratorConfig.stateDir, own sessions dir, deadline = remaining − reserve) runs the same task.
Selection over every attempt's tree: the workspace's shipped check (make test / test.sh / run_tests.sh / pytest) when it separates them >
verdict (accept > gap/low-confidence > no finish) > FEWEST tool-call turns (r-selector 09-28; promoted above the judge's count 10-07) > more
judge checks passed > earliest. The pick's tree is restored; the response is the pick with usage.session SUMMED over every attempt (deep:
helper + sub-agent buckets too — the adapter summed top-level numbers only) + usage/metadata.secondAttempt. Artifacts in OUT_DIR (the bench
passes its own log directory): a<k>.json, response/decisions/session.attempt<k>.*, check<k>, second-attempt.json. Events: second_attempt
{phase: decision|selection}. Non-streaming /v1/messages only (streaming = P2/P5). Every failure leaves attempt 1 in place.
Evidence (adapter-side chain, same algorithm): r-tb4-judge-replay-2026-09-24 (75% of failures leave >= 50% budget unused), s2a/s2b, t4r/t4s
(chain opened 3), t4h (widened trigger, IN FLIGHT 10-07). Library A/B vs the adapter chain on the 14 c23 tasks is owed BEFORE the adapter
copy is deleted (plan :40). Adapter: forwards these keys; its own chain stands down when CORTEX_SECOND_ATTEMPT is set.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SECOND_ATTEMPT_MAX

**Shipped default:** not set (commented out in the defaults file); the documented value is `1`

### CORTEX_SECOND_ATTEMPT_MIN_REMAINING

**Shipped default:** not set (commented out in the defaults file); the documented value is `0.5`

### CORTEX_SECOND_ATTEMPT_TRIGGER

**Shipped default:** not set (commented out in the defaults file); the documented value is `accept-with-gap,accept-low-confidence,accept,none`

### CORTEX_SECOND_ATTEMPT_RESERVE_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `300000`

### CORTEX_SECOND_ATTEMPT_FLOOR_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `900000`

### CORTEX_SECOND_ATTEMPT_OUT_DIR

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SECOND_ATTEMPT_SELECT

**Shipped default:** not set (commented out in the defaults file); the documented value is `turns`

### CORTEX_SECOND_ATTEMPT_UNTIL_BUDGET

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SECOND_ATTEMPT_INFORMED

R254 (10-13, dark): 1 = attempts >= 2 receive the PRIOR ATTEMPTS block — each earlier attempt's verdict, open items, plan (= its reading of
the task) and final message appended to the task content; banked as informed.attempt<k>.txt + event phase=informed.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HTTP_TIMEOUT_MS

CORTEX_HTTP_TIMEOUT_MS — HTTP timeout for the NON-STREAMING chat call (2026-10-05). The openai SDK default (600 s, 2 retries) bounds the
whole response body; a 384K-token thinking turn decodes 20–70 min, so the default would abort it and retry at double cost. Unset =
derived from the request's max_tokens at 50 tok/s with a 600-s floor (65,536 → 1,311 s; 393,216 → 7,864 s); integer ms overrides.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_WALL_SUMMARY

CORTEX_WALL_SUMMARY / _TIMEOUT_MS — HB-WALL-SUMMARY (DARK, 2026-10-01). On a reasoning-exhaustion wall, before HB-WALL-DROP removes the

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_WALL_SUMMARY_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_KILL_GUARD

HARNESS BIN DIR (2026-10-17, no lever): `<CORTEX_HOME|~>/.cortex/bin`, when it exists, is prepended to the Bash tool's PATH next to the
kill-guard shims (executors/utils/killGuard.ts harnessBinDir). Purpose: harness-provided command-line tools the model reaches from
Bash in the narrow bash+edit frame — the Grep tool fires 0/2,235 calls there (sgrep-assessment-2026-10-14.md), every search is a Bash
`grep`/`rg`. Drop `sgrep` (or a vendored `rg`) into the dir and the orient scaffold's one search line advertises it
(docs/prompts/orient-scaffold.sh: "-- search: prefer rg … | sgrep …"). Absent dir / absent binaries = byte-identical. Bench containers
get ripgrep from apt and sgrep from the box package cache (the bootstrap downloads the pinned release from
github.com/Spitfire-Products/cortex-tools with a sha256 check; 10-18) — fail-soft on both. Repl/local: scripts/install-cortex-tools.sh.
CORTEX_KILL_GUARD — HB-KILL-GUARD (2026-09-30, DEFAULT ON). The Bash tool runs every command as `bash -c "<command>"`, so a model's
`pkill -f "<pattern>"` always matches its OWN shell, and `pkill -f node` / `killall node` / `kill $(pgrep -f node)` reaches the harness
server. TB4.0 c21ba cumulative-layout-shift r3 (4.124.36): `pkill -f "next-server"; pkill -f "next start"; ...` → the tool shell got
SIGTERM and the run ended NonZeroAgentExitCodeError 29 min in. on (default): pkill / killall / pgrep wrappers first on the Bash tool's
PATH (foreground + run_in_background spawns); targets resolved with the real pgrep, then PROTECTED pids dropped — the calling shell +
its ancestors, the harness server (CORTEX_SERVER_PID) + its ancestors, and every process descended from those ancestors other than
through the server (bench adapter request, process recorder); anything the model started stays killable. Skips are reported on stderr
("[harness] pkill: left N protected process(es) alone"). Not covered: `kill <literal pid>`, `ps | xargs kill`, TmuxSession panes.
off: no wrappers, spawn env unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PID1_GUARD

CORTEX_PID1_GUARD — R209 HB-CONTAINER-PID1 (DARK, 2026-10-01). c23gb r1 exit 137: the agent SIGKILLed `supervisord` with os.kill inside
a Python script (no shell kill guard can see that); PID 1 was /app/entrypoint.sh doing `wait $supervisord_pid`, so PID 1 exited, the
container stopped and the harness was SIGKILLed. on: at the first tool_result boundary (the boot observation, normally orient's output;
independent of the tool anchor) the harness reads /proc/1/cmdline and the direct children of PID 1 (/proc/*/stat ppid == 1, the harness
and its ancestors excluded, max 3) and, when PID 1 is not the harness, appends ONE system-reminder: "Container init: PID 1 is `<cmd>`; it
supervises `<child>` (pid N). Killing pid N (or PID 1) stops the container and ends your session — restart services through their
supervisor (e.g. `supervisorctl restart <name>`) instead." Linux-only, one /proc pass, fail-safe (any read error → no note). One-shot
per orchestrator. Event pid1_guard {noted, pid1Cmd, children, chars} when the note is added. off: nothing read, nothing added.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PLATEAU_STOP

CORTEX_PLATEAU_STOP / _REL / _WINDOW / _MIN_POINTS — R210 HB-PLATEAU-STOP (DARK, 2026-10-02). v39a layout-config-recreation2: the
agent cannot see the grader's pass threshold on an optimization task, so it polished a self-computed score for 5.3 h (483 iterations,
840,636 → 851,547 with ever-finer searches); budget steering reports time left, never "enough". Operator design = a PLATEAU VARIATION
TARGET. on: at the first tool_result boundary (same carrier as the R209 PID 1 note) ONE system-reminder asks the model, when optimizing
a measurable objective, to print `PLATEAU_METRIC <name>=<number> dir=<max|min>` after every evaluation and keep the deliverable at its
best result. Every tool round, the tool_result texts are scanned for that line (last occurrence per result wins); a per-session series
is kept per metric name (orchestrator/plateauStop.ts). Plateau = n >= MIN_POINTS and the best of the last WINDOW reports improves on
the best before them by < REL, relative (max: (bestRecent-bestBefore)/|bestBefore|; min inverted; a series that got worse counts).
The first plateau steers ONE reminder on the budget-steering channel (appended to the round's first tool_result, steering_injected
kind 'plateau'): "PLATEAU: your <name> improved only <x>% over the last <window> evaluations (target ≥ <rel>%). Stop optimizing.
Make sure the deliverable holds the best result (<best>), run the task's own verification/tests once, then finish." At most 2 per
session; the second only after >= WINDOW more reports with still no real gain. Events: plateau_metric_seen {name, dir, value} (once
per metric name), plateau_stop {name, dir, best, improvementPct, points, firing}. STATUS segment (with CORTEX_TURN_STATUS on): once a
metric was reported, the per-turn STATUS line gains ONE segment for the most recently reported metric — `score <name>: best <v> (<n>
evals); +<x>% over last <window> (target ≥<rel>%)`, plus ` — PLATEAU` while the detector says plateau (improvement part only once the
series is comparable). No metric seen or lever off → STATUS byte-identical. off: no instruction, results not scanned, no segment.
REL = relative-improvement target (default 0.002 = 0.2%); WINDOW = most recent reports compared (default 6); MIN_POINTS = reports
needed before any stop can fire (default 8). Bad values fall back to the defaults.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PLATEAU_REL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PLATEAU_WINDOW

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PLATEAU_MIN_POINTS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BASH_OOM_PRIORITY

CORTEX_BASH_OOM_PRIORITY — R156 HB-OOM-CHILD-PRIORITY (4.109.0, 2026-09-16). mp-checkpoint-consolidation (tb4-flash-v3) and
extract-moves-from-video r3 (tb21-a21l) both died `Command failed (exit 137)` while a model-launched heavy process ran (three 600-s Bash
promotions in a row; a video decode): the OOM killer took the agent command including cortex-server — no response, no metrics row,
trajectory frozen. The Bash child shell now writes 1000 to /proc/self/oom_score_adj before the command (foreground and background
spawns; every descendant inherits it), so the kernel prefers the model's process over the orchestrator and the model sees "Killed" in the
tool result instead of the session vanishing. Linux only; best-effort; default on; 'false' = byte-identical command composition.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BUDGET_CONTINUE_MAX_NUDGES

CORTEX_BUDGET_CONTINUE_MAX_NUDGES — R157 R151-v2 (4.109.0, 2026-09-16). Field audit of R151 on tb4-flash-v3: the budget line fired
in 63/63 sessions and the nudge 13 times, but detectOpenItemsText missed 36 of 52 failing finishes — 8 of them explicit surrenders
("TASK NOT COMPLETE", "I did not prove", "did not fully solve", "honest status report", "fails the task's real success criterion",
"unable to") — and every nudged session finished on the very next turn (one-shot). OPEN_ITEMS_RES is broadened with those shapes
(tested against all 63 final messages: +8 catches, 2 pass-side false positives costing one nudge each) and the nudge re-arms up to
MAX_NUDGES per turn (default 2; 0 = off; max 10) with a firmer second text; event budget_continue_nudge carries {nudge, maxNudges}.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MENTOR_CONSULT_BUDGET_TOKENS

CORTEX_MENTOR_CONSULT_BUDGET_TOKENS — R158 HB-CONSULT-BUDGET (4.110.0, 2026-09-16). tb4-flash-v3 pretrain-shard-corruption: the
AskForAdvice mentor answer (mentor thinking off, 400-token content cap) came back finish_reason=length, 1721 chars, cut mid-sentence,
and the episode banked truncated:false (the flag was only set on the thinking-on empty-content path). Default hint cap 400 -> 800
(clamp 100..4000); `truncated` now follows finish_reason=length on every helper call.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_RESOLVER_MAX_REJECTS_BUDGETED

CORTEX_ENDTURN_RESOLVER_MAX_REJECTS_BUDGETED — R160 HB-RESOLVER-BUDGET-CAP (4.111.0, 2026-09-16). Dig into the 27 confident-wrong
TB4.0 finishes (tb4-flash-v3): the EndTurn resolver was NOT the weak link — it saw the gap in 16 of the 22 sessions it judged (kv-live-
surgery "3.2x, not 5x"; rs-archive-clone "bad 3 of 288 — match the reference's decision boundary") and VETOED; the model came back
with the same attestation, the second GAP hit CORTEX_ENDTURN_RESOLVER_MAX_REJECTS=2 and the finish shipped as a fallback-accept a
median 24 min into an 8-h budget (median 3.5 min after the last veto). The liveness cap was sized for chat turns, not 8-h tasks.
Now the cap is BUDGET-AWARE: while >= CORTEX_BUDGET_CONTINUE_MIN_REMAINING (0.5) of the wall budget remains, up to MAX_REJECTS_BUDGETED
vetoes (default 6; clamp 0..20; 0 = liveness cap only); below that fraction or without a deadline, the liveness cap (2) as before.
From the second veto the fix plan carries an escalation line ("veto N of M, ~Xh left — close it or name the hard limit under
open_items"). Event endturn_resolver gains {cap, capLiveness, capBudgeted, remainingFrac}. Cost: false GAPs on passing work (4 of the
9 judged passes ended on a GAP and still passed) now cost up to 4 more judge cycles — tokens, not correctness. A/B lever.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BUDGET_FLOOR_S

CORTEX_BUDGET_FLOOR_S — R233 HB-BUDGET-FLOOR (DARK, 2026-10-05). The resolver's budget-aware rules (R160 budgeted reject cap, R173 gap hold,
R173c veto floor) and the R166 evidence cap key off a FRACTION of the wall budget; on 900-s MiMo tasks that let up to 6+3 re-work cycles run
inside the last 7.5 minutes (10-05 single-lever arms: bundle 17/40, bundle minus MAX_VETOES=3 25/40, vetoes 37 → 20). The second-attempt
chain's ABSOLUTE floor (>= 20 min) is why it stayed harmless. This lever is that floor for the judge: when fewer than N seconds remain,
remainingFrac is reported as 0 (liveness cap 2, no gap hold, veto floor applies) and the evidence cap collapses to 1; events carry
budgetFloor {active, floorS}. 0/unset = unchanged. Suggested arm value 1200 (= the chain's floor). Makes ONE bundle safe on both benchmarks
once measured. Why not TURN_STATUS: measured neutral-to-positive on short tasks (cwbts 22 vs cwbmv 25).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BUDGET_FLOOR_MODE

CORTEX_BUDGET_FLOOR_MODE — R233 v2 (2026-10-04). evidence (default): under the floor ONLY the R166 evidence cap collapses to 1; the R160
budgeted cap and the R173 gap rules keep their fraction logic. all: the v1 behaviour (every fraction rule sees below-budget) — measured
10-04 to over-correct (cwbfl 20/40 vs bundle−MAX_VETOES 25/40: accept-with-gap doubled). Events carry budgetFloorMode.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SEMANTIC

CORTEX_JUDGE_SEMANTIC / CORTEX_JUDGE_PROGRESS_MIN_CALLS / CORTEX_JUDGE_ESCALATE_REASONING — R165 HB-JUDGE-SEMANTIC (4.113.0, 2026-09-16,
operator: "stop hamstringing ourselves"). Three of the last four fixes were regex patches on SEMANTIC decisions (task-shape gate R161,
open-items phrases R151/R157, a fixed veto count R160) and each fit the last run's specimens. New split: deterministic code gathers
objective evidence and enforces limits; the judge decides everything semantic. SEMANTIC (default on): (1) every tool-using finish is
adjudicated (no task-shape regex gate; the deadline-exit mentor likewise); (2) the regex surrender/open-items nudges DEFER when the judge
adjudicated the finish (they remain the zero-cost path when the judge is off); (3) the judge emits `CONFIDENCE: high|medium|low` and
`CHECK: <cmd>` lines — the harness RUNS the named checks (bounded, up to 3) before the next adjudication and shows the results as ground
truth (the objective qualifier); (4) GAP is graded: low confidence with no failed check is accept-low-confidence, not a veto; (5) the veto
count is replaced by a PROGRESS condition — another veto needs >= PROGRESS_MIN_CALLS (3) tool calls since the last veto or a named check
now passing; a re-attest without progress gets ONE reasoning-on re-judge (ESCALATE_REASONING, per-surface CORTEX_ENDTURN_RESOLVER_REASONING
forced on for that call) and then accept-with-gap (event endturn_gap_accepted carries the plan + checks) — the R160 budgeted cap stays
as the ceiling. The judge prompt now carries PRIOR VETO ITEMS + harness-observed PROGRESS and must grade each prior item CLOSED/OPEN
first. Events: endturn_resolver gains {semantic, action, confidence, namedChecks, namedRan/Passed/Failed, callsSince, progressed, escalated}.
CORTEX_JUDGE_SEMANTIC=false restores the 4.111/4.112 gating byte-for-byte (the A/B control).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_PROGRESS_MIN_CALLS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_ESCALATE_REASONING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_VETO

CORTEX_JUDGE_VETO / CORTEX_JUDGE_EVIDENCE_MAX_VETOES — R166 HB-JUDGE-EVIDENCE-VETO (4.114.0, 2026-09-17). Field read of R165 on the
TB4.0 38-task A/B (control = 4.111 gating, semantic = R165; both arms 4.113.0, 7 lanes, 3 vCPU/lane): the judge's FIRST verdict was GAP
on 18 of the 19 solutions the grader accepted (control 10/10, semantic 8/9) and it granted MEETS to 22 solutions the grader rejected
(9 control, 13 semantic); its own named checks FAILED on 6 passing solutions (one session: all three checks exit 1 with no output — the
checks were broken, not the work); 34 vetoes were issued while every named check passed; 33 of 76 sessions ran to the 6-veto cap, and
the R165 progress gate never fired (any passing check counted as progress — R166a fixes it to newly-passing checks). Outcome: control
10/38, semantic 9/38, paired 5 vs 4 discordant — a wash bought at ~165 judge calls per arm. Opinion has no discriminative value, so
opinion no longer holds a finish. VETO=evidence (default): the harness runs the checks the verdict names IMMEDIATELY (up to 3); a GAP
holds the finish only when one of them FAILED, at most EVIDENCE_MAX_VETOES (1) times per session, and the junior sees the failing
command output in the HELD message; every other GAP is accept-with-gap (plan + checks on the endturn_gap_accepted event for
adjudication). VETO=opinion restores the R165 policy; VETO=never records only. Events: endturn_resolver gains {vetoMode, evidenceCap,
namedRanNow}.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_EVIDENCE_MAX_VETOES

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_VERIFY_SCALE

CORTEX_VERIFY_SCALE — R208 HB-VERIFY-AT-SCALE (DARK, 2026-10-01). c23 payments-pipeline-fix 0/6: the agent applied a plausible fix,
verified it with its own small run (latency 0.2–1.9 s) and finished; the hidden tests ran ~920k records against a 5 s SLA and measured
8–22 s. The EndTurn judge accepted the small-scale self-report. on: the judge persona (resolverSystemPrompt) carries ONE extra rubric item
(RESOLVER_SCALE_CLAUSE): does the verification reproduce the scale, volume, concurrency and timing the task's tests will use (data size,
records/requests, parallel clients, restarts, time limits) rather than a toy run? Evidence that covers only a smaller run is a GAP, and
the judge names a CHECK at the stated scale — under VETO=evidence that check is what can hold the finish (45 s check cap applies).
off: persona byte-identical. Events: verify_scale_item {surface, clauseChars, roundsUsed, meets, parsed, confidence} per adjudication;
endturn_resolver gains {verifyScale}. Needs CORTEX_ENDTURN_RESOLVER=true.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RULE_INPUTS

CORTEX_RULE_INPUTS / CORTEX_RULE_INTERP / CORTEX_RULE_HOLDOUT / CORTEX_RULE_INDEP — R211–R214 HB-TASK-RULES (DARK, 2026-10-02). TB4.0
requirement-miss pass over the 16 never-passed tasks that fail ONE identical hidden test every run: an input field ignored or a given
constant altered to make the problem feasible; an ambiguous convention settled by heuristic while the right alternative sat in the
agent's own caveats; passing the visible sample / own oracle while hidden variants fail; producer = verifier with measured discrepancies
left unreconciled. Four general rules, each its own flag (off | on) so they can be A/B'd, each with TWO carriers (training/taskRules.ts):
A planner — one doctrine bullet per active rule in the lift-plan persona (plannerSystem; one combined block just before the output
instruction, after the CORTEX_LIFT_PLAN_SCOPE bullet), so the plan carries the step; B judge — one rubric clause per active rule appended to
the EndTurn judge persona after the R208 scale item (resolverSystemPrompt): evidence that does not establish the rule is a GAP with a
concrete CHECK. All off → both personas byte-identical. The rules only ask for MORE verification. Events: task_rule_plan {rules,
blockChars, planChars, retire} once per session when the delivered plan was written under them; task_rule_judge {surface, rules,
clauseChars, roundsUsed, meets, parsed, confidence} per adjudication; endturn_resolver gains {taskRules}. Carrier A needs
CORTEX_LIFT_PLAN on; carrier B needs CORTEX_ENDTURN_RESOLVER=true.
R211 INPUTS = L1 input-coverage audit: every field/column/parameter of the provided inputs accounted for; given constants never changed.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RULE_INTERP

R212 INTERP = L2 interpretation enumeration: named alternatives each computed; keep the one consistent with every explicit hint and all data.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RULE_HOLDOUT

R213 HOLDOUT = L3 held-out / variant validation: when hidden inputs or generalisation are implied, validate beyond the visible sample.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RULE_INDEP

R214 INDEP = L4 independent verifier: final check must not reuse the producing logic; unreconciled measured discrepancy blocks the finish;
run the task's own verification commands/limits.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TURN_CONTRACT

CORTEX_TURN_CONTRACT — HB-TURN-CONTRACT (4.115.0, 2026-09-17; Terminus-2 disparity "suppress vs channel"). The boot-minimal door SUPPRESSES
deliberation ("Prefer acting over deliberating"; tuned at effort low). At effort high the model fought it: tb4-flash-v3 had 58 turns in
23 sessions reason to the 65536 cap and emit nothing (R153). Terminus 2 CHANNELS deliberation: think freely, then every response must
carry analysis + plan + the action, and a length-truncated turn is re-issued at the SAME effort with an explicit "none of your actions
were performed, you exceeded N tokens, re-issue in smaller steps" message. =channel: the boot prompt drops the suppression clause and
appends the ANALYSIS/PLAN/action contract; the R153 exhaustion nudge becomes the Terminus message (cap named) and the effort backoff
defaults OFF (CORTEX_REASONING_EXHAUST_BACKOFF=true overrides). '' (default) = the shipped door, byte-identical. Probe 2026-09-17:
DeepSeek has NO hard reasoning budget (thinking.budget_tokens / max_reasoning_tokens ignored; reasoning_effort is the only soft lever;
reasoning counts inside max_tokens and starves the answer) — both harnesses hit the same wall; this lever changes the RECOVERY and the FRAME.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FAMILY_PRESETS

CORTEX_FAMILY_PRESETS — R217 (4.124.44, 2026-10-02). promptPreset 'boot-minimal' is set ONLY on the 5 DeepSeek cards, and it is the only
prompt that points the model at the `.cortex/orient` script — Claude/GPT/Grok/Gemini got the full corpus and never the orient pointer, so
the ORIENT_* / baseline levers were unreachable for them. on = a card WITHOUT its own promptPreset gets its family preset; today ONE
generic preset for every family, 'boot-minimal-generic' = the boot-minimal text minus the DeepSeek-tuned "Prefer acting over
deliberating." clause (tuned at DeepSeek effort low; fought at high effort, R153), same minimal mass, same orient pointer, same
delegation-hint / turn-contract levers. DeepSeek cards unchanged; env CORTEX_PROMPT_MASS / CORTEX_SYSTEM_PROMPT_FILE still win.
off/unset (default) = byte-identical (non-DeepSeek cards keep the full corpus).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FINISH_CONFIRM

CORTEX_FINISH_CONFIRM / CORTEX_FINISH_CONFIRM_MIN_REMAINING / CORTEX_FINISH_CONFIRM_MAX — R167 HB-FINISH-CONFIRM (4.116.0, 2026-09-17,
pilot-12 hand-curation). The early-finish class is the whole game on the confident-wrong tail: 8/12 first finish attempts per arm
had >= 70% of the wall budget left (Terminus 2 too: 8/12 confident-wrong finishes in 15–105 min, its bare "are you sure" changed
nothing). Two grounded defects: (1) R165 deferred the budget-continue/surrender nudges whenever the judge adjudicated, INCLUDING
accept-with-gap — coq-block-bound surrendered honestly ("I did not complete the task", Admitted remains) at 73% budget left and
nothing pushed back; (2) the judge's accept-with-gap plans named REAL gaps (mvcc: `make repro` never run; hof: invalid CS;
rs-archive: malformed-input mismatches; coq: Admitted) that were recorded and never shown to the model. FIX: when the judge would
accept WITH a gap and >= MIN_REMAINING (0.3) of the budget remains, the finish is HELD once (MAX=1) with a zero-model-call
confirmation carrying the budget left, the reviewer's plan (advisory) and the junior's own open_items; the next EndTurn stands
unless an evidence veto (R166) applies. An accept-with-gap no longer silences the R151/R157 nudges (judgeOwnsFinish excludes it).
Event: finish_confirm {action, remainingFrac, confirms, planChars, openItems}. =false restores 4.115.0.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FINISH_CONFIRM_MIN_REMAINING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FINISH_CONFIRM_MAX

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MEETS_CONFIRM

CORTEX_MEETS_CONFIRM / CORTEX_MEETS_CONFIRM_MIN_REMAINING — R168 HB-MEETS-CONFIRM (4.117.0, 2026-09-17, pilot-12 rerun read). A MEETS was
unconditional: decideVetoAction accepted it on the verdict string alone, the judge's own CHECK: lines were never run for a MEETS, and
R167's hold excluded MEETS by construction — 2–3 sessions per arm finished on a WRONG MEETS at 81–92% budget left and walked straight
through (html-js-filter, mvcc-lsm-compaction, gsea). FIX: with the lever on the judge persona demands one to three `CHECK:` lines whose
PASSING proves the task's own criteria; the harness runs them at once; a MEETS with no passing evidence (nothing named, or every named
check failed/inconclusive, and the workspace's own check entry point did not pass) with >= MIN_REMAINING (0.5) of the budget left is
HELD once — sharing CORTEX_FINISH_CONFIRM_MAX with R167 — with the check results, the budget and the junior's open_items; an
unverified MEETS also no longer silences the R151/R157 nudges. A MEETS backed by a passing check stands. Event: finish_confirm
{action:'accept', meets:true, evidencePassed, checksNamed, namedRanNow, namedPassed, …}. =false restores 4.116.2 byte-for-byte.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MEETS_CONFIRM_MIN_REMAINING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MEETS_CONFIRM_WEB

CORTEX_MEETS_CONFIRM_WEB — R168 on WEB turns. Default: a turn that read web results (Browse / WebFetch / WebSearch) and changed no files
has its MEETS evidenced by that output (no hold). hold = the old behaviour (held once as "UNVERIFIED … named NO command").

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_REVERIFY

CORTEX_BROWSE_REVERIFY — after a browse delegate returned a COMPLETED report in the turn, the first Browse call whose task reads as
re-verification ("verify", "double-check", "independent", "final pass", "raw data capture") is answered with the reason not to instead of a
new delegate; asking again runs it; Browse calls for other work are untouched. allow = off.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SUBAGENT_ENDTURN

CORTEX_SUBAGENT_ENDTURN — EndTurn inside sub-agents (Browse, Task …). mechanical (default): the resolver judge is OFF in sub-agents (the
parent submits to its own EndTurn and reviews every sub-agent result); the cheap mechanical gates stay, and their grounded citations ride up
as the report's EVIDENCE block. off: no EndTurn gates in sub-agents at all. full: sub-agents inherit everything (old behaviour).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RESOLVER_WEB_EFFORT

CORTEX_RESOLVER_WEB_EFFORT — judge effort on web-only turns (the turn read web results and changed no files). Empty = the resolver's own
effort (CORTEX_ENDTURN_RESOLVER_EFFORT, default max).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FINISH_CONFIRM_WEB

CORTEX_FINISH_CONFIRM_WEB — R167 finish-confirm on WEB turns (web results, no file writes). Default: an accept-with-gap finish stands;
hold = held once ("~N min of the wall budget left") as on coding turns.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_CITE_ERRORS

CORTEX_ENDTURN_CITE_ERRORS — true = an ERROR tool result the agent read (a refusal, a failing test, a command error) may ground an EndTurn
citation (Stage 2). Unset/false = byte-identical: error results are excluded from the grounding corpus. EndTurn's own rejections never
count. Set by the user-* profiles.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DEBUG_TOOLS

CORTEX_DEBUG_TOOLS — 1 = print the nexus-desktop pin decision and the MCP tool names sent per request to the server stderr (diagnostic only,
2026-11-12 D7). Unset = silent.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_RESOLVER_WEB

CORTEX_ENDTURN_RESOLVER_WEB — off = the EndTurn judge skips a WEB-evidenced finish (web results read, no file writes; webTurnEvidenced) and
records endturn_resolver {skipped:'web-turn'}; the EndTurn gate stages still run. Unset/on = byte-identical. Set by CORTEX_PROFILE=user-hybrid.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_USER_HALT

CORTEX_ENDTURN_USER_HALT — default ON: when the desktop tool returns its latched STOP refusal ('desktop control is STOPPED by the user')
the turn is user-halted: the EndTurn gate accepts the finish without its stages and the judge skips it (decisions event
endturn_user_halt / endturn_resolver skipped:user-halt). Keyed on the desktop TOOL result, never on model text. off = old behaviour.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ANNOUNCE_STOP_GUARD

CORTEX_ANNOUNCE_STOP_GUARD — off | on. ON in the user-* profiles (user-fast / user-hybrid / user-careful) and for the runs the OS schedule
ticker starts (jobInvocation sets it unless the caller did); OFF in standard, every bench-* profile, off and tools-only (dark control:
request bodies byte-identical to a build without the guard). Never in a sub-agent (its final message is a report to its parent) and never
in a user-halted desktop turn. The fault: a turn ends on "I will start X" and nobody continues it. When the closing part of the final
message (last ~600 chars / 3 sentences) promises the agent's OWN future work ("I will / I'll / I'm going to / next I will / let me now /
my next step is to" + an action verb) and names no blocker (waiting for the user's answer or go, another agent, a scheduled time, a running
job or an outside event), the turn is NOT ended: one short correction is appended at the tail of the history (the same append-only
mechanism as the surrender / EndTurn nudges; no earlier message is edited) and the turn continues, at most once per turn (a second
announcement is let through and logged). Works on both turn loops (stream and non-stream) and both end paths (EndTurn offered; a plain
final message). Questions, offers ("I can ... if you want"), quoted / code text and "the job will ..." are not announcements. Decisions
event announce_stop_guard {fired, letThrough, phrase, blockerStated, turnId, turnNumber, toolsRan, streaming}: fires AND excused announcements
are banked so a later pass can count fires and false positives. English only; the pattern tables are data (announceStopGuard.ts).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_NOOP_FINISH

CORTEX_NOOP_FINISH — off | on. ON in the user-* profiles (user-fast / user-hybrid / user-careful) and for the runs the OS schedule ticker starts
(jobInvocation sets it unless the caller did); OFF in standard, every bench-* profile, off and tools-only (dark control: request bodies
byte-identical to a build without it). The fault (field report 12-15, a scheduled mail poll): the poll found nothing and said "Same state -
no mail, ending the turn"; the EndTurn gate (ON everywhere) then wanted an attestation (2 nudges, then EndTurn with citations, rejects, a judge
review) and the announce-then-stop guard could bounce a closing "I'll check again": ~6 minutes of back-to-back turns for an empty poll.
When the FINAL message (or the EndTurn summary) is short (<= 280 chars, <= 4 sentences) and says nothing was actionable ("same state", "nothing
actionable / to do / to report / new", "no new mail / messages / requests / updates / changes", "no action needed", "all quiet", "inbox empty";
"ending the turn" only counts together with one of those) and the turn made no file edit, read / searched / used the web, mentions no error /
failure / cannot / timeout, and is not a sub-agent: the gate nudges, the EndTurn grounding stages, the judge, the surrender / budget nudges and
the announce correction stand aside and the turn ends. Decisions event noop_finish {stage, streaming}. English only; patterns are data
(orchestrator/noOpFinish.ts). Reproduced with a scripted provider (noOpFinishLoop.test.ts): lever off = 4 requests for an idle poll with the gate
on (tool, text, 2 EndTurn nudges), on = 2; an ungrounded-citation EndTurn chains off, is accepted on.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TUI_TITLE

CORTEX_TUI_TITLE — on | off. Default ON for the interactive TUIs (fuzzycortex, neoncortex) in every profile, in a real terminal only (never when
stdout is not a TTY). The TUI sets a stable terminal title "neoncortex <session8>" / "fuzzycortex <session8>" (xterm OSC 0) at start and on a
session change, after pushing the previous title (CSI 22;0 t), and pops it on exit (CSI 23;0 t), so automation and a person with many windows
find the right one. off / false / 0 / no = no title sequence is written. It touches no request: the model sees nothing of it (dark control
N/A). The state file `<cortex home>/.cortex/tui/<pid>.json` that `cortex sessions tui` reads is written regardless of this lever (it is not
terminal output). Code: core session/tuiPresence.ts.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TUI_HISTORY

CORTEX_TUI_HISTORY — on | off. Default ON for the interactive TUIs (fuzzycortex, neoncortex) in every profile. The prompts a PERSON sent are kept in
`<cortex home>/.cortex/prompt-history.jsonl` (one JSON line each, newest last, 1000 entries, owner-only 0600) so Up / Down and Ctrl+R (the
incremental reverse search, `(reverse-i-search)`term': match`) reach back across restarts. Never written: a scheduled / injected prompt, a prompt
longer than 4,000 characters (a pasted file; it stays in the session's list), a blank one. A prompt that matches the secret patterns (the vault /
environment values, key shapes, bearer headers) is stored MASKED. off / false / 0 / no = nothing is read or written (the history is the session's only).
It touches no request: the model sees nothing of it (dark control: request bodies byte-identical to 4.141.48). Code: core commands/promptHistory.ts.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SCAN_HOME

CORTEX_SCAN_HOME — 1 | true | on | yes. Default OFF. When the working folder of a TUI is the person's HOME folder (or a folder above it) the harness
runs NO whole-tree scan from it: the end-of-turn judge's workspace delta (`find . -newermt`, `git status`), the environment recon (`find .`
twice), a workspace snapshot and the per-turn git note say "working folder is the home folder: not scanned" instead. On macOS a walk of home
reaches ~/Library/Containers and ~/Library/Group Containers (other apps' data), the system asks "iTerm.app would like to access data from other
apps", and the blocked `find` waited on the unanswered dialog for 13+ minutes and leaked (the old timeout killed only the shell). ON = scan the
home folder anyway, but pruned (Library on macOS, .Trash, node_modules, .git, caches, other users' folders), capped at depth 4 and 8 s. Every
other folder is scanned as before (on macOS with `-path ./Library -prune -o` in front); every scan now runs under a hard limit that kills the
whole process group. Request bodies of an ordinary project folder are unchanged (dark control byte-identical). Code: core utils/scanExclusions.ts,
utils/boundedExec.ts, training/judgeEvidence.ts, training/liftPlanner.ts, utils/workspaceSnapshot.ts, system-messages/SystemReminderInjector.ts.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RESOLVER_WEB_RULE

CORTEX_RESOLVER_WEB_RULE — EndTurn judge web-answer rubric, appended to the judge persona on WEB turns only (web results read, no files
changed). A GAP must name a stated constraint the page evidence shows unmet (price, rating, size, location, date, count, a required filter),
an answer the evidence contradicts, or a required fact with no evidence; NO wording vetoes (a site's own synonym/abbreviation satisfies a
required term, e.g. GTX = GORE-TEX, even when a plan step asked for the literal word); a stated "exact item does not exist, closest match is X"
is a finished answer. off|false|0 = the grader-oriented persona only. Coding turns are unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_CARRY

CORTEX_BROWSE_CARRY — follow-up Browse after a COMPLETED browse report in the same turn: the delegate's task is prefixed with the earlier
task, an excerpt of its report (last ~1,800 chars) and the URL it ended on / cited last, with "Start at: <url>" (unless the new task names
its own start) and "do only what the task below adds; do not redo the search from the home page". Skipped when the new task names a site
other than the one the earlier pass ended on. off|false|0 = every Browse starts fresh. Recorded as steering_injected kind browse_carry.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_TOOL

CORTEX_SCOPE_CHECK — EndTurn Stage 6 (packages/core/src/training/scopeCheck.ts), deterministic, zero model calls, at most ONE hold per turn,
in parent AND sub-agent turns (mechanical gates). When the task names a place (a US ZIP, "near / around / close to <Place>", "within N
mi|km") and the NEWEST tool output that shows a result set is unscoped — a SELECTED / displayed Nationwide / All distances choice (never the
bare word: page titles say "…for Sale Nationwide"), or a main result count of 5,000+ that the text does not itself set aside as site-wide —
the finish is held: apply the scope on the source (distance / location / radius filter or query constraint) or say explicitly it cannot be
applied / nothing matches inside it. A newer scoped state (radius=75 URL param, "within 10 miles", a selected N-mile choice) clears older
nationwide output. Inert on tasks that name no place (most TB4 / MiMo tasks). off|false|0 = no check. Event: scope_check.
CORTEX_BROWSE_TOOL — off hides ONLY the Browse delegate tool (the main model drives the nexus-browser MCP tools itself; pair with
CORTEX_MCP_AUTOCONNECT=nexus-browser + MCP_AUTO_INJECT=true). Set by CORTEX_PROFILE=tools-only.

**Shipped default:** not set (commented out in the defaults file); the documented value is `on`

### CORTEX_SCOPE_CHECK

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BROWSE_PROBE_GUARD

CORTEX_BROWSE_PROBE_GUARD — the turn's FIRST Browse call that only asks whether the site loads / what it shows / which URL it lands on is
answered once with the reason to send the whole task (each call is a fresh browser; the agent handles walls itself); re-sending runs it.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TURN_CONTRACT_ENFORCE

CORTEX_TURN_CONTRACT_ENFORCE / CORTEX_TURN_CONTRACT_ENFORCE_MAX — HB-TURN-CONTRACT-ENFORCE (4.117.0, 2026-09-17). The channel contract as
a PROMPT clause did not take (pilot-12: 6% of tool-calling turns carried ANALYSIS + PLAN; 8/10 sessions ignored it). Terminus 2 does
not ask — its parser REJECTS a response missing the fields and re-prompts. This is that structural half: with ENFORCE=true a
tool-calling response whose visible text lacks a line-leading ANALYSIS and PLAN is rejected — its tool calls come back UNEXECUTED as
error results carrying the re-prompt — up to ENFORCE_MAX (2) times per turn, then the batch runs as-is (liveness). Finish batches
(EndTurn) are exempt. Pair with CORTEX_TURN_CONTRACT=channel (the prompt half). Events: turn_contract_reject {iteration, rejects,
max, missing, tools}, turn_contract_fallback. Default off = byte-identical.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TURN_CONTRACT_ENFORCE_MAX

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ACTION_PLAN_FIELDS

CORTEX_ACTION_PLAN_FIELDS — R172 HB-ACTION-PLAN-FIELDS (4.119.0, 2026-09-18, operator: "can we have the model output those as a structured
json requirement?"). Terminus 2's per-step shape is analysis + plan as FIELDS of the same JSON object as the commands. JSON mode
(response_format json_object) competes with native tool calling, so the faithful expression inside this harness is the action tool's
own JSON: with the lever on, Bash/Edit/Write schemas gain REQUIRED `analysis` + `plan` strings; a call missing either is returned
unexecuted with a corrective error EVERY time (no per-turn cap — unlike CORTEX_TURN_CONTRACT_ENFORCE, whose cap default 2 relented
in 10/12 pilot sessions; that clamp is raised to 10000 in 4.119.0 for a never-relent arm); valid calls have the fields stripped
before dispatch (executors + loop guards see bare params) and keep them in the canonical message, so every action's rationale is in
the trajectory. Event action_plan_reject {iteration, rejects, missing}. Cost: a few dozen output tokens per call. Default off.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_TOOL_ROUNDS

CORTEX_JUDGE_TOOL_ROUNDS / CORTEX_JUDGE_TOOL_ROUND_BUDGET_MS — R170 HB-JUDGE-TOOL-LOOP (4.117.0, 2026-09-17). The v2 of
docs/LIFT_MENTOR_PLANNER_EXPERIMENT_SPEC.md §2.2/§2.4 ("bounded tool-using mentor, turn-capped never token-capped"), built as a
HARNESS-DRIVEN text protocol over the existing single-shot helper call: the helper request path carries no tools (no tools/
tool_choice/tool role in any helper adapter), but the harness already RUNS judge-named checks (R166 runCheck) — the missing edge was
that the judge never saw the results of the commands it named in the same round. With ROUNDS > 1 the persona offers
`VERDICT: INVESTIGATE` + `CHECK: <cmd>` (read-only denylist: no rm/mv/git checkout/redirect-to-file/installs) + `READ: <path>[:a-b]`
(in-workspace file slices, 120 lines / 4 KB, binary + oversize refused); the harness executes them, appends an EVIDENCE block and
asks again, withdrawing the option on the last round or when the aggregate ROUND_BUDGET_MS (240 s) or 2x that of the wall budget is
gone; an INVESTIGATE after withdrawal abstains (never re-loops). Investigation checks that pass count as evidence for R168.
The thinking-on escalation is skipped when >1 round ran. Event endturn_resolver gains {toolRounds, roundsUsed, investigateChecks,
investigateReads, investigateRefused, roundLatencyMs, evidenceChars}; `mentor` describes the LAST call. Default 1 = 4.116.2.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_TOOL_ROUND_BUDGET_MS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_TOOL_AUTOLOOP

CORTEX_JUDGE_TOOL_AUTOLOOP — R170b (4.117.3, 2026-09-17, rerun-3 jl/jl2 field read). Offered INVESTIGATE (persona + closing
instruction, 4.117.2) the thinking-off flash judge NEVER took it: 0 investigations in the first 27+ adjudications at ROUNDS=3, while
it kept naming CHECK lines on its GAP/MEETS verdicts. The loop must not depend on the judge asking: with AUTOLOOP, a FIRST-round
verdict that names CHECK lines is treated as provisional — the harness runs them (read-only denylist), appends the EVIDENCE block
("your provisional verdict was …; decide again on these results") and asks once more; checks run in the loop are cached so the
R166 evidence pass does not re-run them. Event endturn_resolver += {autoLooped, toolAutoLoop}. Needs ROUNDS >= 2. Default off.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_GAP_HOLD

CORTEX_JUDGE_GAP_HOLD — R173 HB-GAP-HOLD (4.120.0, 2026-09-20; from the f1 curation r-tb4-f1-curation-2026-09-19.md: the judge often
named the real defect, the finish was accepted "with gap" because no harness-run check had FAILED (R166 evidence mode, effective veto
budget 1), and 96/100 failing sessions gave up with ~85% of the budget unused). With GAP_HOLD an evidence-mode GAP that names open
items is RETURNED to the junior — with or without a failed check — while >= CORTEX_BUDGET_CONTINUE_MIN_REMAINING of the wall budget
remains and the budgeted cap (MAX_REJECTS_BUDGETED, 6) allows; the R165 progress rules still apply (re-attest without progress →
one thinking-on escalation, then the finish stands). Below the floor, or with no deadline, R166 is unchanged. Event endturn_resolver
+= {gapHold, gapHoldable}. Default off.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_GAP_HOLD_JEV

CORTEX_JUDGE_GAP_HOLD_JEV / _MIN — R173b (4.120.0): typed gate on the hold via TypeSafe Jev (fixable_with_more_turns noul over the
task + the reviewer's items + the budget; ~0.3 s, $0.042/M input, zero output tokens; measured AUC 0.72 / ECE 0.06 on 262 sessions).
off (default) | shadow (bank jevFixable on the event, no control-flow change) | gate (hold only when P >= _MIN, default 0.3; fail-closed
to R166 when the call fails). Needs TYPESAFE_API_KEY in the executor env. The typed result changes control flow, never prose.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_GAP_HOLD_JEV_MIN

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_ACCEPT_GATE

CORTEX_JUDGE_ACCEPT_GATE / _MIN / _MAX / _TIMEOUT_MS + CORTEX_DECISION_MODEL / _URL — R260 HB-ACCEPT-GATE (4.124.84): an INDEPENDENT typed
decision model closes the resolver's ACCEPT. The resolver's hold cycles correlate with passing; its accept LABEL does not (accept precision
0.52–0.59 on t4in/rsa; false accepts = the judge grading its own prior checklist; rsa/rsb2/rsb3 A/B: removing the resolver buys nothing, the
verdict drives the chain's selection 7/10 vs 4/10). After every accept-class verdict the gate asks the bake-off's `done` + `verified` nouls over
GATE-INDEPENDENT evidence (task, final message, last 8 tool outputs, workspace delta, harness check output, budget — never the verdict/plan;
E0: the judge's opinion in the state collapses the AND to the judge). off (default, byte-identical) | shadow (bank P(done) in the
`accept_gate` event, decision untouched — the read that fits the threshold) | gate (P(done) < MIN → ONE more hold with the probability shown,
at most MAX per session, never below CORTEX_JUDGE_VETO_MIN_REMAINING; fail-open on timeout/error). CORTEX_DECISION_MODEL=jev (hosted,
TYPESAFE_API_KEY, MIN 0.30 from the 262-session read) | amos (self-hosted System One at CORTEX_DECISION_URL, no key; MIN fit per model).
Promotion bar (r260 design): accept precision >= 0.70 on the shadow read AND a gate cell that loses no passes.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_ACCEPT_GATE_MIN

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_ACCEPT_GATE_MAX

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_ACCEPT_GATE_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DECISION_MODEL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DECISION_URL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SPEC_TESTS

CORTEX_JUDGE_SPEC_TESTS / _MAX — R174 HB-SPEC-TESTS (4.120.0, 2026-09-20): BLIND spec-derived checks. At the first finish of a turn
a mentor call (endturn-resolver wire, its own persona) that sees ONLY the task text + environment report writes up to _MAX (4; 1..8)
read-only `CHECK:` commands that exit non-zero with a printed reason when a requirement the task states is unmet; the harness runs
them (R170 runner + denylist) at every adjudication, shows the results to the judge, and a FAILED spec check is objective evidence
for the veto (R166 checksFailed) — independent of the agent's own tests (83/100 failing sessions had their own test passing) and of
the judge's post-hoc checks (f1: 122 checks confirmed the agent's reading of the spec). Events: spec_tests {checks, genLatencyMs,
refused}; endturn_resolver += {specTests, specChecks, specRan, specPassed, specFailed, specInconclusive, specGenLatencyMs}. Default off.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SPEC_TESTS_MAX

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SPEC_TEXT

CORTEX_JUDGE_SPEC_TESTS_SAMPLES / CORTEX_JUDGE_SPEC_VETO_FRAC — R174d (in tree, 2026-09-27, r-specrel-2026-09-27): the blind spec checks are authored
SAMPLES times (1..5, default 3; parallel, thinking-off ≈3 s) and the veto evidence is the averaged per-sample spec-fail fraction ≥ VETO_FRAC
(0<f≤1, default 0.5) — not ANY failed check. And a MEETS is held ONCE (inside the evidence cap) when that fraction is reached: before
R174d decideVetoAction returned 'accept' on MEETS before looking at spec evidence, so the checks could never touch the confident-wrong finish.
CORTEX_JUDGE_SPEC_TEXT — R174e (2026-09-27, in tree): shown (default) | hidden. Hidden removes the spec checks' TEXT from the judge prompt and
the writer's veto message: spec evidence acts only through the averaged fraction gate (R174d); a judge CHECK line that echoes a spec
check is not run as a named check (closes the namedFailed bypass the sp arm hit); a fraction hold over a MEETS gives the writer a neutral
"re-verify each stated requirement against the task's own entry points; change nothing the task did not ask for" lead.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_REQ_COVERAGE

CORTEX_ENDTURN_REQ_COVERAGE — EndTurn Stage 4f requirement coverage (2026-09-27, in tree). Evidence: MiMo tb64 sweep, 186 failing hidden tests
in 111 failed sessions (.bench/mimo/fail-criteria-sweep-v2.jsonl, reasoning-first labels): 101 check a requirement the task states (72) or
implies (29), and the agent's own verification covered it only partially; 85 assert details the task never gives (AST shape, exact source
lines, hashes) — out of reach for any verification lever. Stage 4f extracts the task's OWN requirement clauses deterministically (bullets +
must/exactly/do-not/preserve/remain/unchanged/only sentences; 3–12 per MiMo task) and, once per turn, rejects a finish whose `requirements`
attestation leaves clauses uncovered, quoting them verbatim — no model, no invented check (the R174 lesson). Needs CORTEX_ENDTURN_REQUIREMENTS.
Banks `req_coverage` {clauses, uncovered, nudged}.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TOOL_DOCTRINE

CORTEX_TOOL_DOCTRINE — tool-description doctrine variant (2026-09-28, in tree). mimo-v1 = the three edits BOTH MiMo doctrine mines proposed
(sweep 320 sessions + verification cell 255): Read over bash file viewing (Read + Bash descriptions), no reference mining in parent dirs /
sibling projects / whole filesystem, ad hoc installs count as manifest changes only if the final manifest includes them. Anchored appends
(tested: every anchor exists once; unset = byte-identical). Wording keeps the install directive and project-test regression checks legitimate.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SPEC_TESTS_SAMPLES

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SPEC_VETO_FRAC

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_VETO_MIN_REMAINING

CORTEX_JUDGE_VETO_MIN_REMAINING / _GAP_HOLD_MIN_INTERVAL_MS / _GAP_HOLD_PLAN_MAX_SIMILARITY — R173c (4.121.0, 2026-09-20, cell g1
attribution r-tb4-g1-2026-09-20.md §3): the ONE attributable regression was an evidence veto at 15% budget (27 min left → fail; control's
judge accepted at 25% and passed); the three 6-hold failures re-finished six times inside 2–4% of the budget (the ≥3-call progress rule
passed while no work happened). Floor: below _MIN_REMAINING (0 = off; cell g2 arm: 0.25) no veto/hold of any kind — the gap is recorded
(event += belowFloor). Progress: a RE-hold needs ≥ _MIN_INTERVAL_MS (180000) since the last hold OR a plan whose token-Jaccard vs the
prior plan is < _PLAN_MAX_SIMILARITY (0.6); otherwise the R165 no-progress path (escalate once, then accept). Event += {holdProgressed,
msSinceLastHold}. The 4 pass flips (holds at ≥ 66% budget) are untouched by both.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_GAP_HOLD_MIN_INTERVAL_MS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_GAP_HOLD_PLAN_MAX_SIMILARITY

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SPEC_REPEAT_MAX

CORTEX_JUDGE_SPEC_REPEAT_MAX / _SPEC_TESTS_AT — R174b (4.121.0): g1 read — 4 of the 8 passing lever sessions had a "failing" spec check
(false failures; protein-autointerp drove 6 holds on two wrong checks). A spec check that FAILS with the identical first output line at
_SPEC_REPEAT_MAX (2) consecutive adjudications while no OTHER check failed is `suspect`: shown to the judge with a caveat, not veto
evidence (event += specSuspect). _SPEC_TESTS_AT=lift authors the checks in the background at task lift (formal-crypto's first finish
came at 12% budget; at finish the checks arrived too late to matter); default finish = 4.120.0 behaviour.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_SPEC_TESTS_AT

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER

CORTEX_JUDGE_REQ_LEDGER / _MAX / _HOLD_MAX — R187 HB-REQUIREMENT-LEDGER (4.124.12, 2026-09-23; DARK, default off). The consistency
lever the top-7 read named (tb4-consistency-top7-2026-09-23.md): five of the seven tasks flash passes ≥50% of the time fail on a
requirement the TASK TEXT STATES, and the failing run finishes EARLIER with more budget left, the resolver accepting — the writer's own
checks test the path it chose. At lift a mentor call (endturn-resolver wire, pro @ max, task text + env report ONLY) extracts each stated
requirement as `REQ n | kind | text | CHECK: cmd|NONE` (training/requirementLedger.ts); the writer sees the ledger with its plan of attack
("each line must be EXERCISED before you finish"); at every finish the harness runs the checks — FAILED = R166 veto evidence (with the
spec/named checks), OPEN (never passed nor failed) holds a finish that would otherwise stand ONCE (_HOLD_MAX), naming the open lines and
their checks; UNVERIFIABLE (CHECK: NONE) is shown to the judge only. Never below CORTEX_JUDGE_VETO_MIN_REMAINING. Events:
requirement_ledger (lines), requirement_ledger_delivered, endturn_resolver += reqLines/reqOpen/reqExercised/reqFailed/reqUnverifiable/reqHeld.
Differs from R174 spec tests (commands only, no writer-facing lines, no hold on "unexercised"). Cell: the seven tasks (n≈18 each) first.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_MAX

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_HOLD_MAX

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_JEV

CORTEX_JUDGE_REQ_LEDGER_JEV / _JEV_MIN — R187b (operator: "use jev in additional one-shot calls to verify the end turn meets the
requirements of the task"): E0 measured Jev as a WHOLE-task doneness judge at AUC 0.64 (weak; leg D, the Southbridge phase/forecast
read, no pass signal) but as a typed gate on concrete evidence at 0.98. The ledger makes doneness typed: after the shell checks, ONE Jev
call asks `met_<id>` per OPEN/UNVERIFIABLE line — "exercised AND met, judging only from the writer's attestation, the work-product tail and
the harness result" — and closes lines ≥ _JEV_MIN (0.7) with provenance `jev:`; the rest stay open (→ the hold). Jev never sees the judge's
verdict (gate independence). Default on when the ledger is on; needs TYPESAFE_API_KEY (fail-open to shell-only). Banked: reqJevAsked /
reqJevClosed / reqJevLatencyMs.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_JEV_MIN

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_TIMEOUT_MS

CORTEX_JUDGE_REQ_LEDGER_TIMEOUT_MS — ms for the lift-time ledger extraction (R187c; default = CORTEX_LIFT_PLAN_TIMEOUT_MS or 180000, thinking-aware).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_FAIL_VETO

CORTEX_JUDGE_REQ_LEDGER_FAIL_VETO / _MAX / _MIN_REMAINING — R192 HB-LEDGER-FAILED-VETO (4.124.18, 2026-09-23; operator: "build the
ledger-failed veto with jev arbitration in shadow"). L7 (15 rows): every failing consistency session ended accept-with-gap with 45–92% of
the budget left while a ledger line whose check the harness had JUST run was FAILED on the real defect (photonic R5 separation, telecom R8)
— the evidence existed and the acceptance policy accepted over it (one shared evidence veto per session, then accept-with-gap). With
FAIL_VETO=on a would-be accept-with-gap with a line FAILED at THIS finish is returned to the writer with the failing check + output, at most
_MAX (2) times per session, never below _MIN_REMAINING (0.25) of the budget. Precedence: judge veto > ledger-failed veto > R187 hold >
derivation hold. Narrower than R173 GAP_HOLD (g1 11 vs 9, g2 8 vs 9 — noise): it triggers only on an objective failing check for a STATED
requirement, never on judge prose. Unverifiable lines (sglang's class) are out of reach by design. Default off.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_FAIL_VETO_MAX

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_FAIL_VETO_MIN_REMAINING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_FAIL_JEV

CORTEX_JUDGE_REQ_LEDGER_FAIL_JEV / _MIN — R192 Jev arbitration of a FAILED line BEFORE the veto: one noul per line ("is this failure a
defect of the CHECK itself — wrong args/path/logic — rather than the work?") on the requirement, the check, its output and the writer's
attestation (the typed-gate-on-concrete-evidence role Jev scores 0.98 on; never a doneness call). off | shadow (default: ask + bank
`reqFailJev {asked, defects, probs}` in the endturn_resolver event, act on nothing) | on (p ≥ _MIN 0.7 → the line becomes UNVERIFIABLE,
check dropped, and leaves the veto set). Runs only when FAIL_VETO is on and a line failed at this finish (~0.4 s, pennies).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_REQ_LEDGER_FAIL_JEV_MIN

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_INDEPENDENT_DERIVATION

CORTEX_JUDGE_INDEPENDENT_DERIVATION / _TOL — R176 HB-INDEPENDENT-DERIVATION (4.122.0, 2026-09-21; design docs/R176_INDEPENDENT_DERIVATION_DESIGN.md).
The largest never-passed TB4.0 class (~14 tasks: foodstuff, roy-polymorph, glycan, gsea, hof, vigenere, sound-change, cargo, ctr,
shadow-relay, satb, takens…) is a computed value / exact artifact graded against a golden answer with NO ground truth in the container:
the agent's own test passes, the judge sees a consistent story, holds return the same wrong value (g1: foodstuff held 6×). Lever: on a
value-shaped task (isValueShapedTask: names an output artifact + computation language), before a finish that would otherwise STAND, a
mentor call (endturn-resolver wire, DERIVATION_SYSTEM persona; sees task + deliverable + agent summary) names the agent's method and a
DIFFERENT method and emits CHECK lines that print `VALUE name=…`; the harness runs them (R170 runner) and reconciles (relative _TOL,
default 1e-3; strings by containment). Disagreement + genuinely different methods → the finish is held ONCE with both values shown.
Never below the budget floor. Events: independent_derivation {valueShaped, methods, checks, derived, agreement, compared, held};
endturn_resolver += {derivation, derivationAgreement, derivationHeld}. Default off.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_JUDGE_INDEPENDENT_DERIVATION_TOL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME

CORTEX_FRAME / _CHOOSER / _CANDIDATES / _WAIT_CAP_S / _SCREEN_LINES — R179 HB-TERMINUS-FRAME + R178 typed chooser (4.124.0, 2026-09-21; design
docs/R179_TERMINUS_FRAME_PORT_DESIGN.md, docs/R178_TYPED_CHOOSER_DESIGN.md). The one variable never varied between our 18% and Terminus 2's 26.8
on TB4.0 flash is the FRAME. `CORTEX_FRAME=terminus`: the model gets ONE tool, FrameAction (+ EndTurn), works one tmux pane; each turn returns
the screen (ANSI-stripped, last _SCREEN_LINES), a STATE card computed in code (turn, commands, last rc from a PROMPT_COMMAND hook, budget,
repeats, digest) and the harness templates (WAIT / INTERRUPT / SHOW MORE / RUN THE TASK'S TEST / RE-READ / FINISH). The prefix stays cached
(one small tool schema; the contract is appended to the system prompt on turn 0 and pinned); only the tool_result changes. `_CHOOSER=jev`: a typed
reader (Jev) sees the raw screen + state + the writer's candidates — never the judge (E0: it echoes it) — picks the action (>= 0.3), refuses
unsafe (>= 0.7), restricts repeats to templates, flags an unaddressed on-screen error (the writer then gets the full screen once); fail-open to
candidate 1. Every turn banks a `frame_turn` event (candidates, pick, probabilities, provenance, rc, wait) = Lens A rows on agent actions.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_CHOOSER

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_CANDIDATES

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_WAIT_CAP_S

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_SCREEN_LINES

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_CONTRACT_EXTRA

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_KEY_GUARD

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_MIN_CANDIDATES

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_AUTHOR

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_AUTHOR_MODEL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FRAME_AUTHOR_WHEN

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HERDR_REPORTING

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HERDR_AGENT_NAME

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_USER_MD

CORTEX_USER_MD — the user's standing instructions for EVERY project (system slot `user_md`, priority 6 beside CLAUDE.md/AGENTS.md/CORTEX.md).
Unset = $HOME/.cortex/USER.md if it exists (absent = nothing injected); a path = that file; off|false|0 = disabled. ~/.cortex/CORTEX.md is only a
fallback a project CORTEX.md replaces, so team rules put there vanished inside real projects. A team setup script can write
~/.cortex/USER.md.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_STALE_SERVER

CORTEX_STALE_SERVER — what the `cortex` CLI does when the server already on its port is OLDER than the CLI (an update happened) or bound
to a DIFFERENT project directory than the cwd: restart (default) = stop it, wait for the port to free, start it here, verify version +
project | warn = continue on the old server | fail = exit 2. Why: m2 battery 11-14 — `cortex --new` ran on a pre-update server (no USER.md,
no 4.136.1 guard) bound to ~ (memory landed in ~/.cortex), and /health hard-coded version 4.0.0 so nothing could tell.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SERVER_STRICT_PORT

CORTEX_SERVER_STRICT_PORT — 1 = the server FAILS on a busy port instead of trying port+1. The `cortex` CLI sets it on every server it
starts (it only ever talks to its own port): the port hop leaked servers on 4001–4005 on the m2 while the CLI kept hitting the old one.
Unset (default) = the old hop behaviour for servers started by hand.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SERVER_HOST

CORTEX_SERVER_HOST — the address the headless server (`cortex-server`, the server the `cortex` command starts) listens on. Unset (default) =
127.0.0.1 (this machine only); since release 4.141.58 the default was 0.0.0.0 (every network interface) and the default flipped in release B
(the release after 4.141.60). A wide address (0.0.0.0, or one interface address) must be asked for here, and then needs a token (refused
without one), and the banner prints a WARNING line whenever the address is not loopback. For a container or another machine: set
CORTEX_SERVER_HOST=0.0.0.0 (or one interface address) and CORTEX_SERVER_TOKEN. Clients that are not told a URL use the literal
http://127.0.0.1:<port> (not `localhost`, which can resolve to ::1 first and then miss an IPv4-only bind). The dashboard (ENABLE_DASHBOARD)
and the terminal window's websocket read the same lever and already defaulted to 127.0.0.1. Why: the server answered any caller on any
interface, with CORS *, no credential and no Host or Origin check, and a server with no terminal runs every tool without asking (assessment
2026-12-19).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SERVER_AUTH

CORTEX_SERVER_AUTH — who the headless server lets in. token (default since the default flip, release B) = every route except the open ones
(GET /health trimmed to status + version, GET /, and the PR webhook, which checks its own HMAC signature) needs `Authorization: Bearer <token>`.
loopback (the default in 4.141.58-4.141.60: set it to get that same-machine behaviour back) = as token, and a request with NO token is ALSO accepted
when it plainly comes from a program on this machine: the TCP peer is loopback, there is no Origin header, Sec-Fetch-Site is absent
or same-origin/none, and the Host header is a loopback name carrying the server's port (a web page cannot satisfy all four). /shutdown and anything that
changes permissions or the approval mode need the token even from this machine. off = no token check at all (the host and origin guards stay on), a
loud banner, and the server REFUSES to start unless it is bound to loopback. A value that is not one of the three stops the server. The `cortex`
command, the terminal UIs, the benchmark adapter and the dev scripts send the token themselves (core/src/config/serverToken.ts: serverHeaders /
withServerAuth; scripts/lib/cortex-server-auth.sh), so a program on the same machine needs nothing set.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SERVER_TOKEN

CORTEX_SERVER_TOKEN — the server's bearer token. Unset (default) = a random 32-byte token kept per port in the global directory
(`~/.cortex/server-<port>.token`, file mode 0600): the server creates it when it starts, the `cortex` command, the terminal UIs and scripts on the same
machine read it, so nothing needs setting. Set it (at least 16 characters; `openssl rand -base64 32`) when another machine or a container reaches the
server on purpose, and pass it as `Authorization: Bearer <token>` (or `x-api-key: <token>`). Never printed in the banner.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SERVER_CORS_ORIGINS

CORTEX_SERVER_CORS_ORIGINS — comma list of EXACT browser origins (scheme://host[:port], e.g. https://app.example) allowed to call the server and the
dashboard from a web page. Unset (default) = none: the server sends no CORS headers at all and refuses any request that carries an Origin header
(403) before it parses the body. Never `*`, never credentials (a listed page still needs the token).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TUI_SCHEDULER

CORTEX_TUI_SCHEDULER — the in-session scheduler (operator 11-14: a first-class team member works through its TUI). While a fuzzycortex /
neoncortex window is open it OWNS ~/.cortex/schedules.json (heartbeat ~/.cortex/schedule-owner.json, stale after 150 s): a due job runs
as a turn in THAT session when nobody typed for 60 s (a draft in the box waits longer: CORTEX_SCHEDULE_DRAFT_GRACE_MIN), marked "[scheduled <tag>]"; `cortex schedule run-due`
(the launchd/cron ticker) stands down meanwhile and takes over again when the window closes. off = the window never runs jobs (the ticker
runs them headlessly as before). Default on.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SCHEDULE_MAIL_PEEK_CMD

CORTEX_SCHEDULE_MAIL_PEEK_CMD — a shell command TEMPLATE that keeps LEGACY `mailOnly` schedule jobs (schedules.json entries written as
`mailOnly: true` + `mailName`) working: at load time such a job is gated by this command, with `{name}` replaced by the job's `mailName`
(shell-quoted). Same rule as the `when` gate: the job fires only when the command exits 0 AND prints something. Unset/empty = a legacy mailOnly
job never fires and `cortex schedule list` shows "needs --when (legacy mail-only job)". New jobs: `cortex schedule add --when "<cmd>"`.
The package ships no mail integration; the --mail-only / --mail-name options are accepted but hidden.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SCHEDULE_DRAFT_GRACE_MIN

CORTEX_SCHEDULE_DRAFT_GRACE_MIN — minutes of NO keystrokes after which a due scheduled job runs although the input box holds an unsent DRAFT
(both TUIs; core config/scheduleDraft.ts decides, schedule.ts applies it before and after the job's `when` gate). Default 10; 0 = never run
over a draft (the job waits until the box is empty); fractions allowed; blank / junk / negative = the default. An EMPTY box is unchanged
(a job still starts after the 60 s idle grace); a draft always also needs that 60 s. The draft is KEPT: it is back in the box (text and cursor)
when the scheduled turn has ended, with one muted line "scheduled job ran while a draft was waiting; the draft is back in the box". Only WHEN
a turn starts changes, never what a turn sends: request bodies are byte-identical (dark control against the published build).
Why: a field report — a team agent's fuzzycortex took NO scheduled turn for 3+ hours because two stray characters ("ab") sat in its box; the
old rule ran a job only while the box was empty, so an abandoned draft blocked every job forever. neoncortex did not block (it ran over a
draft after 60 s) — it now follows the same rule, so the lever means the same in both windows.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HOOKS

CORTEX_HOOKS — lifecycle hooks (docs/hooks.md; operator go 2026-11-17). Hooks run only when ~/.cortex/hooks.json (CORTEX_HOME relocates it)
or <project>/.cortex/hooks.json exists (Claude-Code-compatible schema; events SessionStart PreCompact PostCompact UserPromptSubmit PreToolUse
PostToolUse Stop SessionEnd). off = never run hooks even when a file exists (a bench box that carries a team hooks.json). Sub-agents never run
them. Default on (no file = no hooks = request bytes unchanged).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HOOKS_MAX_CONTEXT_CHARS

CORTEX_HOOKS_MAX_CONTEXT_CHARS — cap on the hook context delivered into ONE model request (all hooks' stdout / additionalContext / prompt
text together; the rest is cut and marked). Default 20000.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HOOKS_TRUST_PROJECTS

CORTEX_HOOKS_TRUST_PROJECTS — 1 = load every project <dir>/.cortex/hooks.json without `cortex hooks trust` (CI / containers that build their
own repo). Default unset: a project file loads only when ~/.cortex/hooks-trust.json holds its exact sha256 (a cloned repo cannot run
commands by itself; an edit needs trusting again). The user file ~/.cortex/hooks.json always loads.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SESSION_SOURCE

CORTEX_SESSION_SOURCE — set by `cortex schedule` on the headless run of a job without a pinned session (value `schedule`): cli/bin/cortex.js
sends it with POST /sessions/new so the SessionStart hook sees source=schedule. `update` is also accepted; anything else = `new`. Not a
user lever.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HERDR_BIN

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TERMINAL_BACKEND

CORTEX_TERMINAL_BACKEND — R146 HB-HERDR-TERMINAL-BACKEND (4.108.17): the seam under Bash `persistentSession`, TmuxSessionTool and CreateArtifactTool
persistent/dev artifacts. auto (default) = herdr pane backend when HERDR_ENV=1 + `herdr` resolvable + `pane list` answers > tmux (TmuxManager)
> detached (R134). herdr backend: sibling pane via `pane split`, `pane run` + a __CORTEX_DONE_<id>_<rc>__ sentinel awaited with `pane wait-output`
(R139/R142 inherited), >4 KB or multi-line input via `send-text` bracketed paste (R140 inherited), reads capped at 10 KB middle-omitted (R141),
BashOutput/KillShell handles for pane-hosted runs. Explicit herdr|tmux|detached forces a backend (unsatisfiable herdr → one [WARN], fall through).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TUI_INCREMENTAL_RENDER

CORTEX_TUI_INCREMENTAL_RENDER / CORTEX_TUI_MAX_FPS / CORTEX_TUI_STREAM_VIEWPORT_RESERVE — R265 TUI-STREAM-FLICKER (4.129): the Ink TUIs
(neoncortex, cortex-cli) rendered with Ink defaults — every frame ERASED and rewrote the whole dynamic region (streaming turn + input + status)
at up to 30 fps, and once the streaming turn grew taller than the terminal Ink could neither erase nor reposition it, so the view jumped
(operator 10-19: "horrific screen flicker and text pane jitter … jumps around while streaming"). Fix: Ink incrementalRendering (changed
lines only) + a 20 fps throttle + the live turn capped to the last (rows − reserve) lines; the full turn lands in the Static history on
completion exactly as before. Measured on a 100x30 pty streaming a 70-line answer: see .bench/tui/{before,after}.metrics.json.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TUI_MAX_FPS

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TUI_STREAM_VIEWPORT_RESERVE

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SUBAGENT_RUNTIME

CORTEX_SUBAGENT_RUNTIME / CORTEX_HERDR_KEEP_DELEGATE_PANES — R147 HB-HERDR-DELEGATES (4.108.18). Task delegates can run as herdr agents in a
sibling pane instead of a forked IPC child: `pane split` under the parent's pane → `pane rename <name>` → `pane run` of the parent's own
cli agent-mode with --task-file/--result-file (prompt + env snapshot + controls ride a 0600 file the child unlinks; never argv) → wait loop
(`agent wait --until idle|done` slices + result file + exit sentinel) → transcript tail via `pane read` → the runner reports the pane's terminal
state (the child's own idle report is lost to the 250 ms coalesce at exit). Timeout = R133 limit + 15 s grace → C-c, status timeout with the
partial transcript. auto (default) = herdr only when HERDR_ENV=1, the herdr TerminalBackend resolves AND the parent auto-approves (herdr
delegates have no IPC approval channel); process = today's path; explicit herdr / Task `runtime:"herdr"` bypass the approval guard.
KEEP_DELEGATE_PANES default 1 (operator can inspect / `agent attach`); 0 closes the pane on completion. Rows: task_spawn.runtime[], delegate_pane.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_HERDR_KEEP_DELEGATE_PANES

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_REQUIREMENTS

Stage 4 (4.70.0, requires the gate ON): task-requirements attestation —
enumerate each stated requirement with what satisfies it + how it was
verified; mutating turns with no checks are challenged. Default OFF.
Values: false | true | strict. `strict` (4.90.0, item 10) adds two checks to Stage-4:
each `requirement` must be a VERBATIM clause of the task statement (paraphrase = lost
constraints) and each `verified_how` must quote the OUTPUT of a check executed THIS turn
(a claim with no matching tool output is rejected). Motivation: 4 pro fails
(cancel-async-tasks, dna-assembly, dna-insert, pytorch-model-cli) were 85-95% complete with
TRUE attestations verified against the model's own tests, not the task's exact constraints.

**Shipped default:** `true`

### CORTEX_ENDTURN_CITATION_LINEWISE

CORTEX_ENDTURN_CITATION_LINEWISE — Stage-2 citation grounding matches multi-line quotes LINE-WISE (every non-trivial
line verbatim in the corpus; contiguity not required) and the corpus includes Bash-authored text + the task statement.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

## DECISION STORE (prior-recall + recording)

### CORTEX_RECORD_DECISIONS

Append each tool decision to <PROJECT_ROOT>/.cortex/decisions.jsonl (default ON)

**Shipped default:** `true`

### CORTEX_LOOKUP_PRIOR_DECISIONS

Inject prior decisions as a <system-reminder> before tool use (default ON)

**Shipped default:** `true`

### CORTEX_DECISIONS_MAX_BYTES

decisions.jsonl self-rotates at this byte cap (default 2 MB)

**Shipped default:** `2097152`

### CORTEX_STANDING_RULES

STANDING RULES — the tool-time memory prior (2026-12-05, docs/RECALL_STANDING_RULES_SPEC.md). A rules file (regex<TAB>id<TAB>rule[<TAB>tools])
names commands the operator's memory says never to run a certain way; when a Bash/Shell call matches, ONE attributed <system-reminder> is
PREPENDED to that call's tool result (tail-only, cache-safe, AFTER the decision record so the store never persists it). Advisory only:
destructive-action prevention stays in permissions / PreToolUse hooks. A team can point CORTEX_STANDING_RULES_FILE at its own rules file.
DARK by default, in NO profile bundle: unset/false = the very same result object comes back (bench/headless byte-identical, nothing read).

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_STANDING_RULES_FILE

Rules file path (default <CORTEX_HOME|~>/.cortex/standing-rules.tsv)

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_STANDING_RULES_COOLDOWN

Tool calls before the same rule may show again in a session (default 25)

**Shipped default:** not set (commented out in the defaults file); the documented value is `25`

### CORTEX_WORK_RECALL

MID-LOOP WORK RECALL (2026-12-09, docs/RECALL_STANDING_RULES_SPEC.md "Mid-loop work recall"): a deterministic, NO-MODEL prior-context reminder. The
point: during a long task, remind the agent to check prior context before it derives, diagnoses or rebuilds something that already has history.
After CORTEX_WORK_RECALL_EVERY tool calls on one task (and CORTEX_WORK_RECALL_MIN_INTERVAL_S seconds since the last fire) a <system-reminder> is
PREPENDED, once, to the CURRENT tool result (tail-only, cache-safe): "your memory index is already in front of you; check what is NOT: the memory
archive, memories outside the index, past sessions; open a memory before relying on it", plus up to 3 CANDIDATES quoted (link target stripped) that share rare terms with the task (task prompt + the last
12 tool-call snippets). Candidates are what the agent does NOT already have in context (4.141.28): the list lines of the archive indexes next to
<cortex home>/MEMORY.md and <project>/.cortex/MEMORY.md (MEMORY.archive.md, ARCHIVE_INDEX.md) and the frontmatter name + description of memory files
NO hot-index line links. The hot index itself is only read to learn which files it already links (those, and files the per-prompt recall injected
this session, are dropped); archive lines marked HISTORY ONLY / SUPERSEDED and non-newest checkpoints (newest = by the date in the file NAME) are
dropped; a surviving line whose file is gone is quoted as text with "(file not found)". A task term in more than max(2, 20% of candidates) candidates
does not count toward a match. idf-weighted, >= 2 shared terms. The first fire of a task always
emits; later fires emit only when a matching entry NOT shown before in the session exists. The index part uses no helper model, no search process and no network: the indexes are
read at fire time and cached by path + mtime + size (<= 1500 memory files, <= 256 KB per index, first 1200 bytes of a memory file). Advisory only:
no prevention, no blocking; every failure is swallowed. NEEDS CORTEX_RECALL=true; inactive without it. DARK by default, in NO profile bundle:
unset/false = the very same result object comes back (bench/headless byte-identical, nothing read, nothing started).

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_WORK_RECALL_SEARCH

The reference-search part above (default true while CORTEX_WORK_RECALL is on; false = the index reminder only, so the two parts can be trialled separately)

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_WORK_RECALL_EVERY

Tool calls on one task (or since the last fire) before a reminder may fire (default 6, min 2)

**Shipped default:** not set (commented out in the defaults file); the documented value is `6`

### CORTEX_WORK_RECALL_MIN_INTERVAL_S

Minimum seconds between fires (default 90)

**Shipped default:** not set (commented out in the defaults file); the documented value is `90`

### CORTEX_WORK_RECALL_SESSION_MAX

Reminders injected per session (default 12)

**Shipped default:** not set (commented out in the defaults file); the documented value is `12`

### CORTEX_RECALL

PROMPT-TIME RECALL (2026-12-05, docs/RECALL_STANDING_RULES_SPEC.md §3): a BUILT-IN UserPromptSubmit context source. For an INTERACTIVE session
it ranks this machine's memory (~/.cortex/memory + <project>/.cortex/memory first, a Claude Code peer's ~/.claude/projects/*/memory lower),
skills and extra knowledge directories (CORTEX_RECALL_EXTRA_DIRS) against the operator's prompt with sgrep (<CORTEX_HOME|~>/.cortex/bin/sgrep; lexical scan when absent) and queues
the top hits through SessionHooks — the existing frozen per-message hook-context channel, so NO new prefix-mutation path. Because that context
stays attached to its prompt for the session, cost is bounded: CORTEX_RECALL_MAX injections per rolling 40 prompts, a per-file cooldown, <= 2.4k chars per
injection (each hit = path + description + a ~350-char EXCERPT of the matched passage, 2026-12-08: an agent given pointers alone opened none of 18 files), a score floor. Skips scheduled sessions, poll/cron prompts, sub-agents and prompts < 20 chars. DARK, in NO profile bundle; off =
nothing read, spawned or queued.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_RECALL_MAX

Max recall injections per ROLLING 40 PROMPTS of a session (default 6). Was a lifetime-per-session cap until 2026-12-08: a long-lived session went
silent after its sixth injection. A prompt that injects nothing now banks a `recall_skipped` event with the reason (cap | no-hits | below-floor |
cooldown | ineligible | error).

**Shipped default:** not set (commented out in the defaults file); the documented value is `6`

### CORTEX_RECALL_MIN_SCORE

Minimum absolute score for a hit to be injected (default 0.65; was 0.80 until 2026-12-08, 0.85 before the 12-07 shard staging)

**Shipped default:** not set (commented out in the defaults file); the documented value is `0.65`

### CORTEX_RECALL_LIBRARY_TIMEOUT_MS

Hard time box (ms) for the per-prompt recall LIBRARY slot (default 800; only with NEXUS_LIBRARIAN=auto and CORTEX_RECALL on): corpus_list + corpus_search {k:3, cwd} on the in-process librarian
server; on timeout or failure nothing is added and `library: {asked, shown:false, ms, skipped}` is banked on the recall event.

**Shipped default:** not set (commented out in the defaults file); the documented value is `800`

### CORTEX_RECALL_HISTORY_POINTER

History pointer (default on while CORTEX_RECALL is on): a prompt that reads as a question about earlier work or an earlier decision ("did we already…",
"why did we…", "what was decided…") gets one extra line telling the agent to search the session record (SearchConversationHistory, then
CanonListSessions / CanonPullSession) before answering — memory only holds what somebody wrote down. At most once per 5 prompts; banks
steering_injected{kind:recall-history-pointer}.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_RECALL_HISTORY

Session-history corpus (default on while CORTEX_RECALL is on; false turns the corpus AND its background builder off). When a canon store exists on this machine
(CANON_STORE / `cortex canon init`), session start builds small markdown from the operator + agent TEXT of every stored session (`cortex canon history-docs`,
incremental, detached, single-flight, 120 s cap; thinking / tool calls / tool output never read out) and recall ranks it under curated memory (weight 0.85,
score capped 0.90, at most ONE of the 3 injected lines; excerpt line `[history <date> <harness>]` + a hint that `cortex canon find "<terms>"` / CanonPullSession
returns the full exchange). No canon store => nothing is read, built or listed.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_RECALL_HISTORY_DIR

Directory of the history docs (default <CORTEX_HOME|HOME>/.cache/nexus-canon/history).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RECALL_HISTORY_DAYS

Only turns newer than this many days are projected into history docs (default 180; bounds the first build).

**Shipped default:** not set (commented out in the defaults file); the documented value is `180`

### CORTEX_RECALL_COMMITS

Git COMMIT-MESSAGE corpus (DARK; needs CORTEX_RECALL=true; `true` turns it on, anything else is off). The commit messages of the git repository that contains the
project directory (the same directory recall already receives) become small markdown docs, one per ISO week (`<yyyy>-W<ww>.md`, newest commit first: `## <hash> <date>
<subject>`, the scrubbed body capped at 1,200 chars, `files:` up to 12 paths then "+N more"), sharded 00..03 by a hash of the week under
<CORTEX_HOME|HOME>/.cache/nexus-canon/commit-docs/<sha1(repo root)[:10]>/ and searched by the same engine as memory / skills / history AND by the mid-loop reference
search. Weight 0.55; a hit is scored by the term coverage of its best single commit (like history, capped 0.80) and shown as `[commit <hash> <date>]`; it shares the ONE
raw-record slot with session history. Built in the BACKGROUND (session start, then at most once per 10 minutes while prompts run): single-flight, hard 60 s cap, only
when HEAD moved, incremental (`<last>..HEAD`, only the affected weeks are rewritten); a query only reads what exists. No model call; `git` runs with an argument array,
read-only (`rev-parse`, `log`), GIT_OPTIONAL_LOCKS=0, a timeout. Secrets (tokens, long hex/base64 runs, URL credentials) are replaced by `[redacted]` before anything is
written. Off => no git process, no file read or written, corpora and request bodies identical. Evidence: a numbers-only `recall_commits_build` event
{commits, weeks, ms, incremental, added}; the per-prompt recall rows' `mix` counts `commits`. In NO profile bundle.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_RECALL_COMMITS_DAYS

Only commits newer than this many days are indexed by a first build (default 120; later builds read `<last>..HEAD` only; weeks older than the window are pruned).

**Shipped default:** not set (commented out in the defaults file); the documented value is `120`

### CORTEX_RECALL_COMMITS_MAX

At most this many commits per `git log` (default 3000).

**Shipped default:** not set (commented out in the defaults file); the documented value is `3000`

### CORTEX_RECALL_EXTRA_DIRS

Extra directories to rank (knowledge weight 0.72), separated by the platform path delimiter (':' on Linux/macOS, ';' on Windows); each entry `label=dir`
(label shown as [label] on the hit) or just `dir`. The reserved label `skills` (or `skill`) names an extra SKILLS root instead: a directory whose
subfolders each hold a SKILL.md (ranked like the built-in skills, after ~/.claude/skills and ~/.cortex/skills when a name repeats). Example:
`knowledge=/srv/team/knowledge:skills=/srv/team/skills`.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PRESSURE_NOTICE

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_PRESSURE_BANDS

CORTEX_PRESSURE_BANDS / CORTEX_COMPACTION_PCT (2026-12-09, operator: "I want the same context pressure hooks firing at the same percentages as you are
using here ... Autocompaction shouldnt happen until late. not at 70%"). CORTEX_PRESSURE_BANDS = an explicit ascending list of pressure rungs, each a
fraction of the compaction threshold (e.g. 0.35,0.65,0.85,0.95); when set it replaces CORTEX_COMPACTION_CHECKPOINT_PCT/_STEP for BOTH the helper
checkpoint (the resume memory is written at every rung without the agent's cooperation) and the agent-facing CORTEX_PRESSURE_NOTICE, and the notice
re-arms at the post-compaction level so every rung fires again in each cycle (the helper checkpoint keeps its last-rung re-arm). CORTEX_COMPACTION_PCT =
the compaction threshold as a fraction (clamp 0.5-0.98) of the history budget (window minus output reserve, tools, system), replacing the model card's
percentage (0.75 on the DeepSeek cards). The interactive profiles (user-fast / user-hybrid / user-careful) set CORTEX_OUTPUT_CAP_TOKENS=65536,
CORTEX_COMPACTION_PCT=0.95, CORTEX_PRESSURE_BANDS=0.35,0.65,0.85,0.95 and CORTEX_PRESSURE_NOTICE=true: on a 1M window that is a history budget of
~930K, compaction at ~883K (was ~451K), rungs at ~309K / 574K / 751K / 839K. Bench profiles are unchanged (no profile but the user ones sets these).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_COMPACTION_PCT

**Shipped default:** not set (commented out in the defaults file)

### CANON_SCRUB_MODE

CANON SCRUB MODE (2026-12-05, canon commit 2fd6b6508): how secrets are replaced in the BYTES canon stores (sessions/files). Default (unset) =
LENGTH-PRESERVING — every secret becomes the same number of `*`, so stored lines keep their source byte length and offsets. `tag` = the old typed
`[redacted:<kind>]` tags. (Graph labels / scheduler logs always use the typed tags.) Already-stored parts with legacy tags stay valid.

**Shipped default:** not set (commented out in the defaults file); the documented value is `tag`

### CORTEX_GIT_CONTEXT

Per-turn "Repository State" harness-note: git branch, uncommitted changes in the project
subtree, recent commits, and a cross-agent staleness warning (files you read that another
agent/the user has since changed on disk). Lets two agents share one working tree safely.
Default ON; set "false" to disable.

**Shipped default:** `true`

### CORTEX_SLASH_COMMAND_HINT

Turn-0 "Available Slash Commands" harness-note: lists the built-in /commands (grouped by category)
so the model can SUGGEST them to a user when relevant. Interactive/workspace feature — there is no
user in a headless/bench task, so it is pointless prompt mass there. Default ON; set "false" to drop
it (the bench COMMON sets it false).

**Shipped default:** `true`

## ORCHESTRATOR MODE

### CORTEX_MODE

Orchestrator lifecycle: persistent (default) | stateless (clean per request) | server

**Shipped default:** `persistent`

### CORTEX_SERVER_URL

Server URL when CORTEX_MODE=server (HTTP client mode). The literal 127.0.0.1, not `localhost`: the server binds 127.0.0.1 by default
and `localhost` can resolve to ::1 first (release B, the default flip of CORTEX_SERVER_HOST).

**Shipped default:** `http://127.0.0.1:4000`

## AGENT WORKSPACE

### AGENT_TMUX_MONITOR

tmux visual monitoring for parallel agent teams (one live pane per agent)

**Shipped default:** `false`

## TESTING

### ENABLE_SMOKE_TESTS

Run real-API smoke tests instead of mocked ones

**Shipped default:** `false`

### ENABLE_BROWSER_TESTS

Run the Chromium browser-integration test suite (drives a real browser,
downloads http-server via npx — opt-in; default npm test skips it)

**Shipped default:** `false`

## DEBUG FLAGS

### DEBUG_PAYLOAD

Log raw API request/response payloads

**Shipped default:** `false`

### DEBUG_SYSTEM_MESSAGES

Verbose system-message assembly logging (also enabled by DEBUG=true)

**Shipped default:** `false`

### DEBUG_THINKING

Show thinking/reasoning content in the CLI. For Anthropic Opus 4.7/4.8 (adaptive
thinking) 'true' requests display:'summarized', which BILLS extra output tokens
($25/1M on Opus 4.8); 'false' keeps reasoning omitted (empty thinking blocks, $0).
Other providers (XAI/DeepSeek/GPT) stream reasoning for free regardless.

**Shipped default:** `false`

## TOOL & PATH OVERRIDES

### CHROMIUM_BIN

Override the Chromium binary used by web/browse tools (auto-detected if unset)

**Shipped default:** empty (unset)

### PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH

Alternate Chromium path honored by Playwright

**Shipped default:** empty (unset)

### CORTEX_TMUX_AUTO_INSTALL

Override the tmux binary used by visual agent monitoring (auto-detected if unset)
CORTEX_TMUX_AUTO_INSTALL / CORTEX_TMUX_STATIC_URL / CORTEX_TMUX_HISTORY_LIMIT / CORTEX_TMUX_PANE_SIZE — R138/R139/R141 (4.108.19), from Terminus 2's
tmux_session.py. R138: when tmux is missing and AUTO_INSTALL != false, the first persistent-mode request tries (time-bounded 120 s each) the
detected package manager (apt-get with expired-Release tolerance, apk, dnf, yum, brew) then a static binary from STATIC_URL into ~/.local/bin
(no default URL = skipped), then degrades (R134); one [INFO]/[WARN]; cached per process; runs as the harness user (no sudo). R139: blocking
persistent runs signal completion with `tmux wait-for -S <chan>` and block on the channel under a hard in-process cap (cap expiry = timedOut,
process left running) — the 400 ms sentinel poll remains only for `wait_for` regex waits. R141: sessions are created with history-limit
(default 50000) and a fixed pane (default 160x40); every tmux capture/read is capped at 10 KB middle-omitted; TmuxSession capture gains `lines`.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TMUX_STATIC_URL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TMUX_HISTORY_LIMIT

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TMUX_PANE_SIZE

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_BROWSER_MODE

NEXUS_BROWSER_MODE — which browser the harness drives (the `nexus-browser` MCP server the Browse tool uses). hosted (default / empty) = the
hosted nexus-browser MCP, nothing to install. local = the @nexus-cortex/browser library on this machine; chosen in `cortex setup`
(--browser local) or with `cortex browser install` / `cortex browser use local`, and only after its installer has run (choosing it IS
the approval; nothing installs at runtime otherwise). local falls back to hosted whenever <tools home>/install.json does not report the
core ready, so a broken local install never leaves an agent without a browser.

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_BROWSER_NATIVE

NEXUS_BROWSER_NATIVE — 1 (with NEXUS_BROWSER_MODE=local) = the @nexus-cortex/browser library runs IN-PROCESS over the MCP SDK InMemoryTransport
(McpClient transport 'inprocess', createLocalBrowserMCP) instead of a stdio child; same tools + nexus-browser__* names. Unset/0 = stdio (as before).

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_DESKTOP

NEXUS_DESKTOP — virtual | real = the @nexus-cortex/desktop package is served IN-PROCESS as the `nexus-desktop` MCP server, auto-connected at boot
and PINNED (its tool is sent every request even with MCP_AUTO_INJECT=false). virtual = a private Xvfb display; real = the user's screen (set by
`cortex desktop enable --real`, typed confirmation in a TTY only). Wins over the legacy NEXUS_BROWSER_DESKTOP. Unset = off.

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_DESKTOP_UNATTENDED

NEXUS_DESKTOP_UNATTENDED — whether nobody is there to answer a macOS permission dialog (the desktop package, macOS real screen). 1 / true / on / yes = unattended: an
action whose macOS permission is not known to be granted is REFUSED with the exact fix, before it can raise a dialog; 0 / false / off / no = a person is
watching (dialogs may appear). DEFAULT UNDER THE HARNESS (since 2026-12-16): the embedded nexus-desktop server runs UNATTENDED on EVERY surface (fuzzycortex,
neoncortex, the headless server, one-shot CLI, scheduled turns) unless you set 0 or 1 yourself (real env, ~/.cortex/.env, vault: a value you set always wins). Why:
the server is served in-process and a TUI process has a terminal, so the package's own rule (no terminal = unattended) never applied there, and a TUI turn or a
scheduled turn could raise a dialog. Dialogs now come only from `cortex desktop setup-permissions` (run at the keyboard; it stays interactive whatever this says,
unless you force 1); `cortex desktop doctor` shows the mode the embedded server will run in (unattended unless you set it). Read when the server starts
(restart or reconnect it after changing the value). The harness marks its own value with NEXUS_DESKTOP_UNATTENDED_SET_BY=harness so it is never mistaken for yours.

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_DESKTOP_ALLOW_SHORTCUT_RUN

NEXUS_DESKTOP_ALLOW_SHORTCUT_RUN — 1 / true / on / yes lets UNATTENDED mode run a macOS Shortcut (`macshortcut run`): a Shortcut's own actions can raise their
own permission prompts that the tool cannot see, so the default refuses it unattended. Attended runs are not affected. Read at each call.

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_DESKTOP_SAVE_DIRS

NEXUS_DESKTOP_SAVE_DIRS — extra folders (':'-separated; ';' on Windows) a desktop screenshot may be SAVED to (`save:true|"name.png"`), besides <home>/screenshots,
which always works. A path outside these folders (symlinks out included) is refused; an existing file is not replaced unless asked. Read at each save.

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_DESKTOP_DIALOG_WATCHDOG

NEXUS_DESKTOP_DIALOG_WATCHDOG — 0 turns OFF the look for a macOS permission / authentication dialog on screen before each mutating action (the default, on, REPORTS the
dialog and does not start the action, so a click aimed elsewhere cannot land on Allow; it never answers a dialog). Read when the in-process server starts.

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_LIBRARIAN

NEXUS_LIBRARIAN — on = the optional @nexus-cortex/librarian package (cited answers over the user's document corpora, ~/.cortex/corpora.json) is served
IN-PROCESS as the `nexus-librarian` MCP server (tools corpus_list, corpus_search, corpus_answer), auto-connected at boot and PINNED exactly like
nexus-desktop (its tools are sent every request even with MCP_AUTO_INJECT=false). Set by `cortex librarian enable`; the package comes from
`cortex librarian install` (npm install -g beside nexus-cortex, which is where core resolves it from). Unset or any other value = off = no server,
no tool, no prompt text, no startup work. Separate from `/ask` and `cortex ask`, which spawn the package's binary for the USER and need no setting.

**Shipped default:** not set (commented out in the defaults file)

### NEXUS_ONTOLOGY

NEXUS_ONTOLOGY — on = the optional @nexus-cortex/ontology package (plain-language questions over the user's databases through a semantic layer) is served
IN-PROCESS as the `nexus-ontology` MCP server (tools data_describe, data_query, data_sql, data_detect, data_connect, data_approve, data_remove),
connected + pinned like nexus-desktop. A config file ($ONTOLOGY_CONFIG, <cwd>/.cortex/ontology.json or ~/.cortex/ontology.json) is NOT required to register
the server (changed 2026-12-10, so a fresh install can be set up from a conversation: the agent offers data_detect / data_connect and connects only on the
user's yes); without one the package has ZERO sources and every question answers "no data source yet" — never its built-in synthetic demo (see
ONTOLOGY_NO_DEMO). Set by `cortex ontology enable`; package from `cortex ontology install`. Unset or any other value = off. Separate from `/data` and
`cortex data` (USER-facing, spawn the binary, no setting; `/ask` still needs a config file before it tries the data side).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MAX_AGENT_DEPTH

CORTEX_PROFILE_LOCKED_OVER — REPORTED (read-only, set by the harness): the levers a LOCKED user profile took over from .env file values.
CORTEX_MAX_AGENT_DEPTH — how deep sub-agents may nest. Every sub-agent carries its depth (main = 0, its sub-agents 1, theirs 2); an
agent AT this depth is not offered Task / Browse / WebSearch and any spawn request it makes is refused (core orchestrator/
toolAllowlist.ts). Default 1 = sub-agents never start sub-agents (the 2026-10-19 R267 design: a delegate that needs a browser drives the
nexus-browser MCP itself, e.g. web-researcher's `mcp: nexus-browser`). 2+ allows that many levels. The Browse delegate never spawns.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TOOL_PARENT_DEPTH

CORTEX_TOOL_PARENT_DEPTH — INTERNAL marker (do not set by hand): every process an agent's tool starts (Bash, …; core toolChildEnv) carries
the depth of the agent that started it. bin/cortex.js refuses to start ANOTHER agent from such a process (prompt / agent / run / TUI,
and the agent-launching subcommands autoresearch, message, tmux; exit 3, "use the Task tool"); info commands still work. Closes the
gap where a sub-agent ran `cortex …` through Bash and got an unbounded fresh agent (often on the parent's shared :4000 server at
depth 0). Empty = unmarked (the vitest configs blank it so suites run from an agent's Bash behave).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ALLOW_NESTED_AGENT

CORTEX_ALLOW_NESTED_AGENT — operator override for the guard above: true (REAL env only) lets a tool-started process launch cortex
agents again. Default unset = refused.

**Shipped default:** not set (commented out in the defaults file)

### TMUX_BIN

**Shipped default:** empty (unset)

### GOOGLE_CLOUD_PROJECT

Google Vertex AI project (only when using Vertex instead of the Gemini API)

**Shipped default:** empty (unset)

### CORTEX_ADD_DIRS

Extra directories to grant tool access to, OUTSIDE the project root (the --add-dir
mechanism — your explicit permission). Path-delimiter separated (':' on Linux/macOS).
Example: /data/shared:/opt/reference. Prefer the --add-dir flag for one-offs.

**Shipped default:** empty (unset)

## GIT / PR ACCESS CONTROL

### GIT_ALLOWED_REPOS

Controls the git/PR tools (PRAgent, WorkspaceManager) and the /v1/pr/* server routes.
Input-format validation (which blocks shell/argument injection) is ALWAYS on; the
allow-lists below are opt-in defense-in-depth.

Comma list of repos the tools may touch: exact "owner/repo", "owner/*", or "*".
Unset = ALL repos are permitted — the convenient default for single-user/local use.
For shared or multi-tenant deployments, RESTRICT this to the repos you trust the tools
with, e.g. GIT_ALLOWED_REPOS=me/app,me/*

**Shipped default:** empty (unset)

### GIT_ALLOWED_ACTIONS

Comma list of allowed actions: review,list,create,post-review,clone,worktree,diff,cleanup,status
Unset or * = all actions allowed.

**Shipped default:** empty (unset)

### GIT_AUTH_TOKEN

Token for gh/git. Injected into the subprocess env as GH_TOKEN/GITHUB_TOKEN only —
never placed on argv or in a clone URL. Leave unset to use gh's own auth.

**Shipped default:** empty (unset)

### GIT_HOST

GitHub (Enterprise) host for git/PR tools. Default: github.com

**Shipped default:** `github.com`

### GITHUB_WEBHOOK_SECRET

HMAC secret for the /v1/pr/webhook endpoint (GitHub X-Hub-Signature-256).
Unset = the webhook is DISABLED (returns 401) rather than accepting unsigned calls.

**Shipped default:** empty (unset)

## SERVER LIFECYCLE (startup / shutdown / resume)

### PORT

HTTP server port (falls back to the next free port if taken)

**Shipped default:** `4000`

### AUTO_RESUME

Startup resume: load the most recent session on boot — e.g. after an idle-shutdown ->
wake cycle. For a specific session set RESUME_SESSION_ID instead. Default: fresh session.

**Shipped default:** `false`

### RESUME_SESSION_ID

Resume a specific session UUID on boot (overrides AUTO_RESUME)

**Shipped default:** empty (unset)

### SERVER_IDLE_TIMEOUT

Inactivity shutdown: auto-stop after N seconds with no requests.
0    = never (always-on daemon)
N>0  = stop after N seconds idle. Pair with a process manager (systemd, pm2) +
AUTO_RESUME=true for "sleep when idle, resume on wake" — cost-efficient
on-demand use without losing conversation state.

**Shipped default:** `0`

### SHUTDOWN_GRACE_MS

Graceful shutdown: max ms to let in-flight connections drain before forcing exit
(0 = wait indefinitely). On shutdown the dashboard view server, idle timer, and
cleanup intervals are all closed cleanly first.

**Shipped default:** `10000`

### ENABLE_DASHBOARD

Opt-in: start the sandbox+tmux dashboard (default off; binds an extra port).
MASTER SWITCH for the tmux/sandbox web dashboard (the 4001 view server).
false = the dashboard NEVER starts (not at boot, not on TmuxSession/CreateArtifact
use) and tools return guidance instead of view URLs. Set true to enable; if it
fails to start, check for a port conflict on DASHBOARD_PORT (retries 10 ports).

**Shipped default:** `false`

### DASHBOARD_PORT

Dashboard port — honored whether started eagerly (above) or lazily by a tool

**Shipped default:** `4001`

## RUNTIME FLAGS

### YOLO

Auto-approve ALL tool executions (bypasses the permission system). Use with caution.

**Shipped default:** `false`

### MENTORSHIP_ACTIVE_DISCOVERY

Proactive mentorship discovery (runtime flag)

**Shipped default:** `false`

## SYSTEM PROMPT DELIVERY + COMPOSITION (R63/P6, 2026-08-18)

### CORTEX_DELIVER_SYSTEM_PROMPT

R63 delivery: static system prompt on chat/completions + Responses paths.
DEFAULT ON since 4.66.0 (P6e/P6f/P6g testing complete). The deepseek cards'
boot-minimal promptPreset keeps that family cheaper than the promptless era.
Set to false to opt out (restores the pre-R63 promptless behavior).

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_RESPONSES_INLINE_REMINDERS

CORTEX_RESPONSES_INLINE_REMINDERS — R215 HB-RESPONSES-REMINDERS (DARK, 2026-10-02). The Responses path cut every
`<system-reminder>` block out of the conversation and merged it into `instructions`; xAI Responses never receives
`instructions` → those reminders were DROPPED there, and on OpenAI they lost their place after the tool output. Levers
delivered this way: lift plan, requirement ledger, PID1 note, plateau instruction, lift nudge, deferred-corpus header.
on: reminders stay IN PLACE as user input_text items (tags unchanged); a user item the adapter emitted before its
function_call_output items is moved after them (tool output first, then the text). `instructions` then carries only
the R63 static system prompt (xAI: system-role item at chain start, unchanged). OpenAI + xAI Responses. off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RESPONSES_STOP_REASON

CORTEX_RESPONSES_STOP_REASON — R216 HB-RESPONSES-STOPREASON (DARK, 2026-10-02). extractStopReason returned undefined for
the responses and hf-space patterns, so a max-output-tokens cutoff was never classified `truncated` and the wall levers
(CORTEX_WALL_DROP / CORTEX_WALL_SUMMARY / CORTEX_REASONING_EXHAUST_BACKOFF) and the truncated-continue nudge never fired
there. on: Responses status 'incomplete' + incomplete_details.reason 'max_output_tokens' → 'max_output_tokens' (other
incomplete reasons passed through; else the status, e.g. 'completed'); the streaming finalMessage carries the terminal
event's status + incomplete_details; hf-space → its finish_reason (synthesized 'stop' / 'tool_calls' — the Space exposes
no truncation signal, so hf-space truncation stays invisible). off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_CHAT_REMINDERS_TO_SYSTEM

CORTEX_CHAT_REMINDERS_TO_SYSTEM — R231 HB-CHAT-REMINDERS-SYSTEM (DARK, 2026-10-03). chat/completions mirror of the Responses-OFF
reminder delivery: every <system-reminder> block carried in a USER text block (lift plan, requirement ledger, PID1 note, plateau
instruction, lift nudge, deferred-corpus header, mentor insight) is lifted out of the conversation and appended to the system message
on every request; reminders prepended to tool results stay in place (same scope as the Responses extractor); the compaction marker
stays. off (default): unchanged — in place with the tags stripped (ChatCompletionsAPIAdapter.stripSystemReminderTags). Cache note:
the system message changes whenever a new reminder appears → DeepSeek prefix-cache miss on those turns (Responses-OFF pays the same).
Why: MiMo-40 g6rs2 (R215 on = in place) 15/40 vs g6pro2 (reminders in `instructions`) 24/40 on GPT-6 Luna; a DeepSeek cell has never
had the system-message delivery. A/B = deepseek-flash action + V4 Pro mentor, MiMo-40, off vs on; readout incl. judge false-accept.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LIFT_PLAN_MODEL

CORTEX_LIFT_PLAN_MODEL / CORTEX_ENDTURN_RESOLVER_MODEL / CORTEX_DEADLINE_EXIT_MENTOR_MODEL / CORTEX_LOOP_TOOL_BLOCK_MODEL /
CORTEX_MENTOR_CONSULT_MODEL — R232 HB-MENTOR-SURFACE-MODEL (DARK, 2026-10-03). Per-surface MENTOR MODEL override: the mentor model
was one knob (MENTORSHIP_HELPER_MODEL fed every surface) while reasoning/effort were already per-surface. An explicit per-surface id
wins over the caller's helperModelId and the global (mentorRole.resolveMentorRoleConfig → modelSource = the var; generateGuidance
calls THAT model; R217 provider-match still applies to defaulted ids). The resolver var also covers the walled-thinking summary
(same surface). Unset = unchanged. Why: MiMo-40 10-03 — V4 Pro mentor 24/40 vs V4 Flash mentor 21/40 on the Luna action model, but
the Flash judge's false-accept was 20% vs Pro's 44% → test "Pro planner + Flash judge" (and the Flash-action analogue).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ENDTURN_RESOLVER_MODEL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DEADLINE_EXIT_MENTOR_MODEL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LOOP_TOOL_BLOCK_MODEL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_MENTOR_CONSULT_MODEL

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ANTHROPIC_HISTORY_CACHE

CORTEX_ANTHROPIC_HISTORY_CACHE — R218 HB-ANTHROPIC-CACHE (DARK, 2026-10-02). Anthropic Messages requests set cache_control
only on the system prompt and the last tool, so the conversation history was never cached on Claude. on (and
ANTHROPIC_PROMPT_CACHING not false): rolling message breakpoints on the last markable block (not thinking, not empty
text) of the previous user message (stable prefix) and the newest user message, within Anthropic's 4-breakpoint cap
(system + tool + existing markers counted; one free slot → the stable prefix only). Anthropic provider only — the xAI
Messages branch is untouched. off: unchanged.

**Shipped default:** `on`

### CORTEX_WALL_CACHE_FIX

APPEND-ONLY REQUEST HISTORY (prompt-cache restructure, 2026-10-02; .cortex/research/caching-audit-2026-10-02.md +
caching-rationale-2026-10-02.md). All DARK; unset = byte-identical (harness: every flag-off cell == the committed 220-cell matrix).
Measured with the prefix-stability harness (prefixStability.integration.test.ts, PREFIX_EXTRA_ENV / PREFIX_OUT_TAG A/B; reports
.cortex/research/prefix-stability-2026-10-02.<tag>.partial.md). The anchor lift (one intended tools bust at the first tool_result) is
untouched by all of them.
CORTEX_WALL_CACHE_FIX — R221. The HB-WALL-DROP nudge (+ wall summary) is appended to the newest tool_result AFTER that message's
canonical conversion was cached (noteRequestUsage runs while the walled turn is the tail), so the retry carried the nudge and every
later request silently reverted to the stale copy: a second prefix break + the nudge/summary vanished. on: every in-place mutation of a
history message (wall-drop carrier, lift nudge/plan/corpus/ledger, PID1/plateau notes, budget/ladder signals, TURN_STATUS, compute
nudge, R26 empty-turn repair, R154 image stub) drops that message's cached conversion. The wall drop itself is unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PERSIST_INJECTED

CORTEX_PERSIST_INJECTED — R223. The first request of a user turn sends injected content (repo-state note, deferred-tool announcement,
MCP / slash-command notes); history stored the raw text, so every continuation re-rendered that message WITHOUT the notes (one prefix
split per user turn + the notes vanished). on: the exact injected bytes are remembered per message uuid and re-sent on every request;
session storage, display, title and every text reader keep the raw content (no system-reminder/harness-note text persisted).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_APPEND_ONLY_TOOLS

CORTEX_APPEND_ONLY_TOOLS — R222. With deferred loading (R43, kept) the filter re-ran on every continuation in allTools order: a newly
discovered/used tool was inserted mid-array and the 15-slot recent list evicted. on: the tools array only grows — new tools appended in
first-enable order, never evicted or reordered within the orchestrator's lifetime.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_KEEP_MENTOR_MESSAGES

CORTEX_KEEP_MENTOR_MESSAGES — R227. Mentor/guidance messages (injectGuidance / reactive mentorship) were removed from MID-history at
turn end (cleanupEphemeralMessages), rewriting the next turn's prefix and shifting the Responses slice checkpoint. on: kept (never
persisted to the session file; display strips their system-reminder). Cost: stale guidance stays in context — to be judged in the TUI work.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RESPONSES_SLICE_ALL

CORTEX_RESPONSES_SLICE_ALL — R228 (bug fix). The EndTurn gate, wall/empty retries, inaction retries and tools-off synthesis set
previous_response_id but sent the FULL history (contradicting the e85b68834f slicing design), and never moved the slice checkpoint.
on: every chained request sends only the items added since the held response; each of those responses moves the checkpoint (they are
main-chain turns: their reply is pushed into history, so updating lastResponseId is correct — not a branch); a wall on a chained session
is not dropped locally (the server holds it). Fallback: if the provider reports the held response unavailable (not found / expired /
invalid; store off) the chain is dropped and the request is resent ONCE with the full history and NO previous_response_id
(responses_chain_fallback event) — send-loop initial request, continuations, gate, retries, synthesis. Streaming initial/continuation
(streamRequest) have no fallback yet.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_RESPONSES_STATELESS

CORTEX_RESPONSES_STATELESS — EMBEDDED USE (opt-in). The stateless form of the OpenAI Responses API. unset | off (default): the chained
form (previous_response_id, state stored at the provider). openai: for provider openai never send previous_response_id, store:false on
every request (title / helper requests too), the full history every time, no response chain in the session meta; on reasoning cards
include:[reasoning.encrypted_content] and each output item replayed as received; a reasoning item without encrypted content is left out,
never invented. Any other value is refused at start. Never applies to xAI. Factory option: responsesStateless (wins over this).
See docs/embedded.md.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_CLOSED_TOOLS

CORTEX_CLOSED_TOOLS — EMBEDDED USE (opt-in). A closed tool list: comma-separated exact tool names; an MCP tool is <server>__<tool>;
<server>__* is the only wildcard. unset | off (default): no restriction. When set: the request lists exactly the named tools that
exist (no SearchTools / EndTurn / management / hosted tools), every other name is refused at execution, only the named MCP servers are
connected (no Auto-start / auto-inject settings needed), finish gates, mentor, lift plan, project system messages and the decision
ledger are off; the system text is CORTEX_SYSTEM_PROMPT_FILE or one neutral line. Factory option: closedTools (wins over this).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_GEMINI_SYSTEM_FIX

CORTEX_GEMINI_SYSTEM_FIX — R229 HB-GEMINI-SYSTEM (DARK, 2026-10-02; CORRECTNESS). Gemini never received the system
prompt: the non-streaming REST generateContent body had no `system_instruction`; the non-tool requests went through the
@google/generative-ai SDK (v0.2.1, v1 endpoint — no systemInstruction support); the google-sdk (@google/genai) paths set a
TOP-LEVEL `systemInstruction`, which that SDK drops (GenerateContentParameters = {model, contents, config}). on: REST body
carries system_instruction {parts:[{text}]}; non-tool requests with a system prompt use the v1beta REST builders (send +
stream); google-sdk puts it in config.systemInstruction (send + stream). The streaming REST builder always sent it. off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_STABLE_TOOL_ORDER

CORTEX_STABLE_TOOL_ORDER — R230 HB-STABLE-TOOL-ORDER (DARK, 2026-10-02). xAI cards with ENABLE_SERVER_SIDE_TOOLS=true run
hybrid server+client tools on /v1/responses; the first request of every user turn put the server tools FIRST while the
continuations used the original order → the tools array (prefix head) was reordered twice per user turn. on: the caller's
original order on every request (adapters/ServerSideToolDetection.ts hybrid branch). off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_OPENAI_CACHE_KEY

CORTEX_OPENAI_CACHE_KEY — R225 HB-OPENAI-CACHE-KEY (DARK, 2026-10-02). OpenAI chat/completions + Responses bodies carry
`prompt_cache_key` = the session id (what xAI Responses already gets) so same-session requests route to the same prompt
cache. OpenAI provider only (other chat/completions providers may reject the field). off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ANTHROPIC_AUTO_CACHE

CORTEX_ANTHROPIC_AUTO_CACHE — R225 HB-ANTHROPIC-AUTO-CACHE (DARK, 2026-10-02). Anthropic Messages adds the top-level
automatic `cache_control` (breakpoint moves with the conversation) beside the explicit system + last-tool markers — only
while a breakpoint slot is free (cap 4; R218 CORTEX_ANTHROPIC_HISTORY_CACHE markers counted, so with R218 on it is
usually skipped). Needs ANTHROPIC_PROMPT_CACHING. Anthropic provider only — never the xAI Messages branch. off: unchanged.
The legacy `prompt-caching-2024-07-31` beta header is still sent (left as is).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ANTHROPIC_CACHE_TTL

CORTEX_ANTHROPIC_CACHE_TTL — R225 (DARK, 2026-10-02). 1h: every cache_control the harness emits on the Anthropic path
(system, last tool, R218 history, automatic) carries ttl "1h" (uniform, so Anthropic's longer-TTL-first and
automatic-vs-last-marker TTL rules hold). Writes cost 2x instead of 1.25x; worth it only when requests sharing the prefix
start more than 5 minutes apart (long tool runs). unset | 5m = default 5-minute TTL (no ttl field). Anthropic only.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_FORCED_CHOICE_FULL_TOOLS

CORTEX_FORCED_CHOICE_FULL_TOOLS — R225 HB-FORCED-CHOICE-FULL-TOOLS (DARK, 2026-10-02). A forced named tool_choice (mentor
AskForAdvice, CORTEX_MENTOR_FORCE) narrowed the tools array to the forced tool, rewriting the tools prefix on the forced
request and again after it. on: the full tools array is kept; the provider's tool_choice does the forcing. CAUTION:
DeepSeek was observed (2026-08-29) to ignore a named choice when the full catalog is present (the reason narrowing exists),
and hf-space has no tool_choice on the Gradio wire, so there the force is lost entirely. off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_STREAM_USAGE

CORTEX_STREAM_USAGE — R224a HB-STREAM-USAGE (DARK, 2026-10-02). Streaming chat/completions never asked for usage, so the
reassembled final message reported zero tokens (TUI/SSE accounting and cache hit rates invisible). on: streaming requests
send stream_options {include_usage: true} and the final message carries the provider's usage object (DeepSeek
prompt_cache_hit_tokens, OpenAI prompt_tokens_details). Non-streaming requests unchanged. off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_OPENAI_TOOLS_REASONING

CORTEX_OPENAI_TOOLS_REASONING — HB-OPENAI-TOOLS-REASONING (DARK, 2026-10-02; stack-portability N1). OpenAI reasoning cards never declare
reasoning.toggleable, so the gateway withheld the request/action effort (CORTEX_ACTION_EFFORT was a NOOP on every OpenAI path).
on: the gateway forwards the effort for OpenAI reasoning cards → Responses `reasoning.effort` (+ summary auto). Chat/completions is
UNCHANGED: R19b's drop stays — live probe 2026-10-03, gpt-5.4-nano + gpt-5.6-luna: chat reasoning_effort + function tools = 400
"use /v1/responses"; Responses + tools + reasoning.effort = 200 on both. So an OpenAI effort arm must use OPENAI_API_MODE=responses.
Values pass through verbatim. DeepSeek and every non-OpenAI request byte-identical. off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ANTHROPIC_EFFORT

CORTEX_ANTHROPIC_EFFORT — HB-ANTHROPIC-EFFORT (DARK, 2026-10-02; stack-portability N1). Adaptive-thinking families (claude-4.7,
claude-4.8, claude-5, claude-fable-5) got thinking {type:adaptive} only — the action effort never reached the wire; budget
families mapped effort `max` to the 10000 fallback (not in the budget map). on: adaptive families send
`output_config: {effort}` = low|medium|high|xhigh|max (GA field, no beta header; none/unset → omitted = provider default);
budget families map `max` to budget_tokens = min(120000, max_tokens - 1024) (must stay < max_tokens and >= 1024; below
that the legacy 10000 stays). low/medium/high budgets unchanged. Send + stream paths. xAI Messages untouched. An effort
change mid-session invalidates Anthropic's messages cache (same as the existing budget ladder). off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_GEMINI_TOOLS_THINKING

CORTEX_GEMINI_TOOLS_THINKING — HB-GEMINI-TOOLS-THINKING (DARK, 2026-10-02; stack-portability N1). The @google/genai builders
skipped thinkingConfig whenever tools were attached ("cannot coexist", a Gemini 2.0-era observation) and the REST builder only
sent a card-level thinkingLevel, so CORTEX_ACTION_EFFORT never reached Gemini. on: the gateway maps the request/action effort
to generationConfig.thinkingConfig on REST + SDK, with or without tools — Gemini 3.x thinkingLevel (low|medium|high;
xhigh/max → high), 2.5 and older thinkingBudget (low 2048, medium 8192, high 16384, xhigh/max 24576); the request effort
replaces a card-level thinkingLevel. SDK + tools with no effort → thinkingBudget 10000 (the no-tools default). Streaming SDK
adds includeThoughts; non-streaming does not (the message-level adapter would render thought parts as visible text). Visible
reasoning (wall levers) is NOT enabled by this flag. off: unchanged.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ACTION_EFFORT_FIRST

CORTEX_ACTION_EFFORT_FIRST — HB-ACTION-EFFORT-FIRST (DARK, 2026-10-03; found by the effort-gap build). CORTEX_ACTION_EFFORT is filled
into the request params AFTER request 0 of each user turn is built, so request 0 ran at the model card's default effort and requests 1+
at the action effort. DeepSeek: harmless (card 'medium' = 'high' server-side; the anchor-lift bust is on the same boundary). Other
providers: request 0 runs at the wrong effort and the effort flip costs one extra cache break per user turn (Anthropic output_config,
Gemini thinkingConfig, OpenAI reasoning_effort are all prefix-relevant). on = request 0 also gets CORTEX_ACTION_EFFORT (a ramp or an
explicit request param still wins). off = unchanged (byte-identical).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_GEMINI_EXPLICIT_CACHE

CORTEX_GEMINI_EXPLICIT_CACHE — HB-GEMINI-EXPLICIT-CACHE (DARK, 2026-10-03; stack-portability §"GEMINI EXPLICIT cachedContents
FEASIBILITY"). Gemini implicit caching is partial on gemini-3-flash-preview (fixed ~12K head only) and NONE on gemini-3.8-flash;
explicit cachedContents cached 13,405/13,414 on both (live 2026-10-03). on: the Gemini builders (REST send + stream, @google/genai
send + stream) snapshot (model, system, tools) + history up to (not including) the newest turn as a cachedContents once it reaches
the model minimum (3.x 4,096 / 2.5 2,048 tokens, ai.google.dev/gemini-api/docs/caching), then send cachedContent + only the turns
after the snapshot with NO system/tools/toolConfig (Gemini 400s that pair). Re-snapshot when the uncached tail passes
CORTEX_GEMINI_CACHE_RESNAPSHOT_TOKENS, when the history before the snapshot is rewritten (hash check), or near expiry; a
system/tools change (anchor lift) = new snapshot. Superseded snapshots are DELETEd; orchestrator cleanup DELETEs the rest. A forced
tool_choice request bypasses the cache. Any 400/403/404 on a cached request = the full request once + slot dropped; a failed
create = full request + backoff. Logs `[gemini-cache]` lines (CORTEX_GEMINI_CACHE_QUIET=true silences). Cost (pricing page,
2026-10-03): creation = the prefix at the normal input rate once; cached reads 3 Flash $0.05/M (input $0.50), 3.8 Flash $0.075/M
(input $0.75, through 2026-12-31); storage 3 Flash $1.00, 3.8 Flash $0.50 per M tokens per hour. off: unchanged (byte-identical).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_GEMINI_CACHE_TTL_S

CORTEX_GEMINI_CACHE_TTL_S — HB-GEMINI-EXPLICIT-CACHE: snapshot TTL in seconds (min 60). A snapshot used in the second half of its
life is PATCHed back to the full TTL. Storage is billed per token-hour, so the TTL bounds the cost of an orphaned snapshot.

**Shipped default:** not set (commented out in the defaults file); the documented value is `300`

### CORTEX_GEMINI_CACHE_RESNAPSHOT_TOKENS

CORTEX_GEMINI_CACHE_RESNAPSHOT_TOKENS — HB-GEMINI-EXPLICIT-CACHE: re-snapshot a longer prefix once the uncached tail (history after
the snapshot, newest turn excluded; chars/4 estimate) exceeds this many tokens (min 1024). Lower = more creations (each billed at
the full input rate), higher = more uncached input per request.

**Shipped default:** not set (commented out in the defaults file); the documented value is `16000`

### CORTEX_GEMINI_CACHE_MIN_TOKENS

CORTEX_GEMINI_CACHE_MIN_TOKENS — HB-GEMINI-EXPLICIT-CACHE: override the per-model minimum cacheable size (default 4096 for 3.x
incl. gemini-3-flash-preview, which the docs table does not list; 2048 for 2.5).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_GEMINI_CACHE_QUIET

CORTEX_GEMINI_CACHE_QUIET — HB-GEMINI-EXPLICIT-CACHE: true silences the `[gemini-cache]` stderr lines.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_PROMPT_MASS

Prompt-mass composition (BASH_PLUS_SPEC P6): full (default) | minimal (only
the core system prompt; guides/CLAUDE.md/memory dropped) | defer (minimal on
turn 1, full corpus appended once at the first tool-result boundary).
defer COMPOSES with a card's promptPreset (item 9a): a boot-minimal card
keeps its narrow replacement prompt on turn 1 and receives the full corpus
(incl. project CORTEX.md/AGENTS.md, read lazily at lift) after first action.
Effective on providers only where delivery is ON (see flag above).

**Shipped default:** not set (commented out in the defaults file); the documented value is `minimal`

### CORTEX_SYSTEM_PROMPT_FILE

Replace the core SYSTEM_PROMPT.md with a file (e.g. the measured presets in
docs/prompts/: boot-prompt.md = P6c winner, orient-prompt.md = runner-up).

**Shipped default:** not set (commented out in the defaults file); the documented value is `./docs/prompts/boot-prompt.md`

## FIRST-TURN TOOL ANCHORING (BASH_PLUS_SPEC P0/P1)

### CORTEX_TOOL_ANCHOR

Env override for the model card's anchorProfile (deepseek cards default to
bash-edit). Values: lean | bash-only | bash-plus | bash-edit | none.

**Shipped default:** `bash-edit`

### CORTEX_ANCHOR_WEB

CORTEX_ANCHOR_WEB — the bash-edit narrow door (turn-1 tools) also passes Browse when web tools are enabled: the door means "act first in the
task's environment", and a web task's environment is the web. Inert when ENABLE_WEBTOOLS is off (Browse is stripped before the door), so the
TB4.0 cells (ENABLE_WEBTOOLS=false) are unchanged. off = the door is Bash / Edit / ReadImage only.

**Shipped default:** not set (commented out in the defaults file)

## Vision / image-path bridge (item 7)

### CORTEX_IMAGE_TTL_TURNS

Turns an image stays in the request context before being stubbed out.
MEASURED: an image ANYWHERE in a vision-exp request disables cache reads for
the whole request — evicting after use restores the ~31x cache discount.
'off' keeps images forever.

**Shipped default:** not set (commented out in the defaults file); the documented value is `3`

### CORTEX_IMAGE_DOWNSCALE_BYTES

ReadImage downscales originals above this size to ~800px (provider parity,
lossless to the model, ~100x wire cut). 'off' disables.

**Shipped default:** not set (commented out in the defaults file); the documented value is `2097152`

### CORTEX_TOOL_ANCHOR_PERSIST

Anchor FRAME (4.70.0): true/persist = the anchored tool surface never lifts
(stays the only surface all session); false/lifted forces the lift. Unset =
the model card's frameProfile, default lifted. Experiment lever.

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_ANCHOR_CUE

RL-entry cue line prepended as the first system line (refuted in P1 — do not
ship; kept as an experiment lever).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_TOOL_PROFILE

Session-wide tool profile (independent of first-turn anchoring).

**Shipped default:** not set (commented out in the defaults file); the documented value is `full`

### CORTEX_TOOL_REDIRECTS

Dedicated-tool steering in ShellTool (redirects bare `cat FILE`/`sed -i`/
literal `echo > f`/bare `grep` to Read/Edit/Write/Grep with a guidance
error). 'off' disables ALL such redirects — for bash-focused models
(narrow-door program: modern + trained small models handle shell idioms
natively and work best when bash is not second-guessed). Default: on.

**Shipped default:** not set (commented out in the defaults file); the documented value is `on`

## CANON STORE (cross-harness session rail)

### CANON_REPO

**Shipped default:** not set (commented out in the defaults file)

### CANON_STORE

**Shipped default:** not set (commented out in the defaults file)

### CANON_AUTO_SYNC

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CANON_SYNC_SCOPE

SCOPED sync (sync-only stores, e.g. containers capturing their own sessions):
'auto' = materialize only the legs whose harness roots exist on THIS machine;
or an explicit comma list of harness labels. Unset = full surface (repl
default — translate/graph need everything and REFUSE scoped stores).

**Shipped default:** not set (commented out in the defaults file)

### CANON_FULL_CLONE

Force a FULL (non-partial) store clone — auto-clones default to
--filter=blob:none (history metadata only; ~halves a multi-GB store).

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CANON_LOCK_WAIT_MS

CANON_LOCK_WAIT_MS — how long a canon writer (sync / translate / graph / archive) waits for the store's single-writer
lock (<store>.writer.lock) before skipping this cycle; default 600000 (10 min). The cron legs and the canon watcher had
been committing into one clone at once (index.lock failures; archived sessions re-added past the sync guard).

**Shipped default:** not set (commented out in the defaults file); the documented value is `600000`

### CANON_ARCHIVE_DAYS

`canon archive` age threshold: sessions whose last commit is older than this
many days move to archive/YYYY-MM (remote keeps all; local worktree stays flat).

**Shipped default:** not set (commented out in the defaults file); the documented value is `30`

### CANON_AUTO_SYNC_DEBOUNCE_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `30000`

### CANON_SEAL_BYTES

APPEND-ONLY STORE (2026-11-17): a stored session part, once sealed, is never rewritten; each sync appends only the new tail.
CANON_SEAL_BYTES = size at which the small open tail part seals (default 262144 = 256 KB, capped at the 25 MB part size).

**Shipped default:** not set (commented out in the defaults file); the documented value is `262144`

### CANON_GRAPH_MIN_INTERVAL_MS

CANON_GRAPH_MIN_INTERVAL_MS = the sync/watch pipeline rebuilds the derived project graph at most this often (default 86400000 = 24 h);
`canon graph` still builds on demand.

**Shipped default:** not set (commented out in the defaults file); the documented value is `86400000`

### CANON_REDACTION_REALIGN

CANON_REDACTION_REALIGN = keep a SEALED part when the source was only redacted in place (same line count; every differing line
carries `[redacted:`), and append after it, instead of rewriting the stream from there (default on; 0 = the old rewrite).

**Shipped default:** not set (commented out in the defaults file); the documented value is `1`

### CANON_IDLE_COLLAPSE

IDLE SCHEDULED TURNS (2026-12-17): `canon translate` replaces a RUN (>= 2) of idle scheduled exchanges in the CANONICAL tier with one
`canon-idle-span` record ("Nothing new between <time> and <time> ..."). A scheduled turn = a turn the harness marks as scheduled (Claude Code:
isMeta + turnOrigin scheduled) or whose text starts with a configured tag; idle = only read-only tool calls, no write / mail send / agent launch /
cron change, a short final reply. The native tier is never touched; records before the epoch are never collapsed (forward-only, append-only).
CANON_IDLE_COLLAPSE = master switch (default on; 0 = off, canonical output byte-identical to before).

**Shipped default:** not set (commented out in the defaults file); the documented value is `1`

### CANON_IDLE_COLLAPSE_FROM

CANON_IDLE_COLLAPSE_FROM = ISO instant; only records stamped at or after it are collapsed. Default: canon/IDLE_COLLAPSE.json in the store, written
by the first run as now + 10 minutes, so nothing already stored is rewritten. A very old instant re-translates history (a large, deliberate rewrite).

**Shipped default:** not set (commented out in the defaults file)

### CANON_IDLE_TAGS

CANON_IDLE_TAGS = comma-separated text prefixes that mark a turn (or the reason text of a hook-blocked prompt) as scheduled, for harnesses that
write no scheduled marker, e.g. "[nightly-check],[quiet-poll]". Default empty (built-in detection uses the harness marker only). The same list is
read from canon/IDLE_TAGS.json ({"tags": [...]}) in the store, and also extends the machine-turn prefixes of `canon history-docs`.

**Shipped default:** not set (commented out in the defaults file)

### CANON_IDLE_MAX_REPLY

CANON_IDLE_MAX_REPLY = longest final assistant reply (characters) an idle exchange may have (default 600).
CANON_IDLE_MAX_BYTES = largest exchange (canonical bytes) that may be idle (default 98304 = 96 KB; bigger exchanges are kept whole).
CANON_IDLE_MIN_RUN = fewest consecutive idle exchanges that become a span (default 2; a single idle exchange stays whole).

**Shipped default:** not set (commented out in the defaults file); the documented value is `600`

### CANON_IDLE_MAX_BYTES

**Shipped default:** not set (commented out in the defaults file); the documented value is `98304`

### CANON_IDLE_MIN_RUN

**Shipped default:** not set (commented out in the defaults file); the documented value is `2`

### CANON_MACHINE_LABEL

CANON_MACHINE_LABEL = the label for THIS machine's own ~/.cortex sessions/decisions in a SHARED canon store (native/<harness>/<label>/).
Default: the first line of the file ~/.canon/machine-label if present, else 'workspace'.

**Shipped default:** not set (commented out in the defaults file)

### CANON_GRAPH_CACHE_DIR

Where `cortex canon who|related|timeline` keep knowledge graphs they had to read out of git objects (a sparse store has no projects/ on disk).
Content-addressed by blob id, pruned when a graph is regenerated. Default <home>/.cache/nexus-canon/graph-blobs.

**Shipped default:** not set (commented out in the defaults file)

### CANON_WATCH_MIN_INTERVAL_MS

CANON_WATCH_MIN_INTERVAL_MS = the watcher syncs at most this often (default 900000 = 15 min; the startup catch-up is not delayed).

**Shipped default:** not set (commented out in the defaults file); the documented value is `900000`

### CANON_REPACK_LOOSE_COUNT

CANON_REPACK_LOOSE_COUNT / CANON_REPACK_LOOSE_MB = after a push, pack loose objects once more than this many / this many MB pile up
(auto-gc is off in every store).

**Shipped default:** not set (commented out in the defaults file); the documented value is `400`

### CANON_REPACK_LOOSE_MB

**Shipped default:** not set (commented out in the defaults file); the documented value is `200`

### CANON_REPACK_ALL_MAX_PACKS

CANON_REPACK_ALL_* = after a sync, a size+pack-count-gated FULL `git repack -a -d` consolidates the duplicate promisor packs a
partial clone accumulates on `pull --rebase` lazy over-fetch (repackLooseIfNeeded only packs LOOSE objects; auto-gc is off), inside
the writer lock. MAX_PACKS = fire only above this many packs (healthy partial store = 1-2); MB = packed-size floor to bother; the
interval caps it; DISABLE=1 turns it off.

**Shipped default:** not set (commented out in the defaults file); the documented value is `4`

### CANON_REPACK_ALL_MB

**Shipped default:** not set (commented out in the defaults file); the documented value is `500`

### CANON_REPACK_ALL_MIN_INTERVAL_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `21600000`

### CANON_REPACK_ALL_DISABLE

**Shipped default:** not set (commented out in the defaults file)

## MISC

### CORTEX_UPDATE_POLICY

CORTEX_UPDATE_POLICY = what a stale install does at startup: off | warn | error | force | auto (default auto = warn in a terminal, error when
non-interactive). warn prints one line; error exits 75 (EX_TEMPFAIL); force self-updates then exits. INFRASTRUCTURE subcommands (canon, schedule,
secrets, config, features, sessions, hooks, ask, models, mcp, server, browser, desktop, update, setup ...) are NEVER blocked: error is downgraded to warn
for them; only a model-driving invocation (a prompt, agent, run, autoresearch, message, tmux) keeps the hard stop. (There is no value "notify".)

**Shipped default:** not set (commented out in the defaults file); the documented value is `auto`

### CORTEX_TOOLS_AUTO_INSTALL

EXTERNAL SEARCH TOOLS (2026-10-18): on startup the CLI installs sgrep 0.3.0 + ripgrep 15.2.0 into <CORTEX_HOME|~>/.cortex/bin (the dir the
Bash tool prepends to its PATH; the orient scaffold advertises what it finds) from PINNED, sha256-checked releases — sgrep from the
in-house store github.com/Spitfire-Products/cortex-tools (Linux x64 static; macOS arm64 = upstream's asset), ripgrep from BurntSushi/ripgrep.
TTL 24 h, best-effort (a network failure never blocks the CLI). `cortex tools install [sgrep|rg] [--force]`, `cortex tools status`.
Bench containers run off (the box package cache provides the same binaries). Pins live in packages/cli/src/lifecycle/toolsInstall.ts.

**Shipped default:** not set (commented out in the defaults file); the documented value is `auto`

## RUNTIME / CONNECTIVITY (documented by the R65 env-docs check)

### CORTEX_PROXY_BASE_URL

Route ALL provider calls through a proxy base (hosted-container mode).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_URL

Server the CLI talks to (defaults to http://127.0.0.1:4000).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SERVER_PATH

Explicit path to the server entry for auto-start.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ROOT

Project root override for autoresearch/backlog tooling.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DEBUG

Verbose harness debug logging (coarser than DEBUG).

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_HEADLESS_APPROVE

Auto-approve tool permissions in headless runs (YOLO-equivalent; use with care).

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_MCP_AUTOCONNECT

Auto-connect configured MCP servers at session start.

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_SUBAGENT_TEMPERATURE

Sub-agent sampling temperature override.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BENCH_FETCH_TIMEOUT_MS

Fetch timeouts (ms) for bench runners / client HTTP.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_CLIENT_FETCH_TIMEOUT_MS

Client-side ceiling on ONE /v1/messages round-trip (CLI one-shot, CortexClient, OrchestratorClient;
code default 900000). Durable-worker invariant 7: every cap sits ABOVE the largest legitimate unit
of work so the task's own budget governs, never a plumbing timeout.

**Shipped default:** `12600000`

### CORTEX_SUBSCRIPTION_AUTH_APPROVED

P0 compliance gate: allows sk-ant-oat01 subscription tokens on the raw
Messages path ONLY with Anthropic program approval. Leave unset otherwise.

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CANON_LOG_FILE

Canon: redirect canon CLI log output to a file.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_BENCH_HOLDOUT

Bench-runner stamps (usually set per-invocation by cortex autoresearch bench,
not in .env): holdout-split marker, benchmark source label, experiment tag.

**Shipped default:** not set (commented out in the defaults file); the documented value is `false`

### CORTEX_BENCH_SOURCE

**Shipped default:** not set (commented out in the defaults file); the documented value is `cortex-bench`

### CORTEX_EXPERIMENT_TAG

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_DOCTRINE_CURATION

Item 10 — helper-curated doctrine freshness (session-start / defer-lift boundary).
When true, a staged mechanical CORTEX.md refresh (written by the orient script on
drift) is curated by the HELPER model in a side context and applied atomically
(with .prev rollback) BEFORE doctrine is delivered — synchronous, bounded,
fail-open to the previous doc on timeout. The MAIN model never sees the diff.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_DOCTRINE_CURATION_TIMEOUT_MS

Curation wait bound (ms) and output size budget (bytes).

**Shipped default:** not set (commented out in the defaults file); the documented value is `25000`

### CORTEX_DOCTRINE_MAX_BYTES

**Shipped default:** not set (commented out in the defaults file); the documented value is `16384`

### CORTEX_TASK_INTEGRITY

Item 12 — task-integrity guard (anti-reward-hacking; TB2.1 bench + serving profiles).
Appends one static line to the system prompt (survives boot-minimal, prefix-stable):
outputs must derive from executed work — never retrieved/recited solutions.

**Shipped default:** `true`

### CORTEX_POLL_GUARD

Poll guard (busy-wait class): one nudge after N consecutive identical SUCCEEDING
calls (run3 deficiency finding). Default off; arm in bench/serving profiles.

**Shipped default:** `true`

### POLL_REMIND_AT

**Shipped default:** not set (commented out in the defaults file); the documented value is `4`

### CORTEX_ENDTURN_INTEGRITY

EndTurn Stage-5 integrity verifier (item 12 layer 4): mechanical checks at the
gate — web-content transplant + solution-shaped queries (AUDIT-ONLY events when
a sources attestation is present: justify-don't-block) + mandatory show-your-work
`sources` attestation whenever web tools were used this turn (the one rejecting
check; bounded nudges, fallback-accept).

**Shipped default:** `true`

### CORTEX_ENDTURN_SOURCES_AUTO

CORTEX_ENDTURN_SOURCES_AUTO — Stage-5 check C ("show your work" sources) filled by the harness: when EndTurn carries no valid `sources`
list, the rows are built from the turn's own web calls (each Browse task, WebSearch query, WebFetch URL — the harness saw every one) and an
integrity_flag `sources_auto` is banked; checks A/B (transplant, solution-shaped query) run unchanged. off = the model must attest itself
(one rejected EndTurn otherwise).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_SURRENDER_NUDGE

Item 13b — surrender guard: one "execute your plan" nudge when a tool-using turn
ends by ENUMERATING remaining steps instead of doing them (the honest-premature-
surrender class). Default off; bench/serving profiles arm it.

**Shipped default:** `true`

### CORTEX_NEARDUP_BREAKER

Item 14b — windowed near-dup breaker: outcome-agnostic sliding-window counter over
the normalized approach hash (catches varied-param polling invisible to the exact
tracker AND the poll guard — observed x65 near-identical calls, max 4 consecutive).
N-in-window → one diversify nudge; 2N → break. Default off; bench/serving arm it.

**Shipped default:** `true`

### CORTEX_SLICE_NUDGE

CORTEX_SLICE_NUDGE — HB-SLICE-NUDGE (ON by default, 4.91.0, 2026-09-03). After the 3rd bash slice-read (sed -n N,Mp / head -n N /
tail -n N of the SAME file; `tail -f` never matches) in a session, ONE `<system-reminder>` is appended to the TAIL of that tool_result
("read it ONCE with the Read tool, offset/limit for long files"), then the channel goes silent for that file. R128 HB-CHUNKED-READS: a
slice that is the next DISJOINT, INCREASING chunk of the same file is a progression, not a re-read — the count does not advance (so a
chunked read of a long file never trips the nudge or the block). Event: steering_injected {kind: slice_read, file, count}.
Escalation: CORTEX_SLICE_BLOCK (below) — the soft nudge is ignored ~80% of the time it is re-tested (k5 @4.91.1, 66 fires), so the
coercive block owns slices >= CORTEX_SLICE_BLOCK_AT; this nudge keeps the 1-2-slice shallow-stoppers honest without a block.
CACHE (audited 2026-10-05, CortexOrchestrator.ts applySliceNudge → processToolTraining → results.push): the reminder is appended to the
tool_result BEFORE that result is pushed into history, so every later request re-sends the same bytes — prefix-stable; the only new
content is the tail of the request that fires it, which is new anyway. The slice-block redirect is the same shape (a synthetic
tool_result for the model's own tool_use; the tools array is untouched) → cache-safe. Unlike user-turn injections (R223), nothing here
is stored raw and re-rendered differently later.

**Shipped default:** `true`

### CORTEX_SLICE_BLOCK

HB-SLICE-BLOCK — coercive escalation of the slice-nudge (dark). Full-sample mining (k5 @4.91.1, 66 nudge-fires)
proved the soft slice-nudge is IGNORED ~80% of re-tested cases (93% of ignored files are NEVER Read); harm
concentrates in a 39% deep-grinder tail (up to 23 extra slices of one file). So after CORTEX_SLICE_BLOCK_AT
slices of a STATIC/source file, BLOCK further slice-reads of it (force Read via an append-only redirect,
cache-safe), bounded to CORTEX_SLICE_BLOCK_MAX/file; append-mostly logs (re-tailing) are EXEMPT. Banks slice_block.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_SLICE_BLOCK_AT

**Shipped default:** not set (commented out in the defaults file); the documented value is `5`

### CORTEX_SLICE_BLOCK_MAX

**Shipped default:** not set (commented out in the defaults file); the documented value is `2`

### CORTEX_ORIENT_BOOTSTRAP

Orient bootstrap directive: when a bare box lacks the language/compiler/library the task needs, orient prints one
principled "install what you need + install once + fast cached installer" line. GATED because it is UNPROVEN —
the one bare-box pass we have (tp torch-tensor, 4.91.0) happened with ONLY orient's factual tooling line, no
directive. The factual tooling line is always on; this flag adds the directive.

**Shipped default:** `1`

### CORTEX_ORIENT_V2

CORTEX_ORIENT_V2 — orient v2 (2026-09-27, r-specrel-2026-09-27 §7/§7a): VERIFICATION ENTRY POINTS (checker/probe/test scripts with usage
lines, test config, test dirs), a `-- git:` baseline line, a 2-level map of the top dirs, capability guides collapsed to one line, and a
vendor-tree guard sentence on the bootstrap directive. Unset = the v1 output byte-for-byte.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ORIENT_LIBRARY

CORTEX_ORIENT_LIBRARY — orient names the library / data source that covers the workspace (2026-12-10). docs/prompts/orient-scaffold.sh asks the
optional binaries (`nexus-librarian scope --json`, `nexus-ontology sources --json` with the built-in demo off), each under a hard 2 s limit, parsed
with awk only, and prints ONE line right after the `-- search:` line when something covers the folder: `-- library: this folder has a searchable
document library ("<id>"). Ask it before grepping docs: `nexus-librarian ask "<question>"` (cited passages)` and `-- data: connected data source
"<name>": ask in plain language with `nexus-ontology ask "<question>"``. When the surface switch is on (NEXUS_LIBRARIAN on|auto, NEXUS_ONTOLOGY
on) the line also says the corpus_search / corpus_answer / data_query tools are callable directly after the first tool call; the CLI form works
through Bash in every frame, MCP or not. The rendered .cortex/CORTEX.md machine block gains the same fact (a `## Library` / `## Data` line,
no tool clause) and the InitCortexContext scan prompt yields its own `## Library` section to it. Presence-based like the `-- search:` line: no
library / data source in scope, or the binaries absent, slow or unreadable = NO output = orient and its CORTEX.md render byte-identical to before.
Values: unset / anything else = on-when-present; 0, false, off, no = never (no binary is even called). Failure it targets: plans and first actions
ignore an existing library because orient (the planner's "what the agent has observed so far") never showed it. Triggering population:
workspaces with a registered library (corpora.json root contains the folder, or the library is `everywhere`) or a connected data source.
Measured by: does the lift plan name the library; the first post-lift action (nexus-librarian ask / corpus_search vs a grep chain); answer
correctness on tasks whose fact is NOT reachable by grep in the cwd. Reaches orient through the Bash tool's environment (the server's process env).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_INVENTORY

CORTEX_INVENTORY — canonical workspace inventory (2026-09-29, r-orient-deficiencies-2026-09-29 §4-5): docs/prompts/inventory-scaffold.sh,
vendored as <pkg>/.cortex/inventory. ONE read-only picture of the task workspace for BOTH the action model (orient prints it in place of the
workspace map + v2 verification section) and the steering models (it leads the env report the lift planner / judge / exit planner read):
task checkers/runners (usage, files they write, schema constants) + contracts FIRST and never capped; every dir with counts; role-labelled
files with a content peek (defs, header row, JSON keys, magic bytes — flags a .dat that is a ZIP, a raw weights blob, comma decimals);
which copy a workspace package imports (site-packages shadowing) + offline-dep dirs; declared-but-missing deps; the task's own env from
/proc/1/environ (harness vars dropped, *KEY*/*TOKEN*/*SECRET*/*PASSWORD* redacted); services; data dirs outside the workdir. Capped sections
end with the exact command to list the rest. Python-first, POSIX-sh fallback; fixture 0.37 s. Pair with CORTEX_STEER_INPUTS=full (the
default env-report caps of 2000-3000 chars would cut it — with a marker only under full).

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_STEER_INPUTS

CORTEX_STEER_INPUTS — steering-prompt input sizing (2026-09-29, r-steering-input-truncation-2026-09-29): every steering prompt sliced its
inputs with NO marker (judge workspace delta cut in 56% of verdicts, lift plan cut for the judge/exit planner in >=62%, the planner saw 2000
chars of the TB4.0 orient output in 100% of sessions). full = training/steerInputs.ts FULL_CAPS (plan/task/env 16000, delta 16500 with delta
collection at 16000, observations 12000, work product 10000, …) and every remaining cut ends "[… N more chars of <what> not shown — <hint>]".
Unset = the old slices byte for byte (tested). Sites: liftPlanner, endTurnResolver (+spec), loopExitPlanner, deadlineExitMentor,
requirementLedger, independentDerivation, gatherEnvReport, lift observations, judge delta collection.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_WORKSPACE_CLEAN

CORTEX_WORKSPACE_CLEAN — nothing the harness writes lands in the task's tree (2026-09-29). Local headless probe (MiMo b config, CORTEX_STATE_DIR
set like the bench): the workspace still gained .addon-tools/registry.json (SandboxRegistry, EVERY session at server start) + .cortex/CORTEX.md
(orient, always) + .cortex/{baseline.cksum,changed} (CORTEX_ORIENT_BASELINE=1), none git-excluded; TB2.1 sanitize-git-repo (4.91) graded a
repo holding .cortex/ session + file-history copies of the secrets; polyglot tasks assert listdir == [one file]. 1 = the state dir
($CORTEX_STATE_DIR, else ~/.cortex/projects/<sha1[:12]>, else /tmp/nexus-cortex/<same>; the project dir is never a candidate) takes orient's
CORTEX.md + baseline, MemoryWrite, init_cortex_context, doctrine staging, sub-agent results, turn predictions, stored compactions, the
permission audit log and the sandbox registry; readers follow (a hand-authored project CORTEX.md still wins); a state dir inside the repo is
git-excluded whole. Unset = unchanged (orient output byte-identical, tested). Probe with it on: workspace = the model's edit only.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_ORIENT_BASELINE

CORTEX_ORIENT_BASELINE / CORTEX_LIFT_PLAN_SCOPE — edit-scope pair (2026-09-27, r-mimo64-val-2026-09-27.md §8). MiMo tb64: the grader's
protected-file guard rejected 4-9 sessions per run (31 across 5 runs, ~10-14% of tasks) — a file outside the task's repair set was
modified, usually vendored library code; on 2329 the planner itself declared an unnamed file mutable. BASELINE: orient records a cksum
list of the workspace once (never overwritten) and ships `.cortex/changed` (modified/added/deleted vs start) + a pre-finish
"revert every change the task did not require" line. SCOPE: the lift planner lists the files it will modify; only the files the task names
are modified; ends with the changed-files check.

**Shipped default:** not set (commented out in the defaults file)

### CORTEX_LIFT_PLAN_SCOPE

**Shipped default:** not set (commented out in the defaults file)

### NEARDUP_WINDOW

**Shipped default:** not set (commented out in the defaults file); the documented value is `30`

### NEARDUP_NUDGE_AT

**Shipped default:** not set (commented out in the defaults file); the documented value is `12`

### NEARDUP_SIM_AT

NEARDUP_SIM_AT / NEARDUP_SIM — HB-LOOP-NEARDUP (2026-09-10): a SIMILARITY near-dup lens for EXECUTING tools
(Bash/Write/Edit; slice-reads excluded): bigram-Dice ≥ NEARDUP_SIM over the last NEARDUP_WINDOW executing calls;
diversify at NEARDUP_SIM_AT, break at 2×. This is what arms CORTEX_LOOP_TOOL_BLOCK on real loops.

**Shipped default:** not set (commented out in the defaults file); the documented value is `7`

### NEARDUP_SIM

**Shipped default:** not set (commented out in the defaults file); the documented value is `0.9`

### CORTEX_LOOP_TOOL_BLOCK

CORTEX_LOOP_TOOL_BLOCK — hard loop intervention (operator design 2026-09-07). On a ladder-detected
non-converging loop (diversify/break), disables the LOOPING TOOL'S EXECUTOR for one turn (cache-safe:
the tool stays in the list, so the prompt cache is NOT busted) and returns an append-only redirect
error steering to the complementary tools (Bash→Read/Write/Edit, Edit→Read/Bash). After 2 blocks that
do not break the loop, ESCALATES to a bounded pro-max exit-planner mentor (orchestrator-direct-invoke,
NOT forced tool_choice — dead on DeepSeek mid-history; the 4th sibling of the endturn-resolver family)
that reads the last loop calls + their outputs and returns VERDICT: REPLAN <different plan> | RETIRE
<stop, record best-effort>.

**Shipped default:** not set (commented out in the defaults file); the documented value is `true`

### CORTEX_LOOP_TOOL_BLOCK_EFFORT

Escalation exit-planner mentor tuning (bounded pro-max; only consulted when CORTEX_LOOP_TOOL_BLOCK=true).

**Shipped default:** not set (commented out in the defaults file); the documented value is `max           # a bounded single-shot planner cannot grind`

### CORTEX_LOOP_TOOL_BLOCK_BUDGET_TOKENS

**Shipped default:** not set (commented out in the defaults file); the documented value is `4000   # big enough that reasoning does not eat the plan on DeepSeek`

### CORTEX_LOOP_TOOL_BLOCK_TIMEOUT_MS

**Shipped default:** not set (commented out in the defaults file); the documented value is `90000     # fail-open to the generic redirect on timeout`

### CORTEX_IDLE_TIMEOUT

--- OPTIMAL LIFT CONFIG (appended) ---

**Shipped default:** not set (commented out in the defaults file); the documented value is `120`
