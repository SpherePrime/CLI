# Config

> [!NOTE]
> This document was designed for both humans and agents.

> [!TIP]
>
> Prime can configure itself via a builtin config skill. That is to say,
> can generally just tell Prime want you want to configure using natural
> language.
>
> If you're migrating from the old JSON format, you can also ask Prime to
> convert the config for you.

Prime is configured with Bash via a set of Prime-specific builtin commands. By
default, global config lives at `~/.config/prime/primerc` on Unix-like systems
and `%USERPROFILE%\.config\prime\primerc` on Windows. It works like a `.bashrc`:
it runs when Prime starts and configures the agent.

```bash
# Add Ollama.
provider add ollama --type ollama --base-url "http://localhost:11434/v1"

# Register a model on Ollama.
model add ollama/llama3.3 --name "Llama 3.3" --context-window 128000

# Auto-approve some tools.
permissions allow view edit

# Add an MCP server
mcp add github \
  --type http \
  --url "https://api.githubcopilot.com/mcp/" \
  --header Authorization "Bearer $GITHUB_TOKEN"
```

Since it’s Bash, so you can use logic, `source` other files, and so on. It’s
really handy.

```bash
# Change config based on the machine you're on.
if [[ $HOSTNAME == "babysquid" ]]; then
    option skill-path "$HOME/squid-skills"
fi

# Load some extra config
source "$XDG_CONFIG_HOME/squid-config.sh"

# Get API keys from your password manager.
provider add my-secret-provider \
  --type openai-compat \
  --base-url "https://api.example.com/v1" \
  --api-key "$(op read my-secret-key)"
```

## Why Bash?

Two reasons:

1. Prime ships with a first-class Bash interpreter, so we get the logic for
   free.
2. Ultimately, Prime needs to be able to configure itself, and command-based
   config allows both users and the agent to use the same tools.

## What about JSON?

