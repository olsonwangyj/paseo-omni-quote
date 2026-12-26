import {
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  useComposers,
  usePaseo,
  useTranslation,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { formatOriginTitle } from "../shared/annotation";
import {
  classifyDraftItems,
  composeDraftPayload,
  type QuoteDraftItem,
} from "../shared/quote-draft";
import { messages } from "./i18n";
import { insertFormattedQuote } from "./insert";
import { sendQuoteDrafts, type QuoteDraftStore } from "./quote-draft-store";

const MONO_FONT = Platform.select({ ios: "Menlo", default: "monospace" });

function AnnotationQueuePopover({
  theme,
  workspaceId,
  agentId,
  close,
  draftStore,
}: PluginComposerPillPopoverProps & { draftStore: QuoteDraftStore }) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const paseo = usePaseo();
  const [composer] = useComposers({ agentId });
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const { colors } = theme;
  const baseSize = theme.fontSize?.base ?? 14;
  const smSize = theme.fontSize?.sm ?? 12.5;
  const badgeSize = Math.max(10, smSize - 2);

  const items = useSyncExternalStore(
    draftStore.subscribe,
    () => draftStore.get(agentId),
    () => draftStore.get(agentId),
  );

  const removeOne = (itemId: string) => {
    if (sendingRef.current) return;
    const remaining = items.length - 1;
    draftStore.remove(agentId, itemId);
    if (remaining <= 0) close();
  };

  const sendAll = useCallback(async () => {
    if (sendingRef.current) return;
    if (draftStore.get(agentId).length === 0) return;
    sendingRef.current = true;
    setSending(true);
    try {
      const result = await sendQuoteDrafts({ paseo, draftStore, agentId, composer });
      if (result.ok) {
        close();
      } else if (result.error !== "empty") {
        toast.show(t("draftTray.sendFailed", { error: result.error }), { variant: "error" });
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }, [agentId, close, composer, draftStore, paseo, t, toast]);

  const mergeAll = async () => {
    if (sendingRef.current || !composer || items.length === 0) return;
    const merged = composeDraftPayload(items);
    const count = items.length;
    draftStore.clear(agentId);
    close();
    await insertFormattedQuote(composer, merged);
    toast.show(t("annotations.merged", { count }), { variant: "success" });
  };

  const clearAll = () => {
    if (sendingRef.current) return;
    draftStore.clear(agentId);
    toast.show(t("annotations.cleared"));
    close();
  };

  const openSource = (item: QuoteDraftItem) => {
    if (item.origin.kind !== "file" && item.origin.kind !== "markdown") return;
    try {
      const params =
        item.origin.kind === "file"
          ? {
              path: item.origin.path,
              ...(item.origin.lineStart ? { lineStart: item.origin.lineStart } : {}),
              ...(item.origin.lineEnd ? { lineEnd: item.origin.lineEnd } : {}),
            }
          : { path: item.origin.path };
      workspaceLayout.open({ panelId: "paseo/file", params });
      close();
    } catch {
      toast.show(t("annotations.openFileFailed"), { variant: "error" });
    }
  };

  if (items.length === 0) {
    return (
      <View style={{ padding: 16 }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("annotations.empty")}</Text>
      </View>
    );
  }

  const queueKind = classifyDraftItems(items);
  const headerText =
    queueKind === "quotes"
      ? t("annotations.headerQuotes", { count: items.length })
      : queueKind === "notes"
        ? t("annotations.headerNotes", { count: items.length })
        : t("annotations.headerMixed", { count: items.length });

  const showIndex = items.length > 1;

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: colors.surface0 }}>
      <View
        style={{
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          gap: 3,
        }}
      >
        <Text style={{ color: colors.foreground, fontSize: baseSize, fontWeight: "600" }}>
          {headerText}
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 0.5, lineHeight: 16 }}>
          {t("annotations.autoSendHint")}
        </Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 12, gap: 8 }}
        keyboardShouldPersistTaps="handled"
      >
        {items.map((item, index) => {
          const title = formatOriginTitle(item.origin, item.preview);
          const isFileOrigin = item.origin.kind === "file" || item.origin.kind === "markdown";
          const isTerminalOrigin = item.origin.kind === "terminal";

          return (
            <View
              key={item.id}
              style={{
                backgroundColor: colors.surface1,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 10,
                padding: 10,
                gap: 7,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {showIndex ? (
                  <Text
                    style={{
                      color: colors.foregroundMuted,
                      fontSize: badgeSize,
                      fontWeight: "600",
                      fontFamily: MONO_FONT,
                    }}
                  >
                    #{index + 1}
                  </Text>
                ) : null}

                {isFileOrigin ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("annotations.openSource", { source: title })}
                    onPress={() => openSource(item)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}
                  >
                    <Icon name="FileCode2" size={13} color={colors.accent} />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: colors.accent,
                        fontSize: smSize - 0.5,
                        fontWeight: "600",
                        fontFamily: MONO_FONT,
                        flexShrink: 1,
                      }}
                    >
                      {title}
                    </Text>
                  </Pressable>
                ) : isTerminalOrigin ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
                    <Icon name="Terminal" size={13} color={colors.foregroundMuted} />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: colors.foregroundMuted,
                        fontSize: smSize - 0.5,
                        fontWeight: "500",
                        flexShrink: 1,
                      }}
                    >
                      {title}
                    </Text>
                  </View>
                ) : (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1 }}>
                    <Icon name="Quote" size={12} color={colors.accent} />
                  </View>
                )}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("draftTray.removeQuote")}
                  disabled={sending}
                  onPress={() => removeOne(item.id)}
                  hitSlop={6}
                  style={{ padding: 4, opacity: sending ? 0.35 : 1 }}
                >
                  <Icon name="Trash2" size={14} color={colors.foregroundMuted} />
                </Pressable>
              </View>

              <View
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: colors.accent,
                  paddingLeft: 8,
                }}
              >
                <Text
                  numberOfLines={2}
                  style={{ color: colors.foregroundMuted, fontSize: smSize, lineHeight: 17 }}
                >
                  {item.preview}
                </Text>
              </View>

              <TextInput
                multiline
                editable={!sending}
                value={item.comment}
                onChangeText={(text) => draftStore.updateComment(agentId, item.id, text)}
                onKeyPress={(event) => {
                  if (Platform.OS !== "web") return;
                  const key = event.nativeEvent as {
                    key: string;
                    metaKey?: boolean;
                    ctrlKey?: boolean;
                    isComposing?: boolean;
                    keyCode?: number;
                  };
                  if (
                    key.key !== "Enter" ||
                    (!key.metaKey && !key.ctrlKey) ||
                    key.isComposing ||
                    key.keyCode === 229
                  ) {
                    return;
                  }
                  event.preventDefault();
                  void sendAll();
                }}
                placeholder={t("draftTray.commentPlaceholder")}
                placeholderTextColor={colors.foregroundMuted}
                style={{
                  minHeight: 36,
                  maxHeight: 100,
                  paddingHorizontal: 9,
                  paddingVertical: 6,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface0,
                  color: colors.foreground,
                  fontSize: smSize,
                  lineHeight: 18,
                  textAlignVertical: "top",
                }}
              />
            </View>
          );
        })}
      </ScrollView>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          gap: 8,
        }}
      >
        <Pressable
          accessibilityRole="button"
          disabled={sending}
          onPress={clearAll}
          style={{ paddingVertical: 6, paddingHorizontal: 8, borderRadius: 7, opacity: sending ? 0.35 : 1 }}
        >
          <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("draftTray.clear")}</Text>
        </Pressable>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {composer ? (
            <Pressable
              accessibilityRole="button"
              disabled={sending}
              onPress={() => void mergeAll()}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface1,
                opacity: sending ? 0.4 : 1,
              }}
            >
              <Icon name="CornerDownLeft" size={12.5} color={colors.foregroundMuted} />
              <Text style={{ color: colors.foreground, fontSize: smSize, fontWeight: "500" }}>
                {t("annotations.mergeAll")}
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: sending, busy: sending }}
            disabled={sending}
            onPress={() => void sendAll()}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingVertical: 6,
              paddingHorizontal: 12,
              borderRadius: 8,
              backgroundColor: colors.foreground,
              opacity: sending ? 0.55 : 1,
            }}
          >
            <Icon name="ArrowUp" size={13} color={colors.surface0} />
            <Text style={{ color: colors.surface0, fontSize: smSize, fontWeight: "600" }}>
              {sending ? t("draftTray.sending") : t("draftTray.send", { count: items.length })}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function createAnnotationPillComponent(draftStore: QuoteDraftStore) {
  function Popover(props: PluginComposerPillPopoverProps) {
    return <AnnotationQueuePopover {...props} draftStore={draftStore} />;
  }

  return function AnnotationPillItem({ agentId, openPopover }: PluginComposerPillItemProps) {
    const { t } = useTranslation(messages);
    const items = useSyncExternalStore(
      draftStore.subscribe,
      () => draftStore.get(agentId),
      () => draftStore.get(agentId),
    );

    // Zero visual interference when no quotes or notes are queued.
    if (items.length === 0) return null;

    const queueKind = classifyDraftItems(items);
    const label =
      queueKind === "quotes"
        ? t("annotations.pillQuotes", { count: items.length })
        : queueKind === "notes"
          ? t("annotations.pillNotes", { count: items.length })
          : t("annotations.pillMixed", { count: items.length });

    return (
      <ComposerPill
        icon="MessageSquareQuote"
        label={label}
        title={t("annotations.pillTitle")}
        onPress={() => openPopover(Popover)}
      />
    );
  };
}
