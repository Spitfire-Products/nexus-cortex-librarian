# nexus-cortex commands reference (slash commands and the cortex command line)

Two groups: 45 slash commands you type inside the interactive terminal UIs (neoncortex, fuzzycortex), and 128 subcommands of the `cortex` command line. Generated from the harness's own command registries, so it lists every registered command.

## Slash commands

### /model

Open interactive model picker

Alias: `/m`

Subcommands:

- `/model picker` — Open visual model selection dialog. Usage: `/model picker`

Category: models

### /session

Manage sessions and checkpoints

Alias: `/s`

Subcommands:

- `/session list` (alias `ls`) — List all sessions. Usage: `/session list`
- `/session checkpoint` (alias `cp`) — Create a checkpoint. Usage: `/session checkpoint [name]`
- `/session resume` — Resume from a checkpoint. Usage: `/session resume <checkpoint-id>`
- `/session info` — Show current session info. Usage: `/session info`

Category: session

### /continue

List and load previous conversation sessions

Usage: `/continue`

Examples:

- `/continue - Show recent sessions and select one to continue`

Category: session

### /cache

View cache statistics

Subcommands:

- `/cache metrics` — Show cache metrics. Usage: `/cache metrics`
- `/cache report` — Generate cache report. Usage: `/cache report`

Category: cache

### /mcp

Manage MCP servers

Subcommands:

- `/mcp list` (alias `ls`) — List all MCP servers. Usage: `/mcp list`
- `/mcp enable` — Enable an MCP server. Usage: `/mcp enable <server-name>`
- `/mcp disable` — Disable an MCP server. Usage: `/mcp disable <server-name>`
- `/mcp status` — Show MCP server status. Usage: `/mcp status`

Category: mcp

### /tools

List and manage tools

Alias: `/t`

Subcommands:

- `/tools list` (alias `ls`) — List all available tools. Usage: `/tools list [--grouped]`
- `/tools info` — Show tool information. Usage: `/tools info <tool-name>`

Category: tools

### /secrets

Encrypted secrets vault: add, edit, reveal, bind, import (values never reach the model)

Usage: `/secrets`

Category: config

### /signins

Saved browser sign-ins: grant always / this session, clear a grant, delete (values are never shown)

Usage: `/signins`

Category: config

### /ask

Ask the library: a cited answer from your documents, or from your data when /data is set up (optional packages)

Usage: `/ask [--search] [--corpus <id>] [-k <n>] <question>`

Category: tools

### /data

Ask your databases in plain language (needs the optional ontology package and ~/.cortex/ontology.json)

Usage: `/data [--source <name>] [--choose key=value] <question>`

Category: tools

### /config

Interactive settings browser (or /config set <key> <value>)

Usage: `/config`

Subcommands:

- `/config get` — Get configuration value. Usage: `/config get <key>`
- `/config set` — Interactive browser, or /config set <key> <value> for direct set. Usage: `/config set [<key> <value>]`
- `/config list` (alias `ls`) — List all configuration keys. Usage: `/config list`
- `/config reset` — Reset all settings to benchmark-proven optimal defaults (preserves API keys). Usage: `/config reset`

Category: config

### /system-message

Manage system messages interactively

Alias: `/sm`

Usage: `/system-message`

Examples:

- `/system-message - Open interactive message manager`

Category: config

### /agent

Manage Task Agent profiles

Usage: `/agent [subcommand]`

Subcommands:

- `/agent list` (alias `ls`) — List all available agents. Usage: `/agent list`
- `/agent info` — Show agent details. Usage: `/agent info <agent-name>`

Examples:

- `/agent - Open interactive agent manager`
- `/agent list - List all agents`
- `/agent info explore - Show explore agent details`

Category: config

### /mentorship

Configure AI-to-AI reactive mentorship system

Usage: `/mentorship [subcommand]`

Subcommands:

- `/mentorship status` — Show current mentorship configuration. Usage: `/mentorship status`
- `/mentorship enable` — Quick enable mentorship with sensible defaults. Usage: `/mentorship enable`
- `/mentorship disable` — Disable mentorship system. Usage: `/mentorship disable`
- `/mentorship config` — Open interactive configuration menu. Usage: `/mentorship config`

Examples:

- `/mentorship - Open interactive configuration menu`
- `/mentorship status - Show current settings`
- `/mentorship enable - Quick enable with defaults`
- `/mentorship disable - Turn off mentorship`

Category: config

### /init

Generate CORTEX.md project context file

Usage: `/init [--global] [--depth <n>]`

Examples:

- `/init - Generate CORTEX.md in current project`
- `/init --global - Generate CORTEX.md in ~/.cortex/`
- `/init --depth 5 - Generate with custom tree depth`

Category: config

### /theme

Open interactive theme picker

Usage: `/theme`

Examples:

- `/theme - Open theme picker to select from 15 professional themes`

Category: config

### /help

Show help information

Alias: `/h`

Usage: `/help [command]`

Category: system

### /clear

Clear conversation history

Usage: `/clear`

Category: system

### /debug

Toggle debug log visibility

Usage: `/debug`

Examples:

- `/debug - Toggle debug logs ON/OFF`

Category: system

### /yolo

Enable YOLO mode (auto-approve all tools)

Usage: `/yolo`

Examples:

- `/yolo - Enable auto-approve for all tool executions`

Category: tools

### /exit

Exit the chat

Alias: `/quit`

Usage: `/exit`

Category: system

### /about

Show version and system information

Usage: `/about`

Category: system

### /auth

Manage authentication and API keys

Usage: `/auth`

Subcommands:

- `/auth status` — Show current authentication status. Usage: `/auth status`
- `/auth login` — Login or switch authentication. Usage: `/auth login`
- `/auth logout` — Clear authentication. Usage: `/auth logout`

Category: config

### /bug

Report a bug or issue

Usage: `/bug [description]`

Examples:

- `/bug - Open bug reporter`
- `/bug Model fails to respond - Report with description`

Category: system

### /chat

Chat management commands

Usage: `/chat [subcommand]`

Subcommands:

- `/chat new` — Start a new chat session. Usage: `/chat new`
- `/chat history` — Show chat history. Usage: `/chat history`

Category: session

### /compress

Compress conversation history to save context

Usage: `/compress`

Examples:

- `/compress - Compress current conversation`

Category: session

### /copy

Copy last response to clipboard

Usage: `/copy`

Category: system

### /corgi

Toggle corgi mode

Usage: `/corgi`

Category: system

### /directory

Manage project directory context

Alias: `/dir`

Usage: `/directory [path]`

Subcommands:

- `/directory set` — Set working directory. Usage: `/directory set <path>`
- `/directory show` — Show current directory. Usage: `/directory show`

Category: config

### /docs

Open documentation

Usage: `/docs [topic]`

Examples:

- `/docs - Open main docs`
- `/docs mcp - Open MCP documentation`

Category: system

### /editor

Configure default editor

Usage: `/editor`

Category: ide

### /extensions

Manage extensions and plugins

Alias: `/ext`

Usage: `/extensions [subcommand]`

Subcommands:

- `/extensions list` (alias `ls`) — List installed extensions. Usage: `/extensions list`
- `/extensions install` — Install an extension. Usage: `/extensions install <name>`
- `/extensions uninstall` — Uninstall an extension. Usage: `/extensions uninstall <name>`
- `/extensions enable` — Enable an extension. Usage: `/extensions enable <name>`
- `/extensions disable` — Disable an extension. Usage: `/extensions disable <name>`
- `/extensions update` — Update extensions. Usage: `/extensions update [name]`

Category: extensions

### /ide

IDE integration and setup

Usage: `/ide [subcommand]`

Subcommands:

- `/ide connect` — Connect to IDE. Usage: `/ide connect`
- `/ide status` — Show IDE connection status. Usage: `/ide status`
- `/ide disconnect` — Disconnect from IDE. Usage: `/ide disconnect`

