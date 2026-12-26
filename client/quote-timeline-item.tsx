/**
 * Native React Native Quote Card renderer for quoted `user_message` timeline items.
 *
 * Renders ONE cohesive right-aligned user bubble containing optional lead text, recessed
 * inset Quote Cards (prose / file / terminal / code) each followed by its reply, and an
 * optional batch summary. Zero DOM/HTML primitives — works identically across desktop,
 * web, iOS, and Android.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginTimelineItemProps,
  useAgent,
  useTranslation,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import {
  COLLAPSE_LINE_THRESHOLD,
  type QuotedMessageData,
  type QuotedSegment,
} from "../shared/quote-message";
import { parseInline } from "./blocks";
import { messages } from "./i18n";

const MONO_FONT = Platform.select({ ios: "Menlo", default: "monospace" });

interface TypeScale {
  readonly sm: number;
  readonly content: number;
  readonly code: number;
  readonly badge: number;
}

function typeScale(theme: PluginTheme): TypeScale {
  const sm = theme.fontSize?.sm ?? 12.5;
  return {
    sm,
    content: theme.fontSize?.content ?? theme.fontSize?.base ?? 14,
    code: theme.fontSize?.code ?? 12,
    badge: Math.max(10, sm - 2),
  };
}

function formatFileLabel(segment: QuotedSegment): string {
  const path = segment.filePath ?? segment.caption ?? "";
  if (segment.lineStart && segment.lineEnd && segment.lineEnd !== segment.lineStart) {
    return `${path}:${segment.lineStart}-${segment.lineEnd}`;
  }
  if (segment.lineStart) {
    return `${path}:${segment.lineStart}`;
  }
  return path;
}

/** Renders inline Markdown (bold, italic, `code`, ~~strike~~) as nested native Text runs. */
function InlineMarkdownText({
  text,
  theme,
  color,
  fontSize,
  numberOfLines,
}: {
  text: string;
  theme: PluginTheme;
  color: string;
  fontSize: number;
  numberOfLines?: number;
}) {
  const { colors } = theme;
  const codeSize = Math.min(typeScale(theme).code, fontSize - 0.5);
  const runs = parseInline(text);

  return (
    <Text
      selectable
      numberOfLines={numberOfLines}
      style={{ color, fontSize, lineHeight: Math.round(fontSize * 1.45) }}
    >
      {runs.map((run, index) => {
        switch (run.kind) {
          case "bold":
            return (
              <Text key={index} style={{ fontWeight: "700", color: colors.foreground }}>
                {run.text}
              </Text>
            );
          case "italic":
            return (
              <Text key={index} style={{ fontStyle: "italic" }}>
                {run.text}
              </Text>
            );
          case "strike":
            return (
              <Text key={index} style={{ textDecorationLine: "line-through" }}>
                {run.text}
              </Text>
            );
          case "code":
            return (
              <Text
                key={index}
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: codeSize,
                  color: colors.foreground,
                  backgroundColor: colors.surface0,
                }}
              >
                {`\u2009${run.text}\u2009`}
              </Text>
            );
          default:
            return <Fragment key={index}>{run.text}</Fragment>;
        }
      })}
    </Text>
  );
}

function Hairline({ theme }: { theme: PluginTheme }) {
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        backgroundColor: theme.colors.border,
        marginVertical: 2,
      }}
    />
  );
}

