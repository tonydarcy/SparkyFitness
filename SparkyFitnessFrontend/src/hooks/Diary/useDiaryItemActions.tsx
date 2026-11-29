import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  buildFoodEntryCopyPayload,
  buildFoodEntryMealCopyPayload,
  scaleFoodEntryMealPayload,
  buildFoodEntryMovePayload,
  scalePortion,
} from '@workspace/shared';
import {
  createFoodEntryCopy,
  createFoodEntryMeal,
  deleteFoodEntryMeal,
  getFoodEntryMealWithComponents,
  moveFoodEntry,
  removeFoodEntry,
  updateFoodEntryMeal,
} from '@/api/Diary/foodEntryService';
import { ToastAction } from '@/components/ui/toast';
import { toast } from '@/hooks/use-toast';
import type { FoodEntry } from '@/types/food';
import type { FoodEntryMeal } from '@/types/meal';
import { useFoodEntryInvalidation } from '../useInvalidateKeys';

/** A diary row picked in select mode: a food, or a whole logged meal. */
export type DiaryItem =
  | { kind: 'foodEntry'; entry: FoodEntry }
  | { kind: 'foodEntryMeal'; entry: FoodEntryMeal };

/** Where picked items are copied or moved to. */
export interface DiaryItemsTarget {
  date: string;
  /** The meal type an item goes to (its own meal when "Same meal" is picked). */
  mealTypeIdFor: (item: DiaryItem) => string | undefined;
  /** 'HH:MM' for every item, or null to keep each item's own time. */
  time: string | null;
}

/**
 * One request for one item. It answers with the request that undoes it, if
 * the action can be undone.
 */
type Step = () => Promise<Step | undefined>;

interface StepsResult {
  done: number;
  failed: number;
  undo: Step[];
}

/**
 * Runs the steps one at a time. One that fails does not stop the rest, so a
 * single bad row never leaves the others half done.
 */
