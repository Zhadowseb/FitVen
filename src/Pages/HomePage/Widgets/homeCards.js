import CenterCard from "./LargeCards/CenterCard";
import DaysCard from "./LargeCards/DaysCard";
import NowCard from "./LargeCards/NowCard";
import StartCard from "./LargeCards/StartCard";
import TipCard from "./LargeCards/TipCard";
import { SMALL_CARDS } from "./SmallCards";
import { ExploreWidget, FriendsWidget, QuickWidget, StepsWidget } from "./LargeCards/LargeCards";

// The kinds Home can draw. One that is in a layout and not here is away: it takes
// no room, and is kept.
export const HOME_CARDS = {
  friends: FriendsWidget,
  quick: QuickWidget,
  explore: ExploreWidget,
  steps: StepsWidget,
  center: CenterCard,
  now: NowCard,
  start: StartCard,
  tip: TipCard,
  days: DaysCard,
  ...SMALL_CARDS,
};
