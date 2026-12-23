-- Drop the fork's duplicate covering index on food_entries(user_id, entry_date)
-- in favor of upstream's identical idx_food_entries_user_id_entry_date.
DROP INDEX IF EXISTS public.idx_food_entries_user_entry_date;
