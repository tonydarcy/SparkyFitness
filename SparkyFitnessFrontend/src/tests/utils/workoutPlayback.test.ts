import {
  buildPresetStartExercises,
  keyLiveStartInputs,
  liveExerciseConfigFromPreset,
  presetInventory,
  resolveLiveSetTargets,
  withWarmupScaling,
  type ExerciseCoachingSignal,
  type ExerciseRecentSessionSet,
  type WorkoutPresetResponse,
} from '@workspace/shared';
import type { WorkoutPreset } from '@/types/workout';
import type { Exercise } from '@/types/exercises';
import {
  addDropSetsToWorkoutExercise,
  setWorkoutAdaptiveDeclined,
  addWorkoutSetToExercise,
  clearWorkoutPlaybackDraftFromStorage,
  buildPresetSessionCreateRequestFromDraft,
  buildPresetSessionUpdateRequestFromDraft,
  completeCurrentWorkoutSet,
  createWorkoutPlaybackDraftFromExercise,
  createWorkoutPlaybackDraftFromSession,
  createWorkoutPlaybackDraftFromPreset,
  createWorkoutPlaybackRouteState,
  createWorkoutPlaybackRouteStateFromExercise,
  DEFAULT_REST_SECONDS,
  getCurrentWorkoutSetPointer,
  getWorkoutPlaybackStats,
  getWorkoutPlaybackRestRemainingSeconds,
  getWorkoutPlaybackDraftStorageKey,
  loadWorkoutPlaybackDraftFromStorage,
  removeWorkoutSetFromExercise,
  replaceExerciseInWorkoutDraft,
  saveWorkoutPlaybackDraftToStorage,
  setWorkoutPlaybackPointer,
  toggleWorkoutSetCompletion,
  updateWorkoutSetAtPointer,
  appendExerciseToWorkoutDraft,
  removeExerciseFromWorkoutDraft,
  moveExerciseInWorkoutDraft,
  insertExerciseIntoWorkoutDraft,
  restoreRemovedWorkoutSet,
  adjustWorkoutPlaybackRest,
  formatWorkoutVolume,
  setWorkoutPlaybackRestTimer,
  buildPresetCreateRequestFromDraft,
  mergeLoadAdjustments,
  resolveDraftExerciseTargets,
  type DraftExerciseHistory,
  type WorkoutPlaybackExerciseDraft,
} from '@/utils/workoutPlayback';

const createPresetFixture = (): WorkoutPreset =>
  ({
    id: 'preset-1',
    user_id: 'user-1',
    name: 'Upper Body',
    description: 'Push + Pull',
    exercises: [
      {
        exercise_id: 'exercise-1',
        exercise_name: 'Bench Press',
        sets: [
          { set_number: 1, reps: 8, weight: 80, rest_time: 90 },
          { set_number: 2, reps: 8, weight: 80, rest_time: 90 },
        ],
      },
      {
        exercise_id: 'exercise-2',
        exercise_name: 'Barbell Row',
        sets: [{ set_number: 1, reps: 10, weight: 60, rest_time: 90 }],
      },
    ],
  }) as unknown as WorkoutPreset;

/** One exercise's targets (#4172) for a standard workout. */
const targetsOf = (
  exercise: WorkoutPlaybackExerciseDraft,
  weightUnit = 'kg',
  history: DraftExerciseHistory = {},
  inventory: ReturnType<typeof presetInventory> | null = null
) =>
  resolveDraftExerciseTargets(exercise, history, {
    weightUnit,
    workoutFormat: 'standard',
    inventory,
  });

/** A prior session's sets as the stats API sends them. */
const session = (
  sets: [weight: number, reps: number, setType?: string][]
): ExerciseRecentSessionSet[] =>
  sets.map(([weight, reps, setType], index) => ({
    setNumber: index + 1,
    setType: setType ?? 'Working Set',
    weight,
    reps,
  }));

