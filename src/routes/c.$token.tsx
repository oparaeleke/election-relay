import { createFileRoute } from "@tanstack/react-router";
import { ShareLanding, shareHead } from "@/components/share-landing";
import { loadSharedPage } from "@/lib/relay/share-page";

export const Route = createFileRoute("/c/$token")({
  loader: ({ params }) => loadSharedPage({ data: { kind: "collection", token: params.token } }),
  head: ({ loaderData }) => shareHead(loaderData ?? null),
  component: CollectionShare,
});

function CollectionShare() {
  const page = Route.useLoaderData();
  return <ShareLanding page={page} />;
}
