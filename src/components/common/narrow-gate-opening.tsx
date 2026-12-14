import { LogoMark } from "@/components/common/logo";
import { gateGeometryStyle, NarrowGateArt } from "@/components/common/narrow-gate-art";

/**
 * The opening sequence's content: the logo, the gate with its door shut, Matthew 7:13–14, Skip intro and Enter Narrow
 * Gate. The door itself is the way in: an invisible button ("Open the narrow gate", data-intro-open) laid exactly over
 * the door leaf, outside the aria-hidden art, in the same box as the art (gateGeometryStyle). Timing, the door's swing,
 * the move into the light and the reduced-motion version are in globals.css (.ngo-*, .ngs-*); the overlay around it
 * is AppOpeningOverlay. The buttons carry data-intro-open / data-intro-enter / data-intro-dismiss: the inline head
 * script (src/lib/opening.ts) handles them, even before hydration.
 */
export function NarrowGateOpening({ verse, translation }: { verse: string; translation: string }) {
  return (
    <>
      <NarrowGateArt />
      <div className="ngo-scrim" aria-hidden="true" />
      <div className="ngo-ui" data-testid="narrow-gate-opening">
        <button type="button" className="ngo-skip" data-intro-dismiss="">
          Skip intro
        </button>
        {/* The door is the way in: the same box as the art's door leaf (gate-geometry.json). */}
        <div className="ngo-gate" style={gateGeometryStyle()}>
          <div className="ngo-gate-box">
            <button type="button" className="ngo-door" data-intro-open="" aria-label="Open the narrow gate" data-testid="gate-door-button" />
          </div>
        </div>
        <div className="ngo-brand">
          <LogoMark />
          <h2 className="ngo-word">
            <b>Narrow Gate</b> <small>Fitness</small>
          </h2>
        </div>
        <div className="ngo-bottom">
          <figure className="ngo-verse">
            <blockquote id="ngo-verse">&ldquo;{verse}&rdquo;</blockquote>
            <figcaption>Matthew 7:13–14 ({translation})</figcaption>
          </figure>
          <p id="ngo-hint" className="ngo-hint">
            Tap the door to enter
          </p>
          <button type="button" className="ngo-enter" data-intro-enter="">
            Enter Narrow Gate
          </button>
        </div>
      </div>
      {/* The light that fills the screen as the camera moves through the doorway. */}
      <div className="ngo-white" aria-hidden="true" />
    </>
  );
}
