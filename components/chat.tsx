"use client";

import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import type { PromptInputMessage } from "@/components/ai-elements/prompt-input";
import {
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@/components/ai-elements/prompt-input";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useMemo, useState } from "react";
import { Attachment, AttachmentPreview } from "./ai-elements/attachments";
import { AuditReportArtifact, type ReportState } from "@/components/audit-report";
import type { ReportRecord } from "@/lib/agents/user/tools";

export const Chat = ({
  apiPath,
  id,
  initialMessages,
}: {
  apiPath: string;
  id?: string;
  initialMessages?: UIMessage[];
}) => {
  const [input, setInput] = useState("");
  const router = useRouter();

  const { messages, sendMessage, status } = useChat({
    id,
    messages: initialMessages,
    transport: new DefaultChatTransport({
      api: apiPath,
      // Only send the latest message; the server loads prior history.
      prepareSendMessagesRequest({ messages, id }) {
        return { body: { message: messages[messages.length - 1], id } };
      },
    }),
    // Refresh the server-rendered sidebar so new chats / titles appear.
    onFinish: () => router.refresh(),
  });

  const handleSubmit = async (message: PromptInputMessage) => {
    const hasText = Boolean(message.text);
    const hasAttachments = Boolean(message.files?.length);
    if (!(hasText || hasAttachments)) return;

    sendMessage({
      text: message.text || "Sent with attachments",
      files: message.files,
    });
    setInput("");
  };

  // write_report 도구 출력에서 violations를 추출해 감사 보고서 패널로 렌더
  const reportState = useMemo<ReportState | null>(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      for (const part of messages[i].parts) {
        if (part.type === "dynamic-tool" && part.toolName === "write_report") {
          if (part.state === "output-available" && part.output) {
            const parsed =
              typeof part.output === "string"
                ? JSON.parse(part.output)
                : part.output;
            return {
              phase: "done",
              violations: parsed.violations as ReportRecord[],
              summary: parsed.summary,
            };
          }
          return { phase: "loading" };
        }
      }
    }
    return null;
  }, [messages]);

  // 주석 스크린샷 URL (write_report 페이로드의 screenshot 필드)
  const screenshotUrl = useMemo<string | null>(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      for (const part of messages[i].parts) {
        if (
          part.type === "dynamic-tool" &&
          part.toolName === "write_report" &&
          part.state === "output-available" &&
          part.output
        ) {
          const parsed =
            typeof part.output === "string"
              ? JSON.parse(part.output)
              : part.output;
          return (parsed.screenshot as string | null) ?? null;
        }
      }
    }
    return null;
  }, [messages]);

  return (
    <div className="flex h-[calc(100svh-4rem)] w-full overflow-hidden">
      <div className="flex flex-col min-h-0 flex-1 w-full mx-auto max-w-4xl">
      <Conversation>
        <ConversationContent>
          {messages.length === 0 ? (
            <ConversationEmptyState />
          ) : (
            messages.map((message) => {
              return (
                <Fragment key={message.id}>
                  {message.parts.map((part, i) => {
                    switch (part.type) {
                      case "file":
                        return (
                          <Message
                            key={`${message.id}-${i}`}
                            from={message.role}
                          >
                            <Attachment
                              className="group-[.is-user]:ml-auto"
                              data={{
                                ...part,
                                id: `${message.id}-file-${i}`,
                              }}
                            >
                              <AttachmentPreview />
                            </Attachment>
                          </Message>
                        );
                      case "text":
                        return (
                          <Fragment key={`${message.id}-${i}`}>
                            <Message from={message.role}>
                              <MessageContent>
                                <MessageResponse>{part.text}</MessageResponse>
                              </MessageContent>
                            </Message>
                          </Fragment>
                        );
                      case "dynamic-tool": {
                        return (
                          <Tool key={`${message.id}-${i}`}>
                            <ToolHeader
                              type={part.type}
                              state={part.state}
                              toolName={part.toolName}
                            />
                            <ToolContent>
                              <ToolInput input={part.input} />
                              <ToolOutput
                                output={part.output}
                                errorText={part.errorText}
                              />
                            </ToolContent>
                          </Tool>
                        );
                      }
                      default:
                        return null;
                    }
                  })}
                </Fragment>
              );
            })
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <PromptInput className="p-4" globalDrop multiple onSubmit={handleSubmit}>
        <PromptInputBody>
          <PromptInputTextarea
            onChange={(e) => setInput(e.target.value)}
            value={input}
          />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputActionMenu>
              <PromptInputActionMenuTrigger />
              <PromptInputActionMenuContent>
                <PromptInputActionAddAttachments />
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
          </PromptInputTools>
          <PromptInputSubmit disabled={!input && !status} status={status} />
        </PromptInputFooter>
      </PromptInput>
      </div>

      {/* 감사 보고서 패널 — 우측에서 슬라이드 인 */}
      <AnimatePresence>
        {reportState && (
          <motion.div
            key="report-artifact"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: "50%", opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="overflow-hidden border-l"
          >
            <div className="flex flex-col h-full w-full">
              {screenshotUrl && (
                <a
                  href={screenshotUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block shrink-0 border-b bg-muted/30 p-2"
                  title="원본 크기로 열기"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={screenshotUrl}
                    alt="키보드 접근성 실패 지점 주석 스크린샷"
                    className="max-h-64 w-full rounded object-contain object-top"
                  />
                </a>
              )}
              <div className="min-h-0 flex-1">
                <AuditReportArtifact reportState={reportState} />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
