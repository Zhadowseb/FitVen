import { FadeOut } from "react-native-reanimated";

// A card that goes fades, and the others slide to where they belong. Under a finger they
// spring there instead. With reduced motion all of it happens at once: Reanimated asks
// the phone.
export const GOES = FadeOut.duration(150);
export const SLIDE = { duration: 250 };
export const SPRING = { damping: 26, stiffness: 260, mass: 0.9 };
export const MOVES_MS = 400;
