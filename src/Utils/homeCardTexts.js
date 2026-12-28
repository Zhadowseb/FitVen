// What the start card and the days card say, on the card and to a screen reader.
// `t` is the caller's.
import { formatRelativeDay } from "./dateUtils";
import { smallCardLabel } from "./smallCardLabel";
import { isWorkoutTypeComingSoon } from "./workoutTypeAvailability";
import { workoutDisplayName } from "./workoutTypeLabel";

const SMALL = ["pr", "orm", "streak", "total", "followers"];

/** What a card is called where it is added, moved and removed. */
export const cardName = (kind, t) =>
  t(SMALL.includes(kind) ? `smallCards.title.${kind}` : `home.widgets.names.${kind}`);

/** The same for one card on Home: Home can hold several, each about its own exercise. */
export const nameOfCard = ({ kind, exercise }, t) =>
  exercise ? `${cardName(kind, t)}, ${exercise}` : cardName(kind, t);

/** The treadmill is only named in a build that has it. */
export function startTexts({ workout, isFirst }, t) {
  if (workout) {
    return {
      title: t(workout.isPaused ? "home.widgets.start.paused" : "home.widgets.start.running"),
      sub: t("home.widgets.start.open"),
    };
  }

  return {
    title: t(isFirst ? "home.widgets.start.first" : "home.widgets.start.title"),
    sub: t(
      isWorkoutTypeComingSoon("Treadmill")
        ? "home.widgets.start.ways"
        : "home.widgets.start.waysTreadmill"
    ),
  };
}

/** `title` goes after the number, when there is one. */
export function daysTexts({ state, data }, t, now = Date.now()) {
  if (!data) {
    return {
      title: t("home.widgets.days.name"),
      sub: state === "empty" ? t("home.widgets.days.never") : "",
    };
  }

  const at = new Date(now);

  at.setDate(at.getDate() - data.days);

  const when = formatRelativeDay(at.getTime(), now);
  // Stored in English when the app named the workout: "Upperbody" is "Overkrop" here.
  const name = workoutDisplayName(data.name, t, data.workoutType);

  return {
    title: t("home.widgets.days.since", { count: data.days }),
    // "Chest and back yesterday": the day is inside the sentence here.
    sub: name
      ? `${name} ${when.charAt(0).toLocaleLowerCase()}${when.slice(1)}`
      : when,
  };
}

/** What a screen reader says for a card with one tap, or none. */
export function cardLabel(kind, card, t, formatNumber = String) {
  const { state, data } = card;

  if (SMALL.includes(kind)) {
    return smallCardLabel(kind, { state, data, t });
  }

  if (kind === "start") {
    const { title, sub } = startTexts(data, t);

    return `${title}, ${sub}`;
  }

  if (kind === "days") {
    const { title, sub } = daysTexts(card, t);

    return [data ? `${formatNumber(data.days)} ${title}` : title, sub].filter(Boolean).join(", ");
  }

  if (kind === "center") {
    const users = data?.users > 0 ? data.users : null;

    return [
      t("home.widgets.centre"),
      ...(state === "empty"
        ? [t("home.widgets.noCentre.title"), t("home.widgets.noCentre.choose")]
        : [data?.name]),
      users === null ? null : `${formatNumber(users)} ${t("home.sections.fitvenUsers", { count: users })}`,
    ]
      .filter(Boolean)
      .join(", ");
  }

  return undefined;
}