Category: ide

### /memory

View memory and context usage

Usage: `/memory`

Subcommands:

- `/memory show` — Show current memory usage. Usage: `/memory show`
- `/memory clear` — Clear memory/context. Usage: `/memory clear`

Category: session

### /permissions

Manage tool permissions

Alias: `/perms`

Usage: `/permissions [subcommand]`

Subcommands:

- `/permissions show` — Show current permissions. Usage: `/permissions show`
- `/permissions grant` — Grant permission to a tool or path. Usage: `/permissions grant <tool|path>`
- `/permissions revoke` — Revoke permission. Usage: `/permissions revoke <tool|path>`
- `/permissions reset` — Reset to default permissions. Usage: `/permissions reset`

Category: tools

### /policies

Manage permission policies

Usage: `/policies [subcommand]`

Subcommands:

- `/policies list` (alias `ls`) — List active policies. Usage: `/policies list`
- `/policies set` — Set a policy. Usage: `/policies set <policy-name>`

Category: tools

### /privacy

View privacy notice and data handling

Usage: `/privacy`

Category: system

### /profile

Manage user profile settings

Usage: `/profile`

Subcommands:

- `/profile show` — Show current profile. Usage: `/profile show`
- `/profile edit` — Edit profile settings. Usage: `/profile edit`

Category: config

### /restore

Restore session from checkpoint

Usage: `/restore [checkpoint-id]`

Examples:

- `/restore - List available checkpoints`
- `/restore abc123 - Restore specific checkpoint`

Category: session

### /resume

Resume a previous session

Usage: `/resume [session-id]`

Examples:

- `/resume - List and select session to resume`
- `/resume abc123 - Resume specific session`

Category: session

### /settings

Open settings dialog

Usage: `/settings`

Category: config

### /setup-github

Setup GitHub integration

Alias: `/setup`

Usage: `/setup-github`

Subcommands:

- `/setup-github auth` — Authenticate with GitHub. Usage: `/setup-github auth`
- `/setup-github repo` — Configure repository settings. Usage: `/setup-github repo`

Category: ide

### /stats

Show session and usage statistics

Usage: `/stats`

Subcommands:

- `/stats session` — Show session statistics. Usage: `/stats session`
- `/stats model` — Show model usage statistics. Usage: `/stats model`
- `/stats tools` — Show tool usage statistics. Usage: `/stats tools`

Category: system

### /terminal

Configure terminal settings

Usage: `/terminal`

Subcommands:

- `/terminal setup` — Run terminal setup wizard. Usage: `/terminal setup`
- `/terminal reset` — Reset terminal configuration. Usage: `/terminal reset`

Category: ide

### /vim

Toggle vim keybindings mode

Usage: `/vim`

Examples:

- `/vim - Toggle vim mode ON/OFF`

Category: config

## The cortex command line

### cortex (prompts, sessions, agent runs and flags)

```
cortex — Natural language interface to the Nexus Cortex library

USAGE:
  cortex "your prompt here"              Send a message (continues current session)
  cortex agent "<task>"                  Autonomous one-shot agent run (see below)
  cortex --new "start fresh"             Start new session, then send message
  cortex --model MODEL_ID "prompt"       Use a specific model
  cortex --resume SESSION_ID "prompt"    Resume a specific session
  cortex --json "prompt"                 Output raw JSON response
  cortex --stats                         Show current session stats
  cortex --sessions                      List all sessions
  cortex --quiet "prompt"                Suppress session info, print only response
  cortex --shutdown                      Stop the running server
  cortex --idle-timeout 300 "prompt"     Auto-shutdown server after 300s idle

TERMINAL UIs:
  fuzzycortex, neoncortex                Interactive chat. Type /help inside fuzzycortex / neoncortex for the slash
                                         commands (/model, /session, /continue, /secrets, /config, /about, /exit ...);
                                         they are typed in the chat, they are not flags of this command.

AGENT (autonomous one-shot):
  cortex agent "<task>"                  Run one autonomous agent task to completion, then exit.
  cortex agent --cwd <dir> "<task>"      Target a directory (no need to cd into it first).
                                         Autonomous & unattended: auto-approves all tools
                                         (headless has no interactive approver), starts a fresh
                                         session, and self-stops the server on idle. On a real
                                         repo, point it at a throwaway/worktree/sandbox dir.
                                         Combine with --json for scripting/agent pipelines.
                                         (alias: cortex run "<task>")

FLAGS:
  --help, -h          Show this help
  --version, -v       Print the cortex version and exit
  --model, -m ID      Model to use (default: ${__defaultModel})
  --new               Start a fresh session before sending
  --resume ID         Resume a specific session by UUID
  --json              Output full JSON response (for scripting/agents)
  --quiet, -q         Response text only, no session info
  --timeout MS        Request timeout in ms (default: 600000 = 10 min; agent: 1800000 = 30 min)
  --idle-timeout SECS Auto-shutdown server after N seconds of inactivity
  --cwd DIR           (agent) Run in DIR — the agent's file tools operate there
  --shutdown          Stop the running server and exit
  --tmux              List active tmux sessions with dashboard URLs
  --stats             Show current session statistics
  --sessions          List all saved sessions
  --pr MODE           PR management (review, list, create)

ENVIRONMENT:
  CORTEX_URL          Server URL (default: http://127.0.0.1:4000)
  PORT                Server port (default: 4000)
  SERVER_IDLE_TIMEOUT Server auto-shutdown after N seconds idle (default: 0 = off)

EXAMPLES:
  cortex "What is this project?"
  cortex --model deepseek-flash "Explain TypeScript generics"
  cortex "Read package.json" && cortex "What was the version?"
  cortex --json "list files" | jq '.toolUses[].name'
  cortex --new "Let's start over"

LIBRARY & DATA (optional packages: cortex librarian install / cortex ontology install, then enable):
  cortex ask "<question>"                Cited answer from your document libraries (--all = every library, --corpus <id> = one)
  cortex data "<question>"               Plain-language question over a connected database (read-only)
  cortex librarian add <folder>          Set up a library on a folder of documents; also: status, list, scope, refresh, remove, documents
  cortex ontology connect --sqlite <f>   Connect a database read-only; also: status, detect, approve <name>, sources, remove
  cortex ontology proposals <source>     Changes the agent or usage proposed; then: review <source> <id> --accept|--reject, certify <source> <kind>.<id>, learn <source>, replay <source> last
  In the terminal UI: /ask and /data. After enable, restart the session so the agent gets the tools.

SOURCE DOCUMENT TO PROCEDURE (optional, separately licensed package; not on the public registry):
  cortex genie <args…>                   Passed to the installed package unchanged (output and exit code too); without it: what it is and how to install it

PR MANAGEMENT:
  cortex --pr review owner/repo 123      Review a PR with parallel agents
  cortex --pr list owner/repo            List open PRs
  cortex --pr create owner/repo --branch feature-x  Create PR from changes

AGENT TEAM USAGE:
  The session ID printed after each response enables multi-turn workflows:

    SESSION=$(cortex --quiet --json "Analyze test gaps" | jq -r '.sessionId')
    cortex --resume $SESSION "Now fix the top priority gap"
    cortex --resume $SESSION "Run the tests to verify"

SERVER:
  Auto-starts a server if none is running. The server persists in the
  background after cortex exits. Use --shutdown to stop it.
  Use --idle-timeout to auto-stop the server after a period of inactivity.
```

Global options of every subcommand:

