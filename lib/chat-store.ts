import { generateId, type UIMessage } from "ai";
import { existsSync, mkdirSync } from "fs";
import { readdir, readFile, stat, writeFile } from "fs/promises";
import path from "path";

export type AgentType = "expert" | "user";

export type ChatSummary = {
  id: string;
  title: string;
  updatedAt: number;
};

// Treat chat IDs / agent names as opaque tokens before using them in file paths.
const idRegex = /^[A-Za-z0-9_-]+$/;

function assertAgent(agent: string): asserts agent is AgentType {
  if (agent !== "expert" && agent !== "user") {
    throw new Error("Invalid agent");
  }
}

function getChatDir(agent: AgentType): string {
  const chatDir = path.resolve(process.cwd(), ".chats", agent);
  if (!existsSync(chatDir)) mkdirSync(chatDir, { recursive: true });
  return chatDir;
}

function getChatFile(agent: AgentType, id: string): string {
  if (!idRegex.test(id)) {
    throw new Error("Invalid chat ID");
  }

  const chatDir = getChatDir(agent);
  const chatFile = path.resolve(chatDir, `${id}.json`);

  // Defense in depth: keep the resolved file inside the chat directory.
  if (!chatFile.startsWith(`${chatDir}${path.sep}`)) {
    throw new Error("Invalid chat ID");
  }

  return chatFile;
}

export async function createChat(agent: AgentType): Promise<string> {
  assertAgent(agent);
  const id = generateId();
  await writeFile(getChatFile(agent, id), "[]");
  return id;
}

export async function loadChat(
  agent: AgentType,
  id: string,
): Promise<UIMessage[]> {
  assertAgent(agent);
  try {
    return JSON.parse(await readFile(getChatFile(agent, id), "utf8"));
  } catch {
    return [];
  }
}

export async function saveChat({
  agent,
  chatId,
  messages,
}: {
  agent: AgentType;
  chatId: string;
  messages: UIMessage[];
}): Promise<void> {
  assertAgent(agent);
  await writeFile(
    getChatFile(agent, chatId),
    JSON.stringify(messages, null, 2),
  );
}

function deriveTitle(messages: UIMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user");
  const text = firstUser?.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
    .trim();
  if (!text) return "새 대화";
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

export async function listChats(agent: AgentType): Promise<ChatSummary[]> {
  assertAgent(agent);
  const chatDir = getChatDir(agent);
  const files = (await readdir(chatDir)).filter((f) => f.endsWith(".json"));

  const summaries = await Promise.all(
    files.map(async (file) => {
      const id = file.replace(/\.json$/, "");
      const filePath = path.join(chatDir, file);
      try {
        const [raw, stats] = await Promise.all([
          readFile(filePath, "utf8"),
          stat(filePath),
        ]);
        const messages = JSON.parse(raw) as UIMessage[];
        if (messages.length === 0) return null; // skip empty chats
        return {
          id,
          title: deriveTitle(messages),
          updatedAt: stats.mtimeMs,
        } satisfies ChatSummary;
      } catch {
        return null;
      }
    }),
  );

  return summaries
    .filter((s): s is ChatSummary => s !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
