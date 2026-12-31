/**
 * Desktop and Web DOM integration — the ONLY module in OmniQuote permitted to touch browser globals.
 * Every exported function guards on `Platform.OS === "web"` and provides safe native fallbacks.
 *
 * Incorporates design ideas from:
 * - keefeere/paseo-quote (MIT): multi-surface chat/terminal/file extraction, Shadow DOM + light-DOM textarea, target resolution
 * - NightWatcher314/paseo-reply-quote (MIT): single-key shortcuts (Q, 1-9), multi-host registry
 * - JackLingjie/paseo-quote-codex-style (MIT): Codex-style restraint, Side Chat file picker helpers
 * - wooly99/paseo-plugins quote-notes (MIT): inline review note editor and file line-number attribution
 */
import { Platform } from "react-native";
import type { AnnotationOrigin } from "../shared/annotation";
import { formatCompactQuote, formatQuote, formatSideSelection, type QuoteSource } from "../shared/format";
import { parseCompactQuoteLine } from "../shared/quote-message";
import type { WebQuoteMember, WebQuoteRegistry } from "./web-registry";

export const SIDE_CHAT_TESTID_PREFIX = "omni-quote-side-chat-";

// ---------------------------------------------------------------------------
// Host DOM selectors (Paseo 0.22+)

const CHAT_SCROLL = '[data-testid="agent-chat-scroll"]';
const FILE_PANE = '[data-testid="workspace-file-pane"]';
const MARKDOWN_PREVIEW = '[data-testid="markdown-preview-frame"]';
const PANE = '[data-testid^="workspace-pane-"]';
const SELECTED_TAB = '[data-testid^="workspace-tab-"][aria-selected="true"]';
const ACTIVE_AGENT_TAB = '[data-testid^="workspace-tab-agent_"][aria-selected="true"]';
const AGENT_TAB = '[data-testid^="workspace-tab-agent_"]';
const AGENT_TAB_PREFIX = "workspace-tab-agent_";
const FILE_TAB_PREFIX = "workspace-tab-file_";
const TERMINAL_TAB_PREFIX = "workspace-tab-terminal_";
const CODE_BLOCK = '[data-paseo-markdown-tag="pre"]';
const CODE_SPAN = '[data-paseo-markdown-tag="code"]';
const CODE_LANGUAGE_ATTR = "data-paseo-markdown-language";
const CODE_SURFACE = "[data-pmono]";
const TERMINAL = ".xterm";
const PROMPT_EDITOR = "[data-prompt-editor]";

// ---------------------------------------------------------------------------
// Minimal DOM types (so tsconfig.json stays strictly free of "DOM")

interface DomRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface DomEvent {
  readonly type: string;
  readonly target: DomNode | null;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

interface DomPointerEvent extends DomEvent {
  readonly pointerType?: string;
  readonly clientX: number;
  readonly clientY: number;
}

interface DomKeyboardEvent extends DomEvent {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly isComposing: boolean;
}

type DomListener = (event: DomEvent) => void;

interface DomEventTarget {
  addEventListener(type: string, listener: DomListener, capture?: boolean): void;
  removeEventListener(type: string, listener: DomListener, capture?: boolean): void;
  dispatchEvent(event: DomEvent): boolean;
}

interface DomNode extends DomEventTarget {
  readonly nodeType: number;
  readonly parentElement: DomElement | null;
  readonly isConnected: boolean;
}

interface DomStyle {
  setProperty(name: string, value: string, priority?: string): void;
  getPropertyValue(name: string): string;
  readonly color: string;
  readonly backgroundColor: string;
  readonly fontFamily: string;
}

interface DomElement extends DomNode {
  readonly tagName: string;
  readonly style: DomStyle;
  readonly offsetTop: number;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly scrollTop: number;
  readonly scrollLeft: number;
  readonly children?: ArrayLike<DomElement>;
  textContent: string | null;
  innerHTML: string;
  hidden: boolean;
  closest(selector: string): DomElement | null;
  matches(selector: string): boolean;
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild<Child extends DomNode>(child: Child): Child;
  contains(node: DomNode | null): boolean;
  remove(): void;
  getClientRects(): ArrayLike<DomRect>;
  getBoundingClientRect(): DomRect;
  attachShadow(init: { mode: "open" }): DomShadowRoot;
  focus(options?: { preventScroll?: boolean }): void;
}

interface DomButton extends DomElement {
  disabled: boolean;
  title: string;
}

interface DomShadowRoot {
  innerHTML: string;
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
}

interface DomTextArea extends DomElement {
  value: string;
  placeholder: string;
  rows: number;
  readOnly: boolean;
  disabled: boolean;
  slot: string;
  selectionStart: number | null;
  selectionEnd: number | null;
}

interface DomFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface DomFileInput extends DomElement {
  type: string;
  multiple: boolean;
  files: ArrayLike<DomFile> | null;
  click(): void;
}

interface DomRange {
  readonly startContainer: DomNode;
  readonly endContainer: DomNode;
  readonly commonAncestorContainer: DomNode;
  readonly startOffset?: number;
  readonly endOffset?: number;
  readonly collapsed?: boolean;
  getClientRects(): ArrayLike<DomRect>;
  getBoundingClientRect(): DomRect;
}

interface DomSelection {
  readonly isCollapsed: boolean;
  readonly rangeCount: number;
  getRangeAt(index: number): DomRange;
  removeAllRanges(): void;
  toString(): string;
}

interface DomDataTransfer {
  getData(format: string): string;
}

declare const window: DomEventTarget & {
  readonly innerWidth: number;
  readonly innerHeight: number;
  getSelection(): DomSelection | null;
  getComputedStyle(element: DomElement): DomStyle;
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(handle: number): void;
  requestAnimationFrame?(callback: () => void): number;
  cancelAnimationFrame?(handle: number): void;
  btoa(data: string): string;
};

interface DomResizeObserver {
  observe(target: DomElement): void;
  unobserve(target: DomElement): void;
  disconnect(): void;
}

declare const ResizeObserver: (new (callback: () => void) => DomResizeObserver) | undefined;

interface DomMutationObserver {
  observe(
    target: DomNode,
    options?: { childList?: boolean; subtree?: boolean; characterData?: boolean },
  ): void;
  disconnect(): void;
}

declare const MutationObserver: (new (callback: () => void) => DomMutationObserver) | undefined;

declare const document: DomEventTarget & {
  readonly body: DomElement;
  readonly activeElement: DomElement | null;
  elementFromPoint(x: number, y: number): DomElement | null;
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  createElement(tag: "div"): DomElement;
  createElement(tag: "textarea"): DomTextArea;
  createElement(tag: "input"): DomFileInput;
  createElement(tag: "button"): DomButton;
  createElement(tag: "span"): DomElement;
};

declare const DataTransfer: new () => DomDataTransfer;
declare const ClipboardEvent: new (
  type: string,
  init: { bubbles: boolean; cancelable: boolean; clipboardData: DomDataTransfer },
) => DomEvent;
declare const navigator: { readonly userAgent: string };

const ELEMENT_NODE = 1;

// ---------------------------------------------------------------------------
// Public cross-platform helper exports (native no-ops)

export interface DraftFileHandle {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly raw: unknown;
}

export interface SideChatFiles {
  readonly images: { mimeType: string; data: string }[];
  readonly attachments: {
    type: "text";
    mimeType: "text/plain";
    title: string;
    text: string;
  }[];
}

const MAX_FILES = 5;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;

export function validDraftFiles(files: readonly DraftFileHandle[]): boolean {
  if (files.length > MAX_FILES) return false;
  return files.every((file) => {
    const limit = file.type.startsWith("image/") ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;
    return file.size <= limit;
  });
}

export function pickDraftFiles(onPicked: (files: DraftFileHandle[]) => void): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.addEventListener("change", () => {
    const list = input.files ? Array.from(input.files) : [];
    onPicked(list.map((raw) => ({ name: raw.name, type: raw.type, size: raw.size, raw })));
  });
  input.click();
}

export async function readDraftFiles(files: readonly DraftFileHandle[]): Promise<SideChatFiles> {
  if (Platform.OS !== "web" || !files.length) return { images: [], attachments: [] };
  const images: SideChatFiles["images"] = [];
  const attachments: SideChatFiles["attachments"] = [];
  for (const entry of files) {
    const raw = entry.raw as DomFile;
    if (entry.type.startsWith("image/")) {
      const bytes = new Uint8Array(await raw.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      images.push({ mimeType: entry.type, data: window.btoa(binary) });
    } else {
      const text = await raw.text();
      attachments.push({ type: "text", mimeType: "text/plain", title: entry.name, text });
    }
  }
  return { images, attachments };
}

export function listenForMenuDismiss(testId: string, onDismiss: () => void): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined") return () => {};
  const onPointerDown: DomListener = (event) => {
    const target = elementOf(event.target);
    if (target?.closest(`[data-testid="${testId}"]`)) return;
    onDismiss();
  };
  const onKeyDown: DomListener = (event) => {
    if ((event as DomKeyboardEvent).key === "Escape") onDismiss();
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  return () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
  };
}

export function activeAgentIdFromDom(): string | null {
  if (Platform.OS !== "web" || typeof document === "undefined") return null;
  const active = visibleAll(ACTIVE_AGENT_TAB);
  if (active.length === 1) return agentIdOf(active[0]!);
  return null;
}

// ---------------------------------------------------------------------------
// Selection extraction (Chat, Terminal, File & Markdown panel)

type Surface = "chat" | "file" | "markdown" | "terminal";

