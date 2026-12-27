// Where Home's cards stand: how neighbours make room while one is dragged, where
// it lands, snapping, and the first free place for a new one. Pure functions on
// rectangles { id, x, y, w, h }, so Node can test them (scripts/test-home-board.js)
// and the UI thread can run them ("worklet"). They came from the approved
// prototype as they were; change a number here and Home feels different.

export const SPACE = 16; // the ordinary space between cards; more than that is wasted and gets closed
export const TOP = SPACE; // the highest a card can stand
export const GAP = SPACE; // the space left when a card makes room for another
export const MARGIN = 16;
export const EDGE = 7; // how close to the screen's edge a small card can be dragged
export const LINE = 30; // one line of the note
export const NOTE_PAD = 14; // 6 + 6 of padding and 1 + 1 of border
export const MIN_LINES = 2;
export const MAX_LINES = 30;

export function overlapArea(a, b) {
  "worklet";
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0.5 && h > 0.5 ? w * h : 0;
}

// How much of the smaller of the two is covered, 0 to 1.
export function coverage(a, b) {
  "worklet";
  return overlapArea(a, b) / Math.min(a.w * a.h, b.w * b.h);
}

function sameColumn(a, b) {
  "worklet";
  return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5;
}

function sortedCopy(rects, skipId) {
  "worklet";
  const out = [];
  for (const r of rects) {
    if (r.id !== skipId) out.push({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h });
  }
  out.sort((a, b) => a.y - b.y || a.x - b.x);
  return out;
}

function byTop(list) {
  "worklet";
  list.sort((a, b) => a.y - b.y || a.x - b.x);
}

function indexOf(list, id) {
  "worklet";
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return i;
  return -1;
}

function hitsAny(rect, list, skipId) {
  "worklet";
  for (const r of list) {
    if (r.id !== skipId && r.id !== rect.id && overlapArea(rect, r) > 0) return true;
  }
  return false;
}

export function maxBottom(rects) {
  "worklet";
  let m = TOP;
  for (const r of rects) m = Math.max(m, r.y + r.h);
  return m;
}

// The highest number `i` can get when everything above it closes up.
function highestY(list, i) {
  "worklet";
  const tops = [];
  for (let a = 0; a <= i; a++) {
    let t = TOP;
    for (let b = 0; b < a; b++) {
      if (list[b].y < list[a].y && sameColumn(list[a], list[b])) {
        t = Math.max(t, tops[b] + list[b].h + GAP);
      }
    }
    tops.push(Math.min(t, list[a].y));
  }
  return tops[i];
}

// The lowest number `i` can get without pushing the ones under it.
function lowestFreeY(list, i) {
  "worklet";
  let low = Infinity;
  for (let b = 0; b < list.length; b++) {
    if (b !== i && list[b].y >= list[i].y + list[i].h - 0.5 && sameColumn(list[i], list[b])) {
      low = Math.min(low, list[b].y - GAP - list[i].h);
    }
  }
  return Math.max(low, list[i].y);
}

function moveUp(list, i, y) {
  "worklet";
  list[i].y = y;
  const moved = [i];
  for (let k = i - 1; k >= 0; k--) {
    let hit = false;
    for (const m of moved) {
      const up = list[m].y - GAP - list[k].h;
      if (sameColumn(list[k], list[m]) && list[k].y > up) {
        list[k].y = up;
        hit = true;
      }
    }
    if (hit) moved.push(k);
  }
}

// Moves number `i` down to y and pushes the ones under it. Returns how far the
// others were moved.
function moveDown(list, i, y) {
  "worklet";
  list[i].y = y;
  const moved = [i];
  let pushed = 0;
  for (let k = 0; k < list.length; k++) {
    if (k === i) continue;
    const from = list[k].y;
    for (const m of moved) {
      if (overlapArea(list[k], list[m]) > 0) list[k].y = Math.max(list[k].y, list[m].y + list[m].h + GAP);
    }
    if (list[k].y !== from) {
      moved.push(k);
      pushed += list[k].y - from;
    }
  }
  return pushed;
}