describe('workoutPlayback utils', () => {
  it('creates a local draft from a workout preset', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    expect(draft.name).toBe('Upper Body');
    expect(draft.entry_date).toBe('2026-04-27');
    expect(draft.exercises).toHaveLength(2);
    expect(draft.exercises[0]?.sets).toHaveLength(2);
    expect(
      draft.exercises
        .flatMap((exercise) => exercise.sets)
        .every((set) => !set.completed)
    ).toBe(true);
  });

  it('caps the sets built for an EMOM preset with a huge time cap', () => {
    const preset = {
      ...createPresetFixture(),
      workout_format: 'emom',
      time_cap_seconds: 2_000_000_000,
    } as unknown as WorkoutPreset;
    const draft = createWorkoutPlaybackDraftFromPreset(preset, '2026-04-27');

    expect(draft.exercises[0]?.sets).toHaveLength(200);
  });

  it('ignores a stray "[" or quote stored as a preset exercise image', () => {
    const base = createPresetFixture();
    const preset = {
      ...base,
      exercises: base.exercises.map((exercise, index) => ({
        ...exercise,
        image_url: index === 0 ? '[' : 'Bent_Over_Barbell_Row/0.jpg',
      })),
    } as WorkoutPreset;

    const draft = createWorkoutPlaybackDraftFromPreset(preset, '2026-04-27');

    expect(draft.exercises[0]?.image_url).toBeUndefined();
    expect(draft.exercises[1]?.image_url).toBe('Bent_Over_Barbell_Row/0.jpg');
  });

  it('keeps the equipment the preset API sends on each exercise', () => {
    // GET /api/workout-presets returns library equipment on the preset
    // exercise itself, with no nested `exercise` object. The plate
    // calculator in playback is offered only when this reaches the draft.
    const base = createPresetFixture();
    const preset = {
      ...base,
      exercises: base.exercises.map((exercise, index) => ({
        ...exercise,
        equipment: index === 0 ? ['Barbell'] : [],
      })),
    } as WorkoutPreset;

    const draft = createWorkoutPlaybackDraftFromPreset(preset, '2026-04-27');

    expect(draft.exercises[0]?.equipment).toEqual(['Barbell']);
    expect(draft.exercises[1]?.equipment).toEqual([]);
  });

  it('falls back to the nested exercise equipment when the preset has none', () => {
    const base = createPresetFixture();
    const preset = {
      ...base,
      exercises: base.exercises.map((exercise) => ({
        ...exercise,
        exercise: { equipment: ['EZ Bar'] },
      })),
    } as unknown as WorkoutPreset;

    const draft = createWorkoutPlaybackDraftFromPreset(preset, '2026-04-27');

    expect(draft.exercises[0]?.equipment).toEqual(['EZ Bar']);
  });

  it('builds a route state that carries the draft and return path', () => {
    const routeState = createWorkoutPlaybackRouteState(
      createPresetFixture(),
      '2026-04-27',
      'user-1',
      '/diary'
    );

    expect(routeState.returnTo).toBe('/diary');
    expect(routeState.ownerId).toBe('user-1');
    expect(routeState.draft?.entry_date).toBe('2026-04-27');
    expect(routeState.draft?.name).toBe('Upper Body');
  });

  it('creates a local draft from a single exercise', () => {
    const exercise = {
      id: 'ex-123',
      name: 'Bicep Curl',
      category: 'Strength',
      modality: 'weight_reps',
      images: ['https://example.com/bicep.png'],
      primary_muscles: ['biceps'],
      secondary_muscles: [],
      equipment: ['dumbbell'],
      instructions: [],
    } as unknown as Exercise;

    const draft = createWorkoutPlaybackDraftFromExercise(
      exercise,
      '2026-04-27'
    );

    expect(draft.name).toBe('Bicep Curl');
    expect(draft.preset_id).toBe('quick-exercise-ex-123');
    expect(draft.entry_date).toBe('2026-04-27');
    expect(draft.exercises).toHaveLength(1);
    expect(draft.exercises[0]?.exercise_id).toBe('ex-123');
    expect(draft.exercises[0]?.exercise_name).toBe('Bicep Curl');
    expect(draft.exercises[0]?.sets).toHaveLength(1);
    expect(draft.exercises[0]?.sets[0]?.reps).toBe(10);
    expect(draft.exercises[0]?.sets[0]?.completed).toBe(false);
  });

  it('builds a route state from a single exercise', () => {
    const exercise = {
      id: 'ex-123',
      name: 'Bicep Curl',
      category: 'Strength',
    } as unknown as Exercise;

    const routeState = createWorkoutPlaybackRouteStateFromExercise(
      exercise,
      '2026-04-27',
      'user-1',
      '/diary'
    );

    expect(routeState.returnTo).toBe('/diary');
    expect(routeState.ownerId).toBe('user-1');
    expect(routeState.draft?.name).toBe('Bicep Curl');
    expect(routeState.draft?.exercises[0]?.exercise_id).toBe('ex-123');
  });

  it("saves, loads, and clears a person's persisted draft by date", () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    saveWorkoutPlaybackDraftToStorage('user-1', draft);
    expect(
      window.localStorage.getItem(
        getWorkoutPlaybackDraftStorageKey('user-1', '2026-04-27')
      )
    ).not.toBeNull();

    const restored = loadWorkoutPlaybackDraftFromStorage(
      'user-1',
      '2026-04-27'
    );

    expect(restored?.preset_id).toBe('preset-1');
    expect(restored?.entry_date).toBe('2026-04-27');

    clearWorkoutPlaybackDraftFromStorage('user-1', '2026-04-27');
    expect(
      window.localStorage.getItem(
        getWorkoutPlaybackDraftStorageKey('user-1', '2026-04-27')
      )
    ).toBeNull();
  });

  it("never offers one person's draft to another on the same browser", () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    saveWorkoutPlaybackDraftToStorage('user-1', draft);

    expect(
      loadWorkoutPlaybackDraftFromStorage('user-2', '2026-04-27')
    ).toBeNull();
    clearWorkoutPlaybackDraftFromStorage('user-2', '2026-04-27');
    expect(
      loadWorkoutPlaybackDraftFromStorage('user-1', '2026-04-27')
    ).not.toBeNull();
  });

  it('ignores and removes drafts saved before they were kept per person', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    window.localStorage.setItem(
      'sparky.workoutPlaybackDraft.v1:2026-04-27',
      JSON.stringify(draft)
    );

    expect(
      loadWorkoutPlaybackDraftFromStorage('user-2', '2026-04-27')
    ).toBeNull();
    expect(
      window.localStorage.getItem('sparky.workoutPlaybackDraft.v1:2026-04-27')
    ).toBeNull();
  });

  it('stores and loads nothing without a person', () => {
    window.localStorage.clear();
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    saveWorkoutPlaybackDraftToStorage(null, draft);

    expect(window.localStorage.length).toBe(0);
    expect(loadWorkoutPlaybackDraftFromStorage(null, '2026-04-27')).toBeNull();
  });

  it('derives rest remaining from the target end timestamp', () => {
    expect(
      getWorkoutPlaybackRestRemainingSeconds(
        {
          state: 'running',
          duration_seconds: 90,
          remaining_seconds: 90,
          target_end_timestamp_ms: 1_030_000,
        },
        1_000_000
      )
    ).toBe(30);
  });

  it('marks the current set complete and advances the active pointer', () => {
    const initialDraft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    const nextDraft = completeCurrentWorkoutSet(initialDraft);
    const pointer = getCurrentWorkoutSetPointer(nextDraft);
    const stats = getWorkoutPlaybackStats(nextDraft);

    expect(nextDraft.exercises[0]?.sets[0]?.completed).toBe(true);
    expect(pointer).toEqual({ exerciseIndex: 0, setIndex: 1 });
    expect(stats.completedSets).toBe(1);
    expect(stats.totalSets).toBe(3);
  });

  it('builds grouped-session payload from completed sets only', () => {
    const initialDraft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    let nextDraft = toggleWorkoutSetCompletion(initialDraft, {
      exerciseIndex: 0,
      setIndex: 0,
    });
    nextDraft = toggleWorkoutSetCompletion(nextDraft, {
      exerciseIndex: 1,
      setIndex: 0,
    });

    const payload = buildPresetSessionCreateRequestFromDraft(nextDraft, 'UTC');

    expect(payload.name).toBe('Upper Body');
    expect(payload.source).toBe('sparky');
    expect(payload.exercises).toHaveLength(2);
    expect(payload.exercises?.[0]?.sets).toHaveLength(1);
    expect(payload.exercises?.[0]?.sets?.[0]?.set_number).toBe(1);
    expect(payload.exercises?.[1]?.sets).toHaveLength(1);
    // Web playback never claims a PR — the server owns detection.
    expect(payload.exercises?.[0]?.sets?.[0]?.is_pr).toBe(false);
    expect(payload.exercises?.[1]?.sets?.[0]?.is_pr).toBe(false);
  });

  it('carries programmed cardio duration and distance from preset to draft to payload', () => {
    const cardioPreset = {
      ...createPresetFixture(),
      exercises: [
        {
          exercise_id: 'exercise-3',
          exercise_name: 'Treadmill Run',
          sets: [
            {
              set_number: 1,
              reps: null,
              weight: null,
              duration: 1500,
              distance: 5.2,
              rest_time: 0,
            },
          ],
        },
      ],
    } as unknown as WorkoutPreset;

    const draft = createWorkoutPlaybackDraftFromPreset(
      cardioPreset,
      '2026-04-27'
    );
    expect(draft.exercises[0]?.sets[0]?.duration).toBe(1500);
    expect(draft.exercises[0]?.sets[0]?.distance).toBe(5.2);

    // An added set duplicates the last set's programmed effort too.
    const withAddedSet = addWorkoutSetToExercise(draft, 0);
    expect(withAddedSet.exercises[0]?.sets[1]?.distance).toBe(5.2);

    const completedDraft = toggleWorkoutSetCompletion(draft, {
      exerciseIndex: 0,
      setIndex: 0,
    });
    const payload = buildPresetSessionCreateRequestFromDraft(
      completedDraft,
      'UTC'
    );
    expect(payload.exercises?.[0]?.sets?.[0]?.duration).toBe(1500);
    expect(payload.exercises?.[0]?.sets?.[0]?.distance).toBe(5.2);
  });

  it('stamps completed_at on toggle-on and clears it on toggle-off', () => {
    const initialDraft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const pointer = { exerciseIndex: 0, setIndex: 0 };

    const before = Date.now();
    const checked = toggleWorkoutSetCompletion(initialDraft, pointer);
    const stamped = checked.exercises[0]?.sets[0]?.completed_at;
    expect(stamped).toBeTruthy();
    expect(Date.parse(stamped!)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(stamped!)).toBeLessThanOrEqual(Date.now());

    const unchecked = toggleWorkoutSetCompletion(checked, pointer);
    expect(unchecked.exercises[0]?.sets[0]?.completed).toBe(false);
    expect(unchecked.exercises[0]?.sets[0]?.completed_at).toBeNull();
  });

  it('stamps completed_at when auto-completing the current set', () => {
    const initialDraft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    const nextDraft = completeCurrentWorkoutSet(initialDraft);
    const set = nextDraft.exercises[0]?.sets[0];
    expect(set?.completed).toBe(true);
    expect(set?.completed_at).toBeTruthy();
  });

  it('emits completed_at in the grouped-session payload', () => {
    const initialDraft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    const nextDraft = toggleWorkoutSetCompletion(initialDraft, {
      exerciseIndex: 0,
      setIndex: 0,
    });
    const stamped = nextDraft.exercises[0]?.sets[0]?.completed_at;

    const payload = buildPresetSessionCreateRequestFromDraft(nextDraft, 'UTC');
    expect(payload.exercises?.[0]?.sets?.[0]?.completed_at).toBe(stamped);
  });

  it('emits null completed_at for persisted drafts that predate the field', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    // A legacy localStorage draft: sets marked completed but no completed_at.
    const legacyDraft = {
      ...draft,
      exercises: draft.exercises.map((exercise) => ({
        ...exercise,
        sets: exercise.sets.map((set) => {
          const { completed_at: _completedAt, ...rest } = set;
          return { ...rest, completed: true } as typeof set;
        }),
      })),
    };

    const payload = buildPresetSessionCreateRequestFromDraft(
      legacyDraft,
      'UTC'
    );
    expect(payload.exercises?.[0]?.sets?.[0]?.completed_at).toBeNull();
  });

  it('tracks exercise timing when the active exercise changes', () => {
    const initialDraft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    const movedDraft = setWorkoutPlaybackPointer(initialDraft, {
      exerciseIndex: 1,
      setIndex: 0,
    });

    expect(movedDraft.exercises[0]?.started_at).toBeTruthy();
    expect(movedDraft.exercises[0]?.ended_at).toBeTruthy();
    expect(movedDraft.exercises[1]?.started_at).toBeTruthy();
    expect(movedDraft.exercises[1]?.ended_at).toBeNull();
  });

  it('uses exercise start/end timestamps for duration minutes', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    const completedDraft = {
      ...draft,
      exercises: draft.exercises.map((exercise, index) =>
        index === 0
          ? {
              ...exercise,
              started_at: '2026-04-27T10:00:00.000Z',
              ended_at: '2026-04-27T10:03:30.000Z',
              sets: exercise.sets.map((set) => ({
                ...set,
                completed: true,
              })),
            }
          : exercise
      ),
    };

    const payload = buildPresetSessionCreateRequestFromDraft(
      completedDraft,
      'UTC'
    );

    expect(payload.exercises?.[0]?.duration_minutes).toBeCloseTo(3.5, 5);
  });

  it('falls back to per-set duration and rest seconds without timestamps', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    const completedDraft = {
      ...draft,
      exercises: draft.exercises.map((exercise, index) =>
        index === 0
          ? {
              ...exercise,
              started_at: null,
              ended_at: null,
              sets: exercise.sets.slice(0, 1).map((set) => ({
                ...set,
                duration: 90,
                rest_time: 60,
                completed: true,
              })),
            }
          : exercise
      ),
    };

    const payload = buildPresetSessionCreateRequestFromDraft(
      completedDraft,
      'UTC'
    );

    expect(payload.exercises?.[0]?.duration_minutes).toBeCloseTo(2.5, 5);
  });

  it('updates set fields and supports add/remove set editing', () => {
    const initialDraft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );

    let nextDraft = updateWorkoutSetAtPointer(
      initialDraft,
      { exerciseIndex: 0, setIndex: 0 },
      { reps: 12, weight: 85 }
    );
    nextDraft = addWorkoutSetToExercise(nextDraft, 0);

    expect(nextDraft.exercises[0]?.sets).toHaveLength(3);
    expect(nextDraft.exercises[0]?.sets[0]?.reps).toBe(12);
    expect(nextDraft.exercises[0]?.sets[0]?.weight).toBe(85);

    nextDraft = removeWorkoutSetFromExercise(nextDraft, {
      exerciseIndex: 0,
      setIndex: 2,
    });
    expect(nextDraft.exercises[0]?.sets).toHaveLength(2);
  });

  it('appends drop sets from the last working set, rounded in the display unit', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const kg = addDropSetsToWorkoutExercise(draft, 0, 'kg');
    const drops = kg.exercises[0]!.sets.slice(2);
    expect(drops.map((set) => set.set_type)).toEqual([
      'Drop Set',
      'Drop Set',
      'Drop Set',
    ]);
    expect(drops.map((set) => set.weight)).toEqual([64, 51.25, 41]);
    expect(kg.exercises[0]!.sets.map((set) => set.set_number)).toEqual([
      1, 2, 3, 4, 5,
    ]);

    // Adding again drops from the working weight, not the last drop set.
    const twice = addDropSetsToWorkoutExercise(kg, 0, 'kg');
    expect(twice.exercises[0]!.sets[5]!.weight).toBe(64);

    const lbs = addDropSetsToWorkoutExercise(draft, 0, 'lbs');
    const lbWeights = lbs.exercises[0]!.sets.slice(2).map(
      (set) => Math.round((Number(set.weight) / 0.45359237) * 10) / 10
    );
    // 80 kg ≈ 176.4 lb → 141.1 → 112.9 → 90.3, each snapped to 2.5 lb.
    expect(lbWeights).toEqual([140, 112.5, 90]);
  });

  describe('on a machine with a weight stack (#3990)', () => {
    // 4 kg steps from 4 to 24, then 5 kg steps up to 109.
    const latMachine = {
      id: 'machine-1',
      name: 'Lat pulldown',
      label: null,
      brand: null,
      notes: null,
      weight_stack: {
        unit: 'kg' as const,
        ranges: [
          { from: 4, step: 4, to: 24 },
          { from: 29, step: 5, to: 109 },
        ],
        add_ons: [],
      },
    };
    const latDraft = (ramp: number | null, weights: number[]) =>
      createWorkoutPlaybackDraftFromPreset(
        {
          id: 'preset-lat',
          user_id: 'user-1',
          name: 'Back',
          exercises: [
            {
              exercise_id: 'exercise-1',
              exercise_name: 'Lat pulldown',
              ramp_increment: ramp,
              machine: latMachine,
              sets: weights.map((weight, i) => ({
                set_number: i + 1,
                reps: 10,
                rest_time: 90,
                weight,
              })),
            },
          ],
        } as unknown as WorkoutPreset,
        '2026-12-11'
      ).exercises[0]!;

    it('puts planned weights on the nearest weight the machine has', () => {
      const snapped = targetsOf(latDraft(null, [32, 31])).exercise;
      expect(snapped.sets.map((s) => s.weight)).toEqual([34, 29]);
      const onStack = latDraft(null, [34, 39]);
      expect(targetsOf(onStack).exercise).toBe(onStack);
    });

    it('only lowers warm-up and drop sets onto the stack', () => {
      const draft = latDraft(null, [32, 32]);
      const withTypes = {
        ...draft,
        sets: draft.sets.map((set, i) => ({
          ...set,
          set_type: i === 1 ? 'Drop Set' : set.set_type,
        })),
      };
      // 32 lies between 29 and 34: the working set takes the nearer 34, the
      // drop set goes down to 29.
      expect(targetsOf(withTypes).exercise.sets.map((s) => s.weight)).toEqual([
        34, 29,
      ]);
    });

    it('ramps from the snapped first working set along the stack', () => {
      const ramped = targetsOf(latDraft(2.5, [32, 32, 32])).exercise;
      expect(ramped.sets.map((s) => s.weight)).toEqual([34, 39, 44]);
    });
  });

  describe('the per-set ramp in the targets', () => {
    const LB = 0.45359237;
    const rampPreset = (
      ramp: number | null,
      sets: { set_type?: string; weight: number | null }[]
    ): WorkoutPreset =>
      ({
        id: 'preset-ramp',
        user_id: 'user-1',
        name: 'Bench',
        exercises: [
          {
            exercise_id: 'exercise-1',
            exercise_name: 'Bench Press',
            ramp_increment: ramp,
            sets: sets.map((set, i) => ({
              set_number: i + 1,
              reps: 5,
              rest_time: 90,
              ...set,
            })),
          },
        ],
      }) as unknown as WorkoutPreset;
    const ramp = (exercise: WorkoutPlaybackExerciseDraft, unit = 'kg') =>
      targetsOf(exercise, unit).exercise;
    const rampedLbs = (preset: WorkoutPreset, unit = 'lbs') =>
      ramp(
        createWorkoutPlaybackDraftFromPreset(preset, '2026-09-25')
          .exercises[0]!,
        unit
      ).sets.map((set) =>
        set.weight == null ? null : Math.round((set.weight / LB) * 100) / 100
      );

    it('carries ramp_increment from the preset onto the draft', () => {
      const draft = createWorkoutPlaybackDraftFromPreset(
        rampPreset(4.54, [{ weight: 80 }]),
        '2026-09-25'
      );
      expect(draft.exercises[0]!.ramp_increment).toBe(4.54);
    });

    it('ramps 185 lb by +10 lb to 185 / 195 / 205', () => {
      expect(
        rampedLbs(
          rampPreset(4.54, [
            { weight: 83.91 },
            { weight: 83.91 },
            { weight: 83.91 },
          ])
        )
      ).toEqual([184.99, 195, 205]);
    });

    it('ramps down with a negative increment', () => {
      expect(
        rampedLbs(
          rampPreset(-4.54, [
            { weight: 185 * LB },
            { weight: null },
            { weight: null },
          ])
        )
      ).toEqual([185, 175, 165]);
    });

    it('skips warm-up and drop sets, which neither ramp nor seed the base', () => {
      const exercise = ramp(
        createWorkoutPlaybackDraftFromPreset(
          rampPreset(5, [
            { set_type: 'Warm-up', weight: 40 },
            { set_type: 'Working Set', weight: 100 },
            { set_type: 'Working Set', weight: 100 },
            { set_type: 'Drop Set', weight: 80 },
          ]),
          '2026-09-25'
        ).exercises[0]!
      );
      expect(exercise.sets.map((set) => set.weight)).toEqual([
        40, 100, 105, 80,
      ]);
    });

    it('continues the ramp when a set is added mid-workout', () => {
      const draft = createWorkoutPlaybackDraftFromPreset(
        rampPreset(2, [{ weight: 10 }, { weight: 10 }]),
        '2026-09-25'
      );
      const ramped = {
        ...draft,
        exercises: [ramp(draft.exercises[0]!)],
      };
      // A heavier set 1 typed today doesn't move the ramp.
      const typed = updateWorkoutSetAtPointer(
        ramped,
        { exerciseIndex: 0, setIndex: 0 },
        { weight: 20 }
      );
      const added = addWorkoutSetToExercise(typed, 0, 'kg');
      expect(added.exercises[0]!.sets.map((set) => set.weight)).toEqual([
        20, 12, 14,
      ]);
    });

    it('copies the set above when adding without a ramp base or unit', () => {
      const draft = createWorkoutPlaybackDraftFromPreset(
        rampPreset(2, [{ weight: 10 }, { weight: 12 }]),
        '2026-09-25'
      );
      // Never ramped (e.g. a draft opened before this change): copy.
      expect(
        addWorkoutSetToExercise(draft, 0, 'kg').exercises[0]!.sets[2]!.weight
      ).toBe(12);
      // Ramped, but no unit passed (interval rounds): copy.
      const ramped = {
        ...draft,
        exercises: [ramp(draft.exercises[0]!)],
      };
      expect(
        addWorkoutSetToExercise(ramped, 0).exercises[0]!.sets[2]!.weight
      ).toBe(12);
    });

    it('adds a drop set after a drop set without ramping it', () => {
      const draft = createWorkoutPlaybackDraftFromPreset(
        rampPreset(5, [
          { weight: 100 },
          { weight: 100 },
          { set_type: 'Drop Set', weight: 80 },
        ]),
        '2026-09-25'
      );
      const ramped = {
        ...draft,
        exercises: [ramp(draft.exercises[0]!)],
      };
      expect(
        addWorkoutSetToExercise(ramped, 0, 'kg').exercises[0]!.sets[3]!.weight
      ).toBe(80);
    });

    it('returns the same exercise when the ramp is off', () => {
      const exercise = createWorkoutPlaybackDraftFromPreset(
        rampPreset(null, [{ weight: 100 }, { weight: 100 }]),
        '2026-09-25'
      ).exercises[0]!;
      expect(ramp(exercise)).toBe(exercise);
    });
  });

  it('sends per-set RIR and the trimmed gym location, never the stopwatch', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const withRir = updateWorkoutSetAtPointer(
      { ...draft, location: 'Home Gym' },
      { exerciseIndex: 0, setIndex: 0 },
      { rir: 2, timer_started_at_ms: 123 }
    );
    // Only completed sets are sent.
    const completed = toggleWorkoutSetCompletion(withRir, {
      exerciseIndex: 0,
      setIndex: 0,
    });
    const payload = buildPresetSessionCreateRequestFromDraft(completed, 'UTC');
    expect(payload.location).toBe('Home Gym');
    expect(payload.exercises?.[0]?.sets?.[0]?.rir).toBe(2);
    expect(payload.exercises?.[0]?.sets?.[0]).not.toHaveProperty(
      'timer_started_at_ms'
    );
  });
});

