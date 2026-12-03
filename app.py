import json, os, random, string
from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit, join_room, leave_room
from game import Game

app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "ludo-dev-secret")
socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")

rooms = {}    # code -> room dict
sids = {}     # socket id -> room code
LB_FILE = "leaderboard.json"
try:
    with open(LB_FILE) as f:
        board = json.load(f)
except Exception:
    board = {}   # name -> {"wins": n, "games": n}


def save_board():
    try:
        with open(LB_FILE, "w") as f:
            json.dump(board, f)
    except Exception:
        pass


def top():
    rows = sorted(board.items(), key=lambda kv: (-kv[1]["wins"], kv[1]["games"]))[:10]
    return [{"name": k, **v} for k, v in rows]


def clean(s, n):
    return " ".join(str(s or "").split())[:n]


def find(sid):
    r = rooms.get(sids.get(sid))
    if not r:
        return None, None
    return r, next((p for p in r["players"] if p["sid"] == sid), None)


def push(r):
    g = r["game"]
    socketio.emit("state", {
        "code": r["code"], "host": r["host"],
        "players": [{"name": p["name"], "color": p["color"], "connected": p["connected"]} for p in r["players"]],
        "game": g.to_dict() if g else None,
    }, to=r["code"])


def say(r, name, msg, color=None):
    socketio.emit("chat", {"name": name, "msg": msg, "color": color}, to=r["code"])


def after(r):
    g = r["game"]
    if g and g.over and not g.recorded:
        g.recorded = True
        for p in r["players"]:
            board.setdefault(p["name"], {"wins": 0, "games": 0})["games"] += 1
        if g.winners:
            w = next((p for p in r["players"] if p["color"] == g.winners[0]), None)
            if w:
                board[w["name"]]["wins"] += 1
        save_board()
        socketio.emit("leaderboard", top())
    push(r)


def lobby_open(r):
    return r["game"] is None or r["game"].over


def add_player(r, name):
    r["players"].append({"sid": request.sid, "name": name, "color": None, "connected": True})
    join_room(r["code"])
    sids[request.sid] = r["code"]
    emit("joined", {"name": name, "code": r["code"]})
    say(r, "System", f"{name} aa gaya")
    push(r)


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/health")
def health():
    return "ok"


@socketio.on("connect")
def on_connect():
    emit("leaderboard", top())


@socketio.on("create_room")
def create_room(d):
    name = clean(d.get("name"), 12)
    if not name:
        return emit("err", "Pehle naam likho")
    code = "".join(random.choices(string.ascii_uppercase, k=4))
    while code in rooms:
        code = "".join(random.choices(string.ascii_uppercase, k=4))
    r = rooms[code] = {"code": code, "host": name, "players": [], "game": None}
    add_player(r, name)


@socketio.on("join_room")
def join(d):
    name = clean(d.get("name"), 12)
    r = rooms.get(clean(d.get("code"), 4).upper())
    if not name:
        return emit("err", "Pehle naam likho")
    if not r:
        return emit("err", "Room nahi mila")
    if not lobby_open(r):
        return emit("err", "Game shuru ho chuka hai")
    if len(r["players"]) >= 4:
        return emit("err", "Room full hai (max 4)")
    if any(p["name"].lower() == name.lower() for p in r["players"]):
        return emit("err", "Ye naam room me pehle se hai")
    add_player(r, name)


@socketio.on("start_game")
def start_game():
    r, p = find(request.sid)
    if not r or p["name"] != r["host"] or not lobby_open(r):
        return
    r["players"] = [x for x in r["players"] if x["connected"]]
    n = len(r["players"])
    if n < 2:
        return emit("err", "Kam se kam 2 players chahiye")
    cols = {2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3]}[n]
    for x, c in zip(r["players"], cols):
        x["color"] = c
    r["game"] = Game(cols)
    say(r, "System", "Game shuru! Best of luck 🎲")
    push(r)


@socketio.on("roll")
def roll():
    r, p = find(request.sid)
    g = r and r["game"]
    if not g or g.over or g.current != p["color"] or g.rolled:
        return
    g.roll()
    after(r)


@socketio.on("move")
def move(d):
    r, p = find(request.sid)
    g = r and r["game"]
    if not g or g.over or g.current != p["color"]:
        return
    try:
        i = int(d.get("token"))
    except (TypeError, ValueError):
        return
    if g.move(i):
        after(r)


@socketio.on("chat")
def chat(d):
    r, p = find(request.sid)
    msg = clean(d.get("msg"), 200)
    if r and msg:
        say(r, p["name"], msg, p["color"])


@socketio.on("disconnect")
def on_disconnect():
    r, p = find(request.sid)
    sids.pop(request.sid, None)
    if not r or not p:
        return
    leave_room(r["code"])
    g = r["game"]
    if g and not g.over:
        p["connected"] = False
        g.inactive.add(p["color"])
        g.check_over()
        if g.current == p["color"]:
            g.next_turn(False)
    else:
        r["players"].remove(p)
    alive = [x for x in r["players"] if x["connected"]]
    if not alive:
        rooms.pop(r["code"], None)
        return
    if r["host"] == p["name"]:
        r["host"] = alive[0]["name"]
    say(r, "System", f"{p['name']} chala gaya")
    after(r)


if __name__ == "__main__":
    socketio.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 5000)),
                 debug=True, allow_unsafe_werkzeug=True)
