import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MEDIA_ANGLES, MEDIA_ANGLE_LABELS, MEDIA_SOURCES, MEDIA_SOURCE_LABELS } from "@/lib/exercise-media-model";

/**
 * The optional details of a piece of exercise media (migration 106): what it is, where it goes, its version and its
 * licence terms. Plain named inputs, so both the link form and the upload form read them from the form itself. Every
 * one can be left blank; a blank form saves the media exactly as before.
 */
export function MediaMetaFields({ idPrefix, disabled = false }: { idPrefix: string; disabled?: boolean }) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <details className="rounded-lg border border-border px-3 py-2">
      <summary className="cursor-pointer text-sm font-semibold">More details (source, version, licence terms)</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={id("source")}>What it is</Label>
          <NativeSelect id={id("source")} name="source" defaultValue="" disabled={disabled}>
            <option value="">Not stated</option>
            {MEDIA_SOURCES.map((s) => (
              <option key={s} value={s}>
                {MEDIA_SOURCE_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor={id("angle")}>Camera angle</Label>
          <NativeSelect id={id("angle")} name="angle" defaultValue="" disabled={disabled}>
            <option value="">Not stated</option>
            {MEDIA_ANGLES.map((a) => (
              <option key={a} value={a}>
                {MEDIA_ANGLE_LABELS[a]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor={id("placement")}>Where it goes</Label>
          <NativeSelect id={id("placement")} name="placement" defaultValue="" disabled={disabled}>
            <option value="">Automatic (a video leads, an image sits beside)</option>
            <option value="primary">Main demonstration (the animation moves beneath it)</option>
            <option value="supplement">Beside the animation</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor={id("version")}>Version</Label>
          <Input id={id("version")} name="version" type="number" min={1} max={999} step={1} placeholder="1" disabled={disabled} />
          <p className="text-xs text-muted-foreground">A higher version of the same clip replaces the older one for members.</p>
        </div>
        <div className="space-y-1">
          <Label htmlFor={id("rightsHolder")}>Rights holder</Label>
          <Input id={id("rightsHolder")} name="rightsHolder" maxLength={200} placeholder="Who owns it or granted the licence" disabled={disabled} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={id("licenseUrl")}>Licence terms link</Label>
          <Input id={id("licenseUrl")} name="licenseUrl" type="url" placeholder="https://" disabled={disabled} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={id("licenseExpiresOn")}>Licence ends on</Label>
          <Input id={id("licenseExpiresOn")} name="licenseExpiresOn" type="date" disabled={disabled} />
          <p className="text-xs text-muted-foreground">Members stop seeing the media after this day. Leave blank if it does not end.</p>
        </div>
      </div>
    </details>
  );
}