describe('replaceExerciseInWorkoutDraft', () => {
  const dumbbellPress = {
    id: 'exercise-9',
    name: 'Dumbbell Press',
    category: 'strength',
    modality: 'weight_reps',
    images: ['db.png'],
    instructions: ['Press.'],
    primary_muscles: ['chest'],
    secondary_muscles: [],
    equipment: ['dumbbell'],
    force: null,
    level: null,
    mechanic: null,
  } as Exercise;

  it('swaps in a backup with the same sets and points back at the original', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const original = draft.exercises[0]!;
    const next = replaceExerciseInWorkoutDraft(draft, 0, dumbbellPress, {
      asBackup: true,
    });
    const swapped = next.exercises[0]!;
    expect(swapped.exercise_id).toBe('exercise-9');
    if (original.modality === 'weight_reps') {
      expect(swapped.sets.map((set) => [set.reps, set.weight])).toEqual(
        original.sets.map((set) => [set.reps, set.weight])
      );
    }
    expect(swapped.backup_exercise_id).toBe(original.exercise_id);
    expect(swapped.backup_exercise_name).toBe(original.exercise_name);
  });

  it('swaps the exercise in place and resets its sets', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const next = replaceExerciseInWorkoutDraft(draft, 0, dumbbellPress);

    expect(next.exercises).toHaveLength(2);
    expect(next.exercises[0]).toMatchObject({
      exercise_id: 'exercise-9',
      exercise_name: 'Dumbbell Press',
      image_url: 'db.png',
      instructions: ['Press.'],
      ramp_increment: null,
    });
    expect(next.exercises[0]?.sets).toHaveLength(1);
    expect(next.exercises[0]?.sets[0]).toMatchObject({
      reps: 10,
      weight: null,
      completed: false,
      rest_time: 90,
    });
    expect(next.exercises[1]).toBe(draft.exercises[1]);
    expect(next.active_exercise_index).toBe(0);
    expect(next.active_set_index).toBe(0);
  });

  it('uses a timed set for a duration exercise', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const plank = {
      ...dumbbellPress,
      id: 'plank',
      name: 'Plank',
      modality: 'duration',
    } as Exercise;
    const next = replaceExerciseInWorkoutDraft(draft, 1, plank);
    expect(next.exercises[1]?.modality).toBe('duration');
    expect(next.exercises[1]?.sets[0]).toMatchObject({
      reps: null,
      duration: null,
    });
  });

  it('ignores an index outside the workout', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    expect(replaceExerciseInWorkoutDraft(draft, 5, dumbbellPress)).toBe(draft);
  });
});

