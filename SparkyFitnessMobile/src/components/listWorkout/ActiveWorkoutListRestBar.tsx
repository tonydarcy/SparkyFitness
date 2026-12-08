import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCSSVariable } from 'uniwind';

import Icon from '../Icon';
import LiquidGlassSurface, {
  createLiquidGlassPillStyle,
} from '../LiquidGlassSurface';
import { useClockTick } from '../../hooks/useClockTick';
import { useRestCountdown } from '../../hooks/useRestCountdown';
import { useNativeIOSTabsActive } from '../../services/nativeTabBarPreference';
import { formatRestCountdown } from '../../utils/workoutSession';

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/**
 * Scroll clearance the list log needs above the floating glass variant so the
 * last card and footer buttons can scroll out from under the pill.
 */
export const LIST_REST_BAR_GLASS_CLEARANCE = 128;

const GLASS_BORDER_RADIUS = 28;

interface ActiveWorkoutListRestBarProps {
  /** What's up next, e.g. "Incline DB Press · Set 3". */
  label: string;
  /** Target load for the on-deck set, e.g. "135 lbs × 8". Null hides the line. */
  nextSetText?: string | null;
  onAdjust: (deltaSec: number) => void;
  onSkip: () => void;
  onPause: () => void;
  onResume: () => void;
  /** Completes the on-deck set — the ready state's primary action. */
  onCompleteSet: () => void;
  /** Taps on the bar outside its controls (the buttons claim their own). */
  onPressBar?: () => void;
  /** Ready state: starts a rest by hand (the timer button). */
  onStartRest?: () => void;
  /**
   * Opens a rest length picker: long press on the ready state's timer button,
   * or a tap on a running countdown.
   */
  onPickRestDuration?: () => void;
}

/**
 * Fork-owned bottom rest bar for List View (including manual rest start and
 * tap-countdown duration picker). Audio 3-2-1 cues remain owned by upstream's
 * `LiveActiveWorkoutRestBar`, so this component is purely visual.
 */
