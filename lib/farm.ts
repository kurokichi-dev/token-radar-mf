// Farm plans: concrete steps with a cost and a duration, built from what the snapshot knows about a
// protocol (its category, its chains, its size, its age) and nothing it does not. No plan claims a points
// programme or a token exists: each step says what to look for and what it costs to find out.

export interface FarmInput {
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  as_of: string;
}

export interface FarmPlan {
  steps: string[];
  cost_usd: number;
  hours: number;
  weeks: number;
  chain: string;
}

type Kind = 'lend' | 'swap' | 'vault' | 'rwa' | 'perp' | 'chain' | 'cover' | 'generic';

const KIND: Record<string, Kind> = {
  Lending: 'lend',
  'Uncollateralized Lending': 'lend',
  CDP: 'lend',
  'Leveraged Farming': 'lend',
  'Collateral Markets': 'lend',
  Dexs: 'swap',
  'Liquidity Manager': 'swap',
  'DEX Aggregator': 'swap',
  Yield: 'vault',
  'Yield Aggregator': 'vault',
  Farm: 'vault',
  'Basis Trading': 'vault',
  CeDeFi: 'vault',
  'Risk Curators': 'vault',
  'Onchain Capital Allocator': 'vault',
  'Staking Pool': 'vault',
  Restaking: 'vault',
  'Stablecoin Wrapper': 'vault',
  RWA: 'rwa',
  Derivatives: 'perp',
  Options: 'perp',
  Chain: 'chain',
  Payments: 'chain',
  Insurance: 'cover',
  'Governance Incentives': 'cover',
};

/** Rough cost of one transaction in US dollars by chain class: an assumption, stated as one in every plan. */
const TX_USD = { eth: 6, l2: 0.15, sol: 0.02, other: 0.4 };
const L2 = new Set(['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Linea', 'Scroll', 'zkSync Era', 'Blast', 'Mantle', 'Unichain', 'Starknet', 'Mode', 'Manta', 'Ink', 'Soneium', 'Sonic', 'Avalanche', 'BSC', 'Gnosis']);

function chainClass(chain: string): keyof typeof TX_USD {
  if (chain === 'Ethereum') return 'eth';
  if (chain === 'Solana') return 'sol';
  if (L2.has(chain)) return 'l2';
  return 'other';
}

/** The cheapest chain the protocol sits on: farming there costs the least per transaction. */
export function cheapestChain(chains: string[]): string {
  const order = ['sol', 'l2', 'other', 'eth'] as const;
  let best = chains[0] ?? 'Ethereum';
  let rank = 9;
  for (const c of chains) {
    const r = order.indexOf(chainClass(c));
    if (r < rank) {
      rank = r;
      best = c;
    }
  }
  return best;
}

function usd(x: number): string {
  if (x >= 100) return `$${Math.round(x)}`;
  if (x >= 10) return `$${x.toFixed(0)}`;
  return `$${x.toFixed(2)}`;
}

/** Size of the test deposit: small protocols do not need more, large ones are worth a bigger stake of attention. */
function stake(tvl: number): number {
  if (tvl >= 1_000_000_000) return 1000;
  if (tvl >= 250_000_000) return 500;
  if (tvl >= 100_000_000) return 300;
  return 200;
}

/** Weeks worth farming: a young, growing protocol is further from any snapshot of its users than an old, shrinking one. */
function horizon(age: number | null, change: number | null): number {
  let weeks = 6;
  if (age !== null && age < 180) weeks += 2;
  if (age !== null && age > 730) weeks -= 2;
  if (change !== null && change > 10) weeks += 2;
  if (change !== null && change < -10) weeks -= 1;
  return Math.min(10, Math.max(3, weeks));
}

function ageLine(age: number | null): string {
  if (age === null) return 'DefiLlama gives no listing date, so how long it has run without a token is unknown';
  if (age < 120) return `tracked for only ${age} days, so any reward scheme is likely still being designed`;
  if (age < 540) return `tracked for ${age} days with no token recorded`;
  return `tracked for ${Math.round(age / 365 * 10) / 10} years with no token recorded, so a launch is overdue or may never come`;
}

