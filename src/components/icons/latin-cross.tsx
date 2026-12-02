import { createLucideIcon } from "lucide-react";

/**
 * The Faith icon: a traditional Christian Latin cross in outline, drawn like the app's other icons (24 × 24 grid,
 * 2-unit stroke, rounded joins, the colour of the text around it), so it takes the same active and inactive states.
 *
 * The stem is twice as tall below the crossbar as above it, and the crossbar sits above the middle of the icon. The
 * icon library's own "cross" has four equal arms and reads as a medical plus sign, which is why it is not used.
 */
export const LatinCross = createLucideIcon("LatinCross", [["path", { d: "M9.5 2h5v5h5v5h-5v10h-5V12h-5V7h5z", key: "latin-cross" }]]);
