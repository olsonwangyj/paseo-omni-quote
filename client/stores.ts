/**
 * Pure client-side reactive stores for settings synchronization, pending Side Chat quotes,
 * active Side Chat reuse tracking, and Quote Sheet modal control.
 */
import type { ResolvedOmniQuoteSettings } from "../shared/settings";

export interface SimpleStore<T> {
  subscribe(listener: () => void): () => void;
  get(): T;
  set(next: T): void;
}

export function createSimpleStore<T>(initial: T): SimpleStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get() {
      return value;
    },
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

export interface SideChatRegistry {
  /** Queue one or more quotes for a parent agent's Side Chat draft panel. */
  enqueueQuote(parentAgentId: string, quote: string): void;
  /** Drain queued quotes for a parent agent. */
  drainQuotes(parentAgentId: string): string[];
  hasPending(parentAgentId: string): boolean;
  /** Remember the most recently created/used Side Chat child agent for a parent agent. */
  setActiveSideChat(parentAgentId: string, sideAgentId: string | null): void;
  getActiveSideChat(parentAgentId: string): string | null;
  subscribe(listener: () => void): () => void;
}

export function createSideChatRegistry(): SideChatRegistry {
  const pending = new Map<string, string[]>();
  const activeByParent = new Map<string, string>();
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    enqueueQuote(parentAgentId, quote) {
      const list = pending.get(parentAgentId) ?? [];
      if (!list.includes(quote)) {
        pending.set(parentAgentId, [...list, quote]);
      }
      emit();
    },
    drainQuotes(parentAgentId) {
      const items = pending.get(parentAgentId) ?? [];
      if (items.length > 0) {
        pending.delete(parentAgentId);
        emit();
      }
      return items;
    },
    hasPending(parentAgentId) {
      return (pending.get(parentAgentId)?.length ?? 0) > 0;
    },
    setActiveSideChat(parentAgentId, sideAgentId) {
      if (sideAgentId) activeByParent.set(parentAgentId, sideAgentId);
      else activeByParent.delete(parentAgentId);
      emit();
    },
    getActiveSideChat(parentAgentId) {
      return activeByParent.get(parentAgentId) ?? null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface SheetModalStore {
  subscribe(listener: () => void): () => void;
  claimHost(agentId: string, instanceId: number): void;
  releaseHost(agentId: string, instanceId: number): void;
  isModalHost(agentId: string, instanceId: number): boolean;
  open(agentId: string): void;
  close(agentId?: string): void;
  toggle(agentId: string): void;
}

export function createSheetModalStore(): SheetModalStore {
  let openAgentId: string | null = null;
  const hosts = new Map<string, Set<number>>();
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
    claimHost(agentId, instanceId) {
      let set = hosts.get(agentId);
      if (!set) {
        set = new Set<number>();
        hosts.set(agentId, set);
      }
      set.add(instanceId);
      if (openAgentId === agentId) emit();
    },
    releaseHost(agentId, instanceId) {
      const set = hosts.get(agentId);
      if (!set) return;
      set.delete(instanceId);
      if (set.size === 0) hosts.delete(agentId);
      if (openAgentId === agentId) emit();
    },
    isModalHost(agentId, instanceId) {
      if (openAgentId !== agentId) return false;
      const set = hosts.get(agentId);
      if (!set || set.size === 0) return false;
      const first = set.values().next().value;
      return first === instanceId;
    },
    open(agentId) {
      if (openAgentId === agentId) return;
      openAgentId = agentId;
      emit();
    },
    close(agentId) {
      if (agentId && openAgentId !== agentId) return;
      if (openAgentId === null) return;
      openAgentId = null;
      emit();
    },
    toggle(agentId) {
      openAgentId = openAgentId === agentId ? null : agentId;
      emit();
    },
  };
}

export type SettingsStore = SimpleStore<ResolvedOmniQuoteSettings>;
