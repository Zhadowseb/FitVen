// Where Home's cards stand (src/Utils/homeBoard.js) and what counts as a tap
// (src/Utils/calmTap.js). The rules and these tests came from the prototype the
// owner approved, so a failure here means Home feels different under the finger.
// They run on the narrowest phone, an ordinary one and a wide one.
//
// What would go wrong quietly: two cards on top of each other, a card outside the
// screen, a neighbour that flickers while one is dragged, a dropped card that is
// moved with snapping off, and a swipe that opens the card it started on.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadAppModule = require("./lib/loadAppModule");

const L = loadAppModule("src/Utils/homeBoard.js");
const { TAP, scrolled, stillRolling, touchIsTap } = loadAppModule("src/Utils/calmTap.js");
const root = path.resolve(__dirname, "..");

function test(name, run) {
  try {
    run();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}

const rectOf = (id, x, y, w, h) => ({ id, x, y, w, h });
const get = (list, id) => list.find((rect) => rect.id === id);
const same = (a, b) => a.x === b.x && a.y === b.y;
const sameAll = (a, b) => a.length === b.length && a.every((rect) => same(rect, get(b, rect.id)));

function noOverlap(list) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      assert.equal(L.overlapArea(list[i], list[j]), 0, `${list[i].id} and ${list[j].id}`);
    }
  }
}

// The tallest empty band across the whole screen, the one above the first included.
function band(list) {
  let bottom = L.TOP - L.SPACE;
  let most = 0;

  for (const rect of [...list].sort((a, b) => a.y - b.y)) {
    most = Math.max(most, rect.y - bottom);
    bottom = Math.max(bottom, rect.y + rect.h);
  }

  return most;
}

const seen = { on: 0, off: 0, toggled: 0 };

