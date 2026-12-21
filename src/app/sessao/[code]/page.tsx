import { JoinSessionClient } from "@/components/session/JoinSessionClient";

interface SessionJoinPageProps {
  params: Promise<{ code: string }>;
}

export default async function SessionJoinPage({ params }: SessionJoinPageProps) {
  const { code } = await params;
  return <JoinSessionClient rawCode={code} />;
}
