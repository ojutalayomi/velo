/**
 * On a phone the account screens run edge to edge, cancelling the padding the accounts layout puts
 * around its pages (px-5, safe-area top and bottom). Pages that are not redesigned keep that padding.
 */
export const PHONE_BLEED =
  "max-sm:-mx-5 max-sm:w-[calc(100%+2.5rem)] max-sm:-mt-[max(2rem,env(safe-area-inset-top))] max-sm:-mb-[max(1.5rem,env(safe-area-inset-bottom))]";
