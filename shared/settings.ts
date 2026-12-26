import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const FollowUpSchema = z.object({
  label: z.string(),
  text: z.string(),
});
export type FollowUp = z.infer<typeof FollowUpSchema>;

export const DesktopSheetEntrySchema = z.enum(["none", "header", "pill"]);
export type DesktopSheetEntry = z.infer<typeof DesktopSheetEntrySchema>;

export const QuoteInsertModeSchema = z.enum(["inline", "pill"]);
export type QuoteInsertMode = z.infer<typeof QuoteInsertModeSchema>;

export const ContextBudgetSchema = z.enum(["20000", "60000", "100000"]);
export type ContextBudgetOption = z.infer<typeof ContextBudgetSchema>;

export const ShortcutsSchema = z.object({
  enabled: z.boolean().default(true),
  quoteKey: z.string().default("q"),
  annotateKey: z.string().default("a"),
  sideChatKey: z.string().default("s"),
  copyKey: z.string().default(""),
  phraseDigits: z.boolean().default(true),
});
export type ShortcutsConfig = z.infer<typeof ShortcutsSchema>;

export const SideChatConfigSchema = z.object({
  enabled: z.boolean().default(true),
  reuseExisting: z.boolean().default(true),
  contextCharBudget: z.number().int().min(10_000).max(150_000).default(60_000),
  readOnlyGuard: z.boolean().default(true),
});
export type SideChatConfig = z.infer<typeof SideChatConfigSchema>;

export const MAX_FOLLOW_UPS = 9;

export const DEFAULT_SHORTCUTS: ShortcutsConfig = {
  enabled: true,
  quoteKey: "q",
  annotateKey: "a",
  sideChatKey: "s",
  copyKey: "",
  phraseDigits: true,
};

export const DEFAULT_SIDE_CHAT_CONFIG: SideChatConfig = {
  enabled: true,
  reuseExisting: true,
  contextCharBudget: 60_000,
  readOnlyGuard: true,
};

export const omniQuoteSettings = defineSettings({
  id: "omni-quote",
  scope: "host",
  version: 1,
  schema: z.object({
    enableSelectionBar: z.boolean().default(true),
    enableAnnotations: z.boolean().default(true),
    enableTerminalSource: z.boolean().default(true),
    enableFileSource: z.boolean().default(true),
    showPhrasesInline: z.boolean().default(false),
    desktopSheetEntry: DesktopSheetEntrySchema.default("none"),
    renderQuoteCards: z.boolean().default(true),
    compactQuotePreview: z.boolean().default(true),
    quoteInsertMode: QuoteInsertModeSchema.optional(),
    followUps: z.array(FollowUpSchema).max(MAX_FOLLOW_UPS).optional(),
    sideChat: SideChatConfigSchema.optional(),
    shortcuts: ShortcutsSchema.optional(),
  }),
});

export type OmniQuoteSettingsValues = z.infer<typeof omniQuoteSettings.schema>;

export interface ResolvedOmniQuoteSettings {
  readonly enableSelectionBar: boolean;
  readonly enableAnnotations: boolean;
  readonly enableTerminalSource: boolean;
  readonly enableFileSource: boolean;
  readonly showPhrasesInline: boolean;
  readonly desktopSheetEntry: DesktopSheetEntry;
  readonly renderQuoteCards: boolean;
  readonly compactQuotePreview: boolean;
  readonly quoteInsertMode: QuoteInsertMode;
  readonly followUps: readonly FollowUp[] | null;
  readonly sideChat: SideChatConfig;
  readonly shortcuts: ShortcutsConfig;
}

export function normalizeShortcutKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const ch = trimmed.slice(-1).toLowerCase();
  return /^[a-z]$/.test(ch) ? ch : "";
}

export function resolveShortcuts(raw?: Partial<ShortcutsConfig>): ShortcutsConfig {
  return {
    enabled: raw?.enabled ?? DEFAULT_SHORTCUTS.enabled,
    quoteKey: normalizeShortcutKey(raw?.quoteKey ?? DEFAULT_SHORTCUTS.quoteKey),
    annotateKey: normalizeShortcutKey(raw?.annotateKey ?? DEFAULT_SHORTCUTS.annotateKey),
    sideChatKey: normalizeShortcutKey(raw?.sideChatKey ?? DEFAULT_SHORTCUTS.sideChatKey),
    copyKey: normalizeShortcutKey(raw?.copyKey ?? DEFAULT_SHORTCUTS.copyKey),
    phraseDigits: raw?.phraseDigits ?? DEFAULT_SHORTCUTS.phraseDigits,
  };
}

export function resolveSideChatConfig(raw?: Partial<SideChatConfig>): SideChatConfig {
  const budget = raw?.contextCharBudget ?? DEFAULT_SIDE_CHAT_CONFIG.contextCharBudget;
  return {
    enabled: raw?.enabled ?? DEFAULT_SIDE_CHAT_CONFIG.enabled,
    reuseExisting: raw?.reuseExisting ?? DEFAULT_SIDE_CHAT_CONFIG.reuseExisting,
    contextCharBudget: Math.min(150_000, Math.max(10_000, Math.round(budget))),
    readOnlyGuard: raw?.readOnlyGuard ?? DEFAULT_SIDE_CHAT_CONFIG.readOnlyGuard,
  };
}

export function resolveSettings(raw?: Partial<OmniQuoteSettingsValues>): ResolvedOmniQuoteSettings {
  return {
    enableSelectionBar: raw?.enableSelectionBar ?? true,
    enableAnnotations: raw?.enableAnnotations ?? true,
    enableTerminalSource: raw?.enableTerminalSource ?? true,
    enableFileSource: raw?.enableFileSource ?? true,
    showPhrasesInline: raw?.showPhrasesInline ?? false,
    desktopSheetEntry: raw?.desktopSheetEntry ?? "none",
    renderQuoteCards: raw?.renderQuoteCards ?? true,
    compactQuotePreview: raw?.compactQuotePreview ?? true,
    quoteInsertMode: raw?.quoteInsertMode ?? "inline",
    followUps: raw?.followUps ?? null,
    sideChat: resolveSideChatConfig(raw?.sideChat),
    shortcuts: resolveShortcuts(raw?.shortcuts),
  };
}

export function usableFollowUps(followUps: readonly FollowUp[]): FollowUp[] {
  return followUps
    .map((item) => ({ label: item.label.trim(), text: item.text.trim() }))
    .filter((item) => item.label && item.text)
    .slice(0, MAX_FOLLOW_UPS);
}

/** Checks whether any enabled single-letter shortcuts collide with each other. */
export function hasShortcutConflict(shortcuts: ShortcutsConfig): boolean {
  if (!shortcuts.enabled) return false;
  const keys = [shortcuts.quoteKey, shortcuts.annotateKey, shortcuts.sideChatKey, shortcuts.copyKey].filter(Boolean);
  return new Set(keys).size !== keys.length;
}
