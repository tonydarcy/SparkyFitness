/**
 * Which primary action the workout bar's right button offers. Its icon
 * follows the action: a checkmark completes a set, skip-forward skips a rest,
 * play resumes a paused rest and a flag opens the finish flow.
 */
export type WorkoutBarPrimaryAction =
  'finish' | 'skipRest' | 'resumeRest' | 'completeSet';

export function workoutBarPrimaryAction(args: {
  isWorkoutComplete: boolean;
  restState: string;
}): WorkoutBarPrimaryAction {
  if (args.isWorkoutComplete) return 'finish';
  if (args.restState === 'resting') return 'skipRest';
  if (args.restState === 'paused') return 'resumeRest';
  return 'completeSet';
}

/**
 * What the bar's X asks before ending a workout:
 * - `endWithSets`: sets are logged, so offer Finish & Save, Discard, Keep Going.
 * - `discardEmpty`: a workout started here with nothing logged; discarding
 *   deletes it from the diary.
 * - `closeKeep`: a diary workout opened here with nothing logged; closing
 *   saves unsent edits and leaves it in the diary.
 */
export type WorkoutBarCloseKind = 'endWithSets' | 'discardEmpty' | 'closeKeep';

export function workoutBarCloseKind(args: {
  completedSetCount: number;
  createdByLiveStart: boolean;
  hasSessionId: boolean;
}): WorkoutBarCloseKind {
  if (args.completedSetCount > 0) return 'endWithSets';
  if (args.createdByLiveStart && args.hasSessionId) return 'discardEmpty';
  return 'closeKeep';
}
