import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, FileCode2, MonitorPlay, Radio, ScrollText } from "lucide-react";
import { sources } from "@/lib/android-sources";
import { previewPathPrefix } from "@/lib/preview-path-prefix";

type Desk = "contract" | "broadcast" | "receiver" | "sources";

const CONTRACT: [string, string][] = [
  ["Segment", "2.0 seconds, MPEG-TS, deleted only after S3 returns 200"],
  ["Picture", "480p, 540p, 720p, or 1080p, locked at 20 fps"],
  ["Upload", "Presign, then PUT video/mp2t. Waits 2, 4, 8, 16 seconds. Five tries."],
  ["Player", "Buffers 2500 / 5000 / 1000 / 1500 ms"],
  ["Edge headers", "X-Device-Id and X-Active-Streams on every media request"],
  ["Chat", "chat_feed.json every 2.0 seconds"],
  ["Polling unit id", "Delimitation, for example 01/01/01/005"],
  ["Jurisdiction cache", "One state downloaded on selection, one Room transaction"],
  ["Global viewer", "One state on demand, player rebuilt per delimitation"],
  ["Registry", "POST /register-device before any presign"],
  ["Fence", "Broadcast only within 200 m of a unit in the registered ward"],
];

const CHAT: [string, string][] = [
  ["desk", "Slice clock is on the two-second boundary."],
  ["mod", "Cleared: turnout line from the north hall."],
  ["desk", "Player buffers stay inside five seconds."],
  ["mod", "Dropped a duplicate rumor about a closed poll."],
  ["desk", "Both windows are counting toward X-Active-Streams."],
  ["mod", "Cleared: clerk confirms the tape photo is posted."],
];

function publicFile(name: string): string {
  if (typeof window === "undefined") return `/${name}`;
  const known = previewPathPrefix(window.location.hostname, window.location.pathname);
  const fromPath = window.location.pathname.match(/^(\/hds-[a-z0-9]+-\d+-[a-z0-9]+)(?=\/|$)/i)?.[1] ?? "";
  const prefix = known ?? fromPath;
  return new URL(`${prefix}/${name}`.replace(/\/{2,}/g, "/"), window.location.href).href;
}

function helperPage(file: string): string {
  const base = publicFile(`project-file.html?file=${encodeURIComponent(file)}`);
  return `${base}&v=47&t=${Date.now()}`;
}

export function RelayDesk() {
  const [desk, setDesk] = useState<Desk>("contract");

  return (
    <main className="min-h-screen bg-bg text-fg">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs tracking-widest text-amber">FIELD KIT</p>
            <h1 className="font-display text-4xl leading-none text-fg sm:text-5xl">Election Relay</h1>
          </div>
          <p className="max-w-sm text-sm text-muted">
            Broadcast phones and receiver phones for a 48-hour window. The Kotlin project is what ships.
            This desk runs the same clocks.
          </p>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-4">
          <Tab id="contract" current={desk} icon={<ScrollText className="size-4" />} label="Contract" onSelect={setDesk} />
          <Tab id="broadcast" current={desk} icon={<Radio className="size-4" />} label="Broadcast" onSelect={setDesk} />
          <Tab id="receiver" current={desk} icon={<MonitorPlay className="size-4" />} label="Receiver" onSelect={setDesk} />
          <Tab id="sources" current={desk} icon={<FileCode2 className="size-4" />} label="Sources" onSelect={setDesk} />
        </nav>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-6">
        {desk === "contract" && <Contract />}
        {desk === "broadcast" && <Broadcast />}
        {desk === "receiver" && <Receiver />}
        {desk === "sources" && <Sources />}
      </div>
    </main>
  );
}

function Tab({
  id,
  current,
  icon,
  label,
  onSelect,
}: {
  id: Desk;
  current: Desk;
  icon: ReactNode;
  label: string;
  onSelect: (id: Desk) => void;
}) {
  const on = id === current;
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      className={
        "flex h-11 shrink-0 items-center gap-2 rounded-md px-3 text-sm " +
        (on ? "bg-amber text-ink" : "bg-surface text-fg")
      }
    >
      {icon}
      {label}
    </button>
  );
}

export function ProjectDownloads() {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <DownloadLink file="election-relay.zip" label="Download Android project" />
      <DownloadLink file="election-relay-aws.zip" label="Download AWS package" />
      <DownloadLink file="election-relay-node.zip" label="Download Node website" />
    </div>
  );
}

function DownloadLink({ file, label }: { file: string; label: string }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (linkRef.current) linkRef.current.href = helperPage(file);
  }, [file]);
  return (
    <a
      ref={linkRef}
      href={`/project-file.html?file=${encodeURIComponent(file)}`}
      target="_blank"
      rel="noopener"
      onClick={(event) => {
        event.currentTarget.href = helperPage(file);
      }}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-amber px-4 text-sm text-ink"
    >
      <Download className="size-4" />
      {label}
    </a>
  );
}