describe('adaptive coaching in the targets (#1560)', () => {
  const signal = (
    overrides: Partial<ExerciseCoachingSignal>
  ): ExerciseCoachingSignal => ({
    exercise_id: 'exercise-1',
    last_performed_date: '2026-04-20',
    days_since_last_performed: 7,
    last_difficulty: null,
    last_pain: null,
    too_easy_streak: 0,
    too_hard_streak: 0,
    pain_streak: 0,
    avg_rpe: null,
    avg_rir: null,
    sessions_in_variation_window: 0,
    ...overrides,
  });
  const pain = signal({ last_pain: 'exercise' });

  it('lightens working sets, rounding to a loadable step, and keeps the usual', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const exercise = {
      ...draft.exercises[0]!,
      sets: [
        { ...draft.exercises[0]!.sets[0]!, set_type: 'Warm-up', weight: 40 },
        ...draft.exercises[0]!.sets,
      ],
    };
    const targets = targetsOf(exercise, 'kg', { signal: pain });
    expect(targets.adaptive.reason).toBe('pain_reported');
    // The saved warm-up follows the lighter working weight (40 of 80 -> 35).
    expect(targets.exercise.sets.map((set) => set.weight)).toEqual([
      35, 70, 70,
    ]);
    expect(targets.usual.sets.map((set) => set.weight)).toEqual([40, 80, 80]);
  });

  it('adds a step for a "too easy" increase and rounds lbs in pounds', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    // The step goes onto last session's weights, as on mobile.
    const up = targetsOf(draft.exercises[0]!, 'kg', {
      previousSets: session([
        [80, 8],
        [80, 8],
      ]),
      signal: signal({ avg_rpe: 6 }),
    });
    expect(up.adaptive.reason).toBe('low_effort');
    expect(up.exercise.sets.map((set) => set.weight)).toEqual([82.5, 82.5]);
    expect(up.engineIncrementKg).toBeNull();
    const lbs = targetsOf(draft.exercises[0]!, 'lbs', { signal: pain });
    // 80 kg = 176.4 lb -> 90% = 158.7 -> 155 lb = 70.3068 kg
    expect(lbs.exercise.sets[0]!.weight).toBeCloseTo(70.3068, 3);
  });

  it('switches between usual and adapted sets, sparing completed ones', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const exercise = draft.exercises[0]!;
    const adaptedSets = exercise.sets.map((set) => ({ ...set, weight: 72.5 }));
    const withAdaptive = {
      ...draft,
      exercises: [
        {
          ...exercise,
          sets: [{ ...adaptedSets[0]!, completed: true }, adaptedSets[1]!],
          adaptive: {
            reason: 'pain_reported' as const,
            kind: 'reduce' as const,
            suggest_alternative: true,
            declined: false,
            usual: { sets: exercise.sets, ramp_base_weight: null },
            adapted: { sets: adaptedSets, ramp_base_weight: null },
          },
        },
        draft.exercises[1]!,
      ],
    };
    const usual = setWorkoutAdaptiveDeclined(withAdaptive, 0, true);
    expect(usual.exercises[0]!.sets.map((set) => set.weight)).toEqual([
      72.5, 80,
    ]);
    expect(usual.exercises[0]!.adaptive?.declined).toBe(true);
    const back = setWorkoutAdaptiveDeclined(usual, 0, false);
    expect(back.exercises[0]!.sets.map((set) => set.weight)).toEqual([
      72.5, 72.5,
    ]);
    expect(setWorkoutAdaptiveDeclined(back, 1, true)).toBe(back);
  });
});
describe('#1995 phase 1 resume lifecycle', () => {
  const buildResumedSession = (revision: number) =>
    ({
      type: 'preset',
      id: 'session-1',
      entry_date: '2026-11-10',
      workout_preset_id: 42,
      name: 'Evening Workout',
      description: null,
      notes: 'half done',
      location: null,
      source: 'sparky',
      status: 'partial',
      finished_at: '2026-11-10T18:00:00.000Z',
      revision,
      total_duration_minutes: 30,
      exercises: [
        {
          id: 'entry-1',
          exercise_id: 'exercise-1',
          exercise_snapshot: {
            name: 'Bench Press',
            load_convention: 'per_hand',
          },
          sets: [
            {
              id: 11,
              side: 'left',
              set_number: 1,
              reps: 8,
              weight: 80,
              completed_at: '2026-11-10T17:00:00.000Z',
            },
            { set_number: 2, reps: 8, weight: 80, completed_at: null },
          ],
        },
      ],
      activity_details: [],
    }) as unknown as Parameters<
      typeof createWorkoutPlaybackDraftFromSession
    >[0];

  it('seeds a resumable draft from the reopened response, carrying its fresh revision', () => {
    // The resume PUT bumps the server revision, so the draft must be
    // built from the reopened session (revision 5), not the stale
    // pre-update snapshot (revision 4).
    const draft = createWorkoutPlaybackDraftFromSession(buildResumedSession(5));
    expect(draft).not.toBeNull();
    expect(draft!.session_id).toBe('session-1');
    expect(draft!.revision).toBe(5);
    expect(draft!.started_at).toBe('2026-11-10T17:00:00.000Z');
    expect(draft!.exercises[0]!.sets[0]!.completed).toBe(true);
    expect(draft!.exercises[0]!.sets[1]!.completed).toBe(false);
  });

  it('keeps the stored set rows, sides and volume counting through a resume and finish', () => {
    const draft = createWorkoutPlaybackDraftFromSession(
      buildResumedSession(5)
    )!;
    expect(draft.exercises[0]!.load_convention).toBe('per_hand');
    expect(draft.exercises[0]!.sets[0]!.side).toBe('left');
    const update = buildPresetSessionUpdateRequestFromDraft(draft, 'UTC');
    const sets = (
      update.exercises as unknown as {
        sets: { id?: number; side?: string }[];
      }[]
    )[0]!.sets;
    expect(sets[0]).toMatchObject({ id: 11, side: 'left' });
  });

  it('presents the draft revision on the finish update so concurrent edits are refused, not overwritten', () => {
    const draft = createWorkoutPlaybackDraftFromSession(
      buildResumedSession(5)
    )!;
    const update = buildPresetSessionUpdateRequestFromDraft(draft, 'UTC');
    expect(update.revision).toBe(5);
    expect(update.finished_at).toEqual(expect.any(String));
    expect((update.exercises as unknown as { id?: string }[])[0]!.id).toBe(
      'entry-1'
    );
  });
});

