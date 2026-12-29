import { useEffect, useRef, useState } from "react";
import { AccountEntry } from "@/components/account-entry";
import { UserButton } from "@/lib/auth/gates";
import { ProjectDownloads, RelayDesk } from "@/components/relay-desk";
import { PARTIES } from "@/lib/relay/parties";
import { PLANS, ZONES, isResellerPlan, planById, stateOfUnit, zoneOfState } from "@/lib/relay/plans";
import { NIGERIAN_BANKS } from "@/lib/relay/banks";
import { qualityFromFrame, type PictureQuality } from "@/lib/relay/picture";
import { shareCollection, shareList, shareVideo } from "@/lib/relay/share";
import {
  beginPayment,
  cashOut,
  contractTrail,
  dashboardCounts,
  deliveryHistory,
  extendHold,
  inviteStaff,
  joinGroup,
  listDisputes,
  listBanks,
  listGroupMessages,
  listJobs,
  listMembers,
  loadDesk,
  postGroupMessage,
  rateContract,
  resolveDispute,
  createCollection,
  queryVideos,
  quoteHold,
  quoteMembership,
  locatePlace,
  lockSponsorship,
  refundUnclaimed,
  resolveAccount,
  saveClip,
  saveElection,
  saveGps,
  saveLocks,
  saveNotify,
  saveProfile,
  saveRates,
  issueResellerCode,
  myResellerCodes,
  resellerBoard,
  saveResellerRule,
  setResellerCode,
  setResellerShare,
  suspendFailingCodes,
  scanPlace,
  setVisibility,
  settleOpen,
  subscribeSponsorship,
  checkUserGroupName,
  createUserGroup,
  joinUserGroup,
  listGroupBroadcasts,
  listGroupNotes,
  openGroupVideo,
  postGroupNote,
  postGroupText,
  reclaimGroupPurse,
  watchGroupBroadcast,
  startSession,
  stopSession,
  suggestUserGroups,
  tickSession,
} from "@/lib/relay/payments";

type Desk = Awaited<ReturnType<typeof loadDesk>>;
type Tab = "account" | "broadcast" | "receive" | "jobs" | "sponsor" | "map" | "archive" | "elections" | "dashboard" | "members" | "control" | "kit";
type Run = (task: () => Promise<unknown>) => Promise<void>;

const inputClass = "h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg";
const primaryClass = "h-11 rounded-md bg-amber px-4 text-sm text-ink";
const quietClass = "h-11 rounded-md bg-surface px-4 text-sm text-fg";

function offerName(mode: string) {
  if (mode === "bond" || mode === "locked") return "Bond Contract";
  if (mode === "credit") return "Free Upload Credit";
  if (mode === "ginger" || mode === "open") return "Ginger your Swagger";
  return mode;
}

function isBond(mode: string) {
  return mode === "bond" || mode === "locked";
}

function naira(kobo: number) {
  return `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;
}

function koboFromNaira(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return Math.round(amount * 100);
}

function isoFromLocal(value: string) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) throw new Error("Enter both the start and the end.");
  return date.toISOString();
}

function duration(seconds: number | null) {
  if (seconds === null) return "not metered";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes} min ${String(rest).padStart(2, "0")} sec`;
}

function stamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function keepUploadOnDevice(video: {
  id: number;
  polling_unit_id: string;
  camera_id: string;
  quality: string;
  lat: number;
  lng: number;
  started_at: string;
  ended_at: string | null;
  status: string;
}) {
  const previous = JSON.parse(localStorage.getItem("relay-device-archive") || "[]") as unknown[];
  previous.unshift({ kind: "upload-archive", ...video });
  localStorage.setItem("relay-device-archive", JSON.stringify(previous.slice(0, 100)));
}

export function SignedOutHome() {
  return (
    <main className="min-h-screen bg-bg px-5 py-16 text-fg">
      <div className="mx-auto max-w-lg">
        <p className="text-xs tracking-widest text-amber">ELECTION RELAY</p>
        <h1 className="mt-3 font-display text-5xl leading-tight">Pay before the camera opens</h1>
        <p className="mt-4 text-sm text-muted">
          Onboarding is ₦2,000. Upload and viewing are then charged per minute. Staff can change both rates, and the share the platform keeps. A camera cannot go on air, and a receiver cannot watch, until that fee is paid.
        </p>
        <ul className="mt-6 space-y-2 text-sm text-muted">
          <li>Grab a video job if your ward has money waiting.</li>
          <li>Send somebody to a polling unit, locked to one person or shared.</li>
          <li>Leave yourself off the map, or on it, from Account.</li>
        </ul>
        <div className="mt-8">
          <ProjectDownloads />
        </div>
        <AccountEntry />
      </div>
    </main>
  );
}

export function RelayConsole() {
  const [tab, setTab] = useState<Tab>("account");
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState("");

  async function refresh() {
    setDesk(await loadDesk());
  }

  useEffect(() => {
    refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The desk did not load."));
  }, []);

  async function run(task: () => Promise<unknown>) {
    setError("");
    try {
      await task();
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That did not go through.");
    }
  }

  if (!desk) {
    return (
      <main className="min-h-screen bg-bg px-6 py-10 text-fg">
        <p className="text-xs tracking-widest text-amber">ELECTION RELAY</p>
        <h1 className="mt-3 font-display text-4xl">Election Relay</h1>
        <div className="mt-6">
          <ProjectDownloads />
        </div>
        <p className="mt-6 text-sm text-muted">{error || "Opening the desk…"}</p>
      </main>
    );
  }

  const staff = desk.privileges.length > 0;
  const tabs: [Tab, string][] = [
    ["account", "Account"],
    ["broadcast", "Broadcast"],
    ["receive", "Receive"],
    ["jobs", "Grab a job"],
    ["sponsor", "Send somebody"],
    ["map", "Map"],
    ["archive", "Archive"],
    ["elections", "Elections"],
    ...(staff ? [["dashboard", "Dashboard"] as [Tab, string], ["members", "Members"] as [Tab, string], ["control", "Control"] as [Tab, string]] : []),
    ["kit", "Field kit"],
  ];

  return (
    <main className="min-h-screen bg-bg text-fg">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-end justify-between gap-4 px-4 py-5">
          <div>
            <p className="text-xs tracking-widest text-amber">DESK · DASHBOARD AND MEMBERS</p>
            <h1 className="font-display text-4xl leading-none">Election Relay</h1>
          </div>
          <UserButton />
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-4">
          <ProjectDownloads />
        </div>
        <nav className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-4">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={"h-11 shrink-0 rounded-md px-3 text-sm " + (tab === id ? "bg-amber text-ink" : "bg-surface text-fg")}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-6">
        {error ? <p className="mb-4 text-sm text-fault">{error}</p> : null}
        {!desk.paystack ? (
          <p className="mb-4 max-w-2xl text-sm text-muted">
            Paystack is not configured yet. Charges stay closed until PAYSTACK_SECRET_KEY is set on the server. The webhook address is /api/paystack.
          </p>
        ) : null}
        {tab === "account" ? <Account desk={desk} run={run} /> : null}
        {tab === "broadcast" ? <Record desk={desk} kind="upload" run={run} /> : null}
        {tab === "receive" ? <Receive desk={desk} run={run} /> : null}
        {tab === "jobs" ? <Jobs desk={desk} run={run} /> : null}
        {tab === "sponsor" ? <Sponsor desk={desk} run={run} /> : null}
        {tab === "map" ? <MapPanel desk={desk} /> : null}
        {tab === "archive" ? <Archive desk={desk} run={run} /> : null}
        {tab === "elections" ? <Elections desk={desk} /> : null}
        {tab === "dashboard" && staff ? <Dashboard run={run} /> : null}
        {tab === "members" && staff ? <Members run={run} /> : null}
        {tab === "control" && staff ? <Control desk={desk} run={run} /> : null}
        {tab === "kit" ? <RelayDesk /> : null}
      </div>
    </main>
  );
}

function PlaceDrill({ value, onChange, onPath }: { value: string; onChange: (unit: string, ward: string) => void; onPath?: (path: string) => void }) {
  const parts = value.split("/");
  const [states, setStates] = useState<{ code: string; name: string }[]>([]);
  const [lgas, setLgas] = useState<{ code: string; name: string; state: string }[]>([]);
  const [wards, setWards] = useState<{ code: string; name: string; state: string; lga: string }[]>([]);
  const [units, setUnits] = useState<Record<string, [string, string][]>>({});
  const [state, setState] = useState(parts.length >= 1 ? parts[0] : "");
  const [lga, setLga] = useState(parts.length >= 2 ? parts[1] : "");
  const [ward, setWard] = useState(parts.length >= 3 ? parts[2] : "");
  const [pu, setPu] = useState(parts.length >= 4 ? parts[3] : "");
  const [missing, setMissing] = useState("");

  useEffect(() => {
    const next = value.split("/").filter(Boolean);
    if (next.length < 1) return;
    setState(next[0] ?? "");
    setLga(next[1] ?? "");
    setWard(next[2] ?? "");
    setPu(next[3] ?? "");
  }, [value]);

  useEffect(() => {
    void Promise.all([
      fetch("/jurisdictions/states.json").then((response) => response.json()),
      fetch("/jurisdictions/lgas.json").then((response) => response.json()),
      fetch("/jurisdictions/wards.json").then((response) => response.json()),
    ]).then(([nextStates, nextLgas, nextWards]) => {
      setStates(nextStates);
      setLgas(nextLgas);
      setWards(nextWards);
    }).catch(() => setMissing("The place list could not be loaded."));
  }, []);

  useEffect(() => {
    if (!state) {
      setUnits({});
      return;
    }
    void fetch(`/jurisdictions/pu/${state}.json`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((rows) => setUnits(rows))
      .catch(() => setUnits({}));
  }, [state]);

  const wardKey = state && lga && ward ? `${state}/${lga}/${ward}` : "";
  const pollingUnits = wardKey ? units[wardKey] ?? [] : [];

  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-xs text-muted">
        Country
        <select className={inputClass} value="NG" onChange={() => undefined}>
          <option value="NG">Nigeria</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs text-muted">
        State
        <select className={inputClass} value={state} onChange={(event) => { const next = event.target.value; setState(next); setLga(""); setWard(""); setPu(""); onChange("", ""); onPath?.(next); }}>
          <option value="">Select a state</option>
          {states.map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-muted">
        LGA
        <select className={inputClass} value={lga} disabled={!state} onChange={(event) => { const next = event.target.value; setLga(next); setWard(""); setPu(""); onChange("", ""); onPath?.(next ? `${state}/${next}` : state); }}>
          <option value="">Select an LGA</option>
          {lgas.filter((row) => row.state === state).map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-muted">
        Ward
        <select className={inputClass} value={ward} disabled={!lga} onChange={(event) => { const next = event.target.value; setWard(next); setPu(""); onChange("", ""); onPath?.(next ? `${state}/${lga}/${next}` : `${state}/${lga}`); }}>
          <option value="">Select a ward</option>
          {wards.filter((row) => row.state === state && row.lga === lga).map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-muted">
        Polling unit
        <select
          className={inputClass}
          value={pu}
          disabled={!ward}
          onChange={(event) => {
            const next = event.target.value;
            setPu(next);
            const path = next ? `${state}/${lga}/${ward}/${next}` : `${state}/${lga}/${ward}`;
            onChange(next ? path : "", next ? `${state}/${lga}/${ward}` : "");
            onPath?.(path);
          }}
        >
          <option value="">Select a polling unit</option>
          {pollingUnits.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      {missing ? <p className="text-sm text-fault">{missing}</p> : null}
    </div>
  );
}

function ThisLocation({ onFound, onError }: { onFound: (unit: string) => void; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={quietClass}
      disabled={busy}
      onClick={() => {
        if (!navigator.geolocation) {
          onError("This browser has no location service.");
          return;
        }
        setBusy(true);
        navigator.geolocation.getCurrentPosition(
          (position) => {
            void locatePlace({ data: { lat: position.coords.latitude, lng: position.coords.longitude } })
              .then((place) => {
                const parts = place.unit.split("/").filter(Boolean);
                if (place.unit) onFound(place.unit);
                onError(parts.length === 4 ? "" : place.note);
              })
              .catch((reason: unknown) => onError(reason instanceof Error ? reason.message : "This location could not be filled."))
              .finally(() => setBusy(false));
          },
          () => {
            setBusy(false);
            onError("Location permission is required.");
          },
        );
      }}
    >
      {busy ? "Finding this location…" : "This Location"}
    </button>
  );
}

function CashOut({ run, payouts }: { run: Run; payouts: Desk["payouts"] }) {
  const [banks, setBanks] = useState(NIGERIAN_BANKS);
  const [bank, setBank] = useState("");
  const [account, setAccount] = useState("");
  const [holder, setHolder] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    listBanks().then((rows) => {
      if (rows.length > 0) setBanks(rows);
    }).catch(() => undefined);
  }, []);

  return (
    <form
      className="mt-6 grid gap-3 rounded-md border border-line p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const result = await cashOut({ data: { amountKobo: koboFromNaira(amount), bankCode: bank, accountNumber: account } });
          setHolder(result.accountName);
          setNote(`Paystack is paying ${holder || result.accountName}. Status: ${result.status}.`);
        });
      }}
    >
      <h3 className="font-display text-2xl">Cash out to a bank</h3>
      <p className="text-sm text-muted">Paystack sends the amount from this wallet to the account you name. The smallest transfer is ₦100. If Paystack refuses the transfer, the wallet is put back.</p>
      <label className="grid gap-1 text-xs text-muted">
        Bank
        <select value={bank} onChange={(event) => setBank(event.target.value)} className={inputClass} required>
          <option value="">Select a bank</option>
          {banks.map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
        </select>
      </label>
      <Field label="Account number" value={account} onChange={setAccount} />
      <button
        type="button"
        className={quietClass}
        onClick={() => void run(async () => {
          const found = await resolveAccount({ data: { bankCode: bank, accountNumber: account } });
          setHolder(found.accountName);
          setNote(`Paystack found ${found.accountName}.`);
        })}
      >
        Find this account
      </button>
      {holder ? <p className="text-sm">Account name: {holder}</p> : null}
      <Field label="Amount to cash out, in naira" value={amount} onChange={setAmount} />
      <button type="submit" className={primaryClass}>Pay me with Paystack</button>
      {note ? <p className="text-sm text-muted">{note}</p> : null}
      <ul className="space-y-1 text-xs text-muted">
        {payouts.map((row) => (
          <li key={row.id}>{naira(row.amount_kobo)} · {row.account_name} · {row.account_number} · {row.status}</li>
        ))}
      </ul>
    </form>
  );
}

