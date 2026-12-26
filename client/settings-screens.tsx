/**
 * Bilingual host-synced settings screens registered as 4 clean native Paseo settings tabs:
 * 1. General & Appearance
 * 2. Quick Phrases (1–9)
 * 3. Side Chat
 * 4. Shortcuts
 */
import { type PluginSurfaceProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  DEFAULT_SHORTCUTS,
  DEFAULT_SIDE_CHAT_CONFIG,
  hasShortcutConflict,
  MAX_FOLLOW_UPS,
  normalizeShortcutKey,
  omniQuoteSettings,
  resolveSettings,
  resolveShortcuts,
  resolveSideChatConfig,
  type DesktopSheetEntry,
  type FollowUp,
  type OmniQuoteSettingsValues,
  type QuoteInsertMode,
  type ResolvedOmniQuoteSettings,
  type ShortcutsConfig,
} from "../shared/settings";
import { defaultFollowUps, messages, phraseTemplates } from "./i18n";

export interface SettingsCallbacks {
  onApplied(resolved: ResolvedOmniQuoteSettings): void;
}

function InvalidSettingsView({
  theme,
  error,
  onReset,
}: {
  theme: PluginSurfaceProps["theme"];
  error: unknown;
  onReset: () => void;
}) {
  const { t } = useTranslation(messages);
  return (
    <SettingsSection title={t("settings.tabGeneral")}>
      <SettingsCard>
        <SettingsAction
          label={t("settings.invalid")}
          hint={String(error)}
          actionLabel={t("settings.restore")}
          onPress={onReset}
        />
      </SettingsCard>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>
        {String(error)}
      </Text>
    </SettingsSection>
  );
}

// ---------------------------------------------------------------------------
// Tab 1: General & Appearance

export function createGeneralSettingsScreen({ onApplied }: SettingsCallbacks) {
  return function GeneralSettingsScreen({ theme }: PluginSurfaceProps) {
    const { t } = useTranslation(messages);
    const toast = useToast();
    const settings = useSettings(omniQuoteSettings);

    if (settings.status === "loading") return <Loading />;
    if (settings.status === "error") {
      return (
        <Text style={{ color: theme.colors.statusDanger }}>
          {t("settings.readFailed", { error: String(settings.error) })}
        </Text>
      );
    }
    if (settings.status === "invalid") {
      return (
        <InvalidSettingsView
          theme={theme}
          error={settings.error}
          onReset={() =>
            void settings.reset().then((ok) => {
              if (ok) onApplied(resolveSettings({}));
            })
          }
        />
      );
    }

    const resolved = resolveSettings(settings.values);

    const patch = async (next: Partial<OmniQuoteSettingsValues>) => {
      const merged: OmniQuoteSettingsValues = {
        ...settings.values,
        ...next,
      };
      const ok = await settings.save(merged, settings.revision);
      if (ok) {
        onApplied(resolveSettings(merged));
        toast.show(t("settings.saved"));
      }
    };

    return (
      <View style={{ gap: 18 }}>
        <SettingsSection title={t("settings.modulesSection")}>
          <SettingsCard>
            <SettingsSwitch
              label={t("settings.enableSelectionBar")}
              hint={t("settings.enableSelectionBarHint")}
              value={resolved.enableSelectionBar}
              onValueChange={(value) => void patch({ enableSelectionBar: value })}
            />
            <SettingsSwitch
              label={t("settings.enableAnnotations")}
              hint={t("settings.enableAnnotationsHint")}
              value={resolved.enableAnnotations}
              onValueChange={(value) => void patch({ enableAnnotations: value })}
            />
            <SettingsSwitch
              label={t("settings.enableSideChat")}
              hint={t("settings.enableSideChatHint")}
              value={resolved.sideChat.enabled}
              onValueChange={(value) =>
                void patch({ sideChat: { ...resolved.sideChat, enabled: value } })
              }
            />
          </SettingsCard>
        </SettingsSection>

        <SettingsSection title={t("settings.sourcesSection")}>
          <SettingsCard>
            <SettingsSwitch
              label={t("settings.enableTerminalSource")}
              hint={t("settings.enableTerminalSourceHint")}
              value={resolved.enableTerminalSource}
              onValueChange={(value) => void patch({ enableTerminalSource: value })}
            />
            <SettingsSwitch
              label={t("settings.enableFileSource")}
              hint={t("settings.enableFileSourceHint")}
              value={resolved.enableFileSource}
              onValueChange={(value) => void patch({ enableFileSource: value })}
            />
          </SettingsCard>
        </SettingsSection>

        <SettingsSection title={t("settings.appearanceSection")}>
          <SettingsCard>
            <SettingsSwitch
              label={t("settings.renderQuoteCards")}
              hint={t("settings.renderQuoteCardsHint")}
              value={resolved.renderQuoteCards}
              onValueChange={(value) => void patch({ renderQuoteCards: value })}
            />
            <SettingsSelect<QuoteInsertMode>
              label={t("settings.quoteInsertMode")}
              hint={t("settings.quoteInsertModeHint")}
              value={resolved.quoteInsertMode}
              options={[
                { value: "inline", label: t("settings.insertModeInline") },
                { value: "pill", label: t("settings.insertModePill") },
              ]}
              onValueChange={(value) => void patch({ quoteInsertMode: value })}
            />
            <SettingsSwitch
              label={t("settings.showPhrasesInline")}
              hint={t("settings.showPhrasesInlineHint")}
              value={resolved.showPhrasesInline}
              onValueChange={(value) => void patch({ showPhrasesInline: value })}
            />
            <SettingsSelect<DesktopSheetEntry>
              label={t("settings.desktopSheetEntry")}
              hint={t("settings.desktopSheetEntryHint")}
              value={resolved.desktopSheetEntry}
              options={[
                { value: "none", label: t("settings.entryNone") },
                { value: "header", label: t("settings.entryHeader") },
                { value: "pill", label: t("settings.entryPill") },
              ]}
              onValueChange={(value) => void patch({ desktopSheetEntry: value })}
            />
          </SettingsCard>
        </SettingsSection>
      </View>
    );
  };
}

