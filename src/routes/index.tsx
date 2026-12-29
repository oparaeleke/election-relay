import { createFileRoute } from "@tanstack/react-router";
import { RelayConsole, SignedOutHome } from "@/components/relay-console";
import { whoAmI } from "@/lib/auth/whoami";
import { SignInGate } from "@/lib/auth/gates";

export const Route = createFileRoute("/")({
  loader: () => whoAmI(),
  component: Home,
});

function Home() {
  const session = Route.useLoaderData();
  if (!session.signedIn) return <SignedOutHome />;
  return (
    <SignInGate fallback={<SignedOutHome />}>
      <RelayConsole />
    </SignInGate>
  );
}
