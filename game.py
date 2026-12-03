"""Ludo game logic (pure Python, no Flask)."""
import random

COLORS = ["Red", "Green", "Yellow", "Blue"]
START = [0, 13, 26, 39]          # absolute start cell of each colour on the 52-cell track
SAFE = {0, 8, 13, 21, 26, 34, 39, 47}
FINISH = 56                      # -1 = yard, 0..50 track, 51..55 home column, 56 = done


class Game:
    def __init__(self, colors):
        self.colors = colors
        self.pos = {c: [-1] * 4 for c in colors}
        self.turn = 0
        self.dice = None
        self.dice_by = None
        self.rolled = False
        self.movable = []
        self.sixes = 0
        self.winners = []
        self.inactive = set()
        self.over = False
        self.recorded = False
        self.msg = ""

    @property
    def current(self):
        return self.colors[self.turn]

    @staticmethod
    def abs_cell(color, p):
        return (START[color] + p) % 52 if 0 <= p <= 50 else None

    def can_move(self, c, i, d):
        p = self.pos[c][i]
        if p == -1:
            return d == 6
        return p != FINISH and p + d <= FINISH

    def roll(self):
        d = random.randint(1, 6)
        c = self.current
        self.dice, self.dice_by = d, c
        self.sixes = self.sixes + 1 if d == 6 else 0
        mv = [i for i in range(4) if self.can_move(c, i, d)]
        if self.sixes >= 3:
            self.msg = f"{COLORS[c]}: teen 6! Baari gayi."
            self.next_turn(False)
        elif not mv:
            self.msg = f"{COLORS[c]}: koi move nahi."
            self.next_turn(False)
        else:
            self.movable, self.rolled, self.msg = mv, True, ""

    def move(self, i):
        if not self.rolled or i not in self.movable:
            return False
        c, d = self.current, self.dice
        p = self.pos[c][i]
        new = 0 if p == -1 else p + d
        self.pos[c][i] = new
        extra = d == 6
        self.msg = ""
        if new <= 50:
            a = self.abs_cell(c, new)
            if a not in SAFE:
                for oc in self.colors:
                    if oc == c:
                        continue
                    for j, op in enumerate(self.pos[oc]):
                        if 0 <= op <= 50 and self.abs_cell(oc, op) == a:
                            self.pos[oc][j] = -1
                            extra = True
                            self.msg = f"{COLORS[c]} ne {COLORS[oc]} ka token kaat diya!"
        if new == FINISH:
            extra = True
            self.msg = f"{COLORS[c]} ka token ghar pahunch gaya!"
            if all(x == FINISH for x in self.pos[c]):
                self.winners.append(c)
                extra = False
        self.rolled, self.movable = False, []
        self.check_over()
        self.next_turn(extra)
        return True

    def next_turn(self, extra):
        if self.over:
            return
        self.rolled, self.movable = False, []
        if extra and self.current not in self.winners and self.current not in self.inactive:
            return
        self.sixes = 0
        for _ in range(len(self.colors)):
            self.turn = (self.turn + 1) % len(self.colors)
            if self.current not in self.winners and self.current not in self.inactive:
                break

    def check_over(self):
        if self.over:
            return
        act = [c for c in self.colors if c not in self.winners and c not in self.inactive]
        if len(act) <= 1:
            self.winners += act
            self.over = True
            self.rolled, self.movable = False, []

    def to_dict(self):
        return {"colors": self.colors, "pos": self.pos, "current": self.current,
                "dice": self.dice, "dice_by": self.dice_by, "rolled": self.rolled,
                "movable": self.movable, "winners": self.winners, "over": self.over,
                "msg": self.msg}