function Badge({ label, theme }: { label: string; theme: PluginTheme }) {
  return (
    <View
      style={{
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 4,
        backgroundColor: theme.colors.surface0,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
      }}
    >
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: typeScale(theme).badge,
          fontFamily: MONO_FONT,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

function IndexBadge({ index, theme }: { index: number; theme: PluginTheme }) {
  return (
    <Text
      style={{
        color: theme.colors.foregroundMuted,
        fontSize: typeScale(theme).badge,
        fontWeight: "600",
        fontFamily: MONO_FONT,
      }}
    >
      #{index + 1}
    </Text>
  );
}

function FileOriginLink({
  workspaceId,
  segment,
  theme,
}: {
  workspaceId: string;
  segment: QuotedSegment;
  theme: PluginTheme;
}) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const label = formatFileLabel(segment);

  const openFile = () => {
    if (!segment.filePath) return;
    try {
      const params: Record<string, string | number> = { path: segment.filePath };
      if (segment.lineStart) params.lineStart = segment.lineStart;
      if (segment.lineEnd) params.lineEnd = segment.lineEnd;
      workspaceLayout.open({ panelId: "paseo/file", params });
    } catch {
      toast.show(t("quoteCard.openFileFailed"), { variant: "error" });
    }
  };

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t("quoteCard.openFile", { file: label })}
      onPress={openFile}
      hitSlop={4}
      style={{ flexShrink: 1, minWidth: 0 }}
    >
      {({ pressed }) => (
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.accent,
            fontSize: typeScale(theme).sm - 0.5,
            fontWeight: "600",
            fontFamily: MONO_FONT,
            opacity: pressed ? 0.7 : 1,
            textDecorationLine: pressed ? "underline" : "none",
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function CopyCornerButton({ text, theme }: { text: string; theme: PluginTheme }) {
  const { t } = useTranslation(messages);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = () => {
    void copyText(text)
      .then(() => {
        setCopied(true);
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          setCopied(false);
          timerRef.current = null;
        }, 1500);
      })
      .catch(() => {
        // Ignore clipboard denial.
      });
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? t("quoteCard.copied") : t("quoteCard.copyQuote")}
      onPress={handleCopy}
      hitSlop={6}
      style={({ pressed }) => ({
        marginTop: -2,
        marginRight: -3,
        padding: 3,
        borderRadius: 6,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}
    >
      <Icon
        name={copied ? "Check" : "Copy"}
        size={12}
        color={copied ? theme.colors.statusSuccess : theme.colors.foregroundMuted}
      />
    </Pressable>
  );
}

function CodeWell({
  text,
  collapsed,
  theme,
}: {
  text: string;
  collapsed: boolean;
  theme: PluginTheme;
}) {
  const { code } = typeScale(theme);
  return (
    <View
      style={{
        backgroundColor: theme.colors.surface0,
        borderRadius: 6,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        paddingHorizontal: 8,
        paddingVertical: 6,
      }}
    >
      <Text
        selectable
        numberOfLines={collapsed ? COLLAPSE_LINE_THRESHOLD : undefined}
        style={{
          color: theme.colors.foreground,
          fontSize: code,
          lineHeight: Math.round(code * 1.5),
          fontFamily: MONO_FONT,
        }}
      >
        {text}
      </Text>
    </View>
  );
}

function HeaderRow({ children, copy }: { children: ReactNode; copy: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 5 }}>
        {children}
      </View>
      {copy}
    </View>
  );
}

function isCompactPillSegment(segment: QuotedSegment): boolean {
  return (
    segment.lineCount === 1 &&
    !segment.collapsible &&
    (segment.quoteText.endsWith("…") || segment.charCount <= 90)
  );
}

