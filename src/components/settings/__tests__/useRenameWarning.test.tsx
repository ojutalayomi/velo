import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { useRenameWarning } from "../useRenameWarning";

const onAnswer = jest.fn();
function Form({ verified, name }: { verified: boolean; name: string }) {
  const { confirmRename, renameWarning } = useRenameWarning({ verified, name: "Ada Obi", username: "ada" });
  return (
    <>
      <button onClick={async () => onAnswer(await confirmRename({ name, username: "ada" }))}>Save</button>
      {renameWarning}
    </>
  );
}
const save = () => fireEvent.click(screen.getByText("Save"));

beforeEach(() => onAnswer.mockClear());

it("asks a verified person first, and saves only on a yes", async () => {
  render(<Form verified name="Ada Eze" />);
  save();
  fireEvent.click(await screen.findByText("Keep my name"));
  await waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(false));
  save();
  fireEvent.click(await screen.findByText("Change it"));
  await waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(true));
});

it.each([
  ["the name is the same", true, "Ada Obi"],
  ["there is no badge", false, "Ada Eze"],
])("does not ask when %s", async (_when, verified, name) => {
  render(<Form verified={verified} name={name} />);
  save();
  await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(true));
  expect(screen.queryByText("Change your name?")).toBeNull();
});
