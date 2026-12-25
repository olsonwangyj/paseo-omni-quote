import type { PluginComposer } from "@getpaseo/plugin/client";
import { appendQuoteToPrompt } from "../shared/format";

/**
 * Appends a formatted quote (and optional follow-up phrase) into a Paseo composer,
 * then focuses the composer with the caret placed cleanly on the new line at the end.
 */
export async function insertFormattedQuote(
  composer: PluginComposer,
  formattedQuote: string,
  followUp = "",
): Promise<void> {
  const next = appendQuoteToPrompt(composer.prompt, formattedQuote, followUp);
  composer.setPrompt(next);
  try {
    await composer.focus({ selection: { start: next.length, end: next.length } });
  } catch {
    // Quote is already inserted; focus is best-effort.
  }
}
