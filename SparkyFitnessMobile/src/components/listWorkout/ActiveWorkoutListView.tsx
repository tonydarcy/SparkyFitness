import {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewRef,
} from 'react-native-keyboard-controller';
import Animated, { LinearTransition } from 'react-native-reanimated';
import type { PresetSessionResponse } from '@workspace/shared';
import ActiveWorkoutExerciseCard from '../ActiveWorkoutExerciseCard';
import type { SetRowAccessoryHandle } from '../ActiveWorkoutSetRow';
import type { SetInputField } from '../SetRowChrome';
import type { AnchorRect } from '../AnchoredMenu';
import type {
  ActiveSetPatch,
  CompletedSetMap,
  PrSetMap,
} from '../../stores/activeWorkoutStore';
import type { ActiveWorkoutMetricColumn } from '../../stores/appPreferencesStore';
import type { SupersetBorder } from '../ActiveWorkoutRail';
import type { GetImageSource } from '../../hooks/useExerciseImageSource';

export interface ActiveWorkoutListViewHandle {
  scrollToExercise: (entryId: string) => void;
}

interface ActiveWorkoutListViewProps {
  session: PresetSessionResponse;
  activeExerciseId: string | null;
  supersetBorders: Map<string, SupersetBorder>;
  completedSetIds: CompletedSetMap;
  prSetIds: PrSetMap;
  sessionId: string | null;
  verifiedSourcePresetId: number | undefined;
  /** False until `verifiedSourcePresetId` is final; see the card's prop. */
  historyScopeSettled: boolean;
  activeSetId: string | null;
  focusedSetKey: string | null;
  setRenderKeys: Record<string, string>;
  focusedField: SetInputField;
  metricColumn: ActiveWorkoutMetricColumn;
  weightUnit: 'kg' | 'lbs';
  distanceUnit: 'km' | 'miles';
  expandedSetKey: string | null;
  noteEditorEntryId: string | null;
  getImageSource: GetImageSource;
  scrollContentStyle: StyleProp<ViewStyle>;
  keyboardBottomOffset: number;
  topSlot?: ReactNode;
  guidedCard?: ReactNode;
  children?: ReactNode;
  onPressThumb: (entryId: string) => void;
  onPressRestChip: (entryId: string, currentSec: number | null) => void;
  onPressMetricHeader: (anchor: AnchorRect, clampedToRpe: boolean) => void;
  onPressOverflow: (entryId: string) => void;
  /** Opens ranked alternatives from the adaptive banner (#1560). */
  onSeeAlternatives?: (entryId: string) => void;
  onCompleteSet: (setId: string) => void;
  onUncomplete: (setId: string) => void;
  onCommitField: (setId: string, patch: ActiveSetPatch) => void;
  onDeleteSet: (setId: string) => void;
  onPressSetType: (setId: string, anchor: AnchorRect) => void;
  onToggleSetDetail: (setKey: string) => void;
  onAddSet: (entryId: string) => void;
  onCommitExerciseNote: (entryId: string, text: string) => void;
  onActivateSet: (setKey: string, field: Exclude<SetInputField, 'rpe'>) => void;
  onActivateRpe: (setKey: string) => void;
  onRegisterAccessoryHandle: (
    key: string,
    handle: SetRowAccessoryHandle | null
  ) => void;
}

/**
 * Fork-owned all-exercises list layout for ActiveWorkoutScreen. Owns its own
 * expand/collapse and scroll state so ActiveWorkoutScreen stays aligned with
 * upstream's Focus View without carrying interleaved list-view hooks.
 */
const ActiveWorkoutListView = forwardRef<
  ActiveWorkoutListViewHandle,
  ActiveWorkoutListViewProps
