import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, BackHandler, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Toast from 'react-native-toast-message';
import { useCSSVariable } from 'uniwind';
import { suggestMealNameFromFoods } from '@workspace/shared';
import Icon, { type IconName } from './Icon';
import AdjustPortionsSheet, {
  type AdjustPortionsSheetRef,
} from './AdjustPortionsSheet';
import TimeSheet, { type TimeSheetRef } from './TimeSheet';
import { addLog } from '../services/LogService';
import { useDiaryFoodActions } from '../hooks/useDiaryFoodActions';
import { useFamilyUsers } from '../hooks/useFamilyDiary';
import { usePreferences } from '../hooks/usePreferences';
import { accountGeneration } from '../offline/accountGeneration';
import { subscribeAccountChanged } from '../offline/events';
import { isPendingEntryId } from '../offline/foodEntryHandOver';
import { canCopyFamilyDiary } from '../utils/familyDiary';
import { buildMealIngredientDraftsFromDiaryEntries } from '../utils/mealBuilderDraft';
import type { RootStackParamList } from '../types/navigation';
import type { FoodEntry } from '../types/foodEntries';
import type { MealType } from '../types/mealTypes';
import Button from './ui/Button';
import CopyMealSheet, { type CopyMealSheetRef } from './CopyMealSheet';
import { useCopySelectedFoods } from '../hooks/useCopySelectedFoods';
import type { CopyFoodEntryInput } from '../hooks/useCopyFoodEntry';
import type { CopyFoodEntriesPayload } from '../services/api/foodEntriesApi';

/** Entries still waiting to upload cannot be bulk-edited on the server. */
function isSelectableEntry(entry: FoodEntry): boolean {
  return (
    !!entry.id &&
    !isPendingEntryId(entry.id) &&
    (!entry.food_entry_meal_id || !isPendingEntryId(entry.food_entry_meal_id))
  );
}

/** What the diary rows need to pick foods and logged meals to copy. */
export interface FoodSelection {
  selectionMode: boolean;
  selectedIds?: ReadonlySet<string>;
  toggleSelect: (entry: FoodEntry) => void;
  /** Picks all of `entries` (a meal section), or drops them if all are picked. */
  toggleSelectAll: (entries: FoodEntry[]) => void;
  startSelection: () => void;
}

export interface DiaryFoodSelection extends FoodSelection {
  selectedCount: number;
  /** A logged meal is picked: Save as meal and Family need foods only. */
  hasLoggedMeal: boolean;
  /** Someone in the family can take a copy (Family is shown). */
  canCopyToFamily: boolean;
  isBusy: boolean;
  endSelection: () => void;
  toggleSelectAllDay: () => void;
  allSelected: boolean;
  openCopySheet: () => void;
  openMoveSheet: () => void;
  openTimeSheet: () => void;
  openPortionsSheet: () => void;
  saveAsMeal: () => void;
  copyToFamily: () => void;
  confirmDelete: () => void;
  /** The sheets; render them once, anywhere on the screen. */
  copySheet: React.ReactElement;
}

/**
 * The meal type a diary food was logged in: its id, else the active meal type
 * with the same name (entries from before meal-type ids carry only the name).
 */
function entryMealTypeId(
  entry: FoodEntry,
  mealTypes: MealType[]
): string | undefined {
  if (entry.meal_type_id) return entry.meal_type_id;
  const name = entry.meal_type.toLowerCase();
  return mealTypes.find((mt) => mt.name.toLowerCase() === name)?.id;
}

/**
 * Picking several diary foods (and logged meals) to copy at once. The state
 * lives with the screen, not the food list, so the screen can pin the
 * Cancel / Copy bar where it stays visible while the list scrolls.
 */
