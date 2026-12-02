import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeQualityProduct, type QualityProduct } from "@/lib/food-quality";

/**
 * "What's in it" inside the scan result and the amount step: shown from the record the barcode lookup already
 * fetched (no second request), grouped by class, with a plain "no ingredient list" state, closed by default when
 * long, and the full details in a sheet that leaves the amount being entered untouched.
 */
vi.mock("@/server/actions/nutrition", () => ({ correctMealItemAction: vi.fn(), updateMealItemAction: vi.fn() }));
vi.mock("@/server/actions/food-favorites", () => ({ setFavoriteAction: vi.fn(), toggleFavoriteAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }) }));

const { ContentsBlock, WhatsInIt, forgetProducts, rememberProduct } = await import("@/components/nutrition/whats-in-it");
const { AmountPicker } = await import("@/components/nutrition/food-amount");
const { productContents } = await import("@/lib/food-contents");

const off = (code: string, product: Record<string, unknown>): QualityProduct => normalizeQualityProduct({ status: 1, code, product: { code, ...product } }, code)!;

const ZERO = off("5000000000081", {
  product_name: "Cola Zero Sugar",
  brands: "Fizz",
  quantity: "330 ml",
  serving_size: "330 ml",
  serving_quantity: 330,
  serving_quantity_unit: "ml",
  categories_tags: ["en:beverages", "en:sodas"],
  nutriments: { "energy-kcal_100g": 0.3, proteins_100g: 0, carbohydrates_100g: 0, sugars_100g: 0, fat_100g: 0, "saturated-fat_100g": 0, salt_100g: 0.02 },
  ingredients_text: "Carbonated water, colour: E150d, acids: E338, E331, sweeteners: aspartame (E951), acesulfame K (E950), natural flavourings, caffeine",
  additives_tags: ["en:e150d", "en:e338", "en:e331", "en:e951", "en:e950"],
  allergens_tags: [],
});
// Seven classes: more than a closed block shows.
const GUM = off("5000000000999", {
  product_name: "Mint Gum Sugar Free",
  quantity: "14 g",
  categories_tags: ["en:snacks"],
  nutriments: { "energy-kcal_100g": 150 },
  ingredients_text: "Sweeteners (sorbitol, xylitol, aspartame), gum base, thickener (gum arabic), emulsifier (soy lecithin), colour (E171), preservative (potassium sorbate), antioxidant (BHA)",
  additives_tags: ["en:e420", "en:e967", "en:e951", "en:e414", "en:e322", "en:e171", "en:e202", "en:e320"],
  allergens_tags: ["en:soybeans"],
});
const MYSTERY = off("5000000000067", { product_name: "Diet Cola with Caffeine", brands: "Unknown Brand", nutriments: { "energy-kcal_100g": 40 } });