- `-V, --version` — output the version number
- `--server <url>` — Server URL (default http://127.0.0.1:4000)
- `--debug` — Enable debug logging
- `--json` — Output JSON format
- `--no-color` — Disable colored output

### cortex message

Send a single message and exit

Usage: `cortex message <prompt> [options]`

Options:

- `-m, --model <id>` — Model ID to use
- `--system <message>` — System message
- `--max-tokens <number>` — Maximum tokens
- `--json` — Output full JSON response

### cortex models

Model management

Usage: `cortex models`

Subcommands:

- `cortex models list` — List all available models
- `cortex models info` — Show detailed model information
- `cortex models search` — Search models by keyword
- `cortex models compare` — Compare two models side-by-side
- `cortex models cost` — Show pricing details for a model
- `cortex models providers` — List all providers
- `cortex models switch` — Switch model for a session

### cortex models list

List all available models

Usage: `cortex models list [options]`

Options:

- `--provider <name>` — Filter by provider

### cortex models info

Show detailed model information

Usage: `cortex models info <id>`

### cortex models search

Search models by keyword

Usage: `cortex models search <query> [options]`

Options:

- `--provider <name>` — Filter by provider

### cortex models compare

Compare two models side-by-side

Usage: `cortex models compare <model1> <model2>`

### cortex models cost

Show pricing details for a model

Usage: `cortex models cost <id>`

### cortex models providers

List all providers

Usage: `cortex models providers`

### cortex models switch

Switch model for a session

Usage: `cortex models switch <session-id> <model-id> [options]`

Options:

- `--reason <text>` — Reason for model switch

### cortex server

Server management

Usage: `cortex server`

Subcommands:

- `cortex server status` — Check server status
- `cortex server start` — Start server (if not running)

### cortex server status

Check server status

Usage: `cortex server status`

### cortex server start

Start server (if not running)

Usage: `cortex server start [options]`

Options:

- `-p, --port <number>` — Server port
- `-d, --detach` — Run in background

### cortex sessions

Session management

Usage: `cortex sessions`

Subcommands:

- `cortex sessions list` — List all sessions
- `cortex sessions tui` — Which version and session is the running fuzzycortex / neoncortex? (read from the state file each TUI writes under the cortex home; no server needed)
- `cortex sessions view` — View session details
- `cortex sessions export` — Export session to JSON
- `cortex sessions resume` — Resume from a checkpoint
- `cortex sessions checkpoints` — List session checkpoints
- `cortex sessions stats` — Show session statistics
- `cortex sessions search` — Search sessions by keyword
- `cortex sessions compact` — Manually trigger compaction

### cortex sessions list

List all sessions

Usage: `cortex sessions list [options]`

Options:

- `--limit <number>` — Limit number of sessions

### cortex sessions tui

Which version and session is the running fuzzycortex / neoncortex? (read from the state file each TUI writes under the cortex home; no server needed)

Usage: `cortex sessions tui`

### cortex sessions view

View session details

Usage: `cortex sessions view <id>`

### cortex sessions export

Export session to JSON

Usage: `cortex sessions export <id> [options]`

Options:

- `-o, --output <file>` — Output file

### cortex sessions resume

Resume from a checkpoint

Usage: `cortex sessions resume <id> [options]`

Options:

- `--checkpoint-id <id>` — Checkpoint ID to resume from

### cortex sessions checkpoints

List session checkpoints

Usage: `cortex sessions checkpoints <id>`

### cortex sessions stats

Show session statistics

Usage: `cortex sessions stats <id>`

### cortex sessions search

Search sessions by keyword

Usage: `cortex sessions search <query> [options]`

Options:

- `--limit <number>` — Limit number of results

### cortex sessions compact

Manually trigger compaction

Usage: `cortex sessions compact <id>`

### cortex mcp

MCP server management

Usage: `cortex mcp`

Subcommands:

- `cortex mcp list` — List all MCP servers
- `cortex mcp status` — Show overall MCP status
- `cortex mcp server` — Show specific MCP server details
- `cortex mcp tools` — List MCP tools (from specific server or all)
- `cortex mcp enable` — Enable an MCP server
- `cortex mcp disable` — Disable an MCP server
- `cortex mcp init` — Initialize MCP configuration for project
- `cortex mcp validate` — Validate MCP_CONFIG.md syntax
- `cortex mcp edit` — Edit MCP_CONFIG.md in editor

### cortex mcp list

List all MCP servers

Usage: `cortex mcp list`

### cortex mcp status

Show overall MCP status

Usage: `cortex mcp status`

### cortex mcp server

Show specific MCP server details

Usage: `cortex mcp server <name>`

### cortex mcp tools

List MCP tools (from specific server or all)

Usage: `cortex mcp tools [server] [options]`

Options:

- `--all` — Show all MCP tools across all servers

### cortex mcp enable

Enable an MCP server

Usage: `cortex mcp enable <name>`

### cortex mcp disable

Disable an MCP server

Usage: `cortex mcp disable <name>`

### cortex mcp init

Initialize MCP configuration for project

Usage: `cortex mcp init [options]`

Options:

- `--force` — Overwrite existing configuration
- `--template <name>` — Use configuration template

### cortex mcp validate

Validate MCP_CONFIG.md syntax

Usage: `cortex mcp validate [options]`

Options:

- `--file <path>` — Path to config file

### cortex mcp edit

Edit MCP_CONFIG.md in editor

Usage: `cortex mcp edit [options]`

Options:

- `--file <path>` — Path to config file
- `--editor <name>` — Editor to use

### cortex permissions

Permission management

Usage: `cortex permissions`

Subcommands:

- `cortex permissions mode` — Show current permission mode
- `cortex permissions set` — Set permission mode (interactive/auto/disabled)
- `cortex permissions auto-approve` — Toggle auto-approve actions
- `cortex permissions policies` — List active policies
- `cortex permissions tools` — List all tool permissions
- `cortex permissions grant` — Grant permission for a tool
- `cortex permissions revoke` — Revoke permission for a tool

### cortex permissions mode

Show current permission mode

Usage: `cortex permissions mode`

### cortex permissions set

Set permission mode (interactive/auto/disabled)

Usage: `cortex permissions set <mode>`

### cortex permissions auto-approve

Toggle auto-approve actions

Usage: `cortex permissions auto-approve [options]`

Options:

- `--enable` — Enable auto-approve
- `--disable` — Disable auto-approve

### cortex permissions policies

List active policies

Usage: `cortex permissions policies`

### cortex permissions tools

List all tool permissions

Usage: `cortex permissions tools`

### cortex permissions grant

Grant permission for a tool

Usage: `cortex permissions grant <tool>`

### cortex permissions revoke

Revoke permission for a tool

Usage: `cortex permissions revoke <tool>`

### cortex secrets

Encrypted secrets vault: status | init | unlock | list | set NAME | get NAME | expire NAME <date|never> | delete NAME | bind NAME ENV_VAR | unbind ENV_VAR | import-env | exec [--only A,B] -- <command…>

Usage: `cortex secrets [action] [args...] [options]`

Options:

- `--stdin` — set: read the value from stdin
- `--from-env <VAR>` — set: copy the value from this environment variable
- `--provider <id>` — set: provider id (e.g. deepseek, github)
- `--type <type>` — set: secret type (api-key, token, password, …)
- `--category <c>` — set: category
- `--note <text>` — set: a note
- `--expires <date>` — set/expire: expiry date YYYY-MM-DD, or never
- `--remind <days>` — set/expire: remind this many days before (30, 14, 7, 3, 1), or off
- `--reveal` — get: print the value
- `--tool <name>` — bind/unbind: only for this tool
- `--strip` — import-env: blank the moved keys in ~/.cortex/.env (backup kept)
- `--passphrase` — init: protect the vault with a passphrase instead of the keychain / key file
- `--only <names>` — exec: inject only these secrets (comma-separated)
- `--verbose` — exec: report how many keys were injected (to stderr)

### cortex browser-secrets

Saved browser sessions (metadata only): list [--json] | import [--browser <b[:profile]>] [site...] [--sensitive] | refresh <site> [--browser <b[:profile]>] [--sensitive] | grant <site> | clear <site> | revoke <site>

Usage: `cortex browser-secrets [action] [args...] [options]`

Options:

- `--json` — machine-readable output
- `--session` — (refused here: a "this session" grant lives in the running agent — use /signins in the TUI)
- `--browser <spec>` — import / refresh: chrome | brave | edge | arc | chromium, optionally :<profile dir or name> (import default: chrome; refresh default: the profile the site was imported from)
- `--sensitive` — import / refresh: also take named sensitive sites (banking, email/identity, government, health, payments, passwords)

### cortex browser

Which browser the harness drives: status | install [--yes] [--pdf] [--sandbox] | use <local|hosted>. Installing the local browser installs everything it needs; otherwise the hosted browser MCP is used

Usage: `cortex browser [action] [args...] [options]`

Options:

- `-y, --yes` — install: choose the local browser explicitly with no prompt (e.g. in an image build)
- `--pdf` — install: add the Python PDF-reading libraries (default: on for Linux, off for macOS/Windows)
- `--no-pdf` — install: leave out the PDF-reading libraries
- `--sandbox` — install: add the sandbox backend — real Chrome on a virtual display (Linux only; default on there)
- `--no-sandbox` — install: leave out the sandbox backend
- `--json` — status: machine-readable output

### cortex skills

List the skills an agent can load (project, personal and built-in), or show where one lives — read-only, starts no agent

Usage: `cortex skills [name] [options]`

Alias: `skill`

Options:

- `--json` — machine-readable output

### cortex desktop

Host-computer control (the desktop tool): status | doctor [--json] [--dialogs] | setup-permissions | install | enable [--virtual|--real] | disable. --real needs a typed confirmation in a terminal

Usage: `cortex desktop [action] [options]`

Options:

- `--virtual` — enable: a private virtual display (Linux / containers) — never your screen
- `--real` — enable: YOUR screen, mouse and keyboard (interactive confirmation required)
- `-y, --yes` — enable --virtual without prompts (refused for --real and for setup-permissions)
- `--json` — status / doctor: machine-readable output
- `--dialogs` — doctor: only say whether a macOS permission or authentication dialog is on screen
- `--targets <apps>` — doctor / setup-permissions: also check or ask Automation for these apps (comma-separated)
- `--required-only` — setup-permissions: skip the optional Automation questions

### cortex librarian

Your document libraries and the agent tools for them (corpus_list, corpus_search, corpus_answer, corpus_add, …): status | list | install | enable [--auto] | disable | forget [dir]; set a library up from a folder: add <dir> [--dry-run] [--everywhere] [--id x] [--title t] [--ext .md,.txt] [--exclude a,b] [--project] [--force] | scope [<id> --everywhere|--local] | refresh [id] | remove <id> [--delete-index]; the register of the documents of a library (id, title, revision, dates): documents [<id>] [--all] [--meta key=value] [--sort field] [--csv|--json] — needs the optional @nexus-cortex/librarian package

Usage: `cortex librarian [action] [args...] [options]`

Options:

- `--json` — machine-readable output
- `--auto` — enable: also build a library for a folder you work in, automatically and in the background (NEXUS_LIBRARIAN=auto; terminal sessions only)

### cortex ontology

Give the agent the data tools (data_describe, data_query, data_sql, data_propose, data_proposals, data_detect, data_connect, data_approve, data_remove): status | install | enable | disable; connect a database: detect [dir] | connect --sqlite <file> | --stdb <database> [--host url] [--tables a,b] [--name x] [--project] [--dry-run] | approve <name> | remove <name> [--delete-draft] | sources; trust and review (acts of a person, not of the agent): certify <source> <kind>.<id> | uncertify <source> <kind>.<id> | proposals <source> | review <source> <id> --accept|--reject | learn <source> | replay <source> <line|id|last> — needs the optional @nexus-cortex/ontology package

Usage: `cortex ontology [action] [args...] [options]`

Options:

- `--json` — machine-readable output

### cortex genie

Turn a source document into a checked, step-by-step procedure with revisions — a pass-through to an optional, separately licensed package that is not on the public registry (arguments are passed on unchanged; without the package: what it is and how an entitled user installs it)

Usage: `cortex genie [args...]`

### cortex complete

One plain answer from the model for text on stdin: no tools, no session context; for scripts and other programs

Usage: `cortex complete [options]`

Options:

- `--json-in` — stdin is a JSON object { "system"?: string, "prompt": string } instead of plain prompt text
- `-m, --model <id>` — model id (default: the model this harness uses)
- `--max-tokens <n>` — cap on the answer length in tokens
- `--timeout <ms>` — give up after this many milliseconds

### cortex ask

Cited answer from your document corpora (the nexus-cortex docs, a SOP folder, …) — needs the optional @nexus-cortex/librarian package

Usage: `cortex ask <words...> [options]`

Options:

- `--search` — passages only (no answer)
- `--corpus <id>` — limit to one corpus
- `--all` — search every registered library, built-in docs included, whatever directory you are in (the default is the libraries that cover this directory)
- `-k <n>` — how many passages
- `--library` — documents only: skip the data source even when the optional ontology package is set up
- `--json` — machine-readable output: one JSON object (answer or passages, sources, searched, notSearched)

### cortex data

Ask your databases in plain language — needs the optional @nexus-cortex/ontology package and a connected database (cortex ontology connect …)

Usage: `cortex data <words...> [options]`

Options:

- `--source <name>` — which configured data source to ask
- `--choose <key=value>` — answer an earlier "ambiguous" result (repeatable)
- `--allow-partial` — answer even when some words of the question are not used by any definition (the answer is marked partial and names them); without it ontology 0.2.1 and later gives no figure and says NOT ANSWERED
- `--json` — print the ontology's raw JSON answer instead of the rendered text

### cortex setup

First-run setup: choose providers, enter API keys, pick the action / helper / mentor / vision models and the web-tools backend, write ~/.cortex/.env, then verify

Usage: `cortex setup [options]`

Options:

- `--provider <ids>` — Providers to configure, comma-separated (ids or their key env var), e.g. deepseek,anthropic
- `--key <ENV=value>` — Set a provider key (repeatable), e.g. --key DEEPSEEK_API_KEY=sk-...
- `--action <model>` — Main action model id (default: suggested from the chosen providers)
- `--helper <model>` — Cheap helper model id (compaction, summaries, turn prediction)
- `--mentor <model>` — Stronger mentor model id (lift plan, EndTurn judge, exit planners)
- `--vision <model|none>` — Vision hand-off model id, or "none"
- `--web <model|auto|off>` — Web-tools backend (WEB_TOOLS_MODEL); auto/off = auto-pick from your keys
- `--print` — Print the env lines that would be written (secrets masked) and exit — no write, no probe
- `--probe` — Run the live one-request check per chosen model (default: on interactively, off for a scripted run)
- `--no-probe` — Skip the live one-request check of each chosen model
- `-y, --yes` — Write without the confirm prompt
- `--secrets-to <vault|env>` — Where API keys go: vault (default, encrypted ~/.cortex/secrets.enc) or env (plaintext ~/.cortex/.env)
- `--browser <local|hosted>` — local = install the local browser now, with everything it needs (the choice is the approval); hosted = the hosted browser MCP (default)

### cortex config

Configuration management

Usage: `cortex config`

Subcommands:

- `cortex config init` — Create the global config file (~/.cortex/.env) you can edit by hand
- `cortex config get` — Get configuration value(s)
- `cortex config set` — Set configuration value
- `cortex config categories` — List configuration categories
- `cortex config category` — Show category settings
- `cortex config reset` — Reset all settings to benchmark-proven optimal defaults (preserves API keys)

### cortex config init

Create the global config file (~/.cortex/.env) you can edit by hand

Usage: `cortex config init [options]`

Options:

- `--force` — Refresh the template (existing values are preserved)

### cortex config get

Get configuration value(s)

Usage: `cortex config get [key]`

### cortex config set

Set configuration value

Usage: `cortex config set <key> <value>`

### cortex config categories

List configuration categories

Usage: `cortex config categories`

### cortex config category

Show category settings

Usage: `cortex config category <name>`

### cortex config reset

Reset all settings to benchmark-proven optimal defaults (preserves API keys)

Usage: `cortex config reset [options]`

Options:

- `--include-keys` — Also reset API keys to empty

### cortex features

Feature payload layer (R262)

Usage: `cortex features`

Subcommands:

- `cortex features show` — Show the payload hash and the levers set by feature rules (with rule ids)

### cortex features show

Show the payload hash and the levers set by feature rules (with rule ids)

Usage: `cortex features show`

### cortex autoresearch

Auto-research keep/discard decision gate (Monte-Carlo, FWER-adjusted)

Usage: `cortex autoresearch`

Subcommands:

- `cortex autoresearch evaluate` — Run the keep/discard gate over recorded base/candidate runs → writes .cortex/experiments.jsonl
- `cortex autoresearch fix` — Headless autonomous coding-agent edit of a worktree (Edit/Write/Bash, no approval) — edits, does NOT commit
- `cortex autoresearch judge` — LLM-as-judge qualitative gate: read a candidate diff (read-only), score it against a rubric → {approve, score, confidence, rationale}
- `cortex autoresearch experiment` — Full single experiment: build+serve base & candidate → bench both arms (train+holdout) → gate → verdict + JSONL artifact
- `cortex autoresearch bench` — Run + grade a task set through the harness → writes REAL scored records to router-matrix.jsonl
- `cortex autoresearch loop` — Autonomous loop: fix → measure → keep-if-verified → advance → repeat, on an isolated loop branch
- `cortex autoresearch arms` — Print the arm plan (model per arm) as JSON — the loop's multi-provider planner, for callers outside the CLI (bench TB2_ATTEMPTS)
- `cortex autoresearch backlog` — View + manage the deficiency pool (.cortex/research-backlog.jsonl) — the task board the loop pulls from
- `cortex autoresearch list` — Show recorded keep/discard decisions from .cortex/experiments.jsonl

### cortex autoresearch evaluate

Run the keep/discard gate over recorded base/candidate runs → writes .cortex/experiments.jsonl

Usage: `cortex autoresearch evaluate [options]`

Options:

- `--experiment-tag <tag>` — experiment / swarm-member id
- `--base <ref>` — base harness ref (control)
- `--candidate <ref>` — candidate harness ref (under test)
- `--branch <branch>` — worktree branch the experiment runs on
- `--deficiency-id <id>` — ResearchBacklog deficiency this experiment addresses
- `--benchmark-source <src>` — which benchmark lens (cortex-bench | swebench | …)
- `--model-id <id>` — restrict comparison to one model (default: all pooled)
- `--n-family <n>` — parallel experiments in the family (FWER N) (default 1)
- `--alpha <a>` — family-wise significance level (default 0.05)
- `--seed <s>` — PRNG seed for reproducible verdict
- `--epsilon <e>` — regression dead-band on the 0-100 scale
- `--min-runs <n>` — minimum runs per arm for a task to count
- `--verify-holdout` — also run the held-out gate (merge needs both)

### cortex autoresearch fix

Headless autonomous coding-agent edit of a worktree (Edit/Write/Bash, no approval) — edits, does NOT commit

Usage: `cortex autoresearch fix [options]`

Options:

- `--cwd <path>` — worktree to edit (the candidate checkout)
- `--prompt <text>` — fix instruction (deficiency description + repro + strategy; NO task sets)
- `--prompt-file <path>` — read the fix instruction from a file
- `--model <id>` — coding model (default: DEFAULT_MODEL_ID)
- `--max-iterations <n>` — max tool iterations

### cortex autoresearch judge

LLM-as-judge qualitative gate: read a candidate diff (read-only), score it against a rubric → {approve, score, confidence, rationale}

Usage: `cortex autoresearch judge [options]`

Options:

- `--base-ref <ref>` — base git ref (the control)
- `--candidate-ref <ref>` — candidate git ref (the change under test)
- `--rubric <text>` — scoring rubric: what to reward / penalize
- `--rubric-file <path>` — read the rubric from a file
- `--mission <text>` — optional framing of what this judge is evaluating
- `--cwd <path>` — repo/worktree both refs are reachable from (default: cwd)
- `--model <id>` — judge model (default: DEFAULT_MODEL_ID)
- `--max-diff-chars <n>` — cap the diff fed to the model (default 60000)

### cortex autoresearch experiment

Full single experiment: build+serve base & candidate → bench both arms (train+holdout) → gate → verdict + JSONL artifact

Usage: `cortex autoresearch experiment [options]`

Options:

- `--experiment-tag <tag>` — experiment / swarm-member id
- `--candidate-dir <path|url>` — checkout/worktree with the candidate fix (gets built + served); a PUBLIC http(s) git URL is shallow-cloned on demand
- `--task-set <path>` — TRAIN task-set JSON file or dir (drives keep/discard); a relative path resolves against the candidate checkout
- `--base-dir <path|url>` — base checkout (default: project root; assumed prebuilt unless --build-base); a PUBLIC http(s) git URL is shallow-cloned on demand
- `--holdout-set <path>` — HOLDOUT task-set (separate file; required for a mergeable verdict); a relative path resolves against the candidate checkout
- `--branch <name>` — branch label for the ledger record (default: candidate ref)
- `--n-family <n>` — parallel experiments this round (FWER width) (default 1)
- `--runs <n>` — runs per task per arm (default 2)
- `--model <id>` — model both arms use (default: DEFAULT_MODEL_ID)
- `--temperature <n>` — dispatch temperature recorded on both arms (effectiveness layer; else inherits CORTEX_SUBAGENT_TEMPERATURE)
- `--strategy <label>` — arm persona/strategy label recorded on both arms (effectiveness layer; else inherits CORTEX_ARM_STRATEGY)
- `--deficiency-id <id>` — ResearchBacklog deficiency this addresses
- `--benchmark-source <src>` — benchmark source label
- `--base-ref <ref>` — override base harness label (default: git short SHA of base-dir)
- `--candidate-ref <ref>` — override candidate harness label (default: git short SHA of candidate-dir)
- `--build-base` — also run npm build in base-dir (default: assume prebuilt)
- `--no-build` — skip the candidate build (config/env experiments where code is unchanged)
- `--base-port <n>` — base server port (default: auto free port)
- `--candidate-port <n>` — candidate server port (default: auto free port)
- `--cortex-dir <path>` — shared .cortex store + JSONL artifact dir (default: project root)
- `--seed <s>` — PRNG seed for reproducible verdict
- `--alpha <a>` — family-wise significance level
- `--epsilon <e>` — regression dead-band (0-100)
- `--min-runs <n>` — min runs per arm for a task to count
- `--run-cmd <template>` — NON-CORTEX target: grade a shell command per task in each arm dir ({prompt}/{case} substituted) instead of building+serving a cortex server
- `--build-cmd <cmd>` — build command run in each arm dir before benching a --run-cmd target (subject to --build-base/--no-build)
- `--accept-exit <codes>` — comma list of exit codes whose stdout is graded (default 0) (default 0)
- `--no-interleave` — run all base runs, then all candidate runs (default: interleaved per task in seeded random order, so provider drift hits both arms)
- `--target-effect <pts>` — run planning: the aggregate effect worth detecting, in score points (default 5)
- `--power <p>` — run planning: probability of detecting --target-effect (default 0.8)

### cortex autoresearch bench

Run + grade a task set through the harness → writes REAL scored records to router-matrix.jsonl

Usage: `cortex autoresearch bench [options]`

Options:

- `--task-set <path>` — task-set JSON file or directory of *.json (prompt + verifier per task)
- `--experiment-tag <tag>` — experiment / swarm-member id
- `--runs <n>` — runs per task (>=2 for significance) (default 2)
- `--split <split>` — train | holdout (holdout is the overfitting-proof verifier set) (default train)
- `--model <id>` — model to bench (default: DEFAULT_MODEL_ID)
- `--temperature <n>` — dispatch temperature recorded with each run (effectiveness layer; else inherits CORTEX_SUBAGENT_TEMPERATURE)
- `--strategy <label>` — arm persona/strategy label recorded with each run (effectiveness layer; else inherits CORTEX_ARM_STRATEGY)
- `--harness-ref <ref>` — override the auto-stamped git SHA (single-box base/candidate sim)
- `--benchmark-source <src>` — benchmark source label (default: cortex-bench)
- `--server-url <url>` — cortex server URL (default: $CORTEX_SERVER_URL or http://127.0.0.1:4000)
- `--run-cmd <template>` — NON-CORTEX target: grade a shell command per task ({prompt}/{case} substituted) instead of a cortex server — pair with numeric verifiers
- `--build-cmd <cmd>` — one-shot build, run once in --cwd before benching a --run-cmd target
- `--cwd <dir>` — working dir for --run-cmd/--build-cmd (default: project root)
- `--accept-exit <codes>` — comma list of exit codes whose stdout is graded (default 0) (default 0)
- `--no-seed-backlog` — do not auto-seed a deficiency for each failing task (use for candidate-worktree benches)

### cortex autoresearch loop

Autonomous loop: fix → measure → keep-if-verified → advance → repeat, on an isolated loop branch

Usage: `cortex autoresearch loop [options]`

Options:

- `--repo <path|url>` — git repo to improve (worktrees are made off a dedicated loop branch; your branch is untouched); a PUBLIC http(s) git URL is shallow-cloned on demand
- `--task-set <path>` — train task-set JSON file or directory; a relative path resolves against the repo checkout
- `--holdout-set <path>` — holdout task-set — REQUIRED for verified merges (else accepts on train-only, unverified); a relative path resolves against the repo checkout
- `--prompt <goal>` — fixed improvement directive each round (default: pull the highest-priority backlog deficiency)
- `--fixer-cmd <cmd>` — run THIS in the candidate worktree as the mutation step ({prompt} substituted) instead of the LLM Fixer
- `--run-cmd <template>` — non-cortex target: grade a shell command per task (else build+serve a cortex server per arm)
- `--build-cmd <cmd>` — build command run in each candidate worktree before benching
- `--accept-exit <codes>` — comma list of exit codes whose stdout is graded (default 0) (default 0)
- `--runs <n>` — bench runs per task per arm (default 3)
- `--model <id>` — model for cortex targets / the LLM Fixer (arm 1 baseline when --width > 1)
- `--temperature <n>` — dispatch temperature passed through to each round’s experiment (effectiveness layer)
- `--strategy <label>` — arm persona/strategy label passed through to each round’s experiment (effectiveness layer; default per-arm fixer:<model> when --width > 1)
- `--width <n>` — parallel candidate arms per round — each arm gets its own worktree + Fixer model, the gate is FWER-adjusted to the family width, the best accepted arm merges (default 1)
- `--arm-models <list>` — comma-separated model ids rotated across arms (arm 1 keeps --model when set)
- `--providers <list>` — comma-separated providers to draw arm models from (each contributes its flagship tool-supporting model)
- `--missing-provider-key-policy <policy>` — arm whose provider key is missing: platform_fallback (run anyway — an upstream proxy may fund it) | omit (drop the arm) | redistribute (reassign to a funded model) (default platform_fallback)
- `--max-rounds <n>` — maximum rounds (default 10)
- `--max-stale <n>` — stop after this many consecutive non-merge rounds (default: max-rounds)
- `--success-metric <taskId:threshold>` — stop early when the candidate mean score for taskId reaches the threshold
- `--base-ref <ref>` — starting ref (default: repo HEAD)
- `--branch <name>` — loop branch name (default: autoresearch/loop-<sha>)
- `--cortex-dir <path>` — shared .cortex store + JSONL artifacts (default: repo)
- `--keep-worktrees` — do not remove rejected candidate worktrees (debugging)
- `--require-judge` — opt-in qualitative gate: an LLM judge must APPROVE each gate-accepted candidate before it merges (accept = gate ∧ judge)
- `--judge-rubric <text>` — rubric for --require-judge (default: a generic code-quality rubric)
- `--judge-rubric-file <path>` — read the judge rubric from a file
- `--judge-model <id>` — model for the judge (default: --model, else DEFAULT_MODEL_ID)
- `--protect <globs>` — comma-separated repo-relative globs no candidate may touch (verifier scripts, graders, benches) — a candidate that does is refused unbenched; the task-sets' in-repo paths are always protected
- `--editable <globs>` — comma-separated globs: every path a candidate changes must match one (else refused unbenched)
- `--no-confirm` — skip the confirmation re-bench of each round's selected winner on fresh train runs (on by default)
- `--confirm-mode <mode>` — how the confirmation run is judged: pooled (default — screening + confirmation p-values combined at the gate's bar, fresh effect > 0) | direction (fresh effect > 0, CI low > -margin) | strict (must pass the full gate again) (default pooled)
- `--confirm-loss-margin <pts>` — direction mode: largest tolerated loss at the CI low end, in score points (default 2.5)
- `--target-effect <pts>` — run planning: the aggregate effect worth detecting, in score points (default 5) — the loop warns when underpowered
- `--power <p>` — run planning: probability of detecting --target-effect (default 0.8)
- `--auto-runs` — raise runs per arm for later rounds to what --target-effect needs (capped by --max-runs)
- `--max-runs <n>` — cap for --auto-runs (default 12)
- `--guards <mode>` — family regression guards: block (default) | warn | off — a candidate is blocked when one task family loses more than the margin with evidence, per step and as a running total from the round-0 base (default block)
- `--guard-margin <pts>` — per-step family loss margin, score points (default 2)
- `--guard-total-margin <pts>` — running-total family loss margin from the round-0 base, score points (default 5)
- `--approaches <list>` — approaches rotated across arms, separated by | (entries may be "slug: text"); default: a built-in list when --width > 1
- `--no-approaches` — give every arm the same prompt (no per-arm approach)

### cortex autoresearch arms

Print the arm plan (model per arm) as JSON — the loop's multi-provider planner, for callers outside the CLI (bench TB2_ATTEMPTS)

Usage: `cortex autoresearch arms [options]`

Options:

- `--width <n>` — number of arms / attempts (default 1)
- `--model <id>` — base model — leads the rotation (arm 1)
- `--arm-models <list>` — comma-separated model ids rotated across arms
- `--providers <list>` — comma-separated providers; each contributes its flagship tool-supporting model
- `--strategy <label>` — strategy label recorded per arm
- `--missing-provider-key-policy <policy>` — platform_fallback | omit | redistribute (default platform_fallback)

### cortex autoresearch backlog

View + manage the deficiency pool (.cortex/research-backlog.jsonl) — the task board the loop pulls from

Usage: `cortex autoresearch backlog`

Subcommands:

- `cortex autoresearch backlog list` — List deficiencies, prioritized (hides closed/wont_fix unless --status or --all)
- `cortex autoresearch backlog show` — Show one deficiency in full
- `cortex autoresearch backlog next` — Show the highest-priority workable (open/triaged) deficiency — what the loop fixes next
- `cortex autoresearch backlog resolve` — Resolve a deficiency (default: mark verified). PM keep/discard for the work-swarm.
- `cortex autoresearch backlog claim` — Claim a specific deficiency for a worker (work-swarm lease with TTL)
- `cortex autoresearch backlog claim-next` — Release expired leases, then claim the top UNCLAIMED workable item — the work-swarm pull
- `cortex autoresearch backlog release` — Release a claim you hold (→ triaged). With --expired (or no id), sweep ALL expired leases.

### cortex autoresearch backlog list

List deficiencies, prioritized (hides closed/wont_fix unless --status or --all)

Usage: `cortex autoresearch backlog list [options]`

Options:

- `--status <s>` — filter by status (comma list): open,triaged,in_progress,fixed,verified,closed,wont_fix,regressed
- `--all` — include closed + wont_fix
- `--repo <path>` — target a specific project's pool (default: $CORTEX_ROOT or detected root)

### cortex autoresearch backlog show

Show one deficiency in full

Usage: `cortex autoresearch backlog show <id> [options]`

Options:

- `--repo <path>` — target a specific project's pool (default: $CORTEX_ROOT or detected root)

### cortex autoresearch backlog next

Show the highest-priority workable (open/triaged) deficiency — what the loop fixes next

Usage: `cortex autoresearch backlog next [options]`

Options:

- `--repo <path>` — target a specific project's pool (default: $CORTEX_ROOT or detected root)

### cortex autoresearch backlog resolve

Resolve a deficiency (default: mark verified). PM keep/discard for the work-swarm.

Usage: `cortex autoresearch backlog resolve <id> [options]`

Options:

- `--wont-fix <reason>` — discard: mark wont_fix with a reason
- `--close` — mark closed (merged + done)
- `--fixed <ref>` — mark fixed (passes discovery task, not yet generalized) with a commit ref
- `--round <label>` — verified-round label when marking verified (default manual)
- `--repo <path>` — target a specific project's pool (default: $CORTEX_ROOT or detected root)

### cortex autoresearch backlog claim

Claim a specific deficiency for a worker (work-swarm lease with TTL)

Usage: `cortex autoresearch backlog claim <id> [options]`

Options:

- `--owner <id>` — worker/arm/persona id holding the lease (default: cli-<pid>)
- `--ttl <minutes>` — lease minutes before the claim goes stale (default 15)
- `--repo <path>` — target a specific project's pool (default: $CORTEX_ROOT or detected root)

### cortex autoresearch backlog claim-next

Release expired leases, then claim the top UNCLAIMED workable item — the work-swarm pull

Usage: `cortex autoresearch backlog claim-next [options]`

Options:

- `--owner <id>` — worker/arm/persona id holding the lease (default: cli-<pid>)
- `--ttl <minutes>` — lease minutes before the claim goes stale (default 15)
- `--repo <path>` — target a specific project's pool (default: $CORTEX_ROOT or detected root)

### cortex autoresearch backlog release

Release a claim you hold (→ triaged). With --expired (or no id), sweep ALL expired leases.

Usage: `cortex autoresearch backlog release [id] [options]`

Options:

- `--owner <id>` — only release if you hold the lease
- `--expired` — release every expired lease instead of one id
- `--repo <path>` — target a specific project's pool (default: $CORTEX_ROOT or detected root)

### cortex autoresearch list

Show recorded keep/discard decisions from .cortex/experiments.jsonl

Usage: `cortex autoresearch list [options]`

Options:

- `--decision <d>` — filter: keep | discard | pending

### cortex canon

Canonical agent history & memory store — portable agent memory in a git repo you own

Usage: `cortex canon`

Subcommands:

- `cortex canon init` — Scaffold a canon store repository (layout, .gitattributes, verify workflow, README)
- `cortex canon sync` — Copy changed native harness sessions into the store (secret-scrubbed), commit + push
- `cortex canon translate` — Maintain the canonical line: /native → /canon + /projections (incremental, deterministic)
- `cortex canon list` — List canon sessions (uuid, size, origin harness, recovered title)
- `cortex canon rechunk` — Store an existing native session by compaction segment (written beside the old files, sha256-verified; nothing deleted)
- `cortex canon graph` — Generate project-scoped knowledge graphs (§27l): /projects/<id>/graph.json, node-link + edge confidence
- `cortex canon artifacts` — Capture capability artifacts (skills/agents/mcp/plugins/plans/projects) into the store (§27p)
- `cortex canon tools` — Observed tool inventory per harness + the cross-harness concept map (Phase E rung 1)
- `cortex canon history-docs` — Build small searchable markdown from the operator/agent text of every session in the store (incremental; what prompt-time recall indexes)
- `cortex canon find` — Ranked search of the session text (operator + agent replies; never thinking or tool output), newest first
- `cortex canon who` — Sessions that touched files matching a path substring (read-only knowledge-graph query)
- `cortex canon related` — Files most often touched in the same sessions as a path (read-only)
- `cortex canon timeline` — First/last touch and sessions per month for a path (read-only)
- `cortex canon pull` — Materialize a canon session into a native session dir (pull = rehydrate; branch, never clobber)
- `cortex canon watch` — Watch harness session roots and auto-sync on change (reactive canon capture for external harnesses)

### cortex canon init

Scaffold a canon store repository (layout, .gitattributes, verify workflow, README)

Usage: `cortex canon init [dir] [options]`

Options:

- `--remote <url>` — record this URL as the origin remote (no push)

### cortex canon sync

Copy changed native harness sessions into the store (secret-scrubbed), commit + push

Usage: `cortex canon sync [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--dry-run` — report what would copy; write nothing

### cortex canon translate

Maintain the canonical line: /native → /canon + /projections (incremental, deterministic)

Usage: `cortex canon translate [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--dry-run` — report what would translate; write nothing

### cortex canon list

List canon sessions (uuid, size, origin harness, recovered title)

Usage: `cortex canon list [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--all` — include sessions under 4KB
- `--project <id>` — only sessions of one project (derived project↔session map)
- `--segments <session>` — one session's compaction windows (lines, time span, tokens, first prompt, summary)
- `--native` — with --segments: read the byte-exact /native copy instead of the canonical line
- `--harness <h>` — with --segments: restrict the uuid match to one harness
- `--rel <path>` — with --segments: pin the exact stored path

### cortex canon rechunk

Store an existing native session by compaction segment (written beside the old files, sha256-verified; nothing deleted)

Usage: `cortex canon rechunk <session> [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--dry-run` — print the segments and the files that would be written; write nothing
- `--harness <h>` — restrict the uuid match to one harness
- `--rel <path>` — exact native path, e.g. claude-code/<dir>/<uuid>.jsonl

### cortex canon graph

Generate project-scoped knowledge graphs (§27l): /projects/<id>/graph.json, node-link + edge confidence

Usage: `cortex canon graph [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--project <id>` — limit to one project
- `--merge-graph <path>` — fold an external (graphify) node-link graph.json into the output
- `--no-touched` — skip the session-content scan (session→file touched edges)
- `--dry-run` — report what would build; write nothing

### cortex canon artifacts

Capture capability artifacts (skills/agents/mcp/plugins/plans/projects) into the store (§27p)

Usage: `cortex canon artifacts [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--dry-run` — report what would capture; write nothing

### cortex canon tools

Observed tool inventory per harness + the cross-harness concept map (Phase E rung 1)

Usage: `cortex canon tools [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)

### cortex canon history-docs

Build small searchable markdown from the operator/agent text of every session in the store (incremental; what prompt-time recall indexes)

Usage: `cortex canon history-docs [options]`

Options:

- `--store <dir>` — canon store working clone
- `--out <dir>` — output directory (default: $XDG_CACHE_HOME|~/.cache + /nexus-canon/history)
- `--max-age-days <n>` — only turns newer than this
- `--budget-ms <n>` — stop starting new sessions after this long; the next run resumes
- `--quiet` — print nothing

### cortex canon find

Ranked search of the session text (operator + agent replies; never thinking or tool output), newest first

Usage: `cortex canon find <terms...> [options]`

Options:

- `--store <dir>` — canon store working clone
- `--session <id>` — only this session (id or prefix)
- `--harness <h>` — only this harness
- `--any` — match ANY term instead of all
- `-n, --limit <n>` — max results (default 12)

### cortex canon who

Sessions that touched files matching a path substring (read-only knowledge-graph query)

Usage: `cortex canon who <path> [options]`

Options:

- `--store <dir>` — canon store working clone
- `-n, --limit <n>` — max rows (default 15)

### cortex canon related

Files most often touched in the same sessions as a path (read-only)

Usage: `cortex canon related <path> [options]`

Options:

- `--store <dir>` — canon store working clone
- `-n, --limit <n>` — max rows (default 15)

### cortex canon timeline

First/last touch and sessions per month for a path (read-only)

Usage: `cortex canon timeline <path> [options]`

Options:

- `--store <dir>` — canon store working clone
- `-n, --limit <n>` — max rows (default 15)

### cortex canon pull

Materialize a canon session into a native session dir (pull = rehydrate; branch, never clobber)

Usage: `cortex canon pull <session> [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--to <dir>` — destination dir (default ./.cortex/sessions)
- `--force` — overwrite an existing local session file
- `--target <harness>` — harness for the tool-compatibility report (default nexus-cortex)
- `--strip-signatures` — G1: strip provider thinking signatures from the materialized copy (foreign-account replay safety); thinking → <prior_reasoning> text
- `--native` — reverse materialization: byte-exact ORIGINAL-harness files from /native (claude-code default dest: ~/.claude/projects/<slug>/ — claude --resume ready)
- `--project <cwd>` — with --native: re-home under the project slug derived from this cwd (so claude --resume run there sees it)
- `--harness <h>` — restrict the uuid match to one harness
- `--rel <path>` — pin the exact stored path when a uuid matches several copies
- `--segment <n>` — materialize ONE compaction window as <uuid>.seg-NNNN.jsonl (`canon list --segments <uuid>` lists them)

### cortex canon watch

Watch harness session roots and auto-sync on change (reactive canon capture for external harnesses)

Usage: `cortex canon watch [options]`

Options:

- `--store <dir>` — canon store working clone (default: $CANON_STORE, else an existing /tmp/canon-store, else ~/.cache/nexus-canon/store)
- `--debounce <ms>` — debounce window before a sync fires (default 60000)
- `--dry-run` — refresh the local manifest only; do not commit/push

### cortex tmux

Tmux terminal integration

Usage: `cortex tmux`

Subcommands:

- `cortex tmux list` — List all tmux sessions

### cortex tmux list

List all tmux sessions

Usage: `cortex tmux list`

### cortex middleware

Middleware system management

Usage: `cortex middleware`

Subcommands:

- `cortex middleware list` — List all middleware systems
- `cortex middleware status` — Show middleware status and configuration
- `cortex middleware enable` — Enable a middleware system
- `cortex middleware disable` — Disable a middleware system
- `cortex middleware config` — Show middleware configuration details

### cortex middleware list

List all middleware systems

Usage: `cortex middleware list`

### cortex middleware status

Show middleware status and configuration

Usage: `cortex middleware status <name>`

### cortex middleware enable

Enable a middleware system

Usage: `cortex middleware enable <name>`

### cortex middleware disable

Disable a middleware system

Usage: `cortex middleware disable <name>`

### cortex middleware config

Show middleware configuration details

Usage: `cortex middleware config <name>`

### cortex artifact

Artifact system - Visual programming

Usage: `cortex artifact`

Subcommands:

- `cortex artifact list` — List all artifacts
- `cortex artifact stop` — Stop artifact
- `cortex artifact restart` — Restart artifact
- `cortex artifact status` — Show artifact status

### cortex artifact list

List all artifacts

Usage: `cortex artifact list [options]`

Options:

- `--status <status>` — Filter by status (running, stopped, all)
- `--type <type>` — Filter by type

### cortex artifact stop

Stop artifact

Usage: `cortex artifact stop <id>`

### cortex artifact restart

Restart artifact

Usage: `cortex artifact restart <id>`

### cortex artifact status

Show artifact status

Usage: `cortex artifact status <id>`

### cortex context

Context budget management

Usage: `cortex context`

Subcommands:

- `cortex context status` — Show context budget status
- `cortex context compact` — Trigger manual compaction
- `cortex context boundaries` — List compaction boundaries
- `cortex context strategy` — Get or set context strategy
- `cortex context savings` — Show token savings from compaction

### cortex context status

Show context budget status

Usage: `cortex context status <session-id>`

### cortex context compact

Trigger manual compaction

Usage: `cortex context compact <session-id>`

### cortex context boundaries

List compaction boundaries

Usage: `cortex context boundaries <session-id>`

### cortex context strategy

Get or set context strategy

Usage: `cortex context strategy [strategy]`

### cortex context savings

Show token savings from compaction

Usage: `cortex context savings`

### cortex tools

Tool management

Usage: `cortex tools`

Subcommands:

- `cortex tools install` — Install the external search tools (sgrep, rg) into ~/.cortex/bin from pinned, checksummed releases
- `cortex tools status` — Show the external search tools pinned by this release and what is installed in ~/.cortex/bin
- `cortex tools list` — List all available tools
- `cortex tools info` — Show detailed tool information

### cortex tools install

Install the external search tools (sgrep, rg) into ~/.cortex/bin from pinned, checksummed releases

Usage: `cortex tools install [names...] [options]`

Options:

- `--force` — Reinstall even when the pinned version is already present

### cortex tools status

Show the external search tools pinned by this release and what is installed in ~/.cortex/bin

Usage: `cortex tools status`

### cortex tools list

List all available tools

Usage: `cortex tools list [options]`

Options:

- `--grouped` — Group tools by category

### cortex tools info

Show detailed tool information

Usage: `cortex tools info <name>`

### cortex cache

Prompt cache management

Usage: `cortex cache`

Subcommands:

- `cortex cache metrics` — Show cache metrics for session

### cortex cache metrics

Show cache metrics for session

Usage: `cortex cache metrics <session-id>`

### cortex system-messages

System message management

Usage: `cortex system-messages`

Subcommands:

- `cortex system-messages list` — List available system messages
- `cortex system-messages view` — View system message content
- `cortex system-messages reload` — Reload system messages from disk

### cortex system-messages list

List available system messages

Usage: `cortex system-messages list`

### cortex system-messages view

View system message content

Usage: `cortex system-messages view <id>`

### cortex system-messages reload

Reload system messages from disk

Usage: `cortex system-messages reload`

### cortex hooks

Lifecycle hooks: status | trust | untrust — a project .cortex/hooks.json runs only after you trust its exact contents

Usage: `cortex hooks <op> [dir]`

### cortex schedule

Durable loops/crons for the cortex agent (survive restarts): add | list | remove | enable | disable | run-due | install | uninstall

Usage: `cortex schedule <op> [tag] [options]`

Options:

- `--every <min>` — period in minutes (add)
- `--run-at-start` — add: also run once each time a runner starts (a TUI window opens, or the machine boots for the ticker); without --every the job runs only then
- `--prompt <text>` — the prompt each run sends (add)
- `--prompt-file <file>` — read the prompt from a file (add)
- `--when <command>` — add: run only when this shell command exits 0 and prints something (e.g. a check for new work)
- `--yolo` — auto-approve tools in this job (unattended; the blacklist tier still refuses)
- `--cwd <dir>` — project directory the turn runs in (default: home)
- `--session <id>` — resume this session id (default: the server's current session)
- `--model <id>` — model for the turn
- `--dry-run` — run-due: list what would run

### cortex update

Update the global install to the latest release — nexus-cortex plus every optional package already installed (browser, desktop)

Usage: `cortex update [options]`

Options:

- `--browser` — also install @nexus-cortex/browser (the local browser) and set it up
- `--desktop` — also install @nexus-cortex/desktop (the desktop tool) and turn it on (asks to confirm)

### cortex uninstall

Remove the global install (keeps ~/.cortex config unless --purge)

Usage: `cortex uninstall [options]`

Options:

- `--purge` — Also delete your config + .env keys at ~/.cortex (the encrypted secrets vault is KEPT)
- `--purge-secrets` — With --purge: delete the encrypted secrets vault (secrets.enc) and its key file too
- `-y, --yes` — Skip the confirmation prompt
