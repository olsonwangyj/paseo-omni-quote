/**
 * Pure data model and Markdown payload builder for paired quote + description drafts.
 * Zero React, React Native, or DOM imports.
 */
import type { AnnotationOrigin } from "./annotation";

export interface QuoteDraftItem {
  readonly id: string;
  readonly quote: string;
  readonly comment: string;
  readonly preview: string;
  readonly origin: AnnotationOrigin;
}

export type QuoteDraftKind = "quotes" | "notes" | "mixed";

/** Classifies a draft queue as pure quotes, pure notes (all commented), or mixed. */
export function classifyDraftItems(items: readonly QuoteDraftItem[]): QuoteDraftKind {
  let withComment = 0;
  for (const item of items) {
    if (item.comment.trim()) withComment += 1;
  }
  if (withComment === 0) return "quotes";
  if (withComment === items.length) return "notes";
  return "mixed";
}

/**
 * Composes one or more paired `[quote, comment]` drafts (plus optional extra composer prompt)
 * into structured Markdown that `parseQuotedUserMessage` round-trips cleanly into
 * `QuotedUserMessageCard` segments and an optional trailing summary.
 */
export function composeDraftPayload(
  items: readonly QuoteDraftItem[],
  extraPrompt?: string,
): string {
  const extra = extraPrompt?.trim() ?? "";
  const valid = items.filter((item) => item.quote.trim().length > 0);
  if (valid.length === 0) return extra;

  if (valid.length === 1) {
    const first = valid[0]!;
    const comment = first.comment.trim();
    if (!extra) {
      return comment ? `${first.quote}\n\n${comment}` : first.quote;
    }
    if (!comment) {
      return `${first.quote}\n\n${extra}`;
    }
    return `${first.quote}\n\n${comment}\n\n---\n\n${extra}`;
  }

  const body = valid
    .map((item) => {
      const comment = item.comment.trim();
      return comment ? `${item.quote}\n\n${comment}` : item.quote;
    })
    .join("\n\n---\n\n");

  return extra ? `${body}\n\n---\n\n${extra}` : body;
}
