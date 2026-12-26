/**
 * Native React Native Quote Card renderer for quoted `user_message` timeline items.
 * Zero DOM/HTML primitives — works identically across desktop, web, iOS, and Android.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginTimelineItemProps,
  useAgent,
  useTranslation,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { copyText, Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  COLLAPSE_LINE_THRESHOLD,
  type QuotedMessageData,
  type QuotedSegment,
} from "../shared/quote-message";
import { messages } from "./i18n";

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
  const smSize = theme.fontSize?.sm ?? 12;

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
      accessibilityRole="button"
      accessibilityLabel={t("quoteCard.openFile", { file: label })}
      onPress={openFile}
      style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}
    >
      <Icon name="FileCode2" size={13} color={theme.colors.accent} />
      <Text
        numberOfLines={1}
        style={{
          color: theme.colors.accent,
          fontSize: smSize - 0.5,
          fontWeight: "600",
          flexShrink: 1,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function CopyCornerButton({
  text,
  theme,
}: {
  text: string;
  theme: PluginTheme;
}) {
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
      style={{
        padding: 4,
        borderRadius: 6,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon
        name={copied ? "Check" : "Copy"}
        size={13}
        color={copied ? theme.colors.statusSuccess : theme.colors.foregroundMuted}
      />
    </Pressable>
  );
}

function QuoteSegmentCard({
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
  const smSize = theme.fontSize?.sm ?? 12.5;
  const contentSize = theme.fontSize?.content ?? theme.fontSize?.base ?? 14;
  const codeSize = theme.fontSize?.code ?? 12;

  const collapsed = segment.collapsible && !expanded;
  const displayedQuote = collapsed
    ? segment.quoteText.split("\n").slice(0, COLLAPSE_LINE_THRESHOLD).join("\n")
    : segment.quoteText;

  const isProse = segment.sourceKind === "prose";

  const indexBadge = showIndex ? (
    <View
      style={{
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 4,
        backgroundColor: colors.surface2,
      }}
    >
      <Text
        style={{
          color: colors.foregroundMuted,
          fontSize: Math.max(10, smSize - 2),
          fontWeight: "600",
          fontFamily: "monospace",
        }}
      >
        #{index + 1}
      </Text>
    </View>
  ) : null;

  const renderHeader = () => {
    if (segment.sourceKind === "file") {
      const label = formatFileLabel(segment);
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {indexBadge}
          {workspaceId && segment.filePath ? (
            <FileOriginLink workspaceId={workspaceId} segment={segment} theme={theme} />
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
              <Icon name="FileCode2" size={13} color={colors.accent} />
              <Text
                numberOfLines={1}
                style={{
                  color: colors.accent,
                  fontSize: smSize - 0.5,
                  fontWeight: "600",
                  flexShrink: 1,
                }}
              >
                {label}
              </Text>
            </View>
          )}
          <CopyCornerButton text={segment.quoteText} theme={theme} />
        </View>
      );
    }

    if (segment.sourceKind === "terminal") {
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {indexBadge}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
            <Icon name="Terminal" size={13} color={colors.foregroundMuted} />
            <Text
              numberOfLines={1}
              style={{
                color: colors.foregroundMuted,
                fontSize: smSize - 0.5,
                fontWeight: "500",
                flexShrink: 1,
              }}
            >
              {segment.caption ?? "Terminal"}
            </Text>
            <View
              style={{
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: colors.surface0,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text
                style={{
                  color: colors.foregroundMuted,
                  fontSize: Math.max(10, smSize - 2),
                  fontFamily: "monospace",
                }}
              >
                {segment.language ?? t("quoteCard.terminalBadge")}
              </Text>
            </View>
          </View>
          <CopyCornerButton text={segment.quoteText} theme={theme} />
        </View>
      );
    }

    // Code quote without file/terminal caption
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {indexBadge}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
          <Icon name="Code2" size={13} color={colors.foregroundMuted} />
          {segment.caption ? (
            <Text
              numberOfLines={1}
              style={{
                color: colors.foregroundMuted,
                fontSize: smSize - 0.5,
                fontWeight: "500",
                flexShrink: 1,
              }}
            >
              {segment.caption}
            </Text>
          ) : null}
          {segment.language ? (
            <View
              style={{
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: colors.surface0,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text
                style={{
                  color: colors.foregroundMuted,
                  fontSize: Math.max(10, smSize - 2),
                  fontFamily: "monospace",
                }}
              >
                {segment.language}
              </Text>
            </View>
          ) : !segment.caption ? (
            <Text
              style={{
                color: colors.foregroundMuted,
                fontSize: smSize - 0.5,
                fontWeight: "500",
              }}
            >
              {t("quoteCard.codeLabel")}
            </Text>
          ) : null}
        </View>
        <CopyCornerButton text={segment.quoteText} theme={theme} />
      </View>
    );
  };

  return (
    <View style={{ gap: 6 }}>
      {/* Sleek Quote Card with crisp 3px left accent stripe */}
      <View
        style={{
          flexDirection: "row",
          backgroundColor: colors.surface1,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: 10,
          overflow: "hidden",
        }}
      >
        <View style={{ width: 3, backgroundColor: colors.accent }} />
        <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 10, paddingVertical: 8, gap: 6 }}>
          {isProse ? (
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 7 }}>
              <View style={{ paddingTop: 2, flexDirection: "row", alignItems: "center", gap: 4 }}>
                {indexBadge}
                <Icon name="Quote" size={13} color={colors.accent} />
              </View>
              <Text
                numberOfLines={collapsed ? COLLAPSE_LINE_THRESHOLD : undefined}
                style={{
                  flex: 1,
                  minWidth: 0,
                  color: colors.foregroundMuted,
                  fontSize: smSize,
                  lineHeight: Math.round(smSize * 1.45),
                }}
              >
                {displayedQuote}
              </Text>
              <CopyCornerButton text={segment.quoteText} theme={theme} />
            </View>
          ) : (
            <>
              {renderHeader()}
              {segment.isCode ? (
                <View
                  style={{
                    backgroundColor: colors.surface0,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: colors.border,
                    paddingHorizontal: 9,
                    paddingVertical: 7,
                  }}
                >
                  <Text
                    numberOfLines={collapsed ? COLLAPSE_LINE_THRESHOLD : undefined}
                    style={{
                      color: colors.foreground,
                      fontSize: codeSize,
                      lineHeight: Math.round(codeSize * 1.48),
                      fontFamily: "monospace",
                    }}
                  >
                    {displayedQuote}
                  </Text>
                </View>
              ) : (
                <Text
                  numberOfLines={collapsed ? COLLAPSE_LINE_THRESHOLD : undefined}
                  style={{
                    color: colors.foregroundMuted,
                    fontSize: smSize,
                    lineHeight: Math.round(smSize * 1.45),
                  }}
                >
                  {displayedQuote}
                </Text>
              )}
            </>
          )}

          {segment.collapsible ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setExpanded((prev) => !prev)}
              style={{
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingVertical: 2,
              }}
            >
              <Icon
                name={expanded ? "ChevronUp" : "ChevronDown"}
                size={12}
                color={colors.accent}
              />
              <Text
                style={{
                  color: colors.accent,
                  fontSize: Math.max(11, smSize - 1),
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

      {/* User's reply / comment bubble */}
      {segment.reply ? (
        <View
          style={{
            alignSelf: "flex-end",
            backgroundColor: colors.surface2,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            maxWidth: "100%",
          }}
        >
          <Text
            style={{
              color: colors.foreground,
              fontSize: contentSize,
              lineHeight: Math.round(contentSize * 1.45),
            }}
          >
            {segment.reply}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function QuotedUserMessageCard({
  agentId,
  item,
  theme,
  layout,
}: PluginTimelineItemProps<QuotedMessageData>) {
  const workspaceId = useAgent(agentId, (agent) => agent.workspaceId) ?? null;
  const { segments, summary } = item.data;
  const isBatch = segments.length > 1;
  const contentSize = theme.fontSize?.content ?? theme.fontSize?.base ?? 14;

  return (
    <View
      style={{
        alignSelf: "flex-end",
        maxWidth: layout.compact ? "94%" : "82%",
        gap: 8,
      }}
    >
      {segments.map((segment, index) => (
        <QuoteSegmentCard
          key={index}
          segment={segment}
          index={index}
          showIndex={isBatch}
          workspaceId={workspaceId}
          theme={theme}
        />
      ))}

      {summary ? (
        <View
          style={{
            alignSelf: "flex-end",
            backgroundColor: theme.colors.surface2,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            maxWidth: "100%",
          }}
        >
          <Text
            style={{
              color: theme.colors.foreground,
              fontSize: contentSize,
              lineHeight: Math.round(contentSize * 1.45),
            }}
          >
            {summary}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
