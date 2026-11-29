import {
  buildFoodEntryCopyPayload,
  FOOD_ENTRY_COPY_NUTRIENTS,
  type FoodEntryCopyNutrient,
  type FoodEntryCopyPayload,
  type FoodEntryCopySource,
} from './foodEntryCopy.ts';

/**
 * Actions on several diary foods picked at once (create a meal, move), shared
 * by the web diary and the mobile app. Copying uses `buildFoodEntryCopyPayload`.
 */

/** One ingredient of a saved meal, built from a logged diary food. */
export type MealFoodFromDiaryEntry = {
  item_type: 'food';
  food_id: string;
  variant_id: string;
  quantity: number;
  unit: string;
  food_name?: string;
  brand_name?: string;
  serving_size?: number;
  serving_unit?: string;
  glycemic_index?: string;
  custom_nutrients: Record<string, string | number>;
} & { [K in FoodEntryCopyNutrient]?: number };

function toNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * The saved-meal ingredients for picked diary foods, with each entry's own
 * amount and nutrition snapshot (as the server's "create meal from diary"
 * does). A meal ingredient must point at a library food, so an entry whose
 * food was deleted from the library is left out and counted in `skipped`.
 */
export function mealFoodsFromDiaryEntries(
  entries: readonly FoodEntryCopySource[]
): { foods: MealFoodFromDiaryEntry[]; skipped: number } {
  const foods: MealFoodFromDiaryEntry[] = [];
  let skipped = 0;
  for (const entry of entries) {
    if (!entry.food_id || !entry.variant_id) {
      skipped += 1;
      continue;
    }
    const food: MealFoodFromDiaryEntry = {
      item_type: 'food',
      food_id: entry.food_id,
      variant_id: entry.variant_id,
      quantity: toNumber(entry.quantity) ?? 1,
      unit: entry.unit,
      custom_nutrients: entry.custom_nutrients ?? {},
    };
    if (entry.food_name) food.food_name = entry.food_name;
    if (entry.brand_name) food.brand_name = entry.brand_name;
    const servingSize = toNumber(entry.serving_size);
    if (servingSize !== undefined) food.serving_size = servingSize;
    if (entry.serving_unit) food.serving_unit = entry.serving_unit;
    if (entry.glycemic_index) food.glycemic_index = entry.glycemic_index;
    for (const field of FOOD_ENTRY_COPY_NUTRIENTS) {
      const value = toNumber(entry[field]);
      if (value !== undefined) food[field] = value;
    }
    foods.push(food);
  }
  return { foods, skipped };
}

/**
 * A starting name for a meal made from picked foods: the first three food
 * names, then "+N" for the rest. The person can change it before saving.
 */
