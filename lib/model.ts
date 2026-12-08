// Value model for the launch radar. Everything here is derived from the sealed snapshot:
// no protocol is named anywhere in this file, so the board follows the data, not a list.
//
// implied_value = TVL x peer_multiple x growth_mult x tenure_mult x reach_mult
//   peer_multiple : median (token market cap / TVL) of protocols in the same category whose token
//                   already trades, shrunk (in log space) toward the all-category median when the category is thin.
//   growth_mult   : seven-day TVL change, squashed so one hot week cannot dominate.
//   tenure_mult   : days DefiLlama has tracked the protocol with no token (pent-up users).
//   reach_mult    : how many chains the TVL sits on (wider distribution of future claimants).

import { farmPlan } from './farm.ts';

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'peer-multiple-1';
export const SHRINK_K = 6; // pseudo-observations pulling a thin category toward the global median, in log space
export const GROWTH_SCALE = 30; // per cent of seven-day change at which the growth term is about 76% saturated
export const GROWTH_SPAN = 0.5; // growth_mult spans 1 -/+ this
export const TENURE_MIN = 0.8;
export const TENURE_MAX = 1.2;
export const TENURE_HALF_DAYS = 120;
export const TENURE_FULL_DAYS = 900;
export const REACH_STEP = 0.04;
export const REACH_CAP_CHAINS = 6;
export const RATIO_MIN = 0.01;
export const RATIO_MAX = 5;

const NOT_A_LAUNCH = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
const VERSION_END = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!raw || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist) || typeof raw.as_of !== 'string') {
    throw new Error('snapshot: expected as_of, protocols[] and watchlist[]');
  }
  return raw;
}

/** True when DefiLlama records a token for the protocol. */
export function recordsToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || (p.mcap_usd !== null && p.mcap_usd > 0);
}

/** True when the protocol is a wrapped, staked, bridged or exchange product, or a versioned fork: not a launch of its own. */
export function isDerivativeProduct(p: Protocol): boolean {
  if (p.category !== null && NOT_A_LAUNCH.has(p.category)) return true;
  return VERSION_END.test(p.name) || WRAPPED_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name);
}

/** The pre-token protocols the board may rank: no token recorded, not a derivative product. */
export function isCandidate(p: Protocol): boolean {
  return !recordsToken(p) && !isDerivativeProduct(p) && p.tvl_usd > 0;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((a - b) / 86_400_000));
}

function median(values: number[]): number {
  const s = [...values].sort((x, y) => x - y);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export interface CategoryMultiple {
  category: string;
  peers: number;
  median_ratio: number | null;
  used_ratio: number;
}

export interface Multiples {
  global: number;
  global_peers: number;
  byCategory: Map<string, CategoryMultiple>;
}

/** Market-cap-to-TVL ratios of the protocols whose token already trades, per category, shrunk toward the global median. */
export function peerMultiples(snapshot: Snapshot): Multiples {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const r = Math.min(RATIO_MAX, Math.max(RATIO_MIN, p.mcap_usd / p.tvl_usd));
    all.push(r);
    const c = p.category ?? 'Uncategorised';
    const list = ratios.get(c);
    if (list === undefined) ratios.set(c, [r]);
    else list.push(r);
  }
  const global = all.length > 0 ? median(all) : 0.2;
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, list] of ratios) {
    const m = median(list);
    byCategory.set(category, { category, peers: list.length, median_ratio: m, used_ratio: Math.exp((list.length * Math.log(m) + SHRINK_K * Math.log(global)) / (list.length + SHRINK_K)) });
  }
  return { global, global_peers: all.length, byCategory };
}

export function multipleFor(category: string | null, multiples: Multiples): CategoryMultiple {
  const key = category ?? 'Uncategorised';
  return multiples.byCategory.get(key) ?? { category: key, peers: 0, median_ratio: null, used_ratio: multiples.global };
}

export function growthMult(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  return 1 + GROWTH_SPAN * Math.tanh(change7d / GROWTH_SCALE);
}

export function tenureMult(days: number | null): number {
  if (days === null) return TENURE_MIN;
  const t = Math.min(1, Math.log(1 + days / TENURE_HALF_DAYS) / Math.log(1 + TENURE_FULL_DAYS / TENURE_HALF_DAYS));
  return TENURE_MIN + (TENURE_MAX - TENURE_MIN) * t;
}

export function reachMult(chains: number): number {
  return 1 + REACH_STEP * Math.min(Math.max(chains - 1, 0), REACH_CAP_CHAINS - 1);
}

export type Confidence = 'high' | 'medium' | 'low';

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  multiple: number;
  peers: number;
  growth_mult: number;
  tenure_mult: number;
  reach_mult: number;
  confidence: Confidence;
  farm_cost_usd: number;
  farm_hours: number;
  farm_weeks: number;
  farm_chain: string;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  symbol: string | null;
}

