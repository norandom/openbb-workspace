import { z } from "zod";
import { decimal, exact } from "./amounts";
import type { Display } from "./display";
import type { Group } from "./equityRows";
import { instrumentLabel } from "./Tables";
import type { ViewInput } from "./view";

export type VerifiedSectors = {
  evaluationId: string;
  receipt: string;
  classificationDate: string;
  measure: string;
  weights: readonly { instrument: string; sector: string | null; amount: string }[];
};
export function sectorMap(
  input: ViewInput,
  group: Group,
  ranks: Display[],
  data?: VerifiedSectors,
) {
  if (
    !data ||
    data.evaluationId !== input.snapshot.evaluation_id ||
    !input.snapshot.receipts.some((receipt) => receipt.key === data.receipt) ||
    !data.measure.trim() ||
    !z.iso.date().safeParse(data.classificationDate).success ||
    data.classificationDate > group.end
  )
    return null;
  const { weights } = data;
  if (
    weights.length !== group.members.length ||
    new Set(weights.map((w) => w.instrument)).size !== weights.length ||
    weights.some(
      (w) =>
        !group.members.includes(w.instrument) ||
        !/^\d{1,128}(\.\d{1,128})?$/.test(w.amount),
    )
  )
    return null;
  const scale = weights.reduce((max, w) => {
    const { d } = exact(w.amount);
    return d > max ? d : max;
  }, 1n);
  let omitted = 0n;
  const tiles = weights
    .flatMap(({ instrument, sector, amount }) => {
      const { n, d } = exact(amount);
      const weight = n * (scale / d);
      const rank = ranks.find((r) => r.mark.instrument === instrument);
      if (!rank || !sector?.trim()) {
        omitted += weight;
        return [];
      }
      return weight ? [{ sector, rank, weight, instrument }] : [];
    })
    .sort((a, b) => a.sector.localeCompare(b.sector));
  const total = tiles.reduce((v, t) => v + t.weight, 0n);
  if (!total) return null;
  return (
    <div>
      Area · {data.measure} · Color · {group.horizon} return · Classified{" "}
      {data.classificationDate} · Excluded weight {decimal({ n: omitted, d: scale })}
      <div className="equity-map">
        {tiles.map(({ sector, rank, weight, instrument }) => (
          <button
            type="button"
            key={instrument}
            data-rank={rank.direction}
            style={{ width: `${(Number(weight) / Number(total)) * 100}%` }}
            title={`${sector} · ${instrument} · ${rank.label}%`}
            onClick={() => input.inspect(rank)}
          >
            {sector} · {instrumentLabel(instrument)} {rank.label}%
          </button>
        ))}
      </div>
    </div>
  );
}