describe('editing the exercise list mid-workout', () => {
  const start = () =>
    createWorkoutPlaybackDraftFromPreset(createPresetFixture(), '2026-04-27');

  it('moves the active exercise along when exercises are reordered', () => {
    const draft = setWorkoutPlaybackPointer(start(), {
      exerciseIndex: 1,
      setIndex: 0,
    });
    const moved = moveExerciseInWorkoutDraft(draft, 1, -1);
    expect(moved.exercises.map((e) => e.exercise_id)).toEqual([
      'exercise-2',
      'exercise-1',
    ]);
    expect(moved.active_exercise_index).toBe(0);
    expect(moveExerciseInWorkoutDraft(moved, 0, -1)).toBe(moved);
  });

  it('removes an exercise, keeps the last one, and undoes the removal', () => {
    const draft = start();
    const removed = draft.exercises[0];
    if (!removed) throw new Error('fixture has no exercise');
    const after = removeExerciseFromWorkoutDraft(draft, 0);
    expect(after.exercises.map((e) => e.exercise_id)).toEqual(['exercise-2']);
    expect(after.active_exercise_index).toBe(0);
    expect(removeExerciseFromWorkoutDraft(after, 0)).toBe(after);

    const undone = insertExerciseIntoWorkoutDraft(after, 0, removed);
    expect(undone.exercises.map((e) => e.exercise_id)).toEqual([
      'exercise-1',
      'exercise-2',
    ]);
  });

  it('adds an exercise and moves on to it once everything is done', () => {
    let draft = start();
    draft = {
      ...draft,
      exercises: draft.exercises.map((e) => ({
        ...e,
        sets: e.sets.map((set) => ({ ...set, completed: true })),
      })),
    };
    const added = appendExerciseToWorkoutDraft(draft, {
      id: 'exercise-3',
      name: 'Plank',
      category: 'strength',
    } as Exercise);
    expect(added.exercises).toHaveLength(3);
    expect(added.exercises[2]?.exercise_id).toBe('exercise-3');
    expect(added.active_exercise_index).toBe(2);
    expect(added.exercises[2]?.started_at).not.toBeNull();

    const notYet = appendExerciseToWorkoutDraft(start(), {
      id: 'exercise-4',
      name: 'Dip',
      category: 'strength',
    } as Exercise);
    expect(notYet.active_exercise_index).toBe(0);
    expect(notYet.exercises[2]?.started_at).toBeNull();
  });
});

