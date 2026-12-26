/**
 * Shared parser and Zod schema for detecting and structuring quoted user messages
 * in the Paseo timeline. Pure TypeScript + Zod; zero DOM or React Native imports.
 */
import { z } from "zod";

export const COLLAPSE_LINE_THRESHOLD = 3;
export const COLLAPSE_CHAR_THRESHOLD = 180;

export const QuoteSourceKindSchema = z.enum(["prose", "code", "file", "terminal"]);
export type QuoteSourceKind = z.infer<typeof QuoteSourceKindSchema>;

export const QuotedSegmentSchema = z.object({
  sourceKind: QuoteSourceKindSchema,
  /** Clean quote content with `> ` prefixes and outer code fences stripped. */
  quoteText: z.string(),
  /** Whether the quote body should be rendered in a monospace code surface. */
  isCode: z.boolean(),
  /** Optional language tag (e.g. "ts", "console") for code, file, or terminal quotes. */
  language: z.string().nullable(),
  /** Optional display caption (e.g. "src/app.ts:12-20" or "Terminal: bash"). */
  caption: z.string().nullable(),
  /** Parsed file path when sourceKind === "file". */
  filePath: z.string().nullable(),
  /** 1-based start line when sourceKind === "file" and line info is present. */
  lineStart: z.number().int().positive().nullable(),
  /** 1-based end line when sourceKind === "file" and a line range is present. */
  lineEnd: z.number().int().positive().nullable(),
  /** Number of lines in quoteText. */
  lineCount: z.number().int().positive(),
  /** Character length of quoteText. */
  charCount: z.number().int().nonnegative(),
  /** Whether the quote exceeds the default collapse threshold (> 3 lines or > 180 chars). */
  collapsible: z.boolean(),
  /** Optional user comment / reply for this quote segment. */
  reply: z.string().nullable(),
});
export type QuotedSegment = z.infer<typeof QuotedSegmentSchema>;

export const QuotedMessageDataSchema = z.object({
  segments: z.array(QuotedSegmentSchema).min(1),
  /** Optional trailing summary message in a multi-quote review batch. */
  summary: z.string().nullable(),
});
export type QuotedMessageData = z.infer<typeof QuotedMessageDataSchema>;

interface CaptionInfo {
  readonly sourceKind: "file" | "terminal";
  readonly caption: string;
  readonly filePath: string | null;
  readonly lineStart: number | null;
  readonly lineEnd: number | null;
}

const TERMINAL_EN_RE = /^Terminal(?::\s*(.+))?$/i;
const TERMINAL_ZH_RE = /^终端(?:输出)?(?:[：:]\s*(.+))?$/;
const FILE_CAPTION_RE = /^([^\s`<>|]+?)(?::(\d+)(?:-(\d+))?)?$/;
const KNOWN_EXTENSIONLESS_FILES = new Set([
  "dockerfile",
  "makefile",
  "cmakelists.txt",
  "gemfile",
  "procfile",
  "rakefile",
  "vagrantfile",
  "license",
  "readme",
  "changelog",
]);

function classifyCaption(raw: string): CaptionInfo | null {
  const caption = raw.trim();
  if (!caption) return null;

  if (TERMINAL_EN_RE.test(caption) || TERMINAL_ZH_RE.test(caption)) {
    return {
      sourceKind: "terminal",
      caption,
      filePath: null,
      lineStart: null,
      lineEnd: null,
    };
  }

  const cleaned = caption.replace(/\s*·\s*Markdown$/i, "").trim();
  if (/^https?:\/\//i.test(cleaned)) return null;

  const match = FILE_CAPTION_RE.exec(cleaned);
  if (!match) return null;

  const filePath = match[1]!;
  const hasSlash = filePath.includes("/") || filePath.includes("\\");
  const baseName = (filePath.split(/[\\/]/).pop() ?? "").toLowerCase();
  const hasExtension = /\.[a-z0-9_-]{1,12}$/i.test(baseName) && !baseName.startsWith(".");
  const isKnownFile = KNOWN_EXTENSIONLESS_FILES.has(baseName);

  if (!hasSlash && !hasExtension && !isKnownFile) return null;

  const lineStart = match[2] ? Number.parseInt(match[2], 10) : null;
  const lineEnd = match[3] ? Number.parseInt(match[3], 10) : null;

  return {
    sourceKind: "file",
    caption,
    filePath,
    lineStart: lineStart && lineStart > 0 ? lineStart : null,
    lineEnd: lineEnd && lineEnd > 0 ? lineEnd : null,
  };
}

interface FenceMatch {
  readonly char: "`" | "~";
  readonly length: number;
  readonly language: string | null;
}

function matchFenceOpen(line: string): FenceMatch | null {
  const match = /^(`{3,}|~{3,})([^\n]*)$/.exec(line);
  if (!match) return null;
  const ticks = match[1]!;
  const info = match[2]!.trim();
  // Backtick fences cannot contain backticks in the info string per CommonMark.
  if (ticks[0] === "`" && info.includes("`")) return null;
  const language = info ? info.split(/\s+/)[0] ?? null : null;
  return {
    char: ticks[0] as "`" | "~",
    length: ticks.length,
    language,
  };
}

function isFenceClose(line: string, open: FenceMatch): boolean {
  const trimmed = line.trimEnd();
  if (trimmed.length < open.length) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== open.char) return false;
  }
  return true;
}