export function suggestMealNameFromFoods(
  names: readonly (string | null | undefined)[]
): string {
  const known = names.filter((name): name is string => !!name?.trim());
  const shown = known.slice(0, 3).map((name) => name.trim());
  const rest = known.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} +${rest}` : shown.join(', ');
}

/** A food entry update that moves the entry, keeping everything else. */
export type FoodEntryMovePayload = Omit<
  FoodEntryCopyPayload,
  'food_id' | 'user_id' | 'images'
>;

/**
 * The update that moves a logged diary food to `targetDate`, the meal type
 * `targetMealTypeId` and, when given, the time `entryTime` ('HH:MM'; otherwise
 * it keeps its own time). The update sends the entry's own amount and
 * nutrition snapshot back too: the server otherwise refreshes an edited
 * entry's nutrition from its library food, and a move must not change what
 * was eaten.
 */
export function buildFoodEntryMovePayload(
  entry: FoodEntryCopySource,
  targetDate: string,
  targetMealTypeId: string,
  entryTime?: string
): FoodEntryMovePayload {
  const {
    food_id: _foodId,
    user_id: _userId,
    // Left out so the server keeps the entry's photos as they are.
    images: _images,
    ...payload
  } = buildFoodEntryCopyPayload(entry, targetDate, targetMealTypeId, entryTime);
  return payload;
}

/** The fields of a logged meal (`food_entry_meals` row) a copy or move reads. */
export type FoodEntryMealCopySource<Food> = {
  meal_template_id?: string | null;
  meal_type: string;
  entry_time?: string | null;
  name: string;
  description?: string | null;
  notes?: string | null;
  quantity?: number | string | null;
  unit?: string | null;
  legacy_serving_unit_math?: boolean | null;
  entry_total_servings?: number | null;
  /** The logged meal's own photos (not the template's `meal_images`). */
  images?: string[] | null;
  foods: Food[];
};

export type FoodEntryMealCopyPayload<Food> = {
  meal_template_id?: string | null;
  meal_type: string;
  meal_type_id: string;
  entry_date: string;
  entry_time: string | null;
  name: string;
  description?: string;
  notes: string | null;
  quantity: number;
  unit: string;
  entry_total_servings: number | null;
  images?: string[];
  keep_food_snapshots: true;
  foods: Food[];
};

/**
 * A payload that logs a whole logged meal again (create), or moves it
 * (update), from the meal as the "with components" endpoint returns it. The
 * foods are sent back as stored (the recipe base for a scaled meal), with the
 * same servings and yield, so the server rebuilds the same portion, exactly as
 * an unchanged save from the logged-meal editor would. `entryTime` ('HH:MM')
 * replaces the meal's own time; `quantity` replaces the servings eaten.
 * A create keeps the foods' stored nutrition and the meal's own photos, so an
 * Undo or copy still has a food deleted from the library since; an update
 * (and an older server) ignores both fields.
 */
export function buildFoodEntryMealCopyPayload<Food>(
  meal: FoodEntryMealCopySource<Food>,
  targetDate: string,
  targetMealTypeId: string,
  options: { entryTime?: string; quantity?: number } = {}
): FoodEntryMealCopyPayload<Food> {
  const unit = meal.unit || 'serving';
  return {
    meal_template_id: meal.meal_template_id,
    meal_type: meal.meal_type,
    meal_type_id: targetMealTypeId,
    entry_date: targetDate,
    entry_time: options.entryTime ?? meal.entry_time ?? null,
    name: meal.name,
    ...(meal.description ? { description: meal.description } : {}),
    notes: meal.notes ?? null,
    quantity: options.quantity ?? toNumber(meal.quantity) ?? 1,
    unit,
    // A meal logged before the serving model change multiplied its foods by
    // the servings eaten; new copies use servings / yield. A yield of 1 gives
    // the copy that same multiplier, so it holds the same amount of food.
    entry_total_servings:
      meal.legacy_serving_unit_math && unit === 'serving'
        ? 1
        : (meal.entry_total_servings ?? null),
    ...(meal.images?.length ? { images: meal.images } : {}),
    keep_food_snapshots: true,
    foods: meal.foods,
  };
}

/** The largest "Adjust portions" percentage either app accepts. */
export const MAX_PORTION_PERCENT = 1000;

/**
 * Scales an amount for "Adjust portions", kept to 3 decimals and never below
 * 0.001: the server refuses a zero amount, or reads it as one serving.
 */
export function scalePortion(quantity: number, factor: number): number {
  return Math.max(0.001, Math.round(quantity * factor * 1000) / 1000);
}

/**
 * Resizes a logged meal payload by `factor`. The server scales a meal's foods
 * by its servings only when the meal knows its yield (a saved meal, or
 * `entry_total_servings`); a meal without one (photo-logged, built by hand)
 * keeps its foods as sent, so their amounts are scaled here too.
 */
export function scaleFoodEntryMealPayload<
  Payload extends {
    quantity?: number | null;
    meal_template_id?: string | null;
    entry_total_servings?: number | null;
    foods?: readonly { quantity?: number | string | null }[] | null;
  },
>(payload: Payload, factor: number): Payload {
  const quantity = scalePortion(toNumber(payload.quantity) ?? 1, factor);
  if (payload.meal_template_id || payload.entry_total_servings) {
    return { ...payload, quantity };
  }
  return {
    ...payload,
    quantity,
    foods: payload.foods?.map((food) => {
      const amount = toNumber(food.quantity);
      return amount === undefined
        ? food
        : { ...food, quantity: scalePortion(amount, factor) };
    }),
  };
}
