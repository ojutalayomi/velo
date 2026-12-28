import { audioOutputs } from "@/hooks/useMediaDevices";

const device = (kind: string, label: string) => ({ kind, label, deviceId: label }) as MediaDeviceInfo;
const names = (all: MediaDeviceInfo[], pickSpeaker: boolean) => audioOutputs(all, pickSpeaker).map((d) => d.label);

it("offers speakers where the page may choose one", () => {
  const all = [device("audioinput", "Headset microphone"), device("audiooutput", "Default"), device("audiooutput", "Headset")];
  expect(names(all, true)).toEqual(["Default", "Headset"]);
});

it("offers Android's sound routes, which are listed as microphones", () => {
  const all = ["Default", "Speakerphone", "Headset earpiece", "Bluetooth headset"].map((l) => device("audioinput", l));
  expect(names(all, false)).toEqual(["Speakerphone", "Headset earpiece", "Bluetooth headset"]);
});

it("offers nothing where neither works, or before the microphone is allowed (no names yet)", () => {
  expect(names([device("audioinput", "iPhone Microphone"), device("audioinput", "")], false)).toEqual([]);
});
