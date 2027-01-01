import { acquireLocalMedia, PeerLink } from "@/lib/call/callPeer";

/** Two people in one page, joined by a real WebRTC connection. `without` ("caller" / "joiner") has no camera. */
window.callBetween = async (without) => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  const people = {};
  let why = "";
  for (const name of ["caller", "joiner"]) {
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (c.video && name === without) throw new DOMException("", "NotFoundError");
      return real(c);
    };
    people[name] = { local: await acquireLocalMedia("video", (message) => (why = message)) };
  }
  navigator.mediaDevices.getUserMedia = real;
  const link = (me, other) => {
    people[me].link = new PeerLink({
      callId: "c", remoteUserId: other, localStream: people[me].local, iceServers: [], video: true,
      socket: {
        emit: (event, data) => {
          const to = people[other].link;
          if (event === "webrtc:offer") void to.handleOffer(data.offer);
          else if (event === "webrtc:answer") void to.handleAnswer(data.answer);
          else void to.addCandidate(data.candidate);
        },
      },
      onRemoteStream: (_, stream) => {
        people[me].remote = stream;
        // Played, as the call screen does: the sound is only measured then.
        people[me].player ??= new Audio();
        people[me].player.srcObject = stream;
        void people[me].player.play().catch(() => {});
      },
      onState: (_, state) => (people[me].state = state),
    });
  };
  link("caller", "joiner");
  link("joiner", "caller");
  await people.joiner.link.createOffer(); // the one who joins offers
  const until = async (test) => {
    for (let i = 0; i < 100; i++) {
      if (await test()) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  const gets = (name, kind) =>
    until(async () => {
      for (const s of (await people[name].link.pc.getStats()).values()) {
        if (s.type === "inbound-rtp" && s.kind === kind && (kind === "audio" ? s.totalAudioEnergy > 0 : s.framesDecoded > 3)) return people[name].remote.getTracks().some((t) => t.kind === kind);
      }
      return false;
    });
  const other = without === "caller" ? "joiner" : "caller";
  const result = { why, sound: (await gets("caller", "audio")) && (await gets("joiner", "audio")), sees: await gets(without, "video") };
  const camera = (await real({ video: true })).getVideoTracks()[0];
  people[without].local.addTrack(camera);
  await people[without].link.replaceTrack(camera);
  result.later = await gets(other, "video");
  for (const p of Object.values(people)) {
    p.link.close();
    p.player.srcObject = null;
    p.local.getTracks().forEach((t) => t.stop());
  }
  return result;
};
