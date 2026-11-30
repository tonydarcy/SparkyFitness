import { useEffect, useRef } from 'react';
import type { Exercise } from '../types/exercise';

interface RouteParamsWithExercise {
  selectedExercise?: Exercise;
  /** Several picks from a multi-select ExerciseSearch, in the order picked. */
  selectedExercises?: Exercise[];
  selectionNonce?: number;
}

/**
 * Runs once per selection nonce. Several picks go to `onSelectMany` when
 * given, otherwise to `onSelect` one at a time, in order.
 */
export function useSelectedExercise(
  params: RouteParamsWithExercise | undefined,
  onSelect: (exercise: Exercise) => void,
  onSelectMany?: (exercises: Exercise[]) => void
): void {
  const lastNonceRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const selectedExercise = params?.selectedExercise;
    const selectedExercises = params?.selectedExercises;
    const nonce = params?.selectionNonce;
    if (!nonce || nonce === lastNonceRef.current) return;
    if (selectedExercises && selectedExercises.length > 0) {
      lastNonceRef.current = nonce;
      if (onSelectMany) onSelectMany(selectedExercises);
      else selectedExercises.forEach(onSelect);
      return;
    }
    if (selectedExercise) {
      lastNonceRef.current = nonce;
      onSelect(selectedExercise);
    }
  }, [
    params?.selectedExercise,
    params?.selectedExercises,
    params?.selectionNonce,
    onSelect,
    onSelectMany,
  ]);
}
