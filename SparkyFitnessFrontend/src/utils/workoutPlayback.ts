import {
  NO_ADAPTIVE_ADJUSTMENT,
  adaptiveAdjustmentForMode,
  adaptiveAdjustmentForProgression,
  adaptiveWeightStepKg,
  calculateDropSetWeightsKg,
  calculateRampedWeightKg,
  decideAdaptiveAdjustment,
  distributeProgressionReps,
  evaluateProgression,
  findDropSetBaseIndex,
  gymWeightStepsFor,
  instantHourMinute,
  isWarmupOrDropSetType,
  isWarmupSetType,
  isWeightRampActive,
  keyLiveStartInputs,
  liveExerciseConfigFromPreset,
  makeDefaultStartSet,
  progressionIncrementKgFor,
  progressionLoadFactorFor,
  resolveAssumedSetValues,
  resolveExerciseModality,
  resolveLiveSetTargets,
  setsDurationMinutes,
  snapToWeightStep,
  storedWeightInUnit,
  weightRampStepIndexes,
  withWarmupScaling,
  workoutWeightUnit,
  type AdaptiveAdjustment,
  type AdaptiveAdjustmentKind,
  type AdaptiveReason,
  type CreatePresetSessionRequest,
  type ExerciseCoachingSignal,
  type ExerciseModality,
  type ExerciseProgressionConfig,
  type ExerciseRecentSessionSet,
  type GymWeightSource,
  type LiveAssumeSources,
  type LiveExerciseConfig,
  type LiveSetTargets,
  type PlateInventoryConfig,
  type PresetExerciseMachine,
  type PresetSessionResponse,
  type SetTargetExercise,
  type UpdatePresetSessionRequest,
  type WorkoutFormat,
  emomRoundCount,
} from '@workspace/shared';
import type { WorkoutPresetCreateRequest } from '@workspace/shared';
import type { WorkoutPreset, WorkoutPresetSet } from '@/types/workout';
import { kgToLbs } from '@/utils/unitConversions';
import type { WeightUnit } from '@/contexts/PreferencesContext';
import type { Exercise } from '@/types/exercises';
import { defaultSetForModality } from '@/constants/exercises';
import { firstExerciseImage } from '@/utils/exercises';
import { generateClientId } from '@/utils/generateClientId';

export const DEFAULT_REST_SECONDS = 90;
export const WORKOUT_PLAYBACK_SET_GRID_CLASSES =
  'grid w-full grid-cols-4 gap-2 sm:min-w-[48rem] sm:grid-cols-[7rem_10rem_5rem_6rem_6rem_8rem] sm:gap-x-6 sm:gap-y-2';

export type WorkoutPlaybackRestState = 'idle' | 'running' | 'paused';

export interface WorkoutPlaybackRestTimer {
  state: WorkoutPlaybackRestState;
  duration_seconds: number;
  remaining_seconds: number;
  target_end_timestamp_ms?: number | null;
  target_exercise_index?: number;
  target_set_index?: number;
}
export interface WorkoutPlaybackExerciseDraft {
  /** Library exercise id; null when the exercise was deleted from the library. */
  exercise_id: string | null;
  exercise_name: string;
  /**
   * The persisted exercise_entry id when this draft resumes a saved session
   * (#1995 phase 1). Sent back on finish so the server reconciles the child
   * rows in place instead of recreating them (and their telemetry). Absent
   * on fresh drafts, whose finish creates a new session.
   */
  entry_id?: string;
  modality?: ExerciseModality;
  /** How logged weight and reps count toward volume (#3157); absent = total. */
  load_convention?: string | null;
  /** Gym machine from the preset (#3990), shown under the exercise name. */
  machine?: PresetExerciseMachine | null;
  image_url?: string;
  /** All of the exercise's library images, for the full-screen viewer. */
  images?: string[];
  /**
   * The exercise's library instruction lines, read aloud in guided mode.
   * Optional so drafts saved before it existed still load.
   */
  instructions?: string[];
  notes: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  workout_plan_assignment_id?: string | number | null;
  // Progression fields
  progression_mode?:
    | 'rep_goal'
    | 'fixed'
    | 'step_load'
    | 'manual'
    | 'double_progression'
    | 'triple'
    | string
    | null;
  rep_goal?: number | null;
  increment_type?: 'weight' | 'reps' | string | null;
  increment_value?: number | null;
  equipment_brand?: string | null;
  /**
   * The preset slot's backup exercise ("machine taken"): one tap swaps it in
   * with the same sets. After a swap it points back at the original.
   */
  backup_exercise_id?: string | null;
  backup_exercise_name?: string | null;
  /** Within-session per-set ramp, kg (negative ramps down). Null = off. */
  ramp_increment?: number | null;
  /** Failure handling and AMRAP bonus (#3834). Null = off / default. */
  failures_allowed?: number | null;
  deload_percent?: number | null;
  amrap_bonus_reps?: number | null;
  amrap_bonus_multiplier?: number | null;
  /** Double / triple progression: bottom of the rep range and the rep step. */
  rep_range_min?: number | null;
  rep_step?: number | null;
  /**
   * The first working set's weight when the ramp was applied (kg). Sets added
   * later continue the ramp from it, never from a weight typed today.
   */
  ramp_base_weight?: number | null;
  round_sets_count?: number;
  sets: WorkoutPlaybackSetDraft[];
  /** Library mechanic (compound/isolation), for variation hints. */
  mechanic?: string | null;
  /** Library equipment, for the plate calculator. */
  equipment?: string[];
  /** Adaptive coaching applied at load (#1560); null/absent = none. */
  adaptive?: WorkoutPlaybackAdaptiveInfo | null;
  /** Done in most recent sessions; suggest a variation (#1560). */
  suggest_variation?: boolean;
}

/** One version of an exercise's prescribed sets (usual or adapted). */
export interface WorkoutPlaybackAdaptiveVariant {
  sets: WorkoutPlaybackSetDraft[];
  ramp_base_weight: number | null;
}

/**
 * Why and how today's sets differ from the usual suggestion, with both
 * versions kept so "use my usual" can switch back (and forth) without
 * recomputing anything.
 */
export interface WorkoutPlaybackAdaptiveInfo {
  reason: AdaptiveReason;
  kind: AdaptiveAdjustmentKind;
  suggest_alternative: boolean;
  declined: boolean;
  usual: WorkoutPlaybackAdaptiveVariant;
  adapted: WorkoutPlaybackAdaptiveVariant;
}

export interface WorkoutPlaybackSetDraft extends WorkoutPresetSet {
  completed: boolean;
  /** ISO timestamp of when the set was checked off; null while incomplete. */
  completed_at: string | null;
  /**
   * Epoch ms a timed/hold set's stopwatch was started. Lives on the draft so a
   * running stopwatch survives re-renders and a page reload; never sent to
   * the server.
   */
  timer_started_at_ms?: number | null;
}

/** Set fields the playback rows edit in place. */
export type WorkoutSetEditableField =
  | 'reps'
  | 'weight'
  | 'duration'
  | 'rest_time'
  | 'set_type'
  | 'notes'
  | 'rpe'
  | 'rir'
  | 'timer_started_at_ms';

export interface WorkoutPlaybackDraft {
  version: 1;
  preset_id: string;
  name: string;
  description: string | null;
  entry_date: string;
  notes: string | null;
  location?: string | null;
  source: 'sparky';
  workout_format?: WorkoutFormat;
  time_cap_seconds?: number | null;
  interval_rounds_completed?: number;
  interval_reps_completed?: number;
  interval_status?: 'rx' | 'scaled';
  interval_scaling_notes?: string | null;
  active_exercise_index: number;
  active_set_index: number;
  rest_timer: WorkoutPlaybackRestTimer;
  exercises: WorkoutPlaybackExerciseDraft[];
  started_at: string;
  updated_at: string;
  workout_plan_assignment_id?: string | number | null;
  /**
   * Set once the load-time progression and ramp pass has run, so reopening a
   * saved draft doesn't re-apply them over the lifter's edits. Absent on
   * drafts saved before it existed (they get one pass).
   */
  load_adjustments_applied?: boolean;
  /**
   * The server session this draft resumes (#1995 phase 1). Present only on
   * drafts rebuilt from a saved partial session; finishing then updates that
   * session (PUT, with optimistic concurrency) instead of creating a new one.
   */
  session_id?: string;
  /** Last-seen write counter of the resumed session; sent back on finish. */
  revision?: number;
}

export interface WorkoutSetPointer {
  exerciseIndex: number;
  setIndex: number;
}

export interface WorkoutPlaybackStats {
  totalSets: number;
  completedSets: number;
  completionRate: number;
}

export interface WorkoutPlaybackRouteState {
  returnTo?: string;
  draft?: WorkoutPlaybackDraft | null;
  /**
   * Whose draft it is (the active profile when it was made). The player only
   * takes a draft for the person it is showing.
   */
  ownerId?: string | null;
}

// Drafts are kept in this browser per person (the diary being logged), so a
// browser a family shares never offers one person's workout to another. The
// older drafts keyed only by date are never read, and are removed when a draft
// is loaded.
const WORKOUT_PLAYBACK_STORAGE_PREFIX = 'sparky.workoutPlaybackDraft.v2';
const UNSCOPED_DRAFT_PREFIX = 'sparky.workoutPlaybackDraft.v1:';

const DEFAULT_REST_TIMER: WorkoutPlaybackRestTimer = {
  state: 'idle',
  duration_seconds: DEFAULT_REST_SECONDS,
  remaining_seconds: DEFAULT_REST_SECONDS,
  target_end_timestamp_ms: null,
};

