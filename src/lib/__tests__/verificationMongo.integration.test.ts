/**
 * @jest-environment node
 *
 * The whole life of a verification against a real, throwaway MongoDB, with a pretend Paystack.
 * Needs a `mongod` binary (on PATH or MONGOD_PATH); skipped without one.
 */
import { ObjectId, type Db } from "mongodb";

import { canRunMongod, startThrowawayMongod, type ThrowawayMongod } from "../devtools/throwawayMongod";
import {
  answerInvitation,
  endAffiliation,
  getMyAffiliation,
  inviteAffiliate,
  listAffiliates,
  profileAffiliation,
} from "../affiliations";
import {
  applyForVerification,
  badgesOf,
  cancelApplication,
  getVerificationStatus,
  grantByAdmin,
  reviewApplication,
  reviewNames,
  relabelPackage,
  revokeByAdmin,
  stopAutoRenew,
  verificationCollections,
  type PackageDoc,
} from "../verification";
import { verificationAbout } from "../verificationAbout";
import { checkout, settlePayment, sweepVerifications } from "../verificationPayments";
import adminVerification from "@/pages/api/admin/verification";
import updateProfile from "@/pages/api/user/update";

const mockHarness: { db?: Db; userId?: string } = {};
jest.mock("../auth", () => ({ verifyToken: async () => ({ _id: mockHarness.userId }) }));
jest.mock("../admin", () => ({ requireAdmin: async () => ({ _id: "admin" }), logAdminAction: jest.fn() }));
jest.mock("../socket", () => ({ announceProfileUpdate: jest.fn(), emitViaSocketServer: jest.fn() }));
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
    mockHarness.userId = userId;
    await all.users.insertOne({ _id, email: "ada@x.test", verified: false, name: "Ada Obi", username: "ada" });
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
  const approvedRow = async (set: { packageId: ObjectId }) =>
    (await verificationCollections()).verifications.updateOne({ userId }, { $set: set });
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

  it("shows the badge of the package someone is on, and follows a change to it", async () => {
    const pkg = await addPackage(0, null);
    await approved(pkg);
    expect(await badgesOf([userId])).toEqual({}); // made before there was a choice: the usual tick
    const { packages } = await verificationCollections();
    await packages.updateOne({ _id: pkg._id }, { $set: { badge: "star:gold" } });
    expect(await badgesOf([userId, String(new ObjectId())])).toEqual({ [userId]: "star:gold" });
    expect((await getVerificationStatus(userId)).current!.badge).toBe("star:gold");
    await grantByAdmin(userId);
    expect(await badgesOf([userId])).toEqual({});
    await approvedRow({ packageId: pkg._id });
    expect(await badgesOf([userId])).toEqual({ [userId]: "star:gold" });
    await revokeByAdmin(userId);
    expect(await badgesOf([userId])).toEqual({});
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

  describe("government badges", () => {
    const government = async (price: number, kind: "individual" | "organization" = "individual") => {
      const pkg = await addPackage(price, 12, kind);
      await (await verificationCollections()).packages.updateOne({ _id: pkg._id }, { $set: { government: true } });
      return { ...pkg, government: true };
    };
    const pending = async () => (await verificationCollections()).requests.findOne({ userId, status: "pending" });
    const status = () => getVerificationStatus(userId);

    it("goes on for another year only after a new review", async () => {
      const pkg = await government(0);
      await approved(pkg);
      expect(await user()).toMatchObject({ verified: true, verifiedGovernment: true });
      expect(await status()).toMatchObject({ canApply: false, canCheckout: false });
      expect((await applyForVerification(userId, pkg, form)).ok).toBe(false);

      const end = await moveEnd(20 * DAY);
      expect(await status()).toMatchObject({ canApply: true, canCheckout: false, packages: [{ _id: String(pkg._id) }] });
      expect(await checkout(userId, false, "https://app.test/back")).toMatchObject({ ok: false });
      expect((await sweepVerifications()).reminded).toBe(1);
      expect((await sweepVerifications()).reminded).toBe(0);
      expect(mockMail).toHaveBeenCalledWith("Time to review your verification");
      // Not a way to move to another package without its own review.
      expect((await applyForVerification(userId, await addPackage(0, null), form)).ok).toBe(false);

      expect((await applyForVerification(userId, pkg, form)).ok).toBe(true);
      expect((await user())!.verified).toBe(true);
      expect((await reviewApplication((await pending())!._id, "admin", true, "")).ok).toBe(true);
      expect((await row())!.expiresAt!.getTime()).toBeGreaterThan(end.getTime() + 360 * DAY);
      expect(await status()).toMatchObject({ canApply: false, canCheckout: false });
    });

    it("lets the badge run out after a refusal, and a review can be withdrawn", async () => {
      const pkg = await government(0);
      await approved(pkg);
      await moveEnd(10 * DAY);
      await applyForVerification(userId, pkg, form);
      expect((await cancelApplication(userId)).ok).toBe(true);
      expect((await user())!.verified).toBe(true);
      await applyForVerification(userId, pkg, form);
      await reviewApplication((await pending())!._id, "admin", false, "No longer in office");
      expect((await user())!.verified).toBe(true);
      expect((await status()).canApply).toBe(false);
      await moveEnd(-1000);
      await sweepVerifications();
      expect(await user()).toMatchObject({ verified: false });
      expect(await status()).toMatchObject({ canCheckout: false });
    });

    it("needs a new application after it ended, too", async () => {
      await approved(await government(0));
      await moveEnd(-1000);
      await sweepVerifications();
      expect(await status()).toMatchObject({ canCheckout: false, canApply: true });
    });

    it("takes one payment per approval, never renews by itself, and returns a second payment", async () => {
      await approved(await government(100000));
      const [first, second] = [await pay(true), await pay(true)];
      await settlePayment(first);
      const end = (await row())!.expiresAt;
      expect((await row())!.autoRenew).toBeUndefined();
      await settlePayment(second);
      await settlePayment(first);
      expect((await row())!.expiresAt).toEqual(end);
      expect(await (await verificationCollections()).payments.findOne({ reference: second })).toMatchObject({ needsRefund: true });
    });

    it("labels everyone when a running package becomes a government one, and then needs reviews", async () => {
      const pkg = await addPackage(0, 12, "organization");
      await approved(pkg);
      await (await verificationCollections()).packages.updateOne({ _id: pkg._id }, { $set: { government: true } });
      await relabelPackage(pkg._id, true);
      expect(await user()).toMatchObject({ verified: true, verifiedKind: "organization", verifiedGovernment: true });
      await moveEnd(5 * DAY);
      expect(await status()).toMatchObject({ canApply: true, canCheckout: false });
    });
  });

  describe("what a badge says when it is tapped", () => {
    it("tells the type and the date after an approval, and nothing about the package or its end", async () => {
      await approved(await addPackage(0, 12, "organization"));
      const about = await verificationAbout(userId);
      expect(about).toEqual({
        name: "Ada Obi", username: "ada", type: "Organization", organization: true, reviewed: true,
        since: (await row())!.startedAt.toISOString(),
      });
    });

    it("claims no review or date for a badge older than the records, and no review for one given by hand", async () => {
      const { users } = await verificationCollections();
      await users.updateOne({ _id: new ObjectId(userId) }, { $set: { verified: true } });
      expect(await verificationAbout(userId)).toMatchObject({ type: "Individual", since: null, reviewed: false });
      await grantByAdmin(userId);
      expect(await verificationAbout(userId)).toMatchObject({ since: expect.any(String), reviewed: false });
    });

    it("says nothing about an account without a badge, a suspended one, or a wrong id", async () => {
      expect(await verificationAbout(userId)).toBeNull();
      expect(await verificationAbout("nope")).toBeNull();
      await approved(await addPackage(0, null));
      await (await verificationCollections()).users.updateOne({ _id: new ObjectId(userId) }, { $set: { suspended: true } });
      expect(await verificationAbout(userId)).toBeNull();
    });
  });

  describe("affiliation", () => {
    let orgId: string;
    const users = async () => (await verificationCollections()).users;
    const setOrg = async (set: Record<string, unknown>) => (await users()).updateOne({ _id: new ObjectId(orgId) }, { $set: set });
    const profile = async (id: string) => profileAffiliation((await (await users()).findOne({ _id: new ObjectId(id) }))!);
    beforeEach(async () => {
      for (const name of ["Affiliations", "Notifications", "Blocked_Users"]) await mockHarness.db!.collection(name).deleteMany({});
      const _id = new ObjectId();
      orgId = String(_id);
      await (await users()).insertOne({ _id, name: "Ministry", username: "ministry", verified: true, verifiedKind: "organization" });
    });

    it("shows nothing until the person accepts, then on both profiles, and gives no badge", async () => {
      expect(await inviteAffiliate(orgId, "@Ada")).toEqual({ ok: true });
      expect(mockMail).toHaveBeenCalledWith("Ministry invited you on OyaGist");
      const notices = mockHarness.db!.collection("Notifications");
      expect(await notices.findOne({})).toMatchObject({ userId, type: "affiliation_invite", actor: { name: "Ministry" }, readAt: null });
      expect(await profile(userId)).toEqual({});
      expect(await profile(orgId)).toEqual({});
      expect((await getMyAffiliation(userId)).invitations).toMatchObject([{ username: "ministry" }]);

      expect((await answerInvitation(userId, orgId, true)).ok).toBe(true);
      expect(await notices.countDocuments()).toBe(0);
      expect(await profile(userId)).toMatchObject({ affiliation: { username: "ministry" } });
      expect(await profile(orgId)).toEqual({ affiliateCount: 1 });
      expect(await listAffiliates("ministry")).toMatchObject([{ username: "ada", verified: false }]);
      expect((await user())!.verified).toBe(false);
    });

    it("disappears while the organization has no badge, and comes back with it", async () => {
      await inviteAffiliate(orgId, "ada");
      await answerInvitation(userId, orgId, true);
      await setOrg({ verified: false });
      expect(await profile(userId)).toEqual({});
      expect(await listAffiliates("ministry")).toBeNull();
      expect((await getMyAffiliation(userId)).belongsTo).toMatchObject({ shown: false });
      await setOrg({ verified: true });
      expect(await profile(userId)).toMatchObject({ affiliation: { username: "ministry" } });
    });

    it("can be ended by either side, but only by them", async () => {
      await inviteAffiliate(orgId, "ada");
      await answerInvitation(userId, orgId, true);
      expect((await endAffiliation(userId, orgId)).ok).toBe(false); // the wrong way round
      expect((await endAffiliation(orgId, userId)).ok).toBe(true);
      expect(await profile(userId)).toEqual({});
    });

    it("only lets verified organizations invite, and respects a refusal and a block", async () => {
      expect((await inviteAffiliate(userId, "ministry")).ok).toBe(false);
      await setOrg({ verifiedKind: "individual" });
      expect((await inviteAffiliate(orgId, "ada")).ok).toBe(false);
      await setOrg({ verifiedKind: "organization" });
      expect(await inviteAffiliate(orgId, "nobody")).toMatchObject({ status: 404 });
      expect(await inviteAffiliate(orgId, "ministry")).toMatchObject({ status: 400 });

      await inviteAffiliate(orgId, "ada");
      expect(await inviteAffiliate(orgId, "ada")).toMatchObject({ status: 409 });
      await answerInvitation(userId, orgId, false);
      expect((await endAffiliation(orgId, userId)).ok).toBe(false); // the refusal can't be wiped
      expect(await inviteAffiliate(orgId, "ada")).toMatchObject({ status: 409 });
      await mockHarness.db!.collection("Affiliations").updateOne({}, { $set: { at: new Date(Date.now() - 31 * DAY) } });
      expect((await inviteAffiliate(orgId, "ada")).ok).toBe(true);

      await endAffiliation(orgId, userId);
      await mockHarness.db!.collection("Blocked_Users").insertOne({ blockerId: userId, blockedId: orgId });
      expect(await inviteAffiliate(orgId, "ada")).toMatchObject({ status: 403 });
    });

    it("allows one organization at a time, even when both are accepted at once", async () => {
      const _id = new ObjectId();
      await (await users()).insertOne({ _id, name: "Agency", username: "agency", verified: true, verifiedKind: "organization" });
      await inviteAffiliate(orgId, "ada");
      await inviteAffiliate(String(_id), "ada");
      const answers = await Promise.all([answerInvitation(userId, orgId, true), answerInvitation(userId, String(_id), true)]);
      expect(answers.filter((a) => a.ok)).toHaveLength(1);
    });
  });

  describe("changing the name", () => {
    /** Saves the profile through the real route. */
    const save = async (body: Record<string, unknown>) => {
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      await updateProfile({ method: "PUT", cookies: { velo_12: "t" }, body } as never, res as never);
      return { status: res.status.mock.calls[0][0], user: res.json.mock.calls[0][0].data };
    };
    const badge = async () => (await user())!.verified;
    const check = async () => (await getVerificationStatus(userId)).nameCheck;

    it("hides the badge until the new name is approved, without ending the period", async () => {
      await approved(await addPackage(250000, 6));
      await settlePayment(await pay());
      const end = (await row())!.expiresAt;
      const saved = await save({ name: "Elon Musk" });
      expect(saved).toMatchObject({ status: 200, user: { name: "Elon Musk", verified: false } });
      expect(await check()).toMatchObject({ status: "waiting", approved: { name: "Ada Obi", username: "ada" } });
      expect((await getVerificationStatus(userId)).canApply).toBe(false);

      // Only the name the admin saw can be approved.
      expect((await reviewNames(userId, true, "", { name: "Ada Obi-Eze", username: "ada" })).ok).toBe(false);
      expect(await badge()).toBe(false);
      expect((await reviewNames(userId, true, "", { name: "Elon Musk", username: "ada" })).ok).toBe(true);
      expect(await badge()).toBe(true);
      expect(await check()).toBeNull();
      expect((await row())!.expiresAt).toEqual(end);
      expect(mockMail).toHaveBeenCalledWith("Your new name was approved");
    });

    it("leaves the badge alone when the name is the same, or only its capitals change", async () => {
      await grantByAdmin(userId);
      await save({ name: "Ada Obi", username: "ada", bio: "hi" });
      await save({ name: "ada  OBI" });
      expect(await badge()).toBe(true);
      expect(await check()).toBeNull();
    });

    it("gives the badge back when a refused person changes back, username included", async () => {
      await grantByAdmin(userId);
      await save({ username: "elonmusk" });
      expect(await badge()).toBe(false);
      expect((await reviewNames(userId, false, "Not you", { name: "Ada Obi", username: "elonmusk" })).ok).toBe(true);
      expect(await check()).toMatchObject({ status: "refused", note: "Not you" });
      expect(await badge()).toBe(false);
      expect((await save({ username: "another" })).status).toBe(429); // the 30 day rule still holds
      expect((await save({ username: "ada" })).status).toBe(200);
      expect(await badge()).toBe(true);
      expect((await save({ username: "elonmusk" })).status).toBe(429);
    });

    it("asks again when a refused person picks yet another name", async () => {
      await grantByAdmin(userId);
      await save({ name: "Elon Musk" });
      await reviewNames(userId, false, "", { name: "Elon Musk", username: "ada" });
      await save({ name: "Ada Eze" });
      expect(await check()).toMatchObject({ status: "waiting" });
    });

    it("covers people verified before names were kept, and leaves everyone else alone", async () => {
      await save({ name: "Someone Else" });
      expect(await row()).toBeNull();
      await (await verificationCollections()).users.updateOne({ _id: new ObjectId(userId) }, { $set: { verified: true } });
      await save({ name: "Elon Musk" });
      expect(await badge()).toBe(false);
      await save({ name: "Someone Else" });
      expect(await badge()).toBe(true);
    });

    it("can't be got round by renaming between approval and payment, or while paying", async () => {
      await approved(await addPackage(250000, 1));
      const reference = await pay();
      await save({ name: "Elon Musk" });
      expect(await checkout(userId, false, "https://app.test/back")).toMatchObject({ ok: false, status: 409 });
      await settlePayment(reference);
      expect((await row())!.active).toBe(true); // the payment counts
      expect(await badge()).toBe(false);
      await reviewNames(userId, true, "", { name: "Elon Musk", username: "ada" });
      expect(await badge()).toBe(true);
    });

    it("does not approve an application under a name the admin did not see", async () => {
      const pkg = await addPackage(0, null);
      await applyForVerification(userId, pkg, form);
      const { requests } = await verificationCollections();
      const id = (await requests.findOne({ userId }))!._id;
      await save({ name: "Elon Musk" });
      expect((await reviewApplication(id, "admin", true, "", { name: "Ada Obi", username: "ada" })).ok).toBe(false);
      expect((await reviewApplication(id, "admin", true, "", { name: "Elon Musk", username: "ada" })).ok).toBe(true);
      expect(await badge()).toBe(true);
    });

    it("is listed for the admin, who can approve it there", async () => {
      const call = async (req: Record<string, unknown>) => {
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
        await adminVerification({ query: {}, ...req } as never, res as never);
        return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
      };
      await approved(await addPackage(0, null));
      await save({ name: "Elon Musk" });
      const { renamed } = (await call({ method: "GET" })).body;
      expect(renamed).toMatchObject([
        { userId, name: "Elon Musk", username: "ada", approved: { name: "Ada Obi", username: "ada" }, appliedAs: "Ada" },
      ]);
      const patch = { nameOf: userId, approve: true };
      expect((await call({ method: "PATCH", body: patch })).status).toBe(400);
      expect((await call({ method: "PATCH", body: { ...patch, seen: { name: "Elon Musk", username: "ada" } } })).status).toBe(200);
      expect(await badge()).toBe(true);
      expect((await call({ method: "GET" })).body.renamed).toEqual([]);
    });

    it("never charges a saved card while the name waits", async () => {
      await approved(await addPackage(250000, 1));
      await settlePayment(await pay(true));
      await save({ name: "Elon Musk" });
      await moveEnd(DAY / 2);
      expect(await sweepVerifications()).toEqual({ renewed: 0, ended: 0, reminded: 0 });
      expect(paystack.saved).toHaveLength(0);
      await save({ name: "Ada Obi" });
      await sweepVerifications();
      expect(paystack.saved).toHaveLength(1);
    });

    it("never leaves a badge on another name when saves race", async () => {
      await grantByAdmin(userId);
      for (let i = 0; i < 10; i++) {
        await Promise.all([save({ name: "Elon Musk" }), save({ name: "Ada Obi" }), save({ name: "Elon Musk" })]);
        const now = (await user())!;
        if (now.name !== "Ada Obi") expect(now.verified).toBe(false);
      }
    }, 30_000);
  });
});
