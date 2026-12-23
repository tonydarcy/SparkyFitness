import { describe, it, expect } from 'vitest';
import {
  distributeProgressionReps,
  evaluateProgression,
  type CompletedSetHistory,
  type ExerciseProgressionConfig,
  type ExerciseSessionPerformance,
  type LastExercisePerformance,
} from '@workspace/shared';

const session = (
  weight: number,
  reps: number[],
  extra?: Partial<LastExercisePerformance>
): LastExercisePerformance => ({
  baseWeight: weight,
  sets: reps.map((r, i) => ({ setNumber: i + 1, reps: r, weight })),
  ...extra,
});

const earlier = (
  weight: number,
  reps: number[]
): ExerciseSessionPerformance => ({
  baseWeight: weight,
  sets: reps.map((r, i) => ({ setNumber: i + 1, reps: r, weight })),
});

const double: ExerciseProgressionConfig = {
  progressionMode: 'double',
  targetSets: 3,
  repGoal: 12,
  repRangeMin: 8,
  incrementType: 'weight',
  incrementValue: 2.5,
  weightUnit: 'kg',
};

describe('double progression', () => {
  it('holds load and aims for the top while any set is short of it', () => {
    const r = evaluateProgression(double, session(60, [12, 11, 10]));
    expect(r.status).toBe('MAINTAIN_TARGET');
    expect(r.suggestedWeight).toBe(60);
    expect(r.suggestedRepGoal).toBe(12);
    expect(r.reason).toMatchObject({
      code: 'range_climbing',
      setsAtTop: 1,
      sets: 3,
      repMin: 8,
      repMax: 12,
    });
    expect(distributeProgressionReps(r, 'double', 3)).toBeNull();
  });

  it('adds load and drops reps to the bottom once every set hits the top', () => {
    const r = evaluateProgression(double, session(60, [12, 12, 12]));
    expect(r.status).toBe('PROGRESSION_WEIGHT_INCREASE');
    expect(r.suggestedWeight).toBe(62.5);
    expect(r.suggestedRepGoal).toBe(8);
    expect(r.incrementMultiplier).toBe(1);
    expect(r.reason?.code).toBe('range_top_reached');
    expect(distributeProgressionReps(r, 'double', 3)).toEqual([8, 8, 8]);
  });

  it('earns an AMRAP bonus increase when the last working set hits the bonus threshold', () => {
    const config: ExerciseProgressionConfig = {
      ...double,
      amrapBonusReps: 15,
      amrapBonusMultiplier: 2,
    };
    const sets: CompletedSetHistory[] = [
      { setNumber: 1, reps: 12, weight: 60 },
      { setNumber: 2, reps: 12, weight: 60 },
      { setNumber: 3, reps: 15, weight: 60, setType: 'AMRAP' },
    ];
    const r = evaluateProgression(config, { baseWeight: 60, sets });
    expect(r.status).toBe('PROGRESSION_BONUS_INCREASE');
    expect(r.suggestedWeight).toBe(65);
    expect(r.suggestedRepGoal).toBe(8);
    expect(r.incrementMultiplier).toBe(2);
    expect(distributeProgressionReps(r, 'double', 3)).toEqual([8, 8, 8]);
  });

  it('needs the planned number of sets before moving on', () => {
    const r = evaluateProgression(double, session(60, [12, 12]));
    expect(r.status).toBe('MAINTAIN_TARGET');
  });

  it('excludes warm-up and drop sets from working set evaluation', () => {
    const withWarmupAndDrop: LastExercisePerformance = {
      baseWeight: 60,
      sets: [
        { setNumber: 1, reps: 5, weight: 30, setType: 'Warm-up' },
        { setNumber: 2, reps: 12, weight: 60, setType: 'Working Set' },
        { setNumber: 3, reps: 12, weight: 60, setType: 'Working Set' },
        { setNumber: 4, reps: 12, weight: 60, setType: 'Working Set' },
        { setNumber: 5, reps: 6, weight: 40, setType: 'Drop Set' },
      ],
    };
    const progressed = evaluateProgression(double, withWarmupAndDrop);
    expect(progressed.status).toBe('PROGRESSION_WEIGHT_INCREASE');
    expect(progressed.suggestedWeight).toBe(62.5);

    const dropCannotFillMissedSet: LastExercisePerformance = {
      baseWeight: 60,
      sets: [
        { setNumber: 1, reps: 12, weight: 60, setType: 'Working Set' },
        { setNumber: 2, reps: 12, weight: 60, setType: 'Working Set' },
        { setNumber: 3, reps: 12, weight: 40, setType: 'Drop Set' },
      ],
    };
    expect(evaluateProgression(double, dropCannotFillMissedSet).status).toBe(
      'MAINTAIN_TARGET'
    );
  });

  it('aims for the top of the range on a first session', () => {
    const r = evaluateProgression(double, null);
    expect(r.status).toBe('FIRST_SESSION');
    expect(r.suggestedRepGoal).toBe(12);
  });
});

