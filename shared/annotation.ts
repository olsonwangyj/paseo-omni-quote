import {
  defineAttachmentSource,
  defineRpc,
  PluginAttachmentSearchPayloadSchema,
  type PluginAttachmentItem,
} from "@getpaseo/plugin";
import { z } from "zod";

export const ANNOTATION_SOURCE_ID = "annotations";
const ORIGIN_FRAGMENT_PREFIX = "omni-quote=";
const BASE_ANNOTATION_URL = "https://omni-quote.paseo.local/annotation";

export const annotationsSearchRpc = defineRpc({
  name: "annotations.search",
  input: z.object({ query: z.string() }),
  output: PluginAttachmentSearchPayloadSchema,
});

export const annotationAttachmentSource = defineAttachmentSource({
  id: ANNOTATION_SOURCE_ID,
  title: "Quote",
  icon: "MessageSquareQuote",
  pickerTitle: "Queued Quotes & Notes",
  searchPlaceholder: "Filter quotes & notes",
  search: annotationsSearchRpc,
});

export const AnnotationOriginSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("chat"),
    agentId: z.string().min(1).optional(),
  }),
  z.object({
    kind: z.literal("terminal"),
    name: z.string().nullable().optional(),
  }),
  z.object({
    kind: z.literal("file"),
    path: z.string().min(1),
    lineStart: z.number().int().positive().optional(),
    lineEnd: z.number().int().positive().optional(),
    language: z.string().nullable().optional(),
  }),
  z.object({
    kind: z.literal("markdown"),
    path: z.string().min(1),
  }),
]);

export type AnnotationOrigin = z.infer<typeof AnnotationOriginSchema>;

const AnnotationEnvelopeSchema = z.object({
  v: z.literal(1),
  origin: AnnotationOriginSchema,
  preview: z.string(),
});

export interface AnnotationDraft {
  readonly id: string;
  readonly quote: string;
  readonly comment: string;
  readonly preview: string;
  readonly origin: AnnotationOrigin;
}

function cleanSingleLinePreview(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:>\s*)+/, "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatOriginTitle(origin: AnnotationOrigin, fallbackPreview: string): string {
  if (origin.kind === "file") {
    if (origin.lineStart && origin.lineEnd) {
      return origin.lineStart === origin.lineEnd
        ? `${origin.path}:${origin.lineStart}`
        : `${origin.path}:${origin.lineStart}-${origin.lineEnd}`;
    }
    if (origin.lineStart) return `${origin.path}:${origin.lineStart}`;
    return origin.path;
  }
  if (origin.kind === "markdown") return `${origin.path} · Markdown`;
  if (origin.kind === "terminal") return origin.name ? `Terminal: ${origin.name}` : "Terminal";
  const singleLine = cleanSingleLinePreview(fallbackPreview);
  return singleLine.length > 56 ? `${singleLine.slice(0, 55)}…` : singleLine || "Quote";
}

const MAX_IDENTIFIER_LENGTH = 16;

function truncateIdentifier(text: string): string {
  const clean = text.trim();
  if (!clean) return "Quote";
  return clean.length > MAX_IDENTIFIER_LENGTH
    ? `${clean.slice(0, MAX_IDENTIFIER_LENGTH - 1)}…`
    : clean;
}

function formatAnnotationIdentifier(origin: AnnotationOrigin, _title: string, preview: string): string {
  if (origin.kind === "file") {
    const base = origin.path.split(/[\\/]/).pop() || origin.path;
    const withLine = origin.lineStart ? `${base}:${origin.lineStart}` : base;
    if (withLine.length <= MAX_IDENTIFIER_LENGTH) return withLine;
    return truncateIdentifier(base);
  }
  if (origin.kind === "markdown") {
    const base = origin.path.split(/[\\/]/).pop() || origin.path;
    return truncateIdentifier(base);
  }
  if (origin.kind === "terminal") {
    const label = origin.name?.trim() ? `Term: ${origin.name.trim()}` : "Terminal";
    return truncateIdentifier(label);
  }
  const clean = cleanSingleLinePreview(preview);
  return clean ? truncateIdentifier(clean) : "Quote";
}

export type AnnotationQueueKind = "quotes" | "notes" | "mixed";

export function classifyAnnotationQueue(items: readonly PluginAttachmentItem[]): AnnotationQueueKind {
  let withComment = 0;
  for (const item of items) {
    if (item.subtitle?.trim()) withComment++;
  }
  if (withComment === 0) return "quotes";
  if (withComment === items.length) return "notes";
  return "mixed";
}

export function createAnnotationItem(draft: AnnotationDraft): PluginAttachmentItem {
  const comment = draft.comment.trim();
  const title = formatOriginTitle(draft.origin, draft.preview);
  const identifier = formatAnnotationIdentifier(draft.origin, title, draft.preview);
  const envelope = encodeURIComponent(
    JSON.stringify({
      v: 1,
      origin: draft.origin,
      preview: draft.preview.slice(0, 240),
    }),
  );
  const url = `${BASE_ANNOTATION_URL}#${ORIGIN_FRAGMENT_PREFIX}${envelope}`;
  const text = comment ? `${draft.quote}\n\n${comment}` : draft.quote;

  return {
    id: draft.id,
    identifier,
    title,
    ...(comment ? { subtitle: comment } : {}),
    url,
    text,
    resourceType: "quote",
  };
}

export function decodeAnnotationItem(item: PluginAttachmentItem): AnnotationDraft {
  let origin: AnnotationOrigin = { kind: "chat" };
  let preview = item.title;

  try {
    const hashIndex = item.url.indexOf("#");
    if (hashIndex >= 0) {
      const fragment = item.url.slice(hashIndex + 1);
      if (fragment.startsWith(ORIGIN_FRAGMENT_PREFIX)) {
        const raw = JSON.parse(decodeURIComponent(fragment.slice(ORIGIN_FRAGMENT_PREFIX.length)));
        const parsed = AnnotationEnvelopeSchema.safeParse(raw);
        if (parsed.success) {
          origin = parsed.data.origin;
          preview = parsed.data.preview || item.title;
        }
      }
    }
  } catch {
    // Fallback to chat origin if URL metadata cannot be parsed.
  }

  const comment = item.subtitle?.trim() ?? "";
  let quote = item.text;
  if (comment) {
    const suffix = `\n\n${comment}`;
    if (item.text.endsWith(suffix)) {
      quote = item.text.slice(0, -suffix.length);
    }
  }

  return {
    id: item.id,
    quote,
    comment,
    preview,
    origin,
  };
}

export function updateAnnotationComment(item: PluginAttachmentItem, nextComment: string): PluginAttachmentItem {
  const decoded = decodeAnnotationItem(item);
  return createAnnotationItem({
    ...decoded,
    comment: nextComment,
  });
}

export function mergeAnnotationsToMarkdown(items: readonly PluginAttachmentItem[]): string {
  return items
    .map((item) => {
      const decoded = decodeAnnotationItem(item);
      const comment = decoded.comment.trim();
      return comment ? `${decoded.quote}\n\n${comment}` : decoded.quote;
    })
    .filter(Boolean)
    .join("\n\n---\n\n");
}
