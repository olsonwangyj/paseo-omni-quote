/**
 * Paired Quote-Bubble + Description Tray rendered at the bottom of interactive chats
 * via Paseo's official `addChatFooterItem` API.
 *
 * Completely invisible (`null`) when no quotes are queued. When 1+ passages are queued,
 * renders a clean vertical stack where each Quote Bubble has its own direct description
 * input beneath it — zero overlapping chips — and sends a structured Markdown payload
 * that renders as `QuotedUserMessageCard` in the chat timeline.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginChatFooterItemProps,
  useAgent,
  useComposers,
  usePaseo,
  useTranslation,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { Icon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type TextInput as NativeTextInput,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { formatOriginTitle, type AnnotationOrigin } from "../shared/annotation";
import { composeDraftPayload, type QuoteDraftItem } from "../shared/quote-draft";
import { messages } from "./i18n";
import { insertFormattedQuote } from "./insert";
import { sendQuoteDrafts, type QuoteDraftStore } from "./quote-draft-store";

const MONO_FONT = Platform.select({ ios: "Menlo", default: "monospace" });

function FileOriginLink({
  workspaceId,
  origin,
  title,
  theme,
}: {
  workspaceId: string;
  origin: Extract<AnnotationOrigin, { kind: "file" | "markdown" }>;
  title: string;
  theme: PluginTheme;
}) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const smSize = theme.fontSize?.sm ?? 12.5;

  const openFile = () => {
    try {
      const params =
        origin.kind === "file"
          ? {
              path: origin.path,
              ...(origin.lineStart ? { lineStart: origin.lineStart } : {}),
              ...(origin.lineEnd ? { lineEnd: origin.lineEnd } : {}),
            }
          : { path: origin.path };
      workspaceLayout.open({ panelId: "paseo/file", params });
    } catch {
      toast.show(t("annotations.openFileFailed"), { variant: "error" });
    }
  };

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t("annotations.openSource", { source: title })}
      onPress={openFile}
      hitSlop={4}
      style={{ flexShrink: 1, minWidth: 0 }}
    >
      {({ pressed }) => (
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.accent,
            fontSize: smSize - 0.5,
            fontWeight: "600",
            fontFamily: MONO_FONT,
            opacity: pressed ? 0.7 : 1,
            textDecorationLine: pressed ? "underline" : "none",
          }}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

function QuoteDraftRow({
  item,
  index,
  showIndex,
  workspaceId,
  theme,
  sending,
  inputRef,
  onChangeComment,
  onRemove,
  onSend,
}: {
  item: QuoteDraftItem;
  index: number;
  showIndex: boolean;
  workspaceId: string | null;
  theme: PluginTheme;
  sending: boolean;
  inputRef: (node: NativeTextInput | null) => void;
  onChangeComment: (text: string) => void;
  onRemove: () => void;
  onSend: () => void;
}) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const smSize = theme.fontSize?.sm ?? 12.5;
  const baseSize = theme.fontSize?.base ?? 14;
  const codeSize = theme.fontSize?.code ?? 12;
  const badgeSize = Math.max(10, smSize - 2);

  const originTitle = formatOriginTitle(item.origin, item.preview);
  const isFileOrigin = item.origin.kind === "file" || item.origin.kind === "markdown";
  const isTerminalOrigin = item.origin.kind === "terminal";

  const indexBadge = showIndex ? (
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
  ) : null;

  const removeButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("draftTray.removeQuote")}
      disabled={sending}
      onPress={onRemove}
      hitSlop={6}
      style={({ pressed }) => ({
        padding: 3,
        borderRadius: 6,
        opacity: sending ? 0.35 : pressed ? 0.65 : 1,
      })}
    >
      <Icon name="X" size={13} color={colors.foregroundMuted} />
    </Pressable>
  );

  return (
    <View style={{ gap: 6 }}>
      {/* Compact Quote Bubble with 3px accent bar */}
      <View
        style={{
          flexDirection: "row",
          backgroundColor: colors.surface0,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: "hidden",
        }}
      >
        <View style={{ width: 3, backgroundColor: colors.accent }} />
        <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 9, paddingVertical: 7, gap: 4 }}>
          {isFileOrigin ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 5 }}>
                  {indexBadge}
                  <Icon name="FileCode2" size={12.5} color={colors.accent} />
                  {workspaceId ? (
                    <FileOriginLink
                      workspaceId={workspaceId}
                      origin={item.origin as Extract<AnnotationOrigin, { kind: "file" | "markdown" }>}
                      title={originTitle}
                      theme={theme}
                    />
                  ) : (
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
                      {originTitle}
                    </Text>
                  )}
                </View>
                {removeButton}
              </View>
              <Text
                numberOfLines={2}
                style={{
                  color: colors.foregroundMuted,
                  fontSize: item.origin.kind === "file" ? codeSize : smSize,
                  lineHeight: Math.round((item.origin.kind === "file" ? codeSize : smSize) * 1.45),
                  fontFamily: item.origin.kind === "file" ? MONO_FONT : undefined,
                }}
              >
                {item.preview}
              </Text>
            </>
          ) : isTerminalOrigin ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 5 }}>
                  {indexBadge}
                  <Icon name="Terminal" size={12.5} color={colors.foregroundMuted} />
                  <Text
                    numberOfLines={1}
                    style={{
                      color: colors.foregroundMuted,
                      fontSize: smSize - 0.5,
                      fontWeight: "500",
                      flexShrink: 1,
                    }}
                  >
                    {originTitle}
                  </Text>
                </View>
                {removeButton}
              </View>
              <Text
                numberOfLines={2}
                style={{
                  color: colors.foregroundMuted,
                  fontSize: codeSize,
                  lineHeight: Math.round(codeSize * 1.45),
                  fontFamily: MONO_FONT,
                }}
              >
                {item.preview}
              </Text>
            </>
          ) : (
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 7 }}>
              <View style={{ paddingTop: 2, flexDirection: "row", alignItems: "center", gap: 4 }}>
                {indexBadge}
                <Icon name="Quote" size={12} color={colors.accent} />
              </View>
              <Text
                numberOfLines={2}
                style={{
                  flex: 1,
                  minWidth: 0,
                  color: colors.foregroundMuted,
                  fontSize: smSize,
                  lineHeight: Math.round(smSize * 1.45),
                }}
              >
                {item.preview}
              </Text>
              {removeButton}
            </View>
          )}
        </View>
      </View>

      {/* Direct Description Input right beneath this Quote Bubble */}
      <TextInput
        ref={inputRef}
        multiline
        editable={!sending}
        value={item.comment}
        onChangeText={onChangeComment}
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
          onSend();
        }}
        placeholder={t("draftTray.commentPlaceholder")}
        placeholderTextColor={colors.foregroundMuted}
        style={{
          minHeight: 36,
          maxHeight: 112,
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface0,
          color: colors.foreground,
          fontSize: baseSize - 0.5,
          lineHeight: 19,
          textAlignVertical: "top",
          opacity: sending ? 0.6 : 1,
        }}
      />
    </View>
  );
}

