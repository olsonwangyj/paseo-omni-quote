import assert from "node:assert/strict";
import test from "node:test";
import {
  buildQuotedTimelineItemId,
  fnv1aHash,
  parseQuotedUserMessage,
  QuotedMessageDataSchema,
} from "../shared/quote-message";

test("parseQuotedUserMessage returns null for ordinary messages", () => {
  assert.equal(parseQuotedUserMessage(""), null);
  assert.equal(parseQuotedUserMessage("   \n  "), null);
  assert.equal(parseQuotedUserMessage("Hello, can you help me refactor this?"), null);
  assert.equal(parseQuotedUserMessage(">= 10 items should be handled"), null);
  assert.equal(parseQuotedUserMessage("```ts\nconst x = 1;\n```\n\nWhat does this do?"), null);
  assert.equal(parseQuotedUserMessage("a > b\nx >= y\n>= 3 retries"), null);
  assert.equal(
    parseQuotedUserMessage("Look at this:\n\n```md\n> not a real quote\n```\n\nThoughts?"),
    null,
  );
  assert.equal(parseQuotedUserMessage("    > indented code, not a quote"), null);
});

test("parseQuotedUserMessage keeps lead text before a quote", () => {
  const result = parseQuotedUserMessage("Some intro\n\n> quoted later\n\nmore text");
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.leadText, "Some intro");
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0]!.quoteText, "quoted later");
  assert.equal(result.segments[0]!.reply, "more text");
});

test("parseQuotedUserMessage parses single prose blockquote with reply", () => {
  const result = parseQuotedUserMessage("> line 1\n> line 2\n\nCan you explain this?");
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.leadText, null);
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


test("parseQuotedUserMessage parses interleaved quote/reply sequences without --- separators", () => {
  const result = parseQuotedUserMessage("> q1\n\nr1\n\n> q2\n\nr2");
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.leadText, null);
  assert.equal(result.summary, null);
  assert.equal(result.segments.length, 2);
  assert.equal(result.segments[0]!.quoteText, "q1");
  assert.equal(result.segments[0]!.reply, "r1");
  assert.equal(result.segments[1]!.quoteText, "q2");
  assert.equal(result.segments[1]!.reply, "r2");

  const three = parseQuotedUserMessage(
    "> first\n> still first\n\nreply A line 1\nreply A line 2\n\n> second\n> third? no, second\n\n> third\n\nreply C",
  );
  assert.ok(three);
  assert.equal(three.segments.length, 3);
  assert.equal(three.segments[0]!.quoteText, "first\nstill first");
  assert.equal(three.segments[0]!.reply, "reply A line 1\nreply A line 2");
  assert.equal(three.segments[1]!.reply, null);
  assert.equal(three.segments[2]!.quoteText, "third");
  assert.equal(three.segments[2]!.reply, "reply C");
});

test("parseQuotedUserMessage supports lead text followed by multiple quotes", () => {
  const raw = "帮我看下这两处：\n\n> quote 1\n\nreply 1\n\n> quote 2\n\nreply 2";
  const result = parseQuotedUserMessage(raw);
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.leadText, "帮我看下这两处：");
  assert.equal(result.segments.length, 2);
  assert.equal(result.segments[0]!.quoteText, "quote 1");
  assert.equal(result.segments[0]!.reply, "reply 1");
  assert.equal(result.segments[1]!.quoteText, "quote 2");
  assert.equal(result.segments[1]!.reply, "reply 2");
});

test("parseQuotedUserMessage accepts >text without a space and indented blockquotes", () => {
  const noSpace = parseQuotedUserMessage(">text without space\n>second line\n\nok?");
  assert.ok(noSpace);
  assert.equal(noSpace.segments.length, 1);
  assert.equal(noSpace.segments[0]!.quoteText, "text without space\nsecond line");
  assert.equal(noSpace.segments[0]!.reply, "ok?");

  const indented = parseQuotedUserMessage("  > indented quote\n  >\n  > more\n\nreply");
  assert.ok(indented);
  assert.equal(indented.segments[0]!.quoteText, "indented quote\n\nmore");
  assert.equal(indented.segments[0]!.reply, "reply");

  const captioned = parseQuotedUserMessage(">src/app.ts:3\n```ts\nlet a = 1;\n```\n\nWhy let?");
  assert.ok(captioned);
  assert.equal(captioned.segments[0]!.sourceKind, "file");
  assert.equal(captioned.segments[0]!.filePath, "src/app.ts");
  assert.equal(captioned.segments[0]!.lineStart, 3);
});

test("parseQuotedUserMessage never treats > lines inside reply code fences as quotes", () => {
  const raw = "> q1\n\nTry this:\n\n```md\n> inside fence\n```\n\n> q2\n\nr2";
  const result = parseQuotedUserMessage(raw);
  assert.ok(result);
  assert.equal(result.segments.length, 2);
  assert.equal(result.segments[0]!.quoteText, "q1");
  assert.equal(result.segments[0]!.reply, "Try this:\n\n```md\n> inside fence\n```");
  assert.equal(result.segments[1]!.quoteText, "q2");
  assert.equal(result.segments[1]!.reply, "r2");
});

test("parseQuotedUserMessage handles interleaved quotes inside --- batches with lead and summary", () => {
  const raw = [
    "Review notes:\n\n> a1\n\nfix a1\n\n> a2\n\nfix a2",
    "> b1\n\nfix b1",
    "Thanks!",
  ].join("\n\n---\n\n");
  const result = parseQuotedUserMessage(raw);
  assert.ok(result);
  assert.equal(QuotedMessageDataSchema.safeParse(result).success, true);
  assert.equal(result.leadText, "Review notes:");
  assert.deepEqual(
    result.segments.map((s) => [s.quoteText, s.reply]),
    [
      ["a1", "fix a1"],
      ["a2", "fix a2"],
      ["b1", "fix b1"],
    ],
  );
  assert.equal(result.summary, "Thanks!");
});

test("buildQuotedTimelineItemId produces distinct deterministic ids", () => {
  const byMessageId = buildQuotedTimelineItemId({ text: "> same", messageId: "m-1" });
  assert.equal(byMessageId, "quoted-m-1");
  assert.equal(buildQuotedTimelineItemId({ text: "> same", messageId: "m-1" }), byMessageId);
  assert.notEqual(buildQuotedTimelineItemId({ text: "> same", messageId: "m-2" }), byMessageId);

  const byClientId = buildQuotedTimelineItemId({ text: "> same", clientMessageId: "c-1" });
  assert.equal(byClientId, "quoted-c-1");
  assert.equal(
    buildQuotedTimelineItemId({ text: "> same", messageId: "m-9", clientMessageId: "c-1" }),
    "quoted-m-9",
  );

  const texts = ["> q1\n\nr1", "> q2\n\nr2", "> q1\n\nr2", "> q1", "> q1 ", "> 引用\n\n回复"];
  const ids = texts.map((text) => buildQuotedTimelineItemId({ text }));
  assert.equal(new Set(ids).size, texts.length);
  for (const id of ids) {
    assert.match(id, /^quoted-h[0-9a-z]+-[0-9a-z]+$/);
    assert.equal(id.includes("undefined"), false);
  }
  assert.deepEqual(
    texts.map((text) => buildQuotedTimelineItemId({ text })),
    ids,
  );
  assert.equal(fnv1aHash("hello"), fnv1aHash("hello"));
  assert.notEqual(fnv1aHash("hello"), fnv1aHash("hellp"));
});
