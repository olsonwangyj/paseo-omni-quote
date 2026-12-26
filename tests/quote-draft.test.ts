import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyDraftItems,
  composeDraftPayload,
  type QuoteDraftItem,
} from "../shared/quote-draft";
import { parseQuotedUserMessage, QuotedMessageDataSchema } from "../shared/quote-message";
import { createQuoteDraftStore, sendQuoteDrafts } from "../client/quote-draft-store";

function makeItem(
  overrides: Partial<QuoteDraftItem> & { id: string; quote: string },
): QuoteDraftItem {
  return {
    comment: "",
    preview: overrides.quote,
    origin: { kind: "chat", agentId: "agent-1" },
    ...overrides,
  };
}

test("composeDraftPayload handles empty queue and single item without comment + extraPrompt", () => {
  assert.equal(composeDraftPayload([]), "");
  assert.equal(composeDraftPayload([], "  hello  "), "hello");

  const single = makeItem({ id: "q1", quote: "> First passage" });
  assert.equal(composeDraftPayload([single]), "> First passage");

  const withExtra = composeDraftPayload([single], "  Can you explain this?  ");
  assert.equal(withExtra, "> First passage\n\nCan you explain this?");

  const parsed = parseQuotedUserMessage(withExtra);
  assert.ok(parsed);
  assert.equal(QuotedMessageDataSchema.safeParse(parsed).success, true);
  assert.equal(parsed.leadText, null);
  assert.equal(parsed.summary, null);
  assert.equal(parsed.segments.length, 1);
  assert.equal(parsed.segments[0]!.quoteText, "First passage");
  assert.equal(parsed.segments[0]!.reply, "Can you explain this?");
});

test("composeDraftPayload round-trips single commented item with and without extraPrompt", () => {
  const single = makeItem({
    id: "q1",
    quote: "> src/app.ts:12-15\n```ts\nconst x = 1;\n```",
    comment: "Make this readonly",
    origin: { kind: "file", path: "src/app.ts", lineStart: 12, lineEnd: 15, language: "ts" },
  });

  const withoutExtra = composeDraftPayload([single]);
  assert.equal(withoutExtra, "> src/app.ts:12-15\n```ts\nconst x = 1;\n```\n\nMake this readonly");
  const parsedNoExtra = parseQuotedUserMessage(withoutExtra);
  assert.ok(parsedNoExtra);
  assert.equal(QuotedMessageDataSchema.safeParse(parsedNoExtra).success, true);
  assert.equal(parsedNoExtra.segments.length, 1);
  assert.equal(parsedNoExtra.segments[0]!.sourceKind, "file");
  assert.equal(parsedNoExtra.segments[0]!.filePath, "src/app.ts");
  assert.equal(parsedNoExtra.segments[0]!.reply, "Make this readonly");
  assert.equal(parsedNoExtra.summary, null);

  const withExtra = composeDraftPayload([single], "Keep changes minimal.");
  assert.equal(
    withExtra,
    "> src/app.ts:12-15\n```ts\nconst x = 1;\n```\n\nMake this readonly\n\n---\n\nKeep changes minimal.",
  );
  const parsedWithExtra = parseQuotedUserMessage(withExtra);
  assert.ok(parsedWithExtra);
  assert.equal(QuotedMessageDataSchema.safeParse(parsedWithExtra).success, true);
  assert.equal(parsedWithExtra.segments.length, 1);
  assert.equal(parsedWithExtra.segments[0]!.reply, "Make this readonly");
  assert.equal(parsedWithExtra.summary, "Keep changes minimal.");
});

test("composeDraftPayload round-trips 2+ items with individual comments and optional trailing summary", () => {
  const items: QuoteDraftItem[] = [
    makeItem({
      id: "q1",
      quote: "> First quoted passage",
      comment: "Describe issue 1",
    }),
    makeItem({
      id: "q2",
      quote: "> Terminal: bash\n```console\nnpm test\n```",
      comment: "Why did this fail?",
      origin: { kind: "terminal", name: "bash" },
    }),
    makeItem({
      id: "q3",
      quote: "> Third quote without comment",
      comment: "   ",
    }),
  ];

  const noSummary = composeDraftPayload(items);
  const parsedNoSummary = parseQuotedUserMessage(noSummary);
  assert.ok(parsedNoSummary);
  assert.equal(QuotedMessageDataSchema.safeParse(parsedNoSummary).success, true);
  assert.equal(parsedNoSummary.leadText, null);
  assert.equal(parsedNoSummary.summary, null);
  assert.deepEqual(
    parsedNoSummary.segments.map((s) => [s.sourceKind, s.quoteText, s.reply]),
    [
      ["prose", "First quoted passage", "Describe issue 1"],
      ["terminal", "npm test", "Why did this fail?"],
      ["prose", "Third quote without comment", null],
    ],
  );

  const withSummary = composeDraftPayload(items, "Please handle all three together.");
  const parsedWithSummary = parseQuotedUserMessage(withSummary);
  assert.ok(parsedWithSummary);
  assert.equal(QuotedMessageDataSchema.safeParse(parsedWithSummary).success, true);
  assert.equal(parsedWithSummary.segments.length, 3);
  assert.equal(parsedWithSummary.segments[0]!.reply, "Describe issue 1");
  assert.equal(parsedWithSummary.segments[1]!.reply, "Why did this fail?");
  assert.equal(parsedWithSummary.segments[2]!.reply, null);
  assert.equal(parsedWithSummary.summary, "Please handle all three together.");
});

