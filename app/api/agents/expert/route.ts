import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessage,
} from "ai";
import { createAgent } from "langchain";
import { ChatOpenAI } from "@langchain/openai";
import { toBaseMessages, toUIMessageStream } from "@ai-sdk/langchain";

import { loadChat, saveChat } from "@/lib/chat-store";

const AGENT = "expert" as const;

const model = new ChatOpenAI({
  model: "gpt-5-nano",
});

const agent = createAgent({
  model,
  tools: [],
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
        { streamMode: ["values", "messages"] },
      );
      writer.merge(toUIMessageStream(agentStream));
    },
    onFinish: ({ messages }) => {
      saveChat({ agent: AGENT, chatId: id, messages });
    },
  });

  return createUIMessageStreamResponse({ stream });
}
