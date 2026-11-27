import { Suspense } from "react";
import { CampaignRoomView } from "@/components/vtt/CampaignRoomView";

async function CampaignRoomBoundary({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CampaignRoomView campaignId={decodeURIComponent(id)} />;
}

export default function CampaignRoomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#070a12] font-mono text-xs text-slate-400">
          Carregando mesa tática...
        </div>
      }
    >
      <CampaignRoomBoundary params={params} />
    </Suspense>
  );
}