describe('workout player undo, rest nudges and volume', () => {
  it('puts a removed set back where it was', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const pointer = { exerciseIndex: 0, setIndex: 0 };
    const removed = draft.exercises[0]?.sets[0];
    if (!removed) throw new Error('fixture has no set');
    const after = removeWorkoutSetFromExercise(draft, pointer);
    expect(after.exercises[0]?.sets).toHaveLength(1);

    const restored = restoreRemovedWorkoutSet(
      after,
      pointer,
      'exercise-1',
      removed
    );
    expect(restored.exercises[0]?.sets).toHaveLength(2);
    expect(restored.exercises[0]?.sets.map((s) => s.set_number)).toEqual([
      1, 2,
    ]);
    // The active set moves back down with the restored set.
    const onSecond = setWorkoutPlaybackPointer(draft, {
      exerciseIndex: 0,
      setIndex: 1,
    });
    const removedFirst = removeWorkoutSetFromExercise(onSecond, pointer);
    expect(removedFirst.active_set_index).toBe(0);
    expect(
      restoreRemovedWorkoutSet(removedFirst, pointer, 'exercise-1', removed)
        .active_set_index
    ).toBe(1);
    // A different exercise at that index is left alone.
    expect(
      restoreRemovedWorkoutSet(after, pointer, 'exercise-2', removed)
    ).toBe(after);
  });

  it('adds or takes seconds off a rest, never below zero', () => {
    const base = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const now = 1_000_000;
    const running = setWorkoutPlaybackRestTimer(base, {
      ...base.rest_timer,
      state: 'running',
      target_end_timestamp_ms: now + 30_000,
    });
    const plus = adjustWorkoutPlaybackRest(running, 15, now);
    expect(plus.rest_timer.target_end_timestamp_ms).toBe(now + 45_000);
    const minus = adjustWorkoutPlaybackRest(running, -45, now);
    expect(minus.rest_timer.target_end_timestamp_ms).toBe(now);

    const paused = setWorkoutPlaybackRestTimer(base, {
      ...base.rest_timer,
      state: 'paused',
      remaining_seconds: 20,
    });
    expect(adjustWorkoutPlaybackRest(paused, 15, now).rest_timer).toMatchObject(
      { remaining_seconds: 35, target_end_timestamp_ms: null }
    );
    expect(adjustWorkoutPlaybackRest(base, 15, now)).toBe(base);
    // A paused rest taken down to nothing ends.
    expect(adjustWorkoutPlaybackRest(paused, -30, now).rest_timer.state).toBe(
      'idle'
    );
  });

  it('shows volume in the lifter unit', () => {
    expect(formatWorkoutVolume(100, 'kg')).toBe('100 kg');
    expect(formatWorkoutVolume(100, 'lbs')).toBe('220.5 lbs');
    expect(formatWorkoutVolume(100, 'st_lbs')).toBe('220.5 lbs');
  });
});

describe('buildPresetCreateRequestFromDraft', () => {
  it('keeps the played exercises in order with their sets', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const request = buildPresetCreateRequestFromDraft(
      { ...draft, exercises: [...draft.exercises].reverse() },
      'Upper Body copy'
    );
    expect(request.name).toBe('Upper Body copy');
    expect(request.is_public).toBe(false);
    expect(request.exercises.map((e) => e.exercise_id)).toEqual([
      'exercise-2',
      'exercise-1',
    ]);
    expect(request.exercises[1]?.sort_order).toBe(1);
    expect(request.exercises[1]?.sets).toEqual([
      expect.objectContaining({ set_number: 1, reps: 8, weight: 80 }),
      expect.objectContaining({ set_number: 2, reps: 8, weight: 80 }),
    ]);
  });

  it('leaves out exercises deleted from the library', () => {
    const draft = createWorkoutPlaybackDraftFromPreset(
      createPresetFixture(),
      '2026-04-27'
    );
    const request = buildPresetCreateRequestFromDraft(
      {
        ...draft,
        exercises: draft.exercises.map((e, i) =>
          i === 0 ? { ...e, exercise_id: null } : e
        ),
      },
      'x'
    );
    expect(request.exercises.map((e) => e.exercise_id)).toEqual(['exercise-2']);
  });
});

