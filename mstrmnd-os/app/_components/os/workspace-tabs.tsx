"use client";

import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/_components/ui/tabs";

/**
 * The unified workspace shell: one surface, three rooms — Control (the
 * operator control pane), Chat (Maestro), Monitor (streaming subagent
 * activity). One place instead of a million tabs (S16 design language:
 * interfaces as physical, navigable spaces).
 *
 * The Chat tab renders the same AllianceCommand as the home route, so the
 * conversation is the same everywhere — switching tabs never loses it.
 */
export function WorkspaceTabs({
  control,
  chat,
  monitor,
}: {
  control: ReactNode;
  chat: ReactNode;
  monitor: ReactNode;
}) {
  return (
    <Tabs defaultValue="chat" className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4 sm:px-6">
        <span className="label shrink-0">Workspace</span>
        <TabsList>
          <TabsTrigger value="control">Control</TabsTrigger>
          <TabsTrigger value="chat">Chat</TabsTrigger>
          <TabsTrigger value="monitor">Monitor</TabsTrigger>
        </TabsList>
        <span className="label ml-auto hidden shrink-0 sm:block">
          One surface — control, chat, monitor
        </span>
      </div>
      <TabsContent value="control" className="min-h-0 flex-1 overflow-y-auto">
        {control}
      </TabsContent>
      <TabsContent value="chat" className="min-h-0 flex-1">
        {chat}
      </TabsContent>
      <TabsContent value="monitor" className="min-h-0 flex-1 overflow-y-auto">
        {monitor}
      </TabsContent>
    </Tabs>
  );
}
