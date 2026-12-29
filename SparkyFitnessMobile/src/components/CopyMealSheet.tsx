import React from 'react';
import CopyTimeToggle from './CopyTimeToggle';
import { addLog } from '../services/LogService';

// TEMPORARY diagnostics for multi-select Copy/Move not opening (#97 follow-up).
class CopySheetDiagBoundary extends React.Component<
  { children: React.ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: String((error as Error)?.stack ?? error) };
  }
  componentDidCatch(error: unknown) {
    void addLog(
      `[CopySheetDiag] render error: ${String((error as Error)?.stack ?? error)}`,
      'ERROR'
    );
  }
  render() {
    if (this.state.error) {
      const { Text } = require('react-native');
      return (
        <Text style={{ color: 'red', padding: 16 }}>{this.state.error}</Text>
      );
    }
    return this.props.children;
  }
}
import { useCopyTime } from '../hooks/useCopyTime';
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BottomSheetModal, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useCSSVariable } from 'uniwind';
import DateTimePicker, { type DateType } from 'react-native-ui-datepicker';
import Button from './ui/Button';
import {
  sheetContainer,
  SheetTapGuard,
  useSheetBackdrop,
  useSheetEdgeInsets,
  useSheetMaxContentHeight,
} from './ui/sheetChrome';
import Icon from './Icon';
import MealTypeChips from './MealTypeChips';
import { useMealTypes } from '../hooks/useMealTypes';
import {
  entryMealTypeId,
  getHistoricalMealTypeLabel,
  getMealTypeLabels,
} from '../utils/mealNutrition';
import { formatDateLabel, getDeviceTimezone } from '../utils/dateUtils';
import { useCalendarPresentation } from '../utils/calendarLocalization';
import {
  MEAL_COPY_MAX_DAYS as MAX_COPY_DAYS,
  addDays,
  clockInZone,
  dayToPickerDate,
  localDateToDay,
} from '@workspace/shared';
import TimeSheet, { type TimeSheetRef } from './TimeSheet';
import { usePreferences } from '../hooks/usePreferences';
import { formatTimeLabel } from '../utils/entryTimeDisplay';
import type { CopyFoodEntriesPayload } from '../services/api/foodEntriesApi';

const QUICK_TARGETS = ['now', 'today', 'tomorrow'] as const;

/**
 * A day picked in the calendar as a local YYYY-MM-DD day string. The picker
 * hands back a dayjs object, a Date or a string; going through a Date and
 * the shared helper avoids a timezone day shift.
 */
function pickerDateToDay(date: DateType): string | null {
  if (!date) return null;
  let jsDate: Date;
  if (date instanceof Date) {
    jsDate = date;
  } else if (typeof date === 'object' && 'toDate' in date) {
    jsDate = date.toDate();
  } else if (typeof date === 'string') {
    jsDate = dayToPickerDate(date);
  } else {
    jsDate = new Date(date);
  }
  return localDateToDay(jsDate);
}
export type QuickTarget = (typeof QUICK_TARGETS)[number];

/**
 * Copying foods instead of a whole meal: one food, titled by its name, or
 * several picked foods (`count` > 1), which can keep each food's own meal.
 */
export interface CopyFoodsOptions {
  foodName?: string;
  count?: number;
  /** The single food's own time ('HH:MM'), shown as the time it keeps. */
  originalTime?: string | null;
  /** 'move' moves the foods instead of logging them again (one day only). */
  mode?: 'copy' | 'move';
}

/** The meal chip that keeps each picked food in the meal it came from. */
const KEEP_MEAL = '__keep_meal__';

export interface CopyMealSheetRef {
  present: (
    sourceDate: string,
    sourceMealTypeId: string | null,
    sourceMealTypeName: string,
    foods?: CopyFoodsOptions
  ) => void;
  dismiss: () => void;
}

