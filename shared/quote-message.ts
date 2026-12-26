/**
 * Shared parser, Zod schema, and timeline identity helper for detecting and structuring
 * quoted user messages in the Paseo timeline. Pure TypeScript + Zod; zero DOM or React Native imports.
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
  /** Optional free text written before the first quote block. */
  leadText: z.string().nullable(),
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

export interface CompactQuoteLineInfo {
  readonly sourceKind: "file" | "terminal";
  readonly caption: string;
  readonly filePath: string | null;
  readonly lineStart: number | null;
  readonly lineEnd: number | null;
  readonly isMarkdown: boolean;
  readonly body: string;
}

const COMPACT_MARKDOWN_RE = /^([^\s`<>|]+?\s*·\s*Markdown)\s*·\s*(.+)$/i;

/**
 * Parses a single-line compact quote body (after stripping `> `) that carries an inline
 * file/Markdown or terminal origin separated by ` · `, e.g.:
 * - `src/retry.ts:18-24 · export function computeBackoff(…`
 * - `docs/guide.md · Markdown · Heading…`
 * - `Terminal: test · FAIL tests/retry.test.ts > aborts…`
 * - `终端：test · FAIL ...`
 */
export function parseCompactQuoteLine(rawAfterQuote: string): CompactQuoteLineInfo | null {
  const trimmed = rawAfterQuote.trim();
  if (!trimmed || trimmed.includes("\n")) return null;

  const mdMatch = COMPACT_MARKDOWN_RE.exec(trimmed);
  if (mdMatch) {
    const classified = classifyCaption(mdMatch[1]!);
    const body = mdMatch[2]!.trim();
    if (classified && classified.sourceKind === "file" && body) {
      return {
        sourceKind: "file",
        caption: classified.caption,
        filePath: classified.filePath,
        lineStart: classified.lineStart,
        lineEnd: classified.lineEnd,
        isMarkdown: true,
        body,
      };
    }
  }

  const sepIdx = trimmed.indexOf(" · ");
  if (sepIdx <= 0) return null;
  const left = trimmed.slice(0, sepIdx).trim();
  const right = trimmed.slice(sepIdx + 3).trim();
  if (!left || !right) return null;

  const classified = classifyCaption(left);
  if (!classified) return null;

  return {
    sourceKind: classified.sourceKind,
    caption: classified.caption,
    filePath: classified.filePath,
    lineStart: classified.lineStart,
    lineEnd: classified.lineEnd,
    isMarkdown: false,
    body: right,
  };
}

function buildCompactQuoteSegment(info: CompactQuoteLineInfo): QuotedSegment {
  const inlineCode = unwrapSingleLineInlineCode(info.body);
  const quoteText = inlineCode ?? info.body;
  const isCode = info.sourceKind === "terminal" || !info.isMarkdown;
  return buildSegment({
    sourceKind: info.sourceKind,
    quoteText,
    isCode,
    language: info.sourceKind === "terminal" ? "console" : null,
    caption: info.caption,
    filePath: info.filePath,
    lineStart: info.lineStart,
    lineEnd: info.lineEnd,
    reply: null,
  });
}

function buildSingleLineQuoteSegment(rawAfterQuote: string): QuotedSegment | null {
  const compact = parseCompactQuoteLine(rawAfterQuote);
  if (compact) return buildCompactQuoteSegment(compact);

  const trimmed = rawAfterQuote.trim();
  if (!trimmed) return null;

  const inlineCode = unwrapSingleLineInlineCode(trimmed);
  if (inlineCode !== null) {
    return buildSegment({
      sourceKind: "code",
      quoteText: inlineCode,
      isCode: true,
      language: null,
      caption: null,
      filePath: null,
      lineStart: null,
      lineEnd: null,
      reply: null,
    });
  }

  return buildSegment({
    sourceKind: "prose",
    quoteText: trimmed,
    isCode: false,
    language: null,
    caption: null,
    filePath: null,
    lineStart: null,
    lineEnd: null,
    reply: null,
  });
}

interface FenceMatch {
  readonly char: "`" | "~";
  readonly length: number;
  readonly language: string | null;
}

function matchFenceOpen(line: string): FenceMatch | null {
  const match = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line);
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
  const trimmed = line.trim();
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

  return chunks.map((chunk) => trimBlankLines(chunk.join("\n"))).filter(Boolean);
}

/** Removes surrounding blank lines while preserving the first line's indentation. */
function trimBlankLines(text: string): string {
  const stripped = text.replace(/^(?:[ \t]*\n)+/, "").trimEnd();
  return stripped.trim() ? stripped : "";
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

/**
 * Matches Markdown blockquote lines: `> text`, `>text`, a bare `>`, and lines indented by up
 * to 3 spaces (`  > text`). Comparison operators such as `>= 10` are intentionally excluded.
 */
const BLOCKQUOTE_LINE_RE = /^[ \t]{0,3}>(?!=)/;
const BLOCKQUOTE_PREFIX_RE = /^[ \t]{0,3}> ?/;

function isBlockquoteLine(line: string): boolean {
  return BLOCKQUOTE_LINE_RE.test(line);
}

function stripBlockquotePrefix(line: string): string {
  return line.replace(BLOCKQUOTE_PREFIX_RE, "");
}

function isEmptyBlockquoteLine(line: string): boolean {
  return isBlockquoteLine(line) && stripBlockquotePrefix(line).trim() === "";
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
  if (isBlockquoteLine(first)) {
    const captionRaw = stripBlockquotePrefix(first).trim();
    let fenceIdx = startIndex + 1;
    if (fenceIdx < lines.length && isEmptyBlockquoteLine(lines[fenceIdx]!)) {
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

  // 3. Standard Markdown blockquote (`> ...`) and single-line compact quote bubbles
  if (isBlockquoteLine(first)) {
    const firstBody = stripBlockquotePrefix(first).trim();

    // 3a. Single-line compact file/terminal quote (`> src/retry.ts:18-24 · ...`, `> Terminal: test · ...`)
    const firstCompact = parseCompactQuoteLine(firstBody);
    if (firstCompact) {
      return {
        segment: buildCompactQuoteSegment(firstCompact),
        nextLineIndex: startIndex + 1,
      };
    }

    // 3b. Single-line ellipsized compact quote (`> The backoff helper…`) always stands alone
    if (firstBody.endsWith("…")) {
      const seg = buildSingleLineQuoteSegment(firstBody);
      if (seg) {
        return {
          segment: seg,
          nextLineIndex: startIndex + 1,
        };
      }
    }

    let end = startIndex;
    while (end < lines.length && isBlockquoteLine(lines[end]!)) {
      if (end > startIndex) {
        const nextBody = stripBlockquotePrefix(lines[end]!).trim();
        if (parseCompactQuoteLine(nextBody) || nextBody.endsWith("…")) {
          break;
        }
      }
      end += 1;
    }

    // 3c. Consecutive stacked single-line quotes directly followed by a reply (`> q1\n> q2\nreply`)
    // produced by auto-newline quoting: split each non-empty `> ...` line into its own segment.
    const rawRun = lines.slice(startIndex, end);
    const nextAfterRun = end < lines.length ? lines[end]! : "";
    const followedDirectlyByReply =
      nextAfterRun.trim() !== "" && !isBlockquoteLine(nextAfterRun) && !matchFenceOpen(nextAfterRun);
    if (
      rawRun.length > 1 &&
      followedDirectlyByReply &&
      rawRun.every((line) => /^[ \t]{0,3}>\s+\S/.test(line))
    ) {
      const seg = buildSingleLineQuoteSegment(firstBody);
      if (seg) {
        return {
          segment: seg,
          nextLineIndex: startIndex + 1,
        };
      }
    }

    const stripped = rawRun.map(stripBlockquotePrefix);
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

function joinParagraphs(existing: string | null, next: string): string {
  return existing ? `${existing}\n\n${next}` : next;
}

interface ParsedChunk {
  /** Free text before the first quote of this chunk (null if none). */
  readonly lead: string | null;
  readonly segments: QuotedSegment[];
}

/**
 * Scans one `---`-delimited chunk line by line, producing an interleaved
 * `lead? -> quote -> reply? -> quote -> reply? ...` sequence. Text between quotes is
 * attached as the reply of the preceding quote. Lines inside fenced code blocks that
 * belong to reply/lead text are never treated as blockquotes.
 */
function parseChunk(chunk: string, allowLeadingPlainFence: boolean): ParsedChunk {
  const lines = chunk.split("\n");
  const segments: QuotedSegment[] = [];
  let lead: string | null = null;
  let textBuffer: string[] = [];
  let activeFence: FenceMatch | null = null;
  let canPlainFence = allowLeadingPlainFence;
  let cursor = 0;

  const hasPendingText = () => textBuffer.some((line) => line.trim() !== "");

  const flushText = () => {
    const text = textBuffer.join("\n").trim();
    textBuffer = [];
    if (!text) return;
    if (segments.length === 0) {
      lead = joinParagraphs(lead, text);
      return;
    }
    const last = segments[segments.length - 1]!;
    segments[segments.length - 1] = { ...last, reply: joinParagraphs(last.reply, text) };
  };

  while (cursor < lines.length) {
    const line = lines[cursor]!;

    if (activeFence) {
      textBuffer.push(line);
      if (isFenceClose(line, activeFence)) activeFence = null;
      cursor += 1;
      continue;
    }

    if (line.trim() === "") {
      textBuffer.push(line);
      cursor += 1;
      continue;
    }

    // A plain (uncaptioned) fenced code block only counts as a quote when it directly
    // follows another quote (or opens a `---` review chunk), never inside reply prose.
    const consumed = consumeQuoteAt(lines, cursor, canPlainFence && !hasPendingText());
    if (consumed) {
      flushText();
      segments.push(consumed.segment);
      cursor = consumed.nextLineIndex;
      canPlainFence = true;
      continue;
    }

    const fenceOpen = matchFenceOpen(line);
    if (fenceOpen) activeFence = fenceOpen;
    textBuffer.push(line);
    cursor += 1;
  }

  flushText();
  return { lead, segments };
}

/**
 * Parses a user chat message into structured quote segments when it contains at least
 * one Markdown quote (`> `, `>text`) or captioned quote block. Supports optional lead text,
 * arbitrarily interleaved quote/reply sequences, and `---`-delimited review batches with a
 * trailing summary. Returns `null` for ordinary user messages so they remain 100% untouched.
 */
export function parseQuotedUserMessage(text: string): QuotedMessageData | null {
  // Strip only surrounding blank lines so first-line indentation (e.g. 4-space code) is preserved.
  const normalized = trimBlankLines(text.replace(/\r\n?/g, "\n"));
  if (!normalized) return null;

  const chunks = splitByRuleOutsideFences(normalized);
  if (chunks.length === 0) return null;

  const hasSeparator = chunks.length > 1;
  const allSegments: QuotedSegment[] = [];
  let leadText: string | null = null;
  let summary: string | null = null;

  const attachText = (value: string) => {
    if (allSegments.length === 0) {
      leadText = joinParagraphs(leadText, value);
      return;
    }
    const last = allSegments[allSegments.length - 1]!;
    allSegments[allSegments.length - 1] = { ...last, reply: joinParagraphs(last.reply, value) };
  };

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!;
    const parsed = parseChunk(chunk, hasSeparator);

    if (parsed.segments.length === 0) {
      // In a multi-quote review batch, a trailing non-quote chunk after `---` is the summary.
      if (hasSeparator && i === chunks.length - 1 && allSegments.length > 0) {
        summary = chunk;
      } else {
        attachText(chunk);
      }
      continue;
    }

    if (parsed.lead) attachText(parsed.lead);
    allSegments.push(...parsed.segments);
  }

  if (allSegments.length === 0) return null;

  return {
    leadText,
    segments: allSegments,
    summary,
  };
}

/** 32-bit FNV-1a hash over UTF-16 code units, rendered in base 36. */
export function fnv1aHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export interface QuotedTimelineSourceItem {
  readonly text: string;
  readonly messageId?: string | null;
  readonly clientMessageId?: string | null;
}

/**
 * Builds a deterministic, plugin-local timeline item id for a transformed `user_message`.
 * Paseo keys plugin timeline items by `${pluginId}/${id}`, so every quoted message needs a
 * distinct id or multiple quoted messages collapse into one rendered item.
 */
export function buildQuotedTimelineItemId(item: QuotedTimelineSourceItem): string {
  const stableId = item.messageId || item.clientMessageId;
  if (stableId) return `quoted-${stableId}`;
  return `quoted-h${fnv1aHash(item.text)}-${item.text.length.toString(36)}`;
}