test("classifyDraftItems distinguishes quotes, notes, and mixed queues", () => {
  const quoteOnly = makeItem({ id: "a", quote: "> A", comment: "   " });
  const withNote = makeItem({ id: "b", quote: "> B", comment: "Check this" });

  assert.equal(classifyDraftItems([quoteOnly]), "quotes");
  assert.equal(classifyDraftItems([withNote]), "notes");
  assert.equal(classifyDraftItems([quoteOnly, withNote]), "mixed");
});

test("createQuoteDraftStore maintains stable snapshots per agent and reactive mutations", () => {
  const store = createQuoteDraftStore();
  let notifications = 0;
  const unsub = store.subscribe(() => {
    notifications += 1;
  });

  // Stable empty snapshot reference for useSyncExternalStore
  const empty1 = store.get("agent-1");
  const empty2 = store.get("agent-1");
  assert.equal(empty1, empty2);
  assert.equal(empty1.length, 0);

  const count1 = store.add("agent-1", makeItem({ id: "i1", quote: "> One" }));
  assert.equal(count1, 1);
  assert.equal(store.lastAddedId("agent-1"), "i1");
  assert.equal(store.get("agent-2").length, 0);
  assert.equal(notifications, 1);

  const snap1 = store.get("agent-1");
  assert.equal(snap1, store.get("agent-1"));

  store.clearLastAdded("agent-1", "i1");
  assert.equal(store.lastAddedId("agent-1"), null);
  assert.equal(notifications, 1);

  store.updateComment("agent-1", "i1", "My comment");
  assert.equal(store.get("agent-1")[0]!.comment, "My comment");
  assert.equal(notifications, 2);

  // No-op update should not notify
  store.updateComment("agent-1", "i1", "My comment");
  assert.equal(notifications, 2);

  store.add("agent-1", makeItem({ id: "i2", quote: "> Two" }));
  assert.equal(store.get("agent-1").length, 2);
  assert.equal(store.lastAddedId("agent-1"), "i2");

  store.remove("agent-1", "i1");
  assert.deepEqual(
    store.get("agent-1").map((i) => i.id),
    ["i2"],
  );

  store.clear("agent-1");
  assert.equal(store.get("agent-1"), empty1);
  assert.equal(store.lastAddedId("agent-1"), null);

  unsub();
});

test("sendQuoteDrafts sends payload, falls back for older hosts, and restores on failure", async () => {
  const store = createQuoteDraftStore();
  store.add("agent-1", makeItem({ id: "i1", quote: "> First", comment: "Desc 1" }));
  store.add("agent-1", makeItem({ id: "i2", quote: "> Second", comment: "Desc 2" }));

  let prompt = "Overall note";
  const fakeComposer = {
    get prompt() {
      return prompt;
    },
    setPrompt(next: string) {
      prompt = next;
    },
  } as Parameters<typeof sendQuoteDrafts>[0]["composer"];

  // 1. Fallback when activeTurnBehavior is rejected by older host
  const calls: Array<{ text: string; opts?: unknown }> = [];
  const fallbackPaseo = {
    agents: {
      ref() {
        return {
          async send(text: string, opts?: unknown) {
            calls.push({ text, opts });
            if (opts) throw new Error("Unrecognized key: activeTurnBehavior");
          },
        };
      },
    },
  } as unknown as Parameters<typeof sendQuoteDrafts>[0]["paseo"];

  const okRes = await sendQuoteDrafts({
    paseo: fallbackPaseo,
    draftStore: store,
    agentId: "agent-1",
    composer: fakeComposer,
  });
  assert.deepEqual(okRes, { ok: true, count: 2 });
  assert.equal(store.get("agent-1").length, 0);
  assert.equal(prompt, "");
  assert.equal(calls.length, 2);
  assert.equal(
    calls[1]!.text,
    "> First\n\nDesc 1\n\n---\n\n> Second\n\nDesc 2\n\n---\n\nOverall note",
  );

  // 2. Restore on failure
  store.add("agent-1", makeItem({ id: "i3", quote: "> Third", comment: "Keep me" }));
  prompt = "Unsent composer text";
  const failingPaseo = {
    agents: {
      ref() {
        return {
          async send() {
            throw new Error("Network offline");
          },
        };
      },
    },
  } as unknown as Parameters<typeof sendQuoteDrafts>[0]["paseo"];

  const failRes = await sendQuoteDrafts({
    paseo: failingPaseo,
    draftStore: store,
    agentId: "agent-1",
    composer: fakeComposer,
  });
  assert.equal(failRes.ok, false);
  assert.equal(store.get("agent-1").length, 1);
  assert.equal(store.get("agent-1")[0]!.comment, "Keep me");
  assert.equal(prompt, "Unsent composer text");
});
