import CenterCard from "./LargeCards/CenterCard";
import { ExploreWidget, FriendsWidget, QuickWidget, StepsWidget } from "./LargeCards/LargeCards";

// The kinds Home can draw. One that is in a layout and not here is away: it takes
// no room, and is kept.
export const HOME_CARDS = {
  friends: FriendsWidget,
  quick: QuickWidget,
  explore: ExploreWidget,
  steps: StepsWidget,
  center: CenterCard,
};
