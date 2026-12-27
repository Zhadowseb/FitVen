import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useTranslation } from "@localization";

import { MOVES_MS } from "./Widgets/Editing/moves";
import { cardName } from "@utils/homeCardTexts";
import {
  addCard,
  changeCard,
  dropCard,
  removeCard,
  resizeCard,
  setSnapping,
  stepCard,
  undoEdit,
} from "@utils/homeEdits";
import { UNDO_MS, followScroll, nextSize } from "@utils/homeEditing";

const OFF = { isOn: false, isHeld: false, chosen: null };

/**
 * Editing Home. Holding a card marks all of them, and the one that was held is chosen;
 * every change is kept at once, and Done only stops marking them.
 *
 * `boardRef` is where the cards stand (HomeBoard). `keep(layout, isDone)` puts a changed
 * layout on the page, and writes it down when it is done. `scroll` is { follow(points), show(rect) }. `onAdded(kind)`
 * is told about a new card and `onEnd()` that it is over.
 *
 * `drag` is useCardDrag: it says when a card is held, lifted and dropped. Until the drop
 * nothing is written, and a drag that is interrupted has changed nothing.
 */
export default function useHomeEditing({ boardRef, drag, keep, scroll, onAdded, onEnd }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState(OFF);
  const [isMoving, setIsMoving] = useState(false);
  const [note, setNote] = useState(null);
  const [settingsOf, setSettingsOf] = useState(null);
  // Known at once, for a button that is let go of after the hold has begun.
  const isOnRef = useRef(false);
  const timers = useRef({ note: null, moves: null }).current;
  // Where everybody stood before the chosen card changed size, so they come back.
  const lift = useRef(null);
  const latest = useRef(null);

  latest.current = { keep, mode, note, onAdded, onEnd, scroll, t };

  useEffect(
    () => () => {
      clearTimeout(timers.note);
      clearTimeout(timers.moves);
    },
    [timers]
  );

  const actions = useRef(null);

  if (actions.current === null) {
    const now = () => latest.current;
    const board = () => boardRef.current;

    // The cards slide from here until a moment after it is over.
    const settle = () => {
      setIsMoving(true);
      clearTimeout(timers.moves);
      timers.moves = setTimeout(() => {
        if (!isOnRef.current) {
          setIsMoving(false);
        }
      }, MOVES_MS);
    };
    const say = (next) => {
      clearTimeout(timers.note);
      setNote(next);

      if (next) {
        const hide = () => setNote(null);

        timers.note = setTimeout(hide, UNDO_MS);
        // Somebody who needs longer has told the phone so.
        Promise.resolve(AccessibilityInfo.getRecommendedTimeoutMillis?.(UNDO_MS))
          .then((ms) => {
            if (ms > UNDO_MS && now().note === next) {
              clearTimeout(timers.note);
              timers.note = setTimeout(hide, ms);
            }
          })
          .catch(() => {});
      }
    };
    const mark = (chosen, isHeld = false) => {
      isOnRef.current = true;
      setIsMoving(true);
      lift.current = null;
      setMode({ isOn: true, isHeld, chosen });
    };
    const put = (next, isDone = true) => {
      boardRef.current = { ...board(), ...next };
      now().keep(next.layout, isDone);
    };
    const show = (id) => {
      const rect = board()?.rects.find((one) => one.id === id);

      if (rect) {
        now().scroll.show(rect);
      }
    };
    // The cards that hide themselves come out, or go.
    const follow = (from, to) => now().scroll.follow((y) => followScroll(from, to, y));

    actions.current = {
      hold(id) {
        if (board()) {
          mark(id, true);
        }
      },
      release() {
        if (isOnRef.current && now().mode.isHeld) {
          setMode((mode) => ({ ...mode, isHeld: false }));
          follow(board().closed, board().rects);
        }
      },
      /**
       * From a tip, a screen reader or the settings, without a finger on a card. With
       * `stay` the page does not follow the cards as the hidden ones come out.
       */
      start(id = null, { stay = false } = {}) {
        if (board()) {
          mark(id);

          if (!stay) {
            follow(board().closed, board().rects);
          }
        }
      },
      choose(id) {
        lift.current = null;
        setMode((mode) => ({ ...mode, chosen: id }));
        show(id);
      },
      end() {
        if (!isOnRef.current) {
          return;
        }

        isOnRef.current = false;
        drag.stop();
        settle();
        setMode(OFF);
        setSettingsOf(null);

        if (board()) {
          follow(board().rects, board().closed);
        }

        now().onEnd?.();
      },
      settle,
      remove(id) {
        const done = board() && removeCard(board(), id);

        if (!done) {
          return;
        }

        const { t: say_, mode: { chosen } } = now();

        settle();
        lift.current = null;
        put(done.board);
        say({
          text: say_("home.widgets.edit.removed", { name: cardName(done.undo.item.kind, say_) }),
          undo: done.undo,
        });

        if (done.board.rects.length === 0) {
          actions.current.end();
        } else if (chosen === id) {
          setMode((mode) => ({ ...mode, chosen: null }));
        }
      },
      undo() {
        const { note: done } = now();
        const back = board() && done?.undo ? undoEdit(board(), done.undo) : null;

        say(null);

        if (!back) {
          return;
        }

        settle();
        lift.current = null;
        put(back);

        if (done.undo.item) {
          mark(done.undo.item.id);
          show(done.undo.item.id);
        }
      },
      snap() {
        const { t: say_ } = now();

        if (!board()) {
          return;
        }

        const { board: next, undo } = setSnapping(board(), !board().layout.snap);

        settle();
        lift.current = null;
        put(next);
        say(
          undo && {
            text: say_("home.widgets.edit.snapOn"),
            sub: say_("home.widgets.edit.snapOnSub"),
            undo,
          }
        );
      },
      /** Its next size, or that size while the handle is still held (`isDone` false). */
      resize(id, size = null, isDone = true) {
        const item = board()?.layout.items.find((one) => one.id === id);
        const step = size ?? (item ? nextSize(item) : null);

        if (!item || step === null) {
          return;
        }

        if (lift.current?.id !== id) {
          const base = board().rects;

          lift.current = { id, base, from: base.find((rect) => rect.id === id), narrowX: null };
        }

        const done = resizeCard(board(), id, step, {
          lift: lift.current,
          narrowX: lift.current.narrowX,
        });

        settle();
        lift.current.narrowX = done.narrowX;
        put(done.board, isDone);

        if (isDone) {
          show(id);
        }
      },
      step(id, direction) {
        const next = board() && stepCard(board(), id, direction);

        if (next) {
          settle();
          lift.current = null;
          put(next);
          show(id);
          AccessibilityInfo.announceForAccessibility?.(
            now().t(direction < 0 ? "home.widgets.edit.movedUp" : "home.widgets.edit.movedDown")
          );
        }
      },
      /** -> whether it was added: not when Home has it already. */
      add(kind, exercise = null) {
        const done =
          board() && addCard(board(), { kind, exercise, id: `${kind}-${Date.now().toString(36)}` });

        if (!done) {
          return false;
        }

        say(null);
        settle();
        put(done.board);
        mark(done.id);
        show(done.id);
        now().onAdded?.(kind);
        return true;
      },
      change(id, what) {
        const next = board() && changeCard(board(), id, what);

        if (next) {
          put(next);
        }
      },
      openSettings(id) {
        if (isOnRef.current) {
          actions.current.choose(id);
        }

        setSettingsOf(id);
      },
      closeSettings: () => setSettingsOf(null),
    };

    const { hold, release, resize, choose } = actions.current;
    // The board as it was when the handle was taken.
    let before = null;

    drag.handlers.current = {
      hold,
      release(id) {
        if (now().mode.isHeld) {
          release();
        } else {
          choose(id);
        }
      },
      lift(id) {
        lift.current = null;
        say(null);
        setMode((mode) => (mode.isOn ? { ...mode, chosen: id } : mode));
      },
      drop(id, rects) {
        if (!isOnRef.current || !board()) {
          return;
        }

        const wasHeld = now().mode.isHeld;
        const next = dropCard(board(), id, rects);

        put(next);

        if (wasHeld) {
          setMode((mode) => ({ ...mode, isHeld: false }));
          follow(rects, next.rects);
        }
      },
      giveUp() {
        if (isOnRef.current && now().mode.isHeld) {
          release();
        }
      },
      resizeTo(step) {
        before = before ?? { board: board(), lift: lift.current };
        resize(now().mode.chosen, step, false);
      },
      resized(isDone) {
        const was = before;

        before = null;

        if (!was) {
          return;
        }

        if (isDone) {
          put(board());
          show(now().mode.chosen);
        } else {
          lift.current = was.lift;
          put(was.board, false);
        }
      },
      nextSize: () => resize(now().mode.chosen),
    };
  }

  /** The same button, silent while Home is edited. */
  const whenIdle = useCallback(
    (run) =>
      (...given) =>
        isOnRef.current ? undefined : run?.(...given),
    []
  );

  return { ...mode, isMoving, note, settingsOf, whenIdle, ...actions.current };
}