for (const W of [320, 360, 412]) {
  const half = (W - 2 * 16 - 10) / 2;
  const full = W - 32;
  const RIGHT = W - 16 - half;
  const home = () => [
    rectOf("friends", 16, 28, full, 132),
    rectOf("streak", 16, 184, half, 112),
    rectOf("pr", RIGHT, 184, half, 112),
    rectOf("note", 16, 320, full, 194),
    rectOf("center", 16, 538, full, 124),
    rectOf("quick", 0, 684, W, 196),
  ];
  const drag = (base, id, x, y, before) => {
    const from = get(base, id);

    return L.whileDragging(base, { ...from, x, y }, from, before, W);
  };
  const drop = (rects, id, x, y, snap) => {
    const from = get(rects, id);
    const target = L.keepInside({ ...from, x, y }, W, rects);

    return L.settle(L.whileDragging(rects, target, from, null, W), target, W, snap);
  };

  /* ------------------------------------------------- while the finger drags -- */

  test(`${W}: a small overlap moves nobody`, () => {
    const base = home();
    const out = drag(base, "center", 16, 538 - 20);

    for (const rect of base) {
      if (rect.id !== "center") assert.ok(same(get(out, rect.id), rect), rect.id);
    }
  });

  test(`${W}: a large card up: the note moves to the empty place, and back again`, () => {
    const base = home();
    const out = drag(base, "center", 16, 330);

    assert.ok(get(out, "note").y > 440);
    assert.ok(same(get(out, "quick"), get(base, "quick")), "the split need not move");
    assert.ok(same(get(drag(base, "center", 16, 538, out), "note"), get(base, "note")));
  });

  test(`${W}: a large card down: the neighbour moves up to the place it came from`, () => {
    assert.equal(get(drag(home(), "note", 16, 500), "center").y, 320);
  });

  test(`${W}: a small card sideways: the neighbour changes side about halfway`, () => {
    const base = home();
    const step = half + 10;

    assert.ok(same(get(drag(base, "streak", 16 + step * 0.32, 190), "pr"), get(base, "pr")));

    const out = drag(base, "streak", 16 + step * 0.8, 190);

    assert.equal(get(out, "pr").x, 16);
    assert.equal(get(out, "pr").y, 184);

    const far = drag(base, "streak", 16 + step * 0.4, 900, out);

    assert.ok(same(get(far, "pr"), get(base, "pr")), "goes back when the finger is away");
  });

  test(`${W}: halfway is halfway: the switch comes between 40 and 75 percent`, () => {
    const base = home();

    for (const [id, other, axis] of [["streak", "pr", "x"], ["center", "quick", "y"]]) {
      const from = get(base, id);
      let at = null;

      for (let d = 0; d < 300 && at === null; d++) {
        const pos = { x: from.x, y: from.y, [axis]: from[axis] + d };

        if (!same(get(drag(base, id, pos.x, pos.y), other), get(base, other))) {
          at = L.coverage(get(base, other), { ...from, ...pos });
        }
      }

      assert.ok(at > 0.4 && at < 0.75, `${id}: ${at}`);
    }
  });

  test(`${W}: the neighbour does not flicker around the limit`, () => {
    const base = home();
    const middle = 16 + (half + 10) * 0.6;
    let before = null;
    let flips = 0;
    let was = null;

    for (let i = 0; i < 60; i++) {
      before = drag(base, "streak", middle + (i % 2) * 2 + i / 30, 190, before);
      const now = get(before, "pr").x;

      if (was !== null && now !== was) flips++;
      was = now;
    }

    assert.ok(flips <= 1, String(flips));
  });

  /* ---------------------------------------------------------------- the drop -- */

  test(`${W}: the dropped card stays exactly there, and nothing overlaps`, () => {
    const base = home();
    const from = get(base, "streak");
    const target = { ...from, x: 86.5, y: 601.25 };
    const out = L.afterDrop(L.whileDragging(base, target, from, null, W), target, W);

    assert.deepEqual(get(out, "streak"), target);
    noOverlap(out);
  });

  test(`${W}: random drags: no overlap, nobody lost, all inside the screen`, () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    for (let run = 0; run < 400; run++) {
      let rects = home();
      let before = null;

      for (let step = 0; step < 8; step++) {
        const from = rects[Math.floor(random() * rects.length)];
        const want = {
          ...from,
          x: random() * (W + 40) - 40,
          y: random() * 1300 - 100,
          h: from.id === "note" ? L.noteHeight(2 + Math.floor(random() * 12)) : from.h,
        };
        const target = L.keepInside(want, W, rects);
        const during = L.whileDragging(rects, target, from, before, W);

        assert.equal(during.length, 6);
        noOverlap(during.filter((rect) => rect.id !== target.id));
        before = during;
        rects = L.afterDrop(during, target, W);
        assert.deepEqual(get(rects, target.id), target);
        assert.equal(rects.length, 6);
        noOverlap(rects);

        for (const rect of rects) {
          assert.ok(rect.x >= 0 && rect.x + rect.w <= W + 0.01, `${rect.id} x=${rect.x}`);
          assert.ok(rect.y >= L.TOP - 0.01, `${rect.id} y=${rect.y}`);
        }
      }
    }
  });

  test(`${W}: large cards only move up and down`, () => {
    const kept = L.keepInside(rectOf("note", 90, 400, full, 194), W, home());

    assert.equal(kept.x, 16);
    assert.equal(kept.y, 400);
    assert.equal(L.keepInside(rectOf("quick", 50, 400, W, 196), W, home()).x, 0);
  });

  test(`${W}: the first free place: the empty half, else at the bottom`, () => {
    const base = home();
    const but = (id) => base.filter((rect) => rect.id !== id);

    assert.deepEqual(L.firstFree(but("streak"), half, 112, W), { x: 16, y: 184 });
    assert.deepEqual(L.firstFree(but("pr"), half, 112, W), { x: RIGHT, y: 184 });
    assert.deepEqual(L.firstFree(base, full, 124, W), { x: 16, y: 896 });
    assert.deepEqual(L.firstFree([], full, 124, W), { x: 16, y: L.TOP });
  });

  test(`${W}: an empty Home gives its first card a place`, () => {
    assert.deepEqual(L.tidy([], W), []);
    assert.deepEqual(L.clearOverlaps([], null), []);
    assert.ok(Number.isFinite(L.maxBottom([])));

    for (const [w, h] of [[full, 140], [half, 112], [W, 196]]) {
      const me = { id: "new", ...L.firstFree([], w, h, W), w, h };

      for (const [rect] of [[me], L.tidy([me], W)]) {
        assert.ok(rect.x >= 0 && rect.x + w <= W && rect.y >= 0 && rect.y < 100);
      }
    }
  });

  /* ---------------------------------------------------------------- snapping -- */

  const lonely = () => [
    rectOf("friends", 16, 28, full, 132),
    rectOf("pr", RIGHT - 6.7, 196, half, 116),
    rectOf("note", 16, 543, full, 194),
    rectOf("center", 16, 757, full, 124),
  ];

  test(`${W}: a record alone on the right: the empty band closes, the room on the left stays`, () => {
    assert.ok(band(lonely()) > 200);

    const out = L.closeGaps(lonely());

    assert.deepEqual(
      out.map((rect) => [rect.id, rect.x, rect.y]),
      [["friends", 16, 16], ["pr", RIGHT - 6.7, 164], ["note", 16, 296], ["center", 16, 506]]
    );
    assert.deepEqual(L.closeGaps(out), out, "a second time changes nothing");
  });

  test(`${W}: snapping leaves a tidy layout alone and tidies another`, () => {
    const start = [
      rectOf("friends", 16, 16, full, 132),
      rectOf("streak", 16, 164, half, 116),
      rectOf("pr", RIGHT, 164, half, 116),
      rectOf("note", 16, 296, full, 194),
      rectOf("center", 16, 506, full, 124),
      rectOf("quick", 0, 646, W, 196),
    ];

    assert.ok(sameAll(L.tidy(start, W), start));
    assert.deepEqual(
      L.tidy(lonely(), W).map((rect) => [rect.id, rect.x, rect.y]),
      [["friends", 16, 16], ["pr", RIGHT, 164], ["note", 16, 296], ["center", 16, 506]]
    );
  });

  test(`${W}: a drop in the middle goes to the nearest column, else the other, else down`, () => {
    const base = L.tidy(home().filter((rect) => rect.id !== "streak"), W);
    const add = (list, x, y) => L.settle(list, rectOf("new", x, y, half, 112), W, true);
    const { y } = get(base, "pr");

    assert.equal(get(add(base, 60, y + 12), "new").x, 16);
    assert.equal(get(add(base, 60, y + 12), "new").y, y, "level with the one beside it");
    assert.equal(get(add(base, W / 2 - 50, y), "new").x, 16, "the right one is taken");

    const more = L.settle(add(base, 16, y), rectOf("another", 100, y + 5, half, 112), W, true);

    noOverlap(more);
    assert.ok(band(more) <= L.SPACE + 0.01);
  });

  test(`${W}: without snapping the dropped card and the gaps stay`, () => {
    const out = drop(home(), "streak", 90, 1200, false);

    assert.deepEqual([get(out, "streak").x, get(out, "streak").y], [90, 1200]);

    for (const rect of home()) {
      if (rect.id !== "streak") assert.ok(same(rect, get(out, rect.id)), rect.id);
    }

    assert.ok(band(out) > 200);
  });

  test(`${W}: random edits with and without snapping`, () => {
    let seed = 11;
    const random = (n) => (seed = (seed * 16807) % 2147483647) % n;

    for (let run = 0; run < 1500; run++) {
      let snap = run % 2 === 0;
      let rects = snap ? L.tidy(home(), W) : home();
      const neat = (list) => (snap ? L.tidy(list, W) : list);

      for (let step = 0; step < 12; step++) {
        const was = rects;
        const one = rects[random(rects.length)];
        const what = random(7);
        // Who may move with snapping off (null: everybody who makes room).
        let may = null;

        if (what <= 1) {
          const x = random(W + 40) - 40;
          const y = random(1500) - 100;

          rects = drop(rects, one.id, x, y, snap);

          const target = L.keepInside({ ...one, x, y }, W, was);

          if (!snap) {
            assert.ok(same(get(rects, one.id), target), "exactly where it was dropped");
            if (was.every((o) => o.id === one.id || L.overlapArea(o, target) === 0)) may = [one.id];
          }
        } else if (what === 2 && rects.length > 2) {
          rects = neat(rects.filter((rect) => rect.id !== one.id));
          may = [];
          assert.ok(sameAll(neat(was), was), "undo gives the layout back");
        } else if (what === 3 && rects.length > 2) {
          const less = neat(rects.filter((rect) => rect.id !== one.id));

          rects = neat(
            L.afterDrop(drop(less, less[0].id, random(300), random(900), snap), one, W)
          );
        } else if (what === 4 && rects.length < 12) {
          const [w, h] = random(2) ? [half, 116] : [full, 88];

          rects = neat([
            ...rects,
            { id: `new${step}`, ...L.firstFree(rects, w, h, W), w, h },
          ]);
          may = [`new${step}`];
        } else if (what === 5) {
          const target = { ...one, h: 54 + random(6) * 30 };

          rects = neat(L.afterDrop(L.whileDragging(rects, target, one, null, W), target, W));
          if (!snap) assert.ok(same(get(rects, one.id), one));
        } else if (what === 6) {
          snap = !snap;
          rects = neat(rects);
          if (!snap) assert.ok(sameAll(rects, was), "off moves nothing");
          else assert.ok(sameAll(L.clearOverlaps(was, null), was), "undo can put it back");
          seen.toggled++;
        }

        const order = (list) =>
          [...list].sort((p, q) => p.y - q.y || p.x - q.x).map((rect) => `${rect.id} ${rect.x}`);

        assert.deepEqual(order(L.closeGaps(rects)), order(rects), "closing gaps keeps order and x");
        noOverlap(rects);
        assert.ok(Math.min(...rects.map((rect) => rect.y)) >= L.TOP - 0.01, `above the top: ${what}`);
        for (const rect of rects) assert.ok(rect.x >= 0 && rect.x + rect.w <= W + 0.01);
        assert.ok(sameAll(L.clearOverlaps(rects, null), rects), "opens again as it stood");

        if (snap) {
          seen.on++;
          assert.ok(band(rects) <= L.SPACE + 0.01, `${what}: ${band(rects)}`);
          for (const rect of rects) {
            assert.ok(
              rect.w >= full || Math.abs(rect.x - 16) < 0.01 || Math.abs(rect.x - RIGHT) < 0.01,
              `x=${rect.x}`
            );
          }
          assert.ok(sameAll(L.tidy(rects, W), rects), "a second time changes nothing");
        } else {
          seen.off++;
          if (may) {
            for (const rect of was) {
              if (!may.includes(rect.id) && get(rects, rect.id)) {
                assert.ok(same(rect, get(rects, rect.id)), `${what}: ${rect.id} moved`);
              }
            }
          }
        }
      }
    }
  });
}

