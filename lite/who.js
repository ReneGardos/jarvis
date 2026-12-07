// Hvem er det, der ser forsiden? Bruges til at give hver bruger sin egen forside (layout og kort).
// Logget ind med en konto → "acc:<id>". Ellers den lokale bruger på enheden, ellers ejeren.
import { activeUser } from "./core.js";
import { cachedUser } from "./account.js";

export function dashOwner() {
  const a = cachedUser();
  if (a?.id != null) return "acc:" + a.id;
  return activeUser()?.id || "owner";
}

/** Er det ejeren/hovedbrugeren? Kort og layout fra før der var flere brugere, hører til ham. */
export function isPrimaryViewer() {
  const a = cachedUser();
  if (a) return a.role === "super_admin";
  return !activeUser() || !!activeUser()?.admin;
}

/** Hører kortet til den, der kigger? Ren funktion (who/primary kan gives med i tests). */
export function ownsWidget(w, who = dashOwner(), primary = isPrimaryViewer()) {
  return w?.owner ? w.owner === who : primary;
}
export const myWidgets = (list) => (list || []).filter((w) => ownsWidget(w));
