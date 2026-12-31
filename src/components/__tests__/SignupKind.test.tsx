import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";

import First from "@/components/pg/first";
import Third from "@/components/pg/third";
import signups from "@/redux/signupSlice";

function setup(step = <First />) {
  const store = configureStore({ reducer: { signups }, middleware: (d) => d({ serializableCheck: false }) });
  render(
    <Provider store={store}>
      {step}
    </Provider>
  );
  return store;
}
const next = () => screen.getByRole("button", { name: "Next" });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("starts as a person and asks for both names", async () => {
  const store = setup();
  expect(screen.getByRole("radio", { name: "Person" })).toBeChecked();
  type("Firstname", "Ada");
  expect(next()).toBeDisabled();
  type("Lastname", "Lovelace");
  await act(async () => void fireEvent.click(next()));
  expect(store.getState().signups).toMatchObject({ currentStep: 1, formData: { accountType: "human" } });
});

it("asks an organization for one name only", async () => {
  const store = setup();
  fireEvent.click(screen.getByRole("radio", { name: "Organization" }));
  expect(screen.queryByLabelText("Lastname")).toBeNull();
  type("Organization name", "   ");
  expect(next()).toBeDisabled();
  type("Organization name", "Acme Foods");
  await act(async () => void fireEvent.click(next()));
  expect(store.getState().signups).toMatchObject({
    currentStep: 1,
    formData: { accountType: "organization", firstname: "Acme Foods" },
  });
});

it("has a last step whose Submit button really submits the form", () => {
  setup(<Third />);
  expect(screen.getByRole("button", { name: "Submit" })).toHaveAttribute("type", "submit");
});
