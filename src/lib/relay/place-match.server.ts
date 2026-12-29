import { readFile } from "node:fs/promises";
import { join } from "node:path";

type Named = { code: string; name: string };
type Lga = Named & { state: string };
type Ward = Named & { state: string; lga: string };

function norm(value: string) {
  return value.toUpperCase().replace(/\bSTATE\b/g, "").replace(/[^A-Z0-9]/g, "");
}

function best<T extends { name: string }>(hints: string[], rows: T[]) {
  let winner: { row: T; score: number } | null = null;
  for (const hint of hints) {
    const target = norm(hint);
    if (target.length < 3) continue;
    for (const row of rows) {
      const name = norm(row.name);
      if (!name) continue;
      let score = 0;
      if (name === target) score = 100;
      else if (name.includes(target) || target.includes(name)) score = 80;
      if (!winner || score > winner.score) winner = { row, score };
    }
  }
  return winner && winner.score >= 80 ? winner.row : null;
}

async function readJson<T>(name: string): Promise<T> {
  const text = await readFile(join(process.cwd(), "public", "jurisdictions", name), "utf8");
  return JSON.parse(text) as T;
}

export async function placeFromCoordinates(lat: number, lng: number) {
  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&addressdetails=1&zoom=18`,
    { headers: { accept: "application/json", "user-agent": "ElectionRelay/1.0 (control desk)" } },
  );
  if (!response.ok) throw new Error("This location could not be looked up.");
  const body = (await response.json()) as { address?: Record<string, string> };
  const address = body.address ?? {};
  const country = `${address.country_code ?? ""} ${address.country ?? ""}`;
  if (country.trim() && !/\bng\b|nigeria/i.test(country)) {
    return { unit: "", note: "This location is outside Nigeria." };
  }
  const blob = `${address.state ?? ""} ${address.city ?? ""} ${address.state_district ?? ""}`;
  const stateHint = /federal capital|abuja|\bfct\b/i.test(blob) ? "FCT" : (address.state ?? "").replace(/ state$/i, "");
  const states = await readJson<Named[]>("states.json");
  const state = best([stateHint], states);
  if (!state) return { unit: "", note: "The state could not be matched. Choose it from the list." };
  const lgas = (await readJson<Lga[]>("lgas.json")).filter((row) => row.state === state.code);
  const lga = best([address.county, address.city, address.municipality, address.town, address.state_district].filter(Boolean) as string[], lgas);
  if (!lga) return { unit: state.code, note: "The state was filled. Choose the LGA." };
  const wards = (await readJson<Ward[]>("wards.json")).filter((row) => row.state === state.code && row.lga === lga.code);
  const wardHints = [address.suburb, address.quarter, address.neighbourhood, address.city_district, address.village, address.hamlet].filter(Boolean) as string[];
  const ward = best(wardHints, wards);
  if (!ward) return { unit: `${state.code}/${lga.code}`, note: "State and LGA were filled. Choose the ward." };
  const units = await readJson<Record<string, [string, string][]>>(`pu/${state.code}.json`);
  const list = units[`${state.code}/${lga.code}/${ward.code}`] ?? [];
  const named = list.map(([code, name]) => ({ code, name }));
  const pu = best([...wardHints, address.road, address.display_name].filter(Boolean) as string[], named) ?? named[0];
  if (!pu) return { unit: `${state.code}/${lga.code}/${ward.code}`, note: "The ward was filled. Choose the polling unit." };
  return { unit: `${state.code}/${lga.code}/${ward.code}/${pu.code}`, note: "Filled from this location." };
}