// The safety net: no card lies on another. `fixed`, when given, stays put.
export function clearOverlaps(list, fixed) {
  "worklet";
  const settled = fixed ? [fixed] : [];
  const rest = sortedCopy(list, fixed ? fixed.id : null);
  for (const r of rest) {
    let again = true;
    while (again) {
      again = false;
      for (const s of settled) {
        if (overlapArea(r, s) > 0) {
          r.y = s.y + s.h + GAP;
          again = true;
        }
      }
    }
    settled.push(r);
  }
  return settled;
}

// Closes wasted space: a band across the whole screen with no card in it becomes
// ordinary space, and everything under it moves up together. Empty room beside a
// narrow card stays, and nobody changes x or order.
export function closeGaps(rects) {
  "worklet";
  const list = sortedCopy(rects, null);
  let bottom = TOP - SPACE;
  let up = 0;
  for (const r of list) {
    const end = r.y + r.h;
    up += Math.max(0, r.y - bottom - SPACE);
    bottom = Math.max(bottom, end);
    r.y -= up;
  }
  return list;
}

// While the finger drags. `base` is where everyone stood before the lift, so they
// go back by themselves when the finger moves away. `from` is the lifted card's
// place in it: empty now, and a neighbour may take it. `before` (optional) is the
// last answer; it makes the switch a little slow, so a neighbour does not jump
// back and forth.
export function whileDragging(base, drag, from, before, width) {
  "worklet";
  const start = sortedCopy(base, drag.id);
  const list = sortedCopy(base, drag.id);
  for (const orig of start) {
    const covered = coverage(orig, drag);
    if (covered < 0.2) continue;
    byTop(list);
    const i = indexOf(list, orig.id);
    const small = Math.min(orig.h, drag.h);
    let was = null;
    if (before) for (const b of before) if (b.id === orig.id) was = b;
    const away = was && (Math.abs(was.x - orig.x) > 1 || Math.abs(was.y - orig.y) > 1);

    const options = [];
    if (orig.w < width * 0.7) {
      for (const x of [from.x, MARGIN, width - MARGIN - orig.w]) {
        if (Math.abs(x - orig.x) < orig.w * 0.4 || x < EDGE || x + orig.w > width - EDGE) continue;
        const spot = { id: orig.id, x, y: list[i].y, w: orig.w, h: orig.h };
        if (!hitsAny(spot, list, drag.id)) options.push({ kind: "side", spot, dist: Math.abs(x - orig.x) });
      }
    }
    const fromAbove = from.y + from.h / 2 < orig.y + orig.h / 2;
    if (fromAbove) {
      const y = Math.max(highestY(list, i), from.y);
      if (orig.y - y >= small * 0.5) {
        options.push({ kind: "up", spot: { id: orig.id, x: orig.x, y, w: orig.w, h: orig.h }, dist: orig.y - y });
      }
    } else {
      const y = Math.min(lowestFreeY(list, i), from.y + from.h - orig.h);
      if (y - orig.y >= small * 0.5) {
        options.push({ kind: "down", spot: { id: orig.id, x: orig.x, y, w: orig.w, h: orig.h }, dist: y - orig.y });
      }
    }

    if (options.length === 0) {
      // No empty place to swap to: it moves down under the lifted one.
      if (covered > (away ? 0.42 : 0.5)) moveDown(list, i, Math.max(list[i].y, drag.y + drag.h + GAP));
      continue;
    }
    let best = null;
    let bestScore = covered * 900 + (away ? 60 : 0);
    for (const o of options) {
      const score = o.dist * 0.3 + coverage(o.spot, drag) * 900;
      if (score < bestScore) {
        best = o;
        bestScore = score;
      }
    }
    if (!best) continue;
    if (best.kind === "side") list[i].x = best.spot.x;
    else if (best.kind === "up") moveUp(list, i, best.spot.y);
    else moveDown(list, i, best.spot.y);
  }
  const out = clearOverlaps(list, null);
  out.push(drag);
  return out;
}

