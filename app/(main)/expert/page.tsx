import { redirect } from "next/navigation";

import { createChat } from "@/lib/chat-store";

// 매 방문마다 새 대화를 생성해야 하므로 정적 프리렌더 금지
// (프로덕션에서 빌드 시점 채팅 하나로 굳어 "새 대화" 버튼이 안 먹는 문제 방지)
export const dynamic = "force-dynamic";

export default async function ExpertAgentPage() {
  const id = await createChat("expert");
  redirect(`/expert/${id}`);
}
