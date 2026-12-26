import assert from "node:assert/strict";
import test from "node:test";
import {
  parseQuotedUserMessage,
  QuotedMessageDataSchema,
} from "../shared/quote-message";

test("parseQuotedUserMessage returns null for ordinary messages", () => {
  assert.equal(parseQuotedUserMessage(""), null);
  assert.equal(parseQuotedUserMessage("   \n  "), null);
  assert.equal(parseQuotedUserMessage("Hello, can you help me refactor this?"), null);
  assert.equal(parseQuotedUserMessage(">= 10 items should be handled"), null);
  assert.equal(parseQuotedUserMessage("```ts\nconst x = 1;\n```\n\nWhat does this do?"), null);
  assert.equal(parseQuotedUserMessage("Some intro\n\n> quoted later\n\nmore text"), null);
});

test("parseQuotedUserMessage parses single prose blockquote with reply", () => {
  const result = parseQuotedUserMessage("> line 1\n> line 2\n\nCan you explain this?");
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.summary, null);
  assert.equal(result.segments.length, 1);

  const seg = result.segments[0]!;
  assert.equal(seg.sourceKind, "prose");
  assert.equal(seg.quoteText, "line 1\nline 2");
  assert.equal(seg.isCode, false);
  assert.equal(seg.language, null);
  assert.equal(seg.caption, null);
  assert.equal(seg.filePath, null);
  assert.equal(seg.lineStart, null);
  assert.equal(seg.lineEnd, null);
  assert.equal(seg.lineCount, 2);
  assert.equal(seg.collapsible, false);
  assert.equal(seg.reply, "Can you explain this?");
});

test("parseQuotedUserMessage handles quote-only messages without reply", () => {
  const result = parseQuotedUserMessage("> Just a quoted line");
  assert.ok(result);
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0]!.quoteText, "Just a quoted line");
  assert.equal(result.segments[0]!.reply, null);
});

test("parseQuotedUserMessage parses file-captioned fenced code block with line range", () => {
  const raw = "> src/app.ts:12-20\n```ts\nconst x = 1;\nconst y = 2;\n```\n\nWhy is x mutable?";
  const result = parseQuotedUserMessage(raw);
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.segments.length, 1);

  const seg = result.segments[0]!;
  assert.equal(seg.sourceKind, "file");
  assert.equal(seg.filePath, "src/app.ts");
  assert.equal(seg.lineStart, 12);
  assert.equal(seg.lineEnd, 20);
  assert.equal(seg.language, "ts");
  assert.equal(seg.isCode, true);
  assert.equal(seg.quoteText, "const x = 1;\nconst y = 2;");
  assert.equal(seg.reply, "Why is x mutable?");
});

test("parseQuotedUserMessage parses single-line captioned file quote", () => {
  const raw = "> src/utils/math.ts:42\n>\n> `return a + b;`\n\nCheck overflow here";
  const result = parseQuotedUserMessage(raw);
  assert.ok(result);
  const seg = result.segments[0]!;
  assert.equal(seg.sourceKind, "file");
  assert.equal(seg.filePath, "src/utils/math.ts");
  assert.equal(seg.lineStart, 42);
  assert.equal(seg.lineEnd, null);
  assert.equal(seg.isCode, true);
  assert.equal(seg.quoteText, "return a + b;");
  assert.equal(seg.reply, "Check overflow here");
});

