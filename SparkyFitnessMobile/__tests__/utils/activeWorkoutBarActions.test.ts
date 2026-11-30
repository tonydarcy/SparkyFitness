import {
  workoutBarCloseKind,
  workoutBarPrimaryAction,
} from '../../src/utils/activeWorkoutBarActions';

describe('workoutBarPrimaryAction', () => {
  it.each([
    [false, 'ready', 'completeSet'],
    [false, 'resting', 'skipRest'],
    [false, 'paused', 'resumeRest'],
    [true, 'ready', 'finish'],
    [true, 'resting', 'finish'],
  ] as const)(
    'complete=%s, rest=%s offers %s',
    (isWorkoutComplete, restState, expected) => {
      expect(workoutBarPrimaryAction({ isWorkoutComplete, restState })).toBe(
        expected
      );
    }
  );
});

describe('workoutBarCloseKind', () => {
  it('offers finish, discard or keep going once a set is logged', () => {
    expect(
      workoutBarCloseKind({
        completedSetCount: 3,
        createdByLiveStart: true,
        hasSessionId: true,
      })
    ).toBe('endWithSets');
    expect(
      workoutBarCloseKind({
        completedSetCount: 1,
        createdByLiveStart: false,
        hasSessionId: true,
      })
    ).toBe('endWithSets');
  });

  it('discards an empty workout that was started here', () => {
    expect(
      workoutBarCloseKind({
        completedSetCount: 0,
        createdByLiveStart: true,
        hasSessionId: true,
      })
    ).toBe('discardEmpty');
  });

  it('closes and keeps an empty diary workout', () => {
    expect(
      workoutBarCloseKind({
        completedSetCount: 0,
        createdByLiveStart: false,
        hasSessionId: true,
      })
    ).toBe('closeKeep');
  });
});