assert.ok(seen.on > 9000 && seen.off > 9000 && seen.toggled > 1500, JSON.stringify(seen));

/* ----------------------------------------------------- sizes and scrolling -- */

test("heights go in whole lines and fixed steps", () => {
  assert.equal(L.linesFor(L.noteHeight(6)), 6);
  assert.equal(L.linesFor(L.noteHeight(6) + 14), 6);
  assert.equal(L.linesFor(L.noteHeight(6) + 16), 7);
  assert.equal(L.linesFor(-500), L.MIN_LINES);
  assert.equal(L.linesFor(9999), L.MAX_LINES);
  assert.equal(L.stepFor(0, 20, 2), 0);
  assert.equal(L.stepFor(0, 30, 2), 1);
  assert.equal(L.stepFor(1, -200, 2), 0);
});

test("the note is clear of the keyboard while somebody writes", () => {
  const room = 340;

  for (const [y, h] of [[320, 194], [900, 194], [28, 104], [700, 320]]) {
    for (const scroll of [0, 250, 900]) {
      const to = L.scrollForTyping(y, h, scroll, room);

      assert.ok(y - to >= 0 && y + h - to <= room, `${y} ${h} ${scroll}: ${to}`);
    }
  }
});

test("Home scrolls with the finger 90 points from either edge", () => {
  const h = 609;
  const push = (at) => L.edgePush(at, h);

  assert.equal(push(0), -1);
  assert.equal(push(45), -0.5);
  assert.ok(push(89) < 0);
  assert.equal(push(90), 0);
  assert.equal(push(h - 90), 0);
  assert.ok(push(h - 89) > 0);
  assert.equal(push(h - 45), 0.5);
  assert.equal(push(h), 1);
  for (const d of [0, 10, 37, 60, 90]) assert.equal(push(d) + push(h - d), 0);
});