function ActiveWorkoutListRestBarInner({
  label,
  nextSetText,
  onAdjust,
  onSkip,
  onPause,
  onResume,
  onCompleteSet,
  onPressBar,
  onStartRest,
  onPickRestDuration,
}: ActiveWorkoutListRestBarProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const usesGlass = useNativeIOSTabsActive();
  const { state, remainingMs, progress } = useRestCountdown({
    selfTick: false,
  });
  useClockTick(state === 'resting');
  const [accentPrimary, textMuted, trackColor, chromeBorder] = useCSSVariable([
    '--color-accent-primary',
    '--color-text-muted',
    '--color-progress-track',
    '--color-chrome-border',
  ]) as [string, string, string, string];

  const paused = state === 'paused';
  const timerColor = paused ? textMuted : accentPrimary;

  const content =
    state === 'ready' ? (
      <View className="flex-row items-center py-1">
        <View className="flex-1 pr-3">
          <Text
            numberOfLines={1}
            className="text-sm font-semibold text-text-primary"
          >
            {label}
          </Text>
          {nextSetText != null && nextSetText.length > 0 && (
            <Text
              numberOfLines={1}
              className="text-xs text-text-secondary"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {t('activeWorkout.rest.targetValue', {
                defaultValue: 'Target {{value}}',
                value: nextSetText,
              })}
            </Text>
          )}
        </View>
        {onStartRest && (
          <Pressable
            onPress={onStartRest}
            onLongPress={onPickRestDuration}
            // No slop on the right: Complete Set sits 8 px away.
            hitSlop={{ ...HIT_SLOP, right: 0 }}
            accessibilityRole="button"
            accessibilityLabel={t('activeWorkout.rest.startRest', {
              defaultValue: 'Start rest timer',
            })}
            accessibilityHint={t('activeWorkout.rest.startRestHint', {
              defaultValue: 'Long press to choose how long',
            })}
            className="h-10 w-10 mr-2 rounded-full bg-raised items-center justify-center"
          >
            <Icon name="timer" size={18} color={accentPrimary} />
          </Pressable>
        )}
        <Pressable
          onPress={onCompleteSet}
          hitSlop={HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel={t('activeWorkout.rest.completeSet', {
            defaultValue: 'Complete set',
          })}
          className="flex-row items-center rounded-full px-4 py-2.5"
          style={{ backgroundColor: accentPrimary, gap: 6 }}
        >
          <Icon name="checkmark" size={16} color="#ffffff" weight="bold" />
          <Text className="text-sm font-semibold" style={{ color: '#ffffff' }}>
            {t('activeWorkout.rest.completeSetTitle', {
              defaultValue: 'Complete Set',
            })}
          </Text>
        </Pressable>
      </View>
    ) : (
      <>
        <View
          className="h-1 rounded-full overflow-hidden mb-2"
          style={{ backgroundColor: trackColor }}
        >
          <View
            testID="rest-progress-fill"
            className="h-full rounded-full"
            style={{
              width: `${progress * 100}%`,
              backgroundColor: timerColor,
            }}
          />
        </View>

        <View className="flex-row items-center">
          <View className="flex-1 flex-row items-center" style={{ gap: 7 }}>
            <Pressable
              onPress={paused ? onResume : onPause}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={
                paused
                  ? t('activeWorkout.rest.resume', {
                      defaultValue: 'Resume rest',
                    })
                  : t('activeWorkout.rest.pause', {
                      defaultValue: 'Pause rest',
                    })
              }
              className="h-9 w-9 rounded-full bg-raised items-center justify-center"
            >
              <Icon
                name={paused ? 'play' : 'pause'}
                size={18}
                color={accentPrimary}
                weight="bold"
              />
            </Pressable>
            <Pressable
              onPress={() => onAdjust(-15)}
              accessibilityRole="button"
              accessibilityLabel={t('activeWorkout.rest.shorten', {
                defaultValue: 'Shorten rest by 15 seconds',
              })}
              className="rounded-full bg-raised px-3 py-2"
            >
              <Text
                className="text-sm font-semibold text-text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {t('activeWorkout.rest.subtractSecondsShort', {
                  defaultValue: '−{{seconds}}s',
                  seconds: 15,
                })}
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={onPickRestDuration}
            disabled={onPickRestDuration == null}
            accessibilityRole="button"
            accessibilityLabel={formatRestCountdown(remainingMs)}
            accessibilityHint={t('activeWorkout.rest.changeDurationHint', {
              defaultValue: 'Tap to change rest duration',
            })}
          >
            <Text
              className="px-2 text-3xl font-bold"
              style={{ color: timerColor, fontVariant: ['tabular-nums'] }}
            >
              {formatRestCountdown(remainingMs)}
            </Text>
          </Pressable>

          <View
            className="flex-1 flex-row items-center justify-end"
            style={{ gap: 7 }}
          >
            <Pressable
              onPress={() => onAdjust(15)}
              accessibilityRole="button"
              accessibilityLabel={t('activeWorkout.rest.extend', {
                defaultValue: 'Extend rest by 15 seconds',
              })}
              className="rounded-full bg-raised px-3 py-2"
            >
              <Text
                className="text-sm font-semibold text-text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {t('activeWorkout.rest.addSecondsShort', {
                  defaultValue: '+{{seconds}}s',
                  seconds: 15,
                })}
              </Text>
            </Pressable>
            <Pressable
              onPress={onSkip}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={t('activeWorkout.rest.skip', {
                defaultValue: 'Skip rest',
              })}
              className="h-9 w-9 rounded-full items-center justify-center"
              style={{ backgroundColor: accentPrimary }}
            >
              <Icon
                name="skip-forward"
                size={16}
                color="#ffffff"
                weight="bold"
              />
            </Pressable>
          </View>
        </View>

        {label.length > 0 && (
          <View className="items-center mt-1.5">
            <Text
              numberOfLines={1}
              className="text-sm font-medium text-text-primary"
            >
              {label}
            </Text>
            {nextSetText != null && nextSetText.length > 0 && (
              <Text
                numberOfLines={1}
                className="text-xs text-text-secondary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {t('activeWorkout.rest.targetValue', {
                  defaultValue: 'Target {{value}}',
                  value: nextSetText,
                })}
              </Text>
            )}
          </View>
        )}
      </>
    );

  const body = (
    <Pressable testID="rest-bar-body" onPress={onPressBar} accessible={false}>
      {content}
    </Pressable>
  );

  if (usesGlass) {
    return (
      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 bottom-0"
        style={{ paddingBottom: insets.bottom }}
      >
        <LiquidGlassSurface
          testID="rest-bar-glass"
          style={createLiquidGlassPillStyle(chromeBorder, {
            borderRadius: GLASS_BORDER_RADIUS,
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: 12,
          })}
          colorScheme="auto"
          glassEffectStyle="regular"
          isInteractive
        >
          {body}
        </LiquidGlassSurface>
      </View>
    );
  }

  return (
    <View
      className="bg-surface border-t border-border-subtle px-4 pt-2"
      style={{ paddingBottom: Math.max(insets.bottom, 8) }}
    >
      {body}
    </View>
  );
}

export const ActiveWorkoutListRestBar = React.memo(
  ActiveWorkoutListRestBarInner
);
