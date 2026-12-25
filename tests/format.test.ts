import assert from "node:assert/strict";
import test from "node:test";
import {
  appendQuoteToPrompt,
  buildChatHistory,
  buildSideChatInstructions,
  formatQuote,
  formatSideChatMessage,
  formatSideSelection,
  historyLine,
  quotePreview,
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

test("appendQuoteToPrompt joins cleanly onto existing draft and adds trailing follow-up", () => {
  assert.equal(appendQuoteToPrompt("", "> hello"), "> hello\n\n");
  assert.equal(appendQuoteToPrompt("Draft", "> hello", "Explain?"), "Draft\n\n> hello\n\nExplain?");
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
