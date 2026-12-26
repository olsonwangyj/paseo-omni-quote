OmniQuote combines selection quoting, a PR-review style annotation queue, Codex-style side chats, and a native mobile quote drawer into a single Paseo plugin. It runs on desktop, in the browser, and on iOS and Android.

## How it works

### Desktop and web selection bar

Select text in an agent chat, an xterm terminal, or a file or Markdown panel. A single-row floating bar matching Paseo's active light or dark theme appears above or below the selection with four core actions:

- **Quote** (`Q`): inserts a compact single-line ellipsized quote directly into Paseo's native composer with an automatic trailing newline so consecutive quotes stack one per line and the cursor lands on a fresh line for your reply. On desktop and web, quote lines inside the composer appear as sleek rounded inline quote pills with source icons, file/terminal chips, and a one-click `×` remove button; moving the caret onto a quote line reveals the native text for editing. Full multi-line Markdown quoting remains available via the **Compact quote preview (with …)** setting.
- **Note** (`A`): opens a compact note card at the selection so you can write a review comment and add the `[quote + note]` item to the opt-in annotation queue.
- **Side** (`S`): opens a right-hand Side Chat draft panel in the Explorer and queues the selection without creating a child agent yet.
- **Copy**: copies the selected Markdown or terminal output to the clipboard.

Quick follow-up phrases (`1`–`9`) stay hidden from the main bar by default to keep the toolbar compact. Press `1`–`9` while the bar is open to quote with that phrase immediately, or click the lightning icon to open the phrase popover. An optional setting displays phrases inline on the bar.

When selecting from a terminal, OmniQuote detects the terminal tab name and preserves it inline on the quote bubble (or wraps it in a `console` fenced block in full Markdown mode). When selecting from a file panel, it attaches the file path and line range when line numbers are visible. In split layouts, selections from terminals or files target the active or most recently used agent chat, indicated by a compact target label on the bar.

### Inline quote pills & PR-review annotation queue

Sent messages containing quotes render cleanly in the chat timeline: compact single-line quotes appear as sleek rounded pill bubbles with accent bars, clickable file and line jump-back links, terminal tags, and copy buttons, while longer multi-line quotes stay smartly collapsible. When you explicitly queue review comments with **Note** (`A`), a single compact count pill appears above the composer (strictly hidden when empty) so you can edit notes, jump back to source files and line numbers, merge into the composer, or send all notes together.

### Codex-style side chat

Triggering **Side** opens a draft panel where you can collect multiple quoted passages, choose a provider, model, thinking level, permission mode, file or image attachments (on desktop and web), and a context character budget. A child agent is created only when you send, carrying trimmed recent main-thread history as a read-only reference attachment, and the panel switches to Paseo's native `AgentChat` view. If the current main thread already has an active side chat, you can continue it or start a new one.

### Mobile quote drawer (iOS and Android)

Mobile operating systems do not let plugins extend the system text selection menu. On iOS and Android, OmniQuote adds one compact **Quote** pill above the composer. Tapping it opens a native React Native drawer where you can pick paragraphs, nested list items, individual sentences, or specific lines of long code blocks (4+ lines), browse earlier turns while preserving selections across turns, filter blocks by keyword, and quote, queue a note, open a side chat, or apply a quick phrase.

## Setup and requirements

Requires Paseo 0.22.4 or later. No external tools, accounts, or API tokens are required.

Configure the plugin under **Settings → Plugins → OmniQuote**, organized into four tabs synced across devices connected to the same host:

- **General**: enable or disable the floating selection bar, annotation queue, side chat, terminal and file sources, compact ellipsized quote preview, quote cards in timeline, inline phrase bar, and optional desktop quote drawer entry (`Alt+Shift+Q` is also bound in Paseo's keybindings).
- **Quick Phrases**: add, edit, reorder, or remove up to 9 follow-up phrases mapped to keys `1`–`9`.
- **Side Chat**: toggle active side chat reuse, read-only safety instructions, and the main-thread context character budget (20,000 / 60,000 / 100,000 characters).
- **Shortcuts**: enable or disable floating-bar shortcuts, customize single-letter keys (`Q`, `A`, `S`, and optional Copy), and toggle `1`–`9` numeric phrase shortcuts.

The interface supports English and Simplified Chinese and follows Paseo's language setting. For local development instructions, see the repository README.

## Data, permissions, and limitations

- **Data flow**: OmniQuote reads agent timelines, provider catalogs, and workspace layouts through the Paseo app's connection to your host. Plugin settings are stored as host-scoped plugin settings on that daemon. Quoted excerpts, review notes, and side-chat context history stay inside Paseo until you send a message or start a side chat, at which point they are sent to the selected agent provider like any normal prompt. Copy writes to the local system clipboard. OmniQuote makes no third-party network requests and runs no shell commands.
- **Desktop DOM dependency**: the desktop and web floating selection bar observes DOM elements in Paseo's webview (`agent-chat-scroll`, `workspace-file-pane`, `.xterm`, and CodeMirror line gutters) strictly inside `client/web.ts`. If a future Paseo release changes these selectors, selection detection or file line-number extraction may degrade gracefully until updated, while the native quote drawer and annotation queue continue to work through Paseo's public plugin APIs.
- **Mobile file attachments**: attaching local files or images inside the Side Chat draft panel is available on desktop and web only.
