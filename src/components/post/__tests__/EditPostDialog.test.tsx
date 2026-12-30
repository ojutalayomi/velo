import { act, fireEvent, render, screen } from "@testing-library/react";

import { EditPostDialog } from "@/components/post/EditPostDialog";
import { toast } from "@/lib/toast";

const mockHandlers = new Map<string, (data: unknown) => void>();
const mockSocket = {
  connected: true,
  on: (event: string, handler: (data: unknown) => void) => mockHandlers.set(event, handler),
  off: (event: string) => mockHandlers.delete(event),
  emit: jest.fn(),
};
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => mockSocket }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "me", verified: true } }) }));
jest.mock("@/hooks/useCaptionLimit", () => ({ useCaptionLimit: () => 20 }));
jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));
jest.mock("@ojutalayomi/react-textarea-enhanced", () => ({
  TextAreaBox: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea aria-label="Post text" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const post = { PostID: "p1", Caption: "old", Type: "post", Image: [] } as never;
const setup = () => {
  const onClose = jest.fn();
  const onSaved = jest.fn();
  render(<EditPostDialog post={post} onClose={onClose} onSaved={onSaved} />);
  return { onClose, onSaved };
};
const type = (value: string) => fireEvent.change(screen.getByLabelText("Post text"), { target: { value } });
const save = () => screen.getByRole("button", { name: "Save" });

beforeEach(() => {
  mockSocket.connected = true;
  mockHandlers.clear();
  mockSocket.emit.mockClear();
});

it("can only save a real change that fits", () => {
  setup();
  expect(save()).toBeDisabled();
  type("   ");
  expect(save()).toBeDisabled();
  type("x".repeat(21));
  expect(save()).toBeDisabled();
  type("new");
  expect(save()).toBeEnabled();
});

it("closes once the server has saved it", () => {
  const { onClose, onSaved } = setup();
  type("new");
  fireEvent.click(save());
  expect(mockSocket.emit).toHaveBeenCalledWith("editPost", { postId: "p1", caption: "new" });
  const update = { Caption: "new", EditedAt: "now" };
  act(() => mockHandlers.get("edit_post_response")?.({ postId: "other", success: true, message: "" }));
  expect(onClose).not.toHaveBeenCalled();
  act(() => mockHandlers.get("edit_post_response")?.({ postId: "p1", success: true, message: "ok", update }));
  expect(onSaved).toHaveBeenCalledWith(update);
  expect(onClose).toHaveBeenCalled();
});

it("keeps the words when the server refuses", () => {
  const { onClose } = setup();
  type("new");
  fireEvent.click(save());
  act(() => mockHandlers.get("edit_post_response")?.({ postId: "p1", success: false, message: "Too late" }));
  expect(toast.error).toHaveBeenCalledWith("Too late");
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Post text")).toHaveValue("new");
});

it("sends nothing while disconnected, and says so", () => {
  mockSocket.connected = false;
  const { onClose } = setup();
  type("new");
  fireEvent.click(save());
  expect(mockSocket.emit).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("not connected"));
  expect(onClose).not.toHaveBeenCalled();
});
