import express from "express";
import http from "http";
import { WebSocketServer } from "ws";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, "public")));

const clients = new Map();
const hosts = new Map();

function broadcastHosts() {
  const list = Array.from(hosts.values()).map((h) => ({ id: h.id, name: h.name }));
  for (const { ws } of clients.values()) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: "hosts", hosts: list }));
    }
  }
}

function safeSend(ws, msg) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function removeClient(id) {
  const info = clients.get(id);
  if (!info) return;
  if (info.role === "host") {
    hosts.delete(id);
    broadcastHosts();
  }
  clients.delete(id);
}

let nextId = 1;
function newId() {
  nextId += 1;
  return `c${nextId}`;
}

wss.on("connection", (ws) => {
  const id = newId();
  clients.set(id, { id, ws, role: "viewer", name: "" });
  safeSend(ws, { type: "welcome", id });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    const info = clients.get(id);
    if (!info) return;

    if (msg.type === "hello") {
      info.role = msg.role === "host" ? "host" : "viewer";
      info.name = typeof msg.name === "string" ? msg.name.trim().slice(0, 60) : "";
      if (info.role === "host") {
        hosts.set(id, { id, name: info.name || "Host" });
        broadcastHosts();
      } else {
        safeSend(ws, { type: "hosts", hosts: Array.from(hosts.values()) });
      }
      return;
    }

    if (msg.type === "list") {
      safeSend(ws, { type: "hosts", hosts: Array.from(hosts.values()) });
      return;
    }

    if (msg.type === "call") {
      const host = hosts.get(msg.hostId);
      if (!host) {
        safeSend(ws, { type: "error", message: "Host not found" });
        return;
      }
      const hostInfo = clients.get(host.id);
      if (!hostInfo) {
        safeSend(ws, { type: "error", message: "Host offline" });
        return;
      }
      safeSend(hostInfo.ws, { type: "incoming", from: id, name: info.name || "Viewer" });
      return;
    }

    if (msg.type === "signal" && msg.to && msg.data) {
      const target = clients.get(msg.to);
      if (!target) return;
      safeSend(target.ws, { type: "signal", from: id, data: msg.data });
      return;
    }

    if (msg.type === "hangup" && msg.to) {
      const target = clients.get(msg.to);
      if (!target) return;
      safeSend(target.ws, { type: "hangup", from: id });
      return;
    }
  });

  ws.on("close", () => {
    removeClient(id);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