function Account({ desk, run }: { desk: Desk; run: Run }) {
  const member = desk.member;
  const [name, setName] = useState(member?.display_name ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [ward, setWard] = useState(member?.ward_id ?? "");
  const [unit, setUnit] = useState(member?.polling_unit_id ?? "");
  const [area, setArea] = useState<"city" | "remote">(member?.area_kind === "remote" ? "remote" : "city");
  const [declareParty, setDeclareParty] = useState(member?.party_code ? "yes" : "no");
  const [party, setParty] = useState(member?.party_code ?? "");
  const [agent, setAgent] = useState(member?.party_agent ? "yes" : "no");
  const [topup, setTopup] = useState("5000");

  return (
    <section className="grid gap-8 lg:grid-cols-2">
      <div>
        <h2 className="font-display text-3xl">Registration</h2>
        <p className="mt-2 text-sm text-muted">Everyone can broadcast and receive. Pick the polling unit from the list. That unit decides which jobs you see, and where a sponsorship notice is sent.</p>
        {member ? (
          <div className="mt-4 rounded-md border border-line bg-surface p-4">
            <p className="font-display text-4xl">{naira(desk.grabKobo)}</p>
            <p className="mt-2 text-sm text-muted">
              is open at {member.polling_unit_id || "your polling unit"}. {desk.subscribers} subscribers are registered there.
              {desk.wardGrabKobo > 0 ? ` Another ${naira(desk.wardGrabKobo)} is open at other units in your ward.` : ""}
            </p>
          </div>
        ) : null}
        <form
          className="mt-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => saveProfile({
              data: {
                displayName: name,
                email,
                wardId: ward,
                pollingUnitId: unit,
                areaKind: area,
                partyCode: declareParty === "yes" ? party : "",
                partyAgent: declareParty === "yes" && agent === "yes",
              },
            }));
          }}
        >
          <Field label="Name" value={name} onChange={setName} />
          <label className="grid gap-1 text-xs text-muted">
            Email
            <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} autoComplete="email" />
          </label>
          <PlaceDrill value={unit} onChange={(nextUnit, nextWard) => { setUnit(nextUnit); setWard(nextWard); }} />
          <label className="grid gap-1 text-xs text-muted">
            Where notices should find you
            <select value={area} onChange={(event) => setArea(event.target.value as "city" | "remote")} className={inputClass}>
              <option value="city">Big city</option>
              <option value="remote">Remote area</option>
            </select>
          </label>
          <fieldset className="grid gap-2">
            <legend className="text-xs text-muted">Do you want to Indicate your Party Affiliation?</legend>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="party" checked={declareParty === "yes"} onChange={() => setDeclareParty("yes")} /> Yes</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="party" checked={declareParty === "no"} onChange={() => { setDeclareParty("no"); setParty(""); setAgent("no"); }} /> No</label>
          </fieldset>
          {declareParty === "yes" ? (
            <>
              <label className="grid gap-1 text-xs text-muted">
                Party
                <select value={party} onChange={(event) => setParty(event.target.value)} className={inputClass} required>
                  <option value="">Select a party</option>
                  {PARTIES.map(([code, label]) => <option key={code} value={code}>{label} ({code})</option>)}
                </select>
              </label>
              <fieldset className="grid gap-2">
                <legend className="text-xs text-muted">Are you a party Agent on ground?</legend>
                <label className="flex items-center gap-2 text-sm"><input type="radio" name="agent" checked={agent === "yes"} onChange={() => setAgent("yes")} /> Yes</label>
                <label className="flex items-center gap-2 text-sm"><input type="radio" name="agent" checked={agent === "no"} onChange={() => setAgent("no")} /> No</label>
              </fieldset>
            </>
          ) : null}
          <button type="submit" className={quietClass}>Save registration</button>
        </form>
      </div>
      <div>
        <h2 className="font-display text-3xl">Wallet</h2>
        <p className="mt-2 text-sm text-muted">
          Every account has its own wallet. Balance {naira(member?.wallet_kobo ?? 0)}. Upload and viewing spend it per second and stop when it reaches zero.
        </p>
        <ul className="mt-3 space-y-1 text-sm text-muted">
          <li>480p upload: {duration(desk.quotes.upload480.seconds)} at {naira(desk.quotes.upload480.rateKobo)} / min</li>
          <li>540p upload: {duration(desk.quotes.upload540.seconds)} at {naira(desk.quotes.upload540.rateKobo)} / min</li>
          <li>720p upload: {duration(desk.quotes.upload720.seconds)} at {naira(desk.quotes.upload720.rateKobo)} / min</li>
          <li>1080p upload: {duration(desk.quotes.upload1080.seconds)} at {naira(desk.quotes.upload1080.rateKobo)} / min</li>
          <li>480p viewing: {duration(desk.quotes.view480.seconds)} at {naira(desk.quotes.view480.rateKobo)} / min</li>
          <li>540p viewing: {duration(desk.quotes.view540.seconds)} at {naira(desk.quotes.view540.rateKobo)} / min</li>
          <li>720p viewing: {duration(desk.quotes.view720.seconds)} at {naira(desk.quotes.view720.rateKobo)} / min</li>
          <li>1080p viewing: {duration(desk.quotes.view1080.seconds)} at {naira(desk.quotes.view1080.rateKobo)} / min</li>
        </ul>
        <div className="mt-4 grid gap-3">
          <Field label="Add to wallet (naira)" value={topup} onChange={setTopup} />
          <button type="button" className={primaryClass} onClick={() => void run(() => startPay({ purpose: "wallet", amountKobo: koboFromNaira(topup) }))}>
            Pay into this wallet
          </button>
          <CashOut run={run} payouts={desk.payouts} />
          {member?.onboarded ? (
            <button type="button" className={quietClass} onClick={() => void run(() => setVisibility({ data: { visible: !member.visible } }))}>
              Map visibility {member.visible ? "on — people can see you" : "off — you are hidden"}
            </button>
          ) : null}
          <Membership desk={desk} run={run} />
          <ResellerDesk desk={desk} run={run} />
        </div>
        <h3 className="mt-8 font-display text-2xl">Notices</h3>
        <ul className="mt-3 space-y-2 text-sm text-muted">
          {desk.notes.length === 0 ? <li>No sponsorship notice yet.</li> : desk.notes.map((note) => <li key={note.id}>{note.body}</li>)}
        </ul>
      </div>
      <UserGroups desk={desk} run={run} />
    </section>
  );
}

function Membership({ desk, run }: { desk: Desk; run: Run }) {
  const member = desk.member;
  const homeZone = zoneOfState(stateOfUnit(member?.polling_unit_id || ""));
  const [plan, setPlan] = useState<(typeof PLANS)[number]["id"]>("basic");
  const [extraZone, setExtraZone] = useState(ZONES.find((zone) => zone.id !== homeZone?.id)?.id ?? "south-west");
  const chosen = planById(plan);
  const until = member?.membership_until ? new Date(member.membership_until) : null;
  const current = until && until.getTime() > Date.now() ? planById(member?.plan || "") : null;
  const [code, setCode] = useState("");
  const [priced, setPriced] = useState<{ payKobo: number; discount: number; code: string } | null>(null);
  const zones = plan === "zones" && homeZone ? [homeZone.id, extraZone].filter((id, index, all) => all.indexOf(id) === index).join(",") : "";
  const payKobo = priced && priced.code ? priced.payKobo : (chosen ? chosen.naira * 100 : 0);
  return (
    <div className="grid gap-3 rounded-md border border-line p-4">
      <h3 className="font-display text-2xl">2-year membership</h3>
      <p className="text-sm text-muted">
        Onboarding is a membership for two years. Paying again replaces the level and adds two years to whatever time is left.
        {current ? ` Current level: ${current.name}, until ${until?.toLocaleDateString()}.` : " No membership is current."}
        {member?.plan === "extra" && current ? " Priority support is included." : ""}
        {member?.plan === "presidential" && current ? " Highest priority support is included." : ""}
      </p>
      <label className="grid gap-1 text-xs text-muted">
        Level
        <select value={plan} onChange={(event) => { setPlan(event.target.value as (typeof PLANS)[number]["id"]); setPriced(null); }} className={inputClass}>
          {PLANS.map((row) => <option key={row.id} value={row.id}>{row.name} · ₦{row.naira.toLocaleString("en-NG")} · {row.coverage}</option>)}
        </select>
      </label>
      {plan === "zones" ? (
        <label className="grid gap-1 text-xs text-muted">
          Second geo-zone. Your own zone, {homeZone?.name ?? "not set"}, is already included.
          <select value={extraZone} onChange={(event) => setExtraZone(event.target.value as (typeof ZONES)[number]["id"])} className={inputClass}>
            {ZONES.filter((zone) => zone.id !== homeZone?.id).map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
          </select>
        </label>
      ) : null}
      <label className="grid gap-1 text-xs text-muted">
        Discount code, optional. A live reseller code takes 25% off.
        <input value={code} onChange={(event) => { setCode(event.target.value.toUpperCase()); setPriced(null); }} className={inputClass} placeholder="CODE" autoComplete="off" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={quietClass} onClick={() => void run(async () => {
          const row = await quoteMembership({ data: { plan, code } });
          setPriced({ payKobo: row.payKobo, discount: row.discount, code: row.code });
        })}>Check code</button>
        <button
          type="button"
          className={primaryClass}
          onClick={() => void run(() => startPay({ purpose: "onboard", plan, ...(zones ? { zones } : {}), ...(code.trim() ? { code: code.trim() } : {}) }))}
        >
          Pay {naira(payKobo)} for {chosen?.name}{priced?.discount ? ` · ${priced.discount}% off` : ""}
        </button>
      </div>
    </div>
  );
}

function ResellerDesk({ desk, run }: { desk: Desk; run: Run }) {
  const member = desk.member;
  const until = member?.membership_until ? new Date(member.membership_until).getTime() : 0;
  const eligible = Boolean(member && isResellerPlan(member.plan) && until > Date.now());
  const [code, setCode] = useState("");
  const [buyer, setBuyer] = useState("25");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof myResellerCodes>>>([]);
  const share = Math.min(25, Math.max(0, Math.round(Number(buyer) || 0)));
  const load = () => myResellerCodes().then(setRows).catch(() => setRows([]));
  useEffect(() => {
    if (eligible) void load();
  }, [eligible]);
  if (!eligible) return null;
  return (
    <div className="grid gap-3 rounded-md border border-line p-4">
      <h3 className="font-display text-2xl">Reseller desk</h3>
      <p className="max-w-2xl text-sm text-muted">
        The platform sets aside 25% of the membership price. You choose how much of that 25 the person who uses the code keeps. The rest is credited to your wallet when they pay. At 10, they pay 10% less and you receive 15%. At 25 they keep the whole discount. At 0 they pay the full price and you receive 25%. You cannot use your own code. Five active codes is the limit.
      </p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await issueResellerCode({ data: { code, buyerPercent: share } });
          setCode("");
          await load();
        });
      }}>
        <label className="grid gap-1 text-xs text-muted">
          New code
          <input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} className={inputClass} placeholder="LAGOS25" required minLength={4} maxLength={12} />
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Buyer keeps, 0–25
          <input value={buyer} onChange={(event) => setBuyer(event.target.value)} className={inputClass} inputMode="numeric" />
        </label>
        <button type="submit" className={primaryClass}>Issue code</button>
      </form>
      <p className="text-sm text-muted">This code: the buyer pays {share}% less. Your wallet is credited {25 - share}% of the list price.</p>
      <p className="text-sm">
        {rows.reduce((sum, row) => sum + Number(row.people), 0)} people have subscribed with your codes.
        {" "}{naira(rows.reduce((sum, row) => sum + Number(row.earned_kobo), 0))} has been credited to your wallet.
      </p>
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((row) => <ResellerCodeRow key={row.id} row={row} run={run} onDone={load} />)}
        {rows.length === 0 ? <li className="py-3 text-sm text-muted">No code yet.</li> : null}
      </ul>
    </div>
  );
}

function ResellerCodeRow({ row, run, onDone }: { row: Awaited<ReturnType<typeof myResellerCodes>>[number]; run: Run; onDone: () => Promise<void> }) {
  const [buyer, setBuyer] = useState(String(row.buyer_percent ?? 25));
  const share = Math.min(25, Math.max(0, Math.round(Number(buyer) || 0)));
  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
      <div>
        <p className="font-display tracking-wide">{row.code}</p>
        <p className="text-xs text-muted">
          {Number(row.people)} {Number(row.people) === 1 ? "person has" : "people have"} subscribed · {naira(Number(row.earned_kobo))} credited · {row.status} · buyer {row.buyer_percent}% · you {25 - Number(row.buyer_percent)}%
        </p>
      </div>
      {row.status === "active" ? (
        <form className="flex items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            await setResellerShare({ data: { id: row.id, buyerPercent: share } });
            await onDone();
          });
        }}>
          <label className="grid gap-1 text-xs text-muted">
            Buyer keeps
            <input value={buyer} onChange={(event) => setBuyer(event.target.value)} className={inputClass} inputMode="numeric" />
          </label>
          <button type="submit" className={quietClass}>Save</button>
        </form>
      ) : null}
    </li>
  );
}