interface PointerInfo {
  readonly x: number;
  readonly y: number;
  readonly target: DomNode | null;
}

interface Snapshot {
  readonly surface: Surface;
  readonly source: QuoteSource;
  readonly origin: AnnotationOrigin;
  readonly preview: string;
  readonly first: DomRect;
  readonly last: DomRect;
  readonly anchor: DomElement;
  readonly pane: DomElement | null;
  readonly agentId: string | null;
  readonly targetLabel: string | null;
}

const FILENAME_LANGUAGES: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  cmakelists: "cmake",
};
const EXTENSION_LANGUAGES: Record<string, string> = {
  md: "markdown",
  yml: "yaml",
  mjs: "js",
  cjs: "js",
  h: "c",
  hpp: "cpp",
  sh: "bash",
  zsh: "bash",
  ps1: "powershell",
};

function languageForPath(path: string): string | null {
  const base = (path.split(/[\\/]/).pop() ?? "").toLowerCase();
  if (FILENAME_LANGUAGES[base]) return FILENAME_LANGUAGES[base]!;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = base.slice(dot + 1);
  if (!/^[a-z0-9+#-]{1,12}$/.test(ext)) return null;
  return EXTENSION_LANGUAGES[ext] ?? ext;
}

function elementOf(node: DomNode | null): DomElement | null {
  if (!node) return null;
  return node.nodeType === ELEMENT_NODE ? (node as DomElement) : node.parentElement;
}

function isVisible(element: DomElement): boolean {
  return element.isConnected && element.getClientRects().length > 0;
}

function visibleAll(selector: string): DomElement[] {
  return Array.from(document.querySelectorAll(selector)).filter(isVisible);
}

function nearestUnique(from: DomElement, selector: string): DomElement | null {
  for (let node = from.parentElement; node; node = node.parentElement) {
    const matches = Array.from(node.querySelectorAll(selector)).filter(isVisible);
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1 || node.matches(PANE)) return null;
  }
  return null;
}

function agentIdOf(tab: DomElement | null): string | null {
  const testId = tab?.getAttribute("data-testid");
  return testId?.startsWith(AGENT_TAB_PREFIX) ? testId.slice(AGENT_TAB_PREFIX.length) || null : null;
}

function selectedTab(element: DomElement): DomElement | null {
  const pane = element.closest(PANE);
  return pane ? Array.from(pane.querySelectorAll(SELECTED_TAB)).find(isVisible) ?? null : null;
}

function selectedTabId(element: DomElement, prefix: string): string | null {
  const testId = selectedTab(element)?.getAttribute("data-testid");
  return testId?.startsWith(prefix) ? testId.slice(prefix.length) || null : null;
}

function agentAt(element: DomElement | null): string | null {
  if (!element) return null;
  const tab = agentIdOf(element.closest(AGENT_TAB));
  if (tab) return tab;
  const pane = element.closest(PANE);
  const active = pane ? Array.from(pane.querySelectorAll(ACTIVE_AGENT_TAB)).find(isVisible) : null;
  return agentIdOf(active ?? null);
}

/** Resolves the target agent for a terminal or file selection. */
function resolveExternalTarget(remembered: string | null): { agentId: string; label: string | null } | null {
  const onScreen = visibleAll(ACTIVE_AGENT_TAB)
    .map(agentIdOf)
    .filter((id): id is string => id !== null);
  const unique = [...new Set(onScreen)];
  let agentId: string | null = null;
  if (unique.length === 1) agentId = unique[0]!;
  else if (remembered && (unique.length === 0 || unique.includes(remembered))) agentId = remembered;
  if (!agentId) return null;
  const tab = visibleAll(AGENT_TAB).find((candidate) => agentIdOf(candidate) === agentId);
  if (!tab) return null;
  return { agentId, label: tab.textContent?.replace(/\s+/g, " ").trim() || null };
}

/** Triggers Paseo's built-in copy serializer without touching the system clipboard. */
function hostMarkdown(target: DomElement): string | null {
  if (typeof ClipboardEvent === "undefined" || typeof DataTransfer === "undefined") return null;
  try {
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData });
    target.dispatchEvent(event);
    if (!event.defaultPrevented) return null;
    const text = clipboardData.getData("text/plain");
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

/**
 * Pure-DOM CodeMirror 6 line-number extraction (zero host internal imports):
 * aligns the bounding rects of the start/end `.cm-line` elements with `.cm-lineNumbers .cm-gutterElement`.
 */
function readCodeMirrorLineRange(range: DomRange, filePane: DomElement): { lineStart: number; lineEnd: number } | null {
  const startLineEl = elementOf(range.startContainer)?.closest(".cm-line");
  const endLineEl = elementOf(range.endContainer)?.closest(".cm-line");
  if (!startLineEl || !endLineEl) return null;

  const gutters = Array.from(filePane.querySelectorAll(".cm-lineNumbers .cm-gutterElement"))
    .map((el) => {
      const n = Number.parseInt((el.textContent ?? "").trim(), 10);
      if (!Number.isFinite(n) || n <= 0) return null;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) return null;
      return { n, top: rect.top, bottom: rect.bottom, mid: (rect.top + rect.bottom) / 2 };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (gutters.length === 0) return null;

  const lineNumberFor = (el: DomElement): number | null => {
    const rect = el.getBoundingClientRect();
    const mid = (rect.top + rect.bottom) / 2;
    let best: { n: number; dist: number } | null = null;
    for (const gutter of gutters) {
      const dist = Math.abs(gutter.mid - mid);
      if (!best || dist < best.dist) best = { n: gutter.n, dist };
    }
    return best && best.dist <= Math.max(24, rect.height) ? best.n : null;
  };

  const lineStart = lineNumberFor(startLineEl);
  const lineEnd = lineNumberFor(endLineEl);
  if (!lineStart || !lineEnd) return null;
  return { lineStart: Math.min(lineStart, lineEnd), lineEnd: Math.max(lineStart, lineEnd) };
}

function readDomSnapshot(
  ignore: DomElement,
  remembered: string | null,
  allowFile: boolean,
): Snapshot | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const preview = selection.toString().trim();
  if (!preview) return null;

  const range = selection.getRangeAt(0);
  const start = elementOf(range.startContainer);
  const end = elementOf(range.endContainer);
  if (!start || !end || ignore.contains(start) || ignore.contains(end)) return null;

  const chatRoot = start.closest(CHAT_SCROLL);
  const fileRoot = !chatRoot && allowFile ? start.closest(FILE_PANE) : null;
  if (chatRoot && end.closest(CHAT_SCROLL) !== chatRoot) return null;
  if (fileRoot && (end.closest(FILE_PANE) !== fileRoot || start.closest("textarea, input, [data-prompt-editor]"))) return null;
  if (!chatRoot && !fileRoot) return null;

  const rects = range.getClientRects();
  const bounds = range.getBoundingClientRect();
  const first = rects.length > 0 ? rects[0]! : bounds;
  const last = rects.length > 0 ? rects[rects.length - 1]! : bounds;
  if (first.width === 0 && first.height === 0) return null;

  const common = elementOf(range.commonAncestorContainer);
  const block = common?.closest(CODE_BLOCK) ?? null;
  const inCode = Boolean(block || common?.closest(CODE_SPAN) || common?.closest(CODE_SURFACE));
  const rawText = hostMarkdown(start) ?? selection.toString();

  if (chatRoot) {
    const sideContainer = chatRoot.closest(`[data-testid^="${SIDE_CHAT_TESTID_PREFIX}"]`);
    const sideTestId = sideContainer?.getAttribute("data-testid") ?? null;
    const sideAgentId = sideTestId?.startsWith(SIDE_CHAT_TESTID_PREFIX)
      ? sideTestId.slice(SIDE_CHAT_TESTID_PREFIX.length) || null
      : null;
    const agentId = sideAgentId ?? agentIdOf(nearestUnique(chatRoot, ACTIVE_AGENT_TAB));
    return {
      surface: "chat",
      source: {
        text: rawText,
        code: inCode ? { language: block?.getAttribute(CODE_LANGUAGE_ATTR) ?? null } : null,
      },
      origin: { kind: "chat", ...(agentId ? { agentId } : {}) },
      preview,
      first,
      last,
      anchor: start,
      pane: chatRoot.closest(PANE),
      agentId,
      targetLabel: null,
    };
  }

  // File or Markdown preview pane
  const path = selectedTabId(start, FILE_TAB_PREFIX);
  const isMarkdownPreview = Boolean(start.closest(MARKDOWN_PREVIEW));
  const target = resolveExternalTarget(remembered);

  if (isMarkdownPreview) {
    const caption = path ? `${path} · Markdown` : null;
    return {
      surface: "markdown",
      source: {
        text: rawText,
        code: inCode ? { language: block?.getAttribute(CODE_LANGUAGE_ATTR) ?? null } : null,
        caption,
      },
      origin: path ? { kind: "markdown", path } : { kind: "chat" },
      preview,
      first,
      last,
      anchor: start,
      pane: fileRoot!.closest(PANE),
      agentId: target?.agentId ?? null,
      targetLabel: target?.label ?? null,
    };
  }

  const language = path ? languageForPath(path) : null;
  const lineRange = readCodeMirrorLineRange(range, fileRoot!);
  const lineSuffix = lineRange
    ? lineRange.lineStart === lineRange.lineEnd
      ? `:${lineRange.lineStart}`
      : `:${lineRange.lineStart}-${lineRange.lineEnd}`
    : "";
  const caption = path ? `${path}${lineSuffix}` : null;

  return {
    surface: "file",
    source: {
      text: rawText,
      code: { language },
      caption,
    },
    origin: path
      ? {
          kind: "file",
          path,
          ...(lineRange ? { lineStart: lineRange.lineStart, lineEnd: lineRange.lineEnd } : {}),
          language,
        }
      : { kind: "chat" },
    preview,
    first,
    last,
    anchor: start,
    pane: fileRoot!.closest(PANE),
    agentId: target?.agentId ?? null,
    targetLabel: target?.label ?? null,
  };
}

function readTerminalSnapshot(
  pointer: PointerInfo,
  remembered: string | null,
  t: (key: string, params?: Record<string, string | number>) => string,
): Snapshot | null {
  const terminal = elementOf(pointer.target)?.closest(TERMINAL) ?? null;
  if (!terminal) return null;
  const text = hostMarkdown(terminal);
  const preview = text?.trim();
  if (!text || !preview) return null;

  const at: DomRect = {
    left: pointer.x,
    right: pointer.x,
    top: pointer.y - 9,
    bottom: pointer.y + 9,
    width: 0,
    height: 18,
  };
  const tab = selectedTabId(terminal, TERMINAL_TAB_PREFIX) ? selectedTab(terminal) : null;
  const name = tab?.textContent?.replace(/\s+/g, " ").trim() || null;
  const caption = name ? t("bar.terminalCaption", { name }) : t("bar.terminalCaptionUnnamed");
  const target = resolveExternalTarget(remembered);

  return {
    surface: "terminal",
    source: {
      text,
      code: { language: "console" },
      caption,
    },
    origin: { kind: "terminal", name },
    preview,
    first: at,
    last: at,
    anchor: terminal,
    pane: terminal.closest(PANE),
    agentId: target?.agentId ?? null,
    targetLabel: target?.label ?? null,
  };
}

// ---------------------------------------------------------------------------
// Adaptive Paseo palette read from the active surface

type Rgba = [number, number, number, number];

function parseColor(value: string): Rgba | null {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}

function css([r, g, b]: Rgba, alpha = 1): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;
}