/**
 * Splits text on horizontal rule separators (`---` surrounded by blank lines)
 * while ignoring any `---` inside fenced code blocks.
 */
function splitByRuleOutsideFences(text: string): string[] {
  const lines = text.split("\n");
  const chunks: string[][] = [[]];
  let activeFence: FenceMatch | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (activeFence) {
      chunks[chunks.length - 1]!.push(line);
      if (isFenceClose(line, activeFence)) activeFence = null;
      continue;
    }

    const fenceOpen = matchFenceOpen(line);
    if (fenceOpen) {
      activeFence = fenceOpen;
      chunks[chunks.length - 1]!.push(line);
      continue;
    }

    const prevBlank = i > 0 && lines[i - 1]!.trim() === "";
    const nextBlank = i + 1 < lines.length && lines[i + 1]!.trim() === "";
    if (/^[ \t]*---[ \t]*$/.test(line) && prevBlank && nextBlank) {
      chunks.push([]);
      continue;
    }

    chunks[chunks.length - 1]!.push(line);
  }

  return chunks.map((chunk) => chunk.join("\n").trim()).filter(Boolean);
}

/** Unwraps a single-line inline code span formatted by `formatQuote`, e.g. `` `const x = 1;` ``. */
function unwrapSingleLineInlineCode(text: string): string | null {
  if (text.includes("\n") || text.length < 2) return null;
  if (!text.startsWith("`") || !text.endsWith("`")) return null;
  // Ensure there is no unescaped closing backtick before the final character.
  for (let i = 1; i < text.length - 1; i += 1) {
    if (text[i] === "`" && text[i - 1] !== "\\") return null;
  }
  return text.slice(1, -1).replace(/\\`/g, "`");
}

function buildSegment(input: {
  sourceKind: QuoteSourceKind;
  quoteText: string;
  isCode: boolean;
  language: string | null;
  caption: string | null;
  filePath: string | null;
  lineStart: number | null;
  lineEnd: number | null;
  reply: string | null;
}): QuotedSegment {
  const lineCount = Math.max(1, input.quoteText.split("\n").length);
  const charCount = input.quoteText.length;
  return {
    sourceKind: input.sourceKind,
    quoteText: input.quoteText,
    isCode: input.isCode,
    language: input.language,
    caption: input.caption,
    filePath: input.filePath,
    lineStart: input.lineStart,
    lineEnd: input.lineEnd,
    lineCount,
    charCount,
    collapsible: lineCount > COLLAPSE_LINE_THRESHOLD || charCount > COLLAPSE_CHAR_THRESHOLD,
    reply: input.reply,
  };
}

function isBlockquoteLine(line: string): boolean {
  return line === ">" || line.startsWith("> ");
}

function stripBlockquotePrefix(line: string): string {
  if (line.startsWith("> ")) return line.slice(2);
  if (line === ">") return "";
  return line;
}

interface ConsumedQuote {
  readonly segment: QuotedSegment;
  readonly nextLineIndex: number;
}

/**
 * Attempts to consume one quote block (captioned fence, plain fence if allowed, or blockquote)
 * starting at `startIndex` in `lines`. Does NOT consume trailing reply text yet.
 */
function consumeQuoteAt(
  lines: readonly string[],
  startIndex: number,
  allowPlainFence: boolean,
): ConsumedQuote | null {
  const first = lines[startIndex];
  if (first === undefined) return null;

  // 1. Captioned fenced code block: `> caption\n```lang\n...\n```` (optional `>` line between, never across a blank line)
  if (first.startsWith("> ")) {
    const captionRaw = first.slice(2).trim();
    let fenceIdx = startIndex + 1;
    if (fenceIdx < lines.length && lines[fenceIdx] === ">") {
      fenceIdx += 1;
    }
    if (captionRaw && fenceIdx < lines.length) {
      const open = matchFenceOpen(lines[fenceIdx]!);
      if (open) {
        let closeIdx = -1;
        for (let j = fenceIdx + 1; j < lines.length; j += 1) {
          if (isFenceClose(lines[j]!, open)) {
            closeIdx = j;
            break;
          }
        }
        if (closeIdx > fenceIdx) {
          const codeBody = lines.slice(fenceIdx + 1, closeIdx).join("\n");
          const classified = classifyCaption(captionRaw);
          if (classified) {
            return {
              segment: buildSegment({
                sourceKind: classified.sourceKind,
                quoteText: codeBody,
                isCode: true,
                language:
                  open.language ?? (classified.sourceKind === "terminal" ? "console" : null),
                caption: classified.caption,
                filePath: classified.filePath,
                lineStart: classified.lineStart,
                lineEnd: classified.lineEnd,
                reply: null,
              }),
              nextLineIndex: closeIdx + 1,
            };
          }
          return {
            segment: buildSegment({
              sourceKind: "code",
              quoteText: codeBody,
              isCode: true,
              language: open.language,
              caption: captionRaw,
              filePath: null,
              lineStart: null,
              lineEnd: null,
              reply: null,
            }),
            nextLineIndex: closeIdx + 1,
          };
        }
      }
    }
  }

  // 2. Plain fenced code block (when accompanied by a blockquote or `---` separator)
  if (allowPlainFence) {
    const open = matchFenceOpen(first);
    if (open) {
      let closeIdx = -1;
      for (let j = startIndex + 1; j < lines.length; j += 1) {
        if (isFenceClose(lines[j]!, open)) {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx > startIndex) {
        const codeBody = lines.slice(startIndex + 1, closeIdx).join("\n");
        return {
          segment: buildSegment({
            sourceKind: "code",
            quoteText: codeBody,
            isCode: true,
            language: open.language,
            caption: null,
            filePath: null,
            lineStart: null,
            lineEnd: null,
            reply: null,
          }),
          nextLineIndex: closeIdx + 1,
        };
      }
    }
  }

  // 3. Standard Markdown blockquote (`> ...`)
  if (isBlockquoteLine(first)) {
    let end = startIndex;
    while (end < lines.length && isBlockquoteLine(lines[end]!)) {
      end += 1;
    }
    const stripped = lines.slice(startIndex, end).map(stripBlockquotePrefix);
    // Trim leading/trailing empty blockquote lines
    let top = 0;
    while (top < stripped.length && stripped[top]!.trim() === "") top += 1;
    let bottom = stripped.length;
    while (bottom > top && stripped[bottom - 1]!.trim() === "") bottom -= 1;
    const trimmedLines = stripped.slice(top, bottom);
    if (trimmedLines.length === 0) return null;

    // Detect `formatQuote` captioned blockquote pattern:
    //   > src/app.ts:12
    //   >
    //   > `const x = 1;`
    if (trimmedLines.length >= 3 && trimmedLines[1]!.trim() === "") {
      const classified = classifyCaption(trimmedLines[0]!);
      if (classified) {
        const bodyRaw = trimmedLines.slice(2).join("\n").trim();
        if (bodyRaw) {
          const inlineCode = unwrapSingleLineInlineCode(bodyRaw);
          const isCode = inlineCode !== null;
          return {
            segment: buildSegment({
              sourceKind: classified.sourceKind,
              quoteText: inlineCode ?? bodyRaw,
              isCode,
              language:
                classified.sourceKind === "terminal" && isCode ? "console" : null,
              caption: classified.caption,
              filePath: classified.filePath,
              lineStart: classified.lineStart,
              lineEnd: classified.lineEnd,
              reply: null,
            }),
            nextLineIndex: end,
          };
        }
      }
    }

    const joined = trimmedLines.join("\n");
    const inlineCode = unwrapSingleLineInlineCode(joined);
    if (inlineCode !== null) {
      return {
        segment: buildSegment({
          sourceKind: "code",
          quoteText: inlineCode,
          isCode: true,
          language: null,
          caption: null,
          filePath: null,
          lineStart: null,
          lineEnd: null,
          reply: null,
        }),
        nextLineIndex: end,
      };
    }

    return {
      segment: buildSegment({
        sourceKind: "prose",
        quoteText: joined,
        isCode: false,
        language: null,
        caption: null,
        filePath: null,
        lineStart: null,
        lineEnd: null,
        reply: null,
      }),
      nextLineIndex: end,
    };
  }

  return null;
}

/**
 * Parses one `---`-delimited chunk into one or more sequential quote segments
 * (supporting back-to-back inline quotes followed by a user reply).
 */
function parseChunk(chunk: string, allowPlainFence: boolean): QuotedSegment[] | null {
  const lines = chunk.split("\n");
  const segments: QuotedSegment[] = [];
  let cursor = 0;

  while (cursor < lines.length) {
    while (cursor < lines.length && lines[cursor]!.trim() === "") cursor += 1;
    if (cursor >= lines.length) break;

    // Once we already consumed at least one blockquote in this chunk,
    // a subsequent plain fenced code block is accompanied by a blockquote and allowed.
    const consumed = consumeQuoteAt(lines, cursor, allowPlainFence || segments.length > 0);
    if (!consumed) {
      if (segments.length === 0) return null;
      const reply = lines.slice(cursor).join("\n").trim();
      if (reply) {
        const last = segments[segments.length - 1]!;
        segments[segments.length - 1] = { ...last, reply };
      }
      break;
    }

    segments.push(consumed.segment);
    cursor = consumed.nextLineIndex;
  }

  return segments.length > 0 ? segments : null;
}

/**
 * Parses a user chat message into structured quote segments if it starts with
 * a Markdown quote (`> `) or captioned quote block (or is a `---`-delimited review batch).
 * Returns `null` for ordinary user messages so they remain 100% untouched.
 */
export function parseQuotedUserMessage(text: string): QuotedMessageData | null {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return null;

  const chunks = splitByRuleOutsideFences(normalized);
  if (chunks.length === 0) return null;

  const hasSeparator = chunks.length > 1;
  const allSegments: QuotedSegment[] = [];
  let summary: string | null = null;

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!;
    const parsed = parseChunk(chunk, hasSeparator);
    if (parsed) {
      allSegments.push(...parsed);
      continue;
    }

    // In a multi-quote review batch, a trailing non-quote chunk after `---` is the summary.
    if (hasSeparator && i === chunks.length - 1 && allSegments.length > 0) {
      summary = chunk;
      continue;
    }

    // Any leading or middle non-quote chunk means this is not a structured quote message.
    return null;
  }

  if (allSegments.length === 0) return null;

  return {
    segments: allSegments,
    summary,
  };
}
