import { createFileRoute } from "@tanstack/react-router";
import { ShareLanding, shareHead } from "@/components/share-landing";
import { loadSharedPage } from "@/lib/relay/share-page";

export const Route = createFileRoute("/l/$token")({
  loader: ({ params }) => loadSharedPage({ data: { kind: "list", token: params.token } }),
  head: ({ loaderData }) => shareHead(loaderData ?? null),
  component: ListShare,
});

function ListShare() {
  const page = Route.useLoaderData();
  return <ShareLanding page={page} />;
}