function UserGroups({ desk, run }: { desk: Desk; run: Run }) {
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [joinName, setJoinName] = useState("");
  const [joinSecret, setJoinSecret] = useState("");
  const [clash, setClash] = useState("");
  useEffect(() => {
    const query = name.trim();
    if (query.length < 2) {
      setClash("");
      return;
    }
    let cancel = false;
    const timer = window.setTimeout(() => {
      void checkUserGroupName({ data: { name: query } })
        .then((row) => {
          if (!cancel) setClash(row.taken ? "That name is already in use. Change the name." : "");
        })
        .catch(() => {
          if (!cancel) setClash("");
        });
    }, 250);
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [name]);
  return (
    <div className="lg:col-span-2 grid gap-6 border-t border-line pt-8 lg:grid-cols-2">
      <div>
        <h2 className="font-display text-3xl">User groups</h2>
        <p className="mt-2 text-sm text-muted">A group has a name and a secret word. Creating one takes ₦3,000 from the wallet. Joining one you were told about takes ₦500, and only if the secret word matches. The creator is already a member. Each name can be used once. Capital letters, spaces, and punctuation do not make a second group.</p>
        <form className="mt-4 grid gap-3" onSubmit={(event) => {
          event.preventDefault();
          if (clash) return;
          void run(async () => {
            const row = await checkUserGroupName({ data: { name } });
            if (row.taken) throw new Error("That name is already in use. Change the name.");
            await createUserGroup({ data: { name, secret } });
            setName("");
            setSecret("");
          });
        }}>
          <Field label="New group name" value={name} onChange={setName} />
          {clash ? <p className="text-sm text-fault" role="alert">{clash}</p> : null}
          <Field label="Secret word" value={secret} onChange={setSecret} />
          <button type="submit" className={primaryClass} disabled={Boolean(clash)}>Create for ₦3,000</button>
        </form>
      </div>
      <div>
        <h3 className="font-display text-2xl">Join a group</h3>
        <form className="mt-4 grid gap-3" onSubmit={(event) => {
          event.preventDefault();
          void run(() => joinUserGroup({ data: { name: joinName, secret: joinSecret } }));
        }}>
          <Field label="Group name" value={joinName} onChange={setJoinName} />
          <Field label="Secret word" value={joinSecret} onChange={setJoinSecret} />
          <button type="submit" className={quietClass}>Join for ₦500</button>
        </form>
        <ul className="mt-4 space-y-1 text-sm text-muted">
          {desk.userGroups.length === 0 ? <li>You are not in a user group yet.</li> : desk.userGroups.map((group) => (
            <li key={group.id}>{group.name}{group.owner ? " · you created this" : ""}</li>
          ))}
        </ul>
      </div>
      <GroupBroadcasts desk={desk} run={run} />
      <GroupBoard desk={desk} run={run} />
    </div>
  );
}

function GroupBroadcasts({ desk, run }: { desk: Desk; run: Run }) {
  const owned = desk.userGroups.filter((group) => group.owner);
  const [groupId, setGroupId] = useState(owned[0] ? String(owned[0].id) : "");
  const [body, setBody] = useState("");
  const [purse, setPurse] = useState("500");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listGroupBroadcasts>>>([]);
  const [recording, setRecording] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewRef = useRef<HTMLVideoElement | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);

  function load() {
    return listGroupBroadcasts().then(setRows);
  }

  useEffect(() => {
    void load().catch(() => undefined);
  }, []);

  async function stopAndSend() {
    const rec = recRef.current;
    if (!rec) return;
    setRecording(false);
    const blob = await new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunksRef.current, { type: rec.mimeType || "video/webm" }));
      if (rec.state !== "inactive") rec.stop();
      else resolve(new Blob(chunksRef.current, { type: rec.mimeType || "video/webm" }));
    });
    const width = previewRef.current?.videoWidth || 0;
    const height = previewRef.current?.videoHeight || 0;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    recRef.current = null;
    const seconds = Math.max(1, Math.round((Date.now() - startedRef.current) / 1000));
    const opened = await openGroupVideo({ data: { groupId: Number(groupId), budgetKobo: koboFromNaira(purse) } });
    const response = await fetch(`/api/group-media?id=${opened.id}&seconds=${seconds}&width=${width}&height=${height}`, {
      method: "POST",
      headers: { "content-type": blob.type || "video/webm" },
      body: blob,
    });
    if (!response.ok) {
      await reclaimGroupPurse({ data: { broadcastId: opened.id } }).catch(() => undefined);
      throw new Error(await response.text());
    }
  }

  return (
    <div className="lg:col-span-2 grid gap-4 border-t border-line pt-8">
      <h2 className="font-display text-3xl">Group broadcast</h2>
      <p className="text-sm text-muted">Only the creator sends. One text is ₦50. One video is stored once: you pay the upload from the picture that was actually sent, and you fund a purse. Members watch free until that purse is spent. Unspent purse comes back if you close it. The video is not copied once per member.</p>
      {owned.length === 0 ? <p className="text-sm text-muted">Create a group before you can broadcast.</p> : (
        <div className="grid gap-3">
          <label className="grid gap-1 text-xs text-muted">
            Your group
            <select value={groupId} onChange={(event) => setGroupId(event.target.value)} className={inputClass}>
              {owned.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          <Field label="Text to the group" value={body} onChange={setBody} />
          <button type="button" className={primaryClass} onClick={() => void run(async () => {
            await postGroupText({ data: { groupId: Number(groupId), body } });
            setBody("");
            await load();
          })}>Send text for ₦50</button>
          <Field label="Video purse in naira (minimum 100)" value={purse} onChange={setPurse} />
          <video ref={previewRef} className={recording ? "max-h-48 w-full bg-black" : "hidden"} muted playsInline autoPlay />
          {!recording ? (
            <button type="button" className={quietClass} onClick={() => void run(async () => {
              const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: true });
              streamRef.current = stream;
              if (previewRef.current) previewRef.current.srcObject = stream;
              const mime = ["video/webm;codecs=vp9,opus", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
              const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
              chunksRef.current = [];
              rec.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
              startedRef.current = Date.now();
              recRef.current = rec;
              rec.start();
              setRecording(true);
            })}>Record a video for this group</button>
          ) : (
            <button type="button" className={primaryClass} onClick={() => void run(async () => {
              await stopAndSend();
              await load();
            })}>Stop and send. Purse {purse} naira</button>
          )}
        </div>
      )}
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((row) => (
          <li key={row.id} className="grid gap-2 py-3">
            <p className="text-sm">{row.name} · {row.kind === "text" ? "Text" : `Video ${row.quality || "pending"}`} · {stamp(row.created_at)}</p>
            {row.kind === "text" ? <p className="text-sm text-muted">{row.body}</p> : (
              <p className="text-xs text-muted">Purse left {naira(Math.max(0, row.budget_kobo - row.spent_kobo))} of {naira(row.budget_kobo)} · {row.seconds}s · {row.status}</p>
            )}
            {row.kind === "video" && row.status === "open" ? (
              <video
                controls
                className="max-h-64 w-full bg-black"
                src={`/api/group-media?id=${row.id}`}
                onTimeUpdate={(event) => {
                  const player = event.currentTarget;
                  const at = player.currentTime;
                  const seen = Number(player.dataset.seen || "0");
                  if (at - seen < 10) return;
                  const delta = Math.min(60, Math.max(1, Math.round(at - seen)));
                  player.dataset.seen = String(at);
                  void watchGroupBroadcast({ data: { broadcastId: row.id, seconds: delta } }).catch(() => {
                    player.pause();
                  });
                }}
              />
            ) : null}
            {row.mine && row.kind === "video" && row.status !== "refunded" ? (
              <button type="button" className={quietClass} onClick={() => void run(async () => {
                await reclaimGroupPurse({ data: { broadcastId: row.id } });
                await load();
              })}>Return the unspent purse</button>
            ) : null}
          </li>
        ))}
        {rows.length === 0 ? <li className="py-3 text-sm text-muted">No group message yet.</li> : null}
      </ul>
    </div>
  );
}

function GroupBoard({ desk, run }: { desk: Desk; run: Run }) {
  const [groupId, setGroupId] = useState(desk.userGroups[0] ? String(desk.userGroups[0].id) : "");
  const [body, setBody] = useState("");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listGroupNotes>>>([]);

  function load() {
    return listGroupNotes().then(setRows);
  }

  useEffect(() => {
    void load().catch(() => undefined);
  }, []);

  return (
    <div className="lg:col-span-2 grid gap-4 border-t border-line pt-8">
      <h2 className="font-display text-3xl">Group text board</h2>
      <p className="text-sm text-muted">Any member can write here. Text only. No video. A post is ₦5. That is not an AWS bill. One sentence is a fraction of a kobo to store. The ₦5 stops a member flooding the board. It does not notify the whole group. A creator broadcast still costs ₦50 because that one does.</p>
      {desk.userGroups.length === 0 ? <p className="text-sm text-muted">Join a group before you can write.</p> : (
        <div className="grid gap-3">
          <label className="grid gap-1 text-xs text-muted">
            Group
            <select value={groupId} onChange={(event) => setGroupId(event.target.value)} className={inputClass}>
              {desk.userGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          <Field label="Text only" value={body} onChange={setBody} />
          <button type="button" className={primaryClass} onClick={() => void run(async () => {
            await postGroupNote({ data: { groupId: Number(groupId), body } });
            setBody("");
            await load();
          })}>Post text for ₦5</button>
        </div>
      )}
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((row) => (
          <li key={row.id} className="py-3">
            <p className="text-sm">{row.name} · {row.display_name} · {stamp(row.created_at)}</p>
            <p className="text-sm text-muted">{row.body}</p>
          </li>
        ))}
        {rows.length === 0 ? <li className="py-3 text-sm text-muted">No text on the board yet.</li> : null}
      </ul>
    </div>
  );
}

