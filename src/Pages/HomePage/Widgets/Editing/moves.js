import { FadeOut, LinearTransition } from "react-native-reanimated";

// A card that goes fades, and the others slide to where they belong. With reduced motion
// both happen at once: Reanimated asks the phone.
export const GOES = FadeOut.duration(150);
export const SLIDES = LinearTransition.duration(250);
export const MOVES_MS = 400;