>(function ActiveWorkoutListView(
  {
    session,
    activeExerciseId,
    supersetBorders,
    completedSetIds,
    prSetIds,
    sessionId,
    verifiedSourcePresetId,
    historyScopeSettled,
    activeSetId,
    focusedSetKey,
    setRenderKeys,
    focusedField,
    metricColumn,
    weightUnit,
    distanceUnit,
    expandedSetKey,
    noteEditorEntryId,
    getImageSource,
    scrollContentStyle,
    keyboardBottomOffset,
    topSlot,
    guidedCard,
    children,
    onPressThumb,
    onPressRestChip,
    onPressMetricHeader,
    onPressOverflow,
    onSeeAlternatives,
    onCompleteSet,
    onUncomplete,
    onCommitField,
    onDeleteSet,
    onPressSetType,
    onToggleSetDetail,
    onAddSet,
    onCommitExerciseNote,
    onActivateSet,
    onActivateRpe,
    onRegisterAccessoryHandle,
  },
  ref
) {
  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
  const cardOffsetsRef = useRef<Record<string, number>>({});
  const [userExpandedIds, setUserExpandedIds] = useState<Set<string>>(
    () => new Set()
  );
  const [autoExpandedId, setAutoExpandedId] = useState<string | null>(
    activeExerciseId ?? session.exercises[0]?.id ?? null
  );
  const [prevActiveExerciseId, setPrevActiveExerciseId] =
    useState(activeExerciseId);

  if (activeExerciseId !== prevActiveExerciseId) {
    const leaving = prevActiveExerciseId;
    if (leaving != null) {
      const leavingExercise = session.exercises.find((e) => e.id === leaving);
      const leavingDone =
        leavingExercise != null &&
        leavingExercise.sets.length > 0 &&
        leavingExercise.sets.every((s) => completedSetIds[String(s.id)]);
      if (leavingDone) {
        setUserExpandedIds((prev) => {
          if (prev.has(leaving)) return prev;
          const next = new Set(prev);
          next.add(leaving);
          return next;
        });
      }
    }
    setPrevActiveExerciseId(activeExerciseId);
    if (activeExerciseId != null) {
      setAutoExpandedId(activeExerciseId);
    }
  }

  const handleToggleExpanded = useCallback(
    (entryId: string) => {
      setUserExpandedIds((prev) => {
        const next = new Set(prev);
        if (next.has(entryId)) {
          next.delete(entryId);
        } else if (autoExpandedId === entryId) {
          setAutoExpandedId(null);
        } else {
          next.add(entryId);
        }
        return next;
      });
    },
    [autoExpandedId]
  );

  useImperativeHandle(
    ref,
    () => ({
      scrollToExercise: (entryId: string) => {
        setUserExpandedIds((prev) => {
          if (prev.has(entryId) || autoExpandedId === entryId) return prev;
          const next = new Set(prev);
          next.add(entryId);
          return next;
        });
        const y = cardOffsetsRef.current[entryId];
        if (y != null) {
          scrollViewRef.current?.scrollTo({
            y: Math.max(0, y - 8),
            animated: true,
          });
        }
      },
    }),
    [autoExpandedId]
  );

  // The card holding the focused set is the only one handed the focus props;
  // every other card keeps null/undefined so its memo holds while the lifter
  // moves between cells (each move rewrites focusedSetKey/focusedField).
  const focusedEntryId =
    focusedSetKey == null
      ? null
      : (session.exercises.find((e) =>
          e.sets.some((s) => {
            const id = String(s.id);
            return (setRenderKeys[id] ?? id) === focusedSetKey;
          })
        )?.id ?? null);

  return (
    <KeyboardAwareScrollView
      ref={scrollViewRef}
      className="flex-1"
      contentContainerStyle={scrollContentStyle}
      keyboardShouldPersistTaps="handled"
      bottomOffset={keyboardBottomOffset}
      showsVerticalScrollIndicator={false}
    >
      {topSlot}
      {guidedCard}
      {session.exercises.map((exercise) => {
        const isExpanded =
          userExpandedIds.has(exercise.id) || autoExpandedId === exercise.id;
        const supersetBorder = supersetBorders.get(exercise.id) ?? null;
        const ownsFocus = exercise.id === focusedEntryId;
        const card = (
          <ActiveWorkoutExerciseCard
            exercise={exercise}
            expanded={isExpanded}
            completedSetIds={completedSetIds}
            prSetIds={prSetIds}
            excludePresetEntryId={sessionId ?? undefined}
            sourcePresetId={verifiedSourcePresetId}
            historyScopeSettled={historyScopeSettled}
            activeSetId={activeSetId}
            focusedSetKey={ownsFocus ? focusedSetKey : null}
            setRenderKeys={setRenderKeys}
            activeField={ownsFocus ? focusedField : undefined}
            metricColumn={metricColumn}
            weightUnit={weightUnit}
            distanceUnit={distanceUnit}
            getImageSource={getImageSource}
            onPressThumb={onPressThumb}
            onToggleExpanded={handleToggleExpanded}
            onPressRestChip={onPressRestChip}
            onPressMetricHeader={onPressMetricHeader}
            onPressOverflow={onPressOverflow}
            onSeeAlternatives={onSeeAlternatives}
            onComplete={onCompleteSet}
            onUncomplete={onUncomplete}
            onCommitField={onCommitField}
            onDeleteSet={onDeleteSet}
            onPressSetType={onPressSetType}
            onLongPressSet={onToggleSetDetail}
            onAddSet={onAddSet}
            expandedSetKey={expandedSetKey}
            noteEditorOpen={noteEditorEntryId === exercise.id}
            onCommitExerciseNote={onCommitExerciseNote}
            onActivateSet={onActivateSet}
            onActivateRpe={onActivateRpe}
            onRegisterAccessoryHandle={onRegisterAccessoryHandle}
          />
        );

        return (
          <Animated.View
            key={exercise.id}
            layout={LinearTransition.duration(300)}
            onLayout={(e) => {
              cardOffsetsRef.current[exercise.id] = e.nativeEvent.layout.y;
            }}
          >
            {supersetBorder ? (
              <View style={{ paddingLeft: 10 }}>
                <View
                  testID={`superset-rail-${exercise.id}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: supersetBorder.isLast && isExpanded ? 8 : 0,
                    width: 3,
                    backgroundColor: supersetBorder.color,
                  }}
                />
                {card}
              </View>
            ) : (
              card
            )}
          </Animated.View>
        );
      })}
      {children}
    </KeyboardAwareScrollView>
  );
});

export default memo(ActiveWorkoutListView);
