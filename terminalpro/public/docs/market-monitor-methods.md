# Market Monitor calculations and evidence

**Proposed method revision 1 for review.** This is the numerical contract for the [three screen references](market-monitor.md). The examples use synthetic observations. They establish expected behavior for tests. The production view requires provider observations and a reviewed calculation path.

## 1. Identify the observation

Capture the provider, originating institution, operation, field and revision. Retain the exact decimal value, unit, scale, currency, instrument type and identity, observed date or instant, time zone, published time when supplied and acquisition instant. Preserve the requested start, end and cutoff.

- For an economic series, add frequency, seasonal adjustment, release period, vintage when available and the source convention.
- For a listing, add exchange, share class where applicable, trading session, quote currency, adjustment basis and whether the price is a close, trade or indicative quote.
- For a contract, add exchange, product, month, expiry, quantity unit, multiplier, price quotation and settlement convention. Keep contract size separate from quoted price per unit.

Use the [registered cross-asset identities](reference/cross-asset-inputs.json) only within their verified scope. Require exact identity matches. Retain one identical repeated observation with its receipt references. Quarantine conflicting duplicates until a documented source revision resolves them.

## 2. Establish the eligible dates

1. Preserve date-only observations as dates on the applicable source calendar. Compare actual instants in UTC. Never assign an invented midnight publication.
2. Select the most recent eligible observation on or before the requested end and the cutoff. Exclude observations published after the cutoff from point-in-time results. Require a release or vintage proving what could have been known then. Otherwise label historical data retrospective.
3. For **Δ Prev**, use the preceding expected session or scheduled observation. For **Window**, use the first and last expected observations within the requested inclusive interval. Resolve weekends and holidays with the source calendar. Show both effective dates. Do not silently skip a missing expected endpoint or carry it forward.
4. For a common comparison, resolve the expected endpoints from the intersection of eligible calendars before inspecting values. Require both operands on both dates. Preserve interior gaps. Never compress a weekly release into a daily change.
5. Label an observation stale when the next expected publication plus its documented delay has passed without a new eligible observation. If that schedule is unknown, show observation age and unknown freshness. Exclude stale rows from current rankings. Keep historical closes separate from newer intraday quotes.

## 3. Calculate in the native measure

Let A be the earlier operand and B the later one. Keep exact decimal inputs through subtraction and multiplication. For ratios retain numerator and denominator for independent checking. Display a missing result as a gap with an explicit reason. A measured zero is a value.

| Measure | Formula | Independent worked check |
| --- | --- | --- |
| Rate or quoted spread in percent | Δ bp = 100 × (B − A). For decimal rates multiply by 10,000 instead. | 2.05% → 2.12% gives +7 bp. A decimal pair of 0.0205 and 0.0212 gives the same answer. |
| Nominal term spread | 100 × (long yield % − short yield %) at the same date and basis | 4.42% − 3.94% gives +48 bp. The prior 4.39% − 3.93% gives +46 bp. The spread widened by 2 bp. |
| Index points | B − A in published points | A stress index moving from −0.30 to −0.15 changes by +0.15 points. A negative base makes a percent comparison ineligible. |
| Price or positive index change | 100 × (B ÷ A − 1) | USD 400 → 408 gives +2.00%. USD 75 → 73.50 per barrel gives −2.00%. |
| Indexed price | 100 × price at t ÷ price at common start | 408 ÷ 384 × 100 = 106.25. Its start is 100. |
| Benchmark-relative return | Listing price return % − benchmark price return % | 400 → 408 and 600 → 606 give +2.00% and +1.00%. Difference +1.00 percentage point. |
| Economic release surprise | First published actual − last comparable consensus published strictly before release | 3.2% versus 3.0% gives +0.2 percentage points. Preserve the initial actual separately from a later revision. |
| Calendar spread | Deferred settlement − near settlement in identical quote units | February 73.60 − January 74.00 = −0.40 USD/bbl. Reversing the legs changes the sign. |

Require a positive base for percentage or indexed prices. Preserve a zero or negative observed commodity price. If either price is negative, show the signed native-unit movement and withhold the percentage and indexed comparison. A zero end price with a positive base gives −100%. A missing end price gives no result.

Use split-adjusted, dividend-exclusive closes for the illustrated fund price returns. Label the actual basis for each listing. Reject mixed close and settlement conventions, unmatched corporate-action adjustments and unverified currency conversion. A cross-currency comparison requires the analyst to choose explicitly labeled local-currency returns or a separately verified FX method. Never add native price levels across currencies.

## 4. Build the group view

Freeze the visible membership and horizon for each calculation. Count each eligible identity once. Separate funds, individual listings and cash indices. For the six illustrative stocks, MSFT, NVDA and ADBE advanced, ORCL was unchanged, and AAPL and META declined. The advancing fraction is 3 ÷ 6 = 50%. If one declining row loses its prior close, report 3 advancing, 1 unchanged, 1 declining and 1 excluded. The fraction becomes 3 ÷ 5 = 60%. With zero eligible rows withhold the fraction.

Rank on unrounded same-window returns. Break exact ties by stable listing identity. Compare rounded labels only for display. Name the universe and denominator. For sector area, divide each included nonnegative weight by the positive included sum and report omitted weight separately. Restrict signed heat colors to like units and horizons, with a labeled zero midpoint and explicit missing state.

Plot maturities or expiries as ordered categories with dates and source values. Preserve absent tenors. Display the reported slope and independently constructed slope as distinct series unless their definitions and effective dates agree. Never infer a continuous contract or roll yield from two settlements.

## 5. Show and verify the result

1. Open a row or mark to inspect the two effective source observations, raw values, basis, conversion factors and exclusions. Redact secrets from source requests. Include the revision binding or a controlled snapshot link when source data can change.
2. Display the formula with the actual operands and unit. Preserve the method identifier, version, observation identities, document hash, result revision and run or evaluation identity. Keep input scale, display scale and currency distinct. A million divides base units by 10⁶ and a billion by 10⁹.
3. Independently reconstruct the expected value from the source records. Use **published result minus independent result** as the signed residual. Require zero tolerance for exact differences, dates and counts. Check rational identities by cross multiplication before formatting. For a rounded quotient compare against the independently rounded quotient at the declared precision and require exact equality at that precision.
4. Use half-up rounding for the proposed two-decimal price and percentage labels. Preserve finer provider precision in the inspector. Display basis points at sufficient precision to distinguish a nonzero change from zero. Never rank by rounded labels. Retain the sign of a movement that rounds below the displayed increment.
5. Show arithmetic agreement separately from source validation and data freshness. If an identity, unit, formula, guide or rendered observation disagrees, suppress the affected conclusion, retain the conflicting evidence and record a major defect. Resolving a discrepancy remains an analyst decision.
