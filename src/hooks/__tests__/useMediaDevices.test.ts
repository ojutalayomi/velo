import { act, renderHook } from "@testing-library/react";

import { useMediaDevices } from "@/hooks/useMediaDevices";

it("reads the devices again once the microphone is allowed, which is when they get their names", async () => {
  let label = "";
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      enumerateDevices: async () => [{ kind: "audioinput", deviceId: "spk", label }],
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    },
  });
  const { result, rerender } = renderHook(({ media }) => useMediaDevices(true, media), {
    initialProps: { media: null as MediaStream | null },
  });
  await act(async () => {});
  expect(result.current.outputs).toEqual([]);
  label = "Speakerphone";
  await act(async () => rerender({ media: {} as MediaStream }));
  expect(result.current.outputs.map((d) => d.label)).toEqual(["Speakerphone"]);
});
