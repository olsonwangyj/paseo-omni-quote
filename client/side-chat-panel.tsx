/**
 * Codex-style Side Chat draft and conversation panels.
 * Supports accumulating multiple quotes, choosing provider/model/thinking/mode, attaching files,
 * adjusting context budget, and reusing an existing active Side Chat for the same main thread.
 *
 * Adapted from paseo-quote-codex-style (MIT, Copyright (c) 2026 Chechulin Serhii).
 */
import {
  type PluginAgentPanelProps,
  type PluginClientContext,
  useAgent,
  useAgents,
  useTabState,
  useTranslation,
} from "@getpaseo/plugin/client";
import { AgentChat, Icon, Markdown, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { z } from "zod";
import { quotePreview } from "../shared/format";
import { DraftControls } from "./draft-controls";
import { messages } from "./i18n";
import { sendToExistingSideChat, startSideChat } from "./side-chat-actions";
import type { SettingsStore, SideChatRegistry } from "./stores";
import {
  pickDraftFiles,
  readDraftFiles,
  SIDE_CHAT_TESTID_PREFIX,
  validDraftFiles,
  type DraftFileHandle,
} from "./web";

const BUDGET_STEPS = [20_000, 60_000, 100_000] as const;

const draftSchema = z.object({
  question: z.string(),
  quotes: z.array(z.string()),
  budgetOverride: z.number().int().positive().optional(),
  settings: z
    .object({
      provider: z.string().optional(),
      modelId: z.string().optional(),
      modeId: z.string().optional(),
      thinkingOptionId: z.string().nullable().optional(),
    })
    .optional(),
});

const emptyDraft: z.infer<typeof draftSchema> = { question: "", quotes: [] };

async function waitUntilUnmodified(
  layout: ReturnType<PluginClientContext["workspaceLayout"]>,
  tabId: string,
): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!layout.get().tabs.find((item) => item.id === tabId)?.modified) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
}

export function createSideChatPanelComponent(client: PluginClientContext) {
  return function SideChatPanel({ theme, params: { agentId }, workspaceId, navigation }: PluginAgentPanelProps) {
    const { t } = useTranslation(messages);
    const agent = useAgent(agentId, (item) => ({
      title: item.title,
      parentAgentId: item.parentAgentId,
    }));
    const { colors } = theme;
    const smSize = theme.fontSize?.sm ?? 12.5;

    return (
      <View
        style={{ flex: 1, backgroundColor: colors.surface0 }}
        testID={`${SIDE_CHAT_TESTID_PREFIX}${agentId}`}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 12,
            paddingVertical: 8,
            gap: 8,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}
        >
          <Text
            numberOfLines={1}
            style={{ flex: 1, color: colors.foreground, fontSize: smSize + 0.5, fontWeight: "600" }}
          >
            {agent?.title || t("sideChat.panelTitle")}
          </Text>

          {agent?.parentAgentId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sideChat.newDraft")}
              onPress={() => {
                try {
                  client.workspaceLayout(workspaceId).open(
                    { panelId: "side-draft", params: { agentId: agent.parentAgentId! } },
                    { placement: { type: "explorer" } },
                  );
                } catch {
                  // Best-effort panel switch.
                }
              }}
              style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3 }}
            >
              <Icon name="Plus" size={13} color={colors.foregroundMuted} />
              <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 0.5 }}>
                {t("sideChat.modeNew")}
              </Text>
            </Pressable>
          ) : null}

          {navigation ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sideChat.openAsTabLabel")}
              onPress={() => navigation.openAgent({ agentId })}
              style={{ paddingHorizontal: 4, paddingVertical: 3 }}
            >
              <Text style={{ color: colors.accent, fontSize: smSize - 0.5 }}>{t("sideChat.openAsTab")}</Text>
            </Pressable>
          ) : null}
        </View>

        {typeof AgentChat === "function" ? (
          <AgentChat agentId={agentId} />
        ) : navigation ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 16 }}>
            <Pressable onPress={() => navigation.openAgent({ agentId })}>
              <Text style={{ color: colors.accent, fontSize: smSize + 1 }}>{t("sideChat.openAsTab")}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  };
}

