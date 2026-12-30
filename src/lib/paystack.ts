import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * The four things we ask of Paystack: start a payment on their page, look one up, charge a saved
 * card again, and check that a webhook is really theirs. Card details never reach us.
 */
const API = "https://api.paystack.co";
const TIMEOUT_MS = 20_000;

const secretKey = () => process.env.PAYSTACK_SECRET_KEY?.trim() || "";
export const isPaystackConfigured = () => secretKey().length > 0;

type Envelope = { status?: boolean; message?: string; data?: Record<string, unknown> };

async function call(path: string, body?: Record<string, unknown>): Promise<{ httpStatus: number; json: Envelope }> {
  if (!isPaystackConfigured()) throw new Error("PAYSTACK_SECRET_KEY is not set");
  const res = await fetch(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${secretKey()}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { httpStatus: res.status, json: ((await res.json().catch(() => null)) ?? {}) as Envelope };
}

export type StartPayment = {
  email: string;
  /** Kobo. */
  amount: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  /** Only a card can be charged again later, so automatic renewal offers nothing else. */
  cardOnly: boolean;
};

/** Returns the address of Paystack's payment page. */
export async function startPayment(input: StartPayment): Promise<string> {
  const { httpStatus, json } = await call("/transaction/initialize", {
    email: input.email,
    amount: input.amount,
    currency: input.currency,
    reference: input.reference,
    callback_url: input.callbackUrl,
    ...(input.cardOnly ? { channels: ["card"] } : {}),
  });
  const url = json.data?.authorization_url;
  if (!json.status || typeof url !== "string") throw new Error(json.message || `Paystack answered ${httpStatus}`);
  return url;
}

export type SavedCard = { authorizationCode: string; email: string; last4: string; brand: string };

export type PaymentLookup = {
  /** "unknown": Paystack has no payment with this reference. */
  status: "success" | "failed" | "open" | "unknown";
  amount: number;
  currency: string;
  /** Present when the card may be charged again. */
  card: SavedCard | null;
};

const str = (value: unknown) => (typeof value === "string" ? value : "");

function readCard(data: Record<string, unknown>): SavedCard | null {
  const auth = (data.authorization ?? {}) as Record<string, unknown>;
  const email = str((data.customer as Record<string, unknown> | undefined)?.email);
  if (auth.reusable !== true || str(auth.channel) !== "card" || !str(auth.authorization_code) || !email) return null;
  return {
    authorizationCode: str(auth.authorization_code),
    email,
    last4: str(auth.last4).slice(0, 4),
    brand: str(auth.brand || auth.card_type).trim().slice(0, 20).replace(/^[a-z]/, (letter) => letter.toUpperCase()),
  };
}

/** What happened to a payment. Throws when Paystack can't be asked, which is not the same as "failed". */
export async function lookUpPayment(reference: string): Promise<PaymentLookup> {
  const { httpStatus, json } = await call(`/transaction/verify/${encodeURIComponent(reference)}`);
  const nothing = { amount: 0, currency: "", card: null };
  if (!json.status || !json.data) {
    if ((httpStatus === 400 || httpStatus === 404) && /not found/i.test(json.message ?? "")) {
      return { status: "unknown", ...nothing };
    }
    throw new Error(json.message || `Paystack answered ${httpStatus}`);
  }
  const { data } = json;
  const raw = str(data.status);
  return {
    status: raw === "success" ? "success" : raw === "failed" || raw === "reversed" ? "failed" : "open",
    amount: typeof data.amount === "number" ? data.amount : 0,
    currency: str(data.currency),
    card: readCard(data),
  };
}

/** Charges a saved card. The answer is not trusted on its own: look the reference up afterwards. */
export async function chargeSavedCard(input: {
  card: Pick<SavedCard, "authorizationCode" | "email">;
  amount: number;
  currency: string;
  reference: string;
}): Promise<void> {
  await call("/transaction/charge_authorization", {
    authorization_code: input.card.authorizationCode,
    email: input.card.email,
    amount: input.amount,
    currency: input.currency,
    reference: input.reference,
  });
}

/** Whether a webhook body was signed with our secret key (HMAC-SHA512 of the raw body, in hex). */
export function isPaystackSignature(rawBody: string, signature: string | null): boolean {
  if (!isPaystackConfigured() || !signature) return false;
  const expected = Buffer.from(createHmac("sha512", secretKey()).update(rawBody).digest("hex"));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
