import type { PluginComposer } from "@getpaseo/plugin/client";
import {
  ANNOTATION_SOURCE_ID,
  createAnnotationItem,
  type AnnotationOrigin,
} from "../shared/annotation";
import { appendQuoteToPrompt, quotePreview } from "../shared/format";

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

/**
 * Attaches a formatted quote as a compact pill above the composer so the input box stays clean.
 * When a follow-up phrase (e.g. 1–9 shortcut) is provided, inserts that phrase into the composer
 * and focuses it at the end.
 */
export async function attachQuoteAsPill(
  composer: PluginComposer,
  input: {
    readonly id: string;
    readonly formattedQuote: string;
    readonly preview?: string;
    readonly origin?: AnnotationOrigin;
    readonly followUp?: string;
  },
): Promise<void> {
  const item = createAnnotationItem({
    id: input.id,
    quote: input.formattedQuote,
    comment: "",
    preview: input.preview?.trim() || quotePreview(input.formattedQuote),
    origin: input.origin ?? { kind: "chat" },
  });
  composer.addAttachment({ sourceId: ANNOTATION_SOURCE_ID, item });

  const phrase = input.followUp?.trim() ?? "";
  if (phrase) {
    const head = composer.prompt.replace(/\s+$/, "");
    const next = head ? `${head}\n\n${phrase}` : phrase;
    composer.setPrompt(next);
    try {
      await composer.focus({ selection: { start: next.length, end: next.length } });
    } catch {
      // Best-effort focus.
    }
    return;
  }

  try {
    const end = composer.prompt.length;
    await composer.focus({ selection: { start: end, end } });
  } catch {
    // Best-effort focus.
  }
}