export function createSideDraftPanelComponent(
  client: PluginClientContext,
  registry: SideChatRegistry,
  settingsStore: SettingsStore,
) {
  return function SideDraftPanel({
    params,
    tab,
    revision,
    theme,
    workspaceId,
    navigation,
  }: PluginAgentPanelProps) {
    const { t } = useTranslation(messages);
    const { colors } = theme;
    const { agentId } = params;
    const [draft, save] = useTabState(tab, draftSchema, emptyDraft);
    const { question, quotes } = draft;
    const hostSettings = useSyncExternalStore(
      settingsStore.subscribe,
      settingsStore.get,
      settingsStore.get,
    );
    const rememberedSideId = useSyncExternalStore(
      registry.subscribe,
      () => registry.getActiveSideChat(agentId),
      () => null,
    );
    const persistedSideRefs = useAgents({
      where: (item) =>
        item.parentAgentId === agentId &&
        !item.background &&
        item.status !== "closed" &&
        item.metadata["omni-quote.sideChat"] === true,
      orderBy: ["lastActivityAt", "desc"],
    });
    const activeSideId = rememberedSideId ?? persistedSideRefs[0]?.id ?? null;
    const activeSideAgent = useAgent(activeSideId ?? "", (agent) => ({
      id: agent.id,
      status: agent.status,
      title: agent.title,
    }));
    const canReuse = Boolean(
      hostSettings.sideChat.reuseExisting &&
        activeSideId &&
        activeSideAgent &&
        activeSideAgent.status !== "closed",
    );
    const [reuseMode, setReuseMode] = useState<boolean>(canReuse);
    const [size, setSize] = useState({ width: 340, height: 480 });
    const [files, setFiles] = useState<DraftFileHandle[]>([]);
    const [expanded, setExpanded] = useState(false);
    const [error, setError] = useState("");
    const [sending, setSending] = useState(false);
    const inFlight = useRef(false);
    const input = useRef<ComponentRef<typeof TextInput>>(null);
    const { id: tabId, setModified } = tab;

    useEffect(() => {
      if (!canReuse && reuseMode) setReuseMode(false);
    }, [canReuse, reuseMode]);

    // Drain any quotes pushed from the floating bar or mobile Quote drawer.
    useEffect(() => {
      if (sending) return;
      const additions = registry.drainQuotes(agentId);
      if (additions.length === 0) return;
      save({ ...draft, quotes: [...new Set([...quotes, ...additions])] });
      input.current?.focus();
    }, [agentId, revision, sending, draft, quotes, save]);

    useEffect(() => {
      setModified(Boolean(question.trim() || files.length));
    }, [question, files.length, setModified]);

    const effectiveBudget = draft.budgetOverride ?? hostSettings.sideChat.contextCharBudget;

    const cycleBudget = () => {
      const idx = BUDGET_STEPS.indexOf(effectiveBudget as (typeof BUDGET_STEPS)[number]);
      const next = BUDGET_STEPS[(idx + 1) % BUDGET_STEPS.length]!;
      save({ ...draft, budgetOverride: next });
    };

    const openSideAgentInPane = (targetSideId: string) => {
      const layout = client.workspaceLayout(workspaceId);
      const currentTab = layout.get().tabs.find((item) => item.id === tabId);
      try {
        layout.open(
          { panelId: "side-chat", params: { agentId: targetSideId } },
          {
            placement: currentTab?.paneId
              ? { type: "pane", paneId: currentTab.paneId }
              : { type: "explorer" },
          },
        );
      } catch {
        if (navigation) navigation.openAgent({ agentId: targetSideId });
        else layout.open({ panelId: "paseo/agent", params: { agentId: targetSideId } });
      }
    };

    const attach = () =>
      pickDraftFiles((selection) => {
        if (inFlight.current || !selection.length) return;
        const next = [...files, ...selection];
        if (!validDraftFiles(next)) {
          setError(t("sideChat.fileError"));
          return;
        }
        setError("");
        setFiles(next);
        input.current?.focus();
      });

    const send = async () => {
      if (!question.trim() || inFlight.current) return;
      inFlight.current = true;
      setSending(true);
      setError("");
      try {
        const layout = client.workspaceLayout(workspaceId);
        const preparedFiles = await readDraftFiles(files);
        let targetSideId: string;

        if (canReuse && reuseMode && activeSideId) {
          await sendToExistingSideChat(client, {
            sideAgentId: activeSideId,
            quotes,
            question,
            files: preparedFiles,
          });
          targetSideId = activeSideId;
        } else {
          const created = await startSideChat(client, {
            agentId,
            quotes,
            question,
            settings: draft.settings,
            files: preparedFiles,
            contextCharBudget: effectiveBudget,
            readOnlyGuard: hostSettings.sideChat.readOnlyGuard,
          });
          targetSideId = created.agentId;
          registry.setActiveSideChat(agentId, targetSideId);
        }

        const currentTab = layout.get().tabs.find((item) => item.id === tabId);
        if (!currentTab) return;
        save(emptyDraft);
        setFiles([]);
        setModified(false);
        openSideAgentInPane(targetSideId);
        await waitUntilUnmodified(layout, tabId);
        if (registry.hasPending(agentId)) layout.focus(tabId);
        else layout.close(tabId);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        inFlight.current = false;
        setSending(false);
      }
    };

    const canSend = Boolean(question.trim()) && !sending;
    const smSize = theme.fontSize?.sm ?? 12.5;
    const muted = { color: colors.foregroundMuted, fontSize: smSize };
    const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };

    return (
      <View
        style={{ flex: 1, backgroundColor: colors.surface0, padding: 12 }}
        onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
      >
        {canReuse && activeSideId ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              paddingBottom: 8,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                backgroundColor: colors.surface1,
                borderRadius: 8,
                padding: 2,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: reuseMode }}
                onPress={() => setReuseMode(true)}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: reuseMode ? colors.surface0 : "transparent",
                }}
              >
                <Text
                  style={{
                    fontSize: smSize - 0.5,
                    fontWeight: reuseMode ? "600" : "400",
                    color: reuseMode ? colors.foreground : colors.foregroundMuted,
                  }}
                >
                  {t("sideChat.modeReuse")}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: !reuseMode }}
                onPress={() => setReuseMode(false)}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: !reuseMode ? colors.surface0 : "transparent",
                }}
              >
                <Text
                  style={{
                    fontSize: smSize - 0.5,
                    fontWeight: !reuseMode ? "600" : "400",
                    color: !reuseMode ? colors.foreground : colors.foregroundMuted,
                  }}
                >
                  {t("sideChat.modeNew")}
                </Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => openSideAgentInPane(activeSideId)}
              style={{ paddingHorizontal: 6, paddingVertical: 4 }}
            >
              <Text style={{ color: colors.accent, fontSize: smSize - 0.5 }}>{t("sideChat.viewActive")}</Text>
            </Pressable>
          </View>
        ) : null}

        <View
          style={{
            flex: 1,
            minHeight: 0,
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            overflow: "hidden",
            paddingHorizontal: 12,
          }}
        >
          <Icon name="MessagesSquare" size={28} color={colors.foregroundMuted} />
          <Text style={{ color: colors.foreground, fontSize: theme.fontSize?.lg ?? 16, fontWeight: "600" }}>
            {t("sideChat.draftTitle")}
          </Text>
          <Text style={{ ...muted, textAlign: "center", lineHeight: 19 }}>{t("sideChat.hint")}</Text>
          {!reuseMode ? (
            <Pressable
              accessibilityRole="button"
              onPress={cycleBudget}
              style={{
                marginTop: 4,
                paddingHorizontal: 9,
                paddingVertical: 3,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface1,
              }}
            >
              <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 1 }}>
                {t("sideChat.contextBudget", { budget: effectiveBudget.toLocaleString() })}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View
          style={{
            borderColor: colors.border,
            borderWidth: 1,
            maxHeight: "100%",
            width: "100%",
            maxWidth: 740,
            alignSelf: "center",
            borderRadius: 16,
            padding: 11,
            gap: 9,
            backgroundColor: colors.surface0,
          }}
        >
          {quotes.length > 0 ? (
            <SelectionChip
              theme={theme}
              label={t("sideChat.selections", { count: quotes.length })}
              clearLabel={t("sideChat.clearSelections")}
              quotes={quotes}
              expanded={expanded}
              disabled={sending}
              previewWidth={Math.min(300, Math.max(160, size.width - 66))}
              onToggle={() => setExpanded(!expanded)}
              onClear={() => {
                save({ ...draft, quotes: [] });
                setExpanded(false);
              }}
            />
          ) : null}

          {expanded && quotes.length > 0 ? (
            <ScrollView style={{ maxHeight: 200, flexShrink: 1 }} contentContainerStyle={{ gap: 6 }}>
              {quotes.map((quote, index) => (
                <View
                  key={index}
                  style={{
                    ...row,
                    alignItems: "flex-start",
                    backgroundColor: colors.surface1,
                    borderRadius: 8,
                    padding: 8,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Markdown>{quote}</Markdown>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("sideChat.removeSelection", { number: index + 1 })}
                    disabled={sending}
                    hitSlop={5}
                    onPress={() => save({ ...draft, quotes: quotes.filter((item) => item !== quote) })}
                  >
                    <Icon name="X" size={14} color={colors.foregroundMuted} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : null}

          {files.length > 0 ? (
            <ScrollView horizontal style={{ maxHeight: 34 }} contentContainerStyle={{ gap: 6 }}>
              {files.map((file, index) => (
                <Pressable
                  key={`${file.name}-${index}`}
                  accessibilityRole="button"
                  accessibilityLabel={t("sideChat.removeFile", { name: file.name })}
                  disabled={sending}
                  onPress={() => setFiles(files.filter((_, pos) => pos !== index))}
                  style={{
                    ...row,
                    borderWidth: 1,
                    borderColor: colors.border,
                    paddingHorizontal: 7,
                    paddingVertical: 4,
                    borderRadius: 7,
                    maxWidth: 190,
                  }}
                >
                  <Icon
                    name={file.type.startsWith("image/") ? "Image" : "FileText"}
                    size={13}
                    color={colors.foregroundMuted}
                  />
                  <Text numberOfLines={1} style={{ ...muted, flexShrink: 1 }}>
                    {file.name}
                  </Text>
                  <Icon name="X" size={13} color={colors.foregroundMuted} />
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

          <TextInput
            ref={input}
            autoFocus
            multiline
            editable={!sending}
            placeholder={t("sideChat.placeholder")}
            placeholderTextColor={colors.foregroundMuted}
            value={question}
            onChangeText={(text) => save({ ...draft, question: text })}
            onKeyPress={(event) => {
              if (Platform.OS !== "web") return;
              const key = event.nativeEvent as {
                key: string;
                shiftKey?: boolean;
                isComposing?: boolean;
                keyCode?: number;
              };
              if (key.key !== "Enter" || key.shiftKey || key.isComposing || key.keyCode === 229) return;
              event.preventDefault();
              void send();
            }}
            style={{
              minHeight: 50,
              maxHeight: 150,
              fontSize: theme.fontSize?.base ?? 14,
              lineHeight: 20,
              padding: 0,
              borderWidth: 0,
              color: colors.foreground,
              textAlignVertical: "top",
            }}
          />

          {error ? (
            <Text accessibilityRole="alert" style={{ color: colors.statusDanger, fontSize: smSize }}>
              {error}
            </Text>
          ) : null}

          <View style={row}>
            {sending ? (
              <Text style={{ ...muted, flex: 1 }}>
                {canReuse && reuseMode ? t("sideChat.sendingToExisting") : t("sideChat.starting")}
              </Text>
            ) : (
              <DraftControls
                paseo={client.paseo}
                agentId={agentId}
                tabId={tabId}
                theme={theme}
                panelHeight={size.height}
                panelWidth={size.width}
                settings={draft.settings}
                showModelControls={!reuseMode}
                onAttach={attach}
                onChange={(settings) => {
                  save({ ...draft, settings });
                  input.current?.focus();
                }}
              />
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sideChat.sendLabel")}
              accessibilityState={{ disabled: !canSend, busy: sending }}
              onPress={() => void send()}
              disabled={!canSend}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.foreground,
                opacity: canSend ? 1 : 0.38,
              }}
            >
              <Icon name="ArrowUp" size={17} color={colors.surface0} />
            </Pressable>
          </View>
        </View>
      </View>
    );
  };
}

interface SelectionChipProps {
  theme: PluginAgentPanelProps["theme"];
  label: string;
  clearLabel: string;
  quotes: string[];
  expanded: boolean;
  disabled: boolean;
  previewWidth: number;
  onToggle: () => void;
  onClear: () => void;
}

function SelectionChip({
  theme,
  label,
  clearLabel,
  quotes,
  expanded,
  disabled,
  previewWidth,
  onToggle,
  onClear,
}: SelectionChipProps) {
  const { colors } = theme;
  const [hovered, setHovered] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hover = (next: boolean) => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = next ? null : setTimeout(() => setHovered(false), 100);
    if (next) setHovered(true);
  };
  useEffect(
    () => () => {
      if (closing.current) clearTimeout(closing.current);
    },
    [],
  );

  return (
    <View
      onPointerEnter={() => hover(true)}
      onPointerLeave={() => hover(false)}
      style={{ alignSelf: "flex-start", maxWidth: "100%" }}
    >
      {hovered && !expanded ? (
        <View
          style={{
            position: "absolute",
            left: 0,
            bottom: "100%",
            width: previewWidth + 16,
            paddingBottom: 5,
            zIndex: 20,
          }}
        >
          <View
            style={{
              alignSelf: "flex-start",
              maxWidth: "100%",
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface0,
              paddingHorizontal: 9,
              paddingVertical: 6,
            }}
          >
            <ScrollView style={{ maxHeight: 200 }} contentContainerStyle={{ gap: 4 }}>
              {quotes.map((quote, index) => (
                <Text
                  key={index}
                  numberOfLines={3}
                  style={{ maxWidth: previewWidth, color: colors.foreground, fontSize: 12.5, lineHeight: 17 }}
                >
                  {`\u201C${quotePreview(quote)}\u201D`}
                </Text>
              ))}
            </ScrollView>
          </View>
        </View>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          maxWidth: 300,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 10,
          paddingVertical: 5,
          paddingLeft: 8,
          paddingRight: 24,
          backgroundColor: colors.surface1,
        }}
      >
        <Icon name="MessageSquareText" size={13} color={colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, color: colors.foreground, fontSize: 12.5, fontWeight: "500" }}
        >
          {label}
        </Text>
      </Pressable>

      <View style={{ position: "absolute", right: 5, top: 0, bottom: 0, justifyContent: "center" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          disabled={disabled}
          hitSlop={5}
          onPress={onClear}
          style={{ width: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="X" size={11} color={colors.foregroundMuted} />
        </Pressable>
      </View>
    </View>
  );
}
