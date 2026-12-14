import type { InvestigationRecipe, RecipeChart, RecipeSource } from "../recipe";
import type { ResearchWidget } from "../research";
import type { ObservationRef, SelectionView } from "../selection";

export type { ObservationRef, SelectionView } from "../selection";

export type Listing = Readonly<{
  kind: "listing";
  provider: "fmp";
  symbol: string;
  venue: string;
  listingId: string;
}>;

export type Series = Readonly<{
  kind: "series";
  institution: string;
  dataset: string;
  seriesKey: string;
}>;

export type Subject = Listing | Series;
export type Window = Readonly<{ start: string | null; end: string | null }>;
type FredSource = Extract<RecipeSource, { widget: "economy_fred_series_fred_obb" }>;

// Omitted keys are unmapped. Null records an explicitly missing or dropped value.
export type Inputs = Readonly<{
  window?: Window | null;
  cutoff?: string | null;
  benchmark?: Subject | null;
  proxy?: Listing | null;
  provider?: "fred" | "fmp" | null;
  frequency?: string | null;
  interval?: string | null;
  basis?: string | null;
  adjustment?: string | null;
  unit?: string | null;
  currency?: string | null;
  scale?: string | null;
  period?: "annual" | "quarter" | "fy" | "q1" | "q2" | "q3" | "q4" | "ttm" | null;
  limit?: number | null;
  page?: number | null;
  ttm?: string | null;
  aggregation_method?: FredSource["aggregation_method"];
  transform?: FredSource["transform"];
  use_cache?: boolean | null;
}>;

export type StampMetadata = Readonly<{
  source: string;
  dataset: string;
  revision: string | null;
  coverage: Window;
  cutoff: string | null;
  // Historical availability needs upstream proof independently of the requested cutoff.
  availableAsOf: string | null;
}>;

export type Stamp = StampMetadata & Readonly<{ rows: readonly ObservationRef[] }>;

export type Selection = Readonly<{
  origin: "watchlist-row" | "table-row" | "mark" | "range";
  subject: Subject;
  field: string;
  period: Window;
  rows: readonly ObservationRef[];
  stamp: Stamp;
  inputs: Inputs;
}>;

export type DestinationId =
  | "qopenbb_market_monitor"
  | "equity_price_historical_fmp_obb"
  | "news_company_fmp_obb"
  | "equity_fundamental_income_fmp_obb"
  | "equity_fundamental_ratios_fmp_obb"
  | "economy_fred_series_fred_obb"
  | "chart-editor"
  | ResearchWidget;

export type Failure =
  | "incompatible"
  | "missing"
  | "denied"
  | "temporary"
  | "changed"
  | "cutoff"
  | "invalid";
export type Result<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; reason: Failure }>;

type ControlValue = string | number | boolean | null;
export type Definition = Readonly<{
  id: string;
  title: string;
  revision: string;
  discoverable: boolean;
  available: boolean;
  parameters: readonly Readonly<{
    name: string;
    type: "string" | "date" | "number" | "boolean";
    required: boolean;
    defaultValue: ControlValue;
    allowed: readonly ControlValue[] | null;
  }>[];
}>;

export type Choice = Readonly<{
  destination: DestinationId;
  title: string;
  unavailableReason: string | null;
  definitionRevision: string | null;
}>;

type TransferValues = Inputs & Readonly<{ subject: Subject; field: string }>;
export type InputChange = {
  [K in keyof TransferValues]-?: Readonly<{
    key: K;
    before: NonNullable<TransferValues[K]> | null;
    after: NonNullable<TransferValues[K]> | null;
    disposition: "retained" | "changed" | "dropped" | "defaulted";
  }>;
}[keyof TransferValues];

export type Plan = Readonly<{
  destination: DestinationId;
  source: Selection;
  subject: Subject;
  field: string | null;
  inputs: Inputs;
  changes: readonly InputChange[];
  missing: readonly (keyof TransferValues)[];
  acquisition: "reuse" | "request";
  definitionRevision: string | null;
  accessRevision: string;
}>;

export type ConfirmedPlan = Plan & Readonly<{ accepted: true; missing: readonly [] }>;

export type FocusTarget =
  | Readonly<{ kind: "heading" }>
  | Readonly<{ kind: "row" | "mark" | "control"; key: string }>;

export type Snapshot = Readonly<{
  chart: RecipeChart["family"] | null;
  axes: Readonly<{ x: string | null; y: readonly string[] }>;
  comparison: Subject | null;
  filters: ReadonlyArray<Readonly<RecipeChart["filters"][number]>>;
  selectedKeys: readonly string[];
  window: Window;
  scroll: Readonly<{ top: number; left: number }>;
  focus: FocusTarget;
}>;

type Branch = Readonly<{
  id: string;
  parentId: string | null;
  preferredChildId: string | null;
  destination: DestinationId | RecipeSource["widget"];
  snapshot: Snapshot;
}>;
export type Step = Branch & Readonly<{ selection: Selection; stamp: Stamp }>;
export type Tree = Readonly<{
  rootId: string;
  activeId: string;
  steps: ReadonlyMap<string, Step>;
}>;

export type FollowEvent = Readonly<{
  groupId: string;
  generation: number;
  listing: Listing;
}>;

export type FollowRequest = FollowEvent &
  Readonly<{
    memberId: string;
    inputs: Inputs;
    accessRevision: string;
  }>;

export type SavedStep = Branch &
  Readonly<{
    evidenceFrom?: string;
    selectionOrigin: Selection["origin"];
    subject: Subject;
    field: string;
    period: Window;
    inputs: Inputs;
    selectionKeys: readonly string[];
    stamp: StampMetadata & Readonly<{ digest: string }>;
  }>;
export type JourneyLocator = Pick<InvestigationRecipe, "origin" | "source">;
export type JourneySaveContext = JourneyLocator &
  Readonly<{ digests: ReadonlyMap<string, string>; holdings?: ReadonlyMap<string, string> }>;
export type SavedTree = JourneyLocator &
  Readonly<{
    version: 2;
    rootId: string;
    activeId: string;
    steps: readonly SavedStep[];
  }>;

export interface Transfer {
  discover(input: Selection, catalog: readonly Definition[]): readonly Choice[];
  preview(input: Selection, choice: Choice, edits: Inputs): Result<Plan>;
}

export interface Destination {
  open(plan: ConfirmedPlan, signal: AbortSignal): Promise<Result<SelectionView>>;
}

export interface Evidence {
  verify(expected: Stamp, current: SelectionView): Result<Stamp>;
  exportRows(step: Step, rows: readonly ObservationRef[]): Promise<Result<Blob>>;
}

export interface JourneyRecipe {
  encode(tree: Tree, context: JourneySaveContext): Result<SavedTree>;
  decode(input: unknown): Result<SavedTree>;
}