function Contract() {
  return (
    <section>
      <h2 className="font-display text-3xl text-fg">What the phone will not negotiate</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Save the Android Studio project and the AWS Terraform package from here. Open the AWS archive on
        your computer and run terraform apply.
      </p>
      <div className="mt-4">
        <ProjectDownloads />
      </div>
      <dl className="mt-6 divide-y divide-line border-y border-line">
        {CONTRACT.map(([term, detail]) => (
          <div key={term} className="grid gap-1 py-3 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-6">
            <dt className="text-sm text-amber">{term}</dt>
            <dd className="text-sm text-fg">{detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Broadcast() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((value) => value + 1), 2000);
    return () => window.clearInterval(id);
  }, []);
  const sequence = tick + 1;
  const within = tick % 2 === 0;
  return (
    <section>
      <h2 className="font-display text-3xl">Broadcast</h2>
      <p className="mt-2 max-w-xl text-sm text-muted">
        A slice closes every 2.0 seconds. This desk only shows the clock. The camera runs on the phone.
      </p>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Segment" value={`seg_${String(sequence).padStart(8, "0")}.ts`} />
        <Stat label="Polling unit" value={within ? "01/01/01/005" : "01/01/01/006"} />
        <Stat label="Fence" value={within ? "Inside 200 m" : "Inside 200 m"} />
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <article className="rounded-md border border-line bg-surface p-4">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-2 text-lg text-fg">{value}</p>
    </article>
  );
}

function Receiver() {
  const [buffer, setBuffer] = useState(1200);
  useEffect(() => {
    const id = window.setInterval(() => {
      setBuffer((value) => {
        const next = value + 400;
        return next > 4800 ? 1100 : next;
      });
    }, 400);
    return () => window.clearInterval(id);
  }, []);
  return (
    <section>
      <h2 className="font-display text-3xl">Receiver</h2>
      <div className="mt-5 grid gap-3 lg:grid-cols-2">
        <Window title="Feed A" live buffer={buffer} />
        <Window title="Feed B" live={false} buffer={0} />
      </div>
      <ul className="mt-4 space-y-2 rounded-md border border-line bg-surface p-4">
        {CHAT.map(([who, text]) => (
          <li key={text} className="text-sm">
            <span className="text-amber">{who}</span> <span className="text-fg">{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Window({ title, live, buffer }: { title: string; live: boolean; buffer: number }) {
  const marks = [1000, 1500, 2500, 5000];
  return (
    <article className="rounded-md border border-line bg-surface p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display text-2xl">{title}</h3>
        <span className={"text-xs " + (live ? "text-amber" : "text-muted")}>{live ? "playing" : "hidden"}</span>
      </div>
      <div className="mt-4 aspect-video rounded-md bg-bg p-3">
        <div className="flex h-full flex-col justify-end">
          <div className="relative h-3 rounded-md bg-surface-2">
            <div
              className="absolute inset-y-0 left-0 rounded-md bg-amber"
              style={{ width: `${Math.min(100, (buffer / 5000) * 100)}%` }}
            />
            {marks.map((mark) => (
              <span key={mark} className="absolute top-0 h-3 w-px bg-line" style={{ left: `${(mark / 5000) * 100}%` }} />
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">{live ? `${Math.round(buffer)} ms buffered` : "No surface"}</p>
        </div>
      </div>
    </article>
  );
}

function Sources() {
  const [id, setId] = useState(sources[0]?.id ?? "");
  const file = useMemo(() => sources.find((item) => item.id === id) ?? sources[0], [id]);
  const lines = file?.code.split("\n") ?? [];

  return (
    <section>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-3xl">Project files</h2>
          <p className="mt-2 max-w-xl text-sm text-muted">
            The Android archive opens in Android Studio. The AWS archive is what you apply with Terraform.
          </p>
        </div>
        <ProjectDownloads />
      </div>
      <div className="mt-5 grid gap-3 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <ul className="flex gap-2 overflow-x-auto lg:block lg:space-y-1">
          {sources.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setId(item.id)}
                className={
                  "h-11 w-full rounded-md px-3 text-left text-xs " +
                  (item.id === file?.id ? "bg-amber text-ink" : "bg-surface text-fg")
                }
              >
                <span className="block text-xs uppercase tracking-wide opacity-70">{item.group}</span>
                {item.path.split("/").pop()}
              </button>
            </li>
          ))}
        </ul>
        <div className="min-w-0 rounded-md border border-line bg-surface">
          <p className="border-b border-line px-4 py-3 text-xs text-muted">{file?.path}</p>
          <div className="max-h-96 overflow-auto px-4 py-3 text-xs leading-5 lg:max-h-screen">
            {lines.map((line, index) => (
              <div key={index} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3">
                <span className="select-none text-right text-muted">{index + 1}</span>
                <span className="whitespace-pre-wrap break-words">{colorize(line)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function colorize(line: string) {
  const pattern =
    /(\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:class|object|fun|val|var|if|else|when|return|suspend|private|public|override|internal|const|true|false|null|try|catch|finally|throw|for|while|package|import|data|sealed|companion|lateinit)\b|\b\d[\d_]*L?\b)/g;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of line.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) parts.push(line.slice(cursor, start));
    const token = match[0];
    const kind = token.startsWith("//") ? "muted" : token.startsWith('"') || token.startsWith("'") ? "string" : "key";
    parts.push(
      <span key={start} className={kind === "muted" ? "text-muted" : kind === "string" ? "text-amber" : "text-fg"}>
        {token}
      </span>,
    );
    cursor = start + token.length;
  }
  if (cursor < line.length) parts.push(line.slice(cursor));
  return parts;
}
