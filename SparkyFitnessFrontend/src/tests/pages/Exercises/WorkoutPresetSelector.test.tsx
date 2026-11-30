import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import WorkoutPresetSelector from '@/pages/Exercises/WorkoutPresetSelector';

jest.mock('react-i18next', () =>
  jest.requireActual('@/tests/mocks/reactI18next')
);

jest.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'me' } }),
}));

const presets = Array.from({ length: 8 }, (_, i) => ({
  id: `p${i + 1}`,
  name: `Preset ${i + 1}`,
  user_id: 'me',
  exercises: [],
}));

jest.mock('@/hooks/Exercises/useWorkoutPresets', () => ({
  useWorkoutPresets: () => ({ data: { presets } }),
  useSearchWorkoutPresets: () => ({
    data: [],
    isLoading: false,
    isFetching: false,
  }),
}));

describe('WorkoutPresetSelector', () => {
  it('lists presets beyond the first six without a search', () => {
    render(<WorkoutPresetSelector onPresetSelected={jest.fn()} />);
    for (let i = 1; i <= 8; i++) {
      expect(screen.getByText(`Preset ${i}`)).toBeInTheDocument();
    }
    expect(screen.getByText('More Presets')).toBeInTheDocument();
  });
});
