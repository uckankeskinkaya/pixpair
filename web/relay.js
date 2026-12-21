// Cloud live mode: a Supabase project acts as a meeting point, so an agent running anywhere
// (even in a cloud sandbox) and the app on your phone or PC can share a "room".
// The room code is the secret: the database is only reachable through functions that take it.
// Works in browsers and in Node 18+ (fetch). Receiving live updates uses WebSocket (browsers, Node 22+).

export const DEFAULT_RELAY = {
  url: "https://yjxaefrlouedmcxjnhrh.supabase.co",  // filled in by scripts/set-relay.mjs
  key: "sb_publishable_7e7TMhVj4D7M8qxyQgXHMg_94prmG6g",  // publishable key: safe to ship, access is limited by the database functions
};

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export function newRoomCode() {
  const b = new Uint8Array(10);
  globalThis.crypto.getRandomValues(b);
  const s = [...b].map((x) => ALPHABET[x % 32]).join("");
  return s.slice(0, 5) + "-" + s.slice(5);
}
export function normRoom(code) {
  const s = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length !== 10 || [...s].some((c) => !ALPHABET.includes(c))) throw new Error("Geçersiz oda kodu (ör. K7P2X-M9QAB)");
  return s.slice(0, 5) + "-" + s.slice(5);
}

export function makeRelay({ url = DEFAULT_RELAY.url, key = DEFAULT_RELAY.key, room } = {}) {
  if (!url || !key) throw new Error("Bulut sunucusu ayarlanmamış.");
  room = normRoom(room);
  url = url.replace(/\/+$/, "");
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json" };
  const topic = "pixpair:" + room;

  async function rpc(fn, args) {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) });
    const t = await r.text();
    if (!r.ok) { let m = t; try { m = JSON.parse(t).message || m; } catch {} throw new Error("bulut: " + m); }
    return t ? JSON.parse(t) : null;
  }
  async function broadcast(payload) {
    const r = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST", headers, body: JSON.stringify({ messages: [{ topic, event: "update", payload, private: false }] }) });
    if (!r.ok) throw new Error("bulut yayını başarısız: " + r.status);
  }

  return {
    room,
    async get(name) {
      const rows = await rpc("pixpair_get", { p_room: room, p_name: name });
      const row = Array.isArray(rows) ? rows[0] : rows;
      return row && row.pxl ? row : null;
    },
    async list() {
      return (await rpc("pixpair_list", { p_room: room })) || [];
    },
    // meta: { w, h, frames }; extra fields go to live viewers only
    async put(name, pxl, meta, { source = "agent", client = null, order = null, frame = 0 } = {}) {
      const rev = await rpc("pixpair_put", { p_room: room, p_name: name, p_pxl: pxl, p_w: meta.w, p_h: meta.h, p_frames: meta.frames, p_source: source });
      if (order && order.length > 6000) order = null;
      try { await broadcast({ name, pxl, order, frame, source, client, rev }); } catch { /* stored anyway; viewers catch up on reconnect */ }
      return rev;
    },
    // live updates (browser / Node 22+). onMsg({name, pxl, order, frame, source, client, rev}); onStatus("on"|"retry")
    subscribe(onMsg, onStatus = () => {}) {
      const WS = globalThis.WebSocket;
      if (!WS) throw new Error("Bu ortamda WebSocket yok");
      let ws, hb, closed = false, ref = 0, retry = 1000;
      const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
      const open = () => {
        ws = new WS(`${url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`);
        ws.onopen = () => {
          retry = 1000;
          send({ topic: "realtime:" + topic, event: "phx_join", ref: String(++ref), join_ref: "1",
            payload: { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, postgres_changes: [], private: false }, access_token: key } });
          hb = setInterval(() => send({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++ref) }), 25000);
        };
        ws.onmessage = (e) => {
          let m; try { m = JSON.parse(e.data); } catch { return; }
          if (m.event === "phx_reply" && m.topic === "realtime:" + topic) onStatus(m.payload?.status === "ok" ? "on" : "retry");
          if (m.event === "broadcast" && m.payload?.event === "update") onMsg(m.payload.payload);
        };
        ws.onclose = () => {
          clearInterval(hb);
          if (closed) return;
          onStatus("retry");
          setTimeout(open, retry);
          retry = Math.min(retry * 2, 15000);
        };
        ws.onerror = () => { try { ws.close(); } catch {} };
      };
      open();
      return () => { closed = true; clearInterval(hb); try { ws.close(); } catch {} };
    },
  };
}