/** A nullable numeric preset column (pg numerics may arrive as strings). */
function optionalNumber(value: number | string | null | undefined) {
  return value != null ? Number(value) : null;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function getWorkoutPlaybackDraftStorageKey(
  ownerId: string,
  entryDate: string
): string {
  return `${WORKOUT_PLAYBACK_STORAGE_PREFIX}:${ownerId}:${entryDate}`;
}

function removeUnscopedDrafts(): void {
  const stale: string[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key?.startsWith(UNSCOPED_DRAFT_PREFIX)) stale.push(key);
  }
  stale.forEach((key) => window.localStorage.removeItem(key));
}

function isWorkoutPlaybackDraft(value: unknown): value is WorkoutPlaybackDraft {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const draft = value as WorkoutPlaybackDraft;
  return (
    draft.version === 1 &&
    typeof draft.preset_id === 'string' &&
    typeof draft.entry_date === 'string' &&
    typeof draft.started_at === 'string' &&
    Array.isArray(draft.exercises) &&
    // session_id, when present, must be a plausible session id; anything
    // else means a corrupted draft and the storage entry is discarded.
    (draft.session_id === undefined || typeof draft.session_id === 'string')
  );
}

export function loadWorkoutPlaybackDraftFromStorage(
  ownerId: string | null,
  entryDate: string
): WorkoutPlaybackDraft | null {
  if (typeof window === 'undefined' || !ownerId) {
    return null;
  }

  const storageKey = getWorkoutPlaybackDraftStorageKey(ownerId, entryDate);

  try {
    removeUnscopedDrafts();
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }

    const parsed: unknown = JSON.parse(raw);
    if (!isWorkoutPlaybackDraft(parsed)) {
      window.localStorage.removeItem(storageKey);
      return null;
    }

    return parsed;
  } catch (error) {
    console.error('Failed to load workout playback draft from storage', error);
    return null;
  }
}

export function saveWorkoutPlaybackDraftToStorage(
  ownerId: string | null,
  draft: WorkoutPlaybackDraft
): void {
  if (typeof window === 'undefined' || !ownerId) {
    return;
  }

  const storageKey = getWorkoutPlaybackDraftStorageKey(
    ownerId,
    draft.entry_date
  );

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(draft));
  } catch (error) {
    console.error('Failed to save workout playback draft to storage', error);
  }
}

export function clearWorkoutPlaybackDraftFromStorage(
  ownerId: string | null,
  entryDate: string
): void {
  if (typeof window === 'undefined' || !ownerId) {
    return;
  }

  try {
    window.localStorage.removeItem(
      getWorkoutPlaybackDraftStorageKey(ownerId, entryDate)
    );
  } catch (error) {
    console.error('Failed to clear workout playback draft from storage', error);
  }
}

function touchDraft(draft: WorkoutPlaybackDraft): WorkoutPlaybackDraft {
  return { ...draft, updated_at: nowIso() };
}

function syncActiveExerciseTiming(
  draft: WorkoutPlaybackDraft,
  previousExerciseIndex: number,
  nextExerciseIndex: number
): WorkoutPlaybackDraft {
  if (previousExerciseIndex === nextExerciseIndex) {
    const timestamp = nowIso();
    const exercises = draft.exercises.map((exercise, index) => {
      if (index !== nextExerciseIndex) {
        return exercise;
      }

      return {
        ...exercise,
        started_at: exercise.started_at ?? timestamp,
        ended_at: null,
      };
    });

    return touchDraft({ ...draft, exercises });
  }

  const timestamp = nowIso();
  const exercises = draft.exercises.map((exercise, index) => {
    if (index === previousExerciseIndex) {
      return {
        ...exercise,
        ended_at: timestamp,
      };
    }

    if (index === nextExerciseIndex) {
      return {
        ...exercise,
        started_at: exercise.started_at ?? timestamp,
        ended_at: null,
      };
    }

    return exercise;
  });

  return touchDraft({ ...draft, exercises });
}

function isValidPointer(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer
): boolean {
  const exercise = draft.exercises[pointer.exerciseIndex];
  if (!exercise) return false;
  return pointer.setIndex >= 0 && pointer.setIndex < exercise.sets.length;
}

function fallbackPointer(draft: WorkoutPlaybackDraft): WorkoutSetPointer {
  for (
    let exerciseIndex = 0;
    exerciseIndex < draft.exercises.length;
    exerciseIndex += 1
  ) {
    const exercise = draft.exercises[exerciseIndex];
    if (exercise && exercise.sets.length > 0) {
      return { exerciseIndex, setIndex: 0 };
    }
  }

  return { exerciseIndex: 0, setIndex: 0 };
}

export function getSetByPointer(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer
): WorkoutPlaybackSetDraft | null {
  const exercise = draft.exercises[pointer.exerciseIndex];
  if (!exercise) return null;
  return exercise.sets[pointer.setIndex] ?? null;
}

export function listWorkoutSetPointers(
  draft: WorkoutPlaybackDraft
): WorkoutSetPointer[] {
  const pointers: WorkoutSetPointer[] = [];
  draft.exercises.forEach((exercise, exerciseIndex) => {
    exercise.sets.forEach((_, setIndex) => {
      pointers.push({ exerciseIndex, setIndex });
    });
  });
  return pointers;
}

export function getCurrentWorkoutSetPointer(
  draft: WorkoutPlaybackDraft
): WorkoutSetPointer {
  const pointer = {
    exerciseIndex: draft.active_exercise_index,
    setIndex: draft.active_set_index,
  };
  if (isValidPointer(draft, pointer)) {
    return pointer;
  }
  return fallbackPointer(draft);
}

export function getWorkoutPlaybackStats(
  draft: WorkoutPlaybackDraft
): WorkoutPlaybackStats {
  let totalSets = 0;
  let completedSets = 0;

  draft.exercises.forEach((exercise) => {
    totalSets += exercise.sets.length;
    completedSets += exercise.sets.filter((set) => set.completed).length;
  });

  return {
    totalSets,
    completedSets,
    completionRate: totalSets > 0 ? completedSets / totalSets : 0,
  };
}

export function isWorkoutPlaybackComplete(
  draft: WorkoutPlaybackDraft
): boolean {
  const stats = getWorkoutPlaybackStats(draft);
  return stats.totalSets > 0 && stats.completedSets === stats.totalSets;
}

export function createWorkoutPlaybackDraftFromPreset(
  preset: WorkoutPreset,
  entryDate: string
): WorkoutPlaybackDraft {
  const createdAt = nowIso();

  const exercises: WorkoutPlaybackExerciseDraft[] = preset.exercises.map(
    (exercise, exerciseIndex) => {
      return {
        exercise_id: exercise.exercise_id,
        exercise_name:
          exercise.exercise_name ||
          exercise.exercise?.name ||
          `Exercise ${exerciseIndex + 1}`,
        machine: exercise.machine ?? null,
        image_url:
          firstExerciseImage(exercise.image_url) ??
          firstExerciseImage(exercise.exercise?.images),
        images: exercise.exercise?.images ?? undefined,
        instructions: exercise.exercise?.instructions ?? undefined,
        mechanic: exercise.exercise?.mechanic ?? null,
        // The presets API sends equipment on the preset exercise, with no
        // nested `exercise`; without it playback hides the plate calculator.
        equipment:
          exercise.equipment ?? exercise.exercise?.equipment ?? undefined,
        modality: resolveExerciseModality(
          exercise.modality ?? exercise.exercise?.modality,
          exercise.category ?? exercise.exercise?.category
        ),
        load_convention:
          exercise.load_convention ??
          exercise.exercise?.load_convention ??
          null,
        notes:
          'notes' in exercise
            ? ((exercise as { notes?: string | null }).notes ?? null)
            : null,
        started_at: null,
        ended_at: null,
        workout_plan_assignment_id:
          'workout_plan_assignment_id' in exercise
            ? ((exercise as { workout_plan_assignment_id?: number | null })
                .workout_plan_assignment_id ?? null)
            : null,
        // Preserve progression settings
        ...('progression_mode' in exercise
          ? {
              progression_mode: (exercise as { progression_mode?: string })
                .progression_mode,
            }
          : {}),
        ...('rep_goal' in exercise
          ? { rep_goal: (exercise as { rep_goal?: number }).rep_goal }
          : {}),
        ...('increment_type' in exercise
          ? {
              increment_type: (
                exercise as { increment_type?: 'weight' | 'reps' }
              ).increment_type,
            }
          : {}),
        ...('increment_value' in exercise
          ? {
              increment_value: Number(
                (exercise as { increment_value?: number }).increment_value
              ),
            }
          : {}),
        ...('equipment_brand' in exercise
          ? {
              equipment_brand: (exercise as { equipment_brand?: string })
                .equipment_brand,
            }
          : {}),
        backup_exercise_id: exercise.backup_exercise_id ?? null,
        backup_exercise_name: exercise.backup_exercise_name ?? null,
        ramp_increment:
          exercise.ramp_increment != null
            ? Number(exercise.ramp_increment)
            : null,
        failures_allowed: optionalNumber(exercise.failures_allowed),
        deload_percent: optionalNumber(exercise.deload_percent),
        amrap_bonus_reps: optionalNumber(exercise.amrap_bonus_reps),
        amrap_bonus_multiplier: optionalNumber(exercise.amrap_bonus_multiplier),
        rep_range_min: optionalNumber(exercise.rep_range_min),
        rep_step: optionalNumber(exercise.rep_step),
        sets: (() => {
          // An exercise saved without sets starts with one empty set, as on
          // mobile and the server (#4172), so it still gets its targets. The
          // web's set type picker names a normal set 'Working Set'.
          let baseSets: WorkoutPresetSet[] =
            exercise.sets.length > 0
              ? exercise.sets
              : [
                  {
                    ...makeDefaultStartSet(
                      1,
                      resolveExerciseModality(
                        exercise.modality ?? exercise.exercise?.modality,
                        exercise.category ?? exercise.exercise?.category
                      ),
                      DEFAULT_REST_SECONDS
                    ),
                    set_type: 'Working Set',
                  },
                ];
          if (preset.workout_format === 'tabata' && baseSets.length < 8) {
            baseSets = Array.from({ length: 8 }, (_, i) => {
              const templateSet = baseSets[i % baseSets.length]!;
              return {
                ...templateSet,
                set_number: i + 1,
                duration: templateSet.duration ?? 20,
                rest_time: templateSet.rest_time ?? 10,
              };
            });
          } else if (
            preset.workout_format === 'emom' &&
            preset.time_cap_seconds != null &&
            preset.time_cap_seconds >= 60
          ) {
            const emomRounds = emomRoundCount(preset.time_cap_seconds);
            if (emomRounds > baseSets.length) {
              baseSets = Array.from({ length: emomRounds }, (_, i) => {
                const templateSet = baseSets[i % baseSets.length]!;
                return {
                  ...templateSet,
                  set_number: i + 1,
                };
              });
            }
          }

          return baseSets.map((set, setIndex) => {
            const initialWeight = set.weight ?? null;
            const initialReps = set.reps;

            return {
              set_number: set.set_number ?? setIndex + 1,
              set_type: set.set_type ?? 'Working Set',
              reps: initialReps,
              weight: initialWeight,
              duration: set.duration ?? null,
              distance: set.distance ?? null,
              rest_time: set.rest_time ?? DEFAULT_REST_SECONDS,
              notes: set.notes ?? null,
              rpe: set.rpe ?? null,
              rir: set.rir ?? null,
              completed: false,
              completed_at: null,
            };
          });
        })(),
        round_sets_count: Math.max(1, exercise.sets.length),
      };
    }
  );

  const draft: WorkoutPlaybackDraft = {
    version: 1,
    preset_id: String(preset.id),
    name: preset.name,
    description: preset.description ?? null,
    entry_date: entryDate,
    notes: null,
    source: 'sparky',
    workout_format: preset.workout_format ?? 'standard',
    time_cap_seconds: preset.time_cap_seconds ?? null,
    interval_rounds_completed: 0,
    interval_reps_completed: 0,
    interval_status: 'rx',
    interval_scaling_notes: null,
    active_exercise_index: 0,
    active_set_index: 0,
    rest_timer: DEFAULT_REST_TIMER,
    exercises,
    started_at: createdAt,
    updated_at: createdAt,
  };

  const pointer = fallbackPointer(draft);
  draft.active_exercise_index = pointer.exerciseIndex;
  draft.active_set_index = pointer.setIndex;
  draft.exercises = draft.exercises.map((exercise, index) =>
    index === pointer.exerciseIndex
      ? { ...exercise, started_at: createdAt, ended_at: null }
      : exercise
  );

  return draft;
}

