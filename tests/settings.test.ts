import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SHORTCUTS,
  hasShortcutConflict,
  normalizeShortcutKey,
  omniQuoteSettings,
  resolveSettings,
  resolveShortcuts,
  usableFollowUps,
} from "../shared/settings";

test("resolveSettings defaults preserve strict visual restraint", () => {
  const s = resolveSettings({});
  assert.equal(s.enableSelectionBar, true);
  assert.equal(s.enableAnnotations, true);
  assert.equal(s.showPhrasesInline, false);
  assert.equal(s.desktopSheetEntry, "none");
  assert.equal(s.renderQuoteCards, true);
  assert.equal(s.compactQuotePreview, true);
  assert.equal(s.quoteInsertMode, "inline");
  assert.equal(omniQuoteSettings.schema.parse({}).compactQuotePreview, true);
  // Legacy saved quoteInsertMode values continue to parse without error.
  assert.equal(omniQuoteSettings.schema.parse({ quoteInsertMode: "pill" }).quoteInsertMode, "pill");
  assert.equal(omniQuoteSettings.schema.parse({ quoteInsertMode: "inline" }).quoteInsertMode, "inline");
  assert.equal(s.sideChat.enabled, true);
  assert.equal(s.sideChat.reuseExisting, true);
  assert.equal(s.sideChat.contextCharBudget, 60_000);
  assert.deepEqual(s.shortcuts, DEFAULT_SHORTCUTS);
});

test("normalizeShortcutKey extracts last alphabetic character lowercase", () => {
  assert.equal(normalizeShortcutKey("qA"), "a");
  assert.equal(normalizeShortcutKey(" S "), "s");
  assert.equal(normalizeShortcutKey("123"), "");
  assert.equal(normalizeShortcutKey(""), "");
});

test("hasShortcutConflict detects colliding keys only when enabled", () => {
  assert.equal(hasShortcutConflict(resolveShortcuts({ quoteKey: "q", annotateKey: "a", sideChatKey: "s" })), false);
  assert.equal(hasShortcutConflict(resolveShortcuts({ quoteKey: "q", annotateKey: "q", sideChatKey: "s" })), true);
  assert.equal(
    hasShortcutConflict(resolveShortcuts({ enabled: false, quoteKey: "q", annotateKey: "q" })),
    false,
  );
});

test("usableFollowUps trims, drops empty entries, and caps at 9", () => {
  const input = Array.from({ length: 12 }, (_, i) => ({ label: ` L${i} `, text: ` T${i} ` }));
  input.unshift({ label: "   ", text: "ignored" });
  const out = usableFollowUps(input);
  assert.equal(out.length, 9);
  assert.deepEqual(out[0], { label: "L0", text: "T0" });
});
