/**
 * Per-agent reactive store for paired quote + description drafts and shared send helper.
 * Uses stable frozen snapshots per agentId so `useSyncExternalStore` never infinite-loops.
 */
import type { PluginClientContext, PluginComposer } from "@getpaseo/plugin/client";
import { composeDraftPayload, type QuoteDraftItem } from "../shared/quote-draft";

const EMPTY_ITEMS: readonly QuoteDraftItem[] = Object.freeze([]);

export interface QuoteDraftStore {
  subscribe(listener: () => void): () => void;
  get(agentId: string): readonly QuoteDraftItem[];
  add(agentId: string, item: QuoteDraftItem): number;
  updateComment(agentId: string, itemId: string, comment: string): void;
  remove(agentId: string, itemId: string): void;
  clear(agentId: string): void;
  /** Restores previously snapshotted items (e.g. if send fails), keeping order. */
  restore(agentId: string, items: readonly QuoteDraftItem[]): void;
  /** Returns the most recently added item id for this agent so the UI can focus its input. */
  lastAddedId(agentId: string): string | null;
  /** Consumes the pending focus marker without triggering an extra re-render. */
  clearLastAdded(agentId: string, itemId?: string): void;
}

export function createQuoteDraftStore(): QuoteDraftStore {
  const byAgent = new Map<string, readonly QuoteDraftItem[]>();
  const lastAdded = new Map<string, string>();
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    get(agentId) {
      return byAgent.get(agentId) ?? EMPTY_ITEMS;
    },

    add(agentId, item) {
      const prev = byAgent.get(agentId) ?? EMPTY_ITEMS;
      const next = Object.freeze([...prev, item]);
      byAgent.set(agentId, next);
      lastAdded.set(agentId, item.id);
      emit();
      return next.length;
    },

    updateComment(agentId, itemId, comment) {
      const prev = byAgent.get(agentId);
      if (!prev) return;
      const idx = prev.findIndex((item) => item.id === itemId);
      if (idx < 0 || prev[idx]!.comment === comment) return;
      const copy = [...prev];
      copy[idx] = { ...prev[idx]!, comment };
      byAgent.set(agentId, Object.freeze(copy));
      emit();
    },

    remove(agentId, itemId) {
      const prev = byAgent.get(agentId);
      if (!prev) return;
      const filtered = prev.filter((item) => item.id !== itemId);
      if (filtered.length === prev.length) return;
      if (filtered.length === 0) {
        byAgent.delete(agentId);
        lastAdded.delete(agentId);
      } else {
        byAgent.set(agentId, Object.freeze(filtered));
        if (lastAdded.get(agentId) === itemId) {
          lastAdded.delete(agentId);
        }
      }
      emit();
    },

    clear(agentId) {
      if (!byAgent.has(agentId) && !lastAdded.has(agentId)) return;
      byAgent.delete(agentId);
      lastAdded.delete(agentId);
      emit();
    },

    restore(agentId, items) {
      if (items.length === 0) return;
      const current = byAgent.get(agentId) ?? EMPTY_ITEMS;
      const existingIds = new Set(items.map((item) => item.id));
      const merged = Object.freeze([
        ...items,
        ...current.filter((item) => !existingIds.has(item.id)),
      ]);
      byAgent.set(agentId, merged);
      emit();
    },

    lastAddedId(agentId) {
      return lastAdded.get(agentId) ?? null;
    },

    clearLastAdded(agentId, itemId) {
      if (itemId === undefined || lastAdded.get(agentId) === itemId) {
        lastAdded.delete(agentId);
      }
    },
  };
}

export interface SendQuoteDraftsInput {
  readonly paseo: PluginClientContext["paseo"];
  readonly draftStore: QuoteDraftStore;
  readonly agentId: string;
  readonly composer?: PluginComposer | null;
}

export type SendQuoteDraftsResult =
  | { readonly ok: true; readonly count: number }
  | { readonly ok: false; readonly error: string };

const NON_FALLBACK_ERROR_RE = /timeout|timed out|abort|cancel|network|offline|disconnect/i;

/**
 * Composes all queued quote drafts plus any extra prompt text in the composer, clears them
 * optimistically, and sends via Paseo's official agent API (queuing on active turns with
 * fallback for older hosts). Restores drafts and prompt on failure.
 */
export async function sendQuoteDrafts({
  paseo,
  draftStore,
  agentId,
  composer,
}: SendQuoteDraftsInput): Promise<SendQuoteDraftsResult> {
  const snapshot = draftStore.get(agentId);
  if (snapshot.length === 0) {
    return { ok: false, error: "empty" };
  }

  const extraPrompt = composer?.prompt ?? "";
  const payload = composeDraftPayload(snapshot, extraPrompt);
  if (!payload.trim()) {
    return { ok: false, error: "empty" };
  }

  draftStore.clear(agentId);
  if (composer && extraPrompt) {
    composer.setPrompt("");
  }

  const agent = paseo.agents.ref(agentId);
  try {
    try {
      await agent.send(payload, { activeTurnBehavior: "queue" });
    } catch (firstError) {
      const msg = firstError instanceof Error ? firstError.message : String(firstError);
      if (NON_FALLBACK_ERROR_RE.test(msg)) {
        throw firstError;
      }
      await agent.send(payload);
    }
    return { ok: true, count: snapshot.length };
  } catch (cause) {
    draftStore.restore(agentId, snapshot);
    if (composer && extraPrompt && !composer.prompt.trim()) {
      composer.setPrompt(extraPrompt);
    }
    return {
      ok: false,
      error: cause instanceof Error ? cause.message : String(cause),
    };
  }
}