describe('saved warm-ups in the targets (#3835)', () => {
  const exercise = (
    weights: number[],
    overrides: Partial<WorkoutPlaybackExerciseDraft> = {}
  ): WorkoutPlaybackExerciseDraft =>
    ({
      exercise_id: 'squat',
      exercise_name: 'Squat',
      notes: null,
      equipment: ['Barbell'],
      sets: weights.map((weight, index) => ({
        set_number: index + 1,
        set_type: index < 2 ? 'Warm-up' : 'Working Set',
        reps: 5,
        weight,
        completed: false,
        completed_at: null,
      })),
      ...overrides,
    }) as unknown as WorkoutPlaybackExerciseDraft;

  // Today's working weight comes from last session's working set.
  const lastTime = (workingKg: number): DraftExerciseHistory => ({
    previousSets: session([[workingKg, 5]]),
  });
  const weightsOf = (
    saved: WorkoutPlaybackExerciseDraft,
    history: DraftExerciseHistory,
    inventory: ReturnType<typeof presetInventory> | null = null
  ) =>
    targetsOf(saved, 'kg', history, inventory).exercise.sets.map(
      (s) => s.weight
    );

  it('scales saved warm-ups to the working weight and keeps the bar', () => {
    const saved = exercise([20, 40, 60]);
    expect(weightsOf(saved, lastTime(102.5), presetInventory('kg'))).toEqual([
      20, 67.5, 102.5,
    ]);
    // With no bar known, the 20 kg warm-up scales too (1/3 of 102.5 is 35).
    expect(weightsOf(saved, lastTime(102.5))).toEqual([35, 67.5, 102.5]);
  });

  it('caps a warm-up saved at the working weight under it after a deload', () => {
    // Saved: bar, 100 kg, then 100 kg working; 90 kg today.
    const saved = exercise([20, 100, 100]);
    expect(weightsOf(saved, lastTime(90), presetInventory('kg'))).toEqual([
      20, 87.5, 90,
    ]);
  });

  it('leaves a warm-up with no loadable step under the working weight empty', () => {
    // No bar: 0.5 kg before 60 is 0.67 kg of 80, 0 on the 2.5 kg step.
    const saved = exercise([20, 0.5, 60]);
    expect(weightsOf(saved, lastTime(80))).toEqual([27.5, null, 80]);
    // A warm-up saved without a weight takes the warm-up before it, as an
    // empty set does on mobile.
    const blank = exercise([20, 40, 60]);
    blank.sets[1]!.weight = null;
    expect(weightsOf(blank, lastTime(80))[1]).toBe(20);
  });

  it('leaves the exercise alone when nothing moved', () => {
    const saved = exercise([20, 40, 60]);
    expect(targetsOf(saved).exercise).toBe(saved);
  });

  it('applies results only to exercises unchanged since the pass started', () => {
    const squat = exercise([20, 40, 60]);
    const bench = exercise([20, 30, 50], { exercise_id: 'bench' });
    const started = [squat, bench];
    const adjusted = [exercise([20, 67.5, 102.5]), exercise([20, 50, 82.5])];
    // The lifter logged a bench set while the pass was waiting.
    const loggedBench = {
      ...bench,
      sets: bench.sets.map((s, i) => (i === 0 ? { ...s, completed: true } : s)),
    };
    const merged = mergeLoadAdjustments(
      [squat, loggedBench],
      started,
      adjusted
    );
    expect(merged[0]).toBe(adjusted[0]);
    expect(merged[1]).toBe(loggedBench);
  });

  it('keeps the results for an exercise only moved within (a set tapped)', () => {
    const squat = exercise([20, 40, 60]);
    const adjusted = exercise([20, 67.5, 102.5], { ramp_base_weight: 102.5 });
    // Selecting a set stamps the exercise's start time: a new object with the
    // same sets, which is not an edit.
    const tapped = { ...squat, started_at: '2026-11-30T08:00:00.000Z' };
    const [merged] = mergeLoadAdjustments([tapped], [squat], [adjusted]);
    expect(merged!.sets).toBe(adjusted.sets);
    expect(merged!.ramp_base_weight).toBe(102.5);
    expect(merged!.started_at).toBe('2026-11-30T08:00:00.000Z');
  });
});