const fetchMock = vi.fn();
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  forgetProducts();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("What's in it", () => {
  it("after a scan, shows what the product's record lists without asking Open Food Facts again", () => {
    rememberProduct(ZERO.code, ZERO);
    render(<WhatsInIt code={ZERO.code} />);
    const block = screen.getByTestId("whats-in-it");
    expect(within(block).getByTestId("contents-colours")).toHaveTextContent("Sulphite ammonia caramel (E150d)");
    expect(within(block).getByTestId("contents-sweeteners")).toHaveTextContent("Aspartame (E951)");
    expect(within(block).getByTestId("contents-sweeteners")).toHaveTextContent("Acesulfame K (E950)");
    expect(within(block).getByTestId("contents-caffeine")).toHaveTextContent("Caffeine");
    expect(within(block).getByTestId("contents-other_additives")).toHaveTextContent("Phosphoric acid (E338)");
    // Four classes fit: nothing is folded away.
    expect(within(block).queryByTestId("contents-toggle")).not.toBeInTheDocument();
    expect(within(block).getByTestId("contents-summary")).toHaveTextContent("1 colour · 2 sweeteners · caffeine · 2 other additives");
    expect(within(block).getByTestId("contents-allergens")).toHaveTextContent("None declared in the data. That isn't a guarantee: read the label.");
    expect(block).toHaveTextContent("A listed additive isn't a sign of harm");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is closed by default when long, and opens to every class", () => {
    render(<ContentsBlock contents={productContents(GUM)} />);
    const toggle = screen.getByTestId("contents-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("Show all 7 groups");
    expect(screen.getAllByTestId(/^contents-(colours|sweeteners|preservatives|emulsifiers|stabilisers|other_additives|sugar_alcohols)$/).map((e) => e.getAttribute("data-testid"))).toEqual(["contents-colours", "contents-sweeteners", "contents-preservatives"]);
    // Allergens are never folded away.
    expect(screen.getByTestId("contents-allergens")).toHaveTextContent("Soy");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("contents-sugar_alcohols")).toHaveTextContent("Sorbitol (E420)");
    expect(screen.getByTestId("contents-sugar_alcohols")).toHaveTextContent("Xylitol (E967)");
    expect(screen.getByTestId("contents-preservatives")).toHaveTextContent("Potassium sorbate (E202)");
    expect(screen.getByTestId("contents-colours")).toHaveTextContent("Titanium dioxide (E171)");
    expect(toggle).toHaveTextContent("Show fewer");
  });

  it("says plainly when the source has no ingredient list, and reads nothing from the product's name", () => {
    rememberProduct(MYSTERY.code, MYSTERY);
    render(<WhatsInIt code={MYSTERY.code} />);
    const block = screen.getByTestId("whats-in-it");
    expect(within(block).getByTestId("contents-no-list")).toHaveTextContent("No ingredient list from the source.");
    expect(within(block).getByTestId("contents-no-list")).toHaveTextContent("Nothing is assumed: check the package.");
    expect(within(block).queryByTestId("contents-groups")).not.toBeInTheDocument();
    expect(within(block).queryByTestId("contents-caffeine")).not.toBeInTheDocument();
    expect(within(block).queryByTestId("contents-allergens")).not.toBeInTheDocument();
  });

  it("opened another way (a favourite), looks up the one product once, then keeps it", async () => {
    fetchMock.mockResolvedValue(answer({ status: "found", product: {}, quality: ZERO, scoreEnabled: false }));
    const { unmount } = render(<WhatsInIt code={ZERO.code} format="ean13" />);
    expect(screen.getByTestId("whats-in-it-loading")).toHaveTextContent("Reading this product's ingredient list");
    expect(await screen.findByTestId("contents-sweeteners")).toHaveTextContent("Aspartame (E951)");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`/api/foods/barcode?code=${ZERO.code}&format=ean13`);
    unmount();
    render(<WhatsInIt code={ZERO.code} format="ean13" />);
    expect(screen.getByTestId("contents-sweeteners")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shown twice at once (the scan result and the amount step), still asks once", async () => {
    fetchMock.mockResolvedValue(answer({ status: "found", product: {}, quality: ZERO, scoreEnabled: false }));
    render(
      <>
        <WhatsInIt code={ZERO.code} />
        <WhatsInIt code={ZERO.code} />
      </>,
    );
    expect(await screen.findAllByTestId("contents-sweeteners")).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks for nothing until tapped where it is only offered (editing a logged entry)", async () => {
    fetchMock.mockResolvedValue(answer({ status: "found", product: {}, quality: ZERO, scoreEnabled: false }));
    render(<WhatsInIt code={ZERO.code} auto={false} />);
    const offer = screen.getByTestId("whats-in-it-load");
    expect(offer).toHaveTextContent("What's in it");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(offer);
    expect(await screen.findByTestId("contents-sweeteners")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says so when the list can't be loaded, and can try again", async () => {
    fetchMock.mockResolvedValueOnce(answer({ error: "lookup_failed" }, 502)).mockResolvedValueOnce(answer({ status: "found", product: {}, quality: ZERO }));
    render(<WhatsInIt code={ZERO.code} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("The ingredient list couldn't be loaded right now.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("contents-sweeteners")).toBeInTheDocument();
  });

  it("a barcode Open Food Facts no longer has: no list, nothing invented", async () => {
    fetchMock.mockResolvedValue(answer({ status: "not_found", code: "5000000000012", quality: null }));
    render(<WhatsInIt code="5000000000012" />);
    expect(await screen.findByTestId("whats-in-it-missing")).toHaveTextContent("No ingredient list from the source.");
  });

  it("uses calm wording throughout", () => {
    rememberProduct(GUM.code, GUM);
    const { container } = render(<WhatsInIt code={GUM.code} />);
    fireEvent.click(screen.getByTestId("contents-toggle"));
    expect(container.textContent).not.toMatch(/toxic|danger|poison|avoid|harmful|nasty|chemical|unsafe|bad for you/i);
  });
});

describe("in the amount step", () => {
  const food = {
    key: `off:${ZERO.code}`,
    kind: "off" as const,
    ref: ZERO.code,
    name: "Cola Zero Sugar",
    detail: "Fizz · 330 ml",
    basis: { per100: { calories: 0.3, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null }, servingGrams: 330, servingLabel: "330 ml", liquid: true },
  };

  it("shows the block for a scanned product, and the full details open over it without losing the amount typed", async () => {
    rememberProduct(ZERO.code, ZERO);
    render(<AmountPicker food={food} initialQuantity={1} initialUnitId="serving" pending={false} submitLabel="Log food" onSubmit={vi.fn()} idPrefix="t" />);
    const amount = screen.getByLabelText("Amount");
    fireEvent.change(amount, { target: { value: "2.5" } });
    expect(screen.getByTestId("whats-in-it")).toBeInTheDocument();
    const details = screen.getByTestId("contents-details");
    expect(details).toHaveTextContent("Ingredients and what each one is");
    fireEvent.click(details);
    const sheet = await screen.findByTestId("product-details-sheet");
    // Calories and macros first, then what each additive is and what regulators concluded, from the reviewed table.
    expect(within(sheet).getByTestId("product-energy")).toHaveTextContent("kcal per serving (330 ml)");
    expect(within(sheet).getByTestId("alert-e951")).toHaveTextContent("E951 Aspartame");
    expect(within(sheet).getByTestId("alert-e951")).toHaveTextContent("phenylketonuria");
    expect(within(sheet).getByTestId("quality-ingredients")).toHaveTextContent("Carbonated water, colour: E150d");
    expect(within(sheet).getByTestId("quality-allergens")).toHaveTextContent("can't guarantee allergen safety");
    // The rating is off: nothing in the sheet promises one.
    expect(within(sheet).queryByTestId("food-iq-score")).not.toBeInTheDocument();
    expect(sheet).not.toHaveTextContent("Narrow Gate Nutrition Score");
    fireEvent.click(within(sheet).getByRole("button", { name: "Back to the amount" }));
    await waitFor(() => expect(screen.queryByTestId("product-details-sheet")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Amount")).toHaveValue("2.5");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("saves the amount as it stands before leaving for the product's own page", async () => {
    rememberProduct(ZERO.code, ZERO);
    const onLeave = vi.fn();
    render(
      <AmountPicker food={food} initialQuantity={1} initialUnitId="serving" pending={false} submitLabel="Log food" onSubmit={vi.fn()} idPrefix="t" productHref={`/nutrition/product/${ZERO.code}?from=diary&date=2026-12-01`} onLeaveForProduct={onLeave} />,
    );
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1 1/2" } });
    fireEvent.click(screen.getByTestId("contents-details"));
    const link = await screen.findByTestId("product-page-link");
    expect(link).toHaveAttribute("href", `/nutrition/product/${ZERO.code}?from=diary&date=2026-12-01`);
    expect(link).toHaveTextContent("Come back and your amount is still here.");
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    expect(onLeave).toHaveBeenCalledWith(1.5, "serving");
  });

  it("isn't shown for a food without a barcode, or where the product's own page already shows it", () => {
    rememberProduct(ZERO.code, ZERO);
    const { unmount } = render(<AmountPicker food={{ ...food, kind: "usda", ref: "171077" }} initialQuantity={1} initialUnitId="serving" pending={false} submitLabel="Log food" onSubmit={vi.fn()} idPrefix="t" />);
    expect(screen.queryByTestId("whats-in-it")).not.toBeInTheDocument();
    unmount();
    render(<AmountPicker food={food} contents="none" initialQuantity={1} initialUnitId="serving" pending={false} submitLabel="Log food" onSubmit={vi.fn()} idPrefix="t" />);
    expect(screen.queryByTestId("whats-in-it")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
