import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchedAnalysis, MatchedEstimate } from "@/lib/domain/food-photo";

/**
 * The meal-photo review step: what the analysis returns is only ever a starting point. Every item and portion can be
 * changed, a food the photo missed can be added, each estimate is labelled as one, a value that wasn't estimated is
 * never shown as zero, and nothing reaches the diary until the member presses Confirm.
 */
const { actions, router } = vi.hoisted(() => ({
  actions: { logFoodPhotoItemsAction: vi.fn(), setFoodPhotoConsentAction: vi.fn() },
  router: { push: vi.fn(), refresh: vi.fn() },
}));
vi.mock("@/server/actions/food-photo", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/image-compress", () => ({ compressImage: async (file: Blob) => file }));

const { FoodPhotoFlow } = await import("@/components/nutrition/food-photo-flow");

const chicken = { key: "usda:171077", kind: "usda" as const, ref: "171077", name: "Chicken breast, cooked (roasted)", detail: "USDA", basis: { per100: { calories: 165, protein_g: 31, carbs_g: 0, fat_g: 3.6, fiber_g: 0 } } };
const estimate = (over: Partial<MatchedEstimate>): MatchedEstimate => ({ name: "Food", ingredients: [], portion: "a portion", grams: 100, calories: 100, protein_g: 5, carbs_g: 10, fat_g: 4, confidence: "medium", searchTerm: "food", inconsistent: false, match: null, ...over });
const ANALYSIS: MatchedAnalysis = {
  isFood: true,
  photoQuality: "clear",
  packaged: false,
  summary: "Chicken with rice and a soup.",
  items: [
    // A strong database match at the estimated weight: database values, estimated amount.
    estimate({ name: "Grilled chicken breast", portion: "a palm-sized fillet", grams: 150, calories: 248, protein_g: 46, carbs_g: 0, fat_g: 5.4, searchTerm: "chicken breast", match: { choice: chicken, strong: true } }),
    estimate({ name: "White rice", portion: "about 1 cup", grams: 160, calories: 208, protein_g: 4.3, carbs_g: 45, fat_g: 0.4, searchTerm: "rice" }),
    // The analysis gave no usable calories for this one.
    estimate({ name: "Vegetable soup", portion: "a small bowl", grams: null, calories: null, protein_g: 3, carbs_g: 12, fat_g: 2, confidence: "low", searchTerm: "vegetable soup" }),
  ],
  questions: [{ topic: "sauce", question: "Any sauce that isn't visible?" }],
};

async function review() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(ANALYSIS), { status: 200, headers: { "content-type": "application/json" } })));
  URL.createObjectURL = vi.fn(() => "blob:meal");
  URL.revokeObjectURL = vi.fn();
  render(<FoodPhotoFlow date="2026-11-30" defaultMeal="lunch" myFoods={[]} extras={[]} usage={{ used: 3, limit: 150 }} />);
  fireEvent.change(screen.getByLabelText("Choose a meal photo"), { target: { files: [new File([new Uint8Array([0xff, 0xd8, 0xff])], "meal.jpg", { type: "image/jpeg" })] } });
  const analyse = await screen.findByTestId("food-photo-analyze");
  await waitFor(() => expect(analyse).toBeEnabled());
  fireEvent.click(analyse);
  await screen.findByTestId("food-photo-estimate-note");
  return screen.getAllByTestId("food-photo-item");
}

beforeEach(() => {
  vi.clearAllMocks();
  actions.logFoodPhotoItemsAction.mockResolvedValue({ ok: true, message: "Added 3 items to lunch." });
});