test("the buttons on the lifted card: at least 44 x 44 and never on each other", () => {
  for (const [w, h] of [[153, 140], [173, 140], [342, 78], [342, 140], [378, 220], [302, 90]]) {
    const all = Object.entries(L.marks(w, h));

    for (const [name, box] of all) {
      assert.ok(box.w >= 44 && box.h >= 44, name);
      assert.ok(box.x >= -24 && box.y >= -24 && box.x + box.w <= w + 24 && box.y + box.h <= h + 24);
      for (const [other, its] of all) {
        if (other !== name) assert.equal(L.overlapArea(box, its), 0, `${name}/${other} ${w}x${h}`);
      }
    }
  }
});

/* ------------------------------------------------------------------ a tap -- */

// A finger as a phone sees it: too long or too far is no tap, and the page follows
// past Android's own limit of 8. path = [ms, y] since it landed; movedAt = when the
// page last moved, counted from that moment.
function finger(steps, { movedAt = -5000, canScroll = true } = {}) {
  let page = 500;

  for (const [ms, y] of steps) {
    if (canScroll && Math.abs(y) > 8) page = 500 - (y - Math.sign(y) * 8);
    if (ms > TAP.ms || Math.abs(y) > TAP.slop) return false;
  }

  return touchIsTap(stillRolling(movedAt, 0), 500, page);
}

