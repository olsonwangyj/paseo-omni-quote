# OmniQuote (`omni-quote` / 全能引用)

An All-in-One quoting plugin for [Paseo](https://paseo.sh) across desktop, web, iOS, and Android. Designed with strict visual restraint so full quoting power feels native and uncluttered.

## Features

1. **Restrained Single-Row Desktop / Web Floating Selection Bar & Inline Composer Quote Bubbles**
   - Default single row with 4 core actions: **Quote (`Q`)**, **Note (`A`)**, **Side (`S`)**, and **Copy**.
   - **Direct Antigravity-style inline quote bubbles (zero popup tray)**: **Quote (`Q`)** (and `1–9` quick phrases) always inserts directly into Paseo's native composer as a compact single-line ellipsized quote (`> src/retry.ts:18-24 · export function computeBackoff(…`) with an automatic trailing newline so consecutive quotes stack 1 per line and the cursor immediately lands on a fresh line for your reply (full Markdown insertion remains toggleable in Settings).
   - **Caret-aware Shadow DOM inline pill overlay (Desktop / Web)**: Quote lines inside Paseo's chat composer render as sleek rounded inline pills with source icons (`FileCode2` / `Terminal` / `Quote`), origin chips, single-line ellipsis, and a one-click `×` remove button — automatically revealing native raw text when your caret or selection moves onto that line, and hiding instantly if a Paseo modal or popover opens above the composer.
   - **Multi-surface extraction**:
     - **Chat messages**: lossless Markdown serialization via Paseo's copy handler, or compact single-line ellipsized preview by default.
     - **Terminal output (`.xterm`)**: auto-detects terminal tab title (`Terminal: name` / `终端：name`) and preserves it inline on the quote bubble (or as a `console` fenced block when full Markdown mode is enabled).
     - **File & Markdown panels**: attaches file path and CodeMirror line numbers (`path:start-end`), with multi-pane target chat resolution and clickable jump-back in sent chat bubbles.
   - **Zero-clutter `1–9` quick follow-up phrases**: triggerable by pressing `1–9` anytime the bar is visible (and no input is focused) without expanding the bar; expandable on demand via the compact lightning icon (`⚡`), or optionally shown inline via Settings.
   - **Multi-host deduplication**: shares one window-wide floating bar across connected hosts and routes every action to the owning host.

2. **Sent Timeline Quote Pills & Opt-In PR-Review Annotation Queue**
   - Sent messages containing quotes render via `QuotedUserMessageCard`: compact single-line quotes appear as sleek rounded single-row pill bubbles with accent bar, clickable `file:line` jump-back links, terminal tags, and copy button, while longer multi-line quotes retain smart collapse/expand.
   - **Note (`A`)** remains opt-in for PR-review style multi-passage notes, managed via a single compact `ComposerPill` popover above the composer (completely hidden when empty) with inline comment editing, source file jump-back, **Merge into composer**, **Clear**, and **Send (`N`)**.

3. **Codex-Style Side Chat Draft & Reuse**
   - Pressing `S` (**Side**) opens a right-hand draft panel in the Explorer without immediately creating an agent.
   - Accumulate multiple quoted selections (`SelectionChip` with hover preview and expandable list), pick provider / model / thinking effort / permission mode, attach images or text files (desktop/web), and adjust the main-conversation context character budget.
   - On send, creates a child agent with trimmed read-only main-thread history (`contextKind: "chat_history"`) and transitions seamlessly into Paseo's native `<AgentChat />`.
   - Supports reusing an active side chat for the same main thread or starting a fresh branch.

4. **Mobile (iOS / Android) Native Quote Drawer**
   - Adds a single compact **Quote** pill above the composer on mobile (and optionally on desktop via Settings or `Alt+Shift+Q`).
   - Supports selecting by paragraph, nested list item, individual sentence, or exact lines of long code blocks (4+ lines), cross-turn selection persistence, searchable turn outline, keyword filter, and unified actions (**Quote / Note / Side / Quick Phrases / Copy / Edit**).

5. **Bilingual Host-Synced Settings (`Settings → Plugins → OmniQuote`)**
   - Automatically follows Paseo's language (`en` and `zh-CN`), synced via host-scoped `defineSettings`.
   - Clean 4-tab layout: **General**, **Quick Phrases**, **Side Chat**, and **Shortcuts**.

## Keyboard Shortcuts (Desktop & Web)

Active only while the floating bar is visible and focus is not inside an editable field:

| Key | Action |
| --- | --- |
| `Q` | Insert a compact truncated inline quote bubble directly into the composer with auto-newline (full Markdown toggleable in Settings) |
| `A` | Open inline review note card and add to annotation queue |
| `S` | Queue selection into right-hand Side Chat draft panel |
| `1`–`9` | Quote selection immediately followed by quick phrase 1–9 |
| `Esc` | Close phrase menu, note card, or floating bar |
| `Alt+Shift+Q` | Open/close the native Quote Drawer (rebindable in Paseo Shortcuts) |

## Installation & Local Development

Requires Paseo `>= 0.20.0` with plugins enabled (`Settings → Plugins → Enable plugins`).

### Install from npm

```bash
paseo plugin add npm:paseo-omni-quote
```

### Install from Git

```bash
paseo plugin add git:olsonwangyj/paseo-omni-quote
```

### Local Development

```bash
git clone git@github.com:olsonwangyj/paseo-omni-quote.git
cd paseo-omni-quote
npm install
npm run typecheck
paseo plugin install /absolute/path/to/paseo-omni-quote
paseo plugin ls
paseo plugin logs omni-quote
```

After editing source files:

```bash
npm run typecheck
paseo plugin reload omni-quote
```

## Architecture & Cross-Platform Isolation

- `shared/` — Pure Zod schemas and runtime-neutral helpers (`settings.ts`, `annotation.ts`, `format.ts`, `quote-draft.ts`, `quote-message.ts`).
- `index.server.ts` — Registers host-synced settings (`omni-quote`) and the attachment source search RPC.
- `index.client.tsx` & `client/` — Pure React Native UI primitives (`View`, `Text`, `Pressable`, `ScrollView`, `TextInput`) styled exclusively with `theme.colors`, `theme.fontSize`, and `layout.compact`.
- `client/web.ts` — The sole module touching browser DOM APIs, guarded by `Platform.OS === "web"`, keeping `tsconfig.json` strictly free of `"DOM"` for crash-free iOS and Android execution.

## Acknowledgements & License

Licensed under the [MIT License](./LICENSE).

OmniQuote builds on ideas and MIT-licensed components from four community Paseo plugins (full notices in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)):

- [keefeere/paseo-quote](https://github.com/keefeere/paseo-quote) (MIT) — multi-surface chat/terminal/file extraction & Shadow DOM selection bar patterns
- [JackLingjie/paseo-quote-codex-style](https://github.com/JackLingjie/paseo-quote-codex-style) (MIT) — Codex-style Side Chat draft panel, provider/model controls, and read-only history handoff
- [NightWatcher314/paseo-reply-quote](https://github.com/NightWatcher314/paseo-reply-quote) (MIT) — desktop shortcut system, Markdown block/sentence/code-line parser, and mobile Quote Drawer
- [wooly99/paseo-plugins (`quote-notes`)](https://github.com/wooly99/paseo-plugins) (MIT) — PR-review multi-annotation queue UX and source file jump-back workflow
