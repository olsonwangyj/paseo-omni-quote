# Changelog

All notable changes to OmniQuote (`omni-quote`) are documented in this file.

## [Unreleased]

## [1.2.3] - 2026-12-31

### Fixed
- **Inline composer quote bubbles on Paseo 0.23+ (`client/web.ts`)**: Extended the Shadow DOM composer bubble overlay to support Paseo 0.23+'s ProseMirror/Tiptap `[data-prompt-editor]` chat composer (measuring `<p>` paragraphs directly, tracking `contenteditable` caret/selection overlap, allowing descendant element hit-testing in occlusion checks, and syncing via `MutationObserver`) while preserving `<textarea>` compatibility.

### Changed
- **Paseo-native composer quote pill styling (`client/web.ts`)**: Replaced hardcoded purple/indigo tints and the thick left accent stripe with Paseo's neutral surface-elevation palette (`surface1` → `surface2`, `1px` hairline neutral border, `6px` radius, `lineHeight - 2px` height, thin `1.75` Lucide icons, and recessed neutral origin badges) so inline quote pills blend natively across all Paseo light and dark themes.

## [1.2.2] - 2026-12-30

### Fixed
- **iOS & Android (React Native Hermes) startup crash**: Replaced the ES2018 negative-lookbehind regex `(?<!...)` in `client/blocks.ts` (`splitSentences`) with a lookbehind-free implementation. Hermes rejects lookbehind assertions at bundle parse time (`SyntaxError`), which previously prevented the entire `omni-quote` client bundle from loading on native iOS and Android devices.
- **Release audit (`scripts/check-release.mjs`)**: Added an automated Hermes regex lookbehind check across `index.client.tsx`, `client/`, and `shared/`.

## [1.2.1] - 2026-12-30

### Fixed
- **Mobile & compact web quoting**: Always show the compact **Quote** pill above the composer in compact web/mobile viewports (`layout.compact`) in addition to native iOS/Android, add debounced touch `selectionchange` support for mobile web selection handles, and use `Platform.select({ ios: "Menlo", default: "monospace" })` in `OmniQuoteSheet`.
- **Broader mobile app compatibility**: Lowered `requirements.paseo` in `paseo-plugin.json` from `>=0.22.4` to `>=0.20.0` (matching the actual minimum APIs used) so mobile Paseo apps on `0.20.x`–`0.22.3` load OmniQuote instead of skipping it.

### Changed
- **npm publication readiness**: Added npm package metadata (`homepage`, `keywords`) for direct npm publishing and Paseo registry submission (`paseo-omni-quote`).

## [1.2.0] - 2026-12-27

### Added
- **Antigravity-style inline composer quote bubble overlay (`client/web.ts`)**: Desktop and web chat composer `<textarea>` quote lines (`> ...`) now render via a non-invasive Shadow DOM overlay as sleek rounded inline pills with source icons (`FileCode2`, `Terminal`, `Quote`), origin chips, single-line ellipsis truncation, one-click `×` removal, caret-aware native editing, and modal/popover occlusion guards.
- **Compact single-line truncated quote formatter (`formatCompactQuote`)**: Collapses quoted passages into a guaranteed single-line `> ...` quote truncated by display width (CJK wide = 2, ASCII = 1) with `…` while preserving inline `file:line` and `Terminal: name` origins.
- **Compact timeline quote pills (`QuotedUserMessageCard`)**: Single-line compact quotes in sent messages now render as sleek single-row pill bubbles with clickable `file:line` jump-back links and terminal tags, while longer multi-line quotes retain smart collapse/expand.
- **Settings toggle (`compactQuotePreview`)**: Added a bilingual **Compact quote preview (with …)** toggle in General & Appearance (enabled by default; preserves backward compatibility with saved `quoteInsertMode` settings).
- **Agent & release automation guides (`AGENTS.md`, `CLAUDE.md`)**: Documented cross-platform DOM isolation rules, verification commands, SHA-256 Git release steps, and mandatory `getpaseo/plugins` registry update automation.

### Changed
- **Direct-to-composer quoting with auto-newline**: Clicking **Quote (`Q`)**, triggering `1–9` quick phrases, or quoting from the Mobile Quote Drawer always inserts directly into Paseo's native composer with a trailing newline (`appendQuoteToPrompt`) so consecutive quotes stack 1 per line and the cursor lands on a fresh line.
- **Opt-in PR-review annotation queue**: Removed the `QuoteDraftTray` footer panel (`addChatFooterItem`); **Note (`A`)** remains cleanly available via the compact `ComposerPill` popover (hidden when empty).
- **Updated desktop showcase screenshots (`preview-desktop-en.png`, `preview-desktop-zh-CN.png`)**: Refreshed both localized `2560×1600` desktop previews to highlight compact single-row timeline quote pills and Antigravity-style inline composer quote bubbles inside Paseo's native composer.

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
