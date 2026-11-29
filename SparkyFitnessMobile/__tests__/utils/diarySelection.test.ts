import {
  buildFoodEntryMealCopyPayload,
  buildFoodEntryMovePayload,
  mealFoodsFromDiaryEntries,
  scaleFoodEntryMealPayload,
  scalePortion,
  suggestMealNameFromFoods,
} from '@workspace/shared';
import { buildMealIngredientDraftsFromDiaryEntries } from '../../src/utils/mealBuilderDraft';
import type { FoodEntry } from '../../src/types/foodEntries';

const entry = (overrides: Partial<FoodEntry> = {}): FoodEntry =>
  ({
    id: 'e1',
    user_id: 'u1',
    food_id: 'f1',
    variant_id: 'v1',
    meal_type: 'breakfast',
    meal_type_id: 'b',
    quantity: 2,
    unit: 'slice',
    entry_date: '2026-11-29',
    entry_time: '07:30:00',
    food_name: 'Toast',
    brand_name: 'Bakery',
    serving_size: 1,
    serving_unit: 'slice',
    calories: 80,
    protein: 3,
    carbs: 15,
    fat: 1,
    images: ['photo.jpg'],
    ...overrides,
  }) as FoodEntry;

describe('diary selection helpers', () => {
  it('moves a food with its own snapshot, keeping its time unless one is given', () => {
    const kept = buildFoodEntryMovePayload(entry(), '2026-11-30', 'l');
    expect(kept).toMatchObject({
      entry_date: '2026-11-30',
      meal_type_id: 'l',
      quantity: 2,
      calories: 80,
      food_name: 'Toast',
    });
    expect(kept.entry_time?.slice(0, 5)).toBe('07:30');
    // The library link, owner and photos are never part of a move.
    expect(kept).not.toHaveProperty('food_id');
    expect(kept).not.toHaveProperty('user_id');
    expect(kept).not.toHaveProperty('images');

    const timed = buildFoodEntryMovePayload(
      entry(),
      '2026-11-30',
      'l',
      '12:15'
    );
    expect(timed.entry_time).toBe('12:15');
  });

  it('builds meal ingredients from picked foods and skips foods not in the library', () => {
    const { foods, skipped } = mealFoodsFromDiaryEntries([
      entry(),
      entry({ id: 'e2', food_id: undefined, food_name: 'Deleted food' }),
    ]);
    expect(skipped).toBe(1);
    expect(foods).toEqual([
      expect.objectContaining({
        item_type: 'food',
        food_id: 'f1',
        variant_id: 'v1',
        quantity: 2,
        unit: 'slice',
        calories: 80,
      }),
    ]);

    const { drafts } = buildMealIngredientDraftsFromDiaryEntries([entry()]);
    expect(drafts[0]).toMatchObject({
      brand: 'Bakery',
      serving_size: 1,
      serving_unit: 'slice',
      calories: 80,
    });

    // A food without its nutrition is left out, never added as zero.
    const partial = buildMealIngredientDraftsFromDiaryEntries([
      entry(),
      entry({ id: 'e3', protein: undefined }),
    ]);
    expect(partial.drafts).toHaveLength(1);
    expect(partial.skipped).toBe(1);
  });

  it('suggests a meal name from the first three foods', () => {
    expect(suggestMealNameFromFoods(['Toast', 'Egg'])).toBe('Toast, Egg');
    expect(
      suggestMealNameFromFoods(['Toast', null, 'Egg', 'Bacon', 'Juice', ' '])
    ).toBe('Toast, Egg, Bacon +1');
  });

  it('copies or moves a logged meal with its foods as stored', () => {
    const meal = {
      meal_template_id: 't1',
      meal_type: 'lunch',
      entry_time: '12:00',
      name: 'Salad',
      quantity: '1.5',
      unit: 'serving',
      legacy_serving_unit_math: true,
      entry_total_servings: 4,
      foods: [{ food_id: 'f1' }],
    };
    expect(buildFoodEntryMealCopyPayload(meal, '2026-12-01', 'd')).toEqual({
      meal_template_id: 't1',
      meal_type: 'lunch',
      meal_type_id: 'd',
      entry_date: '2026-12-01',
      entry_time: '12:00',
      name: 'Salad',
      notes: null,
      quantity: 1.5,
      unit: 'serving',
      // A legacy meal keeps the same amount of food with a yield of 1.
      entry_total_servings: 1,
      // Undo and copy keep the stored nutrition, even of a deleted food.
      keep_food_snapshots: true,
      foods: [{ food_id: 'f1' }],
    });
    // The meal's own photos come with it.
    expect(
      buildFoodEntryMealCopyPayload(
        { ...meal, images: ['/uploads/food_entry_meals/m1/a.jpg'] },
        '2026-12-01',
        'd'
      ).images
    ).toEqual(['/uploads/food_entry_meals/m1/a.jpg']);
    expect(
      buildFoodEntryMealCopyPayload(meal, '2026-12-01', 'd', {
        entryTime: '18:45',
        quantity: 3,
      })
    ).toMatchObject({ entry_time: '18:45', quantity: 3 });
  });

  it('scales portions to three decimals', () => {
    expect(scalePortion(2, 0.5)).toBe(1);
    expect(scalePortion(1, 1 / 3)).toBe(0.333);
    // Never 0: the server refuses it, or reads it as one serving.
    expect(scalePortion(0.0002, 0.5)).toBe(0.001);
  });

  it('scales the foods of a meal with no yield of its own', () => {
    const base = {
      quantity: 1,
      meal_template_id: null,
      entry_total_servings: null,
      foods: [{ quantity: 100 }, { quantity: '2' }],
    };
    expect(scaleFoodEntryMealPayload(base, 0.5)).toEqual({
      ...base,
      quantity: 0.5,
      foods: [{ quantity: 50 }, { quantity: 1 }],
    });
    // A saved meal or one with a yield: the server scales its foods.
    expect(
      scaleFoodEntryMealPayload({ ...base, meal_template_id: 't1' }, 2)
    ).toEqual({ ...base, meal_template_id: 't1', quantity: 2 });
  });
});
