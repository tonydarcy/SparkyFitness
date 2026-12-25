import { useCallback, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import Toast from 'react-native-toast-message';
import {
  buildFoodEntryCopyPayload,
  buildFoodEntryMovePayload,
  scaleFoodEntryMealPayload,
  scalePortion,
} from '@workspace/shared';
import { accountGeneration } from '../offline/accountGeneration';
import { dropSupersededUpdate } from '../offline/foodEntryUpdateHandOver';
import type { ServerConfig } from '../services/storage';
import { serverOnScreen } from './serverOnScreen';
import {
  createFoodEntry,
  deleteFoodEntry,
  moveFoodEntry,
  updateFoodEntry,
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
import { foodEntryMealDetailQueryKey } from './queryKeys';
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

interface StepsRun {
  steps: Step[];
  /** Rows that could not be turned into a step, counted as failed. */
  skipped: number;
  /** The account the action started for; the steps stop if it changes. */
  generation: number;
}

/** Runs the steps in turn; one that fails does not stop the rest. */
async function runSteps({
  steps,
  skipped,
  generation,
}: StepsRun): Promise<StepsResult> {
  const result: StepsResult = { done: 0, failed: skipped, undo: [] };
  for (const [index, step] of steps.entries()) {
    if (accountGeneration() !== generation) {
      // Another account took over: nothing more is sent.
      result.failed += steps.length - index;
      break;
    }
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
  // Days and logged meals whose diary the running action changes, refreshed when it settles.
  const touchedDays = useRef(new Set<string>());
  const touchedMealIds = useRef(new Set<string>());
  const mutation = useMutation({
    mutationFn: runSteps,
    onSettled: () => {
      for (const day of touchedDays.current) {
        invalidateFoodCache(queryClient, day);
      }
      touchedDays.current = new Set();
      for (const mealId of touchedMealIds.current) {
        void queryClient.invalidateQueries({
          queryKey: foodEntryMealDetailQueryKey(mealId),
        });
      }
      touchedMealIds.current = new Set();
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
      onSuccess: (result: StepsResult) => void,
      skipped: number,
      /** The account the steps belong to; they stop once it changes. */
      generation: number
    ) => {
      if (inFlight.current || steps.length === 0) return false;
      inFlight.current = true;
      for (const day of days) touchedDays.current.add(day);
      mutate(
        { steps, skipped, generation },
        {
          onSuccess,
          onError: () =>
            Toast.show({
              type: 'error',
              text1: t('diarySelection.failed', {
                defaultValue: 'Something went wrong',
              }),
              text2: t('common.tryAgain', {
                defaultValue: 'Please try again.',
              }),
            }),
          onSettled: () => {
            inFlight.current = false;
          },
        }
      );
      return true;
    },
    [mutate, t]
  );

  // An Undo keeps the account of the action it undoes, so it sends nothing
  // once another account took over.
  const undo = (steps: Step[], days: string[], generation: number) =>
    start(
      steps,
      days,
      ({ failed }) =>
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
        ),
      0,
      generation
    );

  /**
   * The server and account on screen, which every request of an action and
   * of its Undo goes to. With none known nothing is sent, and the toast says so.
   */
  const pinServer = (): ServerConfig | null => {
    const server = serverOnScreen(queryClient);
    if (!server) {
      Toast.show({
        type: 'error',
        text1: t('diarySelection.failed', {
          defaultValue: 'Something went wrong',
        }),
        text2: t('common.tryAgain', { defaultValue: 'Please try again.' }),
      });
    }
    return server;
  };

  const run = (
    steps: Step[],
    total: number,
    days: string[],
    messages: { success: string; partial: (done: number) => string },
    onDone?: () => void,
    generation = accountGeneration()
  ) =>
    start(
      steps,
      days,
      (result) => {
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
            result.failed > 0
              ? messages.partial(result.done)
              : messages.success,
          text2: canUndo
            ? t('diarySelection.tapToUndo', { defaultValue: 'Tap to undo' })
            : undefined,
          visibilityTime: canUndo ? 6000 : undefined,
          props: canUndo
            ? {
                onPress: () => {
                  Toast.hide();
                  undo(result.undo, days, generation);
                },
              }
            : undefined,
        });
        onDone?.();
      },
      total - steps.length,
      generation
    );

  /** Puts a food back where it was, with its own snapshot. */
  const restoreFood =
    (entry: FoodEntry, mealTypeId: string, server: ServerConfig): Step =>
    () =>
      moveFoodEntry(
        entry.id,
        buildFoodEntryMovePayload(
          entry,
          entry.entry_date,
          mealTypeId,
          timeOrOwn(entry.entry_time)
        ),
        server
      ).then(() => undefined);

  const restoreMeal =
    (meal: FoodEntryMeal, mealTypeId: string, server: ServerConfig): Step =>
    () =>
      updateFoodEntryMeal(
        meal.id,
        mealUpdate(
          meal,
          meal.entry_date,
          mealTypeId,
          timeOrOwn(meal.entry_time)
        ),
        server
      ).then(() => undefined);

  const move = (
    entries: FoodEntry[],
    target: DiaryFoodsTarget,
    onDone?: () => void
  ) => {
    const server = pinServer();
    if (!server) return false;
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
              buildFoodEntryMovePayload(entry, target.date, mealTypeId, time),
              server
            );
            return restoreFood(entry, ownId, server);
          },
        ];
      }
      return [
        async () => {
          const meal = await getFoodEntryMealWithComponents(mealId, server);
          await updateFoodEntryMeal(
            meal.id,
            mealUpdate(meal, target.date, mealTypeId, time),
            server
          );
          return restoreMeal(meal, ownId, server);
        },
      ];
    });
    const days = [...entries.map((entry) => entry.entry_date), target.date];
    return run(
      steps,
      entries.length,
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
    const server = pinServer();
    if (!server) return false;
    const steps: Step[] = entries.map((entry) => {
      const ownId = ownMealTypeId(entry);
      const mealId = loggedMealId(entry);
      if (!mealId) {
        return async () => {
          await deleteFoodEntry(entry.id, server);
          // A deleted food comes back as a copy of itself, in the same place.
          return ownId
            ? async () => {
                await createFoodEntry(
                  buildFoodEntryCopyPayload(
                    entry,
                    entry.entry_date,
                    ownId,
                    timeOrOwn(entry.entry_time)
                  ),
                  server
                );
                return undefined;
              }
            : undefined;
        };
      }
      return async () => {
        // Read first: its foods are needed to bring it back.
        const meal = await getFoodEntryMealWithComponents(mealId, server);
        await deleteFoodEntryMeal(meal.id, server);
        return ownId
          ? async () => {
              await createFoodEntryMeal(
                buildFoodEntryMealCopyPayload(
                  meal,
                  meal.entry_date,
                  ownId,
                  timeOrOwn(meal.entry_time)
                ),
                server
              );
              return undefined;
            }
          : undefined;
      };
    });
    return run(
      steps,
      entries.length,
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
    const server = pinServer();
    if (!server) return false;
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
            await moveFoodEntry(
              entry.id,
              {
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
              },
              server
            );
            return restoreFood(entry, ownId, server);
          },
        ];
      }
      return [
        async () => {
          const meal = await getFoodEntryMealWithComponents(mealId, server);
          await updateFoodEntryMeal(
            meal.id,
            scaleFoodEntryMealPayload(
              mealUpdate(
                meal,
                meal.entry_date,
                ownId,
                timeOrOwn(meal.entry_time)
              ),
              factor
            ),
            server
          );
          return restoreMeal(meal, ownId, server);
        },
      ];
    });
    return run(
      steps,
      entries.length,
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

  /** Sets or clears `entry_time` on each picked food entry and logged meal. */
  const setTime = (
    entries: FoodEntry[],
    time: string | null,
    onDone?: () => void
  ) => {
    const server = pinServer();
    if (!server) return false;
    const requestStartedAt = Date.now();
    const seenMeals = new Set<string>();
    const steps: Step[] = [];
    for (const entry of entries) {
      const mealId = loggedMealId(entry);
      if (mealId) {
        if (seenMeals.has(mealId)) continue;
        seenMeals.add(mealId);
        touchedMealIds.current.add(mealId);
        steps.push(async () => {
          await updateFoodEntryMeal(mealId, { entry_time: time }, server);
          return () => {
            touchedMealIds.current.add(mealId);
            return updateFoodEntryMeal(
              mealId,
              { entry_time: entry.entry_time ?? null },
              server
            ).then(() => undefined);
          };
        });
      } else {
        steps.push(async () => {
          await updateFoodEntry(entry.id, { entry_time: time }, server);
          await dropSupersededUpdate(
            entry.id,
            { entry_time: time },
            requestStartedAt
          ).catch(() => {});
          return () =>
            updateFoodEntry(
              entry.id,
              { entry_time: entry.entry_time ?? null },
              server
            ).then(() => undefined);
        });
      }
    }
    const total = steps.length;
    return run(
      steps,
      total,
      entries.map((entry) => entry.entry_date),
      {
        success: t('diarySelection.timeUpdated', {
          count: total,
          defaultValue: 'Time updated for {{count}} items',
          defaultValue_one: 'Time updated for {{count}} item',
          defaultValue_other: 'Time updated for {{count}} items',
        }),
        partial: (done) =>
          t('diarySelection.timeUpdatedPartial', {
            defaultValue: 'Updated time for {{done}} of {{total}}',
            done,
            total,
          }),
      },
      onDone
    );
  };

  return { move, remove, scale, setTime, isPending: mutation.isPending };
}