export function createWorkoutPlaybackRouteState(
  preset: WorkoutPreset,
  entryDate: string,
  ownerId: string | null,
  returnTo?: string
): WorkoutPlaybackRouteState {
  return {
    returnTo,
    draft: createWorkoutPlaybackDraftFromPreset(preset, entryDate),
    ownerId,
  };
}

export function createWorkoutPlaybackDraftFromExercise(
  exercise: Exercise,
  entryDate: string
): WorkoutPlaybackDraft {
  const modality = resolveExerciseModality(
    exercise.modality,
    exercise.category
  );
  const preset: WorkoutPreset = {
    id: `quick-exercise-${exercise.id}`,
    user_id: exercise.user_id || '',
    name: exercise.name,
    description: exercise.description || undefined,
    exercises: [
      {
        id: generateClientId(),
        exercise_id: exercise.id,
        exercise_name: exercise.name,
        exercise,
        category: exercise.category ?? undefined,
        modality,
        superset_group: null,
        sets: [defaultSetForModality(modality)],
      },
    ],
  };

  return createWorkoutPlaybackDraftFromPreset(preset, entryDate);
}

export function createWorkoutPlaybackRouteStateFromExercise(
  exercise: Exercise,
  entryDate: string,
  ownerId: string | null,
  returnTo?: string
): WorkoutPlaybackRouteState {
  return {
    returnTo,
    draft: createWorkoutPlaybackDraftFromExercise(exercise, entryDate),
    ownerId,
  };
}

export function getWorkoutPlaybackRestRemainingSeconds(
  restTimer: WorkoutPlaybackRestTimer,
  nowMs: number = Date.now()
): number {
  if (restTimer.state !== 'running') {
    return Math.max(0, restTimer.remaining_seconds);
  }

  if (typeof restTimer.target_end_timestamp_ms !== 'number') {
    return Math.max(0, restTimer.remaining_seconds);
  }

  return Math.max(
    0,
    Math.ceil((restTimer.target_end_timestamp_ms - nowMs) / 1000)
  );
}

export function setWorkoutPlaybackPointer(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer
): WorkoutPlaybackDraft {
  if (!isValidPointer(draft, pointer)) {
    return draft;
  }

  return syncActiveExerciseTiming(
    {
      ...draft,
      active_exercise_index: pointer.exerciseIndex,
      active_set_index: pointer.setIndex,
    },
    draft.active_exercise_index,
    pointer.exerciseIndex
  );
}

function getPointerIndex(
  pointers: WorkoutSetPointer[],
  pointer: WorkoutSetPointer
): number {
  return pointers.findIndex(
    (p) =>
      p.exerciseIndex === pointer.exerciseIndex &&
      p.setIndex === pointer.setIndex
  );
}

function updateSetAtPointer(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer,
  updater: (set: WorkoutPlaybackSetDraft) => WorkoutPlaybackSetDraft
): WorkoutPlaybackDraft {
  if (!isValidPointer(draft, pointer)) {
    return draft;
  }

  const exercises = draft.exercises.map((exercise, exerciseIndex) => {
    if (exerciseIndex !== pointer.exerciseIndex) {
      return exercise;
    }

    const sets = exercise.sets.map((set, setIndex) =>
      setIndex === pointer.setIndex ? updater(set) : set
    );
    return { ...exercise, sets };
  });

  return touchDraft({ ...draft, exercises });
}

export function toggleWorkoutSetCompletion(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer
): WorkoutPlaybackDraft {
  return updateSetAtPointer(draft, pointer, (set) => ({
    ...set,
    completed: !set.completed,
    completed_at: set.completed ? null : new Date().toISOString(),
  }));
}

export function updateWorkoutSetAtPointer(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer,
  updates: Partial<WorkoutPlaybackSetDraft>
): WorkoutPlaybackDraft {
  return updateSetAtPointer(draft, pointer, (set) => ({
    ...set,
    ...updates,
  }));
}

/**
 * The weight a set added at the end of the exercise takes from the per-set
 * ramp: the next step from the base captured when the workout opened. Null
 * when no ramp applies (off, non-standard format, no base, or the new set is
 * a warm-up/drop set), in which case the set copies the one above.
 */
function nextRampedWeight(
  draft: WorkoutPlaybackDraft,
  exercise: WorkoutPlaybackExerciseDraft,
  newSetType: string | null | undefined,
  weightUnit: string | undefined
): number | null {
  const ramp = exercise.ramp_increment;
  const base = exercise.ramp_base_weight;
  if (
    weightUnit === undefined ||
    (draft.workout_format ?? 'standard') !== 'standard' ||
    !isWeightRampActive(ramp) ||
    base == null ||
    base <= 0
  ) {
    return null;
  }
  const step = weightRampStepIndexes([
    ...exercise.sets,
    { set_type: newSetType },
  ]).at(-1);
  if (step == null || step === 0) {
    return null;
  }
  return calculateRampedWeightKg(
    base,
    step,
    ramp,
    weightUnit === 'kg' ? 'kg' : 'lbs',
    exercise.machine?.weight_stack
  );
}

/**
 * Append a set that copies the last one. With a per-set ramp (and the
 * lifter's `weightUnit` for rounding), a working set instead continues the
 * ramp: 10 / 12 → a new set at 14.
 */
export function addWorkoutSetToExercise(
  draft: WorkoutPlaybackDraft,
  exerciseIndex: number,
  weightUnit?: string
): WorkoutPlaybackDraft {
  const exercise = draft.exercises[exerciseIndex];
  if (!exercise) {
    return draft;
  }

  const lastSet = exercise.sets[exercise.sets.length - 1];
  const setType = lastSet?.set_type ?? 'Working Set';
  const newSet: WorkoutPlaybackSetDraft = {
    set_number: exercise.sets.length + 1,
    set_type: setType,
    reps: lastSet?.reps ?? null,
    weight:
      nextRampedWeight(draft, exercise, setType, weightUnit) ??
      lastSet?.weight ??
      null,
    duration: lastSet?.duration ?? null,
    distance: lastSet?.distance ?? null,
    rest_time: lastSet?.rest_time ?? DEFAULT_REST_SECONDS,
    notes: lastSet?.notes ?? null,
    rpe: lastSet?.rpe ?? null,
    rir: lastSet?.rir ?? null,
    completed: false,
    completed_at: null,
  };

  const exercises = draft.exercises.map((currentExercise, index) => {
    if (index !== exerciseIndex) {
      return currentExercise;
    }
    return {
      ...currentExercise,
      sets: [...currentExercise.sets, newSet].map((set, setIndex) => ({
        ...set,
        set_number: setIndex + 1,
      })),
    };
  });

  const nextDraft: WorkoutPlaybackDraft = {
    ...draft,
    exercises,
  };

  if (exercise.sets.length === 0) {
    nextDraft.active_exercise_index = exerciseIndex;
    nextDraft.active_set_index = 0;
  }

  return touchDraft(nextDraft);
}

