const wsStatus = document.getElementById("wsStatus");
const hostNameInput = document.getElementById("hostName");
const viewerNameInput = document.getElementById("viewerName");
const startHostBtn = document.getElementById("startHost");
const stopHostBtn = document.getElementById("stopHost");
const hostNote = document.getElementById("hostNote");
const hostPreview = document.getElementById("hostPreview");
const hostLog = document.getElementById("hostLog");
const hostsList = document.getElementById("hostsList");
const refreshHostsBtn = document.getElementById("refreshHosts");
const viewerNote = document.getElementById("viewerNote");
const viewerVideo = document.getElementById("viewerVideo");
const viewerLog = document.getElementById("viewerLog");

const pcConfig = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

let ws;
let myId = null;
let hostStream = null;
let hostPeers = new Map();
let hostPendingCandidates = new Map();
let viewerPc = null;
let currentHostId = null;
let role = "viewer";
let viewerPendingCandidates = [];

function appendLog(el, text) {
  if (!el) return;
  const time = new Date().toLocaleTimeString();
  el.textContent += `[${time}] ${text}\n`;
  el.scrollTop = el.scrollHeight;
}

function logHost(text) {
  appendLog(hostLog, text);
}

function logViewer(text) {
  appendLog(viewerLog, text);
}

function logStatus(text) {
  wsStatus.textContent = text;
}

function wsSend(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function connectWs() {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${protocol}://${location.host}`);

  ws.addEventListener("open", () => {
    logStatus("Connected");
    logHost("WS connected");
    logViewer("WS connected");
    wsSend({ type: "hello", role: "viewer", name: viewerNameInput.value.trim() || "Viewer" });
  });

  ws.addEventListener("close", () => {
    logStatus("Disconnected");
    logHost("WS disconnected");
    logViewer("WS disconnected");
    setTimeout(connectWs, 1500);
  });

  ws.addEventListener("message", async (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === "welcome") {
      myId = msg.id;
      logHost(`My id: ${myId}`);
      logViewer(`My id: ${myId}`);
      return;
    }

    if (msg.type === "hosts") {
      renderHosts(msg.hosts || []);
      return;
    }

    if (msg.type === "incoming") {
      logHost(`Incoming viewer: ${msg.from}`);
      await ensureHostPeer(msg.from);
      return;
    }

    if (msg.type === "signal") {
      if (role === "host") {
        logHost(`Signal from ${msg.from}`);
        await handleHostSignal(msg.from, msg.data);
      } else {
        logViewer(`Signal from ${msg.from}`);
        await handleViewerSignal(msg.data);
      }
      return;
    }

    if (msg.type === "hangup") {
      if (role === "host") {
        logHost(`Hangup from ${msg.from}`);
        const pc = hostPeers.get(msg.from);
        if (pc) {
          pc.close();
          hostPeers.delete(msg.from);
          hostPendingCandidates.delete(msg.from);
        }
      } else {
        logViewer(`Hangup from ${msg.from}`);
        stopViewer();
      }
    }

    if (msg.type === "error") {
      viewerNote.textContent = msg.message || "Error";
      logViewer(`Error: ${msg.message || "Error"}`);
    }
  });
}

function renderHosts(hosts) {
  hostsList.innerHTML = "";
  if (!hosts.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No active hosts";
    hostsList.appendChild(empty);
    return;
  }
  for (const host of hosts) {
    const row = document.createElement("div");
    row.className = "host-row";

    const label = document.createElement("div");
    label.textContent = host.name || host.id;

    const btn = document.createElement("button");
    btn.textContent = "Watch";
    btn.className = "primary";
    btn.addEventListener("click", () => startViewer(host.id));

    row.appendChild(label);
    row.appendChild(btn);
    hostsList.appendChild(row);
  }
}

async function startHost() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  try {
    hostStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 24, max: 30 } },
      audio: false
    });
  } catch (err) {
    hostNote.textContent = "Screen share denied";
    logHost("Screen share denied");
    return;
  }

  hostPreview.srcObject = hostStream;
  role = "host";
  wsSend({ type: "hello", role: "host", name: hostNameInput.value.trim() || "Host" });
  hostNote.textContent = "Sharing";
  logHost("Sharing started");
  startHostBtn.disabled = true;
  stopHostBtn.disabled = false;

  hostStream.getVideoTracks()[0].addEventListener("ended", () => {
    stopHost();
  });
}

function stopHost() {
  if (hostStream) {
    for (const track of hostStream.getTracks()) track.stop();
  }
  hostStream = null;
  hostPreview.srcObject = null;
  for (const [viewerId, pc] of hostPeers.entries()) {
    pc.close();
    wsSend({ type: "hangup", to: viewerId });
  }
  hostPeers.clear();
  hostPendingCandidates.clear();
  hostNote.textContent = "Not sharing";
  logHost("Sharing stopped");
  startHostBtn.disabled = false;
  stopHostBtn.disabled = true;
  role = "viewer";
  wsSend({ type: "hello", role: "viewer", name: viewerNameInput.value.trim() || "Viewer" });
}

