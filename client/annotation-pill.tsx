import type { PluginAttachmentItem } from "@getpaseo/plugin";
import {
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  useComposers,
  useTranslation,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import {
  ANNOTATION_SOURCE_ID,
  decodeAnnotationItem,
  mergeAnnotationsToMarkdown,
  updateAnnotationComment,
} from "../shared/annotation";
import { messages } from "./i18n";
import { insertFormattedQuote } from "./insert";
import type { SettingsStore } from "./stores";

function AnnotationQueuePopover({
  theme,
  workspaceId,
  agentId,
  close,
}: PluginComposerPillPopoverProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const [composer] = useComposers({ agentId });
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const { colors } = theme;
  const baseSize = theme.fontSize?.base ?? 14;
  const smSize = theme.fontSize?.sm ?? 12.5;

  const items: PluginAttachmentItem[] = (composer?.attachments ?? [])
    .filter((entry) => entry.sourceId === ANNOTATION_SOURCE_ID)
    .map((entry) => entry.item);

  const removeOne = (itemId: string) => {
    if (!composer) return;
    composer.removeAttachment({ sourceId: ANNOTATION_SOURCE_ID, itemId });
    if (editingId === itemId) setEditingId(null);
    if (items.length <= 1) close();
  };

  const saveEdit = (target: PluginAttachmentItem) => {
    if (!composer) return;
    const updatedList = items.map((item) =>
      item.id === target.id ? updateAnnotationComment(item, editingText) : item,
    );
    // Replace in order so the edited item keeps its original position in the review queue.
    for (const item of items) {
      composer.removeAttachment({ sourceId: ANNOTATION_SOURCE_ID, itemId: item.id });
    }
    for (const item of updatedList) {
      composer.addAttachment({ sourceId: ANNOTATION_SOURCE_ID, item });
    }
    setEditingId(null);
    setEditingText("");
  };

  const mergeAll = async () => {
    if (!composer || items.length === 0) return;
    const merged = mergeAnnotationsToMarkdown(items);
    const count = items.length;
    for (const item of items) {
      composer.removeAttachment({ sourceId: ANNOTATION_SOURCE_ID, itemId: item.id });
    }
    close();
    await insertFormattedQuote(composer, merged);
    toast.show(t("annotations.merged", { count }), { variant: "success" });
  };

  const clearAll = () => {
    if (!composer) return;
    for (const item of items) {
      composer.removeAttachment({ sourceId: ANNOTATION_SOURCE_ID, itemId: item.id });
    }
    toast.show(t("annotations.cleared"));
    close();
  };

  const openSource = (item: PluginAttachmentItem) => {
    const decoded = decodeAnnotationItem(item);
    if (decoded.origin.kind !== "file" && decoded.origin.kind !== "markdown") return;
    try {
      const params =
        decoded.origin.kind === "file"
          ? {
              path: decoded.origin.path,
              ...(decoded.origin.lineStart ? { lineStart: decoded.origin.lineStart } : {}),
              ...(decoded.origin.lineEnd ? { lineEnd: decoded.origin.lineEnd } : {}),
            }
          : { path: decoded.origin.path };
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
          {t("annotations.header", { count: items.length })}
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
        {items.map((item) => {
          const decoded = decodeAnnotationItem(item);
          const isEditing = editingId === item.id;
          const isFileOrigin = decoded.origin.kind === "file" || decoded.origin.kind === "markdown";
          const isTerminalOrigin = decoded.origin.kind === "terminal";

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
                {isFileOrigin ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("annotations.openSource", { source: item.title })}
                    onPress={() => openSource(item)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}
                  >
                    <Icon name="FileCode2" size={13} color={colors.accent} />
                    <Text
                      numberOfLines={1}
                      style={{ color: colors.accent, fontSize: smSize - 0.5, fontWeight: "600", flexShrink: 1 }}
                    >
                      {item.title}
                    </Text>
                  </Pressable>
                ) : isTerminalOrigin ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
                    <Icon name="Terminal" size={13} color={colors.foregroundMuted} />
                    <Text
                      numberOfLines={1}
                      style={{ color: colors.foregroundMuted, fontSize: smSize - 0.5, fontWeight: "500" }}
                    >
                      {item.title}
                    </Text>
                  </View>
                ) : (
                  <View style={{ flex: 1 }} />
                )}

                {!isEditing ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("annotations.edit")}
                    onPress={() => {
                      setEditingId(item.id);
                      setEditingText(decoded.comment);
                    }}
                    hitSlop={6}
                    style={{ padding: 4 }}
                  >
                    <Icon name="Pencil" size={14} color={colors.foregroundMuted} />
                  </Pressable>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("annotations.remove")}
                  onPress={() => removeOne(item.id)}
                  hitSlop={6}
                  style={{ padding: 4 }}
                >
                  <Icon name="Trash2" size={14} color={colors.foregroundMuted} />
                </Pressable>
              </View>

              <View
                style={{
                  borderLeftWidth: 2,
                  borderLeftColor: colors.accent,
                  paddingLeft: 8,
                }}
              >
                <Text
                  numberOfLines={2}
                  style={{ color: colors.foregroundMuted, fontSize: smSize, lineHeight: 17 }}
                >
                  {decoded.preview}
                </Text>
              </View>

              {isEditing ? (
                <View style={{ gap: 6 }}>
                  <TextInput
                    autoFocus
                    multiline
                    value={editingText}
                    onChangeText={setEditingText}
                    placeholder={t("annotations.editCommentPlaceholder")}
                    placeholderTextColor={colors.foregroundMuted}
                    style={{
                      minHeight: 54,
                      maxHeight: 120,
                      padding: 8,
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
                  <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 6 }}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setEditingId(null)}
                      style={{ paddingVertical: 5, paddingHorizontal: 10, borderRadius: 7 }}
                    >
                      <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>
                        {t("annotations.cancel")}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => saveEdit(item)}
                      style={{
                        paddingVertical: 5,
                        paddingHorizontal: 12,
                        borderRadius: 7,
                        backgroundColor: colors.foreground,
                      }}
                    >
                      <Text style={{ color: colors.surface0, fontSize: smSize, fontWeight: "600" }}>
                        {t("annotations.save")}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Text
                  numberOfLines={3}
                  style={{
                    color: decoded.comment ? colors.foreground : colors.foregroundMuted,
                    fontSize: smSize,
                    lineHeight: 18,
                    fontStyle: decoded.comment ? "normal" : "italic",
                  }}
                >
                  {decoded.comment || t("annotations.noComment")}
                </Text>
              )}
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
          onPress={clearAll}
          style={{ paddingVertical: 6, paddingHorizontal: 8, borderRadius: 7 }}
        >
          <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("annotations.clearAll")}</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => void mergeAll()}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: 8,
            backgroundColor: colors.foreground,
          }}
        >
          <Icon name="CornerDownLeft" size={13} color={colors.surface0} />
          <Text style={{ color: colors.surface0, fontSize: smSize, fontWeight: "600" }}>
            {t("annotations.mergeAll")}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function createAnnotationPillComponent(settingsStore: SettingsStore) {
  return function AnnotationPillItem({ agentId, openPopover }: PluginComposerPillItemProps) {
    const { t } = useTranslation(messages);
    const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get, settingsStore.get);
    const [composer] = useComposers({ agentId });

    if ((!settings.enableAnnotations && settings.quoteInsertMode !== "pill") || !composer) return null;

    const count = composer.attachments.filter((item) => item.sourceId === ANNOTATION_SOURCE_ID).length;
    // Zero visual interference when no annotations are queued.
    if (count === 0) return null;

    return (
      <ComposerPill
        icon="MessageSquareQuote"
        label={t("annotations.pillLabel", { count })}
        title={t("annotations.pillTitle")}
        onPress={() => openPopover(AnnotationQueuePopover)}
      />
    );
  };
}
