import assert from "node:assert/strict";
import test from "node:test";
import {
  createAnnotationItem,
  decodeAnnotationItem,
  formatOriginTitle,
  mergeAnnotationsToMarkdown,
  updateAnnotationComment,
} from "../shared/annotation";

test("createAnnotationItem and decodeAnnotationItem round-trip file origin and comment", () => {
  const item = createAnnotationItem({
    id: "ann-1",
    quote: "> src/index.ts:10-14\n```ts\nreturn ok;\n```",
    comment: "Handle null case",
    preview: "return ok;",
    origin: { kind: "file", path: "src/index.ts", lineStart: 10, lineEnd: 14, language: "ts" },
  });

  assert.equal(item.title, "src/index.ts:10-14");
  assert.equal(item.subtitle, "Handle null case");
  assert.equal(item.resourceType, "quote");

  const decoded = decodeAnnotationItem(item);
  assert.equal(decoded.id, "ann-1");
  assert.equal(decoded.comment, "Handle null case");
  assert.equal(decoded.preview, "return ok;");
  assert.deepEqual(decoded.origin, {
    kind: "file",
    path: "src/index.ts",
    lineStart: 10,
    lineEnd: 14,
    language: "ts",
  });
});

test("updateAnnotationComment updates comment cleanly without duplicating quote", () => {
  const original = createAnnotationItem({
    id: "ann-2",
    quote: "> Original excerpt",
    comment: "First note",
    preview: "Original excerpt",
    origin: { kind: "chat", agentId: "agent-1" },
  });
  const edited = updateAnnotationComment(original, "Updated note");
  const decoded = decodeAnnotationItem(edited);
  assert.equal(decoded.quote, "> Original excerpt");
  assert.equal(decoded.comment, "Updated note");
  assert.equal(edited.text, "> Original excerpt\n\nUpdated note");

  const cleared = updateAnnotationComment(edited, "");
  assert.equal(cleared.subtitle, undefined);
  assert.equal(cleared.text, "> Original excerpt");
});

test("mergeAnnotationsToMarkdown separates queued notes with horizontal rules", () => {
  const a = createAnnotationItem({
    id: "a",
    quote: "> First",
    comment: "Fix A",
    preview: "First",
    origin: { kind: "chat" },
  });
  const b = createAnnotationItem({
    id: "b",
    quote: "> Second",
    comment: "",
    preview: "Second",
    origin: { kind: "terminal", name: "bash" },
  });
  assert.equal(mergeAnnotationsToMarkdown([a, b]), "> First\n\nFix A\n\n---\n\n> Second");
  assert.equal(formatOriginTitle({ kind: "terminal", name: "bash" }, "out"), "Terminal: bash");
});
