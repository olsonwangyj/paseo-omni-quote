import assert from "node:assert/strict";
import test from "node:test";
import {
  appendQuoteToPrompt,
  buildChatHistory,
  buildSideChatInstructions,
  displayWidth,
  formatCompactQuote,
  formatQuote,
  formatSideChatMessage,
  formatSideSelection,
  historyLine,
  quotePreview,
  removePromptLine,
  sideChatTitle,
  wrapFencedCode,
} from "../shared/format";

test("formatQuote formats prose as blockquote and preserves blank lines", () => {
  const out = formatQuote({ text: "First line\n\nSecond line  ", code: null });
  assert.equal(out, "> First line\n>\n> Second line");
});

test("formatQuote wraps multi-line code in fenced block with language and caption", () => {
  const out = formatQuote({
    text: "const a = 1;\nconst b = 2;",
    code: { language: "ts" },
    caption: "src/app.ts:10-11",
  });
  assert.equal(out, "> src/app.ts:10-11\n```ts\nconst a = 1;\nconst b = 2;\n```");
});

test("formatQuote does not double-fence already fenced code", () => {
  const fenced = "```ts\nconst x = 1;\n```";
  const out = formatQuote({ text: fenced, code: { language: "ts" } });
  assert.equal(out, fenced);
});

test("formatQuote keeps single-line code as inline backtick blockquote", () => {
  const out = formatQuote({ text: "npm run typecheck", code: { language: "bash" } });
  assert.equal(out, "> `npm run typecheck`");
});

test("wrapFencedCode expands backtick length when inner code contains triple backticks", () => {
  const out = wrapFencedCode("```md\nhello\n```", "markdown");
  assert.equal(out, "````markdown\n```md\nhello\n```\n````");
});

test("formatCompactQuote produces a single-line ellipsized quote for chat, file, terminal, and CJK", () => {
  const shortProse = formatCompactQuote({ text: "Short prose excerpt", code: null });
  assert.equal(shortProse, "> Short prose excerpt");
  assert.equal(shortProse.includes("\n"), false);

  const longProse = formatCompactQuote({
    text: "> The backoff helper in src/retry.ts computes exponential delays with jitter and aborts immediately when the signal fires.",
    code: null,
  });
  assert.ok(longProse.startsWith("> "));
  assert.ok(longProse.endsWith("…"));
  assert.equal(longProse.includes("\n"), false);
  assert.ok(displayWidth(longProse.slice(2)) <= 52);

  const fileQuote = formatCompactQuote({
    text: "```ts\nexport function computeBackoff(attempt: number, baseMs: number) {\n  return baseMs * 2 ** attempt;\n}\n```",
    code: { language: "ts" },
    caption: "src/retry.ts:18-24",
  });
  assert.ok(fileQuote.startsWith("> src/retry.ts:18-24 · export function computeBackoff"));
  assert.ok(fileQuote.endsWith("…"));
  assert.equal(fileQuote.includes("\n"), false);

  const terminalQuote = formatCompactQuote({
    text: "FAIL tests/retry.test.ts > aborts immediately when signal is aborted before retry",
    code: { language: "console" },
    caption: "Terminal: test",
  });
  assert.ok(terminalQuote.startsWith("> Terminal: test · FAIL tests/retry.test.ts > "));
  assert.ok(terminalQuote.endsWith("…"));
  assert.equal(terminalQuote.includes("\n"), false);

  const cjkQuote = formatCompactQuote({
    text: "这是一个非常长的中文引用段落，用来验证宽字符按双倍宽度计算并正确使用省略号截断，避免撑爆输入框。",
    code: null,
  });
  assert.ok(cjkQuote.startsWith("> "));
  assert.ok(cjkQuote.endsWith("…"));
  assert.equal(cjkQuote.includes("\n"), false);
  assert.ok(displayWidth(cjkQuote.slice(2)) <= 52);

  // Very long file path still preserves full origin and a readable excerpt
  const longPath = "packages/workspace/src/components/composer/very-long-file-name.tsx:100-142";
  const longPathQuote = formatCompactQuote({
    text: "const result = computeSomethingVeryImportant(input);",
    code: { language: "tsx" },
    caption: longPath,
  });
  assert.ok(longPathQuote.startsWith(`> ${longPath} · `));
  assert.ok(longPathQuote.endsWith("…"));
  assert.equal(longPathQuote.includes("\n"), false);
});

