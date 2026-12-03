'use client';
import ChatPanel from '@/components/ChatPanel';

/** The project's Ask AI tab: the chat panel with no lesson attached. (Questions asked under a lesson use the same panel.) */
export default function AskAI(props: { projectId: string; userId: string; region: string; persona: string; onGoToMaterials?: () => void }) {
  return <ChatPanel {...props} />;
}
