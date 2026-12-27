// What a screen reader says for a small card on Home: the same whatever the
// card looks like. Said by the card's holder, see docs/HOME-WIDGETS.md.
import { formatNumber } from "@localization";

export function smallCardLabel(kind, { state = "ready", data, t }) {
  const say = (key, values) => t(`smallCards.a11y.${key}`, values);
  const title = t(`smallCards.title.${kind}`);

  if (state === "choose") return say("choose", { title });
  if (state === "offline") return say("offline", { title });
  if (!data) return title;

  switch (kind) {
    case "pr":
      return data.weight
        ? say("pr", { name: data.exercise, weight: formatNumber(data.weight) })
        : say("prEmpty", { name: data.exercise });
    case "orm":
      if (data.value && data.set) {
        return say("orm", {
          name: data.exercise,
          value: formatNumber(data.value),
          weight: formatNumber(data.set.weight),
          reps: formatNumber(data.set.reps),
        });
      }

      return say(data.trainedBefore ? "ormNoRecentSet" : "ormEmpty", { name: data.exercise });
    case "streak":
      return say("streak", {
        count: data.weeks,
        weeks: formatNumber(data.weeks),
        done: formatNumber(data.thisWeek),
        goal: formatNumber(data.goal),
      });
    case "total":
      return say("total", { count: data.count, total: formatNumber(data.count) });
    default: {
      const followers = say("followers", { count: data.count, total: formatNumber(data.count) });

      return data.fresh
        ? followers + say("followersFresh", { count: data.fresh, fresh: formatNumber(data.fresh) })
        : followers;
    }
  }
}