function mix(a: Rgba, b: Rgba, amount: number): Rgba {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
    1,
  ];
}

function luminance([r, g, b]: Rgba): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function applyPalette(host: DomElement, anchor: DomElement): void {
  const style = window.getComputedStyle(anchor);
  let foreground = parseColor(style.color) ?? [224, 224, 228, 1];
  let background: Rgba | null = null;
  for (let node: DomElement | null = anchor; node && !background; node = node.parentElement) {
    const color = parseColor(window.getComputedStyle(node).backgroundColor);
    if (color && color[3] > 0.95) background = color;
  }
  background ??= luminance(foreground) > 0.5 ? [24, 24, 27, 1] : [250, 250, 250, 1];
  const dark = luminance(background) < 0.5;
  if (Math.abs(luminance(foreground) - luminance(background)) < 0.38) {
    foreground = dark ? [232, 232, 236, 1] : [24, 24, 27, 1];
  }
  const surface = mix(background, foreground, dark ? 0.075 : 0.02);

  const tokens: Array<[string, string]> = [
    ["--oq-fg", css(foreground)],
    ["--oq-muted", css(foreground, 0.62)],
    ["--oq-faint", css(foreground, 0.42)],
    ["--oq-key-bg", css(foreground, dark ? 0.09 : 0.06)],
    ["--oq-border", css(foreground, dark ? 0.16 : 0.13)],
    ["--oq-hover", css(foreground, dark ? 0.11 : 0.07)],
    ["--oq-bg", css(surface)],
    ["--oq-field", css(background)],
    ["--oq-primary-fg", css(background)],
    ["--oq-danger", dark ? "#f87171" : "#dc2626"],
    ["--oq-shadow", dark ? "0 10px 28px rgba(0, 0, 0, 0.48), 0 1px 4px rgba(0, 0, 0, 0.32)" : "0 10px 28px rgba(0, 0, 0, 0.13), 0 1px 3px rgba(0, 0, 0, 0.08)"],
    ["--oq-font", style.fontFamily || "system-ui, -apple-system, sans-serif"],
  ];
  for (const [name, value] of tokens) host.style.setProperty(name, value);
}

// ---------------------------------------------------------------------------
// Icons & restrained Shadow DOM styles

const SVG_ICON = {
  quote:
    '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
  note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/>',
  side: '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  fileCode:
    '<path d="M10 12.5 8 15l2 2.5"/><path d="m14 12.5 2 2.5-2 2.5"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
} as const;

function iconSvg(path: string, size = 13.5, strokeWidth = 2): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

const BAR_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.wrap {
  position: relative;
  font-family: var(--oq-font);
  font-size: 12.5px;
  line-height: 18px;
  color: var(--oq-fg);
  user-select: none;
  -webkit-user-select: none;
}
.panel {
  background: var(--oq-bg);
  border: 1px solid var(--oq-border);
  border-radius: 10px;
  box-shadow: var(--oq-shadow);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}
.bar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  white-space: nowrap;
}
.bar.inline-wrap {
  flex-wrap: wrap;
  max-width: min(560px, calc(100vw - 16px));
}
.btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
  margin: 0;
  padding: 4px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 100ms ease;
}
.btn:hover:not(:disabled) { background: var(--oq-hover); }
.btn:disabled { opacity: 0.38; cursor: default; }
.btn.icon-only { padding: 4px 6px; }
.btn.active { background: var(--oq-hover); }
.key {
  font-size: 10px;
  line-height: 14px;
  font-weight: 600;
  color: var(--oq-faint);
  background: var(--oq-key-bg);
  border-radius: 4px;
  padding: 0 4px;
  min-width: 15px;
  text-align: center;
}
.divider {
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: var(--oq-border);
  flex: 0 0 auto;
}
.target {
  max-width: 112px;
  padding: 0 5px 0 3px;
  color: var(--oq-faint);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.inline-phrases {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
}
.phrases-menu {
  margin-top: 5px;
  background: var(--oq-bg);
  border: 1px solid var(--oq-border);
  border-radius: 10px;
  box-shadow: var(--oq-shadow);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 200px;
  max-width: min(320px, calc(100vw - 16px));
}
.phrase-row {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 5px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--oq-fg);
  font: inherit;
  cursor: pointer;
}
.phrase-row:hover { background: var(--oq-hover); }
.phrase-label {
  font-weight: 500;
  white-space: nowrap;
  flex: 0 0 auto;
}
.phrase-preview {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--oq-muted);
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  width: min(400px, calc(100vw - 16px));
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-weight: 600;
  font-size: 13px;
}
.card-origin {
  color: var(--oq-faint);
  font-size: 11px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 210px;
}
.excerpt {
  padding-left: 9px;
  border-left: 2px solid var(--oq-border);
  color: var(--oq-muted);
  font-size: 12px;
  line-height: 17px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 40px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.excerpt.expanded {
  display: block;
  max-height: 140px;
  overflow: auto;
}
.toggle-excerpt {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--oq-faint);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  margin-top: -4px;
}
.toggle-excerpt:hover { color: var(--oq-fg); }
.field-box {
  border: 1px solid var(--oq-border);
  border-radius: 8px;
  background: var(--oq-field);
}
.field-box:focus-within { border-color: var(--oq-muted); }
.card-footer {
  display: flex;
  align-items: center;
  gap: 6px;
}
.hint {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--oq-faint);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.primary {
  background: var(--oq-fg);
  color: var(--oq-primary-fg);
}
.primary:hover:not(:disabled) {
  background: var(--oq-fg);
  opacity: 0.88;
}
`;

const TOAST_CSS = `
:host { all: initial; }
.toast {
  box-sizing: border-box;
  max-width: min(360px, calc(100vw - 32px));
  padding: 7px 12px;
  font-family: var(--oq-font);
  font-size: 12.5px;
  line-height: 18px;
  color: var(--oq-fg);
  background: var(--oq-bg);
  border: 1px solid var(--oq-border);
  border-radius: 9px;
  box-shadow: var(--oq-shadow);
  overflow-wrap: anywhere;
}
.toast[data-kind="error"] { color: var(--oq-danger); }
`;

const COMPOSER_OVERLAY_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
.clip {
  position: fixed;
  overflow: hidden;
  pointer-events: none;
}
.band {
  position: absolute;
  display: flex;
  align-items: center;
  pointer-events: none;
  background: var(--oq-mask-bg);
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: var(--oq-pill-h);
  min-height: 18px;
  padding: 0 3px 0 6px;
  border-radius: 6px;
  background: var(--oq-pill-bg);
  border: 1px solid var(--oq-pill-border);
  font-family: var(--oq-font);
  font-size: var(--oq-pill-fs);
  line-height: 1;
  color: var(--oq-muted);
  overflow: hidden;
  pointer-events: none;
}
.pill-icon {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  color: var(--oq-icon);
}
.pill-chip {
  flex: 0 1 auto;
  display: inline-flex;
  align-items: center;
  max-width: 46%;
  height: calc(var(--oq-pill-h) - 6px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--oq-chip-bg);
  color: var(--oq-chip-fg);
  font-weight: 500;
  font-size: var(--oq-chip-fs);
}
.pill-chip.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
}
.pill-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--oq-muted);
}
.pill-text.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
  font-size: var(--oq-code-fs);
}
.pill-close {
  pointer-events: auto;
  flex: 0 0 auto;
  appearance: none;
  border: 0;
  margin: 0 0 0 1px;
  padding: 0;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--oq-close);
  cursor: pointer;
  transition: background 90ms ease, color 90ms ease;
}
.pill-close:hover {
  background: var(--oq-close-hover-bg);
  color: var(--oq-close-hover);
}
`;

