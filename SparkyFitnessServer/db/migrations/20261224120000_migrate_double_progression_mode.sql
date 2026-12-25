-- Migrate the fork's earlier 'double' progression_mode value to upstream's
-- 'double_progression' (#4334). Triple progression ('triple') stays unchanged.
-- Re-runnable.
UPDATE public.workout_preset_exercises
SET progression_mode = 'double_progression'
WHERE progression_mode = 'double';