/** Sleek Antigravity-style single-row rounded pill bubble for compact single-line quotes. */
function CompactQuotePill({
  segment,
  index,
  showIndex,
  workspaceId,
  theme,
}: {
  segment: QuotedSegment;
  index: number;
  showIndex: boolean;
  workspaceId: string | null;
  theme: PluginTheme;
}) {
  const { colors } = theme;
  const scale = typeScale(theme);
  const isMonoBody = segment.isCode;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: colors.surface1,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <View style={{ width: 3, alignSelf: "stretch", backgroundColor: colors.accent }} />
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 8,
          paddingVertical: 5,
          gap: 6,
        }}
      >
        {showIndex ? <IndexBadge index={index} theme={theme} /> : null}

        {segment.sourceKind === "file" ? (
          <>
            <Icon name="FileCode2" size={12.5} color={colors.accent} />
            <View
              style={{
                maxWidth: "48%",
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: colors.surface0,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
              }}
            >
              {workspaceId && segment.filePath ? (
                <FileOriginLink workspaceId={workspaceId} segment={segment} theme={theme} />
              ) : (
                <Text
                  numberOfLines={1}
                  style={{
                    color: colors.accent,
                    fontSize: scale.sm - 1,
                    fontWeight: "600",
                    fontFamily: MONO_FONT,
                  }}
                >
                  {formatFileLabel(segment)}
                </Text>
              )}
            </View>
          </>
        ) : segment.sourceKind === "terminal" ? (
          <>
            <Icon name="Terminal" size={12.5} color={colors.foregroundMuted} />
            <View
              style={{
                maxWidth: "42%",
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: colors.surface0,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: colors.foregroundMuted,
                  fontSize: scale.sm - 1,
                  fontWeight: "600",
                }}
              >
                {segment.caption ?? "Terminal"}
              </Text>
            </View>
          </>
        ) : segment.sourceKind === "code" ? (
          <Icon name="Code2" size={12.5} color={colors.accent} />
        ) : (
          <Icon name="Quote" size={11.5} color={colors.accent} />
        )}

        <Text
          selectable
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 0,
            color: colors.foregroundMuted,
            fontSize: isMonoBody ? scale.code : scale.sm,
            lineHeight: Math.round((isMonoBody ? scale.code : scale.sm) * 1.35),
            fontFamily: isMonoBody ? MONO_FONT : undefined,
          }}
        >
          {segment.quoteText}
        </Text>

        <CopyCornerButton text={segment.quoteText} theme={theme} />
      </View>
    </View>
  );
}

/** Recessed inset Quote Card with a crisp 3px accent bar. */
function InsetQuoteCard({
  segment,
  index,
  showIndex,
  workspaceId,
  theme,
}: {
  segment: QuotedSegment;
  index: number;
  showIndex: boolean;
  workspaceId: string | null;
  theme: PluginTheme;
}) {
  if (isCompactPillSegment(segment)) {
    return (
      <CompactQuotePill
        segment={segment}
        index={index}
        showIndex={showIndex}
        workspaceId={workspaceId}
        theme={theme}
      />
    );
  }

  return (
    <ExpandedInsetQuoteCard
      segment={segment}
      index={index}
      showIndex={showIndex}
      workspaceId={workspaceId}
      theme={theme}
    />
  );
}