// When the finger lets go: the dropped card stays exactly where it is, and the
// others move as little as they can until nothing overlaps.
export function afterDrop(rects, drop, width) {
  "worklet";
  const list = sortedCopy(rects, drop.id);
  for (const { id } of sortedCopy(rects, drop.id)) {
    byTop(list);
    const i = indexOf(list, id);
    const r = list[i];
    if (overlapArea(r, drop) === 0) continue;
    const down = drop.y + drop.h + GAP;
    const trial = sortedCopy(list, null);
    const at = indexOf(trial, r.id);
    let best = "down";
    let bestCost = down - r.y + moveDown(trial, at, down) * 0.5;
    let bestX = r.x;
    const up = drop.y - GAP - r.h;
    if (up >= highestY(list, i) && r.y - up < bestCost) {
      best = "up";
      bestCost = r.y - up;
    }
    if (r.w < width * 0.7) {
      for (const x of [MARGIN, width - MARGIN - r.w, drop.x - GAP - r.w, drop.x + drop.w + GAP]) {
        if (x < EDGE || x + r.w > width - EDGE) continue;
        const spot = { id: r.id, x, y: r.y, w: r.w, h: r.h };
        if (overlapArea(spot, drop) > 0 || hitsAny(spot, list, drop.id)) continue;
        if (Math.abs(x - r.x) < bestCost) {
          best = "side";
          bestCost = Math.abs(x - r.x);
          bestX = x;
        }
      }
    }
    if (best === "side") r.x = bestX;
    else if (best === "up") moveUp(list, i, up);
    else moveDown(list, i, down);
  }
  return clearOverlaps(list, drop);
}

// Too little space, up or down, between two cards in the same column?
function tooClose(a, b) {
  "worklet";
  return sameColumn(a, b) && a.y < b.y + b.h + GAP - 0.01 && b.y < a.y + a.h + GAP - 0.01;
}

function fits(r, placed) {
  "worklet";
  for (const p of placed) if (tooClose(r, p)) return false;
  return true;
}

function column(x, w, width) {
  "worklet";
  return x + w / 2 <= width / 2 ? MARGIN : width - MARGIN - w;
}

const LEVEL = 40; // two narrow cards this close in height count as standing side by side

// Snapping: the whole layout in place. Narrow cards in the left or right column,
// wide ones across, ordinary space between and no empty band. A tidy layout comes
// out unchanged.
export function tidy(rects, width) {
  "worklet";
  let list = sortedCopy(rects, null);
  for (let round = 0; round < 12; round++) {
    const placed = [];
    for (const r of list) {
      const at = { id: r.id, x: r.x, y: Math.max(r.y, TOP), w: r.w, h: r.h };
      if (r.w >= width * 0.7) at.x = r.w >= width ? 0 : MARGIN;
      else {
        at.x = column(r.x, r.w, width);
        // On top of another: use the other column when there is room.
        let taken = false;
        for (const p of placed) if (coverage(at, p) > 0.35) taken = true;
        if (taken) {
          const other = { id: at.id, x: at.x === MARGIN ? width - MARGIN - at.w : MARGIN, y: at.y, w: at.w, h: at.h };
          if (fits(other, placed)) at.x = other.x;
        }
        // Nearly level with the one beside it: level.
        for (const p of placed) {
          if (p.w < width * 0.7 && !sameColumn(at, p) && Math.abs(p.y - at.y) <= LEVEL) {
            const level = { id: at.id, x: at.x, y: p.y, w: at.w, h: at.h };
            if (fits(level, placed)) at.y = p.y;
          }
        }
      }
      let again = true;
      while (again) {
        again = false;
        for (const p of placed) {
          if (tooClose(at, p)) {
            at.y = p.y + p.h + GAP;
            again = true;
          }
        }
      }
      placed.push(at);
    }
    const next = closeGaps(placed);
    let same = true;
    for (const r of next) {
      const o = list[indexOf(list, r.id)];
      if (Math.abs(o.x - r.x) > 0.01 || Math.abs(o.y - r.y) > 0.01) same = false;
    }
    list = next;
    if (same) break;
  }
  return list;
}