test("appendQuoteToPrompt stacks 1 quote per line and lands on a fresh line", () => {
  assert.equal(appendQuoteToPrompt("", "> q1"), "> q1\n");
  assert.equal(appendQuoteToPrompt("> q1\n", "> q2"), "> q1\n> q2\n");
  assert.equal(
    appendQuoteToPrompt("> q1\nmy description", "> q2"),
    "> q1\nmy description\n> q2\n",
  );
  assert.equal(appendQuoteToPrompt("", "> q1", "Explain?"), "> q1\nExplain?");
  assert.equal(appendQuoteToPrompt("Draft", "> hello", "Explain?"), "Draft\n> hello\nExplain?");
});

test("removePromptLine removes a single quote line and cleans orphaned blank lines", () => {
  assert.equal(removePromptLine("> q1\n", 0), "");
  assert.equal(removePromptLine("> q1", 0), "");
  assert.equal(removePromptLine("> q1\n> q2\n", 0), "> q2\n");
  assert.equal(removePromptLine("> q1\n> q2\n", 1), "> q1\n");
  assert.equal(removePromptLine("> q1\nmy note\n> q2\n", 0), "my note\n> q2\n");
  assert.equal(removePromptLine("> q1\nmy note\n> q2\n", 2), "> q1\nmy note\n");
  assert.equal(removePromptLine("> q1\n\nmy note", 0), "my note");
  assert.equal(removePromptLine("intro\n\n> q1\n\noutro", 2), "intro\n\noutro");
});

test("formatSideChatMessage formats numbered selections and escapes heading collisions", () => {
  const msg = formatSideChatMessage(["> alpha", "# Heading inside selection"], "Why?");
  assert.match(msg, /# Selected text:/);
  assert.match(msg, /## Selection 1\nalpha/);
  assert.match(msg, /## Selection 2 \(text\)\n"\\u0023 Heading inside selection"/);
  assert.match(msg, /## My request:\nWhy\?$/);
});

test("formatSideSelection attaches caption and avoids double-fencing", () => {
  const out = formatSideSelection({
    text: "line1\nline2",
    code: { language: "console" },
    caption: "Terminal: bash",
  });
  assert.equal(out, "Terminal: bash\n```console\nline1\nline2\n```");
});

test("quotePreview strips blockquote markers, fences, and inline markdown", () => {
  assert.equal(quotePreview("> **Bold** and `code`"), "Bold and code");
  assert.equal(quotePreview("```ts\nconst x = 1;\n```"), "const x = 1;");
});

test("buildChatHistory respects budget and omits earlier lines when over budget", () => {
  const lines = Array.from({ length: 40 }, (_, i) => `[User] Message ${i} ${"x".repeat(80)}`);
  const out = buildChatHistory(lines, { title: "Main", cwd: "/repo" }, 2_000);
  assert.ok(out);
  assert.match(out, /\[Earlier chat history omitted\]/);
  assert.match(out, /Message 39/);
  assert.ok(out.length <= 2_050);
});

test("historyLine formats user, assistant, and tool_call items", () => {
  assert.equal(historyLine({ type: "user_message", text: "Hi" }), "[User] Hi");
  assert.equal(historyLine({ type: "assistant_message", text: "Hello" }), "[Assistant] Hello");
  assert.equal(
    historyLine({ type: "tool_call", detail: { type: "shell", command: "npm test" } }),
    "[Shell] npm test",
  );
  assert.equal(historyLine({ type: "unknown" }), null);
});

test("buildSideChatInstructions toggles read-only guidance and sideChatTitle localizes", () => {
  assert.match(buildSideChatInstructions(true), /Do not modify files/);
  assert.doesNotMatch(buildSideChatInstructions(false), /Do not modify files/);
  assert.equal(sideChatTitle("Explain this", "en"), "Side chat: Explain this");
  assert.equal(sideChatTitle("解释一下", "zh-CN"), "旁路问：解释一下");
});