function ExpandedInsetQuoteCard({
  segment,
  index,
  showIndex,
  workspaceId,
  theme,
}: {
  segment: QuotedSegment;
  index: number;
  showIndex: boolean;
  workspaceId: string | null;
  theme: PluginTheme;
}) {
  const { t } = useTranslation(messages);
  const [expanded, setExpanded] = useState(false);
  const { colors } = theme;
  const scale = typeScale(theme);

  const collapsed = segment.collapsible && !expanded;
  const displayedQuote = collapsed
    ? segment.quoteText.split("\n").slice(0, COLLAPSE_LINE_THRESHOLD).join("\n")
    : segment.quoteText;

  const copy = <CopyCornerButton text={segment.quoteText} theme={theme} />;
  const indexBadge = showIndex ? <IndexBadge index={index} theme={theme} /> : null;
  const metaTextStyle = {
    color: colors.foregroundMuted,
    fontSize: scale.sm - 0.5,
    fontWeight: "500" as const,
    flexShrink: 1,
  };

  const body = segment.isCode ? (
    <CodeWell text={displayedQuote} collapsed={collapsed} theme={theme} />
  ) : (
    <InlineMarkdownText
      text={displayedQuote}
      theme={theme}
      color={colors.foregroundMuted}
      fontSize={scale.sm}
      numberOfLines={collapsed ? COLLAPSE_LINE_THRESHOLD : undefined}
    />
  );

  let content: ReactNode;
  if (segment.sourceKind === "prose") {
    content = (
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 7 }}>
        <View style={{ paddingTop: 3, flexDirection: "row", alignItems: "center", gap: 4 }}>
          {indexBadge}
          <Icon name="Quote" size={12} color={colors.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
        {copy}
      </View>
    );
  } else if (segment.sourceKind === "file") {
    content = (
      <>
        <HeaderRow copy={copy}>
          {indexBadge}
          <Icon name="FileCode2" size={13} color={colors.accent} />
          {workspaceId && segment.filePath ? (
            <FileOriginLink workspaceId={workspaceId} segment={segment} theme={theme} />
          ) : (
            <Text
              numberOfLines={1}
              style={{ ...metaTextStyle, color: colors.accent, fontWeight: "600", fontFamily: MONO_FONT }}
            >
              {formatFileLabel(segment)}
            </Text>
          )}
          {segment.language ? <Badge label={segment.language} theme={theme} /> : null}
        </HeaderRow>
        {body}
      </>
    );
  } else if (segment.sourceKind === "terminal") {
    content = (
      <>
        <HeaderRow copy={copy}>
          {indexBadge}
          <Icon name="Terminal" size={13} color={colors.foregroundMuted} />
          <Text numberOfLines={1} style={metaTextStyle}>
            {segment.caption ?? "Terminal"}
          </Text>
          <Badge label={segment.language ?? t("quoteCard.terminalBadge")} theme={theme} />
        </HeaderRow>
        {body}
      </>
    );
  } else {
    content = (
      <>
        <HeaderRow copy={copy}>
          {indexBadge}
          <Icon name="Code2" size={13} color={colors.foregroundMuted} />
          <Text numberOfLines={1} style={metaTextStyle}>
            {segment.caption ?? t("quoteCard.codeLabel")}
          </Text>
          {segment.language ? <Badge label={segment.language} theme={theme} /> : null}
        </HeaderRow>
        {body}
      </>
    );
  }

  return (
    <View
      style={{
        flexDirection: "row",
        backgroundColor: colors.surface1,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 9,
        overflow: "hidden",
      }}
    >
      <View style={{ width: 3, backgroundColor: colors.accent }} />
      <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 9, paddingVertical: 7, gap: 6 }}>
        {content}

        {segment.collapsible ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setExpanded((prev) => !prev)}
            hitSlop={4}
            style={({ pressed }) => ({
              alignSelf: "flex-start",
              flexDirection: "row",
              alignItems: "center",
              gap: 3,
              paddingVertical: 1,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={12} color={colors.accent} />
            <Text
              style={{
                color: colors.accent,
                fontSize: Math.max(11, scale.sm - 1),
                fontWeight: "500",
              }}
            >
              {expanded
                ? t("quoteCard.collapse")
                : t("quoteCard.expand", { count: segment.lineCount })}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function QuotedUserMessageCard(props: PluginTimelineItemProps<QuotedMessageData>) {
  const { agentId, item, theme, layout } = props;
  const propWorkspaceId = (props as { workspaceId?: string | null }).workspaceId ?? null;
  const agentWorkspaceId = useAgent(agentId, (agent) => agent.workspaceId) ?? null;
  const workspaceId = propWorkspaceId ?? agentWorkspaceId;

  const { leadText, segments, summary } = item.data;
  const showIndex = segments.length > 1;
  const { colors } = theme;
  const { content } = typeScale(theme);

  return (
    <View
      style={{
        alignSelf: "flex-end",
        maxWidth: layout.compact ? "94%" : "82%",
        backgroundColor: colors.surface2,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 14,
        padding: 10,
        gap: 8,
      }}
    >
      {leadText ? (
        <View style={{ paddingHorizontal: 2 }}>
          <InlineMarkdownText text={leadText} theme={theme} color={colors.foreground} fontSize={content} />
        </View>
      ) : null}

      {segments.map((segment, index) => (
        <Fragment key={index}>
          {index > 0 ? <Hairline theme={theme} /> : null}
          <View style={{ gap: 7 }}>
            <InsetQuoteCard
              segment={segment}
              index={index}
              showIndex={showIndex}
              workspaceId={workspaceId}
              theme={theme}
            />
            {segment.reply ? (
              <View style={{ paddingHorizontal: 2 }}>
                <InlineMarkdownText
                  text={segment.reply}
                  theme={theme}
                  color={colors.foreground}
                  fontSize={content}
                />
              </View>
            ) : null}
          </View>
        </Fragment>
      ))}

      {summary ? (
        <>
          <Hairline theme={theme} />
          <View style={{ paddingHorizontal: 2 }}>
            <InlineMarkdownText text={summary} theme={theme} color={colors.foreground} fontSize={content} />
          </View>
        </>
      ) : null}
    </View>
  );
}
