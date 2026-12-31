import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { resolveSettings } from "../shared/settings";
import type { WebQuoteMember, WebQuoteRegistry } from "../client/web-registry";

// Stub `react-native` with `Platform.OS = "web"` so `client/web.ts` can be tested under Node.
const rnStubLoader = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "react-native") {
    return {
      url: "data:text/javascript,export const Platform = { OS: 'web', select: (o) => o.web ?? o.default };",
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(rnStubLoader).toString("base64")}`);

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

class FakeStyle {
  private readonly props = new Map<string, string>();
  color = "rgb(232, 232, 236)";
  backgroundColor = "rgba(0, 0, 0, 0)";
  fontFamily = "Inter, sans-serif";

  setProperty(name: string, value: string): void {
    this.props.set(name, value);
  }
  getPropertyValue(name: string): string {
    return this.props.get(name) ?? "";
  }
}

class FakeNode {
  readonly nodeType: number;
  parentElement: FakeElement | null = null;
  isConnected = true;
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(nodeType: number) {
    this.nodeType = nodeType;
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(event: { type: string; [key: string]: unknown }): boolean {
    for (const fn of [...(this.listeners.get(event.type) ?? [])]) {
      fn(event);
    }
    return true;
  }
}

class FakeTextNode extends FakeNode {
  textContent: string;
  constructor(text: string) {
    super(3);
    this.textContent = text;
  }
}

class FakeShadowRoot {
  private _innerHTML = "";
  readonly layer: FakeElement;
  readonly wrap: FakeElement;
  readonly queryMap = new Map<string, FakeElement>();

  constructor() {
    this.layer = new FakeElement("div");
    this.wrap = new FakeElement("div");
    this.queryMap.set(".layer", this.layer);
    this.queryMap.set(".wrap", this.wrap);
    for (const sel of [
      ".toast",
      ".bar",
      ".card",
      ".phrases-menu",
      ".target",
      ".inline-sep",
      ".inline-phrases",
      '[data-action="quote"]',
      '[data-action="annotate"]',
      '[data-action="side"]',
      '[data-action="copy"]',
      '[data-action="phrases"]',
      ".card-title",
      ".card-origin",
      ".excerpt",
      '[data-action="toggle-excerpt"]',
      ".hint",
      '[data-action="cancel"]',
      '[data-action="submit-note"]',
    ]) {
      this.queryMap.set(sel, new FakeElement("div"));
    }
  }

  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(val: string) {
    this._innerHTML = val;
  }
  querySelector(selector: string): FakeElement | null {
    return this.queryMap.get(selector) ?? null;
  }
  querySelectorAll(): FakeElement[] {
    return [];
  }
}

class FakeElement extends FakeNode {
  readonly tagName: string;
  readonly style = new FakeStyle();
  readonly attrs = new Map<string, string>();
  readonly childNodesList: FakeNode[] = [];
  offsetTop = 0;
  offsetWidth = 0;
  offsetHeight = 20;
  clientWidth = 400;
  clientHeight = 80;
  scrollTop = 0;
  scrollLeft = 0;
  value = "";
  placeholder = "";
  rows = 1;
  readOnly = false;
  disabled = false;
  slot = "";
  selectionStart: number | null = null;
  selectionEnd: number | null = null;
  hidden = false;
  innerHTML = "";
  shadowRoot: FakeShadowRoot | null = null;
  focused = false;
  rect: Rect = { left: 100, top: 400, right: 500, bottom: 480, width: 400, height: 80 };
  private _textContent: string | null = null;

  constructor(tag: string) {
    super(1);
    this.tagName = tag.toUpperCase();
  }

  get children(): FakeElement[] {
    return this.childNodesList.filter((n): n is FakeElement => n instanceof FakeElement);
  }

  get textContent(): string | null {
    if (this.childNodesList.length === 0) return this._textContent ?? "";
    return this.childNodesList
      .map((child) => (child instanceof FakeTextNode ? child.textContent : (child as FakeElement).textContent ?? ""))
      .join("");
  }

  set textContent(val: string | null) {
    this.childNodesList.length = 0;
    this._textContent = val;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.has(name) ? this.attrs.get(name)! : null;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  appendChild<T extends FakeNode>(child: T): T {
    child.parentElement = this;
    child.isConnected = this.isConnected;
    this.childNodesList.push(child);
    return child;
  }

  remove(): void {
    this.isConnected = false;
    if (this.parentElement) {
      const idx = this.parentElement.childNodesList.indexOf(this);
      if (idx >= 0) this.parentElement.childNodesList.splice(idx, 1);
      this.parentElement = null;
    }
  }

  contains(node: FakeNode | null): boolean {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  matches(selector: string): boolean {
    for (const part of selector.split(",").map((s) => s.trim())) {
      if (part === "textarea" && this.tagName === "TEXTAREA") return true;
      if (part === "p" && this.tagName === "P") return true;
      if (part === "[data-prompt-editor]" && this.attrs.has("data-prompt-editor")) return true;
      if (part === ".pill-close" && this.attrs.get("class")?.includes("pill-close")) return true;
      if (part === '[data-testid^="workspace-pane-"]' && (this.attrs.get("data-testid") ?? "").startsWith("workspace-pane-")) {
        return true;
      }
      if (part === '[data-testid^="workspace-tab-agent_"][aria-selected="true"]') {
        if (
          (this.attrs.get("data-testid") ?? "").startsWith("workspace-tab-agent_") &&
          this.attrs.get("aria-selected") === "true"
        ) {
          return true;
        }
      }
      if (part === '[data-testid^="workspace-tab-agent_"]') {
        if ((this.attrs.get("data-testid") ?? "").startsWith("workspace-tab-agent_")) return true;
      }
      if (part === '[data-testid^="omni-quote-side-chat-"]') {
        if ((this.attrs.get("data-testid") ?? "").startsWith("omni-quote-side-chat-")) return true;
      }
    }
    return false;
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  getClientRects(): Rect[] {
    return this.rect.width > 0 && this.rect.height > 0 ? [this.rect] : [];
  }

  getBoundingClientRect(): Rect {
    return this.rect;
  }

  attachShadow(): FakeShadowRoot {
    this.shadowRoot = new FakeShadowRoot();
    return this.shadowRoot;
  }

  focus(): void {
    this.focused = true;
  }
}

interface TestHarness {
  body: FakeElement;
  pane: FakeElement;
  flushRaf(): void;
  setActiveElement(el: FakeElement | null): void;
  setSelection(sel: unknown): void;
  setHitElement(el: FakeElement | null): void;
  triggerMutation(): void;
  observerState: { mutationObserved: number; mutationDisconnected: number; resizeDisconnected: number };
  restore(): void;
}

function createDomHarness(): TestHarness {
  const g = globalThis as Record<string, unknown>;
  const prev = {
    window: g.window,
    document: g.document,
    ResizeObserver: g.ResizeObserver,
    MutationObserver: g.MutationObserver,
  };

  const body = new FakeElement("body");
  body.style.backgroundColor = "rgb(24, 24, 27)";

  const pane = new FakeElement("div");
  pane.setAttribute("data-testid", "workspace-pane-main");
  pane.style.backgroundColor = "rgb(30, 30, 34)";
  body.appendChild(pane);

  const agentTab = new FakeElement("div");
  agentTab.setAttribute("data-testid", "workspace-tab-agent_agent-1");
  agentTab.setAttribute("aria-selected", "true");
  agentTab.rect = { left: 10, top: 10, right: 120, bottom: 32, width: 110, height: 22 };
  pane.appendChild(agentTab);

  let activeElement: FakeElement | null = null;
  let selection: unknown = null;
  let hitOverride: FakeElement | null | undefined;
  let rafQueue: Array<() => void> = [];
  let mutationCb: (() => void) | null = null;
  const observerState = { mutationObserved: 0, mutationDisconnected: 0, resizeDisconnected: 0 };

  const docTarget = new FakeNode(9);
  const winTarget = new FakeNode(0);

  const fakeDocument = {
    body,
    get activeElement() {
      return activeElement;
    },
    addEventListener: docTarget.addEventListener.bind(docTarget),
    removeEventListener: docTarget.removeEventListener.bind(docTarget),
    dispatchEvent: docTarget.dispatchEvent.bind(docTarget),
    elementFromPoint(_x: number, _y: number) {
      return hitOverride ?? null;
    },
    querySelector(sel: string) {
      return body.querySelector(sel);
    },
    querySelectorAll(sel: string) {
      return body.querySelectorAll(sel);
    },
    createElement(tag: string) {
      return new FakeElement(tag);
    },
  };

  const fakeWindow = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: winTarget.addEventListener.bind(winTarget),
    removeEventListener: winTarget.removeEventListener.bind(winTarget),
    dispatchEvent: winTarget.dispatchEvent.bind(winTarget),
    getSelection() {
      return selection;
    },
    getComputedStyle(el: FakeElement) {
      return el.style;
    },
    setTimeout(fn: () => void) {
      rafQueue.push(fn);
      return rafQueue.length;
    },
    clearTimeout() {},
    requestAnimationFrame(fn: () => void) {
      rafQueue.push(fn);
      return rafQueue.length;
    },
    cancelAnimationFrame() {},
    btoa(s: string) {
      return Buffer.from(s, "binary").toString("base64");
    },
  };

  class FakeResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {
      observerState.resizeDisconnected += 1;
    }
  }

  class FakeMutationObserver {
    constructor(cb: () => void) {
      mutationCb = cb;
    }
    observe() {
      observerState.mutationObserved += 1;
    }
    disconnect() {
      observerState.mutationDisconnected += 1;
    }
  }

  g.window = fakeWindow;
  g.document = fakeDocument;
  g.ResizeObserver = FakeResizeObserver;
  g.MutationObserver = FakeMutationObserver;

  return {
    body,
    pane,
    observerState,
    flushRaf() {
      const pending = rafQueue;
      rafQueue = [];
      for (const fn of pending) fn();
    },
    setActiveElement(el) {
      activeElement = el;
    },
    setSelection(sel) {
      selection = sel;
    },
    setHitElement(el) {
      hitOverride = el;
    },
    triggerMutation() {
      mutationCb?.();
    },
    restore() {
      g.window = prev.window;
      g.document = prev.document;
      g.ResizeObserver = prev.ResizeObserver;
      g.MutationObserver = prev.MutationObserver;
    },
  };
}

function createRegistry(onRemoveLine: (agentId: string | null, lineIndex: number) => void): WebQuoteRegistry {
  const member: WebQuoteMember = {
    owns: (id) => id === "agent-1" || id === null,
    quote: async () => true,
    removeLine: async (agentId, lineIndex) => {
      onRemoveLine(agentId, lineIndex);
      return true;
    },
    annotate: async () => 1,
    openSideChat: async () => true,
    copy: async () => {},
    settings: () => resolveSettings({}),
    followUps: () => [],
    t: (key) => key,
    refresh: () => {},
  };
  return {
    owner: (id) => (member.owns(id) ? member : null),
    anyMember: () => member,
    onChange: () => () => {},
  };
}

test("installWebSelectionBar renders quote pills for Paseo 0.23+ [data-prompt-editor] composers", async () => {
  const { installWebSelectionBar } = await import("../client/web");
  const harness = createDomHarness();
  const removedCalls: Array<{ agentId: string | null; lineIndex: number }> = [];

  try {
    const editor = new FakeElement("div");
    editor.setAttribute("data-prompt-editor", "");
    editor.setAttribute("contenteditable", "true");
    editor.style.setProperty("font-size", "14px");
    editor.style.setProperty("line-height", "20px");
    editor.style.setProperty("padding-left", "0px");
    editor.style.setProperty("padding-right", "8px");
    editor.rect = { left: 100, top: 500, right: 500, bottom: 580, width: 400, height: 80 };
    editor.clientWidth = 400;
    editor.clientHeight = 80;

    const p0 = new FakeElement("p");
    const p0Text = new FakeTextNode("> src/app.ts:10-12 · export function run()");
    p0.appendChild(p0Text);
    p0.rect = { left: 100, top: 500, right: 492, bottom: 520, width: 392, height: 20 };

    const p1 = new FakeElement("p");
    const p1Text = new FakeTextNode("> Quoted assistant explanation…");
    p1.appendChild(p1Text);
    p1.rect = { left: 100, top: 520, right: 492, bottom: 540, width: 392, height: 20 };

    const p2 = new FakeElement("p");
    p2.rect = { left: 100, top: 540, right: 492, bottom: 560, width: 392, height: 20 };

    editor.appendChild(p0);
    editor.appendChild(p1);
    editor.appendChild(p2);
    harness.pane.appendChild(editor);

    // elementFromPoint hits a child <p> inside [data-prompt-editor], which must count as unoccluded.
    harness.setHitElement(p0);
    // Caret sits on the reply paragraph p2 below both quotes.
    harness.setActiveElement(editor);
    harness.setSelection({
      isCollapsed: true,
      rangeCount: 1,
      getRangeAt: () => ({
        startContainer: p2,
        endContainer: p2,
        commonAncestorContainer: p2,
        startOffset: 0,
        endOffset: 0,
        collapsed: true,
      }),
    });

    const teardown = installWebSelectionBar(
      createRegistry((agentId, lineIndex) => removedCalls.push({ agentId, lineIndex })),
    );
    harness.flushRaf();

    const overlayHost = harness.body.children.find(
      (el) => el.getAttribute("data-omni-quote-composer-overlay") !== null,
    );
    assert.ok(overlayHost?.shadowRoot, "composer overlay host should be mounted");
    const layer = overlayHost.shadowRoot.layer;

    assert.match(layer.innerHTML, /pill-chip mono">src\/app\.ts:10-12<\/span>/);
    assert.match(layer.innerHTML, /export function run\(\)/);
    assert.match(layer.innerHTML, /Quoted assistant explanation…/);
    assert.doesNotMatch(layer.innerHTML, /#818cf8|#4f46e5|129,\s*140,\s*248|79,\s*70,\s*229/i);
    assert.equal(harness.observerState.mutationObserved, 1);

    // Caret-aware: moving the caret into p0 hides p0's pill while keeping p1's pill visible.
    harness.setSelection({
      isCollapsed: true,
      rangeCount: 1,
      getRangeAt: () => ({
        startContainer: p0Text,
        endContainer: p0Text,
        commonAncestorContainer: p0Text,
        startOffset: 4,
        endOffset: 4,
        collapsed: true,
      }),
    });
    harness.triggerMutation();
    harness.flushRaf();

    assert.doesNotMatch(layer.innerHTML, /src\/app\.ts:10-12/);
    assert.match(layer.innerHTML, /Quoted assistant explanation…/);

    // Clicking the close button on p1's pill removes line index 1 for agent-1.
    const pillIdMatch = /data-pill-id="(p\d+)"/.exec(layer.innerHTML);
    assert.ok(pillIdMatch, "remaining pill should have a data-pill-id");
    const fakeCloseBtn = new FakeElement("button");
    fakeCloseBtn.setAttribute("class", "pill-close");
    fakeCloseBtn.setAttribute("data-pill-id", pillIdMatch[1]!);
    layer.dispatchEvent({
      type: "click",
      target: fakeCloseBtn,
      defaultPrevented: false,
      preventDefault() {},
      stopPropagation() {},
    });
    assert.deepEqual(removedCalls, [{ agentId: "agent-1", lineIndex: 1 }]);

    // Modal/popover occlusion guard: an external overlay covering the editor hides all pills.
    const modalBackdrop = new FakeElement("div");
    harness.body.appendChild(modalBackdrop);
    harness.setHitElement(modalBackdrop);
    harness.triggerMutation();
    harness.flushRaf();
    assert.equal(layer.innerHTML, "");

    // Read-only [data-prompt-editor] must be ignored even when unoccluded.
    harness.setHitElement(p1);
    editor.setAttribute("aria-readonly", "true");
    harness.triggerMutation();
    harness.flushRaf();
    assert.equal(layer.innerHTML, "");

    teardown();
    assert.ok(harness.observerState.mutationDisconnected >= 1);
    assert.equal(harness.observerState.resizeDisconnected, 1);
    assert.equal(overlayHost.isConnected, false);
  } finally {
    harness.restore();
  }
});

test("installWebSelectionBar preserves quote pills for legacy <textarea> composers", async () => {
  const { installWebSelectionBar } = await import("../client/web");
  const harness = createDomHarness();

  try {
    const ta = new FakeElement("textarea");
    ta.value = "> Legacy quote line…\nmy reply";
    ta.selectionStart = ta.value.length;
    ta.selectionEnd = ta.value.length;
    ta.style.setProperty("font-size", "14px");
    ta.style.setProperty("line-height", "20px");
    ta.rect = { left: 100, top: 500, right: 500, bottom: 580, width: 400, height: 80 };
    ta.clientWidth = 400;
    ta.clientHeight = 80;
    harness.pane.appendChild(ta);

    harness.setHitElement(ta);
    harness.setActiveElement(ta);

    const teardown = installWebSelectionBar(createRegistry(() => {}));
    harness.flushRaf();

    const overlayHost = harness.body.children.find(
      (el) => el.getAttribute("data-omni-quote-composer-overlay") !== null,
    );
    assert.ok(overlayHost?.shadowRoot);
    assert.match(overlayHost.shadowRoot.layer.innerHTML, /Legacy quote line…/);

    teardown();
  } finally {
    harness.restore();
  }
});
