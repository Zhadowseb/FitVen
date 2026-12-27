// The five small cards on Home. What they are given is in docs/HOME-WIDGETS.md.
import SmallCard from "./SmallCard";

const cardOf = (kind) =>
  function HomeSmallCard(props) {
    return <SmallCard {...props} kind={kind} />;
  };

export const SMALL_CARDS = {
  pr: cardOf("pr"),
  orm: cardOf("orm"),
  streak: cardOf("streak"),
  total: cardOf("total"),
  followers: cardOf("followers"),
};
