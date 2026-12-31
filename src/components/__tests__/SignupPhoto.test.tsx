import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";

import Signup from "@/app/accounts/signup/clientComps";
import signups, { setCurrentStep, setFormData } from "@/redux/signupSlice";
import user from "@/redux/userSlice";

const submit = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }), useSearchParams: () => new URLSearchParams() }));
jest.mock("@/components/pg/submitButton", () => ({ __esModule: true, default: (...a: unknown[]) => submit(...a) }));
jest.mock("@/components/AccountComponentWrapper", () => ({ __esModule: true, default: ({ body }: { body: React.ReactNode }) => body }));
jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn() } }));

it("sends the address of the photo it just uploaded", async () => {
  const bucket = "https://profile-display-images.s3.eu-north-1.amazonaws.com/";
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ url: bucket, fields: { key: "2026/ada.png" } }) })
    .mockResolvedValueOnce({ ok: true }) as never;
  submit.mockResolvedValue({ requiresEmailConfirmation: true, email: "ada@example.com" });
  const store = configureStore({ reducer: { signups, user }, middleware: (d) => d({ serializableCheck: false }) });
  store.dispatch(setFormData({ password: "Str0ng!Pass2026", file: new File(["x"], "ada.png", { type: "image/png" }) }));
  store.dispatch(setCurrentStep(2));
  render(
    <Provider store={store}>
      <Signup />
    </Provider>
  );
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Submit" })));
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit.mock.calls[0][0].displayPicture).toMatch(/^https:\/\/profile-display-images\.s3.*2026\/ada\.png$/);
});
