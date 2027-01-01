/** Where a sign-in came from, as far as the request tells us. Shown to the owner in "Signed-in devices" and in the alert email. */
export type SessionOrigin = {
  ip?: string;
  location?: { city?: string; country?: string };
};

/** How the session was started. Shown next to the device. */
export type SignInMethod = "password" | "password_2fa" | "passkey" | "google" | "team";

/** "Lagos, Nigeria", "Nigeria", "Lagos" or null. */
export function locationLabel(location: SessionOrigin["location"]): string | null {
  if (!location) return null;
  let country = location.country;
  if (country) {
    try {
      country = new Intl.DisplayNames(["en"], { type: "region" }).of(country) ?? country;
    } catch {
      // keep the code
    }
  }
  return [location.city, country].filter(Boolean).join(", ") || null;
}
