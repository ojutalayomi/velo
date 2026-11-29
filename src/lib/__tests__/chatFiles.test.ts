/** @jest-environment node */
import { DeleteObjectsCommand } from "@aws-sdk/client-s3";

import { CHAT_FILES_BUCKET, deleteChatObjects } from "../chatFiles";

const client = (errors?: { Code: string }[]) => {
  const send = jest.fn(async (_command: DeleteObjectsCommand) => ({ Errors: errors }));
  return { send: send as never, calls: send.mock.calls };
};

it("deletes from the chat bucket, in requests of at most 1000 keys, skipping empty keys", async () => {
  const c = client();
  const keys = Array.from({ length: 2500 }, (_, i) => `2026/f-${i}.png`).concat(["", ""]);
  await deleteChatObjects(keys, c);
  expect(c.calls).toHaveLength(3);
  const inputs = c.calls.map(([cmd]) => cmd.input);
  expect(inputs.every((i) => i.Bucket === CHAT_FILES_BUCKET)).toBe(true);
  expect(inputs.map((i) => i.Delete!.Objects!.length)).toEqual([1000, 1000, 500]);
});

it("sends nothing for nothing", async () => {
  const c = client();
  await deleteChatObjects(["", ""], c);
  expect(c.calls).toHaveLength(0);
});

it("throws when S3 reports objects it could not delete", async () => {
  await expect(deleteChatObjects(["a"], client([{ Code: "AccessDenied" }]))).rejects.toThrow(/AccessDenied/);
});