async function runSteps({
  steps,
  skipped,
}: {
  steps: Step[];
  /** Rows that could not be turned into a step, counted as failed. */
  skipped: number;
}): Promise<StepsResult> {
  const result: StepsResult = { done: 0, failed: skipped, undo: [] };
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

const entryTime = (time: string | null | undefined) => time ?? undefined;

/**
 * Copy, move, delete and resize several diary rows at once. Each action shows
 * one toast; move, delete and resize offer Undo, which puts the rows back as
 * they were (a deleted row comes back as a new copy of itself).
 */
export function useDiaryItemActions({
  userId,
  ownMealTypeId,
}: {
  /** The diary being viewed, which copies go into. */
  userId: string | undefined;
  /** The meal type id a row was logged in. */
  ownMealTypeId: (item: DiaryItem) => string | undefined;
}) {
  const { t } = useTranslation();
  const invalidate = useFoodEntryInvalidation();
  const mutation = useMutation({
    mutationFn: runSteps,
    // Some rows may have changed before a failure, so refresh either way.
    onSettled: () => invalidate(),
  });

  // isPending updates a render late, so a quick double click (on Undo too)
  // could run an action twice. The ref blocks a second one until it settles.
  const inFlight = useRef(false);
  const settle = () => {
    inFlight.current = false;
  };

  const undo = (steps: Step[]) => {
    if (inFlight.current) return;
    inFlight.current = true;
    mutation.mutate(
      { steps, skipped: 0 },
      {
        onSettled: settle,
        onSuccess: ({ failed }) =>
          toast(
            failed > 0
              ? {
                  title: t(
                    'diary.selection.undoFailed',
                    'Could not undo all of it'
                  ),
                  description: t(
                    'diary.selection.checkDay',
                    'Check the day before trying again.'
                  ),
                  variant: 'destructive',
                }
              : { title: t('diary.selection.undone', 'Undone') }
          ),
      }
    );
  };

  const run = (
    steps: Step[],
    messages: { success: string; partial: (done: number) => string },
    onDone?: () => void,
    total = steps.length
  ) => {
    if (inFlight.current || steps.length === 0) return;
    inFlight.current = true;
    mutation.mutate(
      { steps, skipped: total - steps.length },
      {
        onSettled: settle,
        onSuccess: (result) => {
          if (result.done === 0) {
            toast({
              title: messages.partial(0),
              description: t(
                'diary.selection.tryAgain',
                'Nothing was changed. Please try again.'
              ),
              variant: 'destructive',
            });
            return;
          }
          toast({
            title:
              result.failed > 0
                ? messages.partial(result.done)
                : messages.success,
            ...(result.failed > 0
              ? {
                  description: t(
                    'diary.selection.checkDay',
                    'Check the day before trying again.'
                  ),
                  variant: 'destructive' as const,
                }
              : {}),
            ...(result.undo.length > 0
              ? {
                  action: (
                    <ToastAction
                      altText={t('diary.selection.undo', 'Undo')}
                      onClick={() => undo(result.undo)}
                    >
                      {t('diary.selection.undo', 'Undo')}
                    </ToastAction>
                  ),
                }
              : {}),
          });
          onDone?.();
        },
        onError: () =>
          toast({
            title: t('diary.selection.failed', 'Something went wrong'),
            variant: 'destructive',
          }),
      }
    );
  };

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
          entryTime(entry.entry_time)
        )
      ).then(() => undefined);

  const restoreMeal =
    (meal: FoodEntryMeal, mealTypeId: string): Step =>
    () =>
      updateFoodEntryMeal(
        meal.id,
        buildFoodEntryMealCopyPayload(meal, meal.entry_date, mealTypeId, {
          entryTime: entryTime(meal.entry_time),
        })
      ).then(() => undefined);

  const copy = (
    items: DiaryItem[],
    target: DiaryItemsTarget,
    onDone?: () => void
  ) => {
    const steps: Step[] = items.flatMap((item) => {
      const mealTypeId = target.mealTypeIdFor(item);
      if (!mealTypeId || !userId) return [];
      const time = entryTime(target.time);
      if (item.kind === 'foodEntry') {
        return [
          async () => {
            await createFoodEntryCopy({
              ...buildFoodEntryCopyPayload(
                item.entry,
                target.date,
                mealTypeId,
                time
              ),
              // Copy into the diary being viewed, like adding a food does.
              user_id: userId,
            });
            return undefined;
          },
        ];
      }
      return [
        async () => {
          const meal = await getFoodEntryMealWithComponents(item.entry.id);
          await createFoodEntryMeal({
            ...buildFoodEntryMealCopyPayload(meal, target.date, mealTypeId, {
              entryTime: time,
            }),
            user_id: userId,
          });
          return undefined;
        },
      ];
    });
    run(
      steps,
      {
        success: t('diary.selection.copied', '{{count}} items copied', {
          count: steps.length,
        }),
        partial: (done) =>
          t('diary.selection.copiedPartial', 'Copied {{done}} of {{total}}', {
            done,
            total: items.length,
          }),
      },
      onDone,
      items.length
    );
  };

  const move = (
    items: DiaryItem[],
    target: DiaryItemsTarget,
    onDone?: () => void
  ) => {
    const steps: Step[] = items.flatMap((item) => {
      const mealTypeId = target.mealTypeIdFor(item);
      const ownId = ownMealTypeId(item);
      if (!mealTypeId || !ownId) return [];
      const time = entryTime(target.time);
      if (item.kind === 'foodEntry') {
        const entry = item.entry;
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
          const meal = await getFoodEntryMealWithComponents(item.entry.id);
          await updateFoodEntryMeal(
            meal.id,
            buildFoodEntryMealCopyPayload(meal, target.date, mealTypeId, {
              entryTime: time,
            })
          );
          return restoreMeal(meal, ownId);
        },
      ];
    });
    run(
      steps,
      {
        success: t('diary.selection.moved', '{{count}} items moved', {
          count: steps.length,
        }),
        partial: (done) =>
          t('diary.selection.movedPartial', 'Moved {{done}} of {{total}}', {
            done,
            total: items.length,
          }),
      },
      onDone,
      items.length
    );
  };

  const remove = (items: DiaryItem[], onDone?: () => void) => {
    const steps: Step[] = items.map((item) => {
      const ownId = ownMealTypeId(item);
      if (item.kind === 'foodEntry') {
        const entry = item.entry;
        return async () => {
          await removeFoodEntry(entry.id);
          // A deleted food comes back as a copy of itself, in the same place.
          return ownId && userId
            ? async () => {
                await createFoodEntryCopy({
                  ...buildFoodEntryCopyPayload(
                    entry,
                    entry.entry_date,
                    ownId,
                    entryTime(entry.entry_time)
                  ),
                  user_id: userId,
                });
                return undefined;
              }
            : undefined;
        };
      }
      return async () => {
        // Read first: its foods are needed to bring it back.
        const meal = await getFoodEntryMealWithComponents(item.entry.id);
        await deleteFoodEntryMeal(meal.id);
        return ownId
          ? async () => {
              // Back into the diary it was deleted from.
              await createFoodEntryMeal({
                ...buildFoodEntryMealCopyPayload(meal, meal.entry_date, ownId, {
                  entryTime: entryTime(meal.entry_time),
                }),
                ...(userId ? { user_id: userId } : {}),
              });
              return undefined;
            }
          : undefined;
      };
    });
    run(
      steps,
      {
        success: t('diary.selection.deleted', '{{count}} items deleted', {
          count: steps.length,
        }),
        partial: (done) =>
          t('diary.selection.deletedPartial', 'Deleted {{done}} of {{total}}', {
            done,
            total: items.length,
          }),
      },
      onDone,
      items.length
    );
  };

  /** Multiplies each item's amount by `factor` (a logged meal's servings). */
  const scale = (items: DiaryItem[], factor: number, onDone?: () => void) => {
    const steps: Step[] = items.flatMap((item) => {
      const ownId = ownMealTypeId(item);
      if (!ownId) return [];
      if (item.kind === 'foodEntry') {
        const entry = item.entry;
        return [
          async () => {
            const payload = buildFoodEntryMovePayload(
              entry,
              entry.entry_date,
              ownId,
              entryTime(entry.entry_time)
            );
            await moveFoodEntry(entry.id, {
              ...payload,
              quantity: scalePortion(payload.quantity, factor),
              ...(payload.cooked_quantity !== undefined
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
          const meal = await getFoodEntryMealWithComponents(item.entry.id);
          await updateFoodEntryMeal(
            meal.id,
            scaleFoodEntryMealPayload(
              buildFoodEntryMealCopyPayload(meal, meal.entry_date, ownId, {
                entryTime: entryTime(meal.entry_time),
              }),
              factor
            )
          );
          return restoreMeal(meal, ownId);
        },
      ];
    });
    run(
      steps,
      {
        success: t('diary.selection.resized', '{{count}} portions changed', {
          count: steps.length,
        }),
        partial: (done) =>
          t(
            'diary.selection.resizedPartial',
            'Changed {{done}} of {{total}} portions',
            { done, total: items.length }
          ),
      },
      onDone,
      items.length
    );
  };

  return { copy, move, remove, scale, isPending: mutation.isPending };
}
