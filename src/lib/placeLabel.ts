/** The address parts of an OpenStreetMap (Nominatim) result that a short place label is made from. */
export interface PlaceAddress {
  neighbourhood?: string;
  suburb?: string;
  village?: string;
  town?: string;
  city?: string;
  county?: string;
  state?: string;
  country?: string;
}

/** A short label such as "Yaba, Lagos, Nigeria" from a lookup result. Empty when there is nothing usable. */
export function placeLabel(address: PlaceAddress | undefined, displayName?: string): string {
  const a = address ?? {};
  const parts = [
    a.neighbourhood || a.suburb || a.village || a.town || a.city || a.county,
    a.city || a.state,
    a.country,
  ].filter((part, i, all): part is string => Boolean(part) && all.indexOf(part) === i);
  return parts.join(", ") || displayName?.split(",").slice(0, 2).join(",").trim() || "";
}
