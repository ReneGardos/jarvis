// Hvilket format passer til ønsket? Bruges af Design-studiet og Bordet. Ren funktion.
export function guessFormat(text) {
  const t = String(text).toLowerCase();
  if (/instagram|opslag|post\b/.test(t)) return "ig"; if (/story|reels|tiktok/.test(t)) return "story"; if (/plakat|poster/.test(t)) return "a3";
  if (/facebook.?cover|banner|cover/.test(t)) return "fb"; if (/præsentation|slides|slide/.test(t)) return "slide"; if (/visitkort/.test(t)) return "kort";
  if (/invitation|indbydelse|kort\b|julekort|takkekort/.test(t)) return "invitation"; if (/flyer/.test(t)) return "a5"; if (/cv|menukort|menu|nyhedsbrev|folder|brochure/.test(t)) return "a4";
  return "";
}
