import { AppSidebar } from "@/components/app-sidebar";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { listChats } from "@/lib/chat-store";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [expertChats, userChats] = await Promise.all([
    listChats("expert"),
    listChats("user"),
  ]);

  return (
    <SidebarProvider>
      <AppSidebar expertChats={expertChats} userChats={userChats} />
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
        </header>
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
