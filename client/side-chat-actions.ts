import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  buildChatHistory,
  buildSideChatInstructions,
  formatSideChatMessage,
  historyLine,
  sideChatTitle,
} from "../shared/format";
import { messages } from "./i18n";
import type { SideChatFiles } from "./web";

type PaseoApi = PluginClientContext["paseo"];
type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;

export interface SideChatSettings {
  provider?: string;
  modelId?: string;
  modeId?: string;
  thinkingOptionId?: string | null;
}

interface TextAttachment {
  type: "text";
  mimeType: "text/plain";
  title: string;
  text: string;
  contextKind?: "chat_history";
}

export interface StartSideChatInput {
  readonly agentId: string;
  readonly quotes: readonly string[];
  readonly question: string;
  readonly settings?: SideChatSettings;
  readonly files?: SideChatFiles;
  readonly contextCharBudget: number;
  readonly readOnlyGuard: boolean;
}

export async function startSideChat(
  client: PluginClientContext,
  input: StartSideChatInput,
): Promise<{ agentId: string; workspaceId: string }> {
  const paseo = client.paseo;
  const parent = paseo.agents.ref(input.agentId);
  const [refetched, history] = await Promise.all([
    parent.refresh(),
    readHistory(parent, input.contextCharBudget),
  ]);
  const snapshot = refetched?.agent ?? parent.current();
  if (!snapshot) throw new Error(client.i18n.t(messages, "sideChat.mainChatUnavailable"));
  const workspaceId = snapshot.workspaceId;
  if (!workspaceId) throw new Error(client.i18n.t(messages, "sideChat.mainChatNoWorkspace"));

  const settings = input.settings;
  const provider = settings?.provider ?? snapshot.provider;
  const inherited = provider === snapshot.provider ? snapshot : undefined;
  let model = settings?.modelId ?? inherited?.model ?? inherited?.runtimeInfo?.model;
  if (!model) {
    const result = await paseo.providers.listModels(provider, { cwd: snapshot.cwd });
    model = result.models?.find((item) => item.isDefault && item.isSelectable !== false)?.id;
    if (!model) throw new Error(client.i18n.t(messages, "sideChat.chooseModel"));
  }
  const thinking =
    settings?.thinkingOptionId === undefined ? inherited?.thinkingOptionId : settings.thinkingOptionId;

  const chatHistory = buildChatHistory(
    history,
    { title: snapshot.title, cwd: snapshot.cwd },
    input.contextCharBudget,
  );
  const attachments: TextAttachment[] = [
    ...(chatHistory
      ? [
          {
            type: "text" as const,
            mimeType: "text/plain" as const,
            contextKind: "chat_history" as const,
            title: "Chat history",
            text: chatHistory,
          },
        ]
      : []),
    ...(input.files?.attachments ?? []),
  ];

  const child = await paseo.workspaces.ref(workspaceId).agents.create({
    config: {
      provider: `${provider}/${model}`,
      modeId: settings?.modeId ?? inherited?.currentModeId ?? undefined,
      thinkingOptionId: thinking ?? undefined,
      systemPrompt: buildSideChatInstructions(input.readOnlyGuard),
    },
    metadata: { "omni-quote.sideChat": true },
    parent: input.agentId,
    images: input.files?.images.length ? input.files.images : undefined,
    attachments: attachments.length > 0 ? attachments : undefined,
    title: sideChatTitle(input.question, client.i18n.locale),
    prompt: formatSideChatMessage(input.quotes, input.question),
  });

  return { agentId: child.id, workspaceId };
}

export async function sendToExistingSideChat(
  client: PluginClientContext,
  input: {
    readonly sideAgentId: string;
    readonly quotes: readonly string[];
    readonly question: string;
    readonly files?: SideChatFiles;
  },
): Promise<void> {
  const agent = client.paseo.agents.ref(input.sideAgentId);
  const prompt = formatSideChatMessage(input.quotes, input.question);
  const images = input.files?.images.length ? input.files.images : undefined;
  const attachments = input.files?.attachments.length ? input.files.attachments : undefined;

  try {
    await agent.send(prompt, {
      images,
      attachments,
      activeTurnBehavior: "queue",
    } as Parameters<AgentHandle["send"]>[1]);
  } catch {
    await agent.send(prompt, { images, attachments });
  }
}

const HISTORY_PAGE = 200;
const HISTORY_PAGES = 12;

async function readHistory(agent: AgentHandle, charBudget: number): Promise<string[]> {
  const lines: string[] = [];
  let size = 0;
  let cursor: Awaited<ReturnType<AgentHandle["timeline"]["refetch"]>>["startCursor"] = null;
  for (let page = 0; page < HISTORY_PAGES; page += 1) {
    const result = await agent.timeline.refetch(
      cursor
        ? { direction: "before", cursor, limit: HISTORY_PAGE, projection: "projected" }
        : { direction: "tail", limit: HISTORY_PAGE, projection: "projected" },
    );
    const batch = result.entries.flatMap((entry) => historyLine(entry.item) ?? []);
    lines.unshift(...batch);
    size += batch.reduce((sum, line) => sum + line.length + 1, 0);
    if (!result.hasOlder || !result.startCursor || size > charBudget) break;
    cursor = result.startCursor;
  }
  return lines;
}
