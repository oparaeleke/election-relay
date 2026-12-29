export const ZONES = [
  { id: "north-west", name: "North West", states: ["17", "18", "19", "20", "21", "33", "36"] },
  { id: "north-east", name: "North East", states: ["02", "05", "08", "15", "34", "35"] },
  { id: "north-central", name: "North Central", states: ["07", "22", "23", "25", "26", "31", "37"] },
  { id: "south-west", name: "South West", states: ["13", "24", "27", "28", "29", "30"] },
  { id: "south-east", name: "South East", states: ["01", "04", "11", "14", "16"] },
  { id: "south-south", name: "South South", states: ["03", "06", "09", "10", "12", "32"] },
] as const;

export type ZoneId = (typeof ZONES)[number]["id"];

export const PLANS = [
  { id: "basic", name: "Basic Activation", naira: 3_000, coverage: "Your LGA" },
  { id: "state", name: "Next Level", naira: 10_000, coverage: "Your state only" },
  { id: "zone", name: "Elevated Unicorn", naira: 25_000, coverage: "Your geo-zone" },
  { id: "zones", name: "People's Favorite", naira: 50_000, coverage: "Two geo-zones" },
  { id: "country", name: "Tier 1", naira: 100_000, coverage: "Whole country. 25% discount reseller code" },
  { id: "extra", name: "Tier 1 Citizens Extra", naira: 500_000, coverage: "Whole country. Priority support. 25% discount reseller code" },
  { id: "presidential", name: "Presidential, PAs and Levels", naira: 1_000_000, coverage: "Whole country. Highest priority support. 25% discount reseller code" },
] as const;

export const RESELLER_PLANS = ["country", "extra", "presidential"] as const;
export const RESELLER_DISCOUNT = 25;

export function isResellerPlan(plan: string) {
  return (RESELLER_PLANS as readonly string[]).includes(plan);
}

export type PlanId = (typeof PLANS)[number]["id"];

export function planById(id: string) {
  return PLANS.find((plan) => plan.id === id) ?? null;
}

export function zoneOfState(stateCode: string) {
  return ZONES.find((zone) => (zone.states as readonly string[]).includes(stateCode)) ?? null;
}

export function stateOfUnit(pollingUnitId: string) {
  return pollingUnitId.split("/")[0] ?? "";
}

export function lgaOfUnit(pollingUnitId: string) {
  const parts = pollingUnitId.split("/");
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : "";
}

export function coversPlace(plan: string, homeUnit: string, zoneList: string, targetUnit: string) {
  if (!homeUnit || !targetUnit) return false;
  if (plan === "country" || plan === "extra" || plan === "presidential") return true;
  if (plan === "basic") return lgaOfUnit(homeUnit) !== "" && lgaOfUnit(homeUnit) === lgaOfUnit(targetUnit);
  if (plan === "state") return stateOfUnit(homeUnit) !== "" && stateOfUnit(homeUnit) === stateOfUnit(targetUnit);
  const homeZone = zoneOfState(stateOfUnit(homeUnit))?.id ?? "";
  const targetZone = zoneOfState(stateOfUnit(targetUnit))?.id ?? "";
  if (!targetZone) return false;
  if (plan === "zone") return homeZone !== "" && homeZone === targetZone;
  if (plan === "zones") {
    const allowed = zoneList.split(",").map((item) => item.trim()).filter(Boolean);
    return allowed.includes(targetZone);
  }
  return false;
}
