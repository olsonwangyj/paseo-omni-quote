import assert from "node:assert/strict";
import test from "node:test";
import { resolveSettings } from "../shared/settings";
import { joinWebQuoteRegistry, type WebQuoteMember } from "../client/web-registry";

function makeMember(ownedAgentId: string): WebQuoteMember {
  return {
    owns: (id) => id === ownedAgentId,
    quote: async () => true,
    removeLine: async () => true,
    annotate: async () => 1,
    openSideChat: async () => true,
    copy: async () => {},
    settings: () => resolveSettings({}),
    followUps: () => [],
    t: (key) => key,
    refresh: () => {},
  };
}

test("joinWebQuoteRegistry mounts once across multiple hosts and cleans up on last leave", () => {
  const scope: Record<symbol, unknown> = {};
  let installs = 0;
  let teardowns = 0;
  let registryRef: Parameters<Parameters<typeof joinWebQuoteRegistry>[1]>[0] | null = null;

  const install = (reg: Parameters<Parameters<typeof joinWebQuoteRegistry>[1]>[0]) => {
    installs += 1;
    registryRef = reg;
    return () => {
      teardowns += 1;
    };
  };

  const m1 = makeMember("agent-a");
  const m2 = makeMember("agent-b");
  const h1 = joinWebQuoteRegistry(m1, install, scope);
  const h2 = joinWebQuoteRegistry(m2, install, scope);

  assert.equal(installs, 1);
  assert.equal(registryRef!.owner("agent-a"), m1);
  assert.equal(registryRef!.owner("agent-b"), m2);
  assert.equal(registryRef!.owner("agent-c"), null);

  h1.leave();
  assert.equal(teardowns, 0);
  assert.equal(registryRef!.owner("agent-a"), null);

  h2.leave();
  assert.equal(teardowns, 1);
});