const QUOTE_LINE_RE = /^>\s+\S/;
const HAS_QUOTE_LINE_RE = /^>\s+\S/m;
const MIRROR_COPIED_PROPS = [
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "tab-size",
  "text-indent",
  "text-transform",
  "direction",
  "word-break",
  "overflow-wrap",
] as const;

function sampleOpaqueBackground(anchor: DomElement): Rgba {
  for (let node: DomElement | null = anchor; node; node = node.parentElement) {
    const color = parseColor(window.getComputedStyle(node).backgroundColor);
    if (color && color[3] > 0.95) return color;
  }
  const fg = parseColor(window.getComputedStyle(anchor).color) ?? [224, 224, 228, 1];
  return luminance(fg) > 0.5 ? [24, 24, 27, 1] : [250, 250, 250, 1];
}

function hasNearbyChatScroll(element: DomElement): boolean {
  let node: DomElement | null = element.parentElement;
  for (let depth = 0; depth < 8 && node; depth += 1) {
    if (node.querySelector(CHAT_SCROLL)) return true;
    node = node.parentElement;
  }
  return false;
}

function isPromptEditorElement(el: DomElement): boolean {
  return el.matches(PROMPT_EDITOR);
}

function isChatComposerElement(el: DomElement): boolean {
  if (el.getAttribute("data-omni-quote-note-input") !== null) return false;
  if (el.tagName?.toUpperCase() === "TEXTAREA") {
    const ta = el as DomTextArea;
    if (ta.disabled || ta.readOnly) return false;
  } else {
    if (el.getAttribute("aria-readonly") === "true") return false;
    if (el.getAttribute("contenteditable") === "false") return false;
  }
  if (!isVisible(el)) return false;
  if (el.closest(FILE_PANE) || el.closest(TERMINAL)) return false;
  if (isPromptEditorElement(el)) return true;
  if (el.closest(`[data-testid^="${SIDE_CHAT_TESTID_PREFIX}"]`)) return true;
  if (el.closest(PANE)) return true;
  return hasNearbyChatScroll(el);
}

function promptEditorParagraphs(editor: DomElement): DomElement[] {
  if (editor.children) {
    const direct = Array.from(editor.children).filter(
      (child) => child.tagName?.toUpperCase() === "P",
    );
    if (direct.length > 0) return direct;
  }
  return Array.from(editor.querySelectorAll("p")).filter(
    (child) => child.parentElement === editor,
  );
}

function activeParagraphRange(
  editor: DomElement,
  paragraphs: readonly DomElement[],
): { start: number; end: number } | null {
  const active = document.activeElement;
  if (!active || (active !== editor && !editor.contains(active))) return null;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (range.startContainer !== editor && !editor.contains(range.startContainer)) return null;

  const isCollapsed = range.collapsed ?? sel.isCollapsed;
  const findIdx = (node: DomNode, offset: number | undefined, isEnd: boolean): number => {
    if (node === editor) {
      const idx = offset ?? 0;
      if (isCollapsed) return Math.max(0, Math.min(idx, paragraphs.length - 1));
      if (isEnd) return idx <= 0 ? -1 : Math.min(idx - 1, paragraphs.length - 1);
      return Math.min(idx, paragraphs.length - 1);
    }
    for (let i = 0; i < paragraphs.length; i += 1) {
      const p = paragraphs[i]!;
      if (p === node || p.contains(node)) return i;
    }
    return -1;
  };

  const start = findIdx(range.startContainer, range.startOffset, false);
  const end = findIdx(range.endContainer, range.endOffset, true);
  if (start < 0 && end < 0) return null;
  const lo = start < 0 ? end : end < 0 ? start : Math.min(start, end);
  const hi = start < 0 ? end : end < 0 ? start : Math.max(start, end);
  return { start: lo, end: hi };
}

function agentIdForComposer(el: DomElement): string | null {
  const sideContainer = el.closest(`[data-testid^="${SIDE_CHAT_TESTID_PREFIX}"]`);
  const sideTestId = sideContainer?.getAttribute("data-testid") ?? null;
  if (sideTestId?.startsWith(SIDE_CHAT_TESTID_PREFIX)) {
    const id = sideTestId.slice(SIDE_CHAT_TESTID_PREFIX.length);
    if (id) return id;
  }
  return agentIdOf(nearestUnique(el, ACTIVE_AGENT_TAB)) ?? agentAt(el);
}

interface ComposerOverlayHandle {
  scheduleSync(followUpMs?: number): void;
  destroy(): void;
}

function buildQuoteBandHtml(params: {
  line: string;
  pillId: string;
  left: number;
  top: number;
  width: number;
  height: number;
  removeLabel: string;
}): string {
  const content = params.line.replace(/^>\s+/, "");
  const compact = parseCompactQuoteLine(content);
  let iconPath: string = SVG_ICON.quote;
  let chipHtml = "";
  let bodyText = content;
  let monoBody = false;

  if (compact?.sourceKind === "file") {
    iconPath = SVG_ICON.fileCode;
    chipHtml = `<span class="pill-chip mono">${escapeHtml(compact.caption)}</span>`;
    bodyText = compact.body;
    monoBody = !compact.isMarkdown;
  } else if (compact?.sourceKind === "terminal") {
    iconPath = SVG_ICON.terminal;
    chipHtml = `<span class="pill-chip">${escapeHtml(compact.caption)}</span>`;
    bodyText = compact.body;
    monoBody = true;
  }

  return (
    `<div class="band" style="left:${params.left}px;top:${params.top}px;width:${params.width}px;height:${params.height}px;">` +
    `<div class="pill">` +
    `<span class="pill-icon">${iconSvg(iconPath, 11.5, 1.75)}</span>` +
    chipHtml +
    `<span class="pill-text${monoBody ? " mono" : ""}">${escapeHtml(bodyText)}</span>` +
    `<button type="button" class="pill-close" data-pill-id="${params.pillId}" aria-label="${escapeHtml(params.removeLabel)}" title="${escapeHtml(params.removeLabel)}">${iconSvg(SVG_ICON.close, 10.5, 1.75)}</button>` +
    `</div>` +
    `</div>`
  );
}

/**
 * Antigravity-style Shadow DOM overlay that decorates quote lines (`> ...`) inside visible
 * Paseo chat composers (both Paseo 0.23+ ProseMirror `[data-prompt-editor]` surfaces and
 * legacy `<textarea>` composers) as compact rounded pills without mutating or reparenting
 * Paseo's React-managed DOM.
 */
