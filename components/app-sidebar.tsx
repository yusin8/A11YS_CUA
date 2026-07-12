"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";

import type { ChatSummary } from "@/lib/chat-store";
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ChatHistory } from "@/components/chat-history";

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & {
  expertChats?: ChatSummary[];
  userChats?: ChatSummary[];
};

export function AppSidebar({
  expertChats = [],
  userChats = [],
  ...props
}: AppSidebarProps) {
  const router = useRouter();
  const pathname = usePathname();

  const activeTab = pathname.startsWith("/user") ? "user" : "expert";
  const activeId = pathname.split("/")[2] ?? null;

  function handleTabChange(value: string) {
    router.push(value === "user" ? "/user" : "/expert");
  }

  return (
    <Sidebar {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <span>Title here</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
          className="px-2 pt-2"
        >
          <TabsList className="w-full">
            <TabsTrigger value="expert">전문가 에이전트</TabsTrigger>
            <TabsTrigger value="user">사용자 에이전트</TabsTrigger>
          </TabsList>
          <TabsContent value="expert">
            <ChatHistory
              agent="expert"
              chats={expertChats}
              activeId={activeTab === "expert" ? activeId : null}
            />
          </TabsContent>
          <TabsContent value="user">
            <ChatHistory
              agent="user"
              chats={userChats}
              activeId={activeTab === "user" ? activeId : null}
            />
          </TabsContent>
        </Tabs>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
