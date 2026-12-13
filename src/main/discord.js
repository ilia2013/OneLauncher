// Статус в Discord: «Играет в Minecraft · сборка». Нужен Application ID с discord.com/developers.
const net = require('net');

let sock = null, connecting = false, ready = false, appId = '', pending = null, retry = null;

function frame(op, data) {
  const json = Buffer.from(JSON.stringify(data));
  const b = Buffer.alloc(8 + json.length);
  b.writeInt32LE(op, 0); b.writeInt32LE(json.length, 4); json.copy(b, 8);
  return b;
}
function pipePath(i) { return process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${i}` : `${process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp'}/discord-ipc-${i}`; }

function connect(i = 0) {
  if (!appId || sock || (connecting && i === 0)) return;
  connecting = true;
  const s = net.createConnection(pipePath(i));
  s.once('connect', () => {
    sock = s; connecting = false;
    s.write(frame(0, { v: 1, client_id: appId }));
  });
  s.on('data', d => {
    try {
      const msg = JSON.parse(d.slice(8).toString());
      if (msg.evt === 'READY') { ready = true; if (pending) send(pending); }
    } catch {}
  });
  s.on('error', () => { s.destroy(); if (!sock && i < 9) connect(i + 1); else if (!sock) { connecting = false; drop(); } });
  s.on('close', () => { if (sock === s) drop(); });
}
function drop() {
  sock = null; ready = false;
  clearTimeout(retry);
  if (connecting) return;
  if (appId) retry = setTimeout(() => connect(0), 30000); // Discord могли открыть позже
}
function send(activity) {
  if (!sock || !ready) return;
  sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: String(Date.now()) + Math.random() }));
}

function configure(id) {
  id = String(id || '').trim();
  if (!/^\d{15,22}$/.test(id)) id = '';
  if (id === appId) return;
  appId = id;
  if (sock) { const o = sock; sock = null; ready = false; try { o.destroy(); } catch {} }
  if (appId) connect(0);
}
function setActivity(a) {
  // a: null — убрать статус; иначе { details, state, start }
  const act = a ? { details: a.details, state: a.state, timestamps: a.start ? { start: Math.floor(a.start / 1000) } : undefined, assets: { large_image: 'logo', large_text: 'OneLauncher' }, instance: false } : null;
  pending = act;
  if (!appId) return;
  if (!sock) return connect(0);
  if (!ready) return; // отправим после READY
  send(act);
}
const status = () => ({ enabled: !!appId, connected: ready });

module.exports = { configure, setActivity, status };
