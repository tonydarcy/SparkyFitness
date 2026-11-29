import { useCallback, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import Toast from 'react-native-toast-message';
import {
  buildFoodEntryCopyPayload,
  buildFoodEntryMovePayload,
  scalePortion,
} from '@workspace/shared';
import {
  createFoodEntry,
  deleteFoodEntry,
  moveFoodEntry,
} from '../services/api/foodEntriesApi';
import {
  createFoodEntryMeal,
  deleteFoodEntryMeal,
  getFoodEntryMealWithComponents,
  updateFoodEntryMeal,
} from '../services/api/foodEntryMealsApi';
import type { FoodEntry } from '../types/foodEntries';
import type {
  FoodEntryMeal,
  FoodEntryMealUpdateData,
} from '../types/foodEntryMeals';
import { buildFoodEntryMealCopyPayload } from '../utils/foodEntryCopy';
import { invalidateFoodCache } from './invalidateFoodCache';
import { invalidateMealUsageCaches } from './useMeals';

/** Where picked rows are moved to. */
export interface DiaryFoodsTarget {
  date: string;
  /** The meal type a row goes to (its own meal when "Same meal" is picked). */
  mealTypeIdFor: (entry: FoodEntry) => string | undefined;
  /** 'HH:MM' for every row, or null to keep each row's own time. */
  time: string | null;
}

/**
 * One request for one row. It answers with the request that undoes it, if
 * the action can be undone.
 */
type Step = () => Promise<Step | undefined>;

interface StepsResult {
  done: number;
  failed: number;
  undo: Step[];
}

/** Runs the steps in turn; one that fails does not stop the rest. */
async function runSteps(steps: Step[]): Promise<StepsResult> {
  const result: StepsResult = { done: 0, failed: 0, undo: [] };
  for (const step of steps) {
    try {
      const undo = await step();
      if (undo) result.undo.push(undo);
      result.done += 1;
    } catch {
      result.failed += 1;
    }
  }
  return result;
}

const timeOrOwn = (time: string | null | undefined) => time ?? undefined;
// A logged meal row is shown as one diary entry whose id is the meal's id.
const loggedMealId = (entry: FoodEntry) => entry.food_entry_meal_id;

/** A logged meal update that sends its foods back as stored. */
const mealUpdate = (
  ...args: Parameters<typeof buildFoodEntryMealCopyPayload>
): FoodEntryMealUpdateData => {
  const payload = buildFoodEntryMealCopyPayload(...args);
  return { ...payload, foods: payload.foods ?? [] };
};

/**
 * Move, delete and resize several diary rows (foods and logged meals) at once.
 * Each action shows one toast; tapping it undoes the action, putting the rows
 * back as they were (a deleted row comes back as a new copy of itself).
 */
export function useDiaryFoodActions({
  ownMealTypeId,
}: {
  /** The meal type id a row was logged in. */
  ownMealTypeId: (entry: FoodEntry) => string | undefined;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // Days whose diary the running action changes, refreshed when it settles.
  const touchedDays = useRef(new Set<string>());
  const mutation = useMutation({
    mutationFn: runSteps,
    onSettled: () => {
      for (const day of touchedDays.current) {
        invalidateFoodCache(queryClient, day);
      }
      touchedDays.current = new Set();
      invalidateMealUsageCaches(queryClient);
    },
  });
  // isPending updates a render late, so a quick double tap could run an
  // action twice. The ref blocks a second one until the first settles.
  const inFlight = useRef(false);
  const { mutate } = mutation;

  const start = useCallback(
    (
      steps: Step[],
      days: string[],
      onSuccess: (result: StepsResult) => void
    ) => {
      if (inFlight.current || steps.length === 0) return false;
      inFlight.current = true;
      for (const day of days) touchedDays.current.add(day);
      mutate(steps, {
        onSuccess,
        onError: () =>
          Toast.show({
            type: 'error',
            text1: t('diarySelection.failed', {
              defaultValue: 'Something went wrong',
            }),
            text2: t('common.tryAgain', { defaultValue: 'Please try again.' }),
          }),
        onSettled: () => {
          inFlight.current = false;
        },
      });
      return true;
    },
    [mutate, t]
  );

  const undo = (steps: Step[], days: string[]) =>
    start(steps, days, ({ failed }) =>
      Toast.show(
        failed > 0
          ? {
              type: 'error',
              text1: t('diarySelection.undoFailed', {
                defaultValue: 'Could not undo all of it',
              }),
              text2: t('diarySelection.checkDay', {
                defaultValue: 'Check the day before trying again.',
              }),
            }
          : {
              type: 'success',
              text1: t('diarySelection.undone', { defaultValue: 'Undone' }),
            }
      )
    );

  const run = (
    steps: Step[],
    days: string[],
    messages: { success: string; partial: (done: number) => string },
    onDone?: () => void
  ) =>
    start(steps, days, (result) => {
      if (result.done === 0) {
        Toast.show({
          type: 'error',
          text1: messages.partial(0),
          text2: t('diarySelection.nothingChanged', {
            defaultValue: 'Nothing was changed. Please try again.',
          }),
        });
        return;
      }
      const canUndo = result.undo.length > 0;
      Toast.show({
        type: result.failed > 0 ? 'error' : 'success',
        text1:
          result.failed > 0 ? messages.partial(result.done) : messages.success,
        text2: canUndo
          ? t('diarySelection.tapToUndo', { defaultValue: 'Tap to undo' })
          : undefined,
        visibilityTime: canUndo ? 6000 : undefined,
        props: canUndo
          ? {
              onPress: () => {
                Toast.hide();
                undo(result.undo, days);
              },
            }
          : undefined,
      });
      onDone?.();
    });

  /** Puts a food back where it was, with its own snapshot. */
  const restoreFood =
    (entry: FoodEntry, mealTypeId: string): Step =>
    () =>
      moveFoodEntry(
        entry.id,
        buildFoodEntryMovePayload(
          entry,
          entry.entry_date,
          mealTypeId,
          timeOrOwn(entry.entry_time)
        )
      ).then(() => undefined);

  const restoreMeal =
    (meal: FoodEntryMeal, mealTypeId: string): Step =>
    () =>
      updateFoodEntryMeal(
        meal.id,
        mealUpdate(
          meal,
          meal.entry_date,
          mealTypeId,
          timeOrOwn(meal.entry_time)
        )
      ).then(() => undefined);

  const move = (
    entries: FoodEntry[],
    target: DiaryFoodsTarget,
    onDone?: () => void
  ) => {
    const time = timeOrOwn(target.time);
    const steps: Step[] = entries.flatMap((entry) => {
      const mealTypeId = target.mealTypeIdFor(entry);
      const ownId = ownMealTypeId(entry);
      if (!mealTypeId || !ownId) return [];
      const mealId = loggedMealId(entry);
      if (!mealId) {
        return [
          async () => {
            await moveFoodEntry(
              entry.id,
              buildFoodEntryMovePayload(entry, target.date, mealTypeId, time)
            );
            return restoreFood(entry, ownId);
          },
        ];
      }
      return [
        async () => {
          const meal = await getFoodEntryMealWithComponents(mealId);
          await updateFoodEntryMeal(
            meal.id,
            mealUpdate(meal, target.date, mealTypeId, time)
          );
          return restoreMeal(meal, ownId);
        },
      ];
    });
    const days = [...entries.map((entry) => entry.entry_date), target.date];
    return run(
      steps,
      days,
      {
        success: t('diarySelection.moved', {
          count: steps.length,
          defaultValue: '{{count}} items moved',
          defaultValue_one: '{{count}} item moved',
          defaultValue_other: '{{count}} items moved',
        }),
        partial: (done) =>
          t('diarySelection.movedPartial', {
            defaultValue: 'Moved {{done}} of {{total}}',
            done,
            total: entries.length,
          }),
      },
      onDone
    );
  };

  const remove = (entries: FoodEntry[], onDone?: () => void) => {
    const steps: Step[] = entries.map((entry) => {
      const ownId = ownMealTypeId(entry);
      const mealId = loggedMealId(entry);
      if (!mealId) {
        return async () => {
          await deleteFoodEntry(entry.id);
          // A deleted food comes back as a copy of itself, in the same place.
          return ownId
            ? async () => {
                await createFoodEntry(
                  buildFoodEntryCopyPayload(
                    entry,
                    entry.entry_date,
                    ownId,
                    timeOrOwn(entry.entry_time)
                  )
                );
                return undefined;
              }
            : undefined;
        };
      }
      return async () => {
        // Read first: its foods are needed to bring it back.
        const meal = await getFoodEntryMealWithComponents(mealId);
        await deleteFoodEntryMeal(meal.id);
        return ownId
          ? async () => {
              await createFoodEntryMeal(
                buildFoodEntryMealCopyPayload(
                  meal,
                  meal.entry_date,
                  ownId,
                  timeOrOwn(meal.entry_time)
                )
              );
              return undefined;
            }
          : undefined;
      };
    });
    return run(
      steps,
      entries.map((entry) => entry.entry_date),
      {
        success: t('diarySelection.deleted', {
          count: steps.length,
          defaultValue: '{{count}} items deleted',
          defaultValue_one: '{{count}} item deleted',
          defaultValue_other: '{{count}} items deleted',
        }),
        partial: (done) =>
          t('diarySelection.deletedPartial', {
            defaultValue: 'Deleted {{done}} of {{total}}',
            done,
            total: entries.length,
          }),
      },
      onDone
    );
  };

  /** Multiplies each row's amount by `factor` (a logged meal's servings). */
  const scale = (entries: FoodEntry[], factor: number, onDone?: () => void) => {
    const steps: Step[] = entries.flatMap((entry) => {
      const ownId = ownMealTypeId(entry);
      if (!ownId) return [];
      const mealId = loggedMealId(entry);
      if (!mealId) {
        return [
          async () => {
            const payload = buildFoodEntryMovePayload(
              entry,
              entry.entry_date,
              ownId,
              timeOrOwn(entry.entry_time)
            );
            await moveFoodEntry(entry.id, {
              ...payload,
              quantity: scalePortion(payload.quantity, factor),
              ...(payload.cooked_quantity != null
                ? {
                    cooked_quantity: scalePortion(
                      payload.cooked_quantity,
                      factor
                    ),
                  }
                : {}),
            });
            return restoreFood(entry, ownId);
          },
        ];
      }
      return [
        async () => {
          const meal = await getFoodEntryMealWithComponents(mealId);
          await updateFoodEntryMeal(
            meal.id,
            mealUpdate(
              meal,
              meal.entry_date,
              ownId,
              timeOrOwn(meal.entry_time),
              scalePortion(Number(meal.quantity ?? 1), factor)
            )
          );
          return restoreMeal(meal, ownId);
        },
      ];
    });
    return run(
      steps,
      entries.map((entry) => entry.entry_date),
      {
        success: t('diarySelection.resized', {
          count: steps.length,
          defaultValue: '{{count}} portions changed',
          defaultValue_one: '{{count}} portion changed',
          defaultValue_other: '{{count}} portions changed',
        }),
        partial: (done) =>
          t('diarySelection.resizedPartial', {
            defaultValue: 'Changed {{done}} of {{total}} portions',
            done,
            total: entries.length,
          }),
      },
      onDone
    );
  };

  return { move, remove, scale, isPending: mutation.isPending };
}
