import { buildFoodEntryMealCopyPayload as buildSharedMealCopyPayload } from '@workspace/shared';
import type {
  FoodEntryMeal,
  FoodEntryMealCreateData,
} from '../types/foodEntryMeals';
import { buildMealIngredientDraftFromEntryMealFood } from './mealBuilderDraft';

/**
 * A create payload that logs a whole logged meal again on another day or meal,
 * from the meal as `getFoodEntryMealWithComponents` returns it (see the shared
 * `buildFoodEntryMealCopyPayload`). The same payload moves it as an update.
 */
export function buildFoodEntryMealCopyPayload(
  meal: FoodEntryMeal,
  targetDate: string,
  targetMealTypeId: string,
  /** 'HH:MM' to log the copy at instead of the original's time, e.g. for "Now". */
  entryTime?: string,
  /** Servings eaten, to scale the portion. */
  quantity?: number
): FoodEntryMealCreateData {
  const payload = buildSharedMealCopyPayload(
    {
      ...meal,
      foods: meal.foods
        .map(buildMealIngredientDraftFromEntryMealFood)
        .map(({ brand: _brand, ...food }) => food),
    },
    targetDate,
    targetMealTypeId,
    {
      ...(entryTime ? { entryTime } : {}),
      ...(quantity !== undefined ? { quantity } : {}),
    }
  );
  return { ...payload, meal_template_id: payload.meal_template_id ?? null };
}