test("a swipe or a slow drag is not a tap", () => {
  const swipe = [[0, 0], [30, -14], [60, -40], [90, -70]];

  assert.equal(finger(swipe), false);
  assert.equal(finger(swipe, { canScroll: false }), false);
  assert.equal(finger([[0, 0], [40, -12], [80, 0]]), false, "out and back again");
  assert.equal(finger([[0, 0], [150, -5], [280, -11]]), false);
  assert.equal(finger([[0, 0], [200, -4], [450, -6]]), false);
});

test("a page that moved under the finger is not a tap", () => {
  assert.equal(touchIsTap(false, 500, 503), false);
  assert.equal(touchIsTap(false, 500, 500.4), true, "rounding");
  assert.equal(scrolled(200, 200, 0), false);
  assert.equal(scrolled(200, 200.5, 0), true);
});

test("a finger that stops a rolling page only stops it", () => {
  assert.equal(finger([[0, 0], [80, 0]], { movedAt: -10 }), false);
  assert.equal(finger([[0, 0], [250, 0]], { movedAt: -60 }), false);
  assert.equal(finger([[0, 0], [80, 1]], { movedAt: -TAP.rest }), true, "at rest again");
  assert.equal(finger([[0, 0], [80, 1]], { movedAt: -200 }), true);
});

test("a calm tap may shake 3 to 5 points", () => {
  for (const y of [0, 3, -4, 5]) assert.equal(finger([[0, 0], [60, y], [140, y / 2]]), true, String(y));
  assert.ok(TAP.slop >= 8 && TAP.slop <= 10);
});

/* ------------------------------------------------------- on the UI thread -- */

// Everything a gesture calls runs there, where a function without "worklet" is a
// crash and a default value cannot see the module's constants.
test("every function in the two files is a worklet without default values", () => {
  for (const file of ["src/Utils/homeBoard.js", "src/Utils/calmTap.js"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
    const functions = [...source.matchAll(/function (\w+)\(([^)]*)\) \{\n(.*)\n/g)];

    assert.ok(functions.length >= 3, file);
    for (const [, name, args, first] of functions) {
      assert.doesNotMatch(args, /=/, `${file} ${name}`);
      // Only measured while drawing, never in a gesture.
      if (name !== "marks") assert.match(first, /"worklet";/, `${file} ${name}`);
    }
  }
});

console.log("Home board: places, snapping and taps are as approved, from 320 to 412 wide.");
