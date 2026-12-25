import { rememberedNotifications, rememberNotifications } from "@/lib/notificationMemory";
import { handedOffPost, handOffPost } from "@/lib/postHandoff";
import { clearScreenMemory } from "@/lib/screenMemory";
import type { ClientPostSchema, NotificationGroup } from "@/lib/types/type";

const post = (id: string) => ({ PostID: id }) as ClientPostSchema;
const list = [{ groupKey: "a" }] as NotificationGroup[];

beforeEach(clearScreenMemory);

it("hands over the tapped post, keeping only recent ones", () => {
  for (let i = 0; i < 40; i++) handOffPost(post(`p${i}`));
  expect(handedOffPost("p39")).toEqual(post("p39"));
  expect(handedOffPost("p0")).toBeUndefined();
});

it("shows remembered notifications only to the person they belong to", () => {
  rememberNotifications("ada", "all", list);
  expect(rememberedNotifications("ada", "all")).toBe(list);
  expect(rememberedNotifications("ada", "mentions")).toBeUndefined();
  expect(rememberedNotifications("bola", "all")).toBeUndefined();
  expect(rememberedNotifications("", "all")).toBeUndefined();
  rememberNotifications("bola", "mentions", list);
  expect(rememberedNotifications("ada", "all")).toBeUndefined();
});

it("forgets everything when the session ends", () => {
  handOffPost(post("p"));
  rememberNotifications("ada", "all", list);
  clearScreenMemory();
  expect(handedOffPost("p")).toBeUndefined();
  expect(rememberedNotifications("ada", "all")).toBeUndefined();
});
