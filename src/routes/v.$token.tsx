import { createFileRoute } from "@tanstack/react-router";
import { ShareLanding, shareHead } from "@/components/share-landing";
import { loadSharedPage } from "@/lib/relay/share-page";

export const Route = createFileRoute("/v/$token")({
  loader: ({ params }) => loadSharedPage({ data: { kind: "video", token: params.token } }),
  head: ({ loaderData }) => shareHead(loaderData ?? null),
  component: VideoShare,
});

function VideoShare() {
  const page = Route.useLoaderData();
  return <ShareLanding page={page} />;
}
