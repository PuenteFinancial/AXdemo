/**
 * Made-up rating model for the fictional Acme Renters Insurance.
 * Numbers are invented for the demo and mean nothing about real premiums.
 *
 * estimate(): range from non-PII inputs only (what the agent lane returns)
 * firmPrice(): the "real" price shown at the end of the human flow. It adds
 *   an undisclosed underwriting factor (stands in for things like a
 *   credit-based insurance score) that keeps it inside the estimate range.
 */
export interface QuoteInputs {
  zip: string;
  unitType: "apartment" | "condo" | "house" | "townhouse";
  personalProperty: number; // dollars of contents coverage
  liability: 100000 | 300000 | 500000;
  deductible: 250 | 500 | 1000 | 2500;
  pets: "none" | "cat" | "dog";
  priorClaims: number; // last 5 years, 0-3
  roommates: number; // 0-4
  yearBuilt?: number;
}

export const DEFAULT_INPUTS: QuoteInputs = {
  zip: "",
  unitType: "apartment",
  personalProperty: 30000,
  liability: 100000,
  deductible: 500,
  pets: "none",
  priorClaims: 0,
  roommates: 0,
};

export const FIELD_DOCS: Record<keyof QuoteInputs, string> = {
  zip: "5-digit US ZIP code of the rental (required)",
  unitType: "apartment | condo | house | townhouse (default apartment)",
  personalProperty: "contents coverage in dollars, 10000-150000 (default 30000)",
  liability: "100000 | 300000 | 500000 (default 100000)",
  deductible: "250 | 500 | 1000 | 2500 (default 500)",
  pets: "none | cat | dog (default none)",
  priorClaims: "renters/home claims in the last 5 years, 0-3 (default 0)",
  roommates: "unrelated roommates on the lease, 0-4 (default 0)",
  yearBuilt: "optional, year the building was built",
};

// Regional factor by first ZIP digit (invented).
const REGION = [1.12, 1.18, 1.0, 1.25, 0.92, 0.88, 1.05, 1.15, 0.95, 1.2];

export type ParseResult = { ok: true; inputs: QuoteInputs } | { ok: false; errors: string[] };

/** Parse from query params / JSON. Rejects anything that looks like PII. */
export function parseInputs(src: Record<string, unknown>): ParseResult {
  const errors: string[] = [];
  const PII_KEYS = /name|email|phone|dob|birth|ssn|address|street|license/i;
  const pii = Object.keys(src).filter((k) => PII_KEYS.test(k));
  if (pii.length) errors.push(`Do not send personal data (${pii.join(", ")}). Estimates need none.`);

  const get = (k: string) => {
    const v = src[k] ?? src[k.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())];
    return v === undefined || v === null || v === "" ? undefined : String(v);
  };
  const zip = get("zip") ?? "";
  if (!/^\d{5}$/.test(zip)) errors.push("zip must be a 5-digit US ZIP code");

  const pick = <T extends string | number>(k: string, allowed: readonly T[], dflt: T): T => {
    const raw = get(k);
    if (raw === undefined) return dflt;
    const val = (typeof dflt === "number" ? Number(raw) : raw) as T;
    if (!allowed.includes(val)) errors.push(`${k} must be one of ${allowed.join(", ")}`);
    return val;
  };
  const num = (k: string, min: number, max: number, dflt: number) => {
    const raw = get(k);
    if (raw === undefined) return dflt;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) errors.push(`${k} must be between ${min} and ${max}`);
    return n;
  };

  const inputs: QuoteInputs = {
    zip,
    unitType: pick("unitType", ["apartment", "condo", "house", "townhouse"] as const, "apartment"),
    personalProperty: Math.round(num("personalProperty", 10000, 150000, 30000) / 1000) * 1000,
    liability: pick("liability", [100000, 300000, 500000] as const, 100000),
    deductible: pick("deductible", [250, 500, 1000, 2500] as const, 500),
    pets: pick("pets", ["none", "cat", "dog"] as const, "none"),
    priorClaims: num("priorClaims", 0, 3, 0),
    roommates: num("roommates", 0, 4, 0),
  };
  const yb = get("yearBuilt");
  if (yb !== undefined) inputs.yearBuilt = num("yearBuilt", 1800, new Date().getFullYear(), 2000);

  return errors.length ? { ok: false, errors } : { ok: true, inputs };
}

function monthlyMid(i: QuoteInputs): number {
  let m = 6 + (i.personalProperty / 1000) * 0.28;
  m += { 100000: 2, 300000: 3.5, 500000: 5 }[i.liability];
  m *= { 250: 1.15, 500: 1, 1000: 0.88, 2500: 0.75 }[i.deductible];
  m *= { apartment: 1, condo: 0.95, house: 1.12, townhouse: 1.05 }[i.unitType];
  m *= REGION[Number(i.zip[0] ?? 2)] ?? 1;
  if (i.pets === "dog") m += 2.5;
  m *= 1 + 0.18 * i.priorClaims;
  m *= 1 + 0.05 * i.roommates;
  if (i.yearBuilt && i.yearBuilt < 1960) m *= 1.08;
  return m;
}

export interface Estimate {
  monthlyLow: number;
  monthlyHigh: number;
  annualLow: number;
  annualHigh: number;
  currency: "USD";
  assumptions: string[];
}

export function estimate(i: QuoteInputs): Estimate {
  const mid = monthlyMid(i);
  const lo = Math.floor(mid * 0.85);
  const hi = Math.ceil(mid * 1.15);
  return {
    monthlyLow: lo,
    monthlyHigh: hi,
    annualLow: lo * 12,
    annualHigh: hi * 12,
    currency: "USD",
    assumptions: [
      "Range before underwriting. The final price depends on details only the person can confirm.",
      "Fictional insurer and invented rates: this is a demo.",
    ],
  };
}

/** Deterministic pseudo-underwriting factor in [0.88, 1.12]. */
export function firmPrice(i: QuoteInputs): number {
  const key = JSON.stringify(i);
  let h = 2166136261;
  for (let c = 0; c < key.length; c++) h = Math.imul(h ^ key.charCodeAt(c), 16777619);
  const f = 0.88 + ((h >>> 0) % 1000) / 1000 * 0.24;
  return Math.round(monthlyMid(i) * f * 100) / 100;
}
