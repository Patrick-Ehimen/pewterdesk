// The lite edition's locks (`lib/edition.ts` in the desktop app): pages,
// panels and Maps views it shows but doesn't open. Kept apart from en.ts;
// spread into every locale's catalogue, so the other languages show it in
// English until it's translated.
export const editionEn = {
  "edition.locked": "Locked",
  "edition.lockedHint": "Not included in this edition of PewterDesk",
  "edition.lockedTitle": "Not in this edition",
  "edition.lockedView": "This view isn't included in this edition of PewterDesk.",
} as const;