function installComposerBubbleOverlay(registry: WebQuoteRegistry): ComposerOverlayHandle {
  const overlayHost = document.createElement("div");
  overlayHost.setAttribute("data-omni-quote-composer-overlay", "");
  for (const [prop, val] of [
    ["position", "fixed"],
    ["inset", "0"],
    ["pointer-events", "none"],
    ["z-index", "2147482000"],
    ["margin", "0"],
    ["padding", "0"],
  ] as const) {
    overlayHost.style.setProperty(prop, val, "important");
  }
  const overlayShadow = overlayHost.attachShadow({ mode: "open" });
  overlayShadow.innerHTML = `<style>${COMPOSER_OVERLAY_CSS}</style><div class="layer"></div>`;
  const layerEl = overlayShadow.querySelector(".layer")!;
  document.body.appendChild(overlayHost);

  // Shared offscreen mirror div for pixel-exact logical line geometry measurement in <textarea>.
  const mirror = document.createElement("div");
  mirror.setAttribute("data-omni-quote-mirror", "");
  mirror.setAttribute("aria-hidden", "true");
  for (const [prop, val] of [
    ["position", "fixed"],
    ["left", "-99999px"],
    ["top", "0"],
    ["visibility", "hidden"],
    ["pointer-events", "none"],
    ["overflow", "hidden"],
    ["box-sizing", "border-box"],
    ["border", "0"],
    ["margin", "0"],
    ["white-space", "pre-wrap"],
    ["z-index", "-1"],
  ] as const) {
    mirror.style.setProperty(prop, val, "important");
  }
  document.body.appendChild(mirror);

  const pillTargets = new Map<string, { element: DomElement; lineIndex: number }>();
  const observedComposers = new Set<DomElement>();
  const observedPromptEditors = new Set<DomElement>();
  let rafHandle = 0;
  let rafUsesTimeout = false;
  let followUpTimer = 0;
  let destroyed = false;

  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          scheduleSync();
        })
      : null;

  const mutationObserver =
    typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => {
          scheduleSync();
        })
      : null;

  const isPointUnoccluded = (target: DomElement, x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    if (!hit) return false;
    return (
      hit === target ||
      target.contains(hit) ||
      hit === overlayHost ||
      overlayHost.contains(hit)
    );
  };

  const renderOverlay = () => {
    rafHandle = 0;
    if (destroyed) return;

    pillTargets.clear();
    const candidates = Array.from(
      document.querySelectorAll(`textarea, ${PROMPT_EDITOR}`),
    ) as DomElement[];
    const nextObserved = new Set<DomElement>();
    const nextPromptEditors = new Set<DomElement>();
    const clipHtmlParts: string[] = [];
    let nextPillId = 1;
    const removeLabel = registry.anyMember()?.t("draftTray.removeQuote") ?? "Remove quote";

    for (const el of candidates) {
      const promptEditor = isPromptEditorElement(el);
      if (!isChatComposerElement(el)) continue;
      if (promptEditor) nextPromptEditors.add(el);

      let paragraphs: DomElement[] | null = null;
      let lines: string[] = [];
      if (promptEditor) {
        paragraphs = promptEditorParagraphs(el);
        if (paragraphs.length === 0) continue;
        lines = paragraphs.map((p) => p.textContent ?? "");
        if (!lines.some((line) => QUOTE_LINE_RE.test(line))) continue;
      } else {
        const rawValue = (el as DomTextArea).value;
        if (!rawValue || !HAS_QUOTE_LINE_RE.test(rawValue)) continue;
        lines = rawValue.replace(/\r\n?/g, "\n").split("\n");
      }

      const rect = el.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 16) continue;
      if (
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight ||
        rect.right <= 0 ||
        rect.left >= window.innerWidth
      ) {
        continue;
      }

      nextObserved.add(el);

      const cs = window.getComputedStyle(el);
      const borderTop = Number.parseFloat(cs.getPropertyValue("border-top-width")) || 0;
      const borderLeft = Number.parseFloat(cs.getPropertyValue("border-left-width")) || 0;
      const padLeft = Number.parseFloat(cs.getPropertyValue("padding-left")) || 0;
      const padRight = Number.parseFloat(cs.getPropertyValue("padding-right")) || 0;
      const clipLeft = rect.left + borderLeft;
      const clipTop = rect.top + borderTop;
      const clipLeftPx = Math.round(clipLeft);
      const clipTopPx = Math.round(clipTop);
      const clipWidth = el.clientWidth;
      const clipHeight = el.clientHeight;
      if (clipWidth < 30 || clipHeight < 14) continue;

      const visLeft = Math.max(0, clipLeft);
      const visRight = Math.min(window.innerWidth, clipLeft + clipWidth);
      const visTop = Math.max(0, clipTop);
      const visBottom = Math.min(window.innerHeight, clipTop + clipHeight);
      if (visRight - visLeft < 24 || visBottom - visTop < 12) continue;

      // Modal / popover occlusion guard: hide pills immediately if another layer covers this composer.
      const sampleX1 = visLeft + Math.min(20, (visRight - visLeft) * 0.25);
      const sampleX2 = (visLeft + visRight) / 2;
      const sampleY = (visTop + visBottom) / 2;
      if (!isPointUnoccluded(el, sampleX1, sampleY) || !isPointUnoccluded(el, sampleX2, sampleY)) {
        continue;
      }

      const innerWidth = Math.max(20, clipWidth - padLeft - padRight);
      const fontSize = Number.parseFloat(cs.getPropertyValue("font-size")) || 13.5;
      const computedLineHeight = Number.parseFloat(cs.getPropertyValue("line-height"));
      const lineHeight =
        Number.isFinite(computedLineHeight) && computedLineHeight > 0
          ? computedLineHeight
          : Math.round(fontSize * 1.45);
      const pillHeight = Math.max(18, Math.min(22, Math.round(lineHeight - 2)));
      const bandsHtml: string[] = [];

      if (promptEditor && paragraphs) {
        const touchedRange = activeParagraphRange(el, paragraphs);

        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i]!;
          if (!QUOTE_LINE_RE.test(line)) continue;

          // Caret-aware: leave raw ProseMirror paragraph editable when caret/selection overlaps it.
          if (touchedRange && i >= touchedRange.start && i <= touchedRange.end) continue;

          const pRect = paragraphs[i]!.getBoundingClientRect();
          if (pRect.width === 0 && pRect.height === 0) continue;

          const rawTop = pRect.top - clipTopPx;
          const rawBottom = Math.max(pRect.bottom, pRect.top + lineHeight) - clipTopPx;
          const bandTop = Math.floor(rawTop);
          const bandHeight = Math.max(Math.ceil(lineHeight), Math.ceil(rawBottom) - bandTop);
          if (bandTop + bandHeight <= 0 || bandTop >= clipHeight) continue;

          const screenCenterY = clipTopPx + bandTop + Math.min(bandHeight, lineHeight) / 2;
          if (
            screenCenterY >= visTop &&
            screenCenterY <= visBottom &&
            !isPointUnoccluded(el, sampleX1, screenCenterY)
          ) {
            continue;
          }

          const pillId = `p${nextPillId++}`;
          pillTargets.set(pillId, { element: el, lineIndex: i });
          bandsHtml.push(
            buildQuoteBandHtml({
              line,
              pillId,
              left: Math.round(padLeft),
              top: bandTop,
              width: Math.round(innerWidth),
              height: bandHeight,
              removeLabel,
            }),
          );
        }
      } else {
        const ta = el as DomTextArea;
        // Sync mirror styles to match the exact wrapping box and typography of this textarea.
        mirror.style.setProperty("width", `${clipWidth}px`, "important");
        for (const prop of MIRROR_COPIED_PROPS) {
          const val = cs.getPropertyValue(prop);
          if (val) mirror.style.setProperty(prop, val, "important");
        }
        if (!cs.getPropertyValue("overflow-wrap")) {
          mirror.style.setProperty("overflow-wrap", "break-word", "important");
        }

        mirror.textContent = "";
        const lineEls: DomElement[] = [];
        for (const line of lines) {
          const row = document.createElement("div");
          row.textContent = line.length > 0 ? line : "\u200b";
          mirror.appendChild(row);
          lineEls.push(row);
        }

        const isActive = document.activeElement === ta;
        const selStart = ta.selectionStart ?? -1;
        const selEnd = ta.selectionEnd ?? -1;
        const scrollTop = ta.scrollTop;
        let charOffset = 0;

        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i]!;
          const lineStart = charOffset;
          const lineEnd = lineStart + line.length;
          charOffset = lineEnd + 1;

          if (!QUOTE_LINE_RE.test(line)) continue;

          // Caret-aware: leave the raw text 100% native when caret/selection overlaps this line.
          if (
            isActive &&
            selStart >= 0 &&
            selEnd >= 0 &&
            selStart <= lineEnd &&
            selEnd >= lineStart
          ) {
            continue;
          }

          const rowEl = lineEls[i]!;
          const bandTop = rowEl.offsetTop - scrollTop;
          const bandHeight = Math.max(lineHeight, rowEl.offsetHeight);
          if (bandTop + bandHeight <= 0 || bandTop >= clipHeight) continue;

          const screenCenterY = clipTop + bandTop + Math.min(bandHeight, lineHeight) / 2;
          if (
            screenCenterY >= visTop &&
            screenCenterY <= visBottom &&
            !isPointUnoccluded(ta, sampleX1, screenCenterY)
          ) {
            continue;
          }

          const pillId = `p${nextPillId++}`;
          pillTargets.set(pillId, { element: ta, lineIndex: i });
          bandsHtml.push(
            buildQuoteBandHtml({
              line,
              pillId,
              left: Math.round(padLeft),
              top: Math.round(bandTop),
              width: Math.round(innerWidth),
              height: Math.round(bandHeight),
              removeLabel,
            }),
          );
        }

        mirror.textContent = "";
      }

      if (bandsHtml.length === 0) continue;

      const maskBg = sampleOpaqueBackground(el);
      const dark = luminance(maskBg) < 0.5;
      let fg = parseColor(cs.color) ?? (dark ? [250, 250, 250, 1] : [26, 26, 30, 1]);
      if (Math.abs(luminance(fg) - luminance(maskBg)) < 0.32) {
        fg = dark ? [250, 250, 250, 1] : [26, 26, 30, 1];
      }
      // Follow Paseo's neutral surface elevation ladder (surface2 over surface1, hairline border,
      // and muted neutral iconography) so pills blend natively across all Paseo themes.
      const pillBg = css(mix(maskBg, fg, dark ? 0.065 : 0.04));
      const pillBorder = css(fg, dark ? 0.12 : 0.10);
      const chipBg = css(fg, dark ? 0.08 : 0.06);
      const chipFg = css(fg, dark ? 0.90 : 0.86);
      const iconFg = css(fg, dark ? 0.56 : 0.50);
      const pillFs = Math.max(11.5, Math.round((fontSize - 2) * 10) / 10);
      const chipFs = Math.max(10.5, Math.round((fontSize - 2.5) * 10) / 10);
      const codeFs = Math.max(10.5, Math.round((fontSize - 2.5) * 10) / 10);
      const fontStack = (cs.fontFamily || "system-ui, -apple-system, sans-serif").replace(/"/g, "'");

      const clipStyle = [
        `left:${clipLeftPx}px`,
        `top:${clipTopPx}px`,
        `width:${Math.round(clipWidth)}px`,
        `height:${Math.round(clipHeight)}px`,
        `--oq-mask-bg:${css(maskBg)}`,
        `--oq-pill-bg:${pillBg}`,
        `--oq-pill-border:${pillBorder}`,
        `--oq-chip-bg:${chipBg}`,
        `--oq-chip-fg:${chipFg}`,
        `--oq-icon:${iconFg}`,
        `--oq-muted:${css(fg, dark ? 0.78 : 0.72)}`,
        `--oq-close:${css(fg, dark ? 0.44 : 0.40)}`,
        `--oq-close-hover:${css(fg, dark ? 0.92 : 0.88)}`,
        `--oq-close-hover-bg:${css(fg, dark ? 0.11 : 0.07)}`,
        `--oq-font:${fontStack}`,
        `--oq-pill-h:${pillHeight}px`,
        `--oq-pill-fs:${pillFs}px`,
        `--oq-chip-fs:${chipFs}px`,
        `--oq-code-fs:${codeFs}px`,
      ].join(";");

      clipHtmlParts.push(`<div class="clip" style="${clipStyle}">${bandsHtml.join("")}</div>`);
    }

    if (resizeObserver) {
      for (const prev of [...observedComposers]) {
        if (!nextObserved.has(prev) || !prev.isConnected) {
          resizeObserver.unobserve(prev);
          observedComposers.delete(prev);
        }
      }
      for (const el of nextObserved) {
        if (!observedComposers.has(el)) {
          resizeObserver.observe(el);
          observedComposers.add(el);
        }
      }
    }

    if (mutationObserver) {
      let changed = nextPromptEditors.size !== observedPromptEditors.size;
      if (!changed) {
        for (const editor of nextPromptEditors) {
          if (!observedPromptEditors.has(editor)) {
            changed = true;
            break;
          }
        }
      }
      if (!changed) {
        for (const prev of observedPromptEditors) {
          if (!prev.isConnected) {
            changed = true;
            break;
          }
        }
      }
      if (changed) {
        mutationObserver.disconnect();
        observedPromptEditors.clear();
        for (const editor of nextPromptEditors) {
          mutationObserver.observe(editor, {
            childList: true,
            subtree: true,
            characterData: true,
          });
          observedPromptEditors.add(editor);
        }
      }
    }

    layerEl.innerHTML = clipHtmlParts.join("");
  };

  const scheduleSync = (followUpMs?: number) => {
    if (destroyed) return;
    if (rafHandle === 0) {
      if (typeof window.requestAnimationFrame === "function") {
        rafUsesTimeout = false;
        rafHandle = window.requestAnimationFrame(renderOverlay);
      } else {
        rafUsesTimeout = true;
        rafHandle = window.setTimeout(renderOverlay, 16);
      }
    }
    if (followUpMs && followUpMs > 0) {
      window.clearTimeout(followUpTimer);
      followUpTimer = window.setTimeout(() => {
        followUpTimer = 0;
        scheduleSync();
      }, followUpMs);
    }
  };

  const onOverlayMouseDown: DomListener = (event) => {
    const closeBtn = elementOf(event.target)?.closest(".pill-close");
    if (!closeBtn) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onOverlayClick: DomListener = (event) => {
    const closeBtn = elementOf(event.target)?.closest(".pill-close");
    if (!closeBtn) return;
    event.preventDefault();
    event.stopPropagation();
    const pillId = closeBtn.getAttribute("data-pill-id");
    if (!pillId) return;
    const target = pillTargets.get(pillId);
    if (!target || !target.element.isConnected) return;

    const agentId = agentIdForComposer(target.element);
    const member = registry.owner(agentId) ?? registry.anyMember();
    if (!member) return;
    if (
      !agentId &&
      document.activeElement !== target.element &&
      !target.element.contains(document.activeElement)
    ) {
      target.element.focus({ preventScroll: true });
    }
    void member.removeLine(agentId, target.lineIndex).finally(() => {
      scheduleSync(48);
    });
  };

  const onImmediateSync: DomListener = () => scheduleSync();
  const onFocusSync: DomListener = () => scheduleSync(48);
  const onKeyUpSync: DomListener = (raw) => {
    const key = (raw as DomKeyboardEvent).key;
    scheduleSync(key === "Enter" ? 80 : undefined);
  };
  const onClickSync: DomListener = () => scheduleSync(80);

  layerEl.addEventListener("mousedown", onOverlayMouseDown);
  layerEl.addEventListener("click", onOverlayClick);
  document.addEventListener("input", onImmediateSync, true);
  document.addEventListener("keyup", onKeyUpSync, true);
  document.addEventListener("mouseup", onImmediateSync, true);
  document.addEventListener("click", onClickSync, true);
  document.addEventListener("focus", onFocusSync, true);
  document.addEventListener("blur", onImmediateSync, true);
  document.addEventListener("selectionchange", onImmediateSync);
  window.addEventListener("scroll", onImmediateSync, true);
  window.addEventListener("resize", onImmediateSync);

  scheduleSync();

  return {
    scheduleSync,
    destroy() {
      destroyed = true;
      if (rafHandle !== 0) {
        if (rafUsesTimeout) window.clearTimeout(rafHandle);
        else window.cancelAnimationFrame?.(rafHandle);
        rafHandle = 0;
      }
      window.clearTimeout(followUpTimer);
      followUpTimer = 0;
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      observedComposers.clear();
      observedPromptEditors.clear();
      pillTargets.clear();
      layerEl.removeEventListener("mousedown", onOverlayMouseDown);
      layerEl.removeEventListener("click", onOverlayClick);
      document.removeEventListener("input", onImmediateSync, true);
      document.removeEventListener("keyup", onKeyUpSync, true);
      document.removeEventListener("mouseup", onImmediateSync, true);
      document.removeEventListener("click", onClickSync, true);
      document.removeEventListener("focus", onFocusSync, true);
      document.removeEventListener("blur", onImmediateSync, true);
      document.removeEventListener("selectionchange", onImmediateSync);
      window.removeEventListener("scroll", onImmediateSync, true);
      window.removeEventListener("resize", onImmediateSync);
      mirror.remove();
      overlayHost.remove();
    },
  };
}

