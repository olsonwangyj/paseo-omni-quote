/**
 * Cross-platform native React Native Quote Drawer (primary experience on iOS/Android,
 * also accessible via Alt+Shift+Q or optional header/pill entry on desktop/web).
 * Supports block/list/sentence/code-line selection, cross-turn persistence, keyword filtering,
 * and all 4 OmniQuote actions: Quote, Note (annotation queue), Side Chat, and Quick Phrases.
 *
 * Adapted from paseo-reply-quote (MIT, Copyright (c) 2026 NightWatcher314).
 */
import {
  type PluginClientContext,
  type PluginComposerPillPopoverProps,
  useComposers,
  usePaseo,
  useTranslation,
} from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Loading,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { ANNOTATION_SOURCE_ID, createAnnotationItem } from "../shared/annotation";
import { usableFollowUps } from "../shared/settings";
import {
  blockBody,
  displayText,
  joinBlocks,
  parseInline,
  splitCodeLines,
  splitSentences,
  toBlockquote,
  type QuoteBlock,
} from "./blocks";
import { defaultFollowUps, messages } from "./i18n";
import { attachQuoteAsPill, insertFormattedQuote } from "./insert";
import {
  buildOutlineEntry,
  collectReplies,
  mergeNewer,
  mergeOlder,
  repliesOverlap,
  type Reply,
  type ReplyMessage,
} from "./replies";
import type { SettingsStore, SideChatRegistry } from "./stores";
import { activeAgentIdFromDom } from "./web";

const INITIAL_PAGE_LIMIT = 1;
const OLDER_PAGE_LIMIT = 60;
const MAX_EMPTY_OLDER_PAGES = 4;
const MIN_CODE_LINES_FOR_PICKER = 4;
const MAX_CACHED_AGENTS = 16;

type TimelinePage = Awaited<
  ReturnType<ReturnType<ReturnType<typeof usePaseo>["agents"]["ref"]>["timeline"]["refetch"]>
>;
type Cursor = NonNullable<TimelinePage["startCursor"]>;
type Granularity = "paragraph" | "sentence";

interface LoadState {
  replies: Reply[];
  olderCursor: Cursor | null;
  hasOlder: boolean;
}

interface Unit {
  readonly key: string;
  readonly paragraph: string;
  readonly block: QuoteBlock;
}

interface BlockEntry {
  readonly key: string;
  readonly block: QuoteBlock;
  readonly canPickLines: boolean;
}

const quoteCache = new Map<string, LoadState>();
const entriesCache = new WeakMap<ReplyMessage, readonly BlockEntry[]>();
const sentencesCache = new WeakMap<QuoteBlock, readonly Unit[]>();
const codeLinesCache = new WeakMap<QuoteBlock, readonly Unit[]>();

function getCached(key: string): LoadState | null {
  const hit = quoteCache.get(key);
  if (!hit) return null;
  quoteCache.delete(key);
  quoteCache.set(key, hit);
  return hit;
}

function setCached(key: string, value: LoadState): void {
  quoteCache.delete(key);
  quoteCache.set(key, value);
  if (quoteCache.size > MAX_CACHED_AGENTS) {
    const oldest = quoteCache.keys().next().value;
    if (oldest !== undefined) quoteCache.delete(oldest);
  }
}

function hasAtLeastLines(body: string, min: number): boolean {
  let count = 1;
  for (let i = 0; i < body.length; i++) {
    if (body.charCodeAt(i) === 10 && ++count >= min) return true;
  }
  return false;
}

function getEntries(message: ReplyMessage): readonly BlockEntry[] {
  let cached = entriesCache.get(message);
  if (!cached) {
    cached = message.blocks.map((block, idx) => ({
      key: `${message.key}:${idx}`,
      block,
      canPickLines:
        block.kind === "code" && hasAtLeastLines(block.body ?? "", MIN_CODE_LINES_FOR_PICKER),
    }));
    entriesCache.set(message, cached);
  }
  return cached;
}

function getSentences(entry: BlockEntry): readonly Unit[] {
  let cached = sentencesCache.get(entry.block);
  if (!cached) {
    const parts = splitSentences(entry.block, entry.key);
    cached =
      parts.length === 1
        ? [{ key: entry.key, paragraph: entry.key, block: entry.block }]
        : parts.map((part, idx) => ({ key: `${entry.key}.${idx}`, paragraph: entry.key, block: part }));
    sentencesCache.set(entry.block, cached);
  }
  return cached;
}

