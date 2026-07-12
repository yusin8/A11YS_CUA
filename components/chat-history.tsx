"use client";

import Link from "next/link";
import { Plus } from "lucide-react";

import type { ChatSummary } from "@/lib/chat-store";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

export function ChatHistory({
  agent,
  chats,
  activeId,
}: {
  agent: "expert" | "user";
  chats: ChatSummary[];
  activeId: string | null;
}) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Chat history</SidebarGroupLabel>
      {/* 전체 네비게이션으로 새 대화 시작 — 재배포로 낡은 탭에서도 확실히 동작 */}
      <SidebarGroupAction
        title="새 대화"
        onClick={() => {
          window.location.href = `/${agent}`;
        }}
      >
        <Plus />
        <span className="sr-only">새 대화</span>
      </SidebarGroupAction>
      <SidebarGroupContent>
        <SidebarMenu>
          {chats.length === 0 ? (
            <SidebarMenuItem>
              <span className="px-2 py-1.5 text-xs text-muted-foreground">
                아직 대화가 없습니다
              </span>
            </SidebarMenuItem>
          ) : (
            chats.map((chat) => (
              <SidebarMenuItem key={chat.id}>
                <SidebarMenuButton asChild isActive={chat.id === activeId}>
                  <Link href={`/${agent}/${chat.id}`}>
                    <span className="truncate">{chat.title}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