export function useDiaryFoodSelection(
  day: string,
  foodEntries: FoodEntry[],
  mealTypes: MealType[]
): DiaryFoodSelection {
  const { t } = useTranslation();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { preferences } = usePreferences();
  const generation = useSyncExternalStore(
    subscribeAccountChanged,
    accountGeneration
  );
  const scope = `${generation}/${day}`;
  // The selection belongs to the diary day and account shown, so moving to
  // another day or switching accounts ends it.
  const [selection, setSelection] = useState<{
    scope: string;
    ids: ReadonlySet<string>;
  } | null>(null);
  // Drop a selection left on another day or account, so coming back does
  // not bring it back.
  if (selection && selection.scope !== scope) setSelection(null);
  const activeSelection = selection?.scope === scope ? selection : null;
  const selectedIds = activeSelection?.ids;
  const selectableEntries = useMemo(
    () => foodEntries.filter(isSelectableEntry),
    [foodEntries]
  );
  const selectedEntries = useMemo(
    () =>
      selectedIds
        ? selectableEntries.filter((entry) => selectedIds.has(entry.id))
        : [],
    [selectableEntries, selectedIds]
  );

  const toggleSelect = useCallback(
    (entry: FoodEntry) => {
      if (!isSelectableEntry(entry)) return;
      setSelection((prev) => {
        const ids = new Set(prev?.scope === scope ? prev.ids : []);
        if (ids.has(entry.id)) ids.delete(entry.id);
        else ids.add(entry.id);
        return { scope, ids };
      });
    },
    [scope]
  );
  const toggleSelectAll = useCallback(
    (entries: FoodEntry[]) => {
      const eligible = entries.filter(isSelectableEntry);
      if (eligible.length === 0) return;
      setSelection((prev) => {
        const ids = new Set(prev?.scope === scope ? prev.ids : []);
        const allPicked = eligible.every((entry) => ids.has(entry.id));
        for (const entry of eligible) {
          if (allPicked) ids.delete(entry.id);
          else ids.add(entry.id);
        }
        return { scope, ids };
      });
    },
    [scope]
  );
  const startSelection = useCallback(
    () => setSelection({ scope, ids: new Set() }),
    [scope]
  );
  const endSelection = useCallback(() => setSelection(null), []);

  const allSelected =
    selectableEntries.length > 0 &&
    selectedEntries.length === selectableEntries.length;
  const toggleSelectAllDay = useCallback(
    () => toggleSelectAll(selectableEntries),
    [toggleSelectAll, selectableEntries]
  );
  const hasLoggedMeal = selectedEntries.some(
    (entry) => !!entry.food_entry_meal_id
  );
  const { data: familyUsers = [] } = useFamilyUsers({
    enabled: activeSelection !== null,
  });
  const canCopyToFamily = familyUsers.some((user) => canCopyFamilyDiary(user));

  // Ends the selection an action was made from, never one the user started
  // or changed while it ran.
  const endIfUnchanged = (ids: ReadonlySet<string> | undefined) => () =>
    setSelection((prev) => (prev && prev.ids === ids ? null : prev));

  const copySheetRef = useRef<CopyMealSheetRef>(null);
  const portionsSheetRef = useRef<AdjustPortionsSheetRef>(null);
  const timeSheetRef = useRef<TimeSheetRef>(null);
  const sheetMode = useRef<'copy' | 'move'>('copy');
  // The picked set a running copy was made from.
  const copiedIds = useRef<ReadonlySet<string> | null>(null);
  const { copyFoods, isPending: isCopying } = useCopySelectedFoods({
    onSuccess: () => {
      copySheetRef.current?.dismiss();
      endIfUnchanged(copiedIds.current ?? undefined)();
      copiedIds.current = null;
    },
  });
  const ownMealTypeId = (entry: FoodEntry) => entryMealTypeId(entry, mealTypes);
  const actions = useDiaryFoodActions({ ownMealTypeId });
  const isBusy = isCopying || actions.isPending;

  useEffect(() => {
    const copySheet = copySheetRef.current;
    const portionsSheet = portionsSheetRef.current;
    const timeSheet = timeSheetRef.current;
    return () => {
      copySheet?.dismiss();
      portionsSheet?.dismiss();
      timeSheet?.dismiss();
    };
  }, [scope]);

  useEffect(() => {
    if (!activeSelection) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isBusy) endSelection();
      return true;
    });
    return () => listener.remove();
  }, [activeSelection, endSelection, isBusy]);

  const openSheet = (mode: 'copy' | 'move') => {
    const [first] = selectedEntries;
    void addLog(
      `[CopySheetDiag] openSheet mode=${mode} picked=${selectedEntries.length} ref=${!!copySheetRef.current}`,
      'ERROR'
    );
    if (!first) return;
    sheetMode.current = mode;
    const single = selectedEntries.length === 1;
    copySheetRef.current?.present(
      day,
      single ? (ownMealTypeId(first) ?? null) : null,
      single ? first.meal_type : '',
      single
        ? {
            foodName: first.food_name ?? '',
            originalTime: first.entry_time ?? null,
            mode,
          }
        : { count: selectedEntries.length, mode }
    );
  };

  const openTimeSheet = () => {
    if (selectedEntries.length === 0) return;
    timeSheetRef.current?.present();
  };

  const handleSheet = (
    payloads: CopyFoodEntriesPayload[],
    {
      targetMealTypeId,
      time,
    }: { targetMealTypeId: string | null; time: string | null }
  ) => {
    if (sheetMode.current === 'move') {
      const [payload] = payloads;
      if (!payload) return;
      actions.move(
        selectedEntries,
        {
          date: payload.targetDate,
          // No picked meal means each row keeps the meal it came from.
          mealTypeIdFor: (entry) => targetMealTypeId ?? ownMealTypeId(entry),
          time,
        },
        () => {
          copySheetRef.current?.dismiss();
          endIfUnchanged(selectedIds)();
        }
      );
      return;
    }
    const inputs: CopyFoodEntryInput[] = [];
    let skipped = 0;
    for (const { targetDate } of payloads) {
      for (const entry of selectedEntries) {
        const mealTypeId = targetMealTypeId ?? ownMealTypeId(entry);
        if (!mealTypeId) {
          skipped += 1;
          continue;
        }
        inputs.push({
          entry,
          targetDate,
          targetMealTypeId: mealTypeId,
          ...(time ? { entryTime: time } : {}),
        });
      }
    }
    copiedIds.current = selectedIds ?? null;
    copyFoods(inputs, skipped);
  };

  const saveAsMeal = () => {
    if (hasLoggedMeal || selectedEntries.length === 0) return;
    const { drafts, skipped } =
      buildMealIngredientDraftsFromDiaryEntries(selectedEntries);
    if (drafts.length === 0) {
      Toast.show({
        type: 'error',
        text1: t('diarySelection.mealNoFoods', {
          defaultValue: 'These foods are no longer in your library',
        }),
      });
      return;
    }
    if (skipped > 0) {
      Toast.show({
        type: 'info',
        text1: t('diarySelection.mealSkipped', {
          count: skipped,
          defaultValue: '{{count}} foods left out',
          defaultValue_one: '{{count}} food left out',
          defaultValue_other: '{{count}} foods left out',
        }),
        text2: t('diarySelection.mealSkippedHint', {
          defaultValue: 'They are no longer in your food library.',
        }),
      });
    }
    navigation.navigate('MealAdd', {
      mode: 'create',
      initialIngredients: drafts,
      // Named after the foods that made it in, not the ones left out.
      initialName: suggestMealNameFromFoods(
        drafts.map((draft) => draft.food_name)
      ),
    });
    endIfUnchanged(selectedIds)();
  };

  const copyToFamily = () => {
    if (hasLoggedMeal || selectedEntries.length === 0) return;
    const mealIds = new Set(selectedEntries.map(ownMealTypeId));
    const [first] = selectedEntries;
    const oneMeal = mealIds.size === 1;
    navigation.navigate('FamilyMembers', {
      copySource: {
        sourceDate: day,
        mealTypeId: oneMeal ? (ownMealTypeId(first) ?? null) : null,
        mealTypeName: oneMeal ? first.meal_type : '',
        entryIds: selectedEntries.map((entry) => entry.id),
      },
    });
    endIfUnchanged(selectedIds)();
  };

  const confirmDelete = () => {
    if (selectedEntries.length === 0) return;
    const picked = selectedEntries;
    const ids = selectedIds;
    Alert.alert(
      t('diarySelection.deleteTitle', {
        count: picked.length,
        defaultValue: 'Delete {{count}} items?',
        defaultValue_one: 'Delete {{count}} item?',
        defaultValue_other: 'Delete {{count}} items?',
      }),
      t('diarySelection.deleteMessage', {
        defaultValue: 'You can undo this from the message that follows.',
      }),
      [
        {
          text: t('common.cancel', { defaultValue: 'Cancel' }),
          style: 'cancel',
        },
        {
          text: t('common.delete', { defaultValue: 'Delete' }),
          style: 'destructive',
          onPress: () => actions.remove(picked, endIfUnchanged(ids)),
        },
      ]
    );
  };

  return {
    selectionMode: activeSelection !== null,
    selectedIds,
    toggleSelect,
    toggleSelectAll,
    startSelection,
    selectedCount: selectedEntries.length,
    hasLoggedMeal,
    canCopyToFamily,
    isBusy,
    endSelection,
    toggleSelectAllDay,
    allSelected,
    openCopySheet: () => openSheet('copy'),
    openMoveSheet: () => openSheet('move'),
    openTimeSheet,
    openPortionsSheet: () =>
      portionsSheetRef.current?.present(selectedEntries.length),
    saveAsMeal,
    copyToFamily,
    confirmDelete,
    copySheet: (
      <>
        <CopyMealSheet
          ref={copySheetRef}
          isPending={isBusy}
          onCopy={handleSheet}
        />
        <AdjustPortionsSheet
          ref={portionsSheetRef}
          isPending={actions.isPending}
          onApply={(factor) =>
            actions.scale(selectedEntries, factor, endIfUnchanged(selectedIds))
          }
        />
        <TimeSheet
          ref={timeSheetRef}
          value=""
          timeFormat={preferences?.time_format}
          commitOn="done"
          onSelectTime={(time) =>
            actions.setTime(
              selectedEntries,
              time || null,
              endIfUnchanged(selectedIds)
            )
          }
        />
      </>
    ),
  };
}