function getCodeLines(entry: BlockEntry): readonly Unit[] {
  if (!entry.canPickLines) return [];
  let cached = codeLinesCache.get(entry.block);
  if (!cached) {
    cached = splitCodeLines(entry.block, entry.key).map((lineBlock, lineNo) => ({
      key: `${entry.key}#L${lineNo}`,
      paragraph: entry.key,
      block: lineBlock,
    }));
    codeLinesCache.set(entry.block, cached);
  }
  return cached;
}

function allMessagesOf(reply: Reply): ReplyMessage[] {
  const list: ReplyMessage[] = [...reply.prompts, ...reply.steps];
  if (reply.final) list.push(reply.final);
  return list;
}

function messageHasSelection(messageKey: string, selected: ReadonlySet<string>): boolean {
  const prefix = `${messageKey}:`;
  for (const key of selected) {
    if (key.startsWith(prefix)) return true;
  }
  return false;
}

function createId(): string {
  return `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface OmniQuoteSheetProps
  extends Omit<PluginComposerPillPopoverProps, "agentId" | "workspaceId" | "openScreen"> {
  workspaceId?: string;
  agentId?: string;
  openScreen?: PluginComposerPillPopoverProps["openScreen"];
  client: PluginClientContext;
  settingsStore: SettingsStore;
  sideChatRegistry: SideChatRegistry;
}

export function OmniQuoteSheet(props: OmniQuoteSheetProps) {
  const { t } = useTranslation(messages);
  const resolvedAgentId = props.agentId || activeAgentIdFromDom() || "";
  if (!resolvedAgentId) {
    return (
      <View style={{ padding: 18, alignItems: "center" }}>
        <Text style={{ color: props.theme.colors.foregroundMuted, fontSize: props.theme.fontSize?.sm ?? 13 }}>
          {t("sheet.noActiveAgent")}
        </Text>
      </View>
    );
  }
  return (
    <OmniQuoteSheetBody
      key={`${props.host.id}:${resolvedAgentId}`}
      {...props}
      agentId={resolvedAgentId}
    />
  );
}

function OmniQuoteSheetBody({
  theme,
  host,
  layout,
  workspaceId,
  agentId,
  close,
  client,
  settingsStore,
  sideChatRegistry,
}: OmniQuoteSheetProps & { agentId: string }) {
  const cacheKey = `${host.id}:${agentId}`;
  const paseo = usePaseo();
  const [composer] = useComposers({ agentId });
  const toast = useToast();
  const { t } = useTranslation(messages);
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get, settingsStore.get);
  const followUps = useMemo(
    () => usableFollowUps(settings.followUps ?? defaultFollowUps(t)),
    [settings.followUps, t],
  );
  const { height: windowHeight } = useWindowDimensions();

  const [state, setState] = useState<LoadState | null>(() => getCached(cacheKey));
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [page, setPage] = useState(0);
  const [granularity, setGranularity] = useState<Granularity>("paragraph");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [expandedSteps, setExpandedSteps] = useState<ReadonlySet<string>>(new Set());
  const [codeLineMode, setCodeLineMode] = useState<ReadonlySet<string>>(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlineQuery, setOutlineQuery] = useState("");
  const [draftEdit, setDraftEdit] = useState<string | null>(null);
  const [subPanel, setSubPanel] = useState<"none" | "note" | "phrases">("none");
  const [noteText, setNoteText] = useState("");
  const alive = useRef(true);

  useEffect(() => () => void (alive.current = false), []);

  const clampedPage = state?.replies.length ? Math.min(page, state.replies.length - 1) : 0;

  const fetchPage = useCallback(
    async (cursor: Cursor | null) => {
      const timeline = paseo.agents.ref(agentId).timeline;
      const first = await timeline.refetch({
        direction: cursor ? "before" : "tail",
        ...(cursor ? { cursor } : {}),
        limit: cursor ? OLDER_PAGE_LIMIT : INITIAL_PAGE_LIMIT,
        projection: "projected",
        wholeTurns: true,
      });
      if (first.error) throw new Error(first.error);
      const replies = collectReplies(first.entries);
      if (!cursor && replies.length === 0 && first.hasOlder && first.startCursor) {
        const prev = await timeline.refetch({
          direction: "before",
          cursor: first.startCursor,
          limit: OLDER_PAGE_LIMIT,
          projection: "projected",
          wholeTurns: true,
        });
        if (prev.error) throw new Error(prev.error);
        return {
          replies: collectReplies(prev.entries),
          olderCursor: prev.startCursor,
          hasOlder: prev.hasOlder,
        };
      }
      return { replies, olderCursor: first.startCursor, hasOlder: first.hasOlder };
    },
    [paseo, agentId],
  );

  useEffect(() => {
    setState(getCached(cacheKey));
    setError(null);
    fetchPage(null)
      .then((fresh) => {
        if (!alive.current) return;
        setState((current) => {
          const overlaps =
            current !== null && current.replies.length > 0 && repliesOverlap(current.replies, fresh.replies);
          const merged: LoadState = overlaps
            ? {
                replies: mergeNewer(current.replies, fresh.replies),
                olderCursor: current.olderCursor ?? fresh.olderCursor,
                hasOlder: current.replies.length > fresh.replies.length ? current.hasOlder : fresh.hasOlder,
              }
            : fresh;
          setCached(cacheKey, merged);
          return merged;
        });
      })
      .catch((cause: unknown) => {
        if (!alive.current) return;
        setState((current) => {
          if (!current) setError(cause instanceof Error ? cause.message : String(cause));
          return current;
        });
      });
  }, [cacheKey, fetchPage]);

  const loadOlderBatch = useCallback(
    async (advancePage: boolean) => {
      if (!state || loadingOlder || !state.hasOlder || !state.olderCursor) return;
      setLoadingOlder(true);
      try {
        let replies = state.replies;
        let nextCursor: Cursor | null = state.olderCursor;
        let hasOlder: boolean = state.hasOlder;
        for (
          let attempt = 0;
          attempt < MAX_EMPTY_OLDER_PAGES && replies.length === state.replies.length && hasOlder && nextCursor;
          attempt++
        ) {
          const older = await fetchPage(nextCursor);
          if (!alive.current) return;
          replies = mergeOlder(older.replies, replies);
          nextCursor = older.olderCursor;
          hasOlder = older.hasOlder;
        }
        const next: LoadState = { replies, olderCursor: nextCursor, hasOlder };
        setCached(cacheKey, next);
        setState(next);
        if (advancePage && replies.length > state.replies.length) setPage(clampedPage + 1);
      } catch (cause) {
        toast.show(
          t("sheet.loadOlderFailed", { error: cause instanceof Error ? cause.message : String(cause) }),
          { variant: "error" },
        );
      } finally {
        if (alive.current) setLoadingOlder(false);
      }
    },
    [cacheKey, state, clampedPage, loadingOlder, fetchPage, toast, t],
  );

  const goOlder = useCallback(async () => {
    if (!state || loadingOlder) return;
    if (clampedPage + 1 < state.replies.length) {
      setPage(clampedPage + 1);
      return;
    }
    await loadOlderBatch(true);
  }, [state, loadingOlder, clampedPage, loadOlderBatch]);

  const unitsOf = useCallback(
    (message: ReplyMessage, level: Granularity = granularity): Unit[] => {
      const out: Unit[] = [];
      for (const entry of getEntries(message)) {
        if (entry.canPickLines && codeLineMode.has(entry.key)) {
          out.push(...getCodeLines(entry));
        } else if (level === "sentence") {
          out.push(...getSentences(entry));
        } else {
          out.push({ key: entry.key, paragraph: entry.key, block: entry.block });
        }
      }
      return out;
    },
    [granularity, codeLineMode],
  );

  const toggleKey = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleCodeLineMode = useCallback((entry: BlockEntry) => {
    const codeLines = getCodeLines(entry);
    setCodeLineMode((prev) => {
      const next = new Set(prev);
      const entering = !next.has(entry.key);
      if (entering) next.add(entry.key);
      else next.delete(entry.key);
      setSelected((picked) => {
        const nextPicked = new Set(picked);
        if (entering) {
          if (nextPicked.has(entry.key)) {
            nextPicked.delete(entry.key);
            for (const line of codeLines) nextPicked.add(line.key);
          }
        } else {
          const anyLine = codeLines.some((line) => nextPicked.has(line.key));
          for (const line of codeLines) nextPicked.delete(line.key);
          if (anyLine) nextPicked.add(entry.key);
        }
        return nextPicked;
      });
      return next;
    });
  }, []);

  const switchGranularity = useCallback(
    (level: Granularity) => {
      if (level === granularity) return;
      setSelected((current) => {
        if (current.size === 0 || !state?.replies.length) return current;
        const next = new Set<string>();
        for (const reply of state.replies) {
          for (const message of allMessagesOf(reply)) {
            if (!messageHasSelection(message.key, current)) continue;
            for (const entry of getEntries(message)) {
              if (entry.canPickLines && codeLineMode.has(entry.key)) {
                for (const line of getCodeLines(entry)) if (current.has(line.key)) next.add(line.key);
                continue;
              }
              if (granularity === "paragraph") {
                if (current.has(entry.key)) {
                  for (const unit of getSentences(entry)) next.add(unit.key);
                }
              } else {
                const sentences = getSentences(entry);
                if (sentences.some((unit) => current.has(unit.key))) next.add(entry.key);
              }
            }
          }
        }
        return next;
      });
      setGranularity(level);
    },
    [granularity, state, codeLineMode],
  );

  const selectedBlocks = useMemo(() => {
    if (selected.size === 0 || !state?.replies.length) return [];
    const picked: QuoteBlock[] = [];
    for (const reply of state.replies) {
      for (const message of allMessagesOf(reply)) {
        if (!messageHasSelection(message.key, selected)) continue;
        for (const unit of unitsOf(message)) {
          if (selected.has(unit.key)) picked.push(unit.block);
        }
      }
    }
    return picked;
  }, [state, selected, unitsOf]);

  const activeText = useMemo(() => {
    if (draftEdit !== null) return draftEdit;
    return joinBlocks(selectedBlocks);
  }, [draftEdit, selectedBlocks]);

  const hasSelection = activeText.trim().length > 0;

  const reply = state?.replies.length ? state.replies[state.replies.length - 1 - clampedPage] ?? null : null;
  const stepsOpen = reply ? expandedSteps.has(reply.key) : false;

  const visibleMessages = useMemo(() => {
    if (!reply) return [];
    const list: ReplyMessage[] = [];
    if (stepsOpen) list.push(...reply.steps);
    if (reply.final) list.push(reply.final);
    if (list.length === 0) list.push(...reply.prompts);
    return list;
  }, [reply, stepsOpen]);

  const normalizedQuery = filterOpen ? filterQuery.trim().toLowerCase() : "";
  const visibleUnits = useMemo(
    () =>
      visibleMessages.flatMap((msg) =>
        unitsOf(msg).filter(
          (unit) => !normalizedQuery || displayText(unit.block).toLowerCase().includes(normalizedQuery),
        ),
      ),
    [visibleMessages, unitsOf, normalizedQuery],
  );

  const allPicked = visibleUnits.length > 0 && visibleUnits.every((unit) => selected.has(unit.key));
  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const unit of visibleUnits) {
        if (allPicked) next.delete(unit.key);
        else next.add(unit.key);
      }
      return next;
    });
  };

  const doInsert = async (followUp = "") => {
    if (!hasSelection) return;
    if (!composer) {
      toast.show(t("sheet.noComposer"), { variant: "error" });
      return;
    }
    const formatted = toBlockquote(activeText);
    const pillMode = settings.quoteInsertMode === "pill";
    close();
    if (pillMode) {
      await attachQuoteAsPill(composer, {
        id: createId(),
        formattedQuote: formatted,
        preview: activeText.replace(/\s+/g, " ").trim(),
        origin: { kind: "chat", agentId },
        followUp,
      });
      toast.show(t("bar.quotedPill"), { variant: "success" });
      return;
    }
    await insertFormattedQuote(composer, formatted, followUp);
  };

  const doQueueNote = () => {
    if (!hasSelection) return;
    if (!composer) {
      toast.show(t("sheet.noComposer"), { variant: "error" });
      return;
    }
    const item = createAnnotationItem({
      id: createId(),
      quote: toBlockquote(activeText),
      comment: noteText.trim(),
      preview: activeText.replace(/\s+/g, " ").trim(),
      origin: { kind: "chat", agentId },
    });
    composer.addAttachment({ sourceId: ANNOTATION_SOURCE_ID, item });
    const count =
      composer.attachments.filter((entry) => entry.sourceId === ANNOTATION_SOURCE_ID).length + 1;
    toast.show(t("bar.annotated", { count }), { variant: "success" });
    setNoteText("");
    setSubPanel("none");
    close();
  };

  const doSideChat = () => {
    if (!hasSelection) return;
    const wsId = workspaceId || paseo.agents.ref(agentId).current()?.workspaceId;
    if (!wsId) {
      toast.show(t("sideChat.mainChatNoWorkspace"), { variant: "error" });
      return;
    }
    sideChatRegistry.enqueueQuote(agentId, activeText.trim());
    close();
    try {
      client.workspaceLayout(wsId).open(
        { panelId: "side-draft", params: { agentId } },
        { placement: { type: "explorer" } },
      );
    } catch (cause) {
      toast.show(cause instanceof Error ? cause.message : String(cause), { variant: "error" });
    }
  };

  const doCopy = async () => {
    if (!hasSelection) return;
    await copyText(toBlockquote(activeText));
    toast.show(t("sheet.copied"), { variant: "success" });
    close();
  };

  const { colors } = theme;
  const smSize = theme.fontSize?.sm ?? 12.5;
  const baseSize = theme.fontSize?.base ?? 14;
  const codeSize = theme.fontSize?.code ?? 12;
  const canGoOlder = Boolean(state && (clampedPage + 1 < state.replies.length || state.hasOlder));
  const outlineEntries = useMemo(() => {
    if (!outlineOpen || !state?.replies.length) return [];
    const term = outlineQuery.trim().toLowerCase();
    return [...state.replies]
      .reverse()
      .map((turn, pageIdx) => ({
        pageIdx,
        entry: buildOutlineEntry(turn),
        hasSelection:
          selected.size > 0 && allMessagesOf(turn).some((m) => messageHasSelection(m.key, selected)),
      }))
      .filter((row) => !term || row.entry.searchText.includes(term));
  }, [outlineOpen, state, outlineQuery, selected]);

  const sheetHeight = layout.compact ? Math.min(560, Math.round(windowHeight * 0.72)) : 420;

  return (
    <View
      style={{
        flex: 1,
        minHeight: Math.min(340, sheetHeight),
        maxHeight: sheetHeight,
        backgroundColor: colors.surface0,
      }}
    >
      {/* Compact single-row header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sheet.older")}
            disabled={!canGoOlder || loadingOlder}
            onPress={() => void goOlder()}
            style={{ padding: 5, opacity: canGoOlder ? 1 : 0.35 }}
          >
            <Icon name="ChevronLeft" size={16} color={colors.foreground} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => setOutlineOpen((open) => !open)}
            style={{
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 7,
              backgroundColor: outlineOpen ? colors.surface2 : colors.surface1,
            }}
          >
            <Text style={{ color: colors.foreground, fontSize: smSize - 0.5, fontWeight: "600" }}>
              {state?.replies.length
                ? t("sheet.turnLabel", {
                    current: state.replies.length - clampedPage,
                    total: state.replies.length,
                  })
                : t("sheet.pillTitle")}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sheet.newer")}
            disabled={clampedPage === 0}
            onPress={() => setPage((p) => Math.max(0, p - 1))}
            style={{ padding: 5, opacity: clampedPage > 0 ? 1 : 0.35 }}
          >
            <Icon name="ChevronRight" size={16} color={colors.foreground} />
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={{
              flexDirection: "row",
              borderRadius: 7,
              backgroundColor: colors.surface1,
              padding: 2,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            {(["paragraph", "sentence"] as const).map((level) => {
              const active = granularity === level;
              return (
                <Pressable
                  key={level}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => switchGranularity(level)}
                  style={{
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                    borderRadius: 5,
                    backgroundColor: active ? colors.surface0 : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: smSize - 1,
                      fontWeight: active ? "600" : "400",
                      color: active ? colors.foreground : colors.foregroundMuted,
                    }}
                  >
                    {level === "paragraph"
                      ? t("sheet.granularityParagraph")
                      : t("sheet.granularitySentence")}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sheet.searchPlaceholder")}
            onPress={() => {
              setFilterOpen((open) => {
                if (open) setFilterQuery("");
                return !open;
              });
            }}
            style={{
              padding: 5,
              borderRadius: 7,
              backgroundColor: filterOpen ? colors.surface2 : "transparent",
            }}
          >
            <Icon name="Search" size={15} color={filterOpen ? colors.foreground : colors.foregroundMuted} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={toggleAllVisible}
            style={{ paddingHorizontal: 6, paddingVertical: 4 }}
          >
            <Text style={{ color: colors.accent, fontSize: smSize - 0.5, fontWeight: "500" }}>
              {allPicked ? t("sheet.clearSelection") : t("sheet.selectAll")}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Optional search bar */}
      {filterOpen && !outlineOpen ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            backgroundColor: colors.surface1,
          }}
        >
          <Icon name="Search" size={14} color={colors.foregroundMuted} />
          <TextInput
            autoFocus
            value={filterQuery}
            onChangeText={setFilterQuery}
            placeholder={t("sheet.searchPlaceholder")}
            placeholderTextColor={colors.foregroundMuted}
            style={{ flex: 1, padding: 0, color: colors.foreground, fontSize: smSize }}
          />
          {filterQuery ? (
            <Pressable onPress={() => setFilterQuery("")} hitSlop={6}>
              <Icon name="X" size={14} color={colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Main scrollable body: Outline OR Raw Draft Editor OR Structured Blocks */}
      {outlineOpen ? (
        <View style={{ flex: 1, minHeight: 0 }}>
          <View
            style={{
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}
          >
            <TextInput
              value={outlineQuery}
              onChangeText={setOutlineQuery}
              placeholder={t("sheet.outlineSearch")}
              placeholderTextColor={colors.foregroundMuted}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                backgroundColor: colors.surface1,
                color: colors.foreground,
                fontSize: smSize,
              }}
            />
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 10, gap: 6 }}>
            {outlineEntries.map(({ pageIdx, entry, hasSelection: pickedInTurn }) => {
              const current = pageIdx === clampedPage;
              return (
                <Pressable
                  key={entry.key}
                  onPress={() => {
                    setPage(pageIdx);
                    setOutlineOpen(false);
                    setOutlineQuery("");
                  }}
                  style={{
                    padding: 10,
                    borderRadius: 9,
                    borderWidth: 1,
                    borderColor: current ? colors.accent : colors.border,
                    backgroundColor: current ? colors.surface2 : colors.surface1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text
                    numberOfLines={2}
                    style={{ flex: 1, color: colors.foreground, fontSize: smSize, lineHeight: 17 }}
                  >
                    {entry.preview || "…"}
                  </Text>
                  {pickedInTurn ? <Icon name="CheckCircle2" size={15} color={colors.accent} /> : null}
                </Pressable>
              );
            })}
            {state?.hasOlder ? (
              <Pressable
                disabled={loadingOlder}
                onPress={() => void loadOlderBatch(false)}
                style={{ padding: 10, alignItems: "center" }}
              >
                <Text style={{ color: colors.accent, fontSize: smSize }}>
                  {loadingOlder ? t("sheet.loading") : t("sheet.loadMoreTurns")}
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      ) : draftEdit !== null ? (
        <View style={{ flex: 1, padding: 12 }}>
          <TextInput
            autoFocus
            multiline
            value={draftEdit}
            onChangeText={setDraftEdit}
            style={{
              flex: 1,
              padding: 10,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface1,
              color: colors.foreground,
              fontSize: codeSize,
              lineHeight: 18,
              textAlignVertical: "top",
            }}
          />
        </View>
      ) : !state && !error ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Loading />
        </View>
      ) : error ? (
        <View style={{ flex: 1, padding: 16, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: colors.statusDanger, fontSize: smSize }}>
            {t("sheet.loadFailed", { error })}
          </Text>
        </View>
      ) : !reply ? (
        <View style={{ flex: 1, padding: 18, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("sheet.empty")}</Text>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 12, gap: 8 }}
          keyboardShouldPersistTaps="handled"
        >
          {reply.prompts[0] ? (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                backgroundColor: colors.surface1,
              }}
            >
              <Text
                numberOfLines={1}
                style={{ color: colors.foregroundMuted, fontSize: smSize - 1 }}
              >
                {`${t("sheet.promptPrefix")}: ${displayText(reply.prompts[0].blocks[0] ?? { kind: "text", text: "" })}`}
              </Text>
            </View>
          ) : null}

          {reply.steps.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setExpandedSteps((prev) => {
                  const next = new Set(prev);
                  if (next.has(reply.key)) next.delete(reply.key);
                  else next.add(reply.key);
                  return next;
                })
              }
              style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 2 }}
            >
              <Icon
                name={stepsOpen ? "ChevronDown" : "ChevronRight"}
                size={14}
                color={colors.foregroundMuted}
              />
              <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 0.5 }}>
                {stepsOpen
                  ? t("sheet.stepsHide")
                  : t("sheet.stepsToggle", { count: reply.steps.length })}
              </Text>
            </Pressable>
          ) : null}

          {visibleMessages.map((msg) => {
            const entries = getEntries(msg).filter(
              (entry) => !normalizedQuery || displayText(entry.block).toLowerCase().includes(normalizedQuery),
            );
            return entries.map((entry) => {
              const inLineMode = entry.canPickLines && codeLineMode.has(entry.key);
              if (inLineMode) {
                const lines = getCodeLines(entry);
                return (
                  <View
                    key={entry.key}
                    style={{
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.surface1,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.border,
                      }}
                    >
                      <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 1, fontWeight: "600" }}>
                        {entry.block.lang || "code"}
                      </Text>
                      <Pressable onPress={() => toggleCodeLineMode(entry)}>
                        <Text style={{ color: colors.accent, fontSize: smSize - 1, fontWeight: "500" }}>
                          {t("sheet.wholeBlock")}
                        </Text>
                      </Pressable>
                    </View>
                    {lines.map((lineUnit, idx) => {
                      const picked = selected.has(lineUnit.key);
                      return (
                        <Pressable
                          key={lineUnit.key}
                          onPress={() => toggleKey(lineUnit.key)}
                          style={{
                            flexDirection: "row",
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            gap: 8,
                            backgroundColor: picked ? colors.surface2 : "transparent",
                            borderLeftWidth: 3,
                            borderLeftColor: picked ? colors.accent : "transparent",
                          }}
                        >
                          <Text
                            style={{
                              width: 24,
                              textAlign: "right",
                              color: colors.foregroundMuted,
                              fontSize: codeSize - 1,
                              fontFamily: "monospace",
                            }}
                          >
                            {idx + 1}
                          </Text>
                          <Text
                            style={{
                              flex: 1,
                              color: colors.foreground,
                              fontSize: codeSize,
                              fontFamily: "monospace",
                            }}
                          >
                            {lineUnit.block.body || " "}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                );
              }

              if (granularity === "sentence") {
                const sentences = getSentences(entry);
                if (sentences.length > 1) {
                  return (
                    <View
                      key={entry.key}
                      style={{
                        paddingVertical: 6,
                        paddingHorizontal: 10,
                        marginLeft: Math.min(3, entry.block.depth ?? 0) * 14,
                        borderRadius: 9,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surface0,
                        flexDirection: "row",
                        flexWrap: "wrap",
                        gap: 4,
                      }}
                    >
                      {sentences.map((unit) => {
                        const picked = selected.has(unit.key);
                        return (
                          <Pressable
                            key={unit.key}
                            onPress={() => toggleKey(unit.key)}
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: picked ? colors.surface2 : "transparent",
                              borderWidth: 1,
                              borderColor: picked ? colors.accent : "transparent",
                            }}
                          >
                            <Text style={{ color: colors.foreground, fontSize: baseSize - 0.5, lineHeight: 20 }}>
                              {unit.block.body ?? unit.block.text}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  );
                }
              }

              const picked = selected.has(entry.key);
              const indent = Math.min(3, entry.block.depth ?? 0) * 14;
              const isCode = entry.block.kind === "code";
              const isHeading = entry.block.kind === "heading";
              const body = blockBody(entry.block);

              return (
                <Pressable
                  key={entry.key}
                  onPress={() => toggleKey(entry.key)}
                  style={{
                    marginLeft: indent,
                    paddingVertical: 8,
                    paddingHorizontal: 10,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: picked ? colors.accent : colors.border,
                    backgroundColor: picked
                      ? colors.surface2
                      : isCode
                        ? colors.surface1
                        : colors.surface0,
                    gap: 4,
                  }}
                >
                  {isCode ? (
                    <>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 1, fontWeight: "600" }}>
                          {entry.block.lang || "code"}
                        </Text>
                        {entry.canPickLines ? (
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              toggleCodeLineMode(entry);
                            }}
                            hitSlop={6}
                          >
                            <Text style={{ color: colors.accent, fontSize: smSize - 1, fontWeight: "500" }}>
                              {t("sheet.pickLines")}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                      <Text
                        numberOfLines={8}
                        style={{
                          color: colors.foreground,
                          fontSize: codeSize,
                          lineHeight: 17,
                          fontFamily: "monospace",
                        }}
                      >
                        {body}
                      </Text>
                    </>
                  ) : (
                    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
                      {entry.block.kind === "list" && entry.block.marker ? (
                        <Text style={{ color: colors.foregroundMuted, fontSize: baseSize - 0.5, lineHeight: 20 }}>
                          {entry.block.marker}
                        </Text>
                      ) : null}
                      <Text
                        style={{
                          flex: 1,
                          color: colors.foreground,
                          fontSize: isHeading ? baseSize + 1 : baseSize - 0.5,
                          fontWeight: isHeading ? "700" : "400",
                          lineHeight: 20,
                        }}
                      >
                        {parseInline(body).map((run, idx) => (
                          <Fragment key={idx}>
                            {run.kind === "code" ? (
                              <Text
                                style={{
                                  fontFamily: "monospace",
                                  backgroundColor: colors.surface1,
                                  fontSize: codeSize,
                                }}
                              >
                                {run.text}
                              </Text>
                            ) : run.kind === "bold" ? (
                              <Text style={{ fontWeight: "700" }}>{run.text}</Text>
                            ) : run.kind === "italic" ? (
                              <Text style={{ fontStyle: "italic" }}>{run.text}</Text>
                            ) : run.kind === "strike" ? (
                              <Text style={{ textDecorationLine: "line-through" }}>{run.text}</Text>
                            ) : (
                              run.text
                            )}
                          </Fragment>
                        ))}
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            });
          })}

          {normalizedQuery && visibleUnits.length === 0 ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: smSize, textAlign: "center", padding: 14 }}>
              {t("sheet.noMatches")}
            </Text>
          ) : null}
        </ScrollView>
      )}

      {/* Compact inline sub-panel: Note input OR Quick phrases menu */}
      {subPanel === "note" && hasSelection ? (
        <View
          style={{
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            backgroundColor: colors.surface1,
            gap: 6,
          }}
        >
          <TextInput
            autoFocus
            multiline
            value={noteText}
            onChangeText={setNoteText}
            placeholder={t("sheet.notePrompt")}
            placeholderTextColor={colors.foregroundMuted}
            style={{
              minHeight: 46,
              maxHeight: 96,
              padding: 8,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface0,
              color: colors.foreground,
              fontSize: smSize,
              textAlignVertical: "top",
            }}
          />
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <Pressable onPress={() => setSubPanel("none")} style={{ paddingVertical: 5, paddingHorizontal: 10 }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("annotations.cancel")}</Text>
            </Pressable>
            <Pressable
              onPress={doQueueNote}
              style={{
                paddingVertical: 5,
                paddingHorizontal: 12,
                borderRadius: 7,
                backgroundColor: colors.foreground,
              }}
            >
              <Text style={{ color: colors.surface0, fontSize: smSize, fontWeight: "600" }}>
                {t("sheet.addToQueue")}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {subPanel === "phrases" && hasSelection && followUps.length > 0 ? (
        <ScrollView
          horizontal
          style={{
            maxHeight: 46,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            backgroundColor: colors.surface1,
          }}
          contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 7, gap: 6, alignItems: "center" }}
        >
          {followUps.map((phrase, idx) => (
            <Pressable
              key={idx}
              onPress={() => void doInsert(phrase.text)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface0,
              }}
            >
              <Text style={{ color: colors.foreground, fontSize: smSize - 0.5, fontWeight: "500" }}>
                {phrase.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {/* Unified restrained bottom action bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          {settings.enableAnnotations ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sheet.annotateAction")}
              disabled={!hasSelection}
              onPress={() => setSubPanel((p) => (p === "note" ? "none" : "note"))}
              style={{
                padding: 7,
                borderRadius: 8,
                opacity: hasSelection ? 1 : 0.35,
                backgroundColor: subPanel === "note" ? colors.surface2 : "transparent",
              }}
            >
              <Icon name="MessageSquarePlus" size={16} color={colors.foreground} />
            </Pressable>
          ) : null}

          {settings.sideChat.enabled ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sheet.sideChatAction")}
              disabled={!hasSelection}
              onPress={doSideChat}
              style={{ padding: 7, borderRadius: 8, opacity: hasSelection ? 1 : 0.35 }}
            >
              <Icon name="MessagesSquare" size={16} color={colors.foreground} />
            </Pressable>
          ) : null}

          {followUps.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sheet.phrasesAction")}
              disabled={!hasSelection}
              onPress={() => setSubPanel((p) => (p === "phrases" ? "none" : "phrases"))}
              style={{
                padding: 7,
                borderRadius: 8,
                opacity: hasSelection ? 1 : 0.35,
                backgroundColor: subPanel === "phrases" ? colors.surface2 : "transparent",
              }}
            >
              <Icon name="Zap" size={16} color={colors.foreground} />
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sheet.copyAction")}
            disabled={!hasSelection}
            onPress={() => void doCopy()}
            style={{ padding: 7, borderRadius: 8, opacity: hasSelection ? 1 : 0.35 }}
          >
            <Icon name="Copy" size={15} color={colors.foregroundMuted} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={draftEdit !== null ? t("sheet.doneEditing") : t("sheet.editAction")}
            disabled={!hasSelection}
            onPress={() => setDraftEdit((prev) => (prev !== null ? null : joinBlocks(selectedBlocks)))}
            style={{
              padding: 7,
              borderRadius: 8,
              opacity: hasSelection ? 1 : 0.35,
              backgroundColor: draftEdit !== null ? colors.surface2 : "transparent",
            }}
          >
            <Icon
              name={draftEdit !== null ? "Check" : "Pencil"}
              size={15}
              color={draftEdit !== null ? colors.accent : colors.foregroundMuted}
            />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!hasSelection}
          onPress={() => void doInsert()}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingVertical: 7,
            paddingHorizontal: 14,
            borderRadius: 9,
            backgroundColor: colors.foreground,
            opacity: hasSelection ? 1 : 0.35,
          }}
        >
          <Text style={{ color: colors.surface0, fontSize: smSize, fontWeight: "600" }}>
            {selected.size > 0
              ? t("sheet.insertAction", { count: selected.size })
              : t("sheet.insertPlain")}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