describe("meal photo: reviewing the estimate", () => {
  it("labels everything as an estimate and saves nothing on its own", async () => {
    const items = await review();
    expect(items).toHaveLength(3);
    expect(screen.getByTestId("food-photo-estimate-note")).toHaveTextContent("Estimated from a photo, not measured");
    expect(screen.getByTestId("food-photo-estimate-note")).toHaveTextContent("Check and correct every item");
    // A database match keeps the database's values but says its amount came from the photo.
    expect(items[0]).toHaveTextContent("Chicken breast, cooked (roasted)");
    expect(items[0]).toHaveTextContent("Amount estimated from the photo");
    // Each photo estimate carries the Estimate badge and the AI's own confidence.
    expect(within(items[1]!).getByText("Estimate")).toBeInTheDocument();
    expect(within(items[1]!).getByText("Medium confidence")).toBeInTheDocument();
    expect(within(items[2]!).getByText("Estimate")).toBeInTheDocument();
    expect(within(items[2]!).getByText("Low confidence")).toBeInTheDocument();
    // Analysing is not saving: nothing has been sent to the diary.
    expect(actions.logFoodPhotoItemsAction).not.toHaveBeenCalled();
    expect(screen.getByTestId("food-photo-confirm")).toHaveTextContent("Confirm and add to diary");
  });

  it("lets the member change every item: its name, its portion and each number, or remove it", async () => {
    const items = await review();
    const rice = within(items[1]!);
    for (const label of ["Food", "Portion", "Grams", "kcal", "Protein g", "Carbs g", "Fat g"]) expect(rice.getByLabelText(label)).toBeEnabled();
    fireEvent.change(rice.getByLabelText("Food"), { target: { value: "Brown rice" } });
    fireEvent.change(rice.getByLabelText("Portion"), { target: { value: "half a cup" } });
    // Halving the grams rescales the estimate; the member can still overwrite any number afterwards.
    fireEvent.change(rice.getByLabelText("Grams"), { target: { value: "80" } });
    expect(rice.getByLabelText("kcal")).toHaveValue(104);
    fireEvent.change(rice.getByLabelText("kcal"), { target: { value: "110" } });
    expect(rice.getByLabelText("kcal")).toHaveValue(110);
    // A database item's amount can be changed, it can go back to the photo estimate, and it can be removed.
    const first = within(items[0]!);
    expect(first.getByRole("button", { name: "Change the amount of Chicken breast, cooked (roasted)" })).toBeEnabled();
    fireEvent.click(first.getByRole("button", { name: "Back to the photo estimate for Grilled chicken breast" }));
    const back = within(screen.getAllByTestId("food-photo-item")[0]!);
    expect(back.getByLabelText("Food")).toHaveValue("Grilled chicken breast");
    expect(back.getByLabelText("Portion")).toHaveValue("a palm-sized fillet");
    expect(back.getByLabelText("kcal")).toHaveValue(248);
    fireEvent.click(back.getByRole("button", { name: "Remove Grilled chicken breast" }));
    expect(screen.getAllByTestId("food-photo-item")).toHaveLength(2);
    expect(actions.logFoodPhotoItemsAction).not.toHaveBeenCalled();
  });

  it("never shows a value that wasn't estimated as zero: it is an empty box, flagged, left out of the total, and blocks saving", async () => {
    const items = await review();
    const soup = within(items[2]!);
    expect(soup.getByLabelText("kcal")).toHaveValue(null);
    expect(soup.getByLabelText("kcal")).toHaveAttribute("aria-invalid", "true");
    expect(soup.getByTestId("food-photo-not-estimated")).toHaveTextContent("Not estimated: the analysis gave no usable value for calories");
    expect(soup.getByTestId("food-photo-not-estimated")).toHaveTextContent("Nothing is counted as zero");
    // Chicken (150 g at 165 kcal per 100 g = 248) + rice 208; the soup isn't counted as 0 kcal, it isn't counted.
    expect(screen.getByTestId("food-photo-total")).toHaveTextContent("Total: 456 kcal");
    expect(screen.getByTestId("food-photo-uncounted")).toHaveTextContent("Not counting 1 item that still needs values.");
    expect(screen.getByTestId("food-photo-confirm")).toBeDisabled();
    fireEvent.click(screen.getByTestId("food-photo-confirm"));
    expect(actions.logFoodPhotoItemsAction).not.toHaveBeenCalled();
    // Once the member enters it, the flag goes and the meal can be confirmed.
    fireEvent.change(soup.getByLabelText("kcal"), { target: { value: "90" } });
    expect(screen.queryByTestId("food-photo-not-estimated")).not.toBeInTheDocument();
    expect(screen.queryByTestId("food-photo-uncounted")).not.toBeInTheDocument();
    expect(screen.getByTestId("food-photo-total")).toHaveTextContent("Total: 546 kcal");
    expect(screen.getByTestId("food-photo-confirm")).toBeEnabled();
  });

  it("lets the member add a food the photo missed, and only then confirm: what is saved is what they reviewed", async () => {
    const items = await review();
    fireEvent.change(within(items[2]!).getByLabelText("kcal"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Add something missing" }));
    const all = screen.getAllByTestId("food-photo-item");
    expect(all).toHaveLength(4);
    const added = within(all[3]!);
    expect(added.getByText("Added by you")).toBeInTheDocument();
    // A new item starts empty, and an empty item can't be confirmed.
    expect(screen.getByTestId("food-photo-confirm")).toBeDisabled();
    fireEvent.change(added.getByLabelText("Food"), { target: { value: "Olive oil" } });
    fireEvent.change(added.getByLabelText("Portion"), { target: { value: "1 tbsp" } });
    fireEvent.change(added.getByLabelText("kcal"), { target: { value: "119" } });
    fireEvent.change(added.getByLabelText("Protein g"), { target: { value: "0" } });
    fireEvent.change(added.getByLabelText("Carbs g"), { target: { value: "0" } });
    fireEvent.change(added.getByLabelText("Fat g"), { target: { value: "13.5" } });
    // The food database is offered as well.
    expect(screen.getByRole("button", { name: "Add from the food database" })).toBeEnabled();
    expect(actions.logFoodPhotoItemsAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("food-photo-confirm"));
    await screen.findByTestId("food-photo-done");
    expect(actions.logFoodPhotoItemsAction).toHaveBeenCalledTimes(1);
    const sent = actions.logFoodPhotoItemsAction.mock.calls[0]![0] as { date: string; mealType: string; clientId: string; items: Record<string, unknown>[] };
    expect(sent).toMatchObject({ date: "2026-11-30", mealType: "lunch" });
    expect(sent.clientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent.items).toHaveLength(4);
    expect(sent.items[0]).toMatchObject({ kind: "database", estimatedAmount: true });
    expect(sent.items[1]).toMatchObject({ kind: "estimate", name: "White rice", calories: 208 });
    expect(sent.items[2]).toMatchObject({ kind: "estimate", name: "Vegetable soup", calories: 90, grams: null });
    expect(sent.items[3]).toMatchObject({ kind: "estimate", name: "Olive oil", portion: "1 tbsp", calories: 119, protein_g: 0, carbs_g: 0, fat_g: 13.5 });
    expect(screen.getByTestId("food-photo-done")).toHaveTextContent("marked as estimates in your diary");
  });

  it("starting over discards the estimate without saving it", async () => {
    await review();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(screen.queryByTestId("food-photo-items")).not.toBeInTheDocument();
    expect(actions.logFoodPhotoItemsAction).not.toHaveBeenCalled();
  });
});
