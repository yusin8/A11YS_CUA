import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessage,
} from "ai";
import { createAgent } from "langchain";
import { ChatOpenAI } from "@langchain/openai";
import { toBaseMessages, toUIMessageStream } from "@ai-sdk/langchain";

import { loadChat, saveChat } from "@/lib/chat-store";
import { tools } from "@/lib/agents/user/tools";
import { SYSTEM_PROMPT } from "@/lib/agents/user/prompts";
import { makeCostHandler } from "@/lib/agents/user/cost";

const AGENT = "user" as const;

// Playwright(Chromium) 실측 도구가 돌므로 Node 런타임 고정 + 장시간 진단 허용
export const runtime = "nodejs";
export const maxDuration = 600;

const model = new ChatOpenAI({
  model: "gpt-5.4-mini",
});

const agent = createAgent({
  model,
  tools,
  systemPrompt: SYSTEM_PROMPT,
});

export async function POST(req: Request) {
  const { message, id }: { message: UIMessage; id: string } = await req.json();

  // Load prior history from storage and append the new message.
  const previousMessages = await loadChat(AGENT, id);
  const messages = [...previousMessages, message];

  const langchainMessages = await toBaseMessages(messages);

  const stream = createUIMessageStream({
    originalMessages: messages,
    execute: async ({ writer }) => {
      const agentStream = await agent.stream(
        { messages: langchainMessages },
        {
          streamMode: ["values", "messages"],
          recursionLimit: 60,
          // thread_id를 config로 전달 → 도구가 대화별 세션을 격리(동시 요청 안전)
          configurable: { thread_id: id },
          // 도구 실행 시간 + orchestrator 토큰을 세션 비용에 수집(measure_cost용)
          callbacks: [makeCostHandler(id)],
        },
      );
      writer.merge(toUIMessageStream(agentStream));
    },
    onFinish: ({ messages }) => {
      saveChat({ agent: AGENT, chatId: id, messages });
    },
  });

  return createUIMessageStreamResponse({ stream });
}