function modKeyLabel(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
}

function isEditableElement(node: DomNode | null): boolean {
  const el = elementOf(node);
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.closest('[contenteditable="true"], [contenteditable=""]')) return true;
  return false;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------------------
// Main desktop/web floating selection bar installer

export function installWebSelectionBar(registry: WebQuoteRegistry): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined" || typeof window === "undefined") {
    return () => {};
  }

  const host = document.createElement("div");
  host.setAttribute("data-omni-quote-bar", "");
  for (const [prop, val] of [
    ["position", "fixed"],
    ["left", "0px"],
    ["top", "0px"],
    ["z-index", "2147483000"],
    ["display", "none"],
    ["margin", "0"],
    ["padding", "0"],
  ] as const) {
    host.style.setProperty(prop, val, "important");
  }
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>${BAR_CSS}</style>
    <div class="wrap">
      <div class="panel">
        <div class="bar" role="toolbar">
          <button class="btn" data-action="quote"></button>
          <button class="btn" data-action="annotate"></button>
          <button class="btn" data-action="side"></button>
          <span class="target" hidden></span>
          <span class="divider"></span>
          <button class="btn icon-only" data-action="copy"></button>
          <button class="btn icon-only" data-action="phrases" hidden></button>
          <span class="divider inline-sep" hidden></span>
          <span class="inline-phrases" hidden></span>
        </div>
        <div class="card" hidden>
          <div class="card-header">
            <span class="card-title"></span>
            <span class="card-origin"></span>
          </div>
          <div class="excerpt"></div>
          <button class="toggle-excerpt" data-action="toggle-excerpt" hidden></button>
          <div class="field-box"><slot name="note"></slot></div>
          <div class="card-footer">
            <span class="hint"></span>
            <button class="btn" data-action="cancel"></button>
            <button class="btn primary" data-action="submit-note"></button>
          </div>
        </div>
      </div>
      <div class="phrases-menu" hidden></div>
    </div>
  `;

  // Light-DOM textarea slotted into Shadow DOM so Paseo's global shortcuts recognize it as editable.
  const noteInput = document.createElement("textarea");
  noteInput.slot = "note";
  noteInput.rows = 3;
  noteInput.setAttribute("data-omni-quote-note-input", "");
  noteInput.style.setProperty("all", "unset", "important");
  noteInput.style.setProperty("display", "block", "important");
  noteInput.style.setProperty("box-sizing", "border-box", "important");
  noteInput.style.setProperty("width", "100%", "important");
  noteInput.style.setProperty("padding", "8px 10px", "important");
  noteInput.style.setProperty("min-height", "64px", "important");
  noteInput.style.setProperty("max-height", "160px", "important");
  noteInput.style.setProperty("overflow", "auto", "important");
  noteInput.style.setProperty("white-space", "pre-wrap", "important");
  noteInput.style.setProperty("overflow-wrap", "anywhere", "important");
  noteInput.style.setProperty("cursor", "text", "important");
  noteInput.style.setProperty("user-select", "text", "important");
  noteInput.style.setProperty("font", "13px/19px var(--oq-font)", "important");
  noteInput.style.setProperty("color", "var(--oq-fg)", "important");
  host.appendChild(noteInput);
  document.body.appendChild(host);

  // Subtle floating toast for feedback
  const toastHost = document.createElement("div");
  toastHost.setAttribute("data-omni-quote-toast", "");
  for (const [prop, val] of [
    ["position", "fixed"],
    ["right", "16px"],
    ["bottom", "16px"],
    ["z-index", "2147483001"],
    ["display", "none"],
    ["margin", "0"],
    ["padding", "0"],
    ["pointer-events", "none"],
  ] as const) {
    toastHost.style.setProperty(prop, val, "important");
  }
  const toastShadow = toastHost.attachShadow({ mode: "open" });
  toastShadow.innerHTML = `<style>${TOAST_CSS}</style><div class="toast" role="status"></div>`;
  const toastBody = toastShadow.querySelector(".toast")!;
  document.body.appendChild(toastHost);

  const composerOverlay = installComposerBubbleOverlay(registry);

  let toastTimer = 0;
  const showToast = (text: string, kind: "info" | "error", anchor: DomElement | null) => {
    window.clearTimeout(toastTimer);
    if (anchor) applyPalette(toastHost, anchor);
    toastBody.textContent = text;
    toastBody.setAttribute("data-kind", kind);
    toastHost.style.setProperty("display", "block", "important");
    toastTimer = window.setTimeout(() => {
      toastHost.style.setProperty("display", "none", "important");
    }, kind === "error" ? 4500 : 2200);
  };

  const barEl = shadow.querySelector(".bar")!;
  const cardEl = shadow.querySelector(".card")!;
  const phrasesMenuEl = shadow.querySelector(".phrases-menu")!;
  const targetEl = shadow.querySelector(".target")!;
  const inlineSepEl = shadow.querySelector(".inline-sep")!;
  const inlinePhrasesEl = shadow.querySelector(".inline-phrases")!;
  const quoteBtn = shadow.querySelector('[data-action="quote"]') as DomButton;
  const annotateBtn = shadow.querySelector('[data-action="annotate"]') as DomButton;
  const sideBtn = shadow.querySelector('[data-action="side"]') as DomButton;
  const copyBtn = shadow.querySelector('[data-action="copy"]') as DomButton;
  const phrasesBtn = shadow.querySelector('[data-action="phrases"]') as DomButton;
  const cardTitleEl = shadow.querySelector(".card-title")!;
  const cardOriginEl = shadow.querySelector(".card-origin")!;
  const excerptEl = shadow.querySelector(".excerpt")!;
  const toggleExcerptBtn = shadow.querySelector('[data-action="toggle-excerpt"]') as DomButton;
  const hintEl = shadow.querySelector(".hint")!;
  const cancelBtn = shadow.querySelector('[data-action="cancel"]') as DomButton;
  const submitNoteBtn = shadow.querySelector('[data-action="submit-note"]') as DomButton;

  type Mode = "hidden" | "bar" | "phrases" | "note";
  let mode: Mode = "hidden";
  let current: Snapshot | null = null;
  let currentMember: WebQuoteMember | null = null;
  let rememberedAgentId: string | null = null;
  let lastPointer: PointerInfo | null = null;
  let lastPointerType = "";
  let pendingSync = 0;
  let touchSyncTimer = 0;
  let copyFlashTimer = 0;
  let excerptExpanded = false;

  const hide = () => {
    window.clearTimeout(touchSyncTimer);
    touchSyncTimer = 0;
    mode = "hidden";
    current = null;
    currentMember = null;
    excerptExpanded = false;
    host.style.setProperty("display", "none", "important");
    phrasesMenuEl.hidden = true;
    cardEl.hidden = true;
    barEl.hidden = false;
    noteInput.value = "";
  };

  const positionHost = (snap: Snapshot) => {
    const GAP = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const paneRect = snap.pane?.getBoundingClientRect();
    const minLeft = Math.max(GAP, (paneRect?.left ?? 0) + GAP);
    const maxRight = Math.min(vw - GAP, (paneRect?.right || vw) - GAP);
    const minTop = Math.max(GAP, (paneRect?.top ?? 0) + GAP);
    const maxBottom = Math.min(vh - GAP, (paneRect?.bottom || vh) - GAP);

    const w = host.offsetWidth || 240;
    const h = host.offsetHeight || 36;
    const anchorCenterX = (snap.first.left + snap.first.right) / 2;
    const clampedX = Math.max(minLeft, Math.min(anchorCenterX - w / 2, maxRight - w));
    const aboveTop = snap.first.top - h - GAP;
    const belowTop = snap.last.bottom + GAP;
    const chosenTop = aboveTop >= minTop ? aboveTop : Math.min(belowTop, maxBottom - h);
    const clampedY = Math.max(minTop, Math.min(chosenTop, maxBottom - h));

    host.style.setProperty("left", `${Math.round(clampedX)}px`, "important");
    host.style.setProperty("top", `${Math.round(clampedY)}px`, "important");
  };

  const renderBar = (snap: Snapshot, member: WebQuoteMember) => {
    const cfg = member.settings();
    const sc = cfg.shortcuts;
    const phrases = member.followUps();
    const canInsert = member.owns(snap.agentId);
    const hasAgent = Boolean(snap.agentId && canInsert);

    const keyTag = (k: string) => (sc.enabled && k ? `<span class="key">${escapeHtml(k.toUpperCase())}</span>` : "");

    quoteBtn.innerHTML = `${iconSvg(SVG_ICON.quote)}<span>${escapeHtml(member.t("bar.quote"))}</span>${keyTag(sc.quoteKey)}`;
    quoteBtn.disabled = !canInsert;
    quoteBtn.title = canInsert ? member.t("bar.quote") : member.t("bar.noTarget");

    annotateBtn.hidden = !cfg.enableAnnotations;
    annotateBtn.innerHTML = `${iconSvg(SVG_ICON.note)}<span>${escapeHtml(member.t("bar.annotate"))}</span>${keyTag(sc.annotateKey)}`;
    annotateBtn.disabled = !canInsert;
    annotateBtn.title = canInsert ? member.t("bar.annotate") : member.t("bar.noTarget");

    sideBtn.hidden = !cfg.sideChat.enabled;
    sideBtn.innerHTML = `${iconSvg(SVG_ICON.side)}<span>${escapeHtml(member.t("bar.sideChat"))}</span>${keyTag(sc.sideChatKey)}`;
    sideBtn.disabled = !hasAgent;
    sideBtn.title = hasAgent ? member.t("bar.sideChat") : member.t("bar.noTarget");

    copyBtn.innerHTML = `${iconSvg(SVG_ICON.copy)}${keyTag(sc.copyKey)}`;
    copyBtn.title = member.t("bar.copy");
    copyBtn.setAttribute("aria-label", member.t("bar.copy"));

    if (snap.surface !== "chat" && snap.targetLabel) {
      targetEl.textContent = member.t("bar.targetPrefix", { target: snap.targetLabel });
      targetEl.setAttribute("title", snap.targetLabel);
      targetEl.hidden = false;
    } else {
      targetEl.hidden = true;
    }

    const showInline = cfg.showPhrasesInline && phrases.length > 0 && canInsert;
    const showBolt = !cfg.showPhrasesInline && phrases.length > 0 && canInsert;

    if (showInline) barEl.setAttribute("class", "bar inline-wrap");
    else barEl.setAttribute("class", "bar");

    phrasesBtn.hidden = !showBolt;
    phrasesBtn.innerHTML = iconSvg(SVG_ICON.zap, 13);
    phrasesBtn.title = member.t("bar.phrases");
    phrasesBtn.setAttribute("aria-label", member.t("bar.phrases"));
    phrasesBtn.setAttribute("class", mode === "phrases" ? "btn icon-only active" : "btn icon-only");

    inlineSepEl.hidden = !showInline;
    inlinePhrasesEl.hidden = !showInline;
    if (showInline) {
      inlinePhrasesEl.innerHTML = phrases
        .map(
          (item, idx) =>
            `<button class="btn" data-phrase="${idx}" title="${escapeHtml(item.text)}">${
              sc.enabled && sc.phraseDigits ? `<span class="key">${idx + 1}</span>` : ""
            }<span>${escapeHtml(item.label)}</span></button>`,
        )
        .join("");
    } else {
      inlinePhrasesEl.innerHTML = "";
    }

    if (mode === "phrases" && phrases.length > 0) {
      phrasesMenuEl.innerHTML = phrases
        .map(
          (item, idx) =>
            `<button class="phrase-row" data-phrase="${idx}">${
              sc.enabled && sc.phraseDigits ? `<span class="key">${idx + 1}</span>` : ""
            }<span class="phrase-label">${escapeHtml(item.label)}</span><span class="phrase-preview">${escapeHtml(item.text)}</span></button>`,
        )
        .join("");
      phrasesMenuEl.hidden = false;
    } else {
      phrasesMenuEl.hidden = true;
    }

    barEl.hidden = mode === "note";
    cardEl.hidden = mode !== "note";
  };

  const showBar = (snap: Snapshot, member: WebQuoteMember) => {
    current = snap;
    currentMember = member;
    mode = "bar";
    applyPalette(host, snap.anchor);
    renderBar(snap, member);
    host.style.setProperty("display", "block", "important");
    positionHost(snap);
  };

  const openNoteCard = () => {
    if (!current || !currentMember) return;
    if (!currentMember.owns(current.agentId)) {
      showToast(currentMember.t("bar.noTarget"), "error", current.anchor);
      return;
    }
    mode = "note";
    excerptExpanded = false;
    phrasesMenuEl.hidden = true;
    barEl.hidden = true;
    cardEl.hidden = false;

    cardTitleEl.textContent = currentMember.t("bar.noteHeading");
    cardOriginEl.textContent = current.source.caption ?? "";
    excerptEl.textContent = current.preview;
    excerptEl.setAttribute("class", "excerpt");
    const isLong = current.preview.length > 120 || current.preview.includes("\n");
    toggleExcerptBtn.hidden = !isLong;
    toggleExcerptBtn.textContent = currentMember.t("bar.showMore");
    noteInput.placeholder = currentMember.t("bar.notePlaceholder");
    noteInput.value = "";
    hintEl.textContent = currentMember.t("bar.noteHint", { mod: modKeyLabel() });
    cancelBtn.textContent = currentMember.t("bar.cancel");
    submitNoteBtn.textContent = currentMember.t("bar.addNote");

    positionHost(current);
    noteInput.focus({ preventScroll: true });
  };

  const doQuote = async (followUp = "") => {
    const snap = current;
    const member = currentMember;
    if (!snap || !member) return;
    const formatted = member.settings().compactQuotePreview
      ? formatCompactQuote(snap.source)
      : formatQuote(snap.source);
    hide();
    window.getSelection()?.removeAllRanges();
    const ok = await member.quote(formatted, snap.agentId, followUp, {
      preview: snap.preview,
      origin: snap.origin,
    });
    if (!ok) {
      showToast(member.t("bar.noComposer"), "error", snap.anchor);
    } else {
      composerOverlay.scheduleSync(50);
    }
  };

  const doSubmitNote = async () => {
    const snap = current;
    const member = currentMember;
    if (!snap || !member) return;
    const comment = noteInput.value.trim();
    const formattedQuote = formatQuote(snap.source);
    hide();
    window.getSelection()?.removeAllRanges();
    const count = await member.annotate({
      agentId: snap.agentId,
      formattedQuote,
      comment,
      preview: snap.preview,
      origin: snap.origin,
    });
    if (count === null) {
      showToast(member.t("bar.noComposer"), "error", snap.anchor);
    } else {
      showToast(member.t("bar.annotated", { count }), "info", snap.anchor);
    }
  };

  const doSideChat = async () => {
    const snap = current;
    const member = currentMember;
    if (!snap || !member || !snap.agentId) return;
    const selection = formatSideSelection(snap.source);
    hide();
    window.getSelection()?.removeAllRanges();
    try {
      const ok = await member.openSideChat({ agentId: snap.agentId, selection });
      if (!ok) showToast(member.t("bar.noTarget"), "error", snap.anchor);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : String(cause), "error", snap.anchor);
    }
  };

  const doCopy = async () => {
    const snap = current;
    const member = currentMember;
    if (!snap || !member) return;
    try {
      await member.copy(snap.source.text);
      copyBtn.innerHTML = iconSvg(SVG_ICON.check);
      window.clearTimeout(copyFlashTimer);
      copyFlashTimer = window.setTimeout(() => {
        if (mode !== "hidden") hide();
      }, 420);
      showToast(member.t("bar.copied"), "info", snap.anchor);
    } catch {
      hide();
    }
  };

  const sync = () => {
    pendingSync = 0;
    if (mode === "note") return;

    const candidateMember = registry.anyMember();
    if (!candidateMember) {
      if (mode !== "hidden") hide();
      return;
    }
    const baseSettings = candidateMember.settings();
    if (!baseSettings.enableSelectionBar) {
      if (mode !== "hidden") hide();
      return;
    }

    const snap =
      readDomSnapshot(host, rememberedAgentId, baseSettings.enableFileSource) ??
      (lastPointer && baseSettings.enableTerminalSource
        ? readTerminalSnapshot(lastPointer, rememberedAgentId, (k, p) => candidateMember.t(k, p))
        : null);

    if (!snap) {
      if (mode !== "hidden") hide();
      return;
    }

    const owner = registry.owner(snap.agentId) ?? (snap.surface !== "chat" ? candidateMember : null);
    if (!owner || !owner.settings().enableSelectionBar) {
      if (mode !== "hidden") hide();
      return;
    }

    owner.refresh();
    showBar(snap, owner);
  };

  const scheduleSync = () => {
    if (pendingSync === 0) pendingSync = window.setTimeout(sync, 16);
  };

  const scheduleTouchSync = () => {
    window.clearTimeout(touchSyncTimer);
    touchSyncTimer = window.setTimeout(() => {
      touchSyncTimer = 0;
      sync();
    }, 260);
  };

  // Shadow DOM click handling (prevent mousedown from clearing selection)
  const onShadowMouseDown: DomListener = (event) => {
    const target = elementOf(event.target);
    if (target && target !== noteInput) {
      event.preventDefault();
    }
  };

  const onShadowClick: DomListener = (event) => {
    const target = elementOf(event.target)?.closest("[data-action], [data-phrase]");
    if (!target) return;
    const phraseAttr = target.getAttribute("data-phrase");
    if (phraseAttr !== null && currentMember) {
      const idx = Number.parseInt(phraseAttr, 10);
      const phrase = currentMember.followUps()[idx];
      if (phrase) void doQuote(phrase.text);
      return;
    }
    const action = target.getAttribute("data-action");
    if (action === "quote") void doQuote();
    else if (action === "annotate") openNoteCard();
    else if (action === "side") void doSideChat();
    else if (action === "copy") void doCopy();
    else if (action === "phrases" && current && currentMember) {
      mode = mode === "phrases" ? "bar" : "phrases";
      renderBar(current, currentMember);
      positionHost(current);
    } else if (action === "toggle-excerpt" && currentMember) {
      excerptExpanded = !excerptExpanded;
      excerptEl.setAttribute("class", excerptExpanded ? "excerpt expanded" : "excerpt");
      toggleExcerptBtn.textContent = currentMember.t(excerptExpanded ? "bar.showLess" : "bar.showMore");
      if (current) positionHost(current);
    } else if (action === "cancel") {
      hide();
    } else if (action === "submit-note") {
      void doSubmitNote();
    }
  };

  const onNoteKeyDown: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      hide();
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      void doSubmitNote();
    }
  };

  const onDocumentPointerDown: DomListener = (raw) => {
    const event = raw as DomPointerEvent;
    lastPointerType = event.pointerType ?? "";
    const target = elementOf(event.target);
    const touchedAgent = agentAt(target);
    if (touchedAgent) rememberedAgentId = touchedAgent;
    if (event.target && host.contains(event.target)) return;
    if (mode === "note" && noteInput.value.trim()) return;
    if (mode !== "hidden") hide();
  };

  const onDocumentPointerUp: DomListener = (raw) => {
    const event = raw as DomPointerEvent;
    lastPointerType = event.pointerType ?? "";
    if (event.target && host.contains(event.target)) return;
    lastPointer = { x: event.clientX, y: event.clientY, target: event.target };
    scheduleSync();
  };

  const onDocumentKeyUp: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    if (event.shiftKey && !(event.target && host.contains(event.target))) {
      lastPointer = null;
      scheduleSync();
    }
  };

  const onDocumentKeyDown: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    if (mode === "hidden" || event.isComposing) return;
    if (mode === "note") {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        hide();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (mode === "phrases" && current && currentMember) {
        mode = "bar";
        renderBar(current, currentMember);
        positionHost(current);
      } else {
        hide();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableElement(document.activeElement) || isEditableElement(event.target)) return;
    if (!current || !currentMember) return;

    const cfg = currentMember.settings();
    const sc = cfg.shortcuts;
    if (!sc.enabled) return;

    const key = event.key.toLowerCase();
    if (sc.quoteKey && key === sc.quoteKey) {
      if (!currentMember.owns(current.agentId)) return;
      event.preventDefault();
      event.stopPropagation();
      void doQuote();
      return;
    }
    if (cfg.enableAnnotations && sc.annotateKey && key === sc.annotateKey) {
      if (!currentMember.owns(current.agentId)) return;
      event.preventDefault();
      event.stopPropagation();
      openNoteCard();
      return;
    }
    if (cfg.sideChat.enabled && sc.sideChatKey && key === sc.sideChatKey) {
      if (!current.agentId || !currentMember.owns(current.agentId)) return;
      event.preventDefault();
      event.stopPropagation();
      void doSideChat();
      return;
    }
    if (sc.copyKey && key === sc.copyKey) {
      event.preventDefault();
      event.stopPropagation();
      void doCopy();
      return;
    }
    if (sc.phraseDigits && /^[1-9]$/.test(key)) {
      if (!currentMember.owns(current.agentId)) return;
      const phrase = currentMember.followUps()[Number.parseInt(key, 10) - 1];
      if (!phrase) return;
      event.preventDefault();
      event.stopPropagation();
      void doQuote(phrase.text);
    }
  };

  const onSelectionChange: DomListener = () => {
    const selection = window.getSelection();
    if (mode === "bar" || mode === "phrases") {
      if (current?.surface === "terminal") return;
      if (!selection || selection.isCollapsed) {
        hide();
      } else if (lastPointerType === "touch") {
        scheduleTouchSync();
      }
      return;
    }
    if (mode === "hidden" && lastPointerType === "touch" && selection && !selection.isCollapsed) {
      scheduleTouchSync();
    }
  };

  const onViewportChange: DomListener = () => {
    if ((mode === "bar" || mode === "phrases") && current) {
      positionHost(current);
    }
  };

  const stopRegistryWatch = registry.onChange(() => {
    if ((mode === "bar" || mode === "phrases") && current && currentMember) {
      renderBar(current, currentMember);
      positionHost(current);
    }
    composerOverlay.scheduleSync();
  });

  shadow.querySelector(".wrap")!.addEventListener("mousedown", onShadowMouseDown);
  shadow.querySelector(".wrap")!.addEventListener("click", onShadowClick);
  noteInput.addEventListener("keydown", onNoteKeyDown);
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
  document.addEventListener("pointerup", onDocumentPointerUp, true);
  document.addEventListener("keyup", onDocumentKeyUp, true);
  document.addEventListener("keydown", onDocumentKeyDown, true);
  document.addEventListener("selectionchange", onSelectionChange);
  window.addEventListener("scroll", onViewportChange, true);
  window.addEventListener("resize", onViewportChange);

  return () => {
    stopRegistryWatch();
    window.clearTimeout(pendingSync);
    window.clearTimeout(touchSyncTimer);
    window.clearTimeout(copyFlashTimer);
    window.clearTimeout(toastTimer);
    noteInput.removeEventListener("keydown", onNoteKeyDown);
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
    document.removeEventListener("pointerup", onDocumentPointerUp, true);
    document.removeEventListener("keyup", onDocumentKeyUp, true);
    document.removeEventListener("keydown", onDocumentKeyDown, true);
    document.removeEventListener("selectionchange", onSelectionChange);
    window.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange);
    composerOverlay.destroy();
    host.remove();
    toastHost.remove();
  };
}
