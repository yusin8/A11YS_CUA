import { Chat } from "@/components/chat";
import { loadChat } from "@/lib/chat-store";

export default async function UserChatPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const initialMessages = await loadChat("user", id);

  return (
    <Chat apiPath="/api/agents/user" id={id} initialMessages={initialMessages} />
  );
}