async function ensureHostPeer(viewerId) {
  if (!hostStream) {
    return;
  }
  if (hostPeers.has(viewerId)) return;

  const pc = new RTCPeerConnection(pcConfig);
  hostPeers.set(viewerId, pc);
  hostPendingCandidates.set(viewerId, []);
  logHost(`Peer created for ${viewerId}`);

  for (const track of hostStream.getTracks()) {
    pc.addTrack(track, hostStream);
  }

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      wsSend({ type: "signal", to: viewerId, data: { candidate: event.candidate } });
    }
  };

  pc.onconnectionstatechange = () => {
    logHost(`Peer ${viewerId} state: ${pc.connectionState}`);
    if (["failed", "disconnected", "closed"].includes(pc.connectionState)) {
      pc.close();
      hostPeers.delete(viewerId);
      hostPendingCandidates.delete(viewerId);
    }
  };
}

async function handleHostSignal(viewerId, data) {
  if (!hostStream) return;
  await ensureHostPeer(viewerId);
  const pc = hostPeers.get(viewerId);
  if (!pc) return;

  if (data.sdp) {
    await pc.setRemoteDescription(data.sdp);
    logHost(`Remote SDP set for ${viewerId}`);
    const pending = hostPendingCandidates.get(viewerId) || [];
    while (pending.length) {
      const candidate = pending.shift();
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // ignore
      }
    }
    if (data.sdp.type === "offer") {
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      wsSend({ type: "signal", to: viewerId, data: { sdp: pc.localDescription } });
      logHost(`Answer sent to ${viewerId}`);
    }
  } else if (data.candidate) {
    try {
      if (pc.remoteDescription) {
        await pc.addIceCandidate(data.candidate);
      } else {
        const pending = hostPendingCandidates.get(viewerId) || [];
        pending.push(data.candidate);
        hostPendingCandidates.set(viewerId, pending);
      }
    } catch {
      // ignore
    }
  }
}

async function startViewer(hostId) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  if (currentHostId === hostId) return;

  stopViewer();
  currentHostId = hostId;
  role = "viewer";
  wsSend({ type: "hello", role: "viewer", name: viewerNameInput.value.trim() || "Viewer" });
  wsSend({ type: "call", hostId });

  viewerPc = new RTCPeerConnection(pcConfig);
  viewerPc.addTransceiver("video", { direction: "recvonly" });
  viewerPc.ontrack = (event) => {
    if (event.streams && event.streams[0]) {
      viewerVideo.srcObject = event.streams[0];
    } else {
      const stream = viewerVideo.srcObject instanceof MediaStream ? viewerVideo.srcObject : new MediaStream();
      stream.addTrack(event.track);
      viewerVideo.srcObject = stream;
    }
    logViewer("Track received");
  };
  viewerPc.onicecandidate = (event) => {
    if (event.candidate) {
      wsSend({ type: "signal", to: hostId, data: { candidate: event.candidate } });
    }
  };
  viewerPc.onconnectionstatechange = () => {
    logViewer(`Viewer state: ${viewerPc.connectionState}`);
    if (["failed", "disconnected", "closed"].includes(viewerPc.connectionState)) {
      stopViewer();
    }
  };

  const offer = await viewerPc.createOffer();
  await viewerPc.setLocalDescription(offer);
  wsSend({ type: "signal", to: hostId, data: { sdp: viewerPc.localDescription } });
  viewerNote.textContent = "Connecting...";
  logViewer(`Offer sent to ${hostId}`);
}

async function handleViewerSignal(data) {
  if (!viewerPc) return;
  if (data.sdp) {
    await viewerPc.setRemoteDescription(data.sdp);
    logViewer("Remote SDP set");
    while (viewerPendingCandidates.length) {
      const candidate = viewerPendingCandidates.shift();
      try {
        await viewerPc.addIceCandidate(candidate);
      } catch {
        // ignore
      }
    }
    if (data.sdp.type === "offer") {
      const answer = await viewerPc.createAnswer();
      await viewerPc.setLocalDescription(answer);
      if (currentHostId) {
        wsSend({ type: "signal", to: currentHostId, data: { sdp: viewerPc.localDescription } });
        logViewer(`Answer sent to ${currentHostId}`);
      }
    }
    viewerNote.textContent = "Connected";
  } else if (data.candidate) {
    try {
      if (viewerPc.remoteDescription) {
        await viewerPc.addIceCandidate(data.candidate);
      } else {
        viewerPendingCandidates.push(data.candidate);
      }
    } catch {
      // ignore
    }
  }
}

function stopViewer() {
  if (viewerPc) {
    viewerPc.close();
  }
  viewerPc = null;
  viewerPendingCandidates = [];
  viewerVideo.srcObject = null;
  if (currentHostId) {
    wsSend({ type: "hangup", to: currentHostId });
    logViewer(`Hangup sent to ${currentHostId}`);
  }
  currentHostId = null;
  viewerNote.textContent = "Select a host to watch.";
}

startHostBtn.addEventListener("click", startHost);
stopHostBtn.addEventListener("click", stopHost);
refreshHostsBtn.addEventListener("click", () => wsSend({ type: "list" }));

connectWs();
