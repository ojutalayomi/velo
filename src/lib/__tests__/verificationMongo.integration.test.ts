/**
 * @jest-environment node
 *
 * The whole life of a verification against a real, throwaway MongoDB, with a pretend Paystack.
 * Needs a `mongod` binary (on PATH or MONGOD_PATH); skipped without one.
 */
import { ObjectId, type Db } from "mongodb";

import { canRunMongod, startThrowawayMongod, type ThrowawayMongod } from "../devtools/throwawayMongod";
import {
  applyForVerification,
  cancelApplication,
  getVerificationStatus,
  grantByAdmin,
  reviewApplication,
  revokeByAdmin,
  stopAutoRenew,
  verificationCollections,
  type PackageDoc,
} from "../verification";
import { checkout, settlePayment, sweepVerifications } from "../verificationPayments";

const mockHarness: { db?: Db } = {};
jest.mock("../mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { getDb: async () => mockHarness.db, users: () => mockHarness.db!.collection("Users") };
    }
  },
}));
const mockMail = jest.fn();
jest.mock("../email", () => ({
  emailLogoUrl: () => "",
  generateEmailHtml: () => "",
  sendEmail: async (mail: { subject: string }) => mockMail(mail.subject),
}));

/** Paystack, as far as we use it. */
type Charge = { status: string; amount: number; currency: string; reusable: boolean };
const paystack = { charges: new Map<string, Charge>(), decline: false, saved: [] as Record<string, unknown>[] };
const reply = (status: number, body: unknown) => ({ status, json: async () => body }) as Response;
const fakeFetch = async (url: unknown, init?: { body?: unknown }) => {
  const path = String(url).replace("https://api.paystack.co", "");
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (path === "/transaction/initialize") {
    paystack.charges.set(body.reference, { status: "abandoned", amount: body.amount, currency: body.currency, reusable: Boolean(body.channels) });
    return reply(200, { status: true, data: { authorization_url: `https://pay.test/${body.reference}` } });
  }
  if (path === "/transaction/charge_authorization") {
    paystack.saved.push(body);
    paystack.charges.set(body.reference, { status: paystack.decline ? "failed" : "success", amount: body.amount, currency: body.currency, reusable: true });
    return reply(200, { status: true, data: {} });
  }
  const charge = paystack.charges.get(path.replace("/transaction/verify/", ""));
  if (!charge) return reply(400, { status: false, message: "Transaction reference not found." });
  return reply(200, {
    status: true,
    data: {
      status: charge.status, amount: charge.amount, currency: charge.currency, customer: { email: "ada@x.test" },
      authorization: { reusable: charge.reusable, channel: "card", authorization_code: "AUTH_1", last4: "4081", brand: "visa" },
    },
  });
};

const DAY = 24 * 60 * 60 * 1000;
const form = { fullName: "Ada", organization: "", reason: "Because it is really me.", links: ["https://ada.test/"] };
const describeDb = canRunMongod() ? describe : describe.skip;

