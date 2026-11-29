import { useCallback, useMemo, useState } from 'react';
import type { FoodEntry } from '@/types/food';
import type { FoodEntryMeal } from '@/types/meal';
import type { DiaryItem } from './useDiaryItemActions';

export type DiaryItemKind = DiaryItem['kind'];

const keyOf = (kind: DiaryItemKind, id: string) => `${kind}:${id}`;

/** Picking several diary rows (foods and logged meals) of one day at once. */
export interface DiarySelection {
  selecting: boolean;
  isSelected: (kind: DiaryItemKind, id: string) => boolean;
  toggle: (kind: DiaryItemKind, id: string) => void;
  /** Picks all of `items`, or drops them if all are picked (a meal card). */
  toggleGroup: (items: { kind: DiaryItemKind; id: string }[]) => void;
  toggleAll: () => void;
  allSelected: boolean;
  start: () => void;
  end: () => void;
  /** The picked rows, in diary order. */
  items: DiaryItem[];
  /**
   * Ends select mode, but only if the picks are still the ones `items` was
   * read from, so an action finishing late never clears newer picks.
   */
  endFor: (items: DiaryItem[]) => void;
}

/**
 * Select mode for the Diary. The picks belong to the day shown, so moving to
 * another day ends it, and coming back does not bring old picks back.
 */
export function useDiarySelection(
  date: string,
  foodEntries: FoodEntry[],
  foodEntryMeals: FoodEntryMeal[]
): DiarySelection {
  const [selection, setSelection] = useState<{
    date: string;
    keys: ReadonlySet<string>;
  } | null>(null);
  // Moving to another day drops the picks, so they never come back.
  if (selection && selection.date !== date) setSelection(null);
  const keys = selection?.date === date ? selection.keys : undefined;

  const allItems = useMemo<DiaryItem[]>(
    () => [
      ...foodEntryMeals.map((entry) => ({
        kind: 'foodEntryMeal' as const,
        entry,
      })),
      ...foodEntries.map((entry) => ({ kind: 'foodEntry' as const, entry })),
    ],
    [foodEntries, foodEntryMeals]
  );
  const items = useMemo(
    () =>
      keys
        ? allItems.filter((item) => keys.has(keyOf(item.kind, item.entry.id)))
        : [],
    [allItems, keys]
  );

  const update = useCallback(
    (change: (next: Set<string>) => void) =>
      setSelection((prev) => {
        const next = new Set(prev?.date === date ? prev.keys : []);
        change(next);
        return { date, keys: next };
      }),
    [date]
  );

  const toggleGroup = useCallback(
    (group: { kind: DiaryItemKind; id: string }[]) =>
      update((next) => {
        const groupKeys = group.map(({ kind, id }) => keyOf(kind, id));
        const allPicked = groupKeys.every((key) => next.has(key));
        for (const key of groupKeys) {
          if (allPicked) next.delete(key);
          else next.add(key);
        }
      }),
    [update]
  );

  const end = useCallback(() => setSelection(null), []);

  const allSelected = allItems.length > 0 && items.length === allItems.length;

  return {
    selecting: keys !== undefined,
    isSelected: (kind, id) => keys?.has(keyOf(kind, id)) ?? false,
    toggle: (kind, id) =>
      update((next) => {
        const key = keyOf(kind, id);
        if (next.has(key)) next.delete(key);
        else next.add(key);
      }),
    toggleGroup,
    toggleAll: () =>
      setSelection({
        date,
        keys: new Set(
          allSelected
            ? []
            : allItems.map((item) => keyOf(item.kind, item.entry.id))
        ),
      }),
    allSelected,
    start: () => setSelection({ date, keys: new Set() }),
    end,
    items,
    endFor: (picked) => {
      const pickedKeys = picked.map((item) => keyOf(item.kind, item.entry.id));
      setSelection((prev) =>
        prev &&
        prev.keys.size === pickedKeys.length &&
        pickedKeys.every((key) => prev.keys.has(key))
          ? null
          : prev
      );
    },
  };
}