// Where a dropped card belongs with snapping on.
function snapped(rects, d, width) {
  "worklet";
  const out = { id: d.id, x: d.x, y: d.y, w: d.w, h: d.h };
  if (d.w >= width * 0.7) return out;
  out.x = column(d.x, d.w, width);
  for (const r of rects) {
    if (r.id === d.id) continue;
    const c = coverage(out, r);
    if (c > 0.35) {
      const other = { id: d.id, x: out.x === MARGIN ? width - MARGIN - d.w : MARGIN, y: d.y, w: d.w, h: d.h };
      if (!hitsAny(other, rects, d.id)) return other;
    } else if (c > 0 && d.y + d.h / 2 > r.y + r.h / 2) out.y = r.y + r.h + GAP; // only just touched the one above
  }
  return out;
}

// The drop. With snapping everything falls into place; without it the card stays
// exactly where it is and only the others make room.
export function settle(rects, d, width, snap) {
  "worklet";
  return snap ? tidy(afterDrop(rects, snapped(rects, d, width), width), width) : afterDrop(rects, d, width);
}

// The buttons on the lifted card, from its panel's top left corner. `w` and `h` are
// the panel's size.
export const TOUCH = 44;
export function marks(w, h) {
  return {
    remove: { x: w - 31, y: -21, w: TOUCH, h: TOUCH },
    gear: { x: -13, y: h - 23, w: TOUCH, h: TOUCH },
    handle: { x: w / 2 - 44, y: h - 24, w: 88, h: TOUCH },
  };
}

// The first free place from the top for a new card.
export function firstFree(rects, w, h, width) {
  "worklet";
  const full = w >= width * 0.7;
  const left = w >= width ? 0 : MARGIN;
  const ys = [TOP];
  const xs = [left];
  if (!full) xs.push(width - MARGIN - w);
  for (const r of rects) {
    ys.push(r.y + r.h + GAP);
    // Level with a neighbour, too, where the room beside it is empty.
    if (!full) ys.push(r.y);
  }
  ys.sort((a, b) => a - b);
  for (const y of ys) {
    for (const x of xs) {
      let free = true;
      for (const r of rects) {
        if (overlapArea({ x: x - 4, y: y - 4, w: w + 8, h: h + 8 }, r) > 0) free = false;
      }
      if (!free) continue;
      // A small card beside it: line up with that.
      for (const r of rects) {
        const beside = { x: x - 4, y: r.y, w: w + 8, h };
        if (!full && r.w < width * 0.7 && Math.abs(r.y - y) <= 40 && !hitsAny(beside, rects, null)) return { x, y: r.y };
      }
      return { x, y };
    }
  }
  return { x: left, y: maxBottom(rects) + GAP };
}

export function keepInside(rect, width, others) {
  "worklet";
  let floor = TOP;
  for (const r of others) if (r.id !== rect.id) floor = Math.max(floor, r.y + r.h);
  const full = rect.w >= width * 0.7;
  const x = full ? (rect.w >= width ? 0 : MARGIN) : Math.min(Math.max(rect.x, EDGE), width - EDGE - rect.w);
  return { id: rect.id, x, y: Math.min(Math.max(rect.y, TOP), floor + 400), w: rect.w, h: rect.h };
}

export function noteHeight(lines) {
  "worklet";
  return lines * LINE + NOTE_PAD;
}

// Where to scroll so the note is clear of the keyboard. `room` is the height from
// the top of Home to the keyboard.
export function scrollForTyping(y, h, scroll, room) {
  "worklet";
  return Math.max(0, Math.min(y - 8, Math.max(scroll, y + h + 12 - room)));
}

export const ZONE = 90; // this close to the edge Home starts to scroll
// How hard it scrolls with the finger `at` below the top of Home: -1 at the very
// top, 1 at the very bottom, 0 in between.
export function edgePush(at, h) {
  "worklet";
  if (at < ZONE) return -Math.min(1, (ZONE - at) / ZONE);
  if (at > h - ZONE) return Math.min(1, (at - h + ZONE) / ZONE);
  return 0;
}

// Whole lines, wherever the handle is.
export function linesFor(height) {
  "worklet";
  return Math.min(MAX_LINES, Math.max(MIN_LINES, Math.round((height - NOTE_PAD) / LINE)));
}

// Steps between fixed sizes: 45 points each.
export function stepFor(startIndex, dy, count) {
  "worklet";
  return Math.min(count - 1, Math.max(0, startIndex + Math.round(dy / 45)));
}
