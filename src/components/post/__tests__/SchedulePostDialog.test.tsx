import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { SchedulePostDialog } from "@/components/post/SchedulePostDialog";
import { toLocalInputValue } from "@/lib/scheduleInput";

jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));

const hoursFromNow = (h: number) => toLocalInputValue(new Date(Date.now() + h * 60 * 60 * 1000));

function setup(value: string | null = null, onSave = jest.fn()) {
  render(<SchedulePostDialog open onOpenChange={() => {}} value={value} onSave={onSave} />);
  return onSave;
}

describe("SchedulePostDialog", () => {
  it("won't save until a time is chosen", () => {
    setup();
    expect(screen.getByRole("button", { name: "Schedule" })).toBeDisabled();
  });

  it("saves the chosen time as an ISO string", async () => {
    const onSave = setup();
    fireEvent.change(screen.getByLabelText("Publish time"), { target: { value: hoursFromNow(3) } });
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });

  it("refuses a time that is too soon and says why", async () => {
    const onSave = setup();
    fireEvent.change(screen.getByLabelText("Publish time"), { target: { value: toLocalInputValue(new Date(Date.now() - 3600_000)) } });
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/minute/i);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("fills the input from a quick pick", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "In 1 hour" }));
    expect((screen.getByLabelText("Publish time") as HTMLInputElement).value).not.toBe("");
  });

  it("shows a problem the save reports and stays open", async () => {
    const onSave = jest.fn().mockResolvedValue("Couldn't change the time.");
    setup(null, onSave);
    fireEvent.change(screen.getByLabelText("Publish time"), { target: { value: hoursFromNow(3) } });
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't change the time.");
  });

  it("clears an existing schedule", async () => {
    const onSave = setup(new Date(Date.now() + 3600_000).toISOString());
    await userEvent.click(screen.getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));
  });
});
