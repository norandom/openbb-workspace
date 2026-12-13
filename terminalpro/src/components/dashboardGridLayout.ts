import type { Layout } from "react-grid-layout";

type Cell = Layout & { mobileH?: number };

function storedCell(cell: Cell): Cell {
  const clean = { ...cell };
  for (const key of Object.keys(clean) as (keyof Cell)[]) {
    if (clean[key] === undefined) delete clean[key];
  }
  clean.minH ||= 4;
  clean.minW ||= 8;
  return clean;
}

// The responsive grid normalizes defaults and may reorder cells when mounting
// or crossing a breakpoint. Only a new cell or changed geometry is a layout edit.
export function changedDashboardLayout(
  saved: Cell[],
  projected: Cell[],
  stacked: boolean,
) {
  const previous = new Map(saved.map((cell) => [cell.i, cell]));
  let changed = saved.length !== projected.length;
  const next = projected.map((cell) => {
    const original = previous.get(cell.i);
    if (!original) {
      changed = true;
      return cell;
    }
    if (stacked) {
      const height = Math.max(original.mobileH || original.h, 8);
      if (cell.static || cell.h === height) return original;
      changed = true;
      return { ...original, mobileH: cell.h };
    }
    if (
      cell.x !== original.x ||
      cell.y !== original.y ||
      cell.w !== original.w ||
      cell.h !== original.h
    ) {
      changed = true;
    }
    return cell;
  });
  return changed ? next.map(storedCell) : undefined;
}
