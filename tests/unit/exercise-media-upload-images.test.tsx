import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * The admin uploader sends images through the server, which strips their metadata before they reach the public
 * exercise-media bucket; videos still go straight to storage (src/components/admin/exercise-media-upload.tsx).
 */

const EXERCISE_ID = "11111111-1111-4111-8111-111111111111";
const addUploaded = vi.fn(async (_input: Record<string, unknown>) => ({ ok: true, message: "Media uploaded and added." }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/actions/admin", () => ({
  addUploadedExerciseMediaAction: (input: Record<string, unknown>) => addUploaded(input),
  discardExerciseMediaUploadAction: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/supabase/client", () => ({ getBrowserSupabase: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) } }) }));

type Sent = { method: string; url: string; headers: Record<string, string>; body: unknown };
const sent: Sent[] = [];

class FakeXhr {
  method = "";
  url = "";
  headers: Record<string, string> = {};
  status = 0;
  responseText = "";
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k.toLowerCase()] = v;
  }
  send(body: unknown) {
    sent.push({ method: this.method, url: this.url, headers: this.headers, body });
    this.status = 200;
    this.responseText = this.url.startsWith("/api/") ? JSON.stringify({ path: "back-squat/0b9e1c1e-0000-4000-8000-000000000001.jpg" }) : "{}";
    setTimeout(() => this.onload?.(), 0);
  }
}

async function uploadFile(file: File) {
  const { ExerciseMediaUpload } = await import("@/components/admin/exercise-media-upload");
  render(<ExerciseMediaUpload exerciseId={EXERCISE_ID} slug="back-squat" exerciseName="Back Squat" />);
  fireEvent.change(screen.getByLabelText("Video or image file"), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("License"), { target: { value: "Owned" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /right to use this media/i }));
  fireEvent.click(screen.getByRole("button", { name: /upload/i }));
  await waitFor(() => expect(addUploaded).toHaveBeenCalledTimes(1));
}

beforeEach(() => {
  sent.length = 0;
  addUploaded.mockClear();
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("exercise media uploader", () => {
  it("sends an image to the server (which strips its metadata), never straight to the public bucket", async () => {
    await uploadFile(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "photo.jpg", { type: "image/jpeg" }));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`/api/admin/exercise-media?exerciseId=${EXERCISE_ID}`);
    expect(sent[0]!.url).not.toContain("/storage/v1/object/");
    // The record points at the file the server stored.
    expect(addUploaded.mock.calls[0]![0]).toMatchObject({ exerciseId: EXERCISE_ID, storagePath: "back-squat/0b9e1c1e-0000-4000-8000-000000000001.jpg" });
  });

  it("a video still uploads straight to storage", async () => {
    await uploadFile(new File([new Uint8Array([0, 0, 0, 0x18])], "clip.mp4", { type: "video/mp4" }));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toMatch(/\/storage\/v1\/object\/exercise-media\/back-squat\/[0-9a-f-]+\.mp4$/);
  });

  it("refuses an image over the image limit before uploading", async () => {
    const { ExerciseMediaUpload } = await import("@/components/admin/exercise-media-upload");
    render(<ExerciseMediaUpload exerciseId={EXERCISE_ID} slug="back-squat" exerciseName="Back Squat" />);
    const big = new File([new Uint8Array(1)], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    fireEvent.change(screen.getByLabelText("Video or image file"), { target: { files: [big] } });
    expect(screen.getByRole("alert").textContent).toMatch(/10 MB/);
    expect(sent).toHaveLength(0);
  });
});
