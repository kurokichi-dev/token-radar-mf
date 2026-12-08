# token-radar-mf

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kurokichi-dev/token-radar-mf/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kurokichi-dev/token-radar-mf/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty. It reads a sealed DefiLlama snapshot, finds the protocols that record no token (and are not wrapped, staked, bridged or exchange products), ranks them by an implied value derived from the snapshot's own figures, and ships a static dashboard with a board, a detail view per protocol and a filter, each row with a costed farm plan.

## How the value is built

`implied value = TVL x peer multiple x growth x tenure x reach` (see `lib/model.ts`)

- **Peer multiple**: median market cap over TVL of protocols in the same category whose token already trades, shrunk in log space toward the all-category median when the category has few peers.
- **Growth**: seven-day TVL change, squashed with tanh so one hot week cannot dominate.
- **Tenure**: days DefiLlama has tracked the protocol with no token, on a log curve.
- **Reach**: a small bonus per extra chain.

No protocol is named in the code. The watchlist is always covered; the rest of the board is every other pre-token protocol the rule leaves in. Farm plans (`lib/farm.ts`) give concrete steps with a stake, fees, time and an exit rule, built from the protocol's category, chains, size and age.

The board describes what a token could be worth if the record stayed as it is. It does not predict whether or when a token launches, and "records no token" means DefiLlama lists none, not that none exists.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

Node 22.18 or later, standard library only, no network. Open `out/dashboard/index.html` in a browser.

---

<sub>Entered on [make.fun](https://make.fun/?ref=21p0qrxt&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
