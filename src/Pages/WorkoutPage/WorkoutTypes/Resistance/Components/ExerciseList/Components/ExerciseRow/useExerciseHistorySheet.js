import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard } from "react-native";

import { weightliftingService } from "@services";
import { appendHistorySessions } from "@utils/exerciseHistoryTable";

const PAGE_SIZE = 20;
// The history is on the phone, so it is normally read before anybody could see
// a sheet without it. A slower read opens the tall sheet and says it loads.
const OPEN_WITHOUT_HISTORY_MS = 200;

const EMPTY = {
  sessions: [],
  hasMore: false,
  best: null,
  // Never done outside this workout, in any way: the one case that says so.
  isFirstTime: false,
};

/**
 * One exercise's history and the sheet it is shown in.
 *
 * `open` is all a button needs. The sheet's form is chosen once, as it opens:
 * tall with a list, `isShort` when there is nothing to list. It does not change
 * size while it is on screen.
 *
 * What was read stays after the sheet is closed: `sessions` is where the weight
 * bar gets last time's weight, and the next opening shows it at once and reads
 * it again behind it.
 */
export default function useExerciseHistorySheet(db, { exerciseId, exerciseName, isCardOpen }) {
  const [history, setHistory] = useState(EMPTY);
  const [visible, setVisible] = useState(false);
  const [isShort, setIsShort] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreError, setHasMoreError] = useState(false);
  const historyRef = useRef(EMPTY);
  // The best lift is in the exercise's weight mode, so a switch makes it wrong.
  const bestIsStaleRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const readingRef = useRef(false);
  // The end of the list was reached during a read; it is not said twice.
  const wantsMoreRef = useRef(false);
  // Each read and each opening has a number; an answer to an old one is dropped.
  const readRef = useRef(0);
  const openingRef = useRef(0);

  const keep = useCallback((next) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  /** Reads from the newest session, as far down as was read before. */
  const read = useCallback(async () => {
    const token = ++readRef.current;

    readingRef.current = true;
    loadingMoreRef.current = false;
    setIsLoadingMore(false);
    setHasMoreError(false);
    setIsLoading(true);
    setHasError(false);

    try {
      const [page, best] = await Promise.all([
        weightliftingService.getExerciseHistoryPage(db, {
          exerciseId,
          exerciseName,
          limit: Math.max(PAGE_SIZE, historyRef.current.sessions.length),
        }),
        weightliftingService.getBestLift(db, exerciseName),
      ]);
      const isFirstTime =
        page.sessions.length === 0 &&
        !(await weightliftingService.hasDoneExerciseElsewhere(db, { exerciseId, exerciseName }));

      if (token !== readRef.current) {
        return;
      }

      bestIsStaleRef.current = false;
      keep({ ...page, best, isFirstTime });
    } catch (error) {
      if (token === readRef.current) {
        console.error("Error loading exercise history", error);
        setHasError(true);
      }
    } finally {
      if (token === readRef.current) {
        readingRef.current = false;
        setIsLoading(false);
      }
    }
  }, [db, exerciseId, exerciseName, keep]);

  const loadMore = useCallback(async () => {
    if (readingRef.current) {
      wantsMoreRef.current = true;
      return;
    }

    if (loadingMoreRef.current || !historyRef.current.hasMore) {
      return;
    }

    const token = readRef.current;

    loadingMoreRef.current = true;
    setIsLoadingMore(true);
    setHasMoreError(false);

    try {
      const page = await weightliftingService.getExerciseHistoryPage(db, {
        exerciseId,
        exerciseName,
        limit: PAGE_SIZE,
        offset: historyRef.current.sessions.length,
      });

      if (token === readRef.current) {
        keep({
          ...historyRef.current,
          sessions: appendHistorySessions(historyRef.current.sessions, page.sessions),
          hasMore: page.hasMore,
        });
      }
    } catch (error) {
      if (token === readRef.current) {
        console.error("Error loading older exercise history", error);
        setHasMoreError(true);
      }
    } finally {
      if (token === readRef.current) {
        loadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [db, exerciseId, exerciseName, keep]);

  useEffect(() => {
    if (!isLoading && wantsMoreRef.current) {
      wantsMoreRef.current = false;
      loadMore();
    }
  }, [isLoading, loadMore]);

  const open = useCallback(async () => {
    const opening = ++openingRef.current;
    let shown = false;
    const show = (short) => {
      if (!shown && opening === openingRef.current) {
        shown = true;
        setIsShort(short);
        setVisible(true);
      }
    };

    // A number still in its field is saved as the keyboard goes.
    Keyboard.dismiss();

    if (historyRef.current.sessions.length > 0 && !bestIsStaleRef.current) {
      show(false);
      await read();
      return;
    }

    const timer = setTimeout(() => show(false), OPEN_WITHOUT_HISTORY_MS);

    await read();
    clearTimeout(timer);
    show(historyRef.current.sessions.length === 0);
  }, [read]);

  const close = useCallback(() => {
    openingRef.current += 1;
    setVisible(false);
  }, []);

  /** After a switch of weight mode: the next opening waits for the new best. */
  const forgetBest = useCallback(() => {
    bestIsStaleRef.current = true;
  }, []);

  // Another exercise in the same card starts from nothing.
  useEffect(() => {
    readRef.current += 1;
    readingRef.current = false;
    wantsMoreRef.current = false;
    close();
    keep(EMPTY);
    setIsLoading(false);
    setHasError(false);
  }, [close, exerciseId, exerciseName, keep]);

  // The sheet belongs to the open card, and to a card that is there.
  useEffect(() => {
    if (!isCardOpen) {
      close();
    }
  }, [close, isCardOpen]);

  useEffect(
    () => () => {
      openingRef.current += 1;
      readRef.current += 1;
    },
    []
  );

  return useMemo(
    () => ({
      ...history,
      visible,
      isShort,
      isLoading,
      hasError,
      isLoadingMore,
      hasMoreError,
      open,
      close,
      retry: open,
      loadMore,
      forgetBest,
    }),
    [
      close,
      forgetBest,
      hasError,
      hasMoreError,
      history,
      isLoading,
      isLoadingMore,
      isShort,
      loadMore,
      open,
      visible,
    ]
  );
}