// ---------------------------------------------------------------------------
// Tab 2: Quick Phrases (1–9)

export function createPhrasesSettingsScreen({ onApplied }: SettingsCallbacks) {
  return function PhrasesSettingsScreen({ theme }: PluginSurfaceProps) {
    const { t } = useTranslation(messages);
    const toast = useToast();
    const settings = useSettings(omniQuoteSettings);
    const [draft, setDraft] = useState<{ revision: string; followUps: FollowUp[] } | null>(null);
    const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
    const { colors } = theme;
    const smSize = theme.fontSize?.sm ?? 12.5;

    useEffect(() => {
      if (settings.status !== "ready") return;
      if (draft === null) {
        setDraft({
          revision: settings.revision,
          followUps: [...(settings.values.followUps ?? defaultFollowUps(t))],
        });
      }
    }, [settings, draft, t]);

    if (settings.status === "loading" || !draft) return <Loading />;
    if (settings.status === "error") {
      return (
        <Text style={{ color: colors.statusDanger }}>
          {t("settings.readFailed", { error: String(settings.error) })}
        </Text>
      );
    }
    if (settings.status === "invalid") {
      return (
        <InvalidSettingsView
          theme={theme}
          error={settings.error}
          onReset={() => void settings.reset().then(() => setDraft(null))}
        />
      );
    }

    const currentSaved = settings.values.followUps ?? defaultFollowUps(t);
    const normalized = draft.followUps.map((f) => ({ label: f.label.trim(), text: f.text.trim() }));
    const incomplete = normalized.some((f) => !f.label || !f.text);
    const dirty = JSON.stringify(normalized) !== JSON.stringify(currentSaved);
    const atLimit = draft.followUps.length >= MAX_FOLLOW_UPS;
    const templates = phraseTemplates(t);

    const updateOne = (index: number, patch: Partial<FollowUp>) => {
      setDraft({
        ...draft,
        followUps: draft.followUps.map((item, i) => (i === index ? { ...item, ...patch } : item)),
      });
    };

    const moveOne = (index: number, delta: -1 | 1) => {
      const target = index + delta;
      if (target < 0 || target >= draft.followUps.length) return;
      const next = [...draft.followUps];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved!);
      setDraft({ ...draft, followUps: next });
      if (expandedIndex === index) setExpandedIndex(target);
      else if (expandedIndex === target) setExpandedIndex(index);
    };

    const removeOne = (index: number) => {
      setDraft({ ...draft, followUps: draft.followUps.filter((_, i) => i !== index) });
      if (expandedIndex === index) setExpandedIndex(null);
    };

    const addOne = (initial: FollowUp = { label: "", text: "" }, open = true) => {
      if (atLimit) return;
      const idx = draft.followUps.length;
      setDraft({ ...draft, followUps: [...draft.followUps, initial] });
      if (open) setExpandedIndex(idx);
    };

    const save = async () => {
      if (incomplete) return;
      const merged: OmniQuoteSettingsValues = {
        ...settings.values,
        followUps: normalized,
      };
      const ok = await settings.save(merged, draft.revision);
      if (ok) {
        onApplied(resolveSettings(merged));
        setDraft(null);
        setExpandedIndex(null);
        toast.show(t("settings.saved"));
      }
    };

    return (
      <View style={{ gap: 16 }}>
        <SettingsSection
          title={t("settings.phrasesTitle", { count: draft.followUps.length, max: MAX_FOLLOW_UPS })}
          trailing={
            <Pressable
              accessibilityRole="button"
              disabled={atLimit}
              onPress={() => addOne()}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: colors.surface1,
                borderWidth: 1,
                borderColor: colors.border,
                opacity: atLimit ? 0.45 : 1,
              }}
            >
              <Icon name="Plus" size={13} color={colors.accent} />
              <Text style={{ color: colors.accent, fontSize: smSize, fontWeight: "600" }}>
                {t("settings.addPhrase")}
              </Text>
            </Pressable>
          }
        >
          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.foregroundMuted, fontSize: smSize, lineHeight: 18 }}>
              {t("settings.phrasesHint")}
            </Text>

            {draft.followUps.length === 0 ? (
              <View
                style={{
                  padding: 18,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderStyle: "dashed",
                  borderColor: colors.border,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>
                  {t("settings.emptyPhrases")}
                </Text>
              </View>
            ) : (
              draft.followUps.map((item, idx) => {
                const isOpen = expandedIndex === idx;
                return (
                  <View
                    key={idx}
                    style={{
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: isOpen ? colors.accent : colors.border,
                      backgroundColor: colors.surface1,
                      overflow: "hidden",
                    }}
                  >
                    <Pressable
                      onPress={() => setExpandedIndex(isOpen ? null : idx)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        paddingVertical: 9,
                        paddingHorizontal: 11,
                        gap: 9,
                      }}
                    >
                      <View
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: colors.surface0,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text
                          style={{
                            color: colors.foregroundMuted,
                            fontSize: 11.5,
                            fontWeight: "700",
                            fontFamily: "monospace",
                          }}
                        >
                          {idx + 1}
                        </Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          numberOfLines={1}
                          style={{ color: colors.foreground, fontSize: smSize + 0.5, fontWeight: "600" }}
                        >
                          {item.label.trim() || t("settings.untitled")}
                        </Text>
                        <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: smSize - 0.5 }}>
                          {item.text.trim() || t("settings.textPlaceholder")}
                        </Text>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Pressable disabled={idx === 0} onPress={() => moveOne(idx, -1)} style={{ padding: 4, opacity: idx === 0 ? 0.3 : 1 }}>
                          <Icon name="ChevronUp" size={15} color={colors.foregroundMuted} />
                        </Pressable>
                        <Pressable
                          disabled={idx === draft.followUps.length - 1}
                          onPress={() => moveOne(idx, 1)}
                          style={{ padding: 4, opacity: idx === draft.followUps.length - 1 ? 0.3 : 1 }}
                        >
                          <Icon name="ChevronDown" size={15} color={colors.foregroundMuted} />
                        </Pressable>
                        <Pressable onPress={() => removeOne(idx)} style={{ padding: 4 }}>
                          <Icon name="Trash2" size={15} color={colors.statusDanger} />
                        </Pressable>
                      </View>
                    </Pressable>

                    {isOpen ? (
                      <View
                        style={{
                          borderTopWidth: 1,
                          borderTopColor: colors.border,
                          backgroundColor: colors.surface0,
                          padding: 11,
                          gap: 8,
                        }}
                      >
                        <View style={{ gap: 4 }}>
                          <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 1, fontWeight: "600" }}>
                            {t("settings.labelField")}
                          </Text>
                          <TextInput
                            value={item.label}
                            onChangeText={(label) => updateOne(idx, { label })}
                            placeholder={t("settings.labelPlaceholder")}
                            placeholderTextColor={colors.foregroundMuted}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 7,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: colors.border,
                              backgroundColor: colors.surface1,
                              color: colors.foreground,
                              fontSize: smSize + 0.5,
                            }}
                          />
                        </View>
                        <View style={{ gap: 4 }}>
                          <Text style={{ color: colors.foregroundMuted, fontSize: smSize - 1, fontWeight: "600" }}>
                            {t("settings.textField")}
                          </Text>
                          <TextInput
                            multiline
                            value={item.text}
                            onChangeText={(text) => updateOne(idx, { text })}
                            placeholder={t("settings.textPlaceholder")}
                            placeholderTextColor={colors.foregroundMuted}
                            style={{
                              minHeight: 56,
                              paddingHorizontal: 10,
                              paddingVertical: 7,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: colors.border,
                              backgroundColor: colors.surface1,
                              color: colors.foreground,
                              fontSize: smSize + 0.5,
                              textAlignVertical: "top",
                            }}
                          />
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        </SettingsSection>

        <SettingsSection title={t("settings.templatesTitle")}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
            {templates.map((tpl) => {
              const exists = draft.followUps.some(
                (item) => item.label.trim().toLowerCase() === tpl.label.toLowerCase(),
              );
              return (
                <Pressable
                  key={tpl.label}
                  disabled={exists || atLimit}
                  onPress={() => addOne(tpl, false)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingVertical: 5,
                    paddingHorizontal: 10,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.surface1,
                    opacity: exists || atLimit ? 0.45 : 1,
                  }}
                >
                  <Icon name={exists ? "Check" : "Plus"} size={12} color={exists ? colors.foregroundMuted : colors.accent} />
                  <Text style={{ color: colors.foreground, fontSize: smSize }}>{tpl.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </SettingsSection>

        {incomplete ? (
          <Text style={{ color: colors.statusDanger, fontSize: smSize }}>{t("settings.incompleteWarning")}</Text>
        ) : null}

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Pressable
            onPress={() => setDraft({ ...draft, followUps: defaultFollowUps(t) })}
            style={{ paddingVertical: 7, paddingHorizontal: 10 }}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("settings.resetTab")}</Text>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {dirty ? (
              <Pressable
                onPress={() => setDraft(null)}
                style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8 }}
              >
                <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("settings.discard")}</Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={!dirty || incomplete || settings.saving}
              onPress={() => void save()}
              style={{
                paddingVertical: 7,
                paddingHorizontal: 14,
                borderRadius: 8,
                backgroundColor: colors.foreground,
                opacity: !dirty || incomplete ? 0.4 : 1,
              }}
            >
              <Text style={{ color: colors.surface0, fontSize: smSize, fontWeight: "600" }}>
                {t("settings.save")}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  };
}

// ---------------------------------------------------------------------------
// Tab 3: Side Chat

export function createSideChatSettingsScreen({ onApplied }: SettingsCallbacks) {
  return function SideChatSettingsScreen({ theme }: PluginSurfaceProps) {
    const { t } = useTranslation(messages);
    const toast = useToast();
    const settings = useSettings(omniQuoteSettings);

    if (settings.status === "loading") return <Loading />;
    if (settings.status === "error") {
      return (
        <Text style={{ color: theme.colors.statusDanger }}>
          {t("settings.readFailed", { error: String(settings.error) })}
        </Text>
      );
    }
    if (settings.status === "invalid") {
      return (
        <InvalidSettingsView
          theme={theme}
          error={settings.error}
          onReset={() => void settings.reset()}
        />
      );
    }

    const sideChat = resolveSideChatConfig(settings.values.sideChat);
    const saveSideChat = async (patch: Partial<typeof sideChat>) => {
      const merged: OmniQuoteSettingsValues = {
        ...settings.values,
        sideChat: { ...sideChat, ...patch },
      };
      const ok = await settings.save(merged, settings.revision);
      if (ok) {
        onApplied(resolveSettings(merged));
        toast.show(t("settings.saved"));
      }
    };

    const budgetValue =
      sideChat.contextCharBudget <= 20_000
        ? "20000"
        : sideChat.contextCharBudget <= 60_000
          ? "60000"
          : "100000";

    return (
      <View style={{ gap: 16 }}>
        <SettingsSection title={t("settings.sideChatSection")}>
          <SettingsCard>
            <SettingsSwitch
              label={t("settings.sideChatEnabled")}
              hint={t("settings.sideChatEnabledHint")}
              value={sideChat.enabled}
              onValueChange={(enabled) => void saveSideChat({ enabled })}
            />
            <SettingsSwitch
              label={t("settings.reuseExisting")}
              hint={t("settings.reuseExistingHint")}
              value={sideChat.reuseExisting}
              onValueChange={(reuseExisting) => void saveSideChat({ reuseExisting })}
            />
            <SettingsSwitch
              label={t("settings.readOnlyGuard")}
              hint={t("settings.readOnlyGuardHint")}
              value={sideChat.readOnlyGuard}
              onValueChange={(readOnlyGuard) => void saveSideChat({ readOnlyGuard })}
            />
            <SettingsSelect<"20000" | "60000" | "100000">
              label={t("settings.contextBudget")}
              hint={t("settings.contextBudgetHint")}
              value={budgetValue}
              options={[
                { value: "20000", label: t("settings.budgetCompact") },
                { value: "60000", label: t("settings.budgetBalanced") },
                { value: "100000", label: t("settings.budgetFull") },
              ]}
              onValueChange={(value) =>
                void saveSideChat({ contextCharBudget: Number.parseInt(value, 10) })
              }
            />
            <SettingsAction
              label={t("settings.resetTab")}
              actionLabel={t("settings.restore")}
              onPress={() => void saveSideChat({ ...DEFAULT_SIDE_CHAT_CONFIG })}
            />
          </SettingsCard>
        </SettingsSection>
      </View>
    );
  };
}

// ---------------------------------------------------------------------------
// Tab 4: Shortcuts

export function createShortcutsSettingsScreen({ onApplied }: SettingsCallbacks) {
  return function ShortcutsSettingsScreen({ theme }: PluginSurfaceProps) {
    const { t } = useTranslation(messages);
    const toast = useToast();
    const settings = useSettings(omniQuoteSettings);
    const [draft, setDraft] = useState<{ revision: string; shortcuts: ShortcutsConfig } | null>(null);
    const { colors } = theme;
    const smSize = theme.fontSize?.sm ?? 12.5;

    useEffect(() => {
      if (settings.status !== "ready") return;
      if (draft === null) {
        setDraft({
          revision: settings.revision,
          shortcuts: resolveShortcuts(settings.values.shortcuts),
        });
      }
    }, [settings, draft]);

    if (settings.status === "loading" || !draft) return <Loading />;
    if (settings.status === "error") {
      return (
        <Text style={{ color: colors.statusDanger }}>
          {t("settings.readFailed", { error: String(settings.error) })}
        </Text>
      );
    }
    if (settings.status === "invalid") {
      return (
        <InvalidSettingsView
          theme={theme}
          error={settings.error}
          onReset={() => void settings.reset().then(() => setDraft(null))}
        />
      );
    }

    const currentSaved = resolveShortcuts(settings.values.shortcuts);
    const normalized = resolveShortcuts(draft.shortcuts);
    const conflict = hasShortcutConflict(normalized);
    const dirty = JSON.stringify(normalized) !== JSON.stringify(currentSaved);

    const updateKey = (field: "quoteKey" | "annotateKey" | "sideChatKey" | "copyKey", raw: string) => {
      setDraft({
        ...draft,
        shortcuts: { ...draft.shortcuts, [field]: normalizeShortcutKey(raw) },
      });
    };

    const save = async () => {
      if (conflict) return;
      const merged: OmniQuoteSettingsValues = {
        ...settings.values,
        shortcuts: normalized,
      };
      const ok = await settings.save(merged, draft.revision);
      if (ok) {
        onApplied(resolveSettings(merged));
        setDraft(null);
        toast.show(t("settings.saved"));
      }
    };

    const keyInput = (
      label: string,
      field: "quoteKey" | "annotateKey" | "sideChatKey" | "copyKey",
      hint?: string,
    ) => (
      <SettingsRow key={field} label={label} hint={hint}>
        <TextInput
          value={draft.shortcuts[field].toUpperCase()}
          onChangeText={(value) => updateKey(field, value)}
          placeholder="—"
          placeholderTextColor={colors.foregroundMuted}
          maxLength={2}
          editable={draft.shortcuts.enabled}
          style={{
            width: 44,
            height: 32,
            textAlign: "center",
            borderRadius: 7,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface0,
            color: colors.foreground,
            fontSize: smSize + 0.5,
            fontWeight: "700",
            fontFamily: "monospace",
            opacity: draft.shortcuts.enabled ? 1 : 0.45,
          }}
        />
      </SettingsRow>
    );

    return (
      <View style={{ gap: 16 }}>
        <SettingsSection title={t("settings.shortcutsSection")}>
          <View style={{ gap: 8 }}>
            <Text style={{ color: colors.foregroundMuted, fontSize: smSize, lineHeight: 18 }}>
              {t("settings.shortcutsHint")}
            </Text>
            <SettingsCard>
              <SettingsSwitch
                label={t("settings.shortcutsEnabled")}
                value={draft.shortcuts.enabled}
                onValueChange={(enabled) =>
                  setDraft({ ...draft, shortcuts: { ...draft.shortcuts, enabled } })
                }
              />
              {keyInput(t("settings.quoteKey"), "quoteKey")}
              {keyInput(t("settings.annotateKey"), "annotateKey")}
              {keyInput(t("settings.sideChatKey"), "sideChatKey")}
              {keyInput(t("settings.copyKey"), "copyKey", t("settings.copyKeyHint"))}
              <SettingsSwitch
                label={t("settings.phraseDigits")}
                hint={t("settings.phraseDigitsHint")}
                value={draft.shortcuts.phraseDigits}
                disabled={!draft.shortcuts.enabled}
                onValueChange={(phraseDigits) =>
                  setDraft({ ...draft, shortcuts: { ...draft.shortcuts, phraseDigits } })
                }
              />
            </SettingsCard>
          </View>
        </SettingsSection>

        {conflict ? (
          <Text style={{ color: colors.statusDanger, fontSize: smSize }}>
            {t("settings.conflictWarning")}
          </Text>
        ) : null}

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Pressable
            onPress={() => setDraft({ ...draft, shortcuts: { ...DEFAULT_SHORTCUTS } })}
            style={{ paddingVertical: 7, paddingHorizontal: 10 }}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("settings.resetTab")}</Text>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {dirty ? (
              <Pressable
                onPress={() => setDraft(null)}
                style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8 }}
              >
                <Text style={{ color: colors.foregroundMuted, fontSize: smSize }}>{t("settings.discard")}</Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={!dirty || conflict || settings.saving}
              onPress={() => void save()}
              style={{
                paddingVertical: 7,
                paddingHorizontal: 14,
                borderRadius: 8,
                backgroundColor: colors.foreground,
                opacity: !dirty || conflict ? 0.4 : 1,
              }}
            >
              <Text style={{ color: colors.surface0, fontSize: smSize, fontWeight: "600" }}>
                {t("settings.save")}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  };
}