describeDb("verification on a real database", () => {
  let mongod: ThrowawayMongod;
  let userId: string;
  const realFetch = global.fetch;

  beforeAll(async () => {
    mongod = await startThrowawayMongod();
    mockHarness.db = mongod.client.db("verification-test");
    process.env.PAYSTACK_SECRET_KEY = "sk_test_x";
    global.fetch = fakeFetch as typeof fetch;
  }, 60_000);
  afterAll(async () => {
    global.fetch = realFetch;
    delete process.env.PAYSTACK_SECRET_KEY;
    await mongod?.stop();
  });
  beforeEach(async () => {
    const all = await verificationCollections();
    for (const c of [all.packages, all.requests, all.verifications, all.payments, all.users]) await (c as typeof all.users).deleteMany({});
    paystack.charges.clear();
    paystack.saved = [];
    paystack.decline = false;
    mockMail.mockReset();
    const _id = new ObjectId();
    userId = String(_id);
    await all.users.insertOne({ _id, email: "ada@x.test", verified: false });
  });

  const addPackage = async (price: number, months: number | null, kind: "individual" | "organization" = "individual") => {
    const doc: PackageDoc = { _id: new ObjectId(), name: "Badge", description: "", kind, price, months, active: true, createdAt: new Date(), updatedAt: new Date() };
    await (await verificationCollections()).packages.insertOne(doc);
    return doc;
  };
  const approved = async (pkg: PackageDoc) => {
    expect((await applyForVerification(userId, pkg, form)).ok).toBe(true);
    const request = await (await verificationCollections()).requests.findOne({ userId, status: "pending" });
    expect((await reviewApplication(request!._id, "admin", true, "")).ok).toBe(true);
  };
  const user = async () => (await verificationCollections()).users.findOne({ _id: new ObjectId(userId) });
  const row = async () => (await verificationCollections()).verifications.findOne({ userId });
  /** Pays on the pretend page and returns the reference. */
  const pay = async (autoRenew = false) => {
    const started = await checkout(userId, autoRenew, "https://app.test/back");
    if (!started.ok || !started.url) throw new Error("no payment page");
    const reference = started.url.replace("https://pay.test/", "");
    paystack.charges.get(reference)!.status = "success";
    return reference;
  };
  const moveEnd = async (ms: number) => {
    const expiresAt = new Date(Date.now() + ms);
    await (await verificationCollections()).verifications.updateOne({ userId }, { $set: { expiresAt } });
    return expiresAt;
  };

  it("gives a free package on approval, with the organization label", async () => {
    await approved(await addPackage(0, null, "organization"));
    expect(await user()).toMatchObject({ verified: true, verifiedKind: "organization" });
    expect((await row())!.expiresAt).toBeNull();
    expect((await getVerificationStatus(userId)).canCheckout).toBe(false);
  });

  it("gives a paid package only after the payment, and counts it once", async () => {
    await approved(await addPackage(250000, 1));
    expect((await user())!.verified).toBe(false);
    const started = await checkout(userId, false, "https://app.test/back");
    const reference = started.ok ? started.url!.replace("https://pay.test/", "") : "";
    expect(await settlePayment(reference)).toBe("open");
    expect((await user())!.verified).toBe(false);

    paystack.charges.get(reference)!.status = "success";
    // The return page and the webhook at the same moment, then the webhook again.
    expect(await Promise.all([settlePayment(reference, userId), settlePayment(reference)])).toEqual(["paid", "paid"]);
    await settlePayment(reference);
    expect((await user())!.verified).toBe(true);
    const days = ((await row())!.expiresAt!.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);
    expect(mockMail.mock.calls.filter(([s]) => s.startsWith("Payment received"))).toHaveLength(1);
    expect((await row())!.autoRenew).toBeUndefined();
  });

  it("counts two different payments at the same moment as two periods", async () => {
    await approved(await addPackage(250000, 6));
    const [a, b] = [await pay(), await pay()];
    await Promise.all([settlePayment(a), settlePayment(b)]);
    expect(((await row())!.expiresAt!.getTime() - Date.now()) / DAY).toBeGreaterThan(360);
  });

  it("does not accept too little, or someone else's reference", async () => {
    await approved(await addPackage(250000, 1));
    const reference = await pay();
    expect(await settlePayment(reference, String(new ObjectId()))).toBe("unknown");
    paystack.charges.get(reference)!.amount = 100;
    jest.spyOn(console, "error").mockImplementationOnce(() => {});
    expect(await settlePayment(reference)).toBe("failed");
    expect((await user())!.verified).toBe(false);
  });

  it("gives no badge for a payment that lands after an admin withdrew the approval", async () => {
    await approved(await addPackage(250000, 1));
    const reference = await pay();
    await revokeByAdmin(userId);
    await settlePayment(reference);
    expect((await user())!.verified).toBe(false);
    expect(await (await verificationCollections()).payments.findOne({ reference })).toMatchObject({ status: "paid", needsRefund: true });
  });

  it("removes the badge when the period ends, and lets the person pay again without applying", async () => {
    await approved(await addPackage(250000, 1));
    await settlePayment(await pay());
    await moveEnd(-1000);
    expect(await sweepVerifications()).toMatchObject({ ended: 1, renewed: 0 });
    expect((await user())!.verified).toBe(false);
    expect(paystack.saved).toHaveLength(0);
    await settlePayment(await pay());
    expect((await user())!.verified).toBe(true);
  });

  it("reminds once per milestone", async () => {
    await approved(await addPackage(250000, 1));
    await settlePayment(await pay());
    await moveEnd(5 * DAY);
    expect((await sweepVerifications()).reminded).toBe(1);
    expect((await sweepVerifications()).reminded).toBe(0);
  });

  it("charges the saved card once when the end is near, however many sweeps run", async () => {
    await approved(await addPackage(250000, 1));
    await settlePayment(await pay(true));
    expect((await getVerificationStatus(userId)).current!.autoRenew).toEqual({ amount: 250000, months: 1, last4: "4081", brand: "Visa" });
    await moveEnd(5 * DAY);
    await sweepVerifications();
    expect(paystack.saved).toHaveLength(0);

    const end = await moveEnd(DAY / 2);
    await Promise.all([sweepVerifications(), sweepVerifications(), sweepVerifications()]);
    await sweepVerifications();
    expect(paystack.saved).toHaveLength(1);
    expect(paystack.saved[0]).toMatchObject({ authorization_code: "AUTH_1", amount: 250000, currency: "NGN" });
    expect((await row())!.expiresAt!.getTime()).toBeGreaterThan(end.getTime() + 27 * DAY);
    expect((await row())!.autoRenew).toBeDefined();
  });

  it("waits between tries when the card is declined, tells the person once, then lets it end", async () => {
    await approved(await addPackage(250000, 1));
    await settlePayment(await pay(true));
    await moveEnd(DAY - 1000);
    paystack.decline = true;
    const start = Date.now();
    for (let hour = 0; hour < 24; hour++) await sweepVerifications(new Date(start + hour * 60 * 60 * 1000));
    expect(paystack.saved).toHaveLength(3);
    expect(mockMail.mock.calls.filter(([s]) => s.startsWith("We couldn't renew"))).toHaveLength(1);
    await sweepVerifications(new Date(start + DAY));
    expect((await user())!.verified).toBe(false);
  });

  it("never charges after it was turned off, or more than was agreed", async () => {
    const pkg = await addPackage(250000, 1);
    await approved(pkg);
    await settlePayment(await pay(true));
    await moveEnd(DAY / 2);
    await (await verificationCollections()).packages.updateOne({ _id: pkg._id }, { $set: { price: 300000 } });
    await sweepVerifications();
    expect(paystack.saved).toHaveLength(0);
    expect((await row())!.autoRenew).toBeUndefined();
    expect(mockMail).toHaveBeenCalledWith("Your verification won't renew automatically");

    await settlePayment(await pay(true));
    await moveEnd(DAY / 2);
    await stopAutoRenew(userId);
    await sweepVerifications();
    expect(paystack.saved).toHaveLength(0);
  });

  it("allows one application at a time, and makes a refused person wait", async () => {
    const pkg = await addPackage(0, 1);
    const both = await Promise.all([applyForVerification(userId, pkg, form), applyForVerification(userId, pkg, form)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const { requests } = await verificationCollections();
    await reviewApplication((await requests.findOne({ userId }))!._id, "admin", false, "Not enough");
    expect((await applyForVerification(userId, pkg, form)).ok).toBe(false);
    await requests.updateOne({ userId }, { $set: { reviewedAt: new Date(Date.now() - 8 * DAY) } });
    expect((await applyForVerification(userId, pkg, form)).ok).toBe(true);
    expect((await cancelApplication(userId)).ok).toBe(true);
  });

  it("treats people verified before this existed as having no end, and lets an admin undo it", async () => {
    await (await verificationCollections()).users.updateOne({ _id: new ObjectId(userId) }, { $set: { verified: true } });
    expect(await getVerificationStatus(userId)).toMatchObject({ verified: true, current: null, canApply: false });
    await sweepVerifications();
    expect((await user())!.verified).toBe(true);
    await revokeByAdmin(userId);
    expect((await user())!.verified).toBe(false);
    await grantByAdmin(userId);
    expect((await user())!.verified).toBe(true);
  });
});
