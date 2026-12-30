import assert from "node:assert/strict";
import test from "node:test";
import {
  joinBlocks,
  parseInline,
  splitBlocks,
  splitCodeLines,
  splitSentences,
  toBlockquote,
} from "../client/blocks";

test("splitBlocks parses headings, nested lists, code blocks, and quotes", () => {
  const md = [
    "# Title",
    "",
    "Paragraph one. Sentence two.",
    "",
    "- Parent item",
    "  - Child item",
    "",
    "```ts",
    "const a = 1;",
    "const b = 2;",
    "const c = 3;",
    "const d = 4;",
    "```",
  ].join("\n");

  const blocks = splitBlocks(md);
  assert.equal(blocks.length, 5);
  assert.equal(blocks[0]!.kind, "heading");
  assert.equal(blocks[1]!.kind, "text");
  assert.equal(blocks[2]!.kind, "list");
  assert.equal(blocks[2]!.depth, 0);
  assert.equal(blocks[3]!.kind, "list");
  assert.equal(blocks[3]!.depth, 1);
  assert.equal(blocks[4]!.kind, "code");
  assert.equal(blocks[4]!.lang, "ts");
});

test("splitSentences splits English and Chinese prose cleanly", () => {
  const blocks = splitBlocks("第一句内容。第二句内容！第三句？");
  const sentences = splitSentences(blocks[0]!, "g1");
  assert.equal(sentences.length, 3);
  assert.equal(joinBlocks([sentences[0]!, sentences[1]!]), "第一句内容。第二句内容！");

  const enBlocks = splitBlocks("Use e.g. Dr. Smith's parser for 1. It handles 3.14 cleanly. Next sentence!");
  const enSentences = splitSentences(enBlocks[0]!, "g2");
  assert.equal(enSentences.length, 2);
  assert.equal(enSentences[0]!.body, "Use e.g. Dr. Smith's parser for 1. It handles 3.14 cleanly.");
  assert.equal(enSentences[1]!.body, "Next sentence!");
});

test("splitCodeLines and joinBlocks re-fence contiguous picked lines", () => {
  const [codeBlock] = splitBlocks("```ts\n  const a = 1;\n  const b = 2;\n  const c = 3;\n```");
  const lines = splitCodeLines(codeBlock!, "code-1");
  assert.equal(lines.length, 3);
  const joined = joinBlocks([lines[0]!, lines[1]!]);
  assert.equal(joined, "```ts\nconst a = 1;\nconst b = 2;\n```");
});

test("joinBlocks normalizes indentation on isolated nested list items", () => {
  const blocks = splitBlocks("- Parent\n  - Child A\n    - Grandchild");
  const joined = joinBlocks([blocks[1]!, blocks[2]!]);
  assert.equal(joined, "- Child A\n  - Grandchild");
});

test("parseInline handles bold, italic, code, strike, and links", () => {
  const runs = parseInline("See **bold**, `code`, ~~old~~, *em*, and [link](https://example.com)");
  assert.ok(runs.some((r) => r.kind === "bold" && r.text === "bold"));
  assert.ok(runs.some((r) => r.kind === "code" && r.text === "code"));
  assert.ok(runs.some((r) => r.kind === "strike" && r.text === "old"));
  assert.ok(runs.some((r) => r.kind === "italic" && r.text === "em"));
  assert.equal(toBlockquote("a\n\nb"), "> a\n>\n> b");
});
