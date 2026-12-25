import assert from "node:assert/strict";
import test from "node:test";
import { buildOutlineEntry, collectReplies, mergeNewer, mergeOlder } from "../client/replies";

test("collectReplies groups prompts, intermediate steps, and final assistant message", () => {
  const replies = collectReplies([
    { turnId: "t1", timestamp: "2026-01-01T00:00:00Z", seqStart: 1, item: { type: "user_message", text: "Fix bug" } },
    { turnId: "t1", timestamp: "2026-01-01T00:00:01Z", seqStart: 2, item: { type: "assistant_message", messageId: "m1", text: "Checking files..." } },
    { turnId: "t1", timestamp: "2026-01-01T00:00:02Z", seqStart: 3, item: { type: "assistant_message", messageId: "m2", text: "Fixed the null deref." } },
  ]);

  assert.equal(replies.length, 1);
  assert.equal(replies[0]!.prompts.length, 1);
  assert.equal(replies[0]!.steps.length, 1);
  assert.equal(replies[0]!.final?.blocks[0]?.text, "Fixed the null deref.");
  assert.equal(buildOutlineEntry(replies[0]!).preview, "Fix bug");
});

test("mergeOlder and mergeNewer deduplicate by turn key", () => {
  const older = collectReplies([
    { turnId: "t0", timestamp: "2026-01-01T00:00:00Z", seqStart: 1, item: { type: "user_message", text: "Old" } },
  ]);
  const newer = collectReplies([
    { turnId: "t1", timestamp: "2026-01-01T00:01:00Z", seqStart: 2, item: { type: "user_message", text: "New" } },
  ]);
  const combined = mergeOlder(older, newer);
  assert.equal(combined.length, 2);
  const refreshed = mergeNewer(combined, newer);
  assert.equal(refreshed.length, 2);
});
