import type { Snapshot, Step, Tree } from "./types";

export type OpeningStep = Omit<Step, "parentId" | "preferredChildId">;

export type HistoryAction = Readonly<{ snapshot: Snapshot }> &
  (
    | Readonly<{ type: "capture" | "back" | "forward" }>
    | Readonly<{ type: "open"; child: OpeningStep }>
    | Readonly<{ type: "breadcrumb" | "child" | "sibling"; id: string }>
  );

function newStep(opening: OpeningStep, parentId: string | null): Step {
  return { ...structuredClone(opening), parentId, preferredChildId: null };
}

export function createHistory(opening: OpeningStep): Tree {
  const root = newStep(opening, null);
  return {
    rootId: root.id,
    activeId: root.id,
    steps: new Map([[root.id, root]]),
  };
}

export function activeStep(tree: Tree): Step {
  const step = tree.steps.get(tree.activeId);
  if (!step) throw new Error("Journey history is missing its active step");
  return step;
}

export function childrenOf(tree: Tree, parentId: string): readonly Step[] {
  return Array.from(tree.steps.values()).filter((step) => step.parentId === parentId);
}

export function breadcrumbs(tree: Tree): readonly Step[] {
  const path: Step[] = [];
  let step: Step | undefined = activeStep(tree);
  while (step) {
    path.push(step);
    step = step.parentId === null ? undefined : tree.steps.get(step.parentId);
  }
  return path.reverse();
}

function preferChild(steps: Map<string, Step>, child: Step) {
  const parent = child.parentId === null ? undefined : steps.get(child.parentId);
  if (parent && parent.preferredChildId !== child.id) {
    steps.set(parent.id, { ...parent, preferredChildId: child.id });
  }
}

export function historyReducer(tree: Tree, action: HistoryAction): Tree {
  const current = activeStep(tree);
  // Capture and navigation publish together, including each Forward link on a breadcrumb jump.
  const steps = new Map(tree.steps);
  let target: Step | undefined;
  let route: readonly Step[] = [];
  switch (action.type) {
    case "capture":
      target = current;
      break;
    case "open":
      if (steps.has(action.child.id)) return tree;
      target = newStep(action.child, current.id);
      steps.set(target.id, target);
      route = [target];
      break;
    case "back":
      target = current.parentId === null ? undefined : steps.get(current.parentId);
      route = [current];
      break;
    case "forward":
      target =
        current.preferredChildId === null
          ? undefined
          : steps.get(current.preferredChildId);
      break;
    case "child":
    case "sibling":
      target = steps.get(action.id);
      if (!target || target.id === current.id || target.parentId === null) return tree;
      if (target.parentId !== (action.type === "child" ? current.id : current.parentId))
        return tree;
      route = [target];
      break;
    case "breadcrumb": {
      const path = breadcrumbs(tree);
      const index = path.findIndex((step) => step.id === action.id);
      if (index < 0 || action.id === current.id) return tree;
      target = path[index];
      route = path.slice(index + 1);
      break;
    }
  }
  if (!target) return tree;
  steps.set(current.id, {
    ...current,
    snapshot: structuredClone(action.snapshot),
  });
  for (const child of route) preferChild(steps, child);
  return { ...tree, activeId: target.id, steps };
}
