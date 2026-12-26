OmniQuote combines selection quoting, a PR-review style annotation queue, Codex-style side chats, and a native mobile quote drawer into a single Paseo plugin. It runs on desktop, in the browser, and on iOS and Android.

## How it works

### Desktop and web selection bar

Select text in an agent chat, an xterm terminal, or a file or Markdown panel. A single-row floating bar matching Paseo's active light or dark theme appears above or below the selection with four core actions:

- **Quote** (`Q`): adds the selection as a dedicated Quote Bubble with a direct description field below the chat so multiple quotes stay cleanly paired instead of piling up above the composer (preserving fenced code blocks with language tags, inline code backticks, and indentation). Inline Markdown insertion can be selected in Settings.
- **Note** (`A`): opens a compact note card at the selection so you can write a review comment and add the `[quote + description]` pair to the same chat draft tray.
- **Side** (`S`): opens a right-hand Side Chat draft panel in the Explorer and queues the selection without creating a child agent yet.
- **Copy**: copies the selected Markdown or terminal output to the clipboard.

Quick follow-up phrases (`1`–`9`) stay hidden from the main bar by default to keep the toolbar compact. Press `1`–`9` while the bar is open to quote with that phrase immediately, or click the lightning icon to open the phrase popover. An optional setting displays phrases inline on the bar.

When selecting from a terminal, OmniQuote detects the terminal tab name and wraps the output in a `console` fenced code block. When selecting from a file panel, it attaches the file path, inferred language tag, and line range when line numbers are visible. In split layouts, selections from terminals or files target the active or most recently used agent chat, indicated by a compact target label on the bar.

### Paired quote cards & PR-review queue

Queued quotes and review notes appear in a vertical card tray at the bottom of the chat (`addChatFooterItem`) where each Quote Bubble sits directly above its own description input. When nothing is queued, the tray and summary pill are completely hidden. Clicking **Send** (or pressing `⌘/Ctrl + Enter` on desktop and web) sends all paired quotes and descriptions (along with any extra text in the composer) as structured Markdown that renders as paired Quote Cards in the chat timeline; **Into composer** moves the formatted draft into the main input box. A single synced count pill also appears above the composer so you can edit descriptions, jump back to source files and line numbers, merge into the composer, or send even while scrolled up in a long conversation.

### Codex-style side chat

Triggering **Side** opens a draft panel where you can collect multiple quoted passages, choose a provider, model, thinking level, permission mode, file or image attachments (on desktop and web), and a context character budget. A child agent is created only when you send, carrying trimmed recent main-thread history as a read-only reference attachment, and the panel switches to Paseo's native `AgentChat` view. If the current main thread already has an active side chat, you can continue it or start a new one.

### Mobile quote drawer (iOS and Android)

Mobile operating systems do not let plugins extend the system text selection menu. On iOS and Android, OmniQuote adds one compact **Quote** pill above the composer. Tapping it opens a native React Native drawer where you can pick paragraphs, nested list items, individual sentences, or specific lines of long code blocks (4+ lines), browse earlier turns while preserving selections across turns, filter blocks by keyword, and quote, queue a note, open a side chat, or apply a quick phrase.

## Setup and requirements

Requires Paseo 0.22.4 or later. No external tools, accounts, or API tokens are required.

Configure the plugin under **Settings → Plugins → OmniQuote**, organized into four tabs synced across devices connected to the same host:

- **General**: enable or disable the floating selection bar, annotation queue, side chat, terminal and file sources, inline phrase bar, and optional desktop quote drawer entry (`Alt+Shift+Q` is also bound in Paseo's keybindings).
- **Quick Phrases**: add, edit, reorder, or remove up to 9 follow-up phrases mapped to keys `1`–`9`.
- **Side Chat**: toggle active side chat reuse, read-only safety instructions, and the main-thread context character budget (20,000 / 60,000 / 100,000 characters).
- **Shortcuts**: enable or disable floating-bar shortcuts, customize single-letter keys (`Q`, `A`, `S`, and optional Copy), and toggle `1`–`9` numeric phrase shortcuts.

The interface supports English and Simplified Chinese and follows Paseo's language setting. For local development instructions, see the repository README.

## Data, permissions, and limitations

- **Data flow**: OmniQuote reads agent timelines, provider catalogs, and workspace layouts through the Paseo app's connection to your host. Plugin settings are stored as host-scoped plugin settings on that daemon. Quoted excerpts, review notes, and side-chat context history stay inside Paseo until you send a message or start a side chat, at which point they are sent to the selected agent provider like any normal prompt. Copy writes to the local system clipboard. OmniQuote makes no third-party network requests and runs no shell commands.
- **Desktop DOM dependency**: the desktop and web floating selection bar observes DOM elements in Paseo's webview (`agent-chat-scroll`, `workspace-file-pane`, `.xterm`, and CodeMirror line gutters) strictly inside `client/web.ts`. If a future Paseo release changes these selectors, selection detection or file line-number extraction may degrade gracefully until updated, while the native quote drawer and annotation queue continue to work through Paseo's public plugin APIs.
- **Mobile file attachments**: attaching local files or images inside the Side Chat draft panel is available on desktop and web only.