export interface RadarData {
  model: string;
  as_of: string;
  source: string;
  floor_usd: number;
  protocols_total: number;
  watchlist_size: number;
  global_ratio: number;
  global_peers: number;
  constants: Record<string, number>;
  multiples: CategoryMultiple[];
  rows: BoardRow[];
  live: LiveRow[];
  live_total: number;
  set_aside: { derivative: number; with_token: number };
}

function confidenceOf(peers: number, age: number | null, change: number | null): Confidence {
  const known = (age !== null ? 1 : 0) + (change !== null ? 1 : 0);
  if (peers >= 8 && known === 2) return 'high';
  if (peers >= 4 && known >= 1) return 'medium';
  return 'low';
}

/** Score every candidate (the watchlist always, plus every other pre-token protocol), rank them, attach a farm plan. */
export function buildRadar(snapshot: Snapshot): RadarData {
  const multiples = peerMultiples(snapshot);
  const watch = new Set(snapshot.watchlist);
  const picked = snapshot.protocols.filter((p) => watch.has(p.slug) || isCandidate(p));
  const scored = picked.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const m = multipleFor(p.category, multiples);
    const g = growthMult(p.change_7d);
    const t = tenureMult(age);
    const r = reachMult(p.chains.length);
    const implied = Math.max(1, Math.round(p.tvl_usd * m.used_ratio * g * t * r));
    return { p, age, m, g, t, r, implied };
  });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

  const rows: BoardRow[] = scored.map((s, i) => {
    const plan = farmPlan({ name: s.p.name, category: s.p.category, chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, age_days: s.age, as_of: snapshot.as_of });
    return {
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      implied_value_usd: s.implied,
      farm_steps: plan.steps,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      on_watchlist: watch.has(s.p.slug),
      multiple: round(s.m.used_ratio, 4),
      peers: s.m.peers,
      growth_mult: round(s.g, 4),
      tenure_mult: round(s.t, 4),
      reach_mult: round(s.r, 4),
      confidence: confidenceOf(s.m.peers, s.age, s.p.change_7d),
      farm_cost_usd: plan.cost_usd,
      farm_hours: plan.hours,
      farm_weeks: plan.weeks,
      farm_chain: plan.chain,
    };
  });

  const withToken = snapshot.protocols.filter((p) => recordsToken(p));
  const live: LiveRow[] = withToken
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd as number, ratio: round((p.mcap_usd as number) / Math.max(1, p.tvl_usd), 4), symbol: p.symbol }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 40);

  return {
    model: MODEL_VERSION,
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    protocols_total: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    global_ratio: round(multiples.global, 4),
    global_peers: multiples.global_peers,
    constants: {
      shrink_k: SHRINK_K,
      growth_scale: GROWTH_SCALE,
      growth_span: GROWTH_SPAN,
      tenure_min: TENURE_MIN,
      tenure_max: TENURE_MAX,
      tenure_half_days: TENURE_HALF_DAYS,
      tenure_full_days: TENURE_FULL_DAYS,
      reach_step: REACH_STEP,
      reach_cap_chains: REACH_CAP_CHAINS,
    },
    multiples: [...multiples.byCategory.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)).map((c) => ({ ...c, median_ratio: c.median_ratio === null ? null : round(c.median_ratio, 4), used_ratio: round(c.used_ratio, 4) })),
    rows,
    live,
    live_total: withToken.length,
    set_aside: { derivative: snapshot.protocols.filter((p) => !recordsToken(p) && isDerivativeProduct(p)).length, with_token: withToken.length },
  };
}

function round(x: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

/** The gate's own board rules, checked before anything is written: null when the board passes. */
export function boardIssue(rows: BoardRow[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `${rows.length} rows: need 100 to 4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let flat = true;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (!known.has(r.slug)) return `slug ${r.slug} is not in the snapshot`;
    if (seen.has(r.slug)) return `slug ${r.slug} appears twice`;
    seen.add(r.slug);
    if (r.name.trim() === '') return `row ${r.slug} has no name`;
    if (r.rank !== i + 1) return `rank ${r.rank} at position ${i + 1}`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14) return `${r.slug}: implied value out of range`;
    if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) return `${r.slug}: value rises with rank`;
    if (i > 0 && r.implied_value_usd !== rows[0]!.implied_value_usd) flat = false;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug}: a farm step is ${s.trim().length} characters`;
  }
  if (flat) return 'every implied value is the same';
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} is missing`;
  if (rows.filter((r) => !r.on_watchlist).length < 60) return 'fewer than 60 rows outside the watchlist';
  return null;
}

/** The text of data.js: the dashboard reads window.RADAR from it and needs no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
