# Changelog

All notable changes to OmniQuote (`omni-quote`) are documented in this file.

## [1.1.0] - 2026-12-26

### Added
- **Native Quote Card timeline renderer (`QuotedUserMessageCard`)**: Quoted user messages render as one cohesive right-aligned bubble with recessed inset Quote Cards (accent bar, inline Markdown, clickable `file:line` jump-back links, terminal/code headers, and smart collapse) followed by each reply.
- **Paired Quote-Bubble + Description Tray (`addChatFooterItem`)**: Quoting 1 or more passages via **Quote (`Q`)**, **Note (`A`)**, or the mobile Quote Drawer stacks each passage as a Quote Bubble paired with a direct description input right beneath it at the bottom of the chat (hidden when empty), with `⌘/Ctrl + Enter` quick send, **Into composer**, and one-click **Send (`N`)**.
- **Localized EN & zh-CN marketplace screenshots**: Added 6 high-DPI dark-theme showcase previews (desktop quoting & draft tray, Codex-style Side Chat split view, and mobile chat + native Quote Drawer) wired into `paseo-plugin.json` `media` and `translations["zh-CN"].media`, plus localized media validation in `scripts/check-release.mjs`.

### Changed
- **Unified per-agent `QuoteDraftStore`**: Replaced `composer.addAttachment` calls with a per-agent reactive store powering the chat footer tray, synced summary `ComposerPill` popover, floating bar, and mobile Quote Drawer — eliminating overlapping native attachment chips above the composer.

### Fixed
- **Multiple quoted messages per conversation**: Each transformed quoted `user_message` now carries a unique, deterministic plugin timeline id (`messageId` / `clientMessageId` / text hash), preventing Quote Card id collisions.
- **Multi-quote parsing**: Interleaved `quote → reply → quote → reply` messages (with or without `---`), lead text before the first quote, `>text` / indented blockquotes, and `>` lines inside reply code fences are now parsed accurately.
- **GitHub Actions CI on SHA-256 repositories**: Fixed `actions/checkout` compatibility with SHA-256 Git object format in `.github/workflows/ci.yml`.

## [1.0.0] - 2026-12-26

### Added
- **Desktop / Web floating selection bar**: Single-row restrained bar with Quote (`Q`), Note (`A`), Side (`S`), and Copy actions, hidden-by-default `1`–`9` follow-up phrase shortcuts with on-demand lightning popover, Shadow DOM theme adaptation, viewport clamping, and multi-host deduplication.
- **Multi-surface selection extractors**: Chat Markdown serialization (preserving code fences, language tags, inline code, tables, and lists), xterm terminal capture as `console` fenced blocks, and file / Markdown panel capture with inferred language tags and CodeMirror line ranges.
- **PR-review annotation queue**: Built on Paseo's official composer attachment API (`addAttachmentSource` + `composer.addAttachment`), with a zero-clutter count `ComposerPill` (hidden when empty), inline note editing, deletion, source file line jump-back, and one-click merge into composer.
- **Codex-style Side Chat**: Right-hand draft panel (`SideDraftPanel`) for accumulating multiple selections, choosing provider/model/thinking/mode, attaching files or images, configuring main-thread context budget, creating child agents on send with read-only history attachments, transitioning into native `<AgentChat />`, and discovering/reusing active Side Chats across reloads.
- **Mobile Quote Drawer (iOS & Android)**: Single compact `Quote` pill above the composer opening a native React Native drawer supporting paragraph, nested list, sentence, and code-line selection, cross-turn persistence, turn outline, keyword search, and unified Quote / Note / Side / Quick Phrases actions.
- **Bilingual 4-tab Settings (`en` & `zh-CN`)**: Host-synced configuration under General, Quick Phrases, Side Chat, and Shortcuts tabs.
- **Release & compliance tooling**: Automated unit test suite, cross-platform DOM isolation audit, Paseo overview validator check, GitHub Actions CI workflow, and MIT `THIRD_PARTY_NOTICES.md`.
