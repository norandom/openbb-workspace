import { decodeJourney } from "./journey/recipe";
import type { SavedTree } from "./journey/types";
import { readRecipe, type InvestigationRecipe } from "./recipe";

export type PersonalRecipe = InvestigationRecipe | SavedTree;
export function readPersonalRecipe(input: unknown): PersonalRecipe {
  if (input && typeof input === "object" && "version" in input && input.version === 2) {
    const result = decodeJourney(input);
    if (!result.ok) throw Error("The saved investigation is invalid.");
    return result.value;
  }
  return readRecipe(input);
}