type SelectionAction = {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
};

/**
 * The select-mode toolbar for the screen to pin in view: Cancel, the picked
 * count and Select all, then one button per action on the picked rows.
 */
export const FoodSelectionBar: React.FC<{
  selection: DiaryFoodSelection;
}> = ({ selection }) => {
  const { t } = useTranslation();
  const [textPrimary, textMuted, danger] = useCSSVariable([
    '--color-text-primary',
    '--color-text-muted',
    '--color-icon-danger',
  ]) as [string, string, string];
  if (!selection.selectionMode) return null;
  const none = selection.selectedCount === 0 || selection.isBusy;
  const foodsOnly = none || selection.hasLoggedMeal;
  const actions: SelectionAction[] = [
    {
      key: 'copy',
      icon: 'copy',
      label: t('foodSummary.copySelected', { defaultValue: 'Copy' }),
      onPress: selection.openCopySheet,
      disabled: none,
    },
    {
      key: 'move',
      icon: 'move',
      label: t('diarySelection.move', { defaultValue: 'Move' }),
      onPress: selection.openMoveSheet,
      disabled: none,
    },
    {
      key: 'time',
      icon: 'clock',
      label: t('diarySelection.setTime', { defaultValue: 'Time' }),
      onPress: selection.openTimeSheet,
      disabled: none,
    },
    {
      key: 'portions',
      icon: 'scale',
      label: t('diarySelection.portions', { defaultValue: 'Portions' }),
      onPress: selection.openPortionsSheet,
      disabled: none,
    },
    {
      key: 'meal',
      icon: 'meal',
      label: t('diarySelection.saveAsMeal', { defaultValue: 'Save as meal' }),
      onPress: selection.saveAsMeal,
      disabled: foodsOnly,
    },
    ...(selection.canCopyToFamily
      ? [
          {
            key: 'family',
            icon: 'people' as const,
            label: t('diarySelection.family', { defaultValue: 'Family' }),
            onPress: selection.copyToFamily,
            disabled: foodsOnly,
          },
        ]
      : []),
    {
      key: 'delete',
      icon: 'trash',
      label: t('common.delete', { defaultValue: 'Delete' }),
      onPress: selection.confirmDelete,
      disabled: none,
      destructive: true,
    },
  ];
  return (
    <View className="bg-raised p-1 rounded-lg border border-border-subtle shadow-md">
      <View className="flex-row items-center gap-2">
        <Button
          variant="ghost"
          onPress={selection.endSelection}
          className="py-2 px-3"
          accessibilityLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        >
          {t('common.cancel', { defaultValue: 'Cancel' })}
        </Button>
        <Text className="flex-1 text-center text-sm text-text-secondary">
          {selection.selectedCount === 0
            ? t('diarySelection.tapToSelect', {
                defaultValue: 'Tap foods to select',
              })
            : t('foodSummary.selectedCount', {
                count: selection.selectedCount,
                defaultValue: '{{count}} selected',
                defaultValue_one: '{{count}} selected',
                defaultValue_other: '{{count}} selected',
              })}
        </Text>
        <Button
          variant="ghost"
          onPress={selection.toggleSelectAllDay}
          className="py-2 px-3"
        >
          {selection.allSelected
            ? t('diarySelection.clear', { defaultValue: 'Clear' })
            : t('diarySelection.selectAll', { defaultValue: 'Select all' })}
        </Button>
      </View>
      <View className="flex-row border-t border-border-subtle pt-1">
        {actions.map((action) => {
          const color = action.disabled
            ? textMuted
            : action.destructive
              ? danger
              : textPrimary;
          return (
            <TouchableOpacity
              key={action.key}
              testID={`diary-selection-${action.key}`}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityState={{ disabled: action.disabled }}
              disabled={action.disabled}
              onPress={action.onPress}
              activeOpacity={0.7}
              className="flex-1 items-center py-1.5"
              style={{ opacity: action.disabled ? 0.5 : 1 }}
            >
              <Icon name={action.icon} size={20} color={color} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                className="mt-0.5 text-[11px]"
                style={{ color }}
              >
                {action.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {selection.hasLoggedMeal && selection.selectedCount > 0 && (
        <Text className="px-2 pb-1 text-center text-[11px] text-text-muted">
          {selection.canCopyToFamily
            ? t('diarySelection.foodsOnlyNote', {
                defaultValue:
                  'Save as meal and Family work with foods, not logged meals.',
              })
            : t('diarySelection.saveOnlyNote', {
                defaultValue:
                  'Save as meal works with foods, not logged meals.',
              })}
        </Text>
      )}
    </View>
  );
};