export function createQuoteDraftTrayComponent(draftStore: QuoteDraftStore) {
  return function QuoteDraftTray({ agentId, theme }: PluginChatFooterItemProps) {
    const { t } = useTranslation(messages);
    const toast = useToast();
    const paseo = usePaseo();
    const [composer] = useComposers({ agentId });
    const workspaceId = useAgent(agentId, (agent) => agent.workspaceId) ?? null;
    const [sending, setSending] = useState(false);
    const sendingRef = useRef(false);
    const inputRefs = useRef(new Map<string, NativeTextInput>());

    const items = useSyncExternalStore(
      draftStore.subscribe,
      () => draftStore.get(agentId),
      () => draftStore.get(agentId),
    );

    useEffect(() => {
      const addedId = draftStore.lastAddedId(agentId);
      if (!addedId) return;
      const target = inputRefs.current.get(addedId);
      if (!target) return;
      draftStore.clearLastAdded(agentId, addedId);
      target.focus();
    }, [agentId, items]);

    const sendAll = useCallback(async () => {
      if (sendingRef.current) return;
      if (draftStore.get(agentId).length === 0) return;
      sendingRef.current = true;
      setSending(true);
      try {
        const result = await sendQuoteDrafts({ paseo, draftStore, agentId, composer });
        if (!result.ok && result.error !== "empty") {
          toast.show(t("draftTray.sendFailed", { error: result.error }), { variant: "error" });
        }
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    }, [agentId, composer, paseo, t, toast]);

    const moveIntoComposer = useCallback(async () => {
      if (sendingRef.current || !composer) return;
      const current = draftStore.get(agentId);
      if (current.length === 0) return;
      const payload = composeDraftPayload(current);
      const count = current.length;
      draftStore.clear(agentId);
      await insertFormattedQuote(composer, payload);
      toast.show(t("annotations.merged", { count }), { variant: "success" });
    }, [agentId, composer, t, toast]);

    const clearAll = useCallback(() => {
      if (sendingRef.current) return;
      draftStore.clear(agentId);
      toast.show(t("annotations.cleared"));
    }, [agentId, t, toast]);

    // Strict visual restraint: 100% invisible when empty.
    if (items.length === 0) return null;

    const { colors } = theme;
    const smSize = theme.fontSize?.sm ?? 12.5;
    const showIndex = items.length > 1;

    return (
      <View
        style={{
          backgroundColor: colors.surface1,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: 12,
          padding: 10,
          gap: 10,
          marginTop: 8,
        }}
      >
        {items.map((item, index) => (
          <Fragment key={item.id}>
            {index > 0 ? (
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: colors.border,
                }}
              />
            ) : null}
            <QuoteDraftRow
              item={item}
              index={index}
              showIndex={showIndex}
              workspaceId={workspaceId}
              theme={theme}
              sending={sending}
              inputRef={(node) => {
                if (node) inputRefs.current.set(item.id, node);
                else inputRefs.current.delete(item.id);
              }}
              onChangeComment={(text) => draftStore.updateComment(agentId, item.id, text)}
              onRemove={() => draftStore.remove(agentId, item.id)}
              onSend={() => void sendAll()}
            />
          </Fragment>
        ))}

        {/* Clean footer row */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 2,
            gap: 8,
          }}
        >
          <Pressable
            accessibilityRole="button"
            disabled={sending}
            onPress={clearAll}
            style={({ pressed }) => ({
              paddingVertical: 5,
              paddingHorizontal: 8,
              borderRadius: 7,
              opacity: sending ? 0.35 : pressed ? 0.7 : 1,
            })}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>
              {t("draftTray.clear")}
            </Text>
          </Pressable>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {composer ? (
              <Pressable
                accessibilityRole="button"
                disabled={sending}
                onPress={() => void moveIntoComposer()}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface0,
                  opacity: sending ? 0.4 : pressed ? 0.75 : 1,
                })}
              >
                <Icon name="CornerDownLeft" size={12.5} color={colors.foregroundMuted} />
                <Text style={{ color: colors.foreground, fontSize: smSize, fontWeight: "500" }}>
                  {t("draftTray.intoComposer")}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: sending, busy: sending }}
              disabled={sending}
              onPress={() => void sendAll()}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingVertical: 6,
                paddingHorizontal: 12,
                borderRadius: 8,
                backgroundColor: colors.foreground,
                opacity: sending ? 0.55 : pressed ? 0.82 : 1,
              })}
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
  };
}
