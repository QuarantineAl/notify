// Which of a person's lines a query gives: those of `days`, after the place
// `before` in the list (place.ts).
export interface PersonPage {
  app: string;
  sub: string;
  // Undefined: all. '': what has none.
  tenant: string | undefined;
  days: number;
  before: string | null;
  limit: number;
}
