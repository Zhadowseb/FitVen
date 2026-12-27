// The connection coming back, told by the app's own cloud requests: one failed
// for want of a network, and a later one got an answer. No package and nothing
// running for it, so an app that asks the cloud nothing notices nothing; what
// waits for the network keeps a timer of its own as well. Pure, so
// scripts/test-post-queue.js runs it in Node.

const NO_CONNECTION = /network request failed|failed to fetch|networkerror/i;

const listeners = new Set();
let isLost = false;

/** `fetchImpl`, watched. Any answer counts as reached, also a refusal. */
export function watchConnection(fetchImpl) {
  return async (input, init) => {
    try {
      const response = await fetchImpl(input, init);

      if (isLost) {
        isLost = false;
        listeners.forEach((listener) => listener());
      }

      return response;
    } catch (error) {
      if (NO_CONNECTION.test(String(error?.message ?? error ?? ""))) {
        isLost = true;
      }

      throw error;
    }
  };
}

/** Calls `listener` each time the cloud is reached again. */
export function subscribeConnectionBack(listener) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}
