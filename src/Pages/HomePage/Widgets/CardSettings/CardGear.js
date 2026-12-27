import { View } from "react-native";

import styles from "./CardGearStyle";
import Cogwheel from "@resources/Icons/UI-icons/Cogwheel";

// Grey and white in both themes: it lies on a card of any colour.
const GEAR_BACKGROUND = "#3A3F4C";
const GEAR_ICON = "#FFFFFF";

/** The gear on a lifted small card. Only the drawing: the tap is its holder's. */
export default function CardGear() {
  return (
    <View style={[styles.gear, { backgroundColor: GEAR_BACKGROUND }]}>
      <Cogwheel width={19} height={19} color={GEAR_ICON} />
    </View>
  );
}