interface CopyMealSheetProps {
  isPending?: boolean;
  /**
   * One payload per target day: a whole meal or several foods can be copied
   * to several days at once, a single food to one. `targetMealTypeId` is the
   * picked meal type's id, for food copies, or null when several foods keep
   * their own meals; `quickTarget` is the quick choice behind the date, if one
   * was used; `time` is the 'HH:MM' picked for food copies, or null to keep
   * each food's own time.
   */
  onCopy: (
    payloads: CopyFoodEntriesPayload[],
    target: {
      targetMealTypeId: string | null;
      quickTarget: QuickTarget | null;
      time: string | null;
    }
  ) => void;
}

const CopyMealSheet = forwardRef<CopyMealSheetRef, CopyMealSheetProps>(
  ({ isPending = false, onCopy }, ref) => {
    const { t, i18n: translationI18n } = useTranslation();
    const dateLocale = translationI18n.language.startsWith('pl')
      ? 'pl-PL'
      : 'en-US';
    const { presentation } = useCalendarPresentation();
    const bottomSheetRef = useRef<BottomSheetModal>(null);
    const { sheetStyle } = useSheetEdgeInsets();
    const maxSheetHeight = useSheetMaxContentHeight();

    const [surfaceBg, textMuted, accentPrimary, textPrimary, textSecondary] =
      useCSSVariable([
        '--color-surface',
        '--color-text-muted',
        '--color-accent-primary',
        '--color-text-primary',
        '--color-text-secondary',
      ]) as [string, string, string, string, string];

    const [source, setSource] = useState<{
      date: string;
      mealTypeId: string | null;
      mealTypeName: string;
      foods?: CopyFoodsOptions;
    } | null>(null);
    // A whole meal or multi-food selection can go to several days; a single
    // food or a move goes to one.
    const [targetDates, setTargetDates] = useState<string[]>([]);
    const copyTime = useCopyTime('date');
    const shortcut = useCopyTime('yesterday');
    const [targetMealTypeId, setTargetMealTypeId] = useState<string | null>(
      null
    );

    const {
      mealTypes,
      allMealTypes = mealTypes,
      defaultMealTypeId,
    } = useMealTypes();
    // The quick target the person tapped. It is about when to copy, so picking
    // another meal keeps it; picking a calendar day by hand clears it.
    const [quickTarget, setQuickTarget] = useState<QuickTarget | null>(null);
    // The time picked for food copies; null keeps each food's own time.
    const [customTime, setCustomTime] = useState<string | null>(null);
    const timeSheetRef = useRef<TimeSheetRef>(null);
    const [pickerStart, setPickerStart] = useState('12:00');
    const { preferences } = usePreferences();

    useImperativeHandle(ref, () => ({
      present: (
        sourceDate: string,
        sourceMealTypeId: string | null,
        sourceMealTypeName: string,
        foods?: CopyFoodsOptions
      ) => {
        void addLog(
          `[CopySheetDiag] present date=${sourceDate} mealId=${sourceMealTypeId} name=${sourceMealTypeName} foods=${JSON.stringify(foods)} sheetRef=${!!bottomSheetRef.current}`,
          'ERROR'
        );
        setSource({
          date: sourceDate,
          foods,
          mealTypeId: sourceMealTypeId,
          mealTypeName: sourceMealTypeName,
        });
        // Default to the same slot the user is viewing; they pick new days or a
        // new meal before copying.
        setTargetDates([sourceDate]);
        setTargetMealTypeId(
          (foods?.count ?? 1) > 1 ? KEEP_MEAL : sourceMealTypeId
        );
        setQuickTarget(null);
        setCustomTime(null);
        bottomSheetRef.current?.present();
      },
      dismiss: () => bottomSheetRef.current?.dismiss(),
    }));

    const renderBackdrop = useSheetBackdrop();

    const handleDateChange = useCallback(({ date }: { date: DateType }) => {
      const day = pickerDateToDay(date);
      if (!day) return;
      setTargetDates([day]);
      setQuickTarget(null);
    }, []);

    const handleDatesChange = useCallback(
      ({ dates }: { dates: DateType[] }) => {
        const days = dates
          .map(pickerDateToDay)
          .filter((day): day is string => day !== null);
        const uniqueSorted = [...new Set(days)].sort();
        setTargetDates(
          source?.foods ? uniqueSorted : uniqueSorted.slice(0, MAX_COPY_DAYS)
        );
        setQuickTarget(null);
      },
      [source?.foods]
    );

    const sourceId =
      source && !source.foods
        ? entryMealTypeId(
            {
              meal_type: source.mealTypeName,
              meal_type_id: source.mealTypeId ?? undefined,
            },
            allMealTypes
          )
        : null;

    const applyQuickTarget = useCallback(
      (target: QuickTarget) => {
        const today = localDateToDay(new Date());
        setTargetDates([target === 'tomorrow' ? addDays(today, 1) : today]);
        // "Now" also picks the meal for the current time of day; Today and
        // Tomorrow keep the meal already chosen.
        if (target === 'now' && defaultMealTypeId) {
          setTargetMealTypeId(defaultMealTypeId);
        }
        // "Now" also sets the time to now; it can still be changed below.
        // Leaving "Now" for Today or Tomorrow drops the time it set.
        if (target === 'now') setCustomTime(clockInZone(getDeviceTimezone()));
        else if (quickTarget === 'now') setCustomTime(null);
        setQuickTarget(target);
      },
      [defaultMealTypeId, quickTarget]
    );

    const quickTargetLabel = useCallback(
      (target: QuickTarget) => {
        switch (target) {
          case 'now':
            return t('copyMeal.quick.now', { defaultValue: 'Now' });
          case 'today':
            return t('copyMeal.quick.today', { defaultValue: 'Today' });
          case 'tomorrow':
            return t('copyMeal.quick.tomorrow', { defaultValue: 'Tomorrow' });
        }
      },
      [t]
    );

    const dateValues = useMemo(
      () => targetDates.map((day) => dayToPickerDate(day)),
      [targetDates]
    );

    // Copying a whole meal onto itself does nothing useful, so the source slot
    // is left out even when its day is still selected. Foods can be logged
    // again in the same meal.
    const copyTargetDates = useMemo(
      () =>
        source
          ? targetDates.filter(
              (day) =>
                source.foods ||
                !(
                  day === source.date &&
                  (sourceId ?? source.mealTypeId) === targetMealTypeId
                )
            )
          : [],
      [source, sourceId, targetDates, targetMealTypeId]
    );

    const labels = getMealTypeLabels(mealTypes, t);
    const sourceTitle = source
      ? (sourceId && labels.get(sourceId)) ||
        getHistoricalMealTypeLabel(source.mealTypeName, t)
      : '';

    const isMultiFood = (source?.foods?.count ?? 1) > 1;
    const isMove = source?.foods?.mode === 'move';
    // A move goes to one day; so does a single food.
    const isSingleDay = (!!source?.foods && !isMultiFood) || isMove;
    const needsCopyTimeChoice = !source?.foods && copyTargetDates.length <= 1;
    const waitingForChoice = needsCopyTimeChoice && !copyTime.visible;

    const keepMeal = targetMealTypeId === KEEP_MEAL && isMultiFood;
    // A hidden meal can still be the source. Check the destination against
    // the visible choices on each render in case the list changes while open.
    const targetType = mealTypes.find((mt) => mt.id === targetMealTypeId);
    const actionDisabled =
      isPending ||
      waitingForChoice ||
      !source ||
      copyTargetDates.length === 0 ||
      (!targetType && !keepMeal) ||
      (!source.foods && !sourceId);

    const handleCopy = useCallback(() => {
      if (actionDisabled || !source) return;

      if (source.foods) {
        // Foods are copied by target meal-type id (in `target.targetMealTypeId`),
        // so duplicate names do not matter for them.
        const payloads = copyTargetDates.map((targetDate) => ({
          sourceDate: source.date,
          sourceMealType: source.mealTypeName,
          targetDate,
          targetMealType: targetType?.name ?? source.mealTypeName,
        }));
        onCopy(payloads, {
          targetMealTypeId: targetType?.id ?? null,
          quickTarget,
          time: customTime,
        });
        return;
      }

      if (!sourceId || !targetType) return;

      // Whole-meal copies pass canonical meal-type IDs to the atomic copy
      // backend (/api/v2/meal-copies, with legacy fallback).
      const useCurrentTime = copyTargetDates.length === 1 && copyTime.enabled;
      const payloads = copyTargetDates.map((targetDate) => ({
        sourceDate: source.date,
        sourceMealType: sourceId,
        targetDate,
        targetMealType: targetType.id,
        ...(useCurrentTime && { useCurrentTime: true }),
      }));
      onCopy(payloads, {
        targetMealTypeId: targetType.id,
        quickTarget,
        time: null,
      });
    }, [
      actionDisabled,
      source,
      sourceId,
      copyTargetDates,
      targetType,
      copyTime.enabled,
      onCopy,
      quickTarget,
      customTime,
    ]);

    const keepTimeLabel = isMultiFood
      ? t('copyMeal.keepTimes', { defaultValue: 'Keep their times' })
      : source?.foods?.originalTime
        ? t('copyMeal.keepTime', {
            defaultValue: 'Keep {{time}}',
            time: formatTimeLabel(
              source.foods.originalTime,
              preferences?.time_format
            ),
          })
        : t('copyMeal.noTime', { defaultValue: 'No time' });
    const customTimeLabel = customTime
      ? t('copyMeal.atTime', {
          defaultValue: 'At {{time}}',
          time: formatTimeLabel(customTime, preferences?.time_format),
        })
      : t('copyMeal.setTime', { defaultValue: 'Set a time' });

    const copyLabel = isMove
      ? t('copyMeal.move', { defaultValue: 'Move' })
      : copyTargetDates.length > 1
        ? t('copyMeal.copyToDays', {
            count: copyTargetDates.length,
            defaultValue: 'Copy to {{count}} days',
            defaultValue_one: 'Copy to {{count}} day',
            defaultValue_other: 'Copy to {{count}} days',
          })
        : t('copyMeal.copy', { defaultValue: 'Copy' });

    return (
      <>
        <BottomSheetModal
          ref={bottomSheetRef}
          style={sheetStyle}
          enableDynamicSizing
          maxDynamicContentSize={maxSheetHeight}
          onChange={(i: number) =>
            void addLog(`[CopySheetDiag] onChange ${i}`, 'ERROR')
          }
          onAnimate={(a: number, b: number) =>
            void addLog(`[CopySheetDiag] onAnimate ${a}->${b}`, 'ERROR')
          }
          onDismiss={() => void addLog('[CopySheetDiag] onDismiss', 'ERROR')}
          enableContentPanningGesture={Platform.OS !== 'android'}
          backdropComponent={renderBackdrop}
          containerComponent={sheetContainer}
          backgroundStyle={{ backgroundColor: surfaceBg }}
          handleIndicatorStyle={{ backgroundColor: textMuted }}
        >
          <BottomSheetScrollView
            contentContainerClassName="pb-safe-or-8"
            onContentSizeChange={(w: number, h: number) =>
              void addLog(
                `[CopySheetDiag] content ${w}x${h} max=${maxSheetHeight}`,
                'ERROR'
              )
            }
          >
            <CopySheetDiagBoundary>
              {source && (
                <SheetTapGuard>
                  <View className="px-5">
                    <View className="items-center mb-4">
                      <Text className="text-text-primary text-lg font-semibold text-center">
                        {isMove
                          ? isMultiFood
                            ? t('copyMeal.moveFoodsTitle', {
                                count: source.foods?.count,
                                defaultValue: 'Move {{count}} items',
                                defaultValue_one: 'Move {{count}} item',
                                defaultValue_other: 'Move {{count}} items',
                              })
                            : t('copyMeal.moveFoodTitle', {
                                defaultValue: 'Move {{food}}',
                                food: source.foods?.foodName,
                              })
                          : isMultiFood
                            ? t('copyMeal.foodsTitle', {
                                count: source.foods?.count,
                                defaultValue: 'Copy {{count}} foods',
                                defaultValue_one: 'Copy {{count}} food',
                                defaultValue_other: 'Copy {{count}} foods',
                              })
                            : source.foods
                              ? t('copyMeal.foodTitle', {
                                  defaultValue: 'Copy food: {{food}}',
                                  food: source.foods.foodName,
                                })
                              : t('copyMeal.title', {
                                  defaultValue: 'Copy meal: {{meal}}',
                                  meal: sourceTitle,
                                })}
                      </Text>
                      <Text className="text-text-secondary text-sm mt-1 text-center">
                        {t('copyMeal.sourceDate', {
                          defaultValue: 'Source date: {{date}}',
                          date: formatDateLabel(source.date, t, dateLocale),
                        })}
                      </Text>
                    </View>

                    {/* Quick targets */}
                    <Text className="text-xs font-semibold uppercase text-text-muted mb-2">
                      {isMove
                        ? t('copyMeal.moveTo', { defaultValue: 'Move to' })
                        : t('copyMeal.copyTo', { defaultValue: 'Copy to' })}
                    </Text>
                    <View className="flex-row flex-wrap gap-2 mb-4">
                      {/* Now logs a food at the current time. Whole-meal copies
                      use CopyTimeToggle below, so they get Today and Tomorrow. */}
                      {QUICK_TARGETS.filter(
                        (target) => source.foods || target !== 'now'
                      ).map((target) => {
                        const isSelected = quickTarget === target;
                        const label = quickTargetLabel(target);
                        return (
                          <TouchableOpacity
                            key={target}
                            accessibilityRole="button"
                            accessibilityLabel={label}
                            accessibilityState={{ selected: isSelected }}
                            onPress={() => applyQuickTarget(target)}
                            activeOpacity={0.7}
                            testID={`copy-meal-quick-${target}`}
                            className={`px-4 py-2 rounded-full border ${
                              isSelected
                                ? 'bg-accent-primary border-accent-primary'
                                : 'bg-raised border-border-subtle'
                            }`}
                          >
                            <Text
                              className={`text-sm ${
                                isSelected
                                  ? 'text-white font-semibold'
                                  : 'text-text-primary'
                              }`}
                            >
                              {label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {/* Target date */}
                    <Text className="text-xs font-semibold uppercase text-text-muted mb-1">
                      {t('copyMeal.targetDate', {
                        defaultValue: 'Target date',
                      })}
                    </Text>
                    {!isSingleDay && (
                      <Text className="text-text-secondary text-sm mb-1">
                        {t('copyMeal.multipleDaysHint', {
                          defaultValue:
                            'Tap more days to copy to each of them.',
                        })}
                      </Text>
                    )}
                    <DateTimePicker
                      {...(isSingleDay
                        ? {
                            mode: 'single' as const,
                            date: dateValues[0] ?? new Date(),
                            onChange: handleDateChange,
                          }
                        : {
                            mode: 'multiple' as const,
                            dates: dateValues,
                            onChange: handleDatesChange,
                          })}
                      locale={presentation.locale}
                      firstDayOfWeek={presentation.firstDayOfWeek}
                      components={{
                        IconPrev: (
                          <Icon
                            name="chevron-back"
                            size={18}
                            color={textPrimary}
                          />
                        ),
                        IconNext: (
                          <Icon
                            name="chevron-forward"
                            size={18}
                            color={textPrimary}
                          />
                        ),
                      }}
                      styles={{
                        selected: { backgroundColor: accentPrimary },
                        selected_label: { color: '#FFFFFF' },
                        today: { borderColor: accentPrimary, borderWidth: 1 },
                        day_label: { color: textPrimary },
                        weekday_label: { color: textSecondary },
                        month_selector_label: {
                          color: textPrimary,
                          fontWeight: '600',
                        },
                        year_selector_label: {
                          color: textPrimary,
                          fontWeight: '600',
                        },
                        disabled_label: { color: textMuted },
                        month_label: { color: textPrimary },
                        year_label: { color: textPrimary },
                        selected_month: { backgroundColor: accentPrimary },
                        selected_month_label: { color: '#FFFFFF' },
                        selected_year: { backgroundColor: accentPrimary },
                        selected_year_label: { color: '#FFFFFF' },
                      }}
                    />

                    {/* Target meal type */}
                    <Text className="text-xs font-semibold uppercase text-text-muted mt-4 mb-2">
                      {targetType || keepMeal
                        ? t('copyMeal.targetMeal', {
                            defaultValue: 'Target meal',
                          })
                        : t('copyMeal.chooseTargetMeal', {
                            defaultValue: 'Choose a target meal',
                          })}
                    </Text>
                    <MealTypeChips
                      className="flex-row flex-wrap gap-2 mb-6"
                      options={(isMultiFood
                        ? [
                            {
                              id: KEEP_MEAL,
                              label: t('copyMeal.keepMeal', {
                                defaultValue: 'Same meal',
                              }),
                            },
                          ]
                        : []
                      ).concat(
                        mealTypes.map((mt) => ({
                          id: mt.id,
                          label: labels.get(mt.id) ?? mt.name,
                        }))
                      )}
                      selectedId={targetMealTypeId}
                      onSelect={setTargetMealTypeId}
                    />

                    {/* Target time: foods get keep / custom time picker; single-day
                    whole-meal copies get the server's CopyTimeToggle. */}
                    {source.foods ? (
                      <>
                        <Text className="text-xs font-semibold uppercase text-text-muted mb-2">
                          {t('copyMeal.targetTime', { defaultValue: 'Time' })}
                        </Text>
                        <MealTypeChips
                          className="flex-row flex-wrap gap-2 mb-6"
                          options={[
                            { id: 'keep', label: keepTimeLabel },
                            { id: 'custom', label: customTimeLabel },
                          ]}
                          selectedId={customTime ? 'custom' : 'keep'}
                          onSelect={(id) => {
                            if (id === 'keep') setCustomTime(null);
                            else {
                              // The clock is read when the picker opens, not at
                              // render, so it starts at the time it is now.
                              setPickerStart(
                                customTime ??
                                  source?.foods?.originalTime?.slice(0, 5) ??
                                  clockInZone(getDeviceTimezone())
                              );
                              timeSheetRef.current?.present();
                            }
                          }}
                        />
                      </>
                    ) : needsCopyTimeChoice ? (
                      <CopyTimeToggle {...copyTime} shortcut={shortcut} />
                    ) : null}

                    <Button
                      variant="primary"
                      onPress={handleCopy}
                      accessibilityLabel={copyLabel}
                      disabled={actionDisabled}
                    >
                      {isPending
                        ? isMove
                          ? t('copyMeal.moving', { defaultValue: 'Moving...' })
                          : t('copyMeal.copying', {
                              defaultValue: 'Copying...',
                            })
                        : copyLabel}
                    </Button>
                  </View>
                </SheetTapGuard>
              )}
            </CopySheetDiagBoundary>
          </BottomSheetScrollView>
        </BottomSheetModal>
        {/* A sibling, not a child: a sheet presented from inside another
          sheet's tree replaces it. */}
        <TimeSheet
          ref={timeSheetRef}
          value={pickerStart}
          onSelectTime={setCustomTime}
          timeFormat={preferences?.time_format}
          commitOn="done"
        />
      </>
    );
  }
);

CopyMealSheet.displayName = 'CopyMealSheet';

export default CopyMealSheet;
