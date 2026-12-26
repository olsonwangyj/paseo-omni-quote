import { settingsRpc } from "@getpaseo/plugin";
import {
  type PluginButtonContentProps,
  type PluginButtonRegistration,
  type PluginClientContext,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  useTranslation,
} from "@getpaseo/plugin/client";
import { ComposerPill, copyText, Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { annotationAttachmentSource } from "./shared/annotation";
import { quotePreview } from "./shared/format";
import {
  buildQuotedTimelineItemId,
  parseQuotedUserMessage,
  QuotedMessageDataSchema,
} from "./shared/quote-message";
import {
  omniQuoteSettings,
  resolveSettings,
  usableFollowUps,
  type DesktopSheetEntry,
  type ResolvedOmniQuoteSettings,
} from "./shared/settings";
import { createAnnotationPillComponent } from "./client/annotation-pill";
import { defaultFollowUps, messages } from "./client/i18n";
import { insertFormattedQuote } from "./client/insert";
import { createQuoteDraftStore, type QuoteDraftStore } from "./client/quote-draft-store";
import { createQuoteDraftTrayComponent } from "./client/quote-draft-tray";
import { OmniQuoteSheet } from "./client/quote-sheet";
import { QuotedUserMessageCard } from "./client/quote-timeline-item";
import {
  createGeneralSettingsScreen,
  createPhrasesSettingsScreen,
  createShortcutsSettingsScreen,
  createSideChatSettingsScreen,
} from "./client/settings-screens";
import {
  createSideChatPanelComponent,
  createSideDraftPanelComponent,
} from "./client/side-chat-panel";
import {
  createSheetModalStore,
  createSideChatRegistry,
  createSimpleStore,
  type SettingsStore,
  type SheetModalStore,
  type SideChatRegistry,
} from "./client/stores";
import { installWebSelectionBar } from "./client/web";
import { joinWebQuoteRegistry, type WebQuoteMember } from "./client/web-registry";

const OPEN_SHEET_ACTION = "open-quote-sheet";
let nextPillInstanceId = 1;

function createAnnotationId(): string {
  return `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function contribute(client: PluginClientContext) {
  const settingsStore = createSimpleStore<ResolvedOmniQuoteSettings>(resolveSettings({}));
  const sideChatRegistry = createSideChatRegistry();
  const modalStore = createSheetModalStore();
  const draftStore = createQuoteDraftStore();

  let stopped = false;
  let readingSettings = false;
  let currentHeaderEntry: DesktopSheetEntry = "none";
  let removeHeaderButtons: (() => void) | null = null;

  const syncHeaderEntry = (entry: DesktopSheetEntry) => {
    if (stopped || Platform.OS !== "web" || entry === currentHeaderEntry) return;
    currentHeaderEntry = entry;
    removeHeaderButtons?.();
    removeHeaderButtons = null;
    if (entry === "header") {
      removeHeaderButtons = registerHeaderButtons(client, settingsStore, sideChatRegistry, draftStore);
    }
  };

  let webMembership: { leave(): void; changed(): void } | null = null;

  const applyResolvedSettings = (resolved: ResolvedOmniQuoteSettings) => {
    if (stopped) return;
    settingsStore.set(resolved);
    syncHeaderEntry(resolved.desktopSheetEntry);
    webMembership?.changed();
  };

  const refreshSettings = () => {
    if (readingSettings || stopped) return;
    readingSettings = true;
    client
      .rpc(settingsRpc(omniQuoteSettings.id).read, {})
      .then((result) => {
        if (stopped || result.status !== "ready") return;
        const parsed = omniQuoteSettings.schema.safeParse(result.values);
        if (!parsed.success) return;
        applyResolvedSettings(resolveSettings(parsed.data));
      })
      .catch(() => {
        // Keep last known settings on transient error.
      })
      .finally(() => {
        readingSettings = false;
      });
  };

  // 0. Native Quote Card timeline transformer & renderer for quoted user messages
  const removeQuoteTimelineTransformer = client.addTimelineTransformer({
    id: "quoted-user-message",
    query: { itemType: "user_message" },
    transform({ item }) {
      if (!settingsStore.get().renderQuoteCards) return undefined;
      if (item.images?.length) return undefined;
      const data = parseQuotedUserMessage(item.text);
      if (!data) return undefined;
      return {
        items: [
          {
            type: "plugin",
            // Paseo keys plugin timeline items by `${pluginId}/${id}`; a unique id per message
            // keeps multiple quoted messages in one conversation from colliding.
            id: buildQuotedTimelineItemId(item),
            kind: "quoted-user-message",
            version: 1,
            data,
          },
        ],
      };
    },
  });

  const removeQuoteTimelineRenderer = client.addTimelineRenderer({
    kind: "quoted-user-message",
    version: 1,
    schema: QuotedMessageDataSchema,
    Component: QuotedUserMessageCard,
  });

  // 1. Official attachment source for queued quotes & review notes (cross-platform)
  const removeAttachmentSource = client.addAttachmentSource({
    ...annotationAttachmentSource,
    title: messages.message("annotations.sourceTitle"),
    pickerTitle: messages.message("annotations.sourcePickerTitle"),
    searchPlaceholder: messages.message("annotations.sourceSearchPlaceholder"),
  });

  // 2. Paired Quote-Bubble + Description Tray at bottom of chat (hidden when empty)
  let removeQuoteDraftTray: (() => void) | null = null;
  if (client.addChatFooterItem) {
    removeQuoteDraftTray = client.addChatFooterItem({
      id: "quote-draft-tray",
      Component: createQuoteDraftTrayComponent(draftStore),
    });
  }

  // 2b. Compact ComposerPill for queued quotes & annotations (strictly hidden when count === 0)
  const removeAnnotationPill = client.addComposerPillItem({
    id: "annotations",
    title: messages.message("annotations.pillTitle"),
    Component: createAnnotationPillComponent(draftStore),
  });

  // 3. Mobile Quote Drawer ComposerPill (+ Alt+Shift+Q modal host on desktop)
  const removeQuoteDrawerPill = registerQuoteDrawerPill(
    client,
    settingsStore,
    sideChatRegistry,
    modalStore,
    draftStore,
  );

  // 4. Codex-style Side Chat panels (draft + native AgentChat view)
  const removeSideDraftPanel = client.addAgentPanel({
    id: "side-draft",
    title: messages.message("sideChat.draftTitle"),
    icon: "MessageCirclePlus",
    locations: ["explorer", "workspace"],
    minWidth: 340,
    Component: createSideDraftPanelComponent(client, sideChatRegistry, settingsStore),
  });

  const removeSideChatPanel = client.addAgentPanel({
    id: "side-chat",
    title: messages.message("sideChat.panelTitle"),
    icon: "MessagesSquare",
    locations: ["explorer", "workspace"],
    minWidth: 340,
    Component: createSideChatPanelComponent(client),
  });

  // 5. Bilingual 4-tab Settings screens under Settings -> Plugins -> OmniQuote
  const callbacks = { onApplied: applyResolvedSettings };
  const removeSettingsGeneral = client.addSettingsScreen({
    id: "general",
    title: messages.message("settings.tabGeneral"),
    icon: "SlidersHorizontal",
    Component: createGeneralSettingsScreen(callbacks),
  });
  const removeSettingsPhrases = client.addSettingsScreen({
    id: "phrases",
    title: messages.message("settings.tabPhrases"),
    icon: "Zap",
    Component: createPhrasesSettingsScreen(callbacks),
  });
  const removeSettingsSideChat = client.addSettingsScreen({
    id: "side-chat",
    title: messages.message("settings.tabSideChat"),
    icon: "MessagesSquare",
    Component: createSideChatSettingsScreen(callbacks),
  });
  const removeSettingsShortcuts = client.addSettingsScreen({
    id: "shortcuts",
    title: messages.message("settings.tabShortcuts"),
    icon: "Keyboard",
    Component: createShortcutsSettingsScreen(callbacks),
  });

  // 6. Native Action, Keybinding (Alt+Shift+Q), and Command Center item
  const removeAction = client.addAction({
    id: OPEN_SHEET_ACTION,
    title: messages.message("sheet.openAction"),
    icon: "TextQuote",
    context: "agent",
    run({ agent }) {
      modalStore.toggle(agent.id);
    },
  });
  const removeKeybinding = client.addKeybinding({
    action: OPEN_SHEET_ACTION,
    combo: "Alt+Shift+Q",
  });
  const removeCommandItem = client.addCommandCenterItem({
    id: "open-omni-quote-drawer",
    action: OPEN_SHEET_ACTION,
    keywords: ["quote", "annotate", "side chat", "引用", "批注", "旁路问"],
  });

  // 7. Desktop / Web restrained floating selection bar (joined into window-wide singleton registry)
  if (Platform.OS === "web") {
    const member: WebQuoteMember = {
      owns(agentId) {
        return (agentId ? client.composers({ agentId }) : client.composers({ focused: true })).length > 0;
      },
      async quote(formattedQuote, agentId, followUp = "", meta) {
        const [composer] = agentId ? client.composers({ agentId }) : client.composers({ focused: true });
        if (!composer) return false;
        if (settingsStore.get().quoteInsertMode === "pill" && agentId) {
          draftStore.add(agentId, {
            id: createAnnotationId(),
            quote: formattedQuote,
            comment: followUp.trim(),
            preview: meta?.preview?.trim() || quotePreview(formattedQuote),
            origin: meta?.origin ?? { kind: "chat", agentId },
          });
          return true;
        }
        await insertFormattedQuote(composer, formattedQuote, followUp);
        return true;
      },
      async annotate({ agentId, formattedQuote, comment, preview, origin }) {
        const [composer] = agentId ? client.composers({ agentId }) : client.composers({ focused: true });
        if (!composer) return null;
        if (agentId) {
          return draftStore.add(agentId, {
            id: createAnnotationId(),
            quote: formattedQuote,
            comment: comment.trim(),
            preview: preview.trim() || quotePreview(formattedQuote),
            origin,
          });
        }
        await insertFormattedQuote(composer, formattedQuote, comment.trim());
        return 1;
      },
      async openSideChat({ agentId, selection }) {
        const agent = client.paseo.agents.ref(agentId);
        const snapshot = agent.current() ?? (await agent.refresh())?.agent;
        if (!snapshot?.workspaceId) return false;
        sideChatRegistry.enqueueQuote(agentId, selection);
        client.workspaceLayout(snapshot.workspaceId).open(
          { panelId: "side-draft", params: { agentId } },
          { placement: { type: "explorer" } },
        );
        return true;
      },
      copy: copyText,
      settings: () => settingsStore.get(),
      followUps: () => {
        const saved = settingsStore.get().followUps;
        const fallback = defaultFollowUps((key) => client.i18n.t(messages, key));
        return usableFollowUps(saved ?? fallback);
      },
      t: (key, params) =>
        (client.i18n.t as (m: typeof messages, k: string, p?: Record<string, string | number>) => string)(
          messages,
          key,
          params,
        ),
      refresh: refreshSettings,
    };
    webMembership = joinWebQuoteRegistry(member, installWebSelectionBar);
  }

  refreshSettings();

  return () => {
    stopped = true;
    webMembership?.leave();
    webMembership = null;
    removeHeaderButtons?.();
    removeHeaderButtons = null;
    removeCommandItem();
    removeKeybinding();
    removeAction();
    removeSettingsShortcuts();
    removeSettingsSideChat();
    removeSettingsPhrases();
    removeSettingsGeneral();
    removeSideChatPanel();
    removeSideDraftPanel();
    removeQuoteDrawerPill();
    removeAnnotationPill();
    removeQuoteDraftTray?.();
    removeQuoteDraftTray = null;
    removeAttachmentSource();
    removeQuoteTimelineRenderer();
    removeQuoteTimelineTransformer();
  };
}

function registerQuoteDrawerPill(
  client: PluginClientContext,
  settingsStore: SettingsStore,
  sideChatRegistry: SideChatRegistry,
  modalStore: SheetModalStore,
  draftStore: QuoteDraftStore,
): () => void {
  const PopoverContent = (props: PluginComposerPillPopoverProps) => (
    <OmniQuoteSheet
      {...props}
      client={client}
      settingsStore={settingsStore}
      sideChatRegistry={sideChatRegistry}
      draftStore={draftStore}
    />
  );

  function QuoteDrawerPillItem(props: PluginComposerPillItemProps) {
    const { workspaceId, agentId, theme, host, layout, openPopover, openScreen } = props;
    const { t } = useTranslation(messages);
    const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.get, settingsStore.get);
    const instanceIdRef = useRef(0);
    if (instanceIdRef.current === 0) instanceIdRef.current = nextPillInstanceId++;
    const instanceId = instanceIdRef.current;

    useEffect(() => {
      if (!agentId) return;
      modalStore.claimHost(agentId, instanceId);
      return () => modalStore.releaseHost(agentId, instanceId);
    }, [agentId, instanceId]);

    const modalOpen = useSyncExternalStore(
      modalStore.subscribe,
      () => Boolean(agentId && modalStore.isModalHost(agentId, instanceId)),
      () => false,
    );

    if (!workspaceId || !agentId) return null;

    // On iOS/Android always show 1 compact Quote pill; on desktop/web stay completely clean unless opted in.
    const showPill = Platform.OS !== "web" || settings.desktopSheetEntry === "pill";
    if (!showPill && !modalOpen) return null;

    return (
      <>
        {showPill ? (
          <ComposerPill
            icon="TextQuote"
            label={t("sheet.pillLabel")}
            title={t("sheet.pillTitle")}
            onPress={() => openPopover(PopoverContent)}
          />
        ) : null}

        {modalOpen ? (
          <Modal
            title={t("sheet.pillTitle")}
            icon={<Icon name="TextQuote" size={16} color={theme.colors.accent} />}
            open
            onOpenChange={(nextOpen) => {
              if (!nextOpen) modalStore.close(agentId);
            }}
          >
            <Modal.Content scrollable={false} contentContainerStyle={{ padding: 0, gap: 0 }}>
              <OmniQuoteSheet
                theme={theme}
                host={host}
                layout={layout}
                workspaceId={workspaceId}
                agentId={agentId}
                openScreen={openScreen}
                close={() => modalStore.close(agentId)}
                client={client}
                settingsStore={settingsStore}
                sideChatRegistry={sideChatRegistry}
                draftStore={draftStore}
              />
            </Modal.Content>
          </Modal>
        ) : null}
      </>
    );
  }

  return client.addComposerPillItem({
    id: "quote-drawer",
    title: messages.message("sheet.pillTitle"),
    Component: QuoteDrawerPillItem,
  });
}

function registerHeaderButtons(
  client: PluginClientContext,
  settingsStore: SettingsStore,
  sideChatRegistry: SideChatRegistry,
  draftStore: QuoteDraftStore,
): () => void {
  const buttons = new Map<string, PluginButtonRegistration>();
  const agentWorkspaces = new Map<string, string>();
  const lifetime = new AbortController();
  let stopped = false;

  const HeaderPopover = (props: PluginButtonContentProps) => (
    <OmniQuoteSheet
      {...props}
      client={client}
      settingsStore={settingsStore}
      sideChatRegistry={sideChatRegistry}
      draftStore={draftStore}
    />
  );

  const ensureWorkspace = (workspaceId: string) => {
    if (stopped || buttons.has(workspaceId)) return;
    buttons.set(
      workspaceId,
      client.addHeaderButton({
        id: "omni-quote-header",
        workspaceId,
        button: {
          title: messages.message("sheet.pillTitle"),
          icon: "TextQuote",
          behavior: { kind: "popover", Content: HeaderPopover },
        },
      }),
    );
  };

  const prune = () => {
    const live = new Set(agentWorkspaces.values());
    for (const [wsId, reg] of [...buttons.entries()]) {
      if (!live.has(wsId)) {
        reg.remove();
        buttons.delete(wsId);
      }
    }
  };

  void client.paseo.agents
    .list({ includeBackground: true, subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      subscription.subscribe({
        snapshot: ({ entries }) => {
          agentWorkspaces.clear();
          for (const { agent } of entries) {
            if (agent.workspaceId && !agent.archivedAt) {
              agentWorkspaces.set(agent.id, agent.workspaceId);
              ensureWorkspace(agent.workspaceId);
            }
          }
          prune();
        },
        update: (msg) => {
          if (msg.type !== "agent_update") return;
          const payload = msg.payload;
          if (payload.kind === "remove") {
            if (agentWorkspaces.delete(payload.agentId)) prune();
          } else if (payload.agent.workspaceId && !payload.agent.archivedAt) {
            agentWorkspaces.set(payload.agent.id, payload.agent.workspaceId);
            ensureWorkspace(payload.agent.workspaceId);
          } else if (agentWorkspaces.delete(payload.agent.id)) {
            prune();
          }
        },
      });
    })
    .catch(() => {
      // Ignore shutdown cancellation.
    });

  return () => {
    stopped = true;
    lifetime.abort();
    for (const reg of buttons.values()) reg.remove();
    buttons.clear();
    agentWorkspaces.clear();
  };
}
