const socket = io();
const COLORS = ["Red", "Green", "Yellow", "Blue"];
const CVAR = ["#e04545", "#3aa655", "#f2b925", "#2f7fd8"];
const START = [0, 13, 26, 39], SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
const FACES = ["🎲", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
const $ = id => document.getElementById(id);

let me = localStorage.getItem("ludo_name") || "", room = null, tokenEls = {}, autoKey = "";
$("name").value = me;
const qr = new URLSearchParams(location.search).get("room");
if (qr) $("code").value = qr.toUpperCase();

// ---------- board geometry (15x15 grid) ----------
const PATH = [];
const seg = (r, c, dr, dc, n) => { for (let i = 0; i < n; i++) PATH.push([r + dr * i, c + dc * i]); };
seg(6,1,0,1,5); seg(5,6,-1,0,6); seg(0,7,0,1,2); seg(1,8,1,0,5);
seg(6,9,0,1,6); seg(7,14,1,0,2); seg(8,13,0,-1,5); seg(9,8,1,0,6);
seg(14,7,0,-1,2); seg(13,6,-1,0,5); seg(8,5,0,-1,6); seg(7,0,-1,0,2);
const HOME = [
  [1,2,3,4,5].map(i => [7, i]), [1,2,3,4,5].map(i => [i, 7]),
  [13,12,11,10,9].map(i => [7, i]), [13,12,11,10,9].map(i => [i, 7]),
];
const ORG = [[0,0],[9,0],[9,9],[0,9]]; // [row, col] origin per colour (red, green, yellow, blue)
const YARD = [0,1,2,3].map(c => {
  const [orow, ocol] = [[0,0],[0,9],[9,9],[9,0]][c];
  return [[2,2],[4,2],[2,4],[4,4]].map(([dx,dy]) => [ocol + dx, orow + dy]);
});

function xy(c, pos, i) {
  if (pos < 0) return YARD[c][i];
  let rc;
  if (pos <= 50) rc = PATH[(START[c] + pos) % 52];
  else if (pos < 56) rc = HOME[c][pos - 51];
  else {
    const o = (i - 1.5) * 0.28;
    return [[6.75, 7.5 + o], [7.5 + o, 6.75], [8.25, 7.5 + o], [7.5 + o, 8.25]][c];
  }
  return [rc[1] + 0.5, rc[0] + 0.5];
}

function buildBoard() {
  const b = $("board"), info = {};
  PATH.forEach(([r, c], i) => info[r + "," + c] = { t: "track", i });
  HOME.forEach((h, col) => h.forEach(([r, c]) => info[r + "," + c] = { t: "home", col }));
  for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) {
    if (r >= 6 && r <= 8 && c >= 6 && c <= 8) continue;
    const d = document.createElement("div");
    d.style.gridRow = r + 1; d.style.gridColumn = c + 1;
    if ((r < 6 || r > 8) && (c < 6 || c > 8)) {
      const col = r < 6 ? (c < 6 ? 0 : 1) : (c < 6 ? 3 : 2);
      const lr = r < 6 ? r : r - 9, lc = c < 6 ? c : c - 9;
      d.className = "cell yard c" + col + (lr >= 1 && lr <= 4 && lc >= 1 && lc <= 4 ? " yin" : "");
    } else {
      d.className = "cell";
      const f = info[r + "," + c];
      if (f.t === "home") d.className += " c" + f.col;
      else {
        const si = START.indexOf(f.i);
        if (si >= 0) d.className += " c" + si;
        if (SAFE.includes(f.i)) d.textContent = "★";
      }
    }
    b.appendChild(d);
  }
  const ctr = document.createElement("div"); ctr.className = "center"; b.appendChild(ctr);
  YARD.forEach((spots, c) => spots.forEach(([x, y]) => {
    const s = document.createElement("div"); s.className = "spot";
    s.style.background = CVAR[c]; s.style.left = x / 15 * 100 + "%"; s.style.top = y / 15 * 100 + "%";
    b.appendChild(s);
  }));
}
buildBoard();

// ---------- tokens ----------
function syncTokens(g, myC) {
  if (!g) { Object.values(tokenEls).forEach(e => e.remove()); tokenEls = {}; return; }
  const items = [], groups = {};
  g.colors.forEach(c => g.pos[c].forEach((p, i) => {
    const [x, y] = xy(c, p, i);
    const it = { c, i, p, x, y };
    items.push(it);
    if (p >= 0 && p < 56) (groups[x + "," + y] = groups[x + "," + y] || []).push(it);
  }));
  Object.values(groups).forEach(a => a.forEach((it, k) => it.x += (k - (a.length - 1) / 2) * 0.22));
  const keep = new Set();
  items.forEach(it => {
    const key = it.c + "-" + it.i; keep.add(key);
    let el = tokenEls[key];
    if (!el) {
      el = tokenEls[key] = document.createElement("div");
      el.className = "token t" + it.c;
      el.onclick = () => el.classList.contains("can") && socket.emit("move", { token: it.i });
      $("board").appendChild(el);
    }
    el.style.left = it.x / 15 * 100 + "%"; el.style.top = it.y / 15 * 100 + "%";
    el.classList.toggle("can", !g.over && g.rolled && g.current === myC && it.c === myC && g.movable.includes(it.i));
  });
  Object.keys(tokenEls).forEach(k => { if (!keep.has(k)) { tokenEls[k].remove(); delete tokenEls[k]; } });
}

