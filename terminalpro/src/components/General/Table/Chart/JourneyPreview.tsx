import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "~/components/ds/atoms/Button";
import { ReportingProxy } from "~/components/Widgets/Monitor/ReportingProxy";
import type {
  Choice,
  ConfirmedPlan,
  Definition,
  Inputs,
  Plan,
  Selection,
} from "~/lib/exploration/journey/types";
import { monitorTransport } from "~/lib/monitor/transport";
import { useAuthStore } from "~/lib/state/auth";
import type { Planner } from "./JourneyMenu";

export function displayValue(value: unknown): string {
  if (value == null) return "—";
  if (typeof value !== "object") return String(value);
  if ("symbol" in value && "venue" in value && "listingId" in value)
    return [value.symbol, value.venue, value.listingId].join(" · ");
  if ("seriesKey" in value && "institution" in value)
    return [value.seriesKey, value.institution].join(" · ");
  if ("start" in value && "end" in value)
    return [value.start ?? "—", value.end ?? "—"].join(" – ");
  return "—";
}
type Props = {
  choice: Choice;
  source: Selection;
  transfer: Planner;
  definition?: Definition;
  confirm: (plan: ConfirmedPlan) => void;
  back: () => void;
  cancel: () => void;
  initialEdits?: Inputs;
};
type EditProps = {
  plan: Plan;
  definition?: Definition;
  edits: Inputs;
  edit: (value: Inputs) => void;
};
function Controls({ plan, definition, edits, edit }: EditProps) {
  const fiscalControls =
    definition?.parameters
      .filter((p) => ["period", "ttm"].includes(p.name))
      .map((p) => p.name) ?? [];
  const keys = new Set([...fiscalControls, ...plan.missing, ...Object.keys(edits)]);
  const window = edits.window ?? plan.inputs.window;
  const resolve = monitorTransport(() => useAuthStore.getState().user?.token).resolve;
  return (
    <>
      {[...keys].map((key) => {
        if (key === "proxy")
          return (
            <ReportingProxy
              key={key}
              resolve={resolve}
              apply={(c) =>
                edit({
                  ...edits,
                  proxy: {
                    kind: "listing",
                    provider: "fmp",
                    symbol: c.symbol,
                    venue: c.key.split(":")[1],
                    listingId: c.key,
                  },
                })
              }
            />
          );
        if (key === "window")
          return (
            <fieldset key={key}>
              <legend>Date window</legend>
              {(["start", "end"] as const).map((day) => (
                <label key={day}>
                  {day}
                  <input
                    type="date"
                    value={window?.[day] ?? ""}
                    onChange={(e) =>
                      edit({
                        ...edits,
                        window: {
                          start: window?.start ?? null,
                          end: window?.end ?? null,
                          [day]: e.target.value || null,
                        },
                      })
                    }
                  />
                </label>
              ))}
            </fieldset>
          );
        const parameter = definition?.parameters.find((p) => p.name === key);
        if (!parameter) return null;
        const label = key.charAt(0).toUpperCase() + key.slice(1);
        const value = edits[key as keyof Inputs] ?? plan.inputs[key as keyof Inputs];
        if (parameter.type === "boolean")
          return (
            <label key={key}>
              {label}
              <input
                type="checkbox"
                checked={value === true}
                onChange={(event) => edit({ ...edits, [key]: event.target.checked })}
              />
            </label>
          );
        return (
          <label key={key}>
            {label}
            {parameter.allowed ? (
              <select
                value={value == null ? "" : String(value)}
                onChange={(e) =>
                  edit({
                    ...edits,
                    [key]:
                      parameter.allowed?.find((v) => String(v) === e.target.value) ??
                      null,
                  })
                }
              >
                <option value="">Select</option>
                {parameter.allowed.map((v) => (
                  <option key={String(v)} value={String(v)}>
                    {String(v)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={parameter.type === "number" ? "number" : "text"}
                value={value == null ? "" : String(value)}
                onChange={(e) =>
                  edit({
                    ...edits,
                    [key]: !e.target.value
                      ? null
                      : parameter.type === "number"
                        ? Number(e.target.value)
                        : e.target.value,
                  })
                }
              />
            )}
          </label>
        );
      })}
    </>
  );
}
export function JourneyPreview({
  source,
  choice,
  transfer,
  definition,
  confirm,
  back,
  cancel,
  initialEdits = {},
}: Props) {
  const [edits, setEdits] = useState<Inputs>(initialEdits);
  const [result, preview] = useState(() =>
    transfer.preview(source, choice, initialEdits),
  );
  const [initial] = useState(result);
  const [message, report] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);
  function edit(values: Inputs) {
    setEdits(values);
    preview(transfer.preview(source, choice, values));
    report("");
  }
  function apply() {
    if (!result.ok) return;
    const checked = transfer.confirm(result.value);
    if (checked.ok) confirm(checked.value);
    else
      report("The plan or access changed. Choose the destination again to review it.");
  }
  return (
    <section
      aria-label="Transfer preview"
      className="qopenbb-journey-picker grid gap-2 rounded border border-surface-divider bg-tab-group-bg p-2.5"
    >
      <h3 ref={heading} tabIndex={-1}>
        {choice.title}
      </h3>
      {result.ok ? (
        <>
          <p>
            {result.value.acquisition === "reuse"
              ? "Reuse selected observations"
              : "Request different data"}
          </p>
          <details>
            <summary className="cursor-pointer">Transfer details</summary>
            <dl>
              {result.value.changes.map((c) => (
                <div key={c.key}>
                  <dt>
                    {c.key} · {c.disposition}
                  </dt>
                  <dd>
                    {displayValue(c.before)}
                    {c.disposition !== "retained" && <> → {displayValue(c.after)}</>}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      ) : (
        <p role="alert">Cannot preview these inputs ({result.reason}).</p>
      )}
      {initial.ok && (
        <Controls
          plan={initial.value}
          definition={definition}
          edits={edits}
          edit={edit}
        />
      )}
      {result.ok && !!result.value.missing.length && (
        <p>Required inputs · {result.value.missing.join(", ")}</p>
      )}
      {message && <p role="alert">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={back}>
          Destinations
        </Button>
        <Button
          size="sm"
          type="button"
          onClick={apply}
          disabled={!result.ok || !!result.value.missing.length}
        >
          Confirm and open
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
