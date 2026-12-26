/**
 * Window-wide singleton registry so multi-host Paseo windows mount only one floating selection bar
 * and route every action to the plugin installation that owns the active chat.
 * Adapted from paseo-reply-quote (MIT, Copyright (c) 2026 NightWatcher314).
 */
import type { AnnotationOrigin } from "../shared/annotation";
import type { FollowUp, ResolvedOmniQuoteSettings } from "../shared/settings";

export interface WebQuoteMember {
  /** Whether this host installation owns `agentId` (or the focused agent when `null`). */
  owns(agentId: string | null): boolean;
  /** Inserts a formatted quote (+ optional follow-up) directly into the agent's composer. */
  quote(
    formattedQuote: string,
    agentId: string | null,
    followUp?: string,
    meta?: { preview?: string; origin?: AnnotationOrigin },
  ): Promise<boolean>;
  /** Removes a 0-based quote line from the agent's composer and keeps focus in the composer. */
  removeLine(agentId: string | null, lineIndex: number): Promise<boolean>;
  /** Adds a PR-review annotation to the agent's composer attachment queue; returns new queue count. */
  annotate(input: {
    agentId: string | null;
    formattedQuote: string;
    comment: string;
    preview: string;
    origin: AnnotationOrigin;
  }): Promise<number | null>;
  /** Opens/focuses the right-hand Side Chat draft panel with the selection queued. */
  openSideChat(input: { agentId: string; selection: string }): Promise<boolean>;
  /** Copies text to clipboard. */
  copy(text: string): Promise<void>;
  /** Current host-synced settings snapshot. */
  settings(): ResolvedOmniQuoteSettings;
  /** Current usable follow-up phrases (localized defaults when unset). */
  followUps(): readonly FollowUp[];
  /** Current translated bar strings. */
  t(key: string, params?: Record<string, string | number>): string;
  /** Refreshes host settings asynchronously. */
  refresh(): void;
}

export interface WebQuoteRegistry {
  owner(agentId: string | null): WebQuoteMember | null;
  anyMember(): WebQuoteMember | null;
  onChange(listener: () => void): () => void;
}

export interface WebQuoteMembership {
  leave(): void;
  changed(): void;
}

interface SharedState {
  readonly members: WebQuoteMember[];
  readonly listeners: Set<() => void>;
  readonly registry: WebQuoteRegistry;
  teardown: (() => void) | null;
}

export const WEB_QUOTE_REGISTRY_KEY = Symbol.for("paseo-omni-quote.web-registry.v1");

export function joinWebQuoteRegistry(
  member: WebQuoteMember,
  install: (registry: WebQuoteRegistry) => () => void,
  scope: object = globalThis,
): WebQuoteMembership {
  const slot = scope as Record<symbol, SharedState | undefined>;
  let state = slot[WEB_QUOTE_REGISTRY_KEY];
  if (!state) {
    const members: WebQuoteMember[] = [];
    const listeners = new Set<() => void>();
    state = {
      members,
      listeners,
      teardown: null,
      registry: {
        owner: (agentId) => members.find((candidate) => candidate.owns(agentId)) ?? null,
        anyMember: () => members[0] ?? null,
        onChange(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      },
    };
    slot[WEB_QUOTE_REGISTRY_KEY] = state;
  }

  const shared = state;
  const emit = () => {
    for (const listener of [...shared.listeners]) listener();
  };

  shared.members.push(member);
  if (!shared.teardown) shared.teardown = install(shared.registry);
  else emit();

  let joined = true;
  return {
    leave() {
      if (!joined) return;
      joined = false;
      const index = shared.members.indexOf(member);
      if (index >= 0) shared.members.splice(index, 1);
      if (shared.members.length > 0) {
        emit();
        return;
      }
      const teardown = shared.teardown;
      shared.teardown = null;
      if (slot[WEB_QUOTE_REGISTRY_KEY] === shared) delete slot[WEB_QUOTE_REGISTRY_KEY];
      teardown?.();
    },
    changed() {
      if (joined) emit();
    },
  };
}
