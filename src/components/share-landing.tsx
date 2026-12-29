import type { SharedClip, SharedPage } from "@/lib/relay/share-types";

function when(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function ClipLine({ clip }: { clip: SharedClip }) {
  return (
    <li className="border-b border-line py-3 text-sm">
      <p>{clip.name} · {clip.cameraId} · {clip.quality}p · {clip.status}</p>
      <p className="text-xs text-muted">{clip.pollingUnitId} · {when(clip.startedAt)} · {clip.lat.toFixed(5)}, {clip.lng.toFixed(5)}</p>
    </li>
  );
}

export function ShareLanding({ page }: { page: SharedPage | null }) {
  if (!page) {
    return (
      <main className="min-h-screen bg-bg px-6 py-16 text-fg">
        <p className="text-xs tracking-widest text-amber">ELECTION RELAY</p>
        <h1 className="mt-3 font-display text-4xl">This link is not live</h1>
        <p className="mt-4 max-w-xl text-sm text-muted">It does not match a shared video or list. Ask the person who sent it for a new link.</p>
      </main>
    );
  }
  const url = `${page.origin}${page.path}`;
  const text = `${page.title}. Election video on Election Relay.`;
  return (
    <main className="min-h-screen bg-bg px-6 py-16 text-fg">
      <p className="text-xs tracking-widest text-amber">ELECTION RELAY</p>
      <h1 className="mt-3 max-w-3xl font-display text-4xl">{page.title}</h1>
      <p className="mt-4 max-w-xl text-sm text-muted">{page.description}</p>
      <div className="mt-8 max-w-xl rounded-md border border-line bg-surface p-4">
        <h2 className="font-display text-2xl">Download the app to watch</h2>
        <p className="mt-2 text-sm text-muted">This page does not play the video. Install Election Relay, sign in, and open the polling unit. Watching spends the wallet. When the wallet is empty, playback stops.</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <a className="inline-flex h-11 items-center justify-center rounded-md bg-amber px-4 text-sm text-ink" href="/project-file.html?file=election-relay.zip">Download Android</a>
          <a className="inline-flex h-11 items-center justify-center rounded-md bg-surface px-4 text-sm" href="/project-file.html?file=election-relay-node.zip">Download the iOS project</a>
          <a className="inline-flex h-11 items-center justify-center rounded-md bg-surface px-4 text-sm" href="/">I already have an account</a>
        </div>
      </div>
      <div className="mt-8 flex flex-wrap gap-2">
        <a className="inline-flex h-11 items-center rounded-md bg-surface px-4 text-sm" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noopener">Share on X</a>
        <a className="inline-flex h-11 items-center rounded-md bg-surface px-4 text-sm" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener">WhatsApp</a>
        <a className="inline-flex h-11 items-center rounded-md bg-surface px-4 text-sm" href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`} target="_blank" rel="noopener">Facebook</a>
      </div>
      {page.lists.length > 0 ? page.lists.map((list) => (
        <section key={list.title} className="mt-8 max-w-xl">
          <h2 className="font-display text-2xl">{list.title}</h2>
          <ul>{list.clips.map((clip, index) => <ClipLine key={`${list.title}-${index}`} clip={clip} />)}</ul>
          {list.clips.length === 0 ? <p className="text-sm text-muted">No recordings in this list yet.</p> : null}
        </section>
      )) : (
        <ul className="mt-8 max-w-xl">{page.clips.map((clip, index) => <ClipLine key={index} clip={clip} />)}</ul>
      )}
    </main>
  );
}

export function shareHead(page: SharedPage | null) {
  const title = page?.title ?? "Election Relay";
  const description = page?.description ?? "Download the Election Relay app to watch election videos.";
  const image = page?.origin ? `${page.origin}/og.jpg` : "/og.jpg";
  const url = page ? `${page.origin}${page.path}` : "";
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:image", content: image },
      ...(url ? [{ property: "og:url", content: url }] : []),
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: image },
    ],
  };
}