JSON is fully supported: it is how Prime persists every setting, one file per
section. See [Where config lives](#where-config-lives) and
[JSON config](#json-config). `primerc` stays the easiest way to write config by
hand because variables and includes come free with Bash.

## Config versioning

Not breaking the config API is really important to us! That said, you can
target specific Prime versions with `$PRIME_VERSION`:

```bash
if [[ $PRIME_VERSION == "0.85.*" ]]; then
    option debug true
fi
```

## Security

Just like `primerc`, the JSON config files are trusted. Guard them carefully and
don't download random configs without reading them first.

## Where config lives

Every setting Prime persists is JSON, one file per section, in the global
config directory (`$XDG_CONFIG_HOME/prime`, `~/.config/prime`, or
`%USERPROFILE%\.config\prime` on Windows):

| File              | Holds                                                        |
| ----------------- | ------------------------------------------------------------ |
| `providers.json`  | Provider credentials, base URLs, and model catalogs           |
| `models.json`     | Selected large/small models, recent models, per-model settings |
| `mcp.json`        | MCP servers                                                   |
| `lsp.json`        | Language servers                                              |
| `skills.json`     | Skill directories and disabled skills (`options.*` fields)    |
| `plugins.json`    | Prime's own plugins, keyed by name (`plugins.<name>`)         |
| `options.json`    | Remaining options, plus `tools`, `permissions`, `hooks`, `env` |
| `prime.json`      | The `$schema` pointer and any key with no section of its own  |

Project settings use the same split inside the project's data directory
(`.prime/providers.json`, `.prime/options.json`, and so on).

Prime reads config from the following places, with lower numbers taking
precedence:

| Priority | Unix-like                        | Windows                           |
| -------- | -------------------------------- | --------------------------------- |
| 1        | `./.primerc`                     | `.\.primerc`                      |
| 2        | `./primerc`                      | `.\primerc`                       |
| 3        | `$XDG_CONFIG_HOME/prime/primerc` | `%XDG_CONFIG_HOME%\prime\primerc` |

Everything found is merged: later files override earlier ones, project settings
override global ones, and within one directory a section file overrides
`prime.json`. A legacy single-file `prime.json` still works: on the next start
Prime copies its keys into the section files, leaves `$schema` behind, and keeps
the original as `prime.json.bak`.

Data directories (`~/.local/share/prime` on Unix-like systems and
`%LOCALAPPDATA%\prime` on Windows) contain machine-owned state: the update
cache, provider catalogs, project registry, and locks. Prime does not discover
or execute a `primerc` from those locations. An older Prime release kept the
global config there as a single `prime.json`; that file is migrated into the
config directory described above.

> [!NOTE]
> Prime also stores state data in `$XDG_DATA_HOME/prime`
> (`%LOCALAPPDATA%\prime` on Windows). This is application state, and should
> not be edited by hand.

## Command Reference

The sections below read like CLI help. Entity commands use `add` to create or
update something and `remove` (or `rm`) to delete it. Booleans accept
`true/false/1/0/yes/no`, in any case.

```text
Available Commands:
  provider      Manage model providers
  model         Manage models and model selection
  mcp           Manage MCP servers
  lsp           Manage language servers
  hook          Manage hooks
  permissions   Configure tool permissions
  option        Configure general Prime behavior
```

### provider

Manage model providers.

```text
Usage:
  provider [command]

Available Commands:
  add       Add or update a provider
  remove    Remove a provider and its custom models
  rm        Alias for remove
```

#### `provider add`

Add a provider, or update an existing provider with the same ID.

```text
Usage:
  provider add <id> [flags]

Flags:
      --name string                 display name
      --type string                 provider type (openai, openai-compat, anthropic, ollama, …)
      --api-key string              API key
      --base-url string             API base URL
      --disable bool                disable without removing
      --flat-rate bool              use flat-rate billing
      --discover-models bool        auto-discover and merge provider models
      --system-prompt-prefix string text prepended to the system prompt
      --extra-header key value      add an HTTP header (repeatable)
      --extra-body JSON             merge a JSON object into request bodies
      --provider-options JSON       merge a provider-specific JSON object
```

```bash
provider add deepseek \
  --type openai-compat \
  --base-url "https://api.deepseek.com/v1" \
  --api-key "${DEEPSEEK_API_KEY:?set DEEPSEEK_API_KEY}"
```

Headers whose value resolves to the empty string (an unset `$VAR`, a
`$(...)` that prints nothing, or a literal `""`) are dropped from the
outgoing request. This makes env-gated headers safe:

```bash
provider add openai \
  --extra-header OpenAI-Organization "$OPENAI_ORG_ID"
```

If `OPENAI_ORG_ID` is unset, the header is simply not sent.

#### `provider remove`

Remove a provider and all custom models registered on it.

```text
Usage:
  provider remove <id>
  provider rm <id>
```

### model

Manage custom models and the large/small model slots. Model references use the
same `<provider>/<id>` form printed by `prime models`.

```text
Usage:
  model [command]

Available Commands:
  add       Register a custom model on an existing provider
  remove    Remove a custom model
  rm        Alias for remove
  large     Set or print the large model
  small     Set or print the small model
```

#### `model add`

Register a custom model on an existing provider.

```text
Usage:
  model add <provider>/<id> [flags]

Flags:
      --name string                 display name
      --context-window int          context window in tokens
      --default-max-tokens int      default maximum output tokens
      --can-reason bool             model supports reasoning
      --supports-images bool        model accepts image input
      --price-input float           input price per 1M tokens
      --price-output float          output price per 1M tokens
      --price-cache-create float    cache-creation price per 1M tokens
      --price-cache-hit float       cache-hit price per 1M tokens
      --reasoning-effort string     low, medium, or high
```

#### `model remove`

Remove a custom model from its provider.

```text
Usage:
  model remove <provider>/<id>
  model rm <provider>/<id>
```

#### `model large`, `model small`

Set the large or small model slot. With no model argument, print the current
selection.

```text
Usage:
  model large [<provider>/<id>] [flags]
  model small [<provider>/<id>] [flags]

Flags:
      --think                       enable thinking mode
      --reasoning-effort string     low, medium, or high
      --max-tokens int              maximum output tokens
      --temperature float           sampling temperature
      --top-p float                 top-p sampling (0–1)
      --top-k int                   top-k sampling
      --frequency-penalty float     frequency penalty
      --presence-penalty float      presence penalty
      --provider-options JSON       merge a provider-specific JSON object
```

```bash
model large openai/gpt-4o --think
echo "coding with: $(model large)"   # prints: openai/gpt-4o
```

### mcp

Manage Model Context Protocol servers.

Both modes list available servers. Read server instructions on demand with
`read_tool_documentation` and `tool_name="mcp:<server>"`. Smart Tools is on by
default. Basic tools stay available. Search loads three matches by default
and keeps up to twelve recently discovered tools active. Search again by
exact name to restore a tool. Set `option smart-tools false` for Standard mode.

In Standard mode a server with eight or more tools, or with tool cards above
about 1000 tokens, is listed by name inside one `mcp_call` card instead of one
card per tool. Set `"context"` on a server in `prime.json` to `inline` to keep
its cards or to `grouped` to always list it by name.

```text
Usage:
  mcp [command]

Available Commands:
  add       Add or update an MCP server
  remove    Remove an MCP server
  rm        Alias for remove
```

#### `mcp add`

Add an MCP server, or update an existing server with the same name.

```text
Usage:
  mcp add <name> [flags]

Flags:
      --type string              stdio, sse, or http (default "stdio")
      --command string           executable for stdio servers
      --args string              command argument (repeatable)
      --env key value            environment variable (repeatable)
      --url string               URL for HTTP/SSE servers
      --header key value         HTTP header (repeatable)
      --timeout int              startup timeout in seconds
      --disabled bool            disable without removing
      --disabled-tools string       deny a server tool (repeatable)
      --enabled-tools string        allow only these server tools (repeatable)
      --oauth bool                  enable OAuth 2.1 flow (HTTP only)
      --oauth-client-id string      pre-registered OAuth client ID
      --oauth-client-secret string  pre-registered OAuth client secret
      --oauth-callback-port int     fixed localhost port for the OAuth callback
```

```bash
mcp add github --type http \
  --url "https://api.githubcopilot.com/mcp/" \
  --header Authorization "Bearer $GH_PAT"
```

As with providers, a header whose value resolves to the empty string is
dropped from the outgoing request.

#### `mcp remove`

Remove an MCP server.

```text
Usage:
  mcp remove <name>
  mcp rm <name>
```

### lsp

Manage language servers.

```text
Usage:
  lsp [command]

Available Commands:
  add       Add or update a language server
  remove    Remove a language server
  rm        Alias for remove
```

#### `lsp add`

Add a language server, or update an existing server with the same name.

```text
Usage:
  lsp add <name> --command <command> [flags]

Flags:
      --args string              command argument (repeatable)
      --env key value            environment variable (repeatable)
      --filetypes string         file type to attach to (repeatable)
      --root-markers string      root marker file (repeatable)
      --timeout int              startup timeout in seconds
      --disabled bool            disable without removing
      --init-options JSON        initialization options
      --options JSON             server settings
```

```bash
lsp add go --command gopls --env GOPATH "$HOME/go"
```

#### `lsp remove`

Remove a language server.

```text
Usage:
  lsp remove <name>
  lsp rm <name>
```

### hook

Manage hooks. See the [hooks docs](../hooks/) for what they can do and how
they run.

```text
Usage:
  hook [command]

Available Commands:
  add       Add a hook to an event
  remove    Remove a named hook, or clear an event
  rm        Alias for remove
```

#### `hook add`

Add a shell command that runs when the given hook event fires.

```text
Usage:
  hook add <event> --command <command> [flags]

Flags:
      --command string           shell command to run (required)
      --name string              name used for later removal
      --matcher string           regex tested against the tool name
      --timeout int              timeout in seconds (default 30)
```

```bash
hook add PreToolUse --matcher "^bash$" \
  --command "./hooks/no-haskell.sh" --name no-haskell
```

#### `hook remove`

Remove hooks from an event. Without `--name`, remove every hook for the event.

```text
Usage:
  hook remove <event> [--name <name>]
  hook rm <event> [--name <name>]

Flags:
      --name string              remove hooks with this name
```

### permissions

Configure tool permissions. `allow` skips approval prompts; `deny` hides tools
from the agent entirely.

```text
Usage:
  permissions [command]

Available Commands:
  allow     Allow tools without prompting
  deny      Hide tools from the agent
```

#### `permissions allow`

Allow one or more tools to run without prompting.

```text
Usage:
  permissions allow <tool> [<tool> ...]
```

#### `permissions deny`

Hide one or more tools from the agent so they cannot be called.

```text
Usage:
  permissions deny <tool> [<tool> ...]
```

```bash
permissions allow view ls grep edit
permissions deny bash
```

### option

Configure general Prime behavior, paths, attribution, and the terminal UI.
Boolean values are optional and default to `true`.

Smart Tools starts a session with capability search, skill reading, and instruction tools.
Searching enables the matching tool schemas for the rest of the session; new
discoveries are appended to the end of the catalog so the cached request prefix
stays valid. Standard mode sends the full permitted tool catalog. The setting is saved in
`options.json` at the selected global or project scope and survives restarts and updates.

```text
Usage:
  option <key> [value]
  option [command]

Available Commands:
  reset     Clear every value from a list option
  ui        Configure terminal UI behavior

Boolean Keys:
  debug                          enable debug logging
  debug-lsp                      enable LSP debug logging
  auto-lsp                       automatically configure language servers
  progress                       show progress indicators
  smart-tools                    discover skills and tools on demand (default: true)
                                 by keyword instead of listing them up front
  metrics                        send anonymous usage metrics
  auto-summarize                 automatically summarize long conversations
  provider-auto-update           update the provider catalog automatically
  default-providers              include built-in providers
  attribution-generated-with     add the Generated with Prime line

String Keys:
  data-directory string            directory for project data and state
  initialize-as string             context filename created by prime init
  notifications string             notification style: auto, native, osc, bell,
                                   or disabled
  attribution-trailer-style string attribution trailer: none, co-authored-by,
                                   or assisted-by

Integer Keys:
  request-timeout int              seconds before an LLM request is aborted;
                                   streaming responses are only aborted after
                                   this much inactivity; 0 waits forever
                                   (default 60)

List Keys:
  context-path string             append a project context path
  global-context-path string      append a global context path
  skill-path string               append a skill directory
  disable-skill string            hide a skill from the agent
```

```bash
option progress false
option skill-path ./skills
option attribution-trailer-style assisted-by
```

#### `option reset`

Clear every value previously added to a list option. Values added after the
reset are kept.

```text
Usage:
  option reset <key>

Available Keys:
  context-path          clear project context paths
  global-context-path   clear global context paths
  skill-path            clear additional skill directories
  disable-skill         clear disabled skill names
```

#### `option ui`

Configure terminal UI presentation and completion-list limits.

```text
Usage:
  option ui <key> <value>

Available Keys:
  compact bool                  use the compact chat layout
  diff unified|split            choose unified or side-by-side diffs
  transparent bool              use the terminal background
  mouse bool                    enable terminal mouse capture for clicks,
                                selection, and scrolling in the TUI (default
                                true); disable to let the terminal emulator
                                or tmux handle text selection and copy/paste
  shimmer bool                  animate the iridescent wordmark, working
                                indicator, and queue triangles (default true);
                                disable for completely static colors
  scrollbar string              control chat scrollbar visibility: default,
                                always, or never
  exit-banner default|compact|none
                                control the post-session banner: default shows
                                the Prime logo, compact shows only the resume
                                hint, none hides it entirely
  completions-max-depth int     maximum directory depth shown by completions
  completions-max-items int     maximum items returned to completions
```

```bash
option ui compact true
option ui diff unified
option ui transparent true
option ui mouse false
option ui shimmer false
option ui scrollbar always
option ui exit-banner compact
option ui completions-max-depth 4
option ui completions-max-items 200
```

#### `option voice`

Configure the voice plugin's dictation pipeline. Prime records with an
external tool and transcribes with Google Web Speech by default, so these
options pick the engines rather than switching built-in behavior on and off.
The plugin itself installs from the `plugins` menu in the commands dialog.

```text
Usage:
  option voice <key> [value]

Available Keys:
  on|off                     enable or disable dictation (default on)
  language string            BCP-47 tag like ru-RU or en-US, or a
                             comma-separated list to choose from in order;
                             empty or auto lets the engine detect
  model string               hosted model name, for example whisper-1
  engine string              pin one backend: auto, google, openai, command
  base-url string            OpenAI-compatible API root, for example
                             https://api.openai.com/v1
  api-key string             key for base-url or a Google Web Speech key,
                             may be a $VAR reference
  record-command string      custom recorder: streams raw 16 kHz mono PCM on
                             stdout, or writes a file to the %s placeholder
  transcribe-command string  custom engine: %s is replaced by the recorded WAV
                             file, and its stdout becomes the text
  max-duration int           hard limit in seconds for one recording
                             (default 300)
```

```bash
option voice on
option voice language ru-RU
option voice base-url https://api.openai.com/v1
option voice api-key $OPENAI_API_KEY
option voice record-command "rec -q -b 16 -c 1 -r 16000 -t raw -"
```

Switch voice on from the `plugins` menu (see
[../plugins/README.md](../plugins/README.md)); the plugin downloads the
Whisper engine and model on first enable and binds `alt+v` to dictation.

> [!IMPORTANT]
> These skill paths load by default — you do NOT need `skill-path`
> for them: `.agents/skills`, `.prime/skills`, `.cursor/skills`.

> [!NOTE]
> The command palette's "Disable Background Color" and "Disable Mouse" 
> toggles always write to the global config. If a project config
> also sets `transparent` or `mouse`, project settings win on the next
> launch (see [Where config lives](#where-config-lives)), so the toggle can
> look like it silently reverted.

## Composing configs

Because it's Bash, a shared base config is just a `source`:

```bash
# Unix-like: ~/.config/prime/primerc
# Windows:   %USERPROFILE%\.config\prime\primerc
source ~/team/prime-base.sh    # sets up providers, a few skills

# …but on this machine, drop a skill path the base added and add my own.
option reset skill-path
option skill-path ~/my/skills
```

`remove`, `rm`, and `option reset` all act on whatever was set earlier in the
script or pulled in via `source`. Later lines win, just like a shell.

## JSON config

Prime's persisted settings are JSON, split across one file per section in the
config directory (see [Where config lives](#where-config-lives)). Each file
carries the keys it owns at the same path the schema uses, so
`providers.json` holds `"providers"` and `skills.json` holds the skill fields
under `"options"`.

A single `prime.json` with every section is still read. On the next start its
keys are moved into the section files and the original is kept as
`prime.json.bak`, so a hand-written `prime.json` you add later still takes
effect instead of silently losing to a stale section file.

```jsonc
// ~/.config/prime/providers.json
{
  "providers": {
    "anthropic": { "api_key": "$ANTHROPIC_API_KEY" },
  },
}
```

```jsonc
// ~/.config/prime/prime.json - the schema pointer stays here
{
  "$schema": "https://raw.githubusercontent.com/dwertyfa288/CLI/main/schema.json",
}
```

For a full reference, See the [JSON schema](../../schema.json).

In JSON, only selected string fields (API keys, URLs, MCP/LSP commands and args,
headers) are shell-expanded at load time. In `primerc` there's no such list —
it's all just Bash.

Both formats are trusted code: they run with your shell privileges before the UI
appears. Don't launch Prime in a directory whose config you haven't read.