test("parseQuotedUserMessage parses English and Chinese terminal-captioned console blocks", () => {
  const enRaw = "> Terminal: bash\n```console\n$ npm test\nFAIL tests/app.test.ts\n```\n\nFix this failure";
  const enRes = parseQuotedUserMessage(enRaw);
  assert.ok(enRes);
  assert.equal(enRes.segments[0]!.sourceKind, "terminal");
  assert.equal(enRes.segments[0]!.caption, "Terminal: bash");
  assert.equal(enRes.segments[0]!.language, "console");
  assert.equal(enRes.segments[0]!.isCode, true);
  assert.equal(enRes.segments[0]!.quoteText, "$ npm test\nFAIL tests/app.test.ts");
  assert.equal(enRes.segments[0]!.reply, "Fix this failure");

  const zhRaw = "> 终端：bash\n```console\nError: ENOENT\n```\n\n帮我排查一下";
  const zhRes = parseQuotedUserMessage(zhRaw);
  assert.ok(zhRes);
  assert.equal(zhRes.segments[0]!.sourceKind, "terminal");
  assert.equal(zhRes.segments[0]!.caption, "终端：bash");
  assert.equal(zhRes.segments[0]!.language, "console");
  assert.equal(zhRes.segments[0]!.isCode, true);
  assert.equal(zhRes.segments[0]!.quoteText, "Error: ENOENT");
  assert.equal(zhRes.segments[0]!.reply, "帮我排查一下");
});

test("parseQuotedUserMessage parses plain fenced code block when accompanied by blockquote or separator", () => {
  const withQuote = "> Compare with this:\n\n```ts\nconst a = 1;\n```\n\nWhich is safer?";
  const res1 = parseQuotedUserMessage(withQuote);
  assert.ok(res1);
  assert.equal(res1.segments.length, 2);
  assert.equal(res1.segments[0]!.sourceKind, "prose");
  assert.equal(res1.segments[1]!.sourceKind, "code");
  assert.equal(res1.segments[1]!.language, "ts");
  assert.equal(res1.segments[1]!.reply, "Which is safer?");

  const withRule = "```py\nprint('hi')\n```\n\n---\n\nPlease review this snippet";
  const res2 = parseQuotedUserMessage(withRule);
  assert.ok(res2);
  assert.equal(res2.segments.length, 1);
  assert.equal(res2.segments[0]!.sourceKind, "code");
  assert.equal(res2.segments[0]!.language, "py");
  assert.equal(res2.summary, "Please review this snippet");
});

test("parseQuotedUserMessage parses multi-quote review batches with --- separator and trailing summary", () => {
  const batch = [
    "> src/a.ts:1-3\n```ts\nconst a = 1;\n---\nconst b = 2;\n```\n\nRename a",
    "> Terminal: zsh\n```console\nnpm run build\n```\n\nCheck warning",
    "Please address both notes above.",
  ].join("\n\n---\n\n");

  const result = parseQuotedUserMessage(batch);
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.segments.length, 2);
  assert.equal(result.segments[0]!.sourceKind, "file");
  assert.equal(result.segments[0]!.filePath, "src/a.ts");
  assert.equal(result.segments[0]!.quoteText, "const a = 1;\n---\nconst b = 2;");
  assert.equal(result.segments[0]!.reply, "Rename a");
  assert.equal(result.segments[1]!.sourceKind, "terminal");
  assert.equal(result.segments[1]!.reply, "Check warning");
  assert.equal(result.summary, "Please address both notes above.");
});

test("parseQuotedUserMessage computes collapse metadata for long multi-line and long single-line quotes", () => {
  const multiLine = "> line 1\n> line 2\n> line 3\n> line 4\n\nThoughts?";
  const resMulti = parseQuotedUserMessage(multiLine);
  assert.ok(resMulti);
  assert.equal(resMulti.segments[0]!.lineCount, 4);
  assert.equal(resMulti.segments[0]!.collapsible, true);

  const longSingle = `> ${"a".repeat(185)}\n\nSummarize`;
  const resLong = parseQuotedUserMessage(longSingle);
  assert.ok(resLong);
  assert.equal(resLong.segments[0]!.lineCount, 1);
  assert.equal(resLong.segments[0]!.charCount, 185);
  assert.equal(resLong.segments[0]!.collapsible, true);

  const shortThree = "> one\n> two\n> three";
  const resShort = parseQuotedUserMessage(shortThree);
  assert.ok(resShort);
  assert.equal(resShort.segments[0]!.lineCount, 3);
  assert.equal(resShort.segments[0]!.collapsible, false);
});