// ---------- render ----------
function render() {
  $("landing").classList.toggle("hidden", !!room);
  $("room").classList.toggle("hidden", !room);
  if (!room) return;
  const g = room.game, my = room.players.find(p => p.name === me), myC = my ? my.color : null;
  const nameOf = c => (room.players.find(p => p.color === c) || {}).name || COLORS[c];
  $("rcode").textContent = room.code;

  const ul = $("players"); ul.innerHTML = "";
  room.players.forEach(p => {
    const li = document.createElement("li");
    if (g && !g.over && g.current === p.color) li.className = "turn";
    const dot = document.createElement("span"); dot.className = "dot";
    if (p.color !== null) dot.style.background = CVAR[p.color];
    const t = document.createElement("span"); t.style.flex = "1";
    t.textContent = p.name + (p.name === room.host ? " 👑" : "") + (p.name === me ? " (tu)" : "") + (p.connected ? "" : " – offline");
    const rank = g ? g.winners.indexOf(p.color) : -1;
    li.append(dot, t, document.createTextNode(rank >= 0 ? "#" + (rank + 1) : ""));
    ul.appendChild(li);
  });

  const live = g && !g.over, myTurn = live && g.current === myC;
  $("start").classList.toggle("hidden", !(room.host === me && !live));
  $("start").textContent = g ? "Dobara khelo" : "Game shuru karo";
  $("dicebox").classList.toggle("hidden", !g);
  $("roll").disabled = !(myTurn && !g.rolled);
  $("dice").textContent = g && g.dice ? FACES[g.dice] : FACES[0];

  let st;
  if (!g) st = room.players.length < 2 ? "Dost ko room code bhejo (2–4 players)." : "Host game shuru kar sakta hai.";
  else if (g.over) st = "🏆 Winner: " + nameOf(g.winners[0]);
  else st = myTurn ? (g.rolled ? "Token chuno 👆" : "Teri baari! Dice phenko.") : nameOf(g.current) + " ki baari…";
  $("status").textContent = (st + " " + (g && g.msg ? g.msg : "")).trim();

  syncTokens(g, myC);
  if (myTurn && g.rolled && g.movable.length === 1) {
    const key = JSON.stringify(g.pos) + g.dice;
    if (key !== autoKey) { autoKey = key; setTimeout(() => socket.emit("move", { token: g.movable[0] }), 700); }
  }
}

// ---------- chat / leaderboard / toast ----------
function addChat({ name, msg, color }) {
  const d = document.createElement("div");
  if (name === "System") { d.className = "sys"; d.textContent = msg; }
  else {
    const b = document.createElement("b"); b.textContent = name + ": ";
    if (color !== null && color !== undefined) b.style.color = CVAR[color];
    d.append(b, document.createTextNode(msg));
  }
  $("chat").appendChild(d); $("chat").scrollTop = 1e9;
}
function toast(m) {
  const t = $("toast"); t.textContent = m; t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2200);
}
function sendChat() {
  const v = $("msg").value.trim();
  if (v) socket.emit("chat", { msg: v });
  $("msg").value = "";
}

// ---------- events ----------
$("create").onclick = () => { me = $("name").value.trim(); localStorage.setItem("ludo_name", me); socket.emit("create_room", { name: me }); };
$("join").onclick = () => { me = $("name").value.trim(); localStorage.setItem("ludo_name", me); socket.emit("join_room", { name: me, code: $("code").value }); };
$("start").onclick = () => socket.emit("start_game");
$("roll").onclick = () => { $("dice").classList.add("shake"); setTimeout(() => $("dice").classList.remove("shake"), 450); socket.emit("roll"); };
$("copy").onclick = () => { navigator.clipboard.writeText(location.origin + "/?room=" + room.code); toast("Link copy ho gaya"); };
$("send").onclick = sendChat;
$("msg").onkeydown = e => { if (e.key === "Enter") sendChat(); };

socket.on("joined", d => { me = d.name; });
socket.on("state", s => { room = s; render(); });
socket.on("chat", addChat);
socket.on("err", toast);
socket.on("leaderboard", rows => {
  const ol = $("lb"); ol.innerHTML = "";
  if (!rows.length) { ol.innerHTML = "<li>Abhi koi game nahi khela</li>"; return; }
  rows.forEach(r => { const li = document.createElement("li"); li.textContent = `${r.name} – ${r.wins} jeet / ${r.games} games`; ol.appendChild(li); });
});