/** Two set lists with the same sets, field for field. */
function sameSets(
  a: readonly WorkoutPlaybackSetDraft[],
  b: readonly WorkoutPlaybackSetDraft[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((set, index) => {
    const other = b[index];
    if (set === other) return true;
    if (other === undefined) return false;
    const keys = new Set([...Object.keys(set), ...Object.keys(other)]);
    return [...keys].every(
      (key) =>
        set[key as keyof WorkoutPlaybackSetDraft] ===
        other[key as keyof WorkoutPlaybackSetDraft]
    );
  });
}

/**
 * The load pass's results put into the draft as it is now. The pass waits on
 * the network while the player stays usable. An exercise whose sets the lifter
 * changed after it started (a set logged or edited, the exercise replaced,
 * moved or removed) keeps what the lifter did. Any other exercise takes the
 * fields the pass changed and keeps the rest as they are now, so moving
 * between its sets (which stamps its start time) loses nothing.
 */
export function mergeLoadAdjustments(
  current: readonly WorkoutPlaybackExerciseDraft[],
  started: readonly WorkoutPlaybackExerciseDraft[],
  adjusted: readonly WorkoutPlaybackExerciseDraft[]
): WorkoutPlaybackExerciseDraft[] {
  return current.map((exercise, index) => {
    const before = started[index];
    const result = adjusted[index];
    if (before === undefined || result === undefined) return exercise;
    if (exercise === before) return result;
    if (
      exercise.exercise_id !== before.exercise_id ||
      !sameSets(exercise.sets, before.sets)
    ) {
      return exercise;
    }
    const merged: WorkoutPlaybackExerciseDraft = { ...exercise };
    for (const key of Object.keys(result) as (keyof typeof result)[]) {
      if (result[key] !== before[key]) {
        Object.assign(merged, { [key]: result[key] });
      }
    }
    return merged;
  });
}

/**
 * What a draft exercise's targets are worked out from (#4172): the sets of
 * this exercise's most recent prior session, the sessions before it (newest
 * first, for counting consecutive failures) and its adaptive coaching signal.
 * All empty for an exercise with no history.
 */
export interface DraftExerciseHistory {
  previousSets?: readonly ExerciseRecentSessionSet[];
  earlierSessions?: readonly (readonly ExerciseRecentSessionSet[])[];
  signal?: ExerciseCoachingSignal | null;
}

/** The workout-wide inputs of {@link resolveDraftExerciseTargets}. */
export interface DraftTargetOptions {
  /** The account's weight unit preference (`kg`, `lbs`, `st_lbs`). */
  weightUnit: string | null | undefined;
  workoutFormat: WorkoutFormat;
  /** The plate inventory, for a barbell exercise's empty bar. */
  inventory: Pick<PlateInventoryConfig, 'unit' | 'bars'> | null;
  /**
   * Active gym profile dumbbells/machine stacks; used as a fallback when the
   * preset exercise has no linked machine `weight_stack` (#4098).
   */
  activeGym?: GymWeightSource | null;
}

/** One exercise's targets, with and without adaptive coaching. */
export interface DraftExerciseTargets {
  /** The exercise with its targets, adaptive coaching applied. */
  exercise: WorkoutPlaybackExerciseDraft;
  /** The same targets without adaptive coaching ("use my usual"). */
  usual: WorkoutPlaybackExerciseDraft;
  /** The adaptive adjustment that went into `exercise`. */
  adaptive: AdaptiveAdjustment;
  /** Kg the progression engine itself adds, before adaptive coaching. */
  engineIncrementKg: number | null;
}

const PROGRESSION_MODES = [
  'rep_goal',
  'fixed',
  'step_load',
  'manual',
  'double_progression',
] as const;

/** The preset's progression and ramp settings the draft exercise carries. */
function draftExerciseConfig(
  exercise: WorkoutPlaybackExerciseDraft
): LiveExerciseConfig {
  const mode = PROGRESSION_MODES.find((m) => m === exercise.progression_mode);
  return liveExerciseConfigFromPreset({
    machine: exercise.machine ?? null,
    progression_mode: mode ?? null,
    rep_goal: exercise.rep_goal ?? null,
    increment_type:
      exercise.increment_type === 'weight' || exercise.increment_type === 'reps'
        ? exercise.increment_type
        : null,
    increment_value: exercise.increment_value ?? null,
    equipment_brand: exercise.equipment_brand ?? null,
    ramp_increment: exercise.ramp_increment ?? null,
    failures_allowed: exercise.failures_allowed ?? null,
    deload_percent: exercise.deload_percent ?? null,
    amrap_bonus_reps: exercise.amrap_bonus_reps ?? null,
    amrap_bonus_multiplier: exercise.amrap_bonus_multiplier ?? null,
    rep_range_min: exercise.rep_range_min ?? null,
    rep_step: exercise.rep_step ?? null,
  });
}

const KG_PER_LB = 0.45359237;

function displayUnitToKg(weight: number, unit: 'kg' | 'lbs'): number {
  return unit === 'lbs' ? Math.round(weight * KG_PER_LB * 100) / 100 : weight;
}

/**
 * Fallback to the active gym profile's machine stacks / dumbbell rack when
 * the preset exercise has no linked gym machine weight stack (#4098).
 * Upstream's `machine.weight_stack` always takes precedence when present.
 */
function snapTargetsToActiveGym(
  exercise: WorkoutPlaybackExerciseDraft,
  targets: LiveSetTargets,
  unit: 'kg' | 'lbs',
  activeGym: GymWeightSource | null | undefined
): LiveSetTargets {
  if (exercise.machine?.weight_stack || !activeGym) return targets;
  const steps = gymWeightStepsFor(
    activeGym,
    exercise.exercise_id,
    exercise.equipment,
    unit
  );
  if (!steps || steps.length === 0) return targets;
  const direction: 'up' | 'down' | null =
    (targets.progressionLoadFactor != null &&
      targets.progressionLoadFactor < 1) ||
    targets.adaptive.loadFactor < 1
      ? 'down'
      : targets.progressionIncrementKg != null &&
          targets.progressionIncrementKg > 0
        ? 'up'
        : null;
  if (!direction) return targets;
  const values = targets.values.map((val, index) => {
    const setType = exercise.sets[index]?.set_type;
    if (isWarmupSetType(setType) || val.weight == null || !(val.weight > 0)) {
      return val;
    }
    const inUnit = storedWeightInUnit(val.weight, unit);
    const snapped = snapToWeightStep(inUnit, steps, direction);
    return snapped === inUnit
      ? val
      : { ...val, weight: displayUnitToKg(snapped, unit) };
  });
  return { ...targets, values };
}

/**
 * Evaluate and resolve targets for fork's `'triple'` progression mode:
 * climbs reps across a range, appends a working set (up to +2) before adding
 * load, then drops back to the bottom of the range. Respects machine stacks,
 * active gym fallback, warm-up scaling, ramps, and adaptive coaching.
 */
function resolveTripleDraftExerciseTargets(
  exercise: WorkoutPlaybackExerciseDraft,
  history: DraftExerciseHistory,
  options: DraftTargetOptions,
  unit: 'kg' | 'lbs',
  config: LiveExerciseConfig,
  warmupConfig: LiveExerciseConfig
): DraftExerciseTargets {
  const workingSets = exercise.sets.filter(
    (s) => !isWarmupOrDropSetType(s.set_type)
  );
  const workingSetCount = workingSets.length;
  const setTypeOf = (
    s: ExerciseRecentSessionSet & { set_type?: string | null }
  ) => s.set_type ?? s.setType;
  const workingSetsOf = (
    session: readonly ExerciseRecentSessionSet[] | undefined
  ) => (session ?? []).filter((s) => !isWarmupSetType(setTypeOf(s)));
  const toHistory = (session: readonly ExerciseRecentSessionSet[]) =>
    session.map((s, idx) => ({
      setNumber: idx + 1,
      reps: s.reps ?? 0,
      weight: s.weight ? storedWeightInUnit(s.weight, unit) : 0,
      setType: setTypeOf(s) ?? null,
    }));
  const baseWeightOf = (session: readonly ExerciseRecentSessionSet[]) =>
    session[0]?.weight ? storedWeightInUnit(session[0].weight, unit) : 0;

  const workingPreviousSets = workingSetsOf(history.previousSets);
  const earlier = (history.earlierSessions ?? [])
    .map(workingSetsOf)
    .filter((session) => session.length > 0)
    .map((session) => ({
      baseWeight: baseWeightOf(session),
      sets: toHistory(session),
    }));

  const tripleConfig: ExerciseProgressionConfig = {
    progressionMode: 'triple',
    targetSets: workingSetCount || 3,
    repGoal: config.rep_goal,
    repRangeMin: config.rep_range_min ?? null,
    incrementType: 'weight',
    incrementValue: storedWeightInUnit(config.increment_value ?? 2.5, unit),
    equipmentBrand: config.equipment_brand ?? null,
    failuresAllowed: config.failures_allowed ?? null,
    deloadPercent: config.deload_percent ?? null,
    amrapBonusReps: config.amrap_bonus_reps ?? null,
    amrapBonusMultiplier: config.amrap_bonus_multiplier ?? null,
    weightUnit: unit,
    machineStack: config.machine?.weight_stack ?? null,
  };
  const progression = evaluateProgression(
    tripleConfig,
    workingPreviousSets.length > 0
      ? {
          baseWeight: baseWeightOf(workingPreviousSets),
          sets: toHistory(workingPreviousSets),
          earlierSessions: earlier,
        }
      : null
  );
  const progressionLoadFactor = progressionLoadFactorFor(progression);
  const engineIncrementKg = progressionIncrementKgFor(config, progression);
  const clockDriven = options.workoutFormat !== 'standard';
  const rampActive = !clockDriven && isWeightRampActive(config.ramp_increment);

  const buildVariant = (declined: boolean) => {
    const baseAdaptive =
      clockDriven || declined || exercise.exercise_id == null
        ? NO_ADAPTIVE_ADJUSTMENT
        : adaptiveAdjustmentForMode(
            decideAdaptiveAdjustment(history.signal ?? null),
            'triple'
          );
    const adaptive = adaptiveAdjustmentForProgression(
      baseAdaptive,
      progression
    );
    const progressionIncrementKg = adaptive.blockIncrease
      ? null
      : adaptive.addIncrement && engineIncrementKg == null
        ? config.increment_value != null
          ? Number(config.increment_value)
          : adaptiveWeightStepKg(unit)
        : engineIncrementKg;
    const progressionRepTargets = adaptive.blockIncrease
      ? null
      : distributeProgressionReps(progression, 'triple', workingSetCount);

    let variantExercise = exercise;
    if (
      progression.status === 'PROGRESSION_SET_INCREASE' &&
      progression.suggestedSets != null &&
      progression.suggestedSets > workingSetCount &&
      !adaptive.blockIncrease
    ) {
      const lastWorking = [...exercise.sets]
        .reverse()
        .find((s) => !isWarmupOrDropSetType(s.set_type));
      if (lastWorking) {
        const extraCount = progression.suggestedSets - workingSetCount;
        variantExercise = {
          ...exercise,
          sets: [
            ...exercise.sets,
            ...Array.from({ length: extraCount }, (_, i) => ({
              ...lastWorking,
              set_number: exercise.sets.length + i + 1,
              completed: false,
              completed_at: null,
            })),
          ],
        };
      }
    }

    const sessionSets = variantExercise.sets.map((set, index) => ({
      id: String(index),
      set_type: set.set_type ?? null,
      weight: null,
      reps: null,
      duration: null,
      distance: null,
    }));
    const plannedBySetId = Object.fromEntries(
      variantExercise.sets.map((set, index) => [
        String(index),
        {
          weight: set.weight ?? null,
          reps: set.reps ?? null,
          duration: set.duration ?? null,
          distance: set.distance ?? null,
        },
      ])
    );
    const values = resolveAssumedSetValues(
      sessionSets,
      history.previousSets,
      plannedBySetId,
      {
        progressionIncrementKg,
        progressionRepTargets,
        rampIncrementKg: clockDriven ? null : (config.ramp_increment ?? null),
        weightUnit: unit,
        adaptiveLoadFactor: adaptive.loadFactor,
        warmupOptions: {
          increment: warmupConfig.warmup_increment ?? undefined,
          barWeightKg: warmupConfig.warmup_bar_kg ?? undefined,
        },
        progressionLoadFactor,
        machineStack: config.machine?.weight_stack ?? null,
      }
    );
    const liveTargets = snapTargetsToActiveGym(
      variantExercise,
      {
        values,
        progression,
        adaptive,
        progressionIncrementKg,
        progressionLoadFactor,
      },
      unit,
      options.activeGym
    );
    return {
      exercise: withTargets(
        variantExercise,
        liveTargets,
        rampActive,
        clockDriven
      ),
      adaptive,
    };
  };

  const adaptedVariant = buildVariant(false);
  const usualVariant = buildVariant(true);
  return {
    exercise: adaptedVariant.exercise,
    usual: usualVariant.exercise,
    adaptive: adaptedVariant.adaptive,
    engineIncrementKg,
  };
}

/**
 * The exercise's sets as `resolveLiveSetTargets` resolved them: each set's
 * weight, reps, duration and distance replaced by its target, and the ramp's
 * base weight kept for sets added later. The plan is one of the sources, so a
 * field only empties when nothing (plan, history or the set before) gives it
 * a value, or when a saved warm-up has no loadable step under today's working
 * weight. In a clock-driven workout (`clockDriven`) the planned work time and
 * reps stay, since the interval timer runs on them. Returns the same object
 * when nothing changes.
 */
function withTargets(
  exercise: WorkoutPlaybackExerciseDraft,
  targets: LiveSetTargets,
  rampActive: boolean,
  clockDriven: boolean
): WorkoutPlaybackExerciseDraft {
  let changed = false;
  const sets = exercise.sets.map((set, index) => {
    const target = targets.values[index];
    if (target == null) return set;
    const next = {
      ...set,
      weight: target.weight,
      // A clock-driven workout's timer runs on the plan's work time and reps,
      // as the mobile interval timer does, not on last session's.
      reps: clockDriven ? set.reps : target.reps,
      duration: clockDriven
        ? (set.duration ?? null)
        : (target.duration ?? null),
      distance: target.distance ?? null,
    };
    if (
      next.weight === set.weight &&
      next.reps === set.reps &&
      next.duration === (set.duration ?? null) &&
      next.distance === (set.distance ?? null)
    ) {
      return set;
    }
    changed = true;
    return next;
  });
  const rampBase = rampActive
    ? (sets[weightRampStepIndexes(sets).indexOf(0)]?.weight ?? null)
    : null;
  const rampBaseWeight = rampBase != null && rampBase > 0 ? rampBase : null;
  if (rampBaseWeight != null && rampBaseWeight !== exercise.ramp_base_weight) {
    changed = true;
  }
  if (!changed) return exercise;
  return rampBaseWeight != null
    ? { ...exercise, sets, ramp_base_weight: rampBaseWeight }
    : { ...exercise, sets };
}

/**
 * A draft exercise's targets per set (#4172), worked out by the shared
 * `resolveLiveSetTargets`, the code the mobile app's live workout and the
 * server's suggested-targets endpoint use, so all three suggest the same
 * weights and reps: last session's values (bumped, deloaded or adapted as its
 * progression settings and coaching signal say), else the preset's, with the
 * ramp, the saved warm-ups and the machine's weight stack applied. The draft's
 * set values are the plan. The web has no warm-up rounding setting, so saved
 * warm-ups round to the default plate or dumbbell step.
 */
export function resolveDraftExerciseTargets(
  exercise: WorkoutPlaybackExerciseDraft,
  history: DraftExerciseHistory,
  options: DraftTargetOptions
): DraftExerciseTargets {
  const unit = workoutWeightUnit(options.weightUnit);
  const config = draftExerciseConfig(exercise);
  const warmupConfigs = withWarmupScaling(
    [config],
    [exercise.equipment],
    {},
    options.inventory,
    unit
  );
  const warmupConfig = warmupConfigs?.[0] ?? config;
  if (exercise.progression_mode === 'triple') {
    return resolveTripleDraftExerciseTargets(
      exercise,
      history,
      options,
      unit,
      config,
      warmupConfig
    );
  }
  const sessionExercise: SetTargetExercise = {
    id: '0',
    exercise_id: exercise.exercise_id,
    sets: exercise.sets.map((set, index) => ({
      id: String(index),
      set_type: set.set_type ?? null,
      weight: null,
      reps: null,
      duration: null,
      distance: null,
    })),
  };
  const { plannedSetValues, exerciseConfigs } = keyLiveStartInputs(
    [sessionExercise],
    [
      exercise.sets.map((set) => ({
        weight: set.weight ?? null,
        reps: set.reps ?? null,
        duration: set.duration ?? null,
        distance: set.distance ?? null,
      })),
    ],
    [warmupConfig]
  );
  const sources: LiveAssumeSources = {
    plannedSetValues,
    exerciseConfigs,
    weightUnit: unit,
    workoutFormat: options.workoutFormat,
    coachingSignals:
      exercise.exercise_id != null
        ? { [exercise.exercise_id]: history.signal ?? null }
        : {},
  };
  const earlierSessions = history.earlierSessions ?? [];
  const adapted = snapTargetsToActiveGym(
    exercise,
    resolveLiveSetTargets(
      sessionExercise,
      history.previousSets,
      sources,
      earlierSessions
    ),
    unit,
    options.activeGym
  );
  const usual = snapTargetsToActiveGym(
    exercise,
    resolveLiveSetTargets(
      sessionExercise,
      history.previousSets,
      { ...sources, declinedAdaptive: { [sessionExercise.id]: true } },
      earlierSessions
    ),
    unit,
    options.activeGym
  );
  const clockDriven = options.workoutFormat !== 'standard';
  const rampActive = !clockDriven && isWeightRampActive(config.ramp_increment);
  return {
    exercise: withTargets(exercise, adapted, rampActive, clockDriven),
    usual: withTargets(exercise, usual, rampActive, clockDriven),
    adaptive: adapted.adaptive,
    engineIncrementKg: progressionIncrementKgFor(config, adapted.progression),
  };
}

/**
 * Append drop sets after the exercise's last working set with a weight
 * (warm-up and earlier drop sets are skipped), rounded in the lifter's
 * display unit. Weights stay editable like any other set.
 */
export function addDropSetsToWorkoutExercise(
  draft: WorkoutPlaybackDraft,
  exerciseIndex: number,
  weightUnit: 'kg' | 'lbs'
): WorkoutPlaybackDraft {
  const exercise = draft.exercises[exerciseIndex];
  if (!exercise) {
    return draft;
  }
  const baseSet = exercise.sets[findDropSetBaseIndex(exercise.sets)];
  if (!baseSet) {
    return draft;
  }
  const dropWeights = calculateDropSetWeightsKg(
    Number(baseSet.weight),
    weightUnit
  );

  const lastSet = exercise.sets[exercise.sets.length - 1];
  const newSets: WorkoutPlaybackSetDraft[] = dropWeights.map((w, idx) => ({
    set_number: exercise.sets.length + idx + 1,
    set_type: 'Drop Set',
    reps: lastSet?.reps ?? null,
    weight: w,
    duration: null,
    distance: null,
    rest_time: lastSet?.rest_time ?? DEFAULT_REST_SECONDS,
    notes: null,
    rpe: null,
    rir: null,
    completed: false,
    completed_at: null,
  }));

  const exercises = draft.exercises.map((currentExercise, index) => {
    if (index !== exerciseIndex) {
      return currentExercise;
    }
    return {
      ...currentExercise,
      sets: [...currentExercise.sets, ...newSets].map((set, setIndex) => ({
        ...set,
        set_number: setIndex + 1,
      })),
    };
  });

  return touchDraft({
    ...draft,
    exercises,
  });
}

export function removeWorkoutSetFromExercise(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer
): WorkoutPlaybackDraft {
  const exercise = draft.exercises[pointer.exerciseIndex];
  if (!exercise || exercise.sets.length <= 1) {
    return draft;
  }

  const exercises = draft.exercises.map((currentExercise, exerciseIndex) => {
    if (exerciseIndex !== pointer.exerciseIndex) {
      return currentExercise;
    }

    return {
      ...currentExercise,
      sets: currentExercise.sets
        .filter((_, setIndex) => setIndex !== pointer.setIndex)
        .map((set, setIndex) => ({
          ...set,
          set_number: setIndex + 1,
        })),
    };
  });

  const nextDraft: WorkoutPlaybackDraft = {
    ...draft,
    exercises,
  };

  if (nextDraft.active_exercise_index === pointer.exerciseIndex) {
    if (nextDraft.active_set_index > pointer.setIndex) {
      nextDraft.active_set_index -= 1;
    } else if (nextDraft.active_set_index === pointer.setIndex) {
      const remainingSets =
        nextDraft.exercises[pointer.exerciseIndex]?.sets.length ?? 0;
      nextDraft.active_set_index = Math.max(
        0,
        Math.min(pointer.setIndex, remainingSets - 1)
      );
    }
  }

  const nextPointer = getCurrentWorkoutSetPointer(nextDraft);
  const previousActiveExerciseIndex = draft.active_exercise_index;
  nextDraft.active_exercise_index = nextPointer.exerciseIndex;
  nextDraft.active_set_index = nextPointer.setIndex;

  if (nextDraft.rest_timer.target_exercise_index === pointer.exerciseIndex) {
    const targetSetIndex = nextDraft.rest_timer.target_set_index;

    if (targetSetIndex === pointer.setIndex) {
      nextDraft.rest_timer = {
        ...nextDraft.rest_timer,
        state: 'idle',
        remaining_seconds: nextDraft.rest_timer.duration_seconds,
        target_end_timestamp_ms: null,
        target_exercise_index: undefined,
        target_set_index: undefined,
      };
    } else if (
      typeof targetSetIndex === 'number' &&
      targetSetIndex > pointer.setIndex
    ) {
      nextDraft.rest_timer = {
        ...nextDraft.rest_timer,
        target_set_index: targetSetIndex - 1,
      };
    }
  }

  return syncActiveExerciseTiming(
    nextDraft,
    previousActiveExerciseIndex,
    nextPointer.exerciseIndex
  );
}

function getNextIncompletePointer(
  draft: WorkoutPlaybackDraft,
  fromPointer: WorkoutSetPointer
): WorkoutSetPointer | null {
  const pointers = listWorkoutSetPointers(draft);
  const currentIndex = getPointerIndex(pointers, fromPointer);
  if (currentIndex < 0) {
    return null;
  }

  for (let i = currentIndex + 1; i < pointers.length; i += 1) {
    const pointer = pointers[i];
    if (pointer && !getSetByPointer(draft, pointer)?.completed) {
      return pointer;
    }
  }

  for (let i = 0; i < currentIndex; i += 1) {
    const pointer = pointers[i];
    if (pointer && !getSetByPointer(draft, pointer)?.completed) {
      return pointer;
    }
  }

  return null;
}

/**
 * Switch one exercise between its adapted and usual sets ("use my usual").
 * Only sets not yet completed change; a completed set keeps what was done.
 */
export function setWorkoutAdaptiveDeclined(
  draft: WorkoutPlaybackDraft,
  exerciseIndex: number,
  declined: boolean
): WorkoutPlaybackDraft {
  const exercise = draft.exercises[exerciseIndex];
  const adaptive = exercise?.adaptive;
  if (!exercise || !adaptive || adaptive.declined === declined) return draft;
  const variant = declined ? adaptive.usual : adaptive.adapted;
  const sets = exercise.sets.map((set, index) => {
    const target = variant.sets[index];
    if (set.completed || !target) return set;
    return { ...set, weight: target.weight, reps: target.reps };
  });
  const exercises = draft.exercises.map((entry, index) =>
    index === exerciseIndex
      ? {
          ...entry,
          sets,
          ramp_base_weight: variant.ramp_base_weight,
          adaptive: { ...adaptive, declined },
        }
      : entry
  );
  return touchDraft({ ...draft, exercises });
}

/**
 * Swap the exercise at `exerciseIndex` for `exercise` in place, keeping its
 * position and notes. Mirrors mobile's `replaceExercise`: the
 * old sets described a different movement, so they reset to one default set
 * for the new exercise's modality, and the replaced exercise's progression
 * and ramp settings are dropped rather than applied to the new one.
 */
export function replaceExerciseInWorkoutDraft(
  draft: WorkoutPlaybackDraft,
  exerciseIndex: number,
  exercise: Exercise,
  options: {
    /**
     * Swap in the slot's backup: keep the planned sets when the movement is
     * measured the same way, and point the backup back at the original.
     */
    asBackup?: boolean;
  } = {}
): WorkoutPlaybackDraft {
  const current = draft.exercises[exerciseIndex];
  if (!current) return draft;
  const modality = resolveExerciseModality(
    exercise.modality,
    exercise.category
  );
  const defaultSet = defaultSetForModality(modality);
  const keepSets =
    options.asBackup === true &&
    modality === current.modality &&
    current.sets.length > 0;
  const replaced: WorkoutPlaybackExerciseDraft = {
    exercise_id: exercise.id,
    exercise_name: exercise.name,
    modality,
    load_convention: exercise.load_convention ?? null,
    image_url: firstExerciseImage(exercise.images),
    images: exercise.images ?? undefined,
    instructions: exercise.instructions ?? undefined,
    notes: current.notes,
    started_at: current.started_at,
    ended_at: current.ended_at,
    workout_plan_assignment_id: current.workout_plan_assignment_id,
    ramp_increment: null,
    ramp_base_weight: null,
    mechanic: exercise.mechanic ?? null,
    equipment: exercise.equipment ?? undefined,
    adaptive: null,
    suggest_variation: false,
    ...(options.asBackup
      ? {
          backup_exercise_id: current.exercise_id,
          backup_exercise_name: current.exercise_name,
        }
      : {}),
    round_sets_count: keepSets ? current.round_sets_count : 1,
    sets: keepSets
      ? current.sets.map((set) => ({
          ...set,
          completed: false,
          completed_at: null,
        }))
      : [
          {
            ...defaultSet,
            set_number: 1,
            set_type: defaultSet.set_type ?? 'Working Set',
            duration: defaultSet.duration ?? null,
            distance: null,
            rest_time: current.sets[0]?.rest_time ?? DEFAULT_REST_SECONDS,
            notes: null,
            rpe: null,
            completed: false,
            completed_at: null,
          },
        ],
  };
  const exercises = draft.exercises.map((entry, index) =>
    index === exerciseIndex ? replaced : entry
  );
  const isActive = draft.active_exercise_index === exerciseIndex;
  return touchDraft({
    ...draft,
    exercises,
    active_set_index: isActive ? 0 : draft.active_set_index,
  });
}

export function completeCurrentWorkoutSet(
  draft: WorkoutPlaybackDraft
): WorkoutPlaybackDraft {
  const currentPointer = getCurrentWorkoutSetPointer(draft);
  const currentSet = getSetByPointer(draft, currentPointer);
  if (!currentSet || currentSet.completed) {
    return draft;
  }

  let nextDraft = updateSetAtPointer(draft, currentPointer, (set) => ({
    ...set,
    completed: true,
    completed_at: new Date().toISOString(),
  }));

  const nextPointer = getNextIncompletePointer(nextDraft, currentPointer);
  if (!nextPointer) {
    return nextDraft;
  }

  nextDraft = setWorkoutPlaybackPointer(nextDraft, nextPointer);
  return nextDraft;
}

export function setWorkoutPlaybackRestTimer(
  draft: WorkoutPlaybackDraft,
  restTimer: WorkoutPlaybackRestTimer
): WorkoutPlaybackDraft {
  return touchDraft({ ...draft, rest_timer: restTimer });
}

function toNullableNumber(value: number | null | undefined): number | null {
  return value === undefined ? null : value;
}

function deriveExerciseDurationMinutes(
  exercise: WorkoutPlaybackExerciseDraft,
  nowMs: number = Date.now()
): number {
  const startMs = exercise.started_at ? Date.parse(exercise.started_at) : NaN;
  if (!Number.isNaN(startMs)) {
    const endMs = exercise.ended_at ? Date.parse(exercise.ended_at) : nowMs;
    if (!Number.isNaN(endMs) && endMs >= startMs) {
      return (endMs - startMs) / 60000;
    }
  }

  return setsDurationMinutes(exercise.sets);
}

export function addRoundToWorkoutDraft(
  draft: WorkoutPlaybackDraft
): WorkoutPlaybackDraft {
  const exercises = draft.exercises.map((exercise) => {
    const roundSetsCount = Math.max(1, exercise.round_sets_count || 1);
    const templateSets = exercise.sets.slice(-roundSetsCount);
    const fallbackSet: WorkoutPlaybackSetDraft = {
      set_number: 1,
      set_type: 'Working Set',
      reps: 10,
      weight: 0,
      duration: null,
      distance: null,
      rest_time: null,
      notes: null,
      rpe: null,
      completed: false,
      completed_at: null,
    };

    const sources = templateSets.length > 0 ? templateSets : [fallbackSet];
    const newSets: WorkoutPlaybackSetDraft[] = sources.map((set, idx) => ({
      ...set,
      set_number: exercise.sets.length + idx + 1,
      completed: false,
      completed_at: null,
    }));

    return {
      ...exercise,
      sets: [...exercise.sets, ...newSets],
    };
  });

  const nextRounds = (draft.interval_rounds_completed ?? 0) + 1;

  return touchDraft({
    ...draft,
    exercises,
    interval_rounds_completed: nextRounds,
  });
}

export function decrementRoundFromWorkoutDraft(
  draft: WorkoutPlaybackDraft
): WorkoutPlaybackDraft {
  const currentRounds = draft.interval_rounds_completed ?? 0;
  if (currentRounds <= 0) return draft;

  const exercises = draft.exercises.map((exercise) => {
    const roundSetsCount = Math.max(1, exercise.round_sets_count || 1);
    if (exercise.sets.length > roundSetsCount) {
      return {
        ...exercise,
        sets: exercise.sets.slice(0, -roundSetsCount),
      };
    }
    return exercise;
  });

  const nextDraft: WorkoutPlaybackDraft = {
    ...draft,
    exercises,
    interval_rounds_completed: Math.max(0, currentRounds - 1),
  };

  const nextPointer = getCurrentWorkoutSetPointer(nextDraft);
  nextDraft.active_exercise_index = nextPointer.exerciseIndex;
  nextDraft.active_set_index = nextPointer.setIndex;

  return touchDraft(nextDraft);
}

function buildSessionExercisesFromDraft(
  draft: WorkoutPlaybackDraft,
  timezone: string
): CreatePresetSessionRequest['exercises'] {
  const exercises = draft.exercises
    .map((exercise, exerciseIndex) => {
      const completedSets = exercise.sets.filter((set) => set.completed);
      if (completedSets.length === 0) {
        return null;
      }

      let entryTime: string | null = null;
      const startTimestamp = draft.started_at;
      if (startTimestamp) {
        try {
          const hm = instantHourMinute(startTimestamp, timezone);
          entryTime = `${String(hm.hour).padStart(2, '0')}:${String(hm.minute).padStart(2, '0')}`;
        } catch (e) {
          console.error('Failed to parse draft started_at:', e);
        }
      }

      return {
        // Resumed drafts carry the persisted child-entry id so the finish
        // update reconciles rows in place; fresh drafts omit it.
        ...(exercise.entry_id ? { id: exercise.entry_id } : {}),
        exercise_id: exercise.exercise_id,
        sort_order: exerciseIndex,
        duration_minutes: deriveExerciseDurationMinutes(exercise),
        notes: exercise.notes ?? null,
        entry_time: entryTime,
        workout_plan_assignment_id: exercise.workout_plan_assignment_id ?? null,
        sets: completedSets.map((set, setIndex) => ({
          // A resumed set keeps its stored row (and so its side) on finish.
          ...(set.id != null ? { id: set.id } : {}),
          set_number: setIndex + 1,
          set_type: set.set_type ?? null,
          reps: toNullableNumber(set.reps),
          weight: toNullableNumber(set.weight),
          duration: toNullableNumber(set.duration),
          distance: toNullableNumber(set.distance),
          rest_time: toNullableNumber(set.rest_time),
          notes: set.notes ?? null,
          rpe: toNullableNumber(set.rpe),
          rir: toNullableNumber(set.rir),
          // Sent only for a set that has one, as older servers refuse the key.
          ...(set.side ? { side: set.side } : {}),
          // `?? null` also covers persisted drafts that predate the field.
          completed_at: set.completed_at ?? null,
          // Web playback makes no PR claims — drafts never carry PRs, and the
          // server owns PR detection. Always false on create.
          is_pr: false,
        })),
      };
    })
    .filter((exercise): exercise is NonNullable<typeof exercise> => !!exercise);
  return exercises;
}

export function buildPresetSessionCreateRequestFromDraft(
  draft: WorkoutPlaybackDraft,
  timezone: string
): CreatePresetSessionRequest {
  const exercises = buildSessionExercisesFromDraft(draft, timezone);

  const primaryPlanAssignmentId =
    draft.workout_plan_assignment_id ||
    draft.exercises.find((e) => e.workout_plan_assignment_id)
      ?.workout_plan_assignment_id ||
    null;

  const numericPresetId =
    draft.preset_id && !Number.isNaN(Number(draft.preset_id))
      ? Number(draft.preset_id)
      : null;

  const activityDetails: NonNullable<
    CreatePresetSessionRequest['activity_details']
  > = [];
  if (draft.workout_format && draft.workout_format !== 'standard') {
    const elapsedSeconds = draft.started_at
      ? Math.max(
          0,
          Math.floor((Date.now() - Date.parse(draft.started_at)) / 1000)
        )
      : 0;

    let scoreType: 'time' | 'rounds_reps' | 'total_reps' | 'completion' =
      'completion';
    if (draft.workout_format === 'amrap') {
      scoreType = 'rounds_reps';
    } else if (draft.workout_format === 'for_time') {
      scoreType = 'time';
    } else if (
      draft.workout_format === 'emom' ||
      draft.workout_format === 'tabata'
    ) {
      scoreType = 'rounds_reps';
    }

    activityDetails.push({
      provider_name: 'sparky',
      detail_type: 'wod_score',
      detail_data: {
        workout_format: draft.workout_format,
        time_cap_seconds: draft.time_cap_seconds ?? null,
        score_type: scoreType,
        rounds_completed: draft.interval_rounds_completed ?? 0,
        reps_completed: draft.interval_reps_completed ?? 0,
        elapsed_seconds: elapsedSeconds,
        status: draft.interval_status ?? 'rx',
        scaling_notes: draft.interval_scaling_notes ?? null,
      },
    });
  }

  return {
    workout_preset_id: numericPresetId,
    name: draft.name,
    description: draft.description,
    notes: draft.notes,
    location: draft.location?.trim().slice(0, 255) || null,
    entry_date: draft.entry_date,
    source: draft.source,
    exercises,
    workoutPlanAssignmentId: primaryPlanAssignmentId,
    // #1995 phase 1: the web player saves once, at the end, so the created
    // session is born finished and derives completed/partial from its sets.
    finished_at: nowIso(),
    activity_details: activityDetails.length > 0 ? activityDetails : undefined,
  };
}

/**
 * The finish payload for a session resumed from the server (#1995 phase 1).
 * Reuses the same exercise mapping as the create builder, adds the persisted
 * child ids it carries, and presents the last-seen revision so a concurrent
 * edit from another device is refused with 409 instead of overwritten.
 */
export function buildPresetSessionUpdateRequestFromDraft(
  draft: WorkoutPlaybackDraft,
  timezone: string
): UpdatePresetSessionRequest {
  const update: UpdatePresetSessionRequest = {
    notes: draft.notes,
    exercises: buildSessionExercisesFromDraft(draft, timezone),
    finished_at: nowIso(),
  };
  if (draft.revision != null) {
    update.revision = Number(draft.revision);
  }
  return update;
}

/**
 * Rebuilds a playable draft from a saved session (#1995 phase 1), so a
 * partial workout can be resumed in the player. Sets already checked off
 * keep their completion timestamps; the pointer lands on the first
 * incomplete set.
 */
export function createWorkoutPlaybackDraftFromSession(
  session: PresetSessionResponse
): WorkoutPlaybackDraft | null {
  const createdAt = nowIso();
  const exercises: WorkoutPlaybackExerciseDraft[] = (
    session.exercises ?? []
  ).map((exercise, exerciseIndex) => ({
    entry_id: exercise.id,
    exercise_id: exercise.exercise_id ?? null,
    exercise_name:
      exercise.exercise_snapshot?.name ??
      (exercise as { name?: string | null }).name ??
      `Exercise ${exerciseIndex + 1}`,
    image_url: firstExerciseImage(
      (exercise as { image_url?: string | null }).image_url
    ),
    load_convention: exercise.exercise_snapshot?.load_convention ?? null,
    notes: exercise.notes ?? null,
    started_at: null,
    ended_at: null,
    workout_plan_assignment_id: exercise.workout_plan_assignment_id ?? null,
    sets: (exercise.sets ?? []).map((set, setIndex) => ({
      id: set.id,
      side: set.side ?? null,
      set_number: set.set_number ?? setIndex + 1,
      set_type: set.set_type ?? 'Working Set',
      reps: set.reps ?? null,
      weight: set.weight ?? null,
      duration: set.duration ?? null,
      distance: set.distance ?? null,
      rest_time: set.rest_time ?? DEFAULT_REST_SECONDS,
      notes: set.notes ?? null,
      rpe: set.rpe ?? null,
      rir: (set as { rir?: number | null }).rir ?? null,
      completed: set.completed_at != null,
      completed_at: set.completed_at ?? null,
    })),
    round_sets_count: Math.max(1, (exercise.sets ?? []).length),
  }));

  if (exercises.length === 0) {
    return null;
  }

  const firstCompletedAt = exercises
    .flatMap((exercise) => exercise.sets)
    .map((set) => set.completed_at)
    .filter((value): value is string => value != null)
    .sort()[0];

  const draft: WorkoutPlaybackDraft = {
    version: 1,
    preset_id: String(session.workout_preset_id ?? ''),
    name: session.name,
    description: session.description ?? null,
    entry_date: session.entry_date ?? new Date().toISOString().slice(0, 10),
    notes: session.notes ?? null,
    location: session.location ?? null,
    source: 'sparky',
    workout_format: 'standard',
    active_exercise_index: 0,
    active_set_index: 0,
    rest_timer: DEFAULT_REST_TIMER,
    exercises,
    // The elapsed clock keeps the original start when any set was already
    // checked off, so a resumed session doesn't look brand new.
    started_at: firstCompletedAt ?? createdAt,
    updated_at: createdAt,
    session_id: session.id,
    revision: session.revision ?? 1,
  };

  const pointer = fallbackPointer(draft);
  draft.active_exercise_index = pointer.exerciseIndex;
  draft.active_set_index = pointer.setIndex;

  return draft;
}

/**
 * Rebuild a draft after its exercise list changed, moving the active set and
 * the rest timer's target along with their exercises. `map` gives each old
 * exercise index its new one, or null when that exercise is gone.
 */
function withRemappedExercises(
  draft: WorkoutPlaybackDraft,
  exercises: WorkoutPlaybackExerciseDraft[],
  map: (oldIndex: number) => number | null
): WorkoutPlaybackDraft {
  const rest = draft.rest_timer;
  const restTarget =
    rest.target_exercise_index === undefined
      ? undefined
      : map(rest.target_exercise_index);
  const next: WorkoutPlaybackDraft = {
    ...draft,
    exercises,
    rest_timer:
      restTarget === null
        ? {
            ...rest,
            target_exercise_index: undefined,
            target_set_index: undefined,
          }
        : { ...rest, target_exercise_index: restTarget },
  };
  if (
    restTarget === null &&
    next.rest_timer.state !== 'idle' &&
    isWorkoutPlaybackComplete(next)
  ) {
    // The rest was before a set that is gone and nothing is left to do.
    next.rest_timer = {
      ...next.rest_timer,
      state: 'idle',
      remaining_seconds: next.rest_timer.duration_seconds,
      target_end_timestamp_ms: null,
    };
  }
  const active = map(draft.active_exercise_index);
  if (active !== null) {
    next.active_exercise_index = active;
  } else {
    const firstOpen =
      listWorkoutSetPointers(next).find(
        (pointer) => !getSetByPointer(next, pointer)?.completed
      ) ?? fallbackPointer(next);
    next.active_exercise_index = firstOpen.exerciseIndex;
    next.active_set_index = firstOpen.setIndex;
  }
  return touchDraft(next);
}

/**
 * Add an exercise to the end of a workout in progress. When every set so far
 * is done, the player moves on to the new exercise.
 */
export function appendExerciseToWorkoutDraft(
  draft: WorkoutPlaybackDraft,
  exercise: Exercise
): WorkoutPlaybackDraft {
  const template = createWorkoutPlaybackDraftFromExercise(
    exercise,
    draft.entry_date
  ).exercises[0];
  if (!template) return draft;
  // Not started yet: its time (and so its calories) starts when the player
  // reaches it, not when it was added.
  const added = { ...template, started_at: null, ended_at: null };
  const exercises = [...draft.exercises, added];
  const next = withRemappedExercises(draft, exercises, (index) => index);
  const current = getSetByPointer(next, getCurrentWorkoutSetPointer(next));
  if (current && !current.completed) return next;
  return setWorkoutPlaybackPointer(next, {
    exerciseIndex: exercises.length - 1,
    setIndex: 0,
  });
}

/** Remove an exercise from a workout in progress (never the last one). */
export function removeExerciseFromWorkoutDraft(
  draft: WorkoutPlaybackDraft,
  exerciseIndex: number
): WorkoutPlaybackDraft {
  if (draft.exercises.length <= 1 || !draft.exercises[exerciseIndex]) {
    return draft;
  }
  return withRemappedExercises(
    draft,
    draft.exercises.filter((_, index) => index !== exerciseIndex),
    (index) =>
      index === exerciseIndex ? null : index > exerciseIndex ? index - 1 : index
  );
}

/** Swap an exercise with its neighbour (`direction` -1 up, 1 down). */
export function moveExerciseInWorkoutDraft(
  draft: WorkoutPlaybackDraft,
  exerciseIndex: number,
  direction: -1 | 1
): WorkoutPlaybackDraft {
  const target = exerciseIndex + direction;
  const moving = draft.exercises[exerciseIndex];
  const other = draft.exercises[target];
  if (!moving || !other) return draft;
  const exercises = [...draft.exercises];
  exercises[exerciseIndex] = other;
  exercises[target] = moving;
  return withRemappedExercises(draft, exercises, (index) =>
    index === exerciseIndex ? target : index === target ? exerciseIndex : index
  );
}

/** Put a removed exercise back at its place (undo of a removal). */
export function insertExerciseIntoWorkoutDraft(
  draft: WorkoutPlaybackDraft,
  exerciseIndex: number,
  exercise: WorkoutPlaybackExerciseDraft
): WorkoutPlaybackDraft {
  const at = Math.min(Math.max(0, exerciseIndex), draft.exercises.length);
  const exercises = [...draft.exercises];
  exercises.splice(at, 0, exercise);
  return withRemappedExercises(draft, exercises, (index) =>
    index >= at ? index + 1 : index
  );
}

/**
 * Workout volume (sum of weight x reps, stored in kg) in the lifter's weight
 * unit, with that unit, e.g. "1234.5 lbs".
 */
export function formatWorkoutVolume(volumeKg: number, weightUnit: WeightUnit) {
  const isPounds = weightUnit === 'lbs' || weightUnit === 'st_lbs';
  const value = isPounds ? kgToLbs(volumeKg) : volumeKg;
  return `${Number(value.toFixed(1))} ${isPounds ? 'lbs' : 'kg'}`;
}

/**
 * Put a removed set back where it was (the undo of
 * `removeWorkoutSetFromExercise`). Does nothing when the exercise at that
 * index is no longer the one the set came from.
 */
export function restoreRemovedWorkoutSet(
  draft: WorkoutPlaybackDraft,
  pointer: WorkoutSetPointer,
  exerciseId: string | null,
  set: WorkoutPlaybackSetDraft
): WorkoutPlaybackDraft {
  const exercise = draft.exercises[pointer.exerciseIndex];
  if (!exercise || exercise.exercise_id !== exerciseId) {
    return draft;
  }
  const sets = [...exercise.sets];
  const at = Math.min(pointer.setIndex, sets.length);
  sets.splice(at, 0, set);
  // Sets after the restored one moved down a place; so do the active set and
  // a rest aimed at one of them.
  const shift = (index: number | undefined) =>
    index !== undefined && index >= at ? index + 1 : index;
  const sameExercise = (index: number | undefined) =>
    index === pointer.exerciseIndex;
  return touchDraft({
    ...draft,
    active_set_index: sameExercise(draft.active_exercise_index)
      ? (shift(draft.active_set_index) ?? 0)
      : draft.active_set_index,
    rest_timer: sameExercise(draft.rest_timer.target_exercise_index)
      ? {
          ...draft.rest_timer,
          target_set_index: shift(draft.rest_timer.target_set_index),
        }
      : draft.rest_timer,
    exercises: draft.exercises.map((current, index) =>
      index === pointer.exerciseIndex
        ? {
            ...current,
            sets: sets.map((s, setIndex) => ({
              ...s,
              set_number: setIndex + 1,
            })),
          }
        : current
    ),
  });
}

/**
 * Add or take seconds off a running or paused rest (never below zero).
 */
export function adjustWorkoutPlaybackRest(
  draft: WorkoutPlaybackDraft,
  deltaSeconds: number,
  nowMs: number = Date.now()
): WorkoutPlaybackDraft {
  const timer = draft.rest_timer;
  if (timer.state === 'idle') {
    return draft;
  }
  const remaining = Math.max(
    0,
    getWorkoutPlaybackRestRemainingSeconds(timer, nowMs) + deltaSeconds
  );
  if (remaining === 0 && timer.state === 'paused') {
    // Nothing left to resume: end the rest rather than sit paused at 0:00.
    return setWorkoutPlaybackRestTimer(draft, {
      ...timer,
      state: 'idle',
      remaining_seconds: timer.duration_seconds,
      target_end_timestamp_ms: null,
      target_exercise_index: undefined,
      target_set_index: undefined,
    });
  }
  return setWorkoutPlaybackRestTimer(draft, {
    ...timer,
    remaining_seconds: remaining,
    target_end_timestamp_ms:
      timer.state === 'running' ? nowMs + remaining * 1000 : null,
  });
}

/**
 * A new private workout preset from a workout as it was played: its
 * exercises in their final order with their sets. Exercises no longer in the
 * library are left out.
 */
export function buildPresetCreateRequestFromDraft(
  draft: WorkoutPlaybackDraft,
  name: string
): WorkoutPresetCreateRequest {
  return {
    name,
    description: draft.description,
    is_public: false,
    workout_format: draft.workout_format ?? 'standard',
    time_cap_seconds: draft.time_cap_seconds ?? null,
    exercises: draft.exercises
      .filter(
        (
          exercise
        ): exercise is WorkoutPlaybackExerciseDraft & {
          exercise_id: string;
        } => exercise.exercise_id != null
      )
      .map((exercise, index) => ({
        exercise_id: exercise.exercise_id,
        sort_order: index,
        sets: exercise.sets.map((set, setIndex) => ({
          set_number: setIndex + 1,
          set_type: set.set_type ?? null,
          reps: toNullableNumber(set.reps),
          weight: toNullableNumber(set.weight),
          duration: toNullableNumber(set.duration),
          distance: toNullableNumber(set.distance),
          rest_time: toNullableNumber(set.rest_time),
        })),
      })),
  };
}