function trendLine(change: number | null): string {
  if (change === null) return 'seven-day TVL change is not reported';
  if (change > 10) return `TVL grew ${change.toFixed(1)}% in seven days, so more farmers are sharing any rewards and early size matters`;
  if (change < -10) return `TVL fell ${Math.abs(change).toFixed(1)}% in seven days, so capital is leaving; size a stake you can exit`;
  return `TVL moved ${change.toFixed(1)}% in seven days, a steady book`;
}

export function farmPlan(p: FarmInput): FarmPlan {
  const kind: Kind = KIND[p.category ?? ''] ?? 'generic';
  const chain = cheapestChain(p.chains);
  const tx = TX_USD[chainClass(chain)];
  const weeks = horizon(p.age_days, p.change_7d);
  const dep = stake(p.tvl_usd);
  const where = p.chains.length > 1 ? `${chain} (the cheapest of its ${p.chains.length} chains)` : chain;
  const steps: string[] = [];
  let txs = 0;
  let hours = 1;

  steps.push(
    `Read ${p.name}'s docs and app for a points, rewards or season page; ${ageLine(p.age_days)}. Free, about 30 minutes. DefiLlama records no token for it, which is not proof none exists, so search its own channels before you commit money.`,
  );
  steps.push(
    `Use a fresh wallet funded for ${where}: bridge or buy about ${usd(dep + 5 * tx + 10)}, enough for the stake below plus roughly ${usd(10 * tx)} of fees (assuming about ${usd(tx)} a transaction there; check live gas first). Two transactions, about 20 minutes.`,
  );
  txs += 2;
  hours += 0.3;

  switch (kind) {
    case 'lend':
      steps.push(`Supply about ${usd(dep)} of the main asset to ${p.name}'s market on ${chain}, then borrow about 25% of it against that collateral. Two to three transactions, about ${usd(3 * tx)} in fees, 15 minutes. Both supplying and borrowing usually count as activity.`);
      steps.push(`Each week repay and re-borrow a small amount, and top up collateral to stay above a 60% safety margin on the liquidation threshold. About 2 transactions a week, ${usd(2 * tx)} a week, 10 minutes. Never borrow near the limit: a price drop can liquidate you.`);
      txs += 3 + 2 * weeks;
      hours += 0.25 + weeks / 6;
      break;
    case 'swap':
      steps.push(`Provide about ${usd(dep)} of liquidity in the deepest pool ${p.name} lists on ${chain}, in a pair of stable or correlated assets to limit impermanent loss. Two to four transactions, about ${usd(4 * tx)} in fees, 20 minutes.`);
      steps.push(`Make 3 to 5 small swaps a week of about ${usd(dep / 10)} each, through ${p.name}'s own interface rather than an aggregator, so the volume is attributed to the protocol. About ${usd(4 * tx)} a week plus swap fees near 0.1% to 0.3%, 15 minutes a week.`);
      txs += 3 + 4 * weeks;
      hours += 0.35 + weeks / 4;
      break;
    case 'vault':
      steps.push(`Deposit about ${usd(dep)} into the largest vault or strategy ${p.name} offers on ${chain}, the one with the most TVL and a stated withdrawal time. Two transactions, about ${usd(2 * tx)} in fees, 15 minutes. Write down the lock-up and any exit fee before you sign.`);
      steps.push(`Every week check the vault's balance and rewards page, claim whatever accrues, and move part of the deposit to a second vault to count as a separate action. About ${usd(2 * tx)} a week, 10 minutes. Note which actions the app labels as eligible.`);
      txs += 2 + 2 * weeks;
      hours += 0.25 + weeks / 6;
      break;
    case 'rwa':
      steps.push(`Check ${p.name}'s eligibility rules first: tokenised real-world assets often need identity checks or are closed to some countries. If your country is allowed and the minimum is near ${usd(dep)}, complete the checks, which take 1 to 3 days and may cost nothing. If not allowed, skip this protocol.`);
      steps.push(`Buy the smallest eligible position (about ${usd(dep)}) through ${p.name} on ${chain}, hold it, and redeem a small slice after two to three weeks to prove the exit works. Two to four transactions, about ${usd(4 * tx)} in fees plus any redemption fee the docs state.`);
      txs += 4;
      hours += 1.5 + weeks / 8;
      break;
    case 'perp':
      steps.push(`Deposit about ${usd(dep)} of margin to ${p.name} on ${chain} and open small positions at 2x leverage or less, in two or three markets. One transaction to deposit, about ${usd(tx)}, 10 minutes. Trading fees near 0.05% to 0.1% of volume are the real cost.`);
      steps.push(`Trade weekly volume of about ${usd(dep * 2)} in hedged pairs (long one market, short a correlated one) so price risk stays small, then close everything each Friday. About ${usd(4 * tx)} a week in gas plus fees, 20 minutes a week. Leverage can liquidate you; stay low.`);
      txs += 1 + 4 * weeks;
      hours += 0.2 + weeks / 3;
      break;
    case 'chain':
      steps.push(`Move about ${usd(dep)} onto ${p.name} through its official bridge or on-ramp, then use two or three apps built on it (a swap, a lender, a name or domain service). Three to five transactions, about ${usd(5 * tx)} in fees, 45 minutes. Bridging can take minutes to hours.`);
      steps.push(`Keep the wallet active weekly: one swap, one deposit or one governance-style vote, about ${usd(3 * tx)} a week, 15 minutes. Chains that later airdrop often count distinct apps used and active weeks, so spread actions rather than repeating one.`);
      txs += 5 + 3 * weeks;
      hours += 0.75 + weeks / 5;
      break;
    case 'cover':
      steps.push(`Read how ${p.name} works and what its users do, then take the smallest real action its app offers on ${chain}, such as buying cover, staking a small amount or casting a vote, about ${usd(Math.min(dep, 100))}. One to three transactions, about ${usd(3 * tx)} in fees, 20 minutes.`);
      steps.push(`Repeat one small action each week and join its community channel to watch for a snapshot or season announcement. About ${usd(tx)} a week, 10 minutes. Niche protocols reward early, loyal users, but there is no promise of any reward.`);
      txs += 3 + weeks;
      hours += 0.35 + weeks / 6;
      break;
    default:
      steps.push(`Open ${p.name}'s app on ${chain} and complete the first core action it offers with about ${usd(Math.min(dep, 150))}, the same action a typical new user takes. One to three transactions, about ${usd(3 * tx)} in fees, 20 minutes. Keep a screenshot of each step.`);
      steps.push(`Repeat the core action weekly and try each other feature once, about ${usd(2 * tx)} a week, 15 minutes. Breadth plus regularity is the pattern most reward schemes score. There is no promise of any reward.`);
      txs += 3 + 2 * weeks;
      hours += 0.35 + weeks / 5;
  }

  if (p.chains.length > 1) {
    const other = p.chains.filter((c) => c !== chain)[0] as string;
    steps.push(`Once, repeat the core action with a small amount (about ${usd(dep / 4)}) on a second chain, ${other}, so activity is spread over more than one deployment. Costs about ${usd(3 * TX_USD[chainClass(other)])} in fees and 15 minutes; skip it if fees there exceed 10% of the amount.`);
    txs += 3;
    hours += 0.25;
  }

  steps.push(`${trendLine(p.change_7d)}. Plan ${weeks} weeks of activity, and check the app and its social channels after each one for a rewards page; if none appears by week ${Math.min(weeks, 4)}, stop adding money and only keep what you can withdraw.`);
  steps.push(`Exit plan: withdraw everything after ${weeks} weeks, or earlier on any hack report, depeg or paused contract. Total estimate for the whole plan: about ${usd(Math.round(txs) * tx)} in gas and ${Math.round(hours * 10) / 10} hours of work, with ${usd(dep)} at smart-contract risk the whole time. An estimate, not a promise of return.`);

  return { steps, cost_usd: Math.round(txs * tx * 100) / 100, hours: Math.round(hours * 10) / 10, weeks, chain };
}