function Record({ desk, kind, run }: { desk: Desk; kind: "upload" | "view"; run: Run }) {
  const [unit, setUnit] = useState(desk.member?.polling_unit_id ?? "");
  const [quality, setQuality] = useState<PictureQuality>("480");
  const [source, setSource] = useState("rear");
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const frameRef = useRef(frame);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const [meter, setMeter] = useState<Awaited<ReturnType<typeof tickSession>> | null>(null);
  const [stopped, setStopped] = useState("");
  const quote = desk.quotes[`${kind}${quality}`];
  const running = desk.session?.kind === kind ? desk.session : null;
  frameRef.current = frame;

  useEffect(() => {
    if (!running) return;
    let cancel = false;
    const id = window.setInterval(() => {
      tickSession({
        data: kind === "upload" && frameRef.current.width >= 16
          ? { frameWidth: frameRef.current.width, frameHeight: frameRef.current.height }
          : {},
      })
        .then((row) => {
          if (cancel) return;
          setMeter(row);
          if (row.quality === "480" || row.quality === "540" || row.quality === "720" || row.quality === "1080") {
            setQuality(row.quality);
          }
          if (row.stop) {
            window.clearInterval(id);
            finishCapture();
            if (row.archivedOnDevice) keepUploadOnDevice(row.archivedOnDevice);
            setStopped(row.exhausted && row.kind === "upload"
              ? "Upload stopped. The uploader’s wallet is empty. The recording stays archived on this device."
              : row.exhausted
                ? "Stopped. The wallet is empty."
                : "Stopped.");
            void run(async () => undefined);
          }
        })
        .catch((reason: unknown) => {
          if (!cancel) setStopped(reason instanceof Error ? reason.message : "The meter stopped.");
        });
    }, 4000);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [running?.id]);

  function finishCapture() {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }

  function beginCapture(videoId: number, stream: MediaStream) {
    if (typeof MediaRecorder === "undefined") return;
    finishCapture();
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
      if (blob.size < 1) return;
      void fetch(`/api/recording?id=${videoId}`, {
        method: "POST",
        headers: { "content-type": blob.type },
        body: blob,
      });
    };
    recorder.start(1000);
    recorderRef.current = recorder;
  }

  function locate(next: (coords: { lat: number; lng: number }) => Promise<unknown>) {
    if (!navigator.geolocation) {
      void run(async () => {
        throw new Error("This browser has no location service.");
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => void run(() => next({ lat: position.coords.latitude, lng: position.coords.longitude })),
      () => void run(async () => {
        throw new Error("Location permission is required. Coordinates are stored when a session starts and when it stops.");
      }),
    );
  }

  const lat = meter?.lat ?? running?.lat;
  const lng = meter?.lng ?? running?.lng;
  const title = kind === "upload" ? "Broadcast" : "Receive";

  return (
    <section className="max-w-xl">
      <h2 className="font-display text-3xl">{title}</h2>
      <p className="mt-2 text-sm text-muted">
        {kind === "upload"
          ? `The camera is sending ${frame.width && frame.height ? `${frame.width}×${frame.height}` : "no picture yet"}. That is charged as ${quality}p at ${naira(quote.rateKobo)} per minute. Choosing a lower quality in a list does not change the price.`
          : `${quality}p costs ${naira(quote.rateKobo)} per minute. That is the AWS cost of ${naira(quote.awsKobo)} multiplied by ${quote.multiplier}. This wallet can keep going for ${duration(quote.seconds)}. It stops the moment the balance is used up.`}
      </p>
      {stopped ? <p className="mt-3 text-sm text-fault">{stopped}</p> : null}
      {running ? (
        <p className="mt-3 text-sm text-amber">
          Running at {running.polling_unit_id}. About {duration(meter?.remainingSeconds ?? quote.seconds)} left. Charged {naira(meter?.chargedKobo ?? running.billed_kobo)}.
        </p>
      ) : null}
      {kind === "upload" ? (
        <CameraStage
          lat={typeof lat === "number" ? lat : undefined}
          lng={typeof lng === "number" ? lng : undefined}
          onSource={setSource}
          onStream={(stream) => {
            streamRef.current = stream;
          }}
          onFrame={(next) => {
            setFrame(next);
            const tier = qualityFromFrame(next.width, next.height);
            if (tier) setQuality(tier);
          }}
        />
      ) : typeof lat === "number" && typeof lng === "number" ? <Stamp lat={lat} lng={lng} at={new Date().toISOString()} /> : null}
      <div className="mt-4 grid gap-3">
        {kind === "upload" ? (
          <>
            <ThisLocation onFound={setUnit} onError={setStopped} />
            <PlaceDrill value={unit} onChange={(nextUnit) => setUnit(nextUnit)} />
          </>
        ) : (
          <PlaceDrill value={unit} onChange={(nextUnit) => setUnit(nextUnit)} />
        )}
        {kind === "upload" ? (
          <p className="text-sm text-muted">Charged quality is {quality}p, taken from the camera picture.</p>
        ) : (
          <label className="grid gap-1 text-xs text-muted">
            Quality
            <select value={quality} onChange={(event) => setQuality(event.target.value as PictureQuality)} className={inputClass}>
              <option value="480">480p</option>
              <option value="540">540p</option>
              <option value="720">720p</option>
              <option value="1080">1080p</option>
            </select>
          </label>
        )}
        <button
          type="button"
          className={primaryClass}
          onClick={() => {
            if (kind === "upload" && !unit) {
              setStopped("Choose a polling unit from the list.");
              return;
            }
            if (kind === "upload" && !qualityFromFrame(frame.width, frame.height)) {
              setStopped("Open the camera first. The charge follows the picture it is sending.");
              return;
            }
            locate(async (coords) => {
              const started = await startSession({
                data: {
                  kind,
                  quality,
                  pollingUnitId: unit,
                  cameraId: kind === "upload" ? source : undefined,
                  ...(kind === "upload" ? { frameWidth: frame.width, frameHeight: frame.height } : {}),
                  ...coords,
                },
              });
              if (kind === "upload" && started.videoId && streamRef.current) beginCapture(started.videoId, streamRef.current);
            });
          }}
        >
          Start
        </button>
        <button type="button" className={quietClass} onClick={() => locate((coords) => {
          finishCapture();
          return stopSession({ data: coords });
        })}>
          Stop
        </button>
      </div>
    </section>
  );
}

function Receive({ desk, run }: { desk: Desk; run: Run }) {
  const [unit, setUnit] = useState(desk.member?.polling_unit_id ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [quality, setQuality] = useState<"" | PictureQuality>("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof queryVideos>>>([]);
  const [watching, setWatching] = useState<(Awaited<ReturnType<typeof queryVideos>>)[number] | null>(null);
  const [meter, setMeter] = useState<Awaited<ReturnType<typeof tickSession>> | null>(null);
  const [stopped, setStopped] = useState("");
  const running = desk.session?.kind === "view" ? desk.session : null;
  const billedQuality: PictureQuality = watching && (watching.quality === "540" || watching.quality === "720" || watching.quality === "1080")
    ? watching.quality
    : "480";
  const quote = desk.quotes[`view${watching ? billedQuality : "480"}`];

  useEffect(() => {
    if (!/^(?:[0-9A-Za-z]{1,12}\/){3}[0-9A-Za-z]{1,12}$/.test(unit)) {
      setFound([]);
      return;
    }
    let cancel = false;
    queryVideos({
      data: {
        pollingUnitId: unit,
        ...(from ? { startsAt: isoFromLocal(from) } : {}),
        ...(to ? { endsAt: isoFromLocal(to) } : {}),
        ...(quality ? { quality } : {}),
      },
    }).then((rows) => {
      if (!cancel) setFound(rows);
    }).catch((reason: unknown) => {
      if (!cancel) setStopped(reason instanceof Error ? reason.message : "The recordings could not be loaded.");
    });
    return () => {
      cancel = true;
    };
  }, [unit, from, to, quality]);

  useEffect(() => {
    if (!running) return;
    let cancel = false;
    const id = window.setInterval(() => {
      tickSession({ data: {} })
        .then((row) => {
          if (cancel) return;
          setMeter(row);
          if (row.stop) {
            window.clearInterval(id);
            setStopped(row.exhausted ? "Stopped. The wallet is empty." : "Stopped.");
            setWatching(null);
            void run(async () => undefined);
          }
        })
        .catch((reason: unknown) => {
          if (!cancel) setStopped(reason instanceof Error ? reason.message : "The meter stopped.");
        });
    }, 4000);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [running?.id]);

  function watch(video: (typeof found)[number]) {
    const tier: PictureQuality = video.quality === "540" || video.quality === "720" || video.quality === "1080" ? video.quality : "480";
    setStopped("");
    setWatching(video);
    void run(() => startSession({
      data: {
        kind: "view",
        quality: tier,
        pollingUnitId: unit,
        lat: video.lat,
        lng: video.lng,
        videoId: video.id,
      },
    }));
  }

  return (
    <section className="max-w-xl">
      <h2 className="font-display text-3xl">Receive</h2>
      <p className="mt-2 text-sm text-amber">Build 3. Polling unit is five dropdowns, not a text box.</p>
      <p className="mt-2 text-sm text-muted">
        Country, state, LGA, ward, then polling unit. This Location fills them. From and To narrow the time. Click an upload to watch it.
      </p>
      {stopped ? <p className="mt-3 text-sm text-fault">{stopped}</p> : null}
      {watching && running ? (
        <p className="mt-3 text-sm text-amber">
          Viewing {watching.quality}p at {unit}. About {duration(meter?.remainingSeconds ?? quote?.seconds ?? null)} left. Charged {naira(meter?.chargedKobo ?? running.billed_kobo)}.
        </p>
      ) : null}
      <div className="mt-4 grid gap-3">
        <ThisLocation
          onFound={(next) => { setUnit(next); setWatching(null); }}
          onError={setStopped}
        />
        <PlaceDrill value={unit} onChange={(nextUnit) => { setUnit(nextUnit); setWatching(null); }} />
        <div className="grid gap-3 sm:grid-cols-2">
          <When label="From datetime" value={from} onChange={setFrom} />
          <When label="To datetime" value={to} onChange={setTo} />
        </div>
        <label className="grid gap-1 text-xs text-muted">
          Video quality
          <select value={quality} onChange={(event) => setQuality(event.target.value as "" | PictureQuality)} className={inputClass}>
            <option value="">Every quality</option>
            <option value="480">480p</option>
            <option value="540">540p</option>
            <option value="720">720p</option>
            <option value="1080">1080p</option>
          </select>
        </label>
      </div>
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {found.map((video) => (
          <li key={video.id}>
            <button type="button" className="grid w-full gap-1 py-3 text-left" onClick={() => watch(video)}>
              <span className="text-sm">{video.display_name || "Camera"} · {video.camera_id} · {video.quality}p</span>
              <span className="text-xs text-muted">{stamp(video.started_at)} → {video.ended_at ? stamp(video.ended_at) : "still open"}</span>
            </button>
          </li>
        ))}
        {unit && found.length === 0 ? <li className="py-3 text-sm text-muted">No uploads at this polling unit for that filter.</li> : null}
        {!unit ? <li className="py-3 text-sm text-muted">Select a polling unit to see its uploads.</li> : null}
      </ul>
      {watching ? (
        <div className="mt-4">
          <p className="text-sm text-amber">
            Viewing {watching.quality}p at {unit}. {naira(quote.rateKobo)} per minute.
            {running ? ` About ${duration(meter?.remainingSeconds ?? quote.seconds)} left. Charged ${naira(meter?.chargedKobo ?? running.billed_kobo)}.` : ""}
          </p>
          <div className="relative mt-3 overflow-hidden rounded-md border border-line bg-black">
            <video
              key={watching.id}
              src={`/api/recording?id=${watching.id}`}
              className="h-64 w-full"
              controls
              autoPlay
              playsInline
              onError={() => setStopped("This upload has no saved picture yet. Stop the broadcast so the site can store it.")}
            />
            <p className="pointer-events-none absolute left-3 top-3 text-xs text-amber">{watching.lat.toFixed(5)}, {watching.lng.toFixed(5)}</p>
            <p className="pointer-events-none absolute bottom-3 left-3 text-xs text-white">{stamp(watching.started_at)}</p>
          </div>
          <button
            type="button"
            className={`${quietClass} mt-3`}
            onClick={() => {
              setWatching(null);
              void run(() => stopSession({ data: { lat: watching.lat, lng: watching.lng } }));
            }}
          >
            Stop
          </button>
        </div>
      ) : null}
    </section>
  );
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

async function constraintsFor(source: string): Promise<MediaStreamConstraints> {
  const probe = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  stopStream(probe);
  const videos = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
  const front = videos.find((device) => /front|user|face/i.test(device.label));
  const rear = videos.find((device) => /back|rear|environment/i.test(device.label));
  const extras = videos.filter((device) => device !== front && device !== rear && device.deviceId);
  if (source === "front") {
    return front?.deviceId
      ? { video: { deviceId: { exact: front.deviceId } }, audio: true }
      : { video: { facingMode: { ideal: "user" } }, audio: true };
  }
  if (source === "rear") {
    return rear?.deviceId
      ? { video: { deviceId: { exact: rear.deviceId } }, audio: true }
      : { video: { facingMode: { ideal: "environment" } }, audio: true };
  }
  if (source === "body") {
    const body = extras[0];
    if (!body?.deviceId) throw new Error("No body camera is plugged in. Connect it by USB, then try again.");
    return { video: { deviceId: { exact: body.deviceId } }, audio: true };
  }
  const drone = extras[1];
  if (!drone?.deviceId) throw new Error("No drone camera is plugged in. Connect it by USB, or paste its video address.");
  return { video: { deviceId: { exact: drone.deviceId } }, audio: false };
}

function CameraStage({
  lat,
  lng,
  onSource,
  onStream,
  onFrame,
}: {
  lat?: number;
  lng?: number;
  onSource: (source: string) => void;
  onStream: (stream: MediaStream | null) => void;
  onFrame: (frame: { width: number; height: number }) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [source, setSource] = useState("rear");
  const [note, setNote] = useState("Choose a camera. The picture stays on this page.");
  const [droneUrl, setDroneUrl] = useState("");
  const [clock, setClock] = useState(() => new Date().toISOString());

  function publishSize() {
    const video = videoRef.current;
    if (!video) return;
    const settings = streamRef.current?.getVideoTracks()[0]?.getSettings();
    const width = Math.max(video.videoWidth || 0, settings?.width || 0);
    const height = Math.max(video.videoHeight || 0, settings?.height || 0);
    if (width >= 16 && height >= 16) onFrame({ width, height });
  }

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toISOString());
      publishSize();
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => () => stopStream(streamRef.current), []);

  async function open(next: string, url = droneUrl) {
    setSource(next);
    onSource(next);
    stopStream(streamRef.current);
    streamRef.current = null;
    onStream(null);
    const video = videoRef.current;
    if (!video) return;
    if (next === "drone" && url.trim()) {
      video.srcObject = null;
      video.src = url.trim();
      try {
        await video.play();
        setNote("Playing the drone address.");
        publishSize();
        const captured = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
        if (captured) onStream(captured);
      } catch {
        setNote("The drone address did not play. Use an https video the browser can open.");
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setNote("This browser cannot open a camera.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(await constraintsFor(next));
      streamRef.current = stream;
      onStream(stream);
      video.srcObject = stream;
      video.removeAttribute("src");
      await video.play();
      publishSize();
      setNote(stream.getVideoTracks()[0]?.label || next);
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "The camera did not open.");
    }
  }

  return (
    <div className="mt-4">
      <div className="relative h-64 overflow-hidden rounded-md border border-line bg-black">
        <video
          ref={videoRef}
          className="h-full w-full object-cover"
          playsInline
          muted
          autoPlay
          onLoadedMetadata={publishSize}
          onResize={publishSize}
        />
        <p className="absolute left-3 top-3 text-xs text-amber">
          {typeof lat === "number" && typeof lng === "number" ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : "Location stamp starts with the session"}
        </p>
        <p className="absolute bottom-3 left-3 text-xs text-white">{clock}</p>
      </div>
      <p className="mt-2 text-xs text-muted">{note}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {(["rear", "front", "body", "drone"] as const).map((id) => (
          <button
            key={id}
            type="button"
            className={source === id ? primaryClass : quietClass}
            onClick={() => void open(id)}
          >
            {id === "rear" ? "Rear" : id === "front" ? "Front" : id === "body" ? "Body camera" : "Drone"}
          </button>
        ))}
      </div>
      {source === "body" ? (
        <p className="mt-2 text-xs text-muted">The body camera is the first USB camera that is not the computer’s front or rear camera.</p>
      ) : null}
      {source === "drone" ? (
        <div className="mt-3 grid gap-2">
          <p className="text-xs text-muted">The drone is the second USB camera. If it is not plugged in, paste an https video address instead.</p>
          <Field label="Drone video address" value={droneUrl} onChange={setDroneUrl} />
          <button type="button" className={quietClass} onClick={() => void open("drone", droneUrl)}>Open drone address</button>
        </div>
      ) : null}
    </div>
  );
}

function Stamp({ lat, lng, at }: { lat: number; lng: number; at: string }) {
  return (
    <div className="relative mt-4 h-48 overflow-hidden rounded-md border border-line bg-surface">
      <p className="absolute left-3 top-3 text-xs text-amber">{lat.toFixed(5)}, {lng.toFixed(5)}</p>
      <p className="absolute bottom-3 left-3 text-xs text-fg">{at}</p>
    </div>
  );
}

function Jobs({ desk, run }: { desk: Desk; run: Run }) {
  const [unit, setUnit] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [mode, setMode] = useState<"" | "bond" | "credit" | "ginger">("");
  const [jobs, setJobs] = useState(desk.jobs);
  const [chosenId, setChosenId] = useState<number | null>(null);

  function refresh(nextUnit = unit, nextFrom = from, nextTo = to, nextMode = mode) {
    return listJobs({
      data: {
        ...(nextUnit ? { pollingUnitId: nextUnit } : {}),
        ...(nextFrom ? { startsAt: isoFromLocal(nextFrom) } : {}),
        ...(nextTo ? { endsAt: isoFromLocal(nextTo) } : {}),
        mode: nextMode,
      },
    }).then(setJobs);
  }

  const chosen = jobs.find((job) => job.id === chosenId && isBond(job.mode)) ?? null;
  const bondOffers = jobs.filter((job) => isBond(job.mode) && job.status === "open");

  return (
    <section className="grid gap-10 lg:grid-cols-2">
      <div>
        <h2 className="font-display text-3xl">Grab a video job</h2>
        <p className="mt-2 text-sm text-muted">
          A bond is only between two people. One pays to offer a Bond Contract. The other posts the bond by paying the deposit on that same sponsorship. After delivery, the sponsor says OK and the system credits the person who did the work. If nobody has offered a Bond Contract, there is no bond to post.
        </p>
        {!desk.member?.onboarded ? <p className="mt-3 text-sm text-fault">Onboarding has to be paid before a bond or a subscription.</p> : null}
        <form
          className="mt-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => refresh());
          }}
        >
          <PlaceDrill value={unit} onChange={(nextUnit) => setUnit(nextUnit)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <When label="From" value={from} onChange={setFrom} />
            <When label="To" value={to} onChange={setTo} />
          </div>
          <label className="grid gap-1 text-xs text-muted">
            Locking option
            <select value={mode} onChange={(event) => setMode(event.target.value as "" | "bond" | "credit" | "ginger")} className={inputClass}>
              <option value="">Every sponsorship</option>
              <option value="bond">Bond Contract</option>
              <option value="credit">Free Upload Credit</option>
              <option value="ginger">Ginger your Swagger</option>
            </select>
          </label>
          <button type="submit" className={quietClass}>Show sponsorships</button>
        </form>
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {jobs.map((job) => {
            const mine = Boolean(desk.member?.ward_id) && job.ward_id === desk.member?.ward_id;
            const subscribed = job.subscribed === true || (job.subscribed as unknown) === "t" || (job.subscribed as unknown) === "true";
            return (
              <li key={job.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <p className="text-sm">Sponsorship #{job.id} · {job.polling_unit_id} · {offerName(job.mode)} · {naira(job.amount_kobo)}</p>
                  <p className="text-xs text-muted">
                    {stamp(job.starts_at)} → {stamp(job.ends_at)}
                    {isBond(job.mode) ? ` · deposit ${naira(job.lock_kobo)}` : ""}
                    {job.mode === "credit" ? ` · credit left ${naira(job.credit_left_kobo)}` : ""}
                    {job.status === "locked" ? " · already locked" : ""}
                    {job.group_name ? ` · Reserved for ${job.group_name}` : " · Public"}
                  </p>
                </div>
                {isBond(job.mode) && job.status === "open" && mine ? (
                  <button type="button" className={chosenId === job.id ? quietClass : primaryClass} onClick={() => setChosenId(job.id)}>
                    Post a bond
                  </button>
                ) : null}
                {!isBond(job.mode) && job.status === "open" && mine ? (
                  <button
                    type="button"
                    className={subscribed ? quietClass : primaryClass}
                    disabled={subscribed}
                    onClick={() => void run(() => subscribeSponsorship({ data: { sponsorshipId: job.id } }).then(() => refresh()))}
                  >
                    {subscribed ? "Subscribed" : "Subscribe"}
                  </button>
                ) : null}
                {!mine ? <span className="text-xs text-muted">Outside your ward</span> : null}
              </li>
            );
          })}
          {jobs.length === 0 ? <li className="py-3 text-sm text-muted">No sponsorship matches that filter.</li> : null}
        </ul>
      </div>
      <div>
        <h2 className="font-display text-3xl">Post a bond</h2>
        {chosen && chosen.status === "open" ? (
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => lockSponsorship({ data: { sponsorshipId: chosen.id } }).then(() => refresh()));
            }}
          >
            <p className="text-sm text-muted">This bond locks sponsorship #{chosen.id}. The deposit comes out of your wallet. Nobody else can take this contract.</p>
            <label className="grid gap-1 text-xs text-muted">
              Sponsorship
              <input readOnly value={String(chosen.id)} className={inputClass} />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Polling unit
              <input readOnly value={chosen.polling_unit_id} className={inputClass} />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Deposit from your wallet
              <input readOnly value={naira(chosen.lock_kobo)} className={inputClass} />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Window
              <input readOnly value={`${stamp(chosen.starts_at)} → ${stamp(chosen.ends_at)}`} className={inputClass} />
            </label>
            <button type="submit" className={primaryClass}>Pay the deposit and lock this bond</button>
          </form>
        ) : (
          <p className="mt-2 text-sm text-muted">
            {bondOffers.length === 0
              ? "There is no bond to post. A bond exists only when someone has already paid for a Bond Contract."
              : "Choose Post a bond on a Bond Contract. The form locks that sponsorship, and no other."}
          </p>
        )}
      </div>
    </section>
  );
}

function Sponsor({ desk, run }: { desk: Desk; run: Run }) {
  const [unit, setUnit] = useState(desk.member?.polling_unit_id ?? "");
  const [amount, setAmount] = useState("100000");
  const [mode, setMode] = useState<"bond" | "credit" | "ginger">("bond");
  const [lockNaira, setLockNaira] = useState("30000");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [audience, setAudience] = useState<"public" | "group">("public");
  const [groupQuery, setGroupQuery] = useState("");
  const [groupHits, setGroupHits] = useState<{ id: number; name: string }[]>([]);
  const [pickedGroup, setPickedGroup] = useState<{ id: number; name: string } | null>(null);
  const [title, setTitle] = useState("North window");
  const [pool, setPool] = useState("20000");
  const [credit, setCredit] = useState("2000");
  const [lookup, setLookup] = useState(desk.member?.polling_unit_id ?? "");
  const [place, setPlace] = useState<Awaited<ReturnType<typeof scanPlace>> | null>(null);
  const [trail, setTrail] = useState<Awaited<ReturnType<typeof contractTrail>> | null>(null);

  return (
    <section className="grid gap-10">
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-3xl">Send somebody</h2>
          <p className="mt-2 text-sm text-amber">The first field is Sponsorship type. Amount is second. Country comes after that.</p>
          <p className="mt-2 text-sm text-muted">
            Pay to put money on one polling unit for a window. Sponsor someone to record what is going on at the Polling area at a particular period.
          </p>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (audience === "group" && !pickedGroup) {
                void run(async () => {
                  throw new Error("Select a user group from the six names.");
                });
                return;
              }
              void run(() => startPay({
                purpose: "sponsor",
                amountKobo: koboFromNaira(amount),
                pollingUnitId: unit,
                mode,
                lockKobo: mode === "bond" ? koboFromNaira(lockNaira) : 0,
                startsAt: isoFromLocal(start),
                endsAt: isoFromLocal(end),
                ...(audience === "group" && pickedGroup ? { groupId: pickedGroup.id } : {}),
              }));
            }}
          >
            <label className="grid gap-1 text-xs text-muted">
              Sponsorship type
              <select value={mode} onChange={(event) => setMode(event.target.value as "bond" | "credit" | "ginger")} className={inputClass}>
                <option value="bond">Bond Contract</option>
                <option value="credit">Free Upload Credit</option>
                <option value="ginger">Ginger your Swagger</option>
              </select>
            </label>
            <div className="grid gap-2 text-sm text-muted">
              <p><span className="text-fg">Bond Contract.</span> One person in that ward deposits the amount you set, and the bond is locked to them alone. After the window you sign it off. They get their deposit back and your sponsorship, minus the platform’s {desk.settings.platform_percent}%. If nobody locks it, you can take the money back after that charge.</p>
              <p><span className="text-fg">Free Upload Credit.</span> This amount is not refundable. It becomes a special wallet for that polling unit and time. Anyone there who subscribes spends it while uploading. When it runs out, the upload switches to their own wallet. People registered at that unit are notified.</p>
              <p><span className="text-fg">Ginger your Swagger.</span> This is shared by everyone who uploaded in the window. If nobody uploaded, you take the money back after the platform’s {desk.settings.platform_percent}%.</p>
            </div>
            <label className="grid gap-1 text-xs text-muted">
              Who can take this
              <select value={audience} onChange={(event) => {
                const next = event.target.value === "group" ? "group" : "public";
                setAudience(next);
                if (next === "public") {
                  setPickedGroup(null);
                  setGroupQuery("");
                  setGroupHits([]);
                }
              }} className={inputClass}>
                <option value="public">Public</option>
                <option value="group">User Group</option>
              </select>
            </label>
            {audience === "group" ? (
              <div className="grid gap-1">
                <Field label="User group" value={groupQuery} onChange={(value) => {
                  setGroupQuery(value);
                  setPickedGroup(null);
                  const query = value.trim();
                  if (query.length < 1) {
                    setGroupHits([]);
                    return;
                  }
                  void suggestUserGroups({ data: { query } }).then(setGroupHits).catch(() => setGroupHits([]));
                }} />
                <ul className="overflow-hidden rounded-md border border-line">
                  {groupHits.map((group) => (
                    <li key={group.id}>
                      <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-surface" onClick={() => {
                        setPickedGroup(group);
                        setGroupQuery(group.name);
                        setGroupHits([]);
                      }}>{group.name}</button>
                    </li>
                  ))}
                  {groupQuery.trim().length > 0 && groupHits.length === 0 && !pickedGroup ? <li className="px-3 py-2 text-sm text-muted">No group is close to that.</li> : null}
                </ul>
                <p className="text-xs text-muted">{pickedGroup ? `Selected ${pickedGroup.name}. Only its members can take this.` : "The six closest names stay listed until you select one."}</p>
              </div>
            ) : null}
            <p className="text-sm text-muted">Public is open to anyone registered in that ward. User Group is only for members of the group you select.</p>
            <Field label="Amount in naira" value={amount} onChange={setAmount} />
            <PlaceDrill value={unit} onChange={(nextUnit) => setUnit(nextUnit)} />
            {mode === "bond" ? <Field label="Deposit the subscriber must lock, in naira" value={lockNaira} onChange={setLockNaira} /> : null}
            <When label="From" value={start} onChange={setStart} />
            <When label="Until" value={end} onChange={setEnd} />
            <button type="submit" className={primaryClass}>Pay sponsorship with Paystack</button>
          </form>
        </div>
        <div>
          <h2 className="font-display text-3xl">Where nobody is covering</h2>
          <p className="mt-2 text-sm text-muted">Scan a unit even if it has no subscribers and no sponsor. The list below is every unit that already has one or the other.</p>
          <form
            className="mt-4 flex flex-col gap-3 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                setPlace(await scanPlace({ data: { pollingUnitId: lookup } }));
              });
            }}
          >
            <Field label="Look up a polling unit" value={lookup} onChange={setLookup} />
            <button type="submit" className={"sm:mt-5 " + quietClass}>Scan</button>
          </form>
          {place ? (
            <div className="mt-3 text-sm">
              <p>{place.pollingUnitId}: {place.subscribers} subscribers, {place.openKobo ? naira(place.openKobo) + " open" : "no sponsor"}.</p>
              {place.bonds.map((bond) => (
                <p key={bond.id} className="text-muted">{bond.display_name || "Broadcaster"} bond {naira(bond.amount_kobo)} · {stamp(bond.starts_at)}</p>
              ))}
            </div>
          ) : null}
          <ul className="mt-4 max-h-80 divide-y divide-line overflow-y-auto border-y border-line text-sm">
            {desk.scan.map((row) => (
              <li key={row.polling_unit_id} className="flex items-baseline justify-between gap-3 py-2">
                <span>{row.polling_unit_id}</span>
                <span className="text-muted">{row.subscribers} subscribers · {row.openKobo ? naira(row.openKobo) : "no sponsor"}</span>
              </li>
            ))}
            {desk.scan.length === 0 ? <li className="py-2 text-muted">No subscriber and no open sponsor yet. Look a unit up directly.</li> : null}
          </ul>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-3xl">Camera group</h2>
          <p className="mt-2 text-sm text-muted">Pay for the right to gather cameras at one unit, then offer each joiner a credit and direct them in the group chat.</p>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => startPay({
                purpose: "group",
                amountKobo: koboFromNaira(pool),
                pollingUnitId: unit,
                title,
                creditKobo: koboFromNaira(credit),
              }));
            }}
          >
            <Field label="Title" value={title} onChange={setTitle} />
            <Field label="Pool in naira" value={pool} onChange={setPool} />
            <Field label="Credit for each camera, in naira" value={credit} onChange={setCredit} />
            <button type="submit" className={primaryClass}>Pay and create the group</button>
          </form>
          <ul className="mt-4 space-y-4">
            {desk.groups.map((group) => (
              <li key={group.id} className="rounded-md border border-line p-3">
                <p className="text-sm">{group.title}</p>
                <p className="text-xs text-muted">{group.polling_unit_id} · credit {naira(group.credit_kobo)} · pool left {naira(group.pool_kobo)}</p>
                <button type="button" className={"mt-3 " + quietClass} onClick={() => void run(() => joinGroup({ data: { groupId: group.id } }))}>
                  Join and take the credit
                </button>
                <GroupChat groupId={group.id} />
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="font-display text-3xl">Rate a delivery</h2>
          <p className="mt-2 text-sm text-muted">Sign off after the window. 1 means do not pay: the bond stays disputed until staff decide. 2 to 10 returns the subscriber’s deposit and pays them the sponsorship, after the platform percent.</p>
          <ul className="mt-4 space-y-4">
            {desk.contracts.length === 0 ? <li className="text-sm text-muted">You have not sponsored a unit yet.</li> : null}
            {desk.contracts.map((contract) => (
              <ContractCard key={contract.id} contract={contract} run={run} onTrail={setTrail} />
            ))}
          </ul>
          {trail ? (
            <ul className="mt-4 space-y-1 text-xs text-muted">
              {trail.points.length === 0 ? <li>No coordinates were stored for this contract.</li> : null}
              {trail.points.map((point, index) => (
                <li key={index}>{point.kind} · {point.polling_unit_id} · {point.lat.toFixed(5)}, {point.lng.toFixed(5)} · {stamp(point.created_at)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function ContractCard({
  contract,
  run,
  onTrail,
}: {
  contract: Desk["contracts"][number];
  run: Run;
  onTrail: (trail: Awaited<ReturnType<typeof contractTrail>>) => void;
}) {
  const [rating, setRating] = useState("8");
  return (
    <li className="rounded-md border border-line p-3 text-sm">
      <p>{contract.polling_unit_id} · {offerName(contract.mode)} · {naira(contract.amount_kobo)} · {contract.status}</p>
      <p className="text-xs text-muted">{stamp(contract.starts_at)} → {stamp(contract.ends_at)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={quietClass} onClick={() => void run(async () => onTrail(await contractTrail({ data: { sponsorshipId: contract.id } })))}>
          Check the trail
        </button>
        {isBond(contract.mode) && contract.status === "locked" ? (
          <>
            <label className="grid gap-1 text-xs text-muted">
              Rating
              <select value={rating} onChange={(event) => setRating(event.target.value)} className={inputClass}>
                {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((score) => (
                  <option key={score} value={score}>{score}{score === "1" ? " — do not pay" : ""}</option>
                ))}
              </select>
            </label>
            <button type="button" className={primaryClass} onClick={() => void run(() => rateContract({ data: { sponsorshipId: contract.id, rating: Number(rating) } }))}>
              Sign it off
            </button>
          </>
        ) : null}
        {isBond(contract.mode) && contract.status === "open" ? (
          <button type="button" className={quietClass} onClick={() => void run(() => refundUnclaimed({ data: { sponsorshipId: contract.id } }))}>
            Take back an unsigned bond
          </button>
        ) : null}
        {(contract.mode === "ginger" || contract.mode === "open") && contract.status === "open" ? (
          <button type="button" className={quietClass} onClick={() => void run(() => settleOpen({ data: { sponsorshipId: contract.id } }))}>
            Settle the share
          </button>
        ) : null}
      </div>
    </li>
  );
}

function GroupChat({ groupId }: { groupId: number }) {
  const [lines, setLines] = useState<Awaited<ReturnType<typeof listGroupMessages>>>([]);
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");

  async function load() {
    try {
      setLines(await listGroupMessages({ data: { groupId } }));
      setNote("");
    } catch (reason) {
      setNote(reason instanceof Error ? reason.message : "The group chat is closed.");
    }
  }

  return (
    <div className="mt-3">
      <button type="button" className="text-xs text-amber" onClick={() => void load()}>Open chat</button>
      {note ? <p className="mt-2 text-xs text-muted">{note}</p> : null}
      <ul className="mt-2 space-y-1 text-xs text-muted">
        {lines.map((line) => (
          <li key={line.id}><span className="text-fg">{line.display_name}:</span> {line.body}</li>
        ))}
      </ul>
      <form
        className="mt-2 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void postGroupMessage({ data: { groupId, body } })
            .then(() => {
              setBody("");
              return load();
            })
            .catch((reason: unknown) => setNote(reason instanceof Error ? reason.message : "The message was not sent."));
        }}
      >
        <input value={body} onChange={(event) => setBody(event.target.value)} placeholder="Where to stand" className={inputClass} />
        <button type="submit" className={quietClass}>Send</button>
      </form>
    </div>
  );
}

function MapPanel({ desk }: { desk: Desk }) {
  const [picked, setPicked] = useState(desk.live[0]?.user_id ?? "");
  const point = desk.live.find((row) => row.user_id === picked) ?? desk.live[0];
  const src = point
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${point.lng - 0.02}%2C${point.lat - 0.02}%2C${point.lng + 0.02}%2C${point.lat + 0.02}&layer=mapnik&marker=${point.lat}%2C${point.lng}`
    : "";

  return (
    <section className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <div>
        <h2 className="font-display text-3xl">Who is on the map</h2>
        <p className="mt-2 text-sm text-muted">Only a broadcaster who left visibility on, and whose last stored point is a start, is shown. Switching visibility off hides the next point.</p>
        {desk.mapLimited ? (
          <p className="mt-2 text-sm text-muted">
            Hierarchy is on. This map shows only the area your 2-year membership covers.
            {desk.mapHidden > 0 ? ` ${desk.mapHidden} ${desk.mapHidden === 1 ? "person is" : "people are"} outside that area and hidden.` : ""}
          </p>
        ) : desk.settings.hierarchy_lock ? (
          <p className="mt-2 text-sm text-muted">Hierarchy is on for members. Staff still see every point.</p>
        ) : null}
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {desk.live.map((row) => (
            <li key={row.user_id}>
              <button type="button" className="w-full py-3 text-left text-sm" onClick={() => setPicked(row.user_id)}>
                {row.display_name}
                <span className="mt-1 block text-xs text-muted">{row.polling_unit_id} · {row.lat.toFixed(5)}, {row.lng.toFixed(5)}</span>
              </button>
            </li>
          ))}
          {desk.live.length === 0 ? <li className="py-3 text-sm text-muted">{desk.mapLimited ? "Nobody in your coverage is on the map." : "Nobody visible is recording."}</li> : null}
        </ul>
      </div>
      {point ? (
        <div>
          <iframe title={`Map of ${point.display_name}`} src={src} className="h-96 w-full rounded-md border border-line" />
          <a className="mt-2 inline-block text-sm text-amber" href={`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=16/${point.lat}/${point.lng}`}>
            Open this point in a larger map
          </a>
        </div>
      ) : null}
    </section>
  );
}

const ELECTION_TYPES = [
  ["general", "General Elections", "none"],
  ["gubernatorial", "Gubernatorial Elections", "state"],
  ["state", "Particular State", "state"],
  ["lga", "Particular LGA", "lga"],
  ["assembly", "Particular House of Assembly", "state"],
  ["representatives", "Particular House of Representatives", "state"],
  ["senate", "Particular House of Senate", "state"],
] as const;

function electionLabel(kind: string) {
  return ELECTION_TYPES.find((row) => row[0] === kind)?.[1] ?? kind;
}

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function ElectionRows({ rows, empty }: { rows: Desk["elections"]; empty: string }) {
  if (rows.length === 0) return <p className="mt-3 text-sm text-muted">{empty}</p>;
  return (
    <ul className="mt-3 divide-y divide-line border-y border-line">
      {rows.map((row) => (
        <li key={row.id} className="py-3">
          <p className="text-sm">{row.title}</p>
          <p className="text-xs text-muted">{row.held_on} · {electionLabel(row.kind)}{row.place_name ? ` · ${row.place_name}` : ""}</p>
        </li>
      ))}
    </ul>
  );
}

function Elections({ desk }: { desk: Desk }) {
  const today = localToday();
  const upcoming = desk.elections.filter((row) => row.held_on >= today);
  const past = desk.elections.filter((row) => row.held_on < today).reverse();
  return (
    <section className="grid gap-10">
      <div>
        <h2 className="font-display text-3xl">Upcoming elections</h2>
        <ElectionRows rows={upcoming} empty="No election day is scheduled." />
      </div>
      <div>
        <h2 className="font-display text-3xl">Past elections</h2>
        <ElectionRows rows={past} empty="No election day has passed." />
      </div>
    </section>
  );
}

function CountGrid({ items }: { items: [string, string][] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([label, value]) => (
        <li key={label} className="rounded-md border border-line bg-surface p-4">
          <p className="font-display text-3xl">{value}</p>
          <p className="mt-1 text-sm text-muted">{label}</p>
        </li>
      ))}
    </ul>
  );
}

function Dashboard({ run }: { run: Run }) {
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const [counts, setCounts] = useState<Awaited<ReturnType<typeof dashboardCounts>> | null>(null);

  function load(nextPlace = place) {
    return dashboardCounts({ data: { place: nextPlace } }).then(setCounts);
  }

  useEffect(() => {
    void load("").catch(() => setNote("The counts could not be loaded."));
  }, []);

  return (
    <section className="grid gap-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => load());
          }}
        >
          <h2 className="font-display text-3xl">Dashboard</h2>
          <p className="text-sm text-muted">Staff only. Leave the place blank for the whole country, or stop at a state, an LGA, a ward, or one polling unit.</p>
          <PlaceDrill value={place} onChange={(unit) => setPlace(unit)} onPath={setPlace} />
          <ThisLocation onFound={(unit) => { setPlace(unit); setNote(""); void run(() => load(unit)); }} onError={setNote} />
          {note ? <p className="text-sm text-fault">{note}</p> : null}
          <button type="submit" className={primaryClass}>Count this place</button>
        </form>
        <div className="grid gap-8">
          {counts ? (
            <>
              <div>
                <h3 className="font-display text-2xl">People</h3>
                <div className="mt-3">
                  <CountGrid items={[
                    ["Accounts", String(counts.accounts)],
                    ["With a polling unit", String(counts.placed)],
                    ["Paid onboarding", String(counts.onboarded)],
                    ["Registered only", String(counts.unpaid)],
                    ["Visible on the map", String(counts.visible)],
                    ["Staff, nationwide", String(counts.staff)],
                    ["Staff invites waiting, nationwide", String(counts.invites)],
                  ]} />
                </div>
              </div>
              <div>
                <h3 className="font-display text-2xl">Money</h3>
                <div className="mt-3">
                  <CountGrid items={[
                    ["In wallets", naira(counts.walletKobo)],
                    ["Wallet top-ups", `${naira(counts.topupKobo)} · ${counts.topups}`],
                    ["Onboarding paid", naira(counts.onboardKobo)],
                    ["Sponsorship paid", naira(counts.sponsorKobo)],
                    ["Open sponsorship", naira(counts.openKobo)],
                    ["Cashed out", `${naira(counts.payoutKobo)} · ${counts.payouts}`],
                  ]} />
                </div>
              </div>
              <div>
                <h3 className="font-display text-2xl">Video</h3>
                <div className="mt-3">
                  <CountGrid items={[
                    ["Uploading now", String(counts.uploading)],
                    ["Viewing now", String(counts.viewing)],
                    ["Live videos", String(counts.liveVideos)],
                    ["Archived videos", String(counts.archivedVideos)],
                  ]} />
                </div>
              </div>
              <div>
                <h3 className="font-display text-2xl">Sponsorships</h3>
                <div className="mt-3">
                  <CountGrid items={[
                    ["Open bond contracts", String(counts.openBond)],
                    ["Open free upload credit", String(counts.openCredit)],
                    ["Open Ginger your Swagger", String(counts.openGinger)],
                    ["Locked", String(counts.locked)],
                    ["Disputed", String(counts.disputed)],
                  ]} />
                </div>
              </div>
            </>
          ) : <p className="text-sm text-muted">Counting…</p>}
        </div>
      </div>
    </section>
  );
}

function Members({ run }: { run: Run }) {
  const [place, setPlace] = useState("");
  const [onboarded, setOnboarded] = useState<"all" | "yes" | "no">("all");
  const [party, setParty] = useState("");
  const [agent, setAgent] = useState<"all" | "yes" | "no">("all");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof listMembers>> | null>(null);

  function load(nextPlace = place) {
    return listMembers({ data: { place: nextPlace, onboarded, party, agent, name } }).then(setResult);
  }

  return (
    <section className="grid gap-8 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => load());
        }}
      >
        <h2 className="font-display text-3xl">Members</h2>
        <p className="text-sm text-muted">Staff only. Pick a state, an LGA, a ward, or a polling unit. Leave a level blank to include everything under the one above it.</p>
        <PlaceDrill value={place} onChange={(unit) => setPlace(unit)} onPath={setPlace} />
        <ThisLocation onFound={(unit) => { setPlace(unit); setNote(""); void run(() => load(unit)); }} onError={setNote} />
        {note ? <p className="text-sm text-fault">{note}</p> : null}
        <label className="grid gap-1 text-xs text-muted">
          Onboarding
          <select value={onboarded} onChange={(event) => setOnboarded(event.target.value as "all" | "yes" | "no")} className={inputClass}>
            <option value="all">Registered, paid or not</option>
            <option value="yes">Current membership</option>
            <option value="no">Registered only</option>
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Party
          <select value={party} onChange={(event) => setParty(event.target.value)} className={inputClass}>
            <option value="">Every party</option>
            <option value="none">Did not declare a party</option>
            {PARTIES.map(([code, label]) => <option key={code} value={code}>{label} ({code})</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Party agent on ground
          <select value={agent} onChange={(event) => setAgent(event.target.value as "all" | "yes" | "no")} className={inputClass}>
            <option value="all">Agent or not</option>
            <option value="yes">Party agent on ground</option>
            <option value="no">Not a party agent</option>
          </select>
        </label>
        <Field label="Name or email" value={name} onChange={setName} />
        <button type="submit" className={primaryClass}>Show members</button>
      </form>
      <div>
        {result ? (
          <p className="text-sm text-muted">
            {result.total} {result.total === 1 ? "person" : "people"}
            {result.total > result.members.length ? `. Showing the first ${result.members.length}. Narrow the place.` : "."}
          </p>
        ) : <p className="text-sm text-muted">Choose a place, then show the people registered there.</p>}
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {result?.members.map((row) => {
            const partyName = PARTIES.find(([code]) => code === row.party_code)?.[1];
            return (
              <li key={`${row.email}-${row.polling_unit_id}-${row.display_name}`} className="grid gap-1 py-3 text-sm">
                <p>{row.display_name || "No name"}{row.email ? ` · ${row.email}` : ""}</p>
                <p className="text-xs text-muted">
                  {row.polling_unit_id} · {row.area_kind === "remote" ? "Remote" : "Big city"} · {partyName ? `${partyName} (${row.party_code})` : "No party"} · {row.party_agent ? "Party agent on ground" : "Not a party agent"} · {row.onboarded ? (planById(row.plan)?.name ?? "Membership") : "Registered only"}{row.plan === "extra" ? " · Priority support" : ""}{row.plan === "presidential" ? " · Highest available priority support" : ""}
                </p>
              </li>
            );
          })}
          {result && result.members.length === 0 ? <li className="py-3 text-sm text-muted">Nobody matches that filter.</li> : null}
        </ul>
      </div>
    </section>
  );
}

function ResellerControl({ desk, run, can }: { desk: Desk; run: Run; can: boolean }) {
  const [minUses, setMinUses] = useState(String(desk.settings.reseller_min_uses || 3));
  const [windowDays, setWindowDays] = useState(String(desk.settings.reseller_window_days || 30));
  const [board, setBoard] = useState<Awaited<ReturnType<typeof resellerBoard>> | null>(null);
  const load = () => resellerBoard().then(setBoard).catch(() => setBoard(null));
  useEffect(() => {
    if (can) void load();
  }, [can]);
  if (!can) return null;
  const failing = board?.codes.filter((row) => row.failing).length ?? 0;
  return (
    <div>
      <h2 className="font-display text-3xl">Reseller codes</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        A code is non-performing when it is old enough for the window and fewer than the minimum number of different people have used it in that window. A new code is not judged until the window has passed. Suspending it stops the 25% discount. Restoring it turns the discount back on.
      </p>
      <form className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await saveResellerRule({ data: { minUses: Math.round(Number(minUses) || 3), windowDays: Math.round(Number(windowDays) || 30) } });
          await load();
        });
      }}>
        <Field label="Minimum people in the window" value={minUses} onChange={setMinUses} />
        <Field label="Window, in days" value={windowDays} onChange={setWindowDays} />
        <button type="submit" className={primaryClass}>Save the rule</button>
        <button type="button" className={quietClass} onClick={() => void run(async () => { await suspendFailingCodes(); await load(); })}>
          Suspend {failing} non-performing {failing === 1 ? "code" : "codes"}
        </button>
      </form>
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {board?.codes.map((row) => (
          <li key={row.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <div>
              <p className="text-sm">{row.code} · {row.display_name || "Member"} · {planById(row.plan)?.name ?? row.plan}</p>
              <p className="text-xs text-muted">{row.people} {row.people === 1 ? "person" : "people"} in the window · buyer {row.buyer_percent}% · owner {25 - Number(row.buyer_percent)}% · {row.status}{row.failing ? " · non-performing" : ""}</p>
            </div>
            {row.status === "active" ? (
              <button type="button" className={quietClass} onClick={() => void run(async () => { await setResellerCode({ data: { id: row.id, status: "suspended" } }); await load(); })}>Suspend</button>
            ) : (
              <button type="button" className={quietClass} onClick={() => void run(async () => { await setResellerCode({ data: { id: row.id, status: "active" } }); await load(); })}>Restore</button>
            )}
          </li>
        ))}
        {board && board.codes.length === 0 ? <li className="py-3 text-sm text-muted">No reseller code has been issued.</li> : null}
      </ul>
    </div>
  );
}

function Control({ desk, run }: { desk: Desk; run: Run }) {
  const settings = desk.settings;
  const [cut, setCut] = useState(String(settings.platform_percent));
  const [uploadMultiplier, setUploadMultiplier] = useState(String(settings.upload_multiplier));
  const [viewMultiplier, setViewMultiplier] = useState(String(settings.view_multiplier));
  const [fx, setFx] = useState(String(Math.round((settings.fx_kobo_per_usd || 160000) / 100)));
  const [ceiling, setCeiling] = useState(String(Math.round((settings.daily_ceiling_usd_cents || 50000) / 100)));
  const [extensionMultiplier, setExtensionMultiplier] = useState(String(settings.extension_multiplier || 3));
  const [email, setEmail] = useState("");
  const [scope, setScope] = useState("all");
  const [electionTitle, setElectionTitle] = useState("");
  const [electionDay, setElectionDay] = useState("");
  const [electionKind, setElectionKind] = useState<(typeof ELECTION_TYPES)[number][0]>("general");
  const [states, setStates] = useState<{ code: string; name: string }[]>([]);
  const [lgas, setLgas] = useState<{ code: string; name: string; state: string }[]>([]);
  const [electionState, setElectionState] = useState("");
  const [electionLga, setElectionLga] = useState("");
  const [disputes, setDisputes] = useState<Awaited<ReturnType<typeof listDisputes>>>([]);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof deliveryHistory>>>([]);
  const can = (privilege: string) => desk.privileges.includes("owner") || desk.privileges.includes(privilege);
  const today = localToday();
  const upcoming = desk.elections.filter((row) => row.held_on >= today);
  const placeDepth = ELECTION_TYPES.find((row) => row[0] === electionKind)?.[2] ?? "none";

  useEffect(() => {
    if (placeDepth === "none") return;
    void Promise.all([
      fetch("/jurisdictions/states.json").then((response) => response.json()),
      fetch("/jurisdictions/lgas.json").then((response) => response.json()),
    ]).then(([nextStates, nextLgas]) => {
      setStates(nextStates);
      setLgas(nextLgas);
    }).catch(() => undefined);
  }, [placeDepth]);

  useEffect(() => {
    if (!can("disputes")) return;
    listDisputes().then(setDisputes).catch(() => setDisputes([]));
  }, [desk.privileges]);

  return (
    <section className="grid gap-10">
      <p className="text-sm text-muted">Your access: {desk.privileges.join(", ") || "none"}.</p>
      <div>
        <h2 className="font-display text-3xl">Election days</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Add a title and the day. A general election covers Nigeria. The other types need the state, and a particular LGA needs the local government as well.
        </p>
        {can("locks") ? (
          <form
            className="mt-4 grid max-w-xl gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const state = states.find((row) => row.code === electionState);
              const lga = lgas.find((row) => row.state === electionState && row.code === electionLga);
              const place = placeDepth === "none" ? "" : placeDepth === "lga" ? `${electionState}/${electionLga}` : electionState;
              const placeName = placeDepth === "none" ? "" : placeDepth === "lga" ? `${state?.name ?? ""} · ${lga?.name ?? ""}` : (state?.name ?? "");
              void run(() => saveElection({
                data: { title: electionTitle, day: electionDay, kind: electionKind, place, placeName },
              }));
            }}
          >
            <Field label="Title" value={electionTitle} onChange={setElectionTitle} />
            <label className="grid gap-1 text-xs text-muted">
              Day
              <input type="date" value={electionDay} onChange={(event) => setElectionDay(event.target.value)} className={inputClass} style={{ colorScheme: "dark" }} required />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Type
              <select value={electionKind} onChange={(event) => { setElectionKind(event.target.value as (typeof ELECTION_TYPES)[number][0]); setElectionState(""); setElectionLga(""); }} className={inputClass}>
                {ELECTION_TYPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            {placeDepth !== "none" ? (
              <label className="grid gap-1 text-xs text-muted">
                State
                <select value={electionState} onChange={(event) => { setElectionState(event.target.value); setElectionLga(""); }} className={inputClass} required>
                  <option value="">Select a state</option>
                  {states.map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
                </select>
              </label>
            ) : null}
            {placeDepth === "lga" ? (
              <label className="grid gap-1 text-xs text-muted">
                LGA
                <select value={electionLga} onChange={(event) => setElectionLga(event.target.value)} className={inputClass} required disabled={!electionState}>
                  <option value="">Select an LGA</option>
                  {lgas.filter((row) => row.state === electionState).map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
                </select>
              </label>
            ) : null}
            <button type="submit" className={primaryClass}>Add election day</button>
          </form>
        ) : <p className="mt-3 text-sm text-muted">You cannot add an election day.</p>}
        <h3 className="mt-6 font-display text-2xl">Upcoming</h3>
        <ElectionRows rows={upcoming} empty="No election day is coming up." />
      </div>
      <div>
        <h2 className="font-display text-3xl">Pay as you go</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          The AWS cost of a minute is the Cape Town figure: S3 at about $0.027 per GB, the PUT for each slice, and CloudFront to Africa at $0.11 per GB. Staff set the multiplier, the naira per dollar, and the day's ceiling. The default multiplier is 3, about three times that cost. A stream is billed from the picture that was actually sent, one minute at a time, and it stops when the wallet is empty.
        </p>
        {can("rates") ? (
          <form
            className="mt-4 grid gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => saveRates({
                data: {
                  onboardingKobo: desk.settings.onboarding_kobo,
                  platformPercent: Math.round(Number(cut) || 0),
                  uploadMultiplier: Math.round(Number(uploadMultiplier) || 3),
                  viewMultiplier: Math.round(Number(viewMultiplier) || 3),
                  fxNairaPerUsd: Math.round(Number(fx) || 1600),
                  ceilingUsd: Math.round(Number(ceiling) || 500),
                  extensionMultiplier: Math.round(Number(extensionMultiplier) || 3),
                },
              }));
            }}
          >
            <Field label="Upload multiplier" value={uploadMultiplier} onChange={setUploadMultiplier} />
            <Field label="Viewing multiplier" value={viewMultiplier} onChange={setViewMultiplier} />
            <Field label="Naira per US dollar" value={fx} onChange={setFx} />
            <Field label="Daily AWS ceiling, in dollars" value={ceiling} onChange={setCeiling} />
            <Field label="Keep-longer multiplier" value={extensionMultiplier} onChange={setExtensionMultiplier} />
            <Field label="Platform percent" value={cut} onChange={setCut} />
            <button type="submit" className={primaryClass}>Save prices</button>
          </form>
        ) : <p className="mt-3 text-sm text-muted">You cannot change rates.</p>}
        <ul className="mt-4 space-y-1 text-sm text-muted">
          <li>480p upload {naira(desk.quotes.upload480.rateKobo)} / min · viewing {naira(desk.quotes.view480.rateKobo)} / min</li>
          <li>540p upload {naira(desk.quotes.upload540.rateKobo)} / min · viewing {naira(desk.quotes.view540.rateKobo)} / min</li>
          <li>720p upload {naira(desk.quotes.upload720.rateKobo)} / min · viewing {naira(desk.quotes.view720.rateKobo)} / min</li>
          <li>1080p upload {naira(desk.quotes.upload1080.rateKobo)} / min · viewing {naira(desk.quotes.view1080.rateKobo)} / min</li>
          <li>Clips are held for 30 days. The retain-until date on the recording is the source of truth. Staff cannot delete one before that date. An uploader, or someone who has watched it, can extend that date to 90, 180, or 365 days from the recording. The charge is the keep-longer multiplier times the original upload cost. The default multiplier is 3.</li>
        </ul>
      </div>
      <div>
        <h2 className="font-display text-3xl">Regional lock</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Leave the national switch off until election day. A particular place can be forced on or off without moving the national switch. Use all, state:24, ward:24/01/03, or pu:24/01/03/004. The most specific rule wins. Phones find the broadcast polling unit by GPS unless you turn GPS location off for that area. The website broadcast page always uses the drill-down.
        </p>
        {can("locks") ? (
          <div className="mt-4 grid max-w-xl gap-3">
            <button type="button" className={primaryClass} onClick={() => void run(() => saveLocks({ data: { regionalLock: !settings.regional_lock } }))}>
              National lock is {settings.regional_lock ? "on" : "off"}
            </button>
            <button type="button" className={primaryClass} onClick={() => void run(() => saveLocks({ data: { regionalLock: settings.regional_lock, hierarchy: !settings.hierarchy_lock } }))}>
              Hierarchy enforcement is {settings.hierarchy_lock ? "on" : "off"}
            </button>
            <p className="text-sm text-muted">Turn hierarchy on for election day. Members then see only people inside the area their 2-year membership covers. Staff still see the whole map.</p>
            <Field label="A particular place" value={scope} onChange={setScope} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={quietClass} onClick={() => void run(() => saveLocks({ data: { regionalLock: settings.regional_lock, scope, scopeLocked: true } }))}>Lock this place</button>
              <button type="button" className={quietClass} onClick={() => void run(() => saveLocks({ data: { regionalLock: settings.regional_lock, scope, scopeLocked: false } }))}>Turn lock off here</button>
              <button type="button" className={quietClass} onClick={() => void run(() => saveGps({ data: { scope, gpsOn: false } }))}>Turn GPS location off here</button>
              <button type="button" className={quietClass} onClick={() => void run(() => saveGps({ data: { scope, gpsOn: true } }))}>Turn GPS location on here</button>
            </div>
          </div>
        ) : null}
      </div>
      <ResellerControl desk={desk} run={run} can={can("staff")} />
      <div>
        <h2 className="font-display text-3xl">Who hears a new sponsorship</h2>
        <p className="mt-2 text-sm text-muted">Big cities default to the polling unit. Remote areas default to the whole ward. Staff can change either.</p>
        {can("notify") ? (
          <form
            className="mt-4 grid gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void run(() => saveNotify({
                data: {
                  cityNotify: String(form.get("city")) as "unit" | "ward",
                  remoteNotify: String(form.get("remote")) as "unit" | "ward",
                },
              }));
            }}
          >
            <label className="grid gap-1 text-xs text-muted">Big cities
              <select name="city" defaultValue={settings.city_notify} className={inputClass}>
                <option value="unit">Polling unit</option>
                <option value="ward">Ward</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted">Remote areas
              <select name="remote" defaultValue={settings.remote_notify} className={inputClass}>
                <option value="ward">Ward</option>
                <option value="unit">Polling unit</option>
              </select>
            </label>
            <button type="submit" className={primaryClass}>Save notice levels</button>
          </form>
        ) : null}
      </div>
      <div>
        <h2 className="font-display text-3xl">Staff</h2>
        {can("staff") ? (
          <form
            className="mt-4 grid max-w-xl gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const privileges = ["rates", "disputes", "staff", "locks", "notify"].filter((item) => form.get(item) === "on");
              if (privileges.length === 0) {
                void run(async () => {
                  throw new Error("Choose at least one privilege.");
                });
                return;
              }
              void run(() => inviteStaff({
                data: { email, privileges: privileges as Array<"rates" | "disputes" | "staff" | "locks" | "notify"> },
              }));
            }}
          >
            <Field label="Staff email" value={email} onChange={setEmail} />
            <div className="flex flex-wrap gap-4 text-sm">
              {["rates", "disputes", "staff", "locks", "notify"].map((item) => (
                <label key={item} className="flex items-center gap-2"><input type="checkbox" name={item} /> {item}</label>
              ))}
            </div>
            <button type="submit" className={primaryClass}>Grant access</button>
          </form>
        ) : <p className="mt-2 text-sm text-muted">You cannot add staff.</p>}
      </div>
      {can("disputes") ? (
        <div>
          <h2 className="font-display text-3xl">Disputes</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">A rating of 1 holds payment. Check the broadcaster’s start and stop coordinates before you release it. Paying sends the sponsorship plus the lock, minus the platform percentage. Refusing returns the sponsorship to the sponsor’s wallet and forfeits the lock.</p>
          <ul className="mt-4 space-y-3 text-sm">
            {disputes.length === 0 ? <li className="text-muted">No disputed contract.</li> : null}
            {disputes.map((row) => (
              <li key={row.id} className="rounded-md border border-line p-3">
                <p>#{row.id} {row.polling_unit_id} · {naira(row.amount_kobo)} plus lock {naira(row.lock_kobo)}</p>
                <p className="text-xs text-muted">{stamp(row.starts_at)} → {stamp(row.ends_at)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={primaryClass} onClick={() => void run(() => resolveDispute({ data: { sponsorshipId: row.id, pay: true } }))}>Pay</button>
                  <button type="button" className={quietClass} onClick={() => void run(() => resolveDispute({ data: { sponsorshipId: row.id, pay: false } }))}>Forfeit the lock</button>
                  <button
                    type="button"
                    className={quietClass}
                    onClick={() => {
                      if (!row.locked_by) return;
                      void deliveryHistory({ data: { userId: row.locked_by } }).then(setHistory);
                    }}
                  >
                    Delivery history
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {history.length > 0 ? (
            <ul className="mt-3 space-y-1 text-xs text-muted">
              {history.map((row, index) => (
                <li key={index}>{row.kind} · {row.polling_unit_id} · {row.lat.toFixed(5)}, {row.lng.toFixed(5)} · {stamp(row.created_at)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Archive({ desk, run }: { desk: Desk; run: Run }) {
  const [unit, setUnit] = useState(desk.member?.polling_unit_id ?? "");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof queryVideos>>>([]);
  const [listTitle, setListTitle] = useState("Morning window");
  const [listId, setListId] = useState(String(desk.lists[0]?.id ?? ""));
  const [collectionTitle, setCollectionTitle] = useState("Unit day");
  const [pickedLists, setPickedLists] = useState<number[]>([]);
  const [watching, setWatching] = useState<(typeof found)[number] | null>(null);
  const [camera, setCamera] = useState<"" | "rear" | "front" | "body" | "drone">("");
  const [shareUrl, setShareUrl] = useState("");
  const [shareLabel, setShareLabel] = useState("");
  const [holdDays, setHoldDays] = useState("365");
  const [holdNote, setHoldNote] = useState<{ id: number; text: string } | null>(null);

  function keepOnDevice(payload: unknown, name: string) {
    const previous = JSON.parse(localStorage.getItem("relay-device-library") || "[]") as unknown[];
    previous.unshift(payload);
    localStorage.setItem("relay-device-library", JSON.stringify(previous.slice(0, 100)));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="grid gap-8">
      <div>
        <h2 className="font-display text-3xl">Recordings at a unit</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Ask for one polling unit and a time window. Each result carries the camera, the quality, and the geo and time stamp stored with the upload. Saving a result keeps a representation on this device. Viewing it spends the wallet until the money runs out. Share copies a public link for X, WhatsApp, or Facebook. The link asks people to download the app. It does not play the video.
        </p>
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              setFound(await queryVideos({
                data: {
                  pollingUnitId: unit,
                  startsAt: isoFromLocal(start),
                  endsAt: isoFromLocal(end),
                  ...(camera ? { camera } : {}),
                },
              }));
            });
          }}
        >
          <div className="sm:col-span-2">
            <PlaceDrill value={unit} onChange={(nextUnit) => setUnit(nextUnit)} />
          </div>
          <When label="From" value={start} onChange={setStart} />
          <When label="To" value={end} onChange={setEnd} />
          <label className="grid gap-1 text-xs text-muted">
            Camera
            <select value={camera} onChange={(event) => setCamera(event.target.value as "" | "rear" | "front" | "body" | "drone")} className={inputClass}>
              <option value="">Every camera</option>
              <option value="rear">Rear</option>
              <option value="front">Front</option>
              <option value="body">Body camera</option>
              <option value="drone">Drone</option>
            </select>
          </label>
          <button type="submit" className={primaryClass}>Search</button>
        </form>
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {found.map((video) => (
            <li key={video.id} className="grid gap-2 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <p className="text-sm">{video.display_name || "Camera"} · {video.camera_id} · {video.quality}p · {video.status}</p>
                <p className="text-xs text-muted">{stamp(video.started_at)} → {video.ended_at ? stamp(video.ended_at) : "still open"} · {video.lat.toFixed(5)}, {video.lng.toFixed(5)}</p>
                <p className="text-xs text-muted">Held until {stamp(video.retain_until)}. That date is the source of truth for this clip.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="grid gap-1 text-xs text-muted">
                  Hold from the recording
                  <select value={holdDays} onChange={(event) => setHoldDays(event.target.value)} className={inputClass}>
                    <option value="90">90 days</option>
                    <option value="180">180 days</option>
                    <option value="365">1 year</option>
                  </select>
                </label>
                <button type="button" className={quietClass} onClick={() => keepOnDevice({ kind: "clip", ...video }, `clip-${video.id}.json`)}>Save on device</button>
                <button type="button" className={quietClass} onClick={() => void run(async () => {
                  const days = holdDays === "90" ? 90 : holdDays === "180" ? 180 : 365;
                  const row = await quoteHold({ data: { videoId: video.id, days } });
                  setHoldNote({
                    id: video.id,
                    text: `${row.role === "uploader" ? "Uploader" : "Viewer"} hold to ${stamp(row.retainUntil)} costs ${naira(row.amountKobo)}. That is ${row.multiplier}× the upload of ${naira(row.basisKobo)}.`,
                  });
                })}>Price a longer hold</button>
                {holdNote?.id === video.id ? (
                  <button type="button" className={primaryClass} onClick={() => void run(async () => {
                    const days = holdDays === "90" ? 90 : holdDays === "180" ? 180 : 365;
                    const row = await extendHold({ data: { videoId: video.id, days } });
                    setHoldNote({ id: video.id, text: `Held until ${stamp(row.retainUntil)}. ${naira(row.amountKobo)} left the wallet.` });
                    setFound(await queryVideos({
                      data: {
                        pollingUnitId: unit,
                        startsAt: isoFromLocal(start),
                        endsAt: isoFromLocal(end),
                        ...(camera ? { camera } : {}),
                      },
                    }));
                  })}>Pay and extend the lock</button>
                ) : null}
                <button type="button" className={quietClass} onClick={() => void run(async () => {
                  const row = await shareVideo({ data: { videoId: video.id, origin: window.location.origin } });
                  setShareLabel(video.display_name || "Video");
                  setShareUrl(row.url);
                })}>Share</button>
                <button
                  type="button"
                  className={primaryClass}
                  onClick={() => {
                    setWatching(video);
                    void run(() => startSession({
                      data: { kind: "view", quality: video.quality === "1080" || video.quality === "720" || video.quality === "540" ? video.quality : "480", pollingUnitId: unit, lat: video.lat, lng: video.lng, videoId: video.id },
                    }));
                  }}
                >
                  View
                </button>
                <button
                  type="button"
                  className={quietClass}
                  onClick={() => void run(() => saveClip({
                    data: { videoId: video.id, listId: Number(listId) || undefined, title: listTitle },
                  }))}
                >
                  Add to list
                </button>
              </div>
              {holdNote?.id === video.id ? <p className="text-sm text-amber sm:col-span-2">{holdNote.text}</p> : null}
            </li>
          ))}
          {found.length === 0 ? <li className="py-3 text-sm text-muted">No recordings in this window yet.</li> : null}
        </ul>
        {shareUrl ? <ShareBox label={shareLabel} url={shareUrl} /> : null}
        {watching ? <Stamp lat={watching.lat} lng={watching.lng} at={watching.started_at} /> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="New list title" value={listTitle} onChange={setListTitle} />
        <label className="grid gap-1 text-xs text-muted">
          Existing list
          <select value={listId} onChange={(event) => setListId(event.target.value)} className={inputClass}>
            <option value="">Create the title above</option>
            {desk.lists.map((list) => <option key={list.id} value={list.id}>{list.title}</option>)}
          </select>
        </label>
      </div>
      <div>
        <h2 className="font-display text-3xl">Lists of lists</h2>
        <p className="mt-2 text-sm text-muted">A list holds clips. A collection holds several lists, including cameras and times from the same unit.</p>
        <ul className="mt-3 space-y-3 text-sm">
          {desk.lists.map((list) => (
            <li key={list.id} className="rounded-md border border-line p-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={pickedLists.includes(list.id)}
                  onChange={(event) => setPickedLists((current) => event.target.checked ? [...current, list.id] : current.filter((id) => id !== list.id))}
                />
                {list.title}
              </label>
              <button type="button" className={"mt-2 " + quietClass} onClick={() => void run(async () => {
                const row = await shareList({ data: { listId: list.id, origin: window.location.origin } });
                setShareLabel(list.title);
                setShareUrl(row.url);
              })}>Share this list</button>
              <ul className="mt-2 space-y-1 text-xs text-muted">
                {desk.clips.filter((clip) => clip.list_id === list.id).map((clip) => (
                  <li key={clip.id}>{clip.polling_unit_id} · {clip.camera_id} · {clip.quality}p · {stamp(clip.started_at)}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
          <Field label="Collection title" value={collectionTitle} onChange={setCollectionTitle} />
          <button
            type="button"
            className={primaryClass}
            onClick={() => void run(() => createCollection({ data: { title: collectionTitle, listIds: pickedLists } }))}
          >
            Save collection
          </button>
        </div>
        <ul className="mt-4 space-y-2 text-sm">
          {desk.collections.map((collection) => {
            const ids = desk.collectionLists.filter((row) => row.collection_id === collection.id).map((row) => row.list_id);
            const lists = desk.lists.filter((list) => ids.includes(list.id));
            return (
              <li key={collection.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2">
                <span>{collection.title}: {lists.map((list) => list.title).join(", ") || "empty"}</span>
                <button
                  type="button"
                  className={quietClass}
                  onClick={() => keepOnDevice({
                    kind: "collection",
                    title: collection.title,
                    lists: lists.map((list) => ({
                      title: list.title,
                      clips: desk.clips.filter((clip) => clip.list_id === list.id),
                    })),
                  }, `collection-${collection.id}.json`)}
                >
                  Save on device
                </button>
                <button
                  type="button"
                  className={quietClass}
                  onClick={() => void run(async () => {
                    const row = await shareCollection({ data: { collectionId: collection.id, origin: window.location.origin } });
                    setShareLabel(collection.title);
                    setShareUrl(row.url);
                  })}
                >
                  Share this collection
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function ShareBox({ label, url }: { label: string; url: string }) {
  const text = `${label}. Election video on Election Relay.`;
  return (
    <div className="grid gap-2 rounded-md border border-line p-3">
      <p className="text-sm">{label}</p>
      <p className="break-all text-xs text-muted">{url}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={quietClass} onClick={() => void navigator.clipboard.writeText(url)}>Copy link</button>
        <a className={quietClass} href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noopener">X</a>
        <a className={quietClass} href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener">WhatsApp</a>
        <a className={quietClass} href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`} target="_blank" rel="noopener">Facebook</a>
      </div>
    </div>
  );
}

function startPay(body: {
  purpose: "onboard" | "wallet" | "sponsor" | "lock" | "bond" | "group";
  amountKobo?: number;
  pollingUnitId?: string;
  mode?: "bond" | "credit" | "ginger" | "locked" | "open";
  lockKobo?: number;
  startsAt?: string;
  endsAt?: string;
  sponsorshipId?: number;
  title?: string;
  creditKobo?: number;
  note?: string;
  plan?: "basic" | "state" | "zone" | "zones" | "country" | "extra" | "presidential";
  zones?: string;
  code?: string;
}) {
  return beginPayment({ data: { ...body, origin: window.location.origin } }).then((result) => {
    window.location.assign(result.url);
  });
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1 text-xs text-muted">
      {label}
      <input value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} />
    </label>
  );
}

function When({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1 text-xs text-muted">
      {label}
      <input type="datetime-local" value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} style={{ colorScheme: "dark" }} />
    </label>
  );
}