describe('resolveDraftExerciseTargets (#4172)', () => {
  const benchPreset = (
    settings: Record<string, unknown>,
    sets: { weight: number; reps: number; set_type?: string }[]
  ): WorkoutPreset =>
    ({
      id: 7,
      user_id: 'user-1',
      name: 'Push',
      exercises: [
        {
          exercise_id: 'bench',
          exercise_name: 'Bench Press',
          equipment: ['Barbell'],
          ...settings,
          sets: sets.map((set, index) => ({
            set_number: index + 1,
            rest_time: 90,
            ...set,
          })),
        },
      ],
    }) as unknown as WorkoutPreset;
  const bench = (
    settings: Record<string, unknown>,
    sets: { weight: number; reps: number; set_type?: string }[]
  ) =>
    createWorkoutPlaybackDraftFromPreset(
      benchPreset(settings, sets),
      '2026-12-18'
    ).exercises[0]!;
  const valuesOf = (exercise: WorkoutPlaybackExerciseDraft) =>
    exercise.sets.map((s) => [s.weight, s.reps]);

  it("takes last session's weights and reps when no progression is due", () => {
    const exercise = bench({}, [
      { weight: 60, reps: 10 },
      { weight: 60, reps: 10 },
    ]);
    const targets = targetsOf(exercise, 'kg', {
      previousSets: session([
        [62.5, 9],
        [62.5, 8],
      ]),
    });
    expect(valuesOf(targets.exercise)).toEqual([
      [62.5, 9],
      [62.5, 8],
    ]);
  });

  it('does not progress an exercise without a rep goal', () => {
    // Rep-goal mode with no goal set: nothing to progress against.
    const exercise = bench({ progression_mode: 'rep_goal' }, [
      { weight: 60, reps: 10 },
      { weight: 60, reps: 10 },
    ]);
    const targets = targetsOf(exercise, 'kg', {
      previousSets: session([
        [60, 12],
        [60, 12],
      ]),
    });
    expect(valuesOf(targets.exercise)).toEqual([
      [60, 12],
      [60, 12],
    ]);
    expect(targets.engineIncrementKg).toBeNull();
  });

  it('raises each set from its own prior weight once the goal is met', () => {
    const exercise = bench(
      {
        progression_mode: 'fixed',
        rep_goal: 10,
        increment_type: 'weight',
        increment_value: 2.5,
      },
      [
        { weight: 60, reps: 10 },
        { weight: 60, reps: 10 },
      ]
    );
    const targets = targetsOf(exercise, 'kg', {
      previousSets: session([
        [60, 10],
        [65, 10],
      ]),
    });
    expect(targets.engineIncrementKg).toBe(2.5);
    expect(targets.exercise.sets.map((s) => s.weight)).toEqual([62.5, 67.5]);
  });

  it('climbs the reps of a double progression, then adds the weight', () => {
    const settings = {
      progression_mode: 'double_progression',
      rep_goal: 12,
      rep_range_min: 8,
      increment_type: 'weight',
      increment_value: 2.5,
    };
    const sets = [
      { weight: 40, reps: 8 },
      { weight: 40, reps: 8 },
    ];
    const climbing = targetsOf(bench(settings, sets), 'kg', {
      previousSets: session([
        [40, 10],
        [40, 9],
      ]),
    });
    expect(valuesOf(climbing.exercise)).toEqual([
      [40, 11],
      [40, 10],
    ]);

    const atTop = targetsOf(bench(settings, sets), 'kg', {
      previousSets: session([
        [40, 12],
        [40, 12],
      ]),
    });
    expect(atTop.engineIncrementKg).toBe(2.5);
    expect(valuesOf(atTop.exercise)).toEqual([
      [42.5, 8],
      [42.5, 8],
    ]);
  });

  it('gives a set with no counterpart last time its planned weight', () => {
    const exercise = bench({}, [
      { weight: 60, reps: 10 },
      { weight: 60, reps: 10 },
      { weight: 55, reps: 12 },
    ]);
    const targets = targetsOf(exercise, 'kg', {
      previousSets: session([
        [62.5, 10],
        [62.5, 10],
      ]),
    });
    expect(valuesOf(targets.exercise)).toEqual([
      [62.5, 10],
      [62.5, 10],
      [55, 12],
    ]);
  });

  it('gives an exercise saved without sets one empty set with its targets', () => {
    const preset = {
      ...benchPreset({}, []),
      exercises: [{ ...benchPreset({}, []).exercises[0]!, sets: [] }],
    } as unknown as WorkoutPreset;
    const exercise = createWorkoutPlaybackDraftFromPreset(preset, '2026-12-18')
      .exercises[0]!;
    // The same empty set the mobile live start and the server begin with.
    const start = buildPresetStartExercises(
      preset as unknown as WorkoutPresetResponse,
      DEFAULT_REST_SECONDS
    )[0]!.sets[0]!;
    expect(exercise.sets).toHaveLength(1);
    expect(exercise.sets[0]).toMatchObject({
      set_type: 'Working Set',
      weight: start.weight,
      reps: start.reps,
      rest_time: start.rest_time,
    });
    const targets = targetsOf(exercise, 'kg', {
      previousSets: session([[50, 12]]),
    });
    expect(valuesOf(targets.exercise)).toEqual([[50, 12]]);
  });

  it('keeps the planned work time and reps of a clock-driven workout', () => {
    const exercise = createWorkoutPlaybackDraftFromPreset(
      {
        id: 8,
        user_id: 'user-1',
        name: 'Tabata',
        workout_format: 'tabata',
        exercises: [
          {
            exercise_id: 'squat',
            exercise_name: 'Goblet squat',
            sets: [{ set_number: 1, reps: 10, weight: 16, duration: 30 }],
          },
        ],
      } as unknown as WorkoutPreset,
      '2026-12-18'
    ).exercises[0]!;
    // Last time ran at 20 s with 8 reps; the preset now says 30 s and 10.
    const previousSets = Array.from({ length: 8 }, (_, index) => ({
      setNumber: index + 1,
      setType: 'Working Set',
      weight: 20,
      reps: 8,
      duration: 20,
    }));
    const targets = resolveDraftExerciseTargets(
      exercise,
      { previousSets },
      { weightUnit: 'kg', workoutFormat: 'tabata', inventory: null }
    );
    // The interval timer reads these, as the mobile one reads the plan.
    expect(targets.exercise.sets.map((s) => [s.duration, s.reps])).toEqual(
      Array.from({ length: 8 }, () => [30, 10])
    );
    // The weight still comes from last session.
    expect(targets.exercise.sets.every((s) => s.weight === 20)).toBe(true);
  });

  it('suggests what the server works out for the same preset and history', () => {
    const preset = benchPreset(
      {
        progression_mode: 'fixed',
        rep_goal: 8,
        increment_type: 'weight',
        increment_value: 2.5,
        ramp_increment: 2.5,
      },
      [
        { weight: 20, reps: 10, set_type: 'Warm-up' },
        { weight: 40, reps: 5, set_type: 'Warm-up' },
        { weight: 60, reps: 8, set_type: 'Working Set' },
        { weight: 60, reps: 8, set_type: 'Working Set' },
        { weight: 60, reps: 8, set_type: 'Working Set' },
        { weight: 45, reps: 12, set_type: 'Drop Set' },
      ]
    );
    const previousSets = session([
      [20, 10, 'Warm-up'],
      [62.5, 8],
      [65, 8],
      [67.5, 8],
      [50, 12, 'Drop Set'],
    ]);
    const earlierSessions = [
      session([
        [60, 8],
        [62.5, 8],
        [65, 8],
      ]),
    ];
    const inventory = presetInventory('lbs');

    // The server's suggested-targets endpoint builds its inputs this way.
    const startExercises = buildPresetStartExercises(
      preset as unknown as WorkoutPresetResponse,
      90
    );
    const sessionExercise = {
      id: '0',
      exercise_id: 'bench',
      sets: startExercises[0]!.sets.map((set, index) => ({
        id: `0:${index}`,
        set_type: set.set_type ?? null,
        weight: null,
        reps: null,
      })),
    };
    const { plannedSetValues, exerciseConfigs } = keyLiveStartInputs(
      [sessionExercise],
      startExercises.map((exercise) =>
        exercise.sets.map((set) => ({
          weight: set.weight ?? null,
          reps: set.reps ?? null,
          duration: set.duration ?? null,
          distance: set.distance ?? null,
        }))
      ),
      withWarmupScaling(
        preset.exercises.map((exercise) =>
          liveExerciseConfigFromPreset(
            exercise as unknown as Parameters<
              typeof liveExerciseConfigFromPreset
            >[0]
          )
        ),
        preset.exercises.map((exercise) => exercise.equipment),
        {},
        inventory,
        'lbs'
      )
    );
    const server = resolveLiveSetTargets(
      sessionExercise,
      previousSets,
      {
        plannedSetValues,
        exerciseConfigs,
        weightUnit: 'lbs',
        workoutFormat: 'standard',
      },
      earlierSessions
    );

    const web = targetsOf(
      createWorkoutPlaybackDraftFromPreset(preset, '2026-12-18').exercises[0]!,
      'lbs',
      { previousSets, earlierSessions },
      inventory
    );
    expect(web.exercise.sets.map((s) => [s.weight, s.reps])).toEqual(
      server.values.map((v) => [v.weight, v.reps])
    );
    // Progression is due, so the working sets went up.
    expect(web.engineIncrementKg).toBe(2.5);
  });

  it('adds a working set before adding weight in triple progression', () => {
    const settings = {
      progression_mode: 'triple',
      rep_goal: 12,
      rep_range_min: 8,
      increment_type: 'weight',
      increment_value: 2.5,
    };
    const sets = [
      { weight: 40, reps: 8 },
      { weight: 40, reps: 8 },
    ];
    // First time all 2 planned sets reach 12 -> adds 3rd set, drops to 8 reps at 40 kg.
    const addSet = targetsOf(bench(settings, sets), 'kg', {
      previousSets: session([
        [40, 12],
        [40, 12],
      ]),
    });
    expect(addSet.exercise.sets).toHaveLength(3);
    expect(valuesOf(addSet.exercise)).toEqual([
      [40, 8],
      [40, 8],
      [40, 8],
    ]);

    // Once max sets (2 + 2 = 4) all reach 12 -> bumps weight to 42.5 kg at 8 reps.
    const bumpLoad = targetsOf(bench(settings, sets), 'kg', {
      previousSets: session([
        [40, 12],
        [40, 12],
        [40, 12],
        [40, 12],
      ]),
    });
    expect(bumpLoad.engineIncrementKg).toBe(2.5);
    expect(valuesOf(bumpLoad.exercise)).toEqual([
      [42.5, 8],
      [42.5, 8],
    ]);
  });

  it('falls back to active gym weight steps when no machine stack is linked, but prefers machineStack', () => {
    const dumbbellExercise = bench(
      {
        equipment: ['Dumbbell'],
        progression_mode: 'fixed',
        rep_goal: 10,
        increment_type: 'weight',
        increment_value: 2.5,
      },
      [
        { weight: 20, reps: 10 },
        { weight: 20, reps: 10 },
      ]
    );
    const activeGym = {
      weight_unit: 'kg' as const,
      dumbbells: [10, 15, 20, 25, 30],
    };
    const withGymFallback = resolveDraftExerciseTargets(
      dumbbellExercise,
      {
        previousSets: session([
          [20, 10],
          [20, 10],
        ]),
      },
      {
        weightUnit: 'kg',
        workoutFormat: 'standard',
        inventory: null,
        activeGym,
      }
    );
    // 20 + 2.5 = 22.5 snaps up to 25 kg from the active gym's dumbbells.
    expect(withGymFallback.exercise.sets.map((s) => s.weight)).toEqual([
      25, 25,
    ]);

    // When a linked machine has its own weight_stack, it takes precedence.
    const withMachineStack = resolveDraftExerciseTargets(
      {
        ...dumbbellExercise,
        machine: {
          id: 'machine-1',
          name: 'Cable',
          label: null,
          brand: null,
          notes: null,
          weight_stack: {
            unit: 'kg',
            ranges: [{ from: 10, step: 4, to: 30 }],
            add_ons: [],
          },
        },
      },
      {
        previousSets: session([
          [22, 10],
          [22, 10],
        ]),
      },
      {
        weightUnit: 'kg',
        workoutFormat: 'standard',
        inventory: null,
        activeGym,
      }
    );
    // Machine stack goes 18, 22, 26 -> 22 + 2.5 = 24.5 lands on 26, not gym's 25.
    expect(withMachineStack.exercise.sets.map((s) => s.weight)).toEqual([
      26, 26,
    ]);
  });
});
