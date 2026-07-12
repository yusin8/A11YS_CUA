import { Chat } from "@/components/chat";
import { loadChat } from "@/lib/chat-store";

export default async function ExpertChatPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const initialMessages = await loadChat("expert", id);

  return (
    <Chat
      apiPath="/api/agents/expert"
      id={id}
      initialMessages={initialMessages}
    />
  );
}
