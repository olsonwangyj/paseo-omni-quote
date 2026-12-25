/**
 * Compact provider/model/thinking/mode controls for the Side Chat draft panel.
 * Adapted from paseo-quote-codex-style (MIT, Copyright (c) 2026 Chechulin Serhii).
 */
import {
  type PluginAgentPanelProps,
  type PluginPaseoApi,
  useAgent,
  useTranslation,
} from "@getpaseo/plugin/client";
import { Icon, ProviderIcon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useDraftModels } from "./draft-models";
import { messages } from "./i18n";
import type { SideChatSettings } from "./side-chat-actions";
import { listenForMenuDismiss } from "./web";

type Control = "mode" | "model" | "thinking";
type Theme = PluginAgentPanelProps["theme"];
type Option = { id: string; label: string; description?: string; provider?: string };

interface DraftControlsProps {
  paseo: PluginPaseoApi;
  agentId: string;
  theme: Theme;
  settings?: SideChatSettings;
  onChange: (next: SideChatSettings) => void;
  panelHeight: number;
  panelWidth: number;
  tabId: string;
  onAttach: () => void;
  showModelControls: boolean;
}

export function DraftControls({
  paseo,
  agentId,
  theme,
  settings = {},
  onChange,
  panelHeight,
  panelWidth,
  tabId,
  onAttach,
  showModelControls,
}: DraftControlsProps) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const [menu, setMenu] = useState<Control | null>(null);
  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<string>();

  const parent = useAgent(agentId, (agent) => ({
    provider: agent.provider,
    cwd: agent.cwd,
    hostId: agent.hostId,
    model: agent.model,
    mode: agent.currentModeId,
    thinking: agent.thinkingOptionId,
  }));

  const provider = settings.provider ?? parent?.provider;
  const inherited = provider === parent?.provider ? parent : undefined;
  const cwd = parent?.cwd;
  const catalog = useDraftModels(
    { paseo, hostId: parent?.hostId, cwd, provider },
    showModelControls && menu === "model",
    preview,
    search,
  );
  const { availableModels, providers, browsing, snapshot } = catalog;

  const modes = useQuery({
    enabled: showModelControls && Boolean(provider) && !catalog.currentModes?.length,
    staleTime: 60_000,
    retry: 1,
    queryKey: ["omni-quote", parent?.hostId, provider, cwd, "modes"],
    queryFn: async () => {
      const result = await paseo.providers.listModes(provider!, { cwd });
      if (result.error) throw new Error(result.error);
      return result.modes ?? [];
    },
  });

  const cached = inherited ? paseo.agents.ref(agentId).current() : undefined;
  const availableModes = catalog.currentModes?.length
    ? catalog.currentModes
    : modes.data?.length
      ? modes.data
      : cached?.availableModes ?? [];
  const modeId = settings.modeId ?? inherited?.mode ?? catalog.defaultModeId;
  const mode = availableModes.find((item) => item.id === modeId);
  const modelId = settings.modelId ?? inherited?.model ?? cached?.runtimeInfo?.model;
  const model = modelId
    ? availableModels.find((item) => item.id === modelId || item.aliases?.includes(modelId))
    : availableModels.find((item) => item.isDefault && item.isSelectable !== false);
  const levels = model?.thinkingOptions ?? [];
  const effort = settings.thinkingOptionId === undefined ? inherited?.thinking : settings.thinkingOptionId;
  const thinkingId =
    effort ?? model?.defaultThinkingOptionId ?? levels.find((item) => item.isDefault)?.id;
  const selected = { mode: modeId, model: model?.id ?? modelId, thinking: thinkingId };
  const labels = {
    mode: mode?.label ?? modeId ?? t("sideChat.mode"),
    model: model?.label ?? modelId ?? provider ?? t("sideChat.model"),
    thinking: levels.find((level) => level.id === thinkingId)?.label ?? thinkingId ?? t("sideChat.thinking"),
  };

  const modeMenu = menu === "mode";
  const term = search.trim().toLowerCase();
  const visible: Option[] = modeMenu
    ? availableModes.filter((item) => `${item.label} ${item.id}`.toLowerCase().includes(term))
    : menu === "thinking"
      ? levels
      : catalog.results;
  const activeQuery = menu === "mode" ? modes : catalog.modelQuery;
  const searching = menu === "model" && Boolean(term);
  const showProviders = menu === "model" && providers.length > 1 && !searching;
  const compactProviders = panelWidth < 460;
  const controlsId = `omni-side-controls-${tabId}`;

  useEffect(() => {
    if (menu) return listenForMenuDismiss(controlsId, () => setMenu(null));
  }, [menu, controlsId]);

  const choose = ({ id, provider: target }: Option) => {
    if (menu === "mode") onChange({ ...settings, modeId: id });
    if (menu === "thinking" && model) onChange({ ...settings, modelId: model.id, thinkingOptionId: id });
    if (menu === "model") {
      const next = catalog.results.find((item) => item.provider === target && item.id === id);
      if (!target || !next) return;
      const sameProvider = provider === target;
      const returning = target === parent?.provider;
      const previous = sameProvider ? thinkingId : returning ? parent?.thinking : undefined;
      const choices = next.thinkingOptions ?? [];
      const nextEffort =
        choices.find((item) => item.id === previous)?.id ??
        next.defaultThinkingOptionId ??
        choices.find((item) => item.isDefault)?.id ??
        null;
      const defaultMode = providers.find((entry) => entry.provider === target)?.defaultModeId;
      const base = sameProvider
        ? settings
        : returning
          ? {}
          : { provider: target, ...(defaultMode ? { modeId: defaultMode } : {}) };
      onChange({ ...base, modelId: id, thinkingOptionId: nextEffort });
    }
    setMenu(null);
  };

  const fontSize = theme.fontSize?.sm ?? 12.5;
  const iconSize = fontSize + 2;
  const muted = { fontSize, color: colors.foregroundMuted };
  const row = { flexDirection: "row" as const, alignItems: "center" as const };

  const trigger = (control: Control) => {
    const active = menu === control;
    const color = active ? colors.foreground : colors.foregroundMuted;
    const compact = control === "mode" ? panelWidth < 420 : control === "thinking" && panelWidth < 360;
    const icon =
      control === "model"
        ? "Cpu"
        : control === "thinking"
          ? "Brain"
          : mode?.icon ?? (modeId === "full-access" ? "ShieldOff" : "Shield");
    const keyName = control === "model" ? "sideChat.model" : control === "thinking" ? "sideChat.thinking" : "sideChat.mode";

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t(keyName)}: ${labels[control]}`}
        accessibilityState={{ expanded: active }}
        onPress={() => {
          setSearch("");
          setPreview(undefined);
          setMenu(active ? null : control);
        }}
        style={(state) => ({
          ...row,
          gap: 4,
          height: 28,
          borderRadius: 7,
          paddingHorizontal: 5,
          minWidth: 0,
          flexShrink: compact ? 0 : 1,
          maxWidth: control === "mode" ? "36%" : undefined,
          backgroundColor:
            active || state.pressed || ("hovered" in state && state.hovered)
              ? colors.surface2
              : "transparent",
        })}
      >
        {control === "model" && provider ? (
          <ProviderIcon provider={provider} hostId={parent?.hostId} size={iconSize} color={color} />
        ) : (
          <Icon name={icon} size={iconSize} color={color} />
        )}
        {!compact ? (
          <Text numberOfLines={1} style={{ color, fontSize, flexShrink: 1 }}>
            {labels[control]}
          </Text>
        ) : null}
        <Icon name={active ? "ChevronUp" : "ChevronDown"} size={11} color={colors.foregroundMuted} />
      </Pressable>
    );
  };

  return (
    <View testID={controlsId} style={{ ...row, flex: 1, minWidth: 0, gap: panelWidth < 420 ? 2 : 6 }}>
      {Platform.OS === "web" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sideChat.attach")}
          onPress={() => {
            setMenu(null);
            onAttach();
          }}
          style={(state) => ({
            width: 28,
            height: 28,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor:
              state.pressed || ("hovered" in state && state.hovered) ? colors.surface2 : "transparent",
          })}
        >
          <Icon name="Plus" size={iconSize + 1} color={colors.foregroundMuted} />
        </Pressable>
      ) : null}

      {showModelControls ? (
        <>
          {trigger("model")}
          {levels.length || (!model && effort) ? trigger("thinking") : null}
          {trigger("mode")}
        </>
      ) : null}

      {showModelControls && menu ? (
        <View
          style={{
            position: "absolute",
            bottom: 36,
            ...(menu === "model" ? { left: 0 } : { right: 0 }),
            width: "100%",
            maxWidth: menu === "model" ? 480 : modeMenu ? 240 : 270,
            maxHeight: Math.max(120, Math.min(340, panelHeight - 96)),
            padding: modeMenu ? 0 : 5,
            borderRadius: modeMenu ? 8 : 13,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface0,
            zIndex: 10,
          }}
        >
          {modeMenu ? (
            <View
              style={{
                ...row,
                gap: 8,
                height: 40,
                paddingHorizontal: 10,
                borderBottomWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Icon name="Search" color={colors.foregroundMuted} size={iconSize - 2} />
              <TextInput
                autoFocus
                value={search}
                onChangeText={setSearch}
                placeholder={t("sideChat.searchModes")}
                placeholderTextColor={colors.foregroundMuted}
                style={{ flex: 1, minWidth: 0, padding: 0, fontSize, color: colors.foreground, borderWidth: 0 }}
              />
            </View>
          ) : menu === "model" ? (
            <TextInput
              autoFocus
              value={search}
              onChangeText={setSearch}
              placeholder={t("sideChat.searchModels")}
              placeholderTextColor={colors.foregroundMuted}
              style={{
                padding: 8,
                margin: 3,
                fontSize,
                color: colors.foreground,
                backgroundColor: colors.surface1,
                borderRadius: 7,
              }}
            />
          ) : (
            <Text style={{ ...muted, paddingHorizontal: 9, paddingVertical: 6, fontWeight: "600" }}>
              {t("sideChat.thinking")}
            </Text>
          )}

          {menu === "model" && snapshot.isError ? (
            <Pressable accessibilityRole="button" onPress={() => void snapshot.refetch()}>
              <Text style={{ ...muted, padding: 6 }}>
                {t("sideChat.providerError")} {t("sideChat.retry")}
              </Text>
            </Pressable>
          ) : null}

          <View style={{ flexDirection: "row", flexShrink: 1, minHeight: 0 }}>
            {showProviders ? (
              <ScrollView
                style={{
                  width: compactProviders ? 40 : 124,
                  flexGrow: 0,
                  flexShrink: 0,
                  borderRightWidth: 1,
                  borderColor: colors.border,
                }}
                keyboardShouldPersistTaps="handled"
              >
                {providers.map((entry) => {
                  const active = entry === browsing;
                  const color = active ? colors.foreground : colors.foregroundMuted;
                  return (
                    <Pressable
                      key={entry.provider}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => setPreview(entry.provider)}
                      style={{
                        ...row,
                        gap: 6,
                        padding: 8,
                        marginRight: 3,
                        borderRadius: 7,
                        backgroundColor: active ? colors.surface2 : "transparent",
                      }}
                    >
                      <ProviderIcon
                        provider={entry.provider}
                        hostId={parent?.hostId}
                        size={iconSize}
                        color={color}
                      />
                      {!compactProviders ? (
                        <Text style={{ fontSize, color, flexShrink: 1 }} numberOfLines={1}>
                          {entry.label ?? entry.provider}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <ScrollView
              key={`${menu}-${browsing?.provider}-${searching}`}
              style={{ flex: 1, minWidth: 0 }}
              contentContainerStyle={modeMenu ? { paddingVertical: 4 } : undefined}
              keyboardShouldPersistTaps="handled"
            >
              {visible.map((item) => {
                const checked =
                  selected[menu] === item.id && (menu !== "model" || item.provider === provider);
                return (
                  <Pressable
                    key={`${item.provider ?? ""}/${item.id}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked }}
                    onPress={() => choose(item)}
                    style={{
                      ...row,
                      gap: 8,
                      ...(modeMenu ? { minHeight: 32, paddingHorizontal: 10 } : { padding: 8, borderRadius: 7 }),
                      backgroundColor: checked ? colors.surface2 : "transparent",
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text numberOfLines={modeMenu ? 1 : undefined} style={{ color: colors.foreground, fontSize }}>
                        {item.label}
                      </Text>
                      {menu === "thinking" && item.description ? (
                        <Text style={{ ...muted, fontSize: fontSize - 1 }}>{item.description}</Text>
                      ) : null}
                    </View>
                    {checked ? <Icon name="Check" size={14} color={colors.foreground} /> : null}
                  </Pressable>
                );
              })}

              {!visible.length ? (
                <Text style={{ ...muted, padding: 9 }}>
                  {activeQuery.isFetching || (menu === "model" && snapshot.isFetching)
                    ? t("sideChat.loadingOptions")
                    : activeQuery.error?.message ?? t("sideChat.noOptions")}
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      ) : null}
    </View>
  );
}