describe('triple progression', () => {
  const triple: ExerciseProgressionConfig = {
    ...double,
    progressionMode: 'triple',
  };

  it('adds a set before adding load', () => {
    const r = evaluateProgression(triple, session(60, [12, 12, 12]));
    expect(r.status).toBe('PROGRESSION_SET_INCREASE');
    expect(r.suggestedWeight).toBe(60);
    expect(r.suggestedSets).toBe(4);
    expect(r.suggestedRepGoal).toBe(8);
    expect(r.reason?.code).toBe('range_add_set');
    expect(distributeProgressionReps(r, 'triple', 3)).toEqual([8, 8, 8, 8]);
  });

  it('adds load and returns to the planned sets after two extra sets', () => {
    const r = evaluateProgression(triple, session(60, [12, 12, 12, 12, 12]));
    expect(r.status).toBe('PROGRESSION_WEIGHT_INCREASE');
    expect(r.suggestedWeight).toBe(62.5);
    expect(r.suggestedSets).toBe(3);
  });
});

describe('opt-in failure handling and deloads in range modes', () => {
  const doubleWithDeload: ExerciseProgressionConfig = {
    ...double,
    failuresAllowed: 2,
    deloadPercent: 10,
  };

  it('keeps holding without deloading when failuresAllowed is not set', () => {
    const r = evaluateProgression(
      double,
      session(60, [9, 8, 8], {
        earlierSessions: [earlier(60, [9, 8, 8]), earlier(60, [10, 8, 7])],
      })
    );
    expect(r.status).toBe('MAINTAIN_TARGET');
    expect(r.suggestedWeight).toBe(60);
  });

  it('returns FAILURE_HOLD until misses exceed failuresAllowed', () => {
    const r = evaluateProgression(
      doubleWithDeload,
      session(60, [9, 8, 8], {
        earlierSessions: [earlier(60, [10, 8, 8])],
      })
    );
    expect(r.status).toBe('FAILURE_HOLD');
    expect(r.suggestedWeight).toBe(60);
    expect(r.consecutiveFailures).toBe(2);
    expect(r.goalAchieved).toBe(false);
  });

  it('deloads double progression once consecutive misses exceed failuresAllowed', () => {
    const r = evaluateProgression(
      doubleWithDeload,
      session(60, [9, 8, 8], {
        earlierSessions: [earlier(60, [9, 8, 8]), earlier(60, [10, 8, 7])],
      })
    );
    expect(r.status).toBe('DELOAD');
    expect(r.suggestedWeight).toBe(52.5);
    expect(r.loadFactor).toBe(0.9);
    expect(r.consecutiveFailures).toBe(3);
    expect(r.goalAchieved).toBe(false);
  });

  it('rounds deloads down to a loadable step', () => {
    const r = evaluateProgression(
      doubleWithDeload,
      session(62.5, [10, 10, 10], {
        earlierSessions: [earlier(62.5, [10, 9, 9]), earlier(62.5, [9, 9, 9])],
      })
    );
    expect(r.status).toBe('DELOAD');
    expect(r.suggestedWeight).toBe(55);
    expect(r.loadFactor).toBe(0.9);
  });

  it('resets the failure streak when an earlier session was at another load', () => {
    const r = evaluateProgression(
      doubleWithDeload,
      session(60, [9, 8, 8], {
        earlierSessions: [earlier(60, [9, 8, 8]), earlier(57.5, [9, 8, 8])],
      })
    );
    expect(r.status).toBe('FAILURE_HOLD');
    expect(r.consecutiveFailures).toBe(2);
    expect(r.suggestedWeight).toBe(60);
  });

  it('resets the failure streak when an earlier session reached the top of the range', () => {
    const r = evaluateProgression(
      doubleWithDeload,
      session(60, [9, 8, 8], {
        earlierSessions: [earlier(60, [9, 8, 8]), earlier(60, [12, 12, 12])],
      })
    );
    expect(r.status).toBe('FAILURE_HOLD');
    expect(r.consecutiveFailures).toBe(2);
  });

  it('deloads triple progression too once consecutive misses exceed failuresAllowed', () => {
    const tripleWithDeload: ExerciseProgressionConfig = {
      ...doubleWithDeload,
      progressionMode: 'triple',
    };
    const r = evaluateProgression(
      tripleWithDeload,
      session(100, [11, 10, 10], {
        earlierSessions: [earlier(100, [11, 10, 9]), earlier(100, [10, 10, 9])],
      })
    );
    expect(r.status).toBe('DELOAD');
    expect(r.suggestedWeight).toBe(90);
    expect(r.loadFactor).toBe(0.9);
    expect(r.consecutiveFailures).toBe(3);
  });
});
