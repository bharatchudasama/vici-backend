-- Migration: auto-complete milestones & phases when all tasks are done
-- When every TASK (not HABIT) linked to a milestone is DONE,
-- mark that milestone completed.
-- When every milestone in a phase is completed, mark the phase completed.

-- ── Function: check milestone completion after a task update ──────────────

CREATE OR REPLACE FUNCTION check_milestone_completion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_milestone_id UUID;
  v_total_tasks  INT;
  v_done_tasks   INT;
  v_phase_id     UUID;
  v_total_ms     INT;
  v_done_ms      INT;
BEGIN
  -- Only care about TASK rows moving to DONE
  IF NEW.task_type <> 'TASK' THEN
    RETURN NEW;
  END IF;
  IF NEW.status <> 'DONE' THEN
    RETURN NEW;
  END IF;

  v_milestone_id := NEW.milestone_id;
  IF v_milestone_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Count all TASKs (not HABITs) for this milestone
  SELECT
    COUNT(*) FILTER (WHERE task_type = 'TASK'),
    COUNT(*) FILTER (WHERE task_type = 'TASK' AND status = 'DONE')
  INTO v_total_tasks, v_done_tasks
  FROM tasks
  WHERE milestone_id = v_milestone_id;

  -- If all tasks done, complete the milestone
  IF v_total_tasks > 0 AND v_done_tasks = v_total_tasks THEN
    UPDATE milestones
    SET completed = TRUE, completed_at = NOW()
    WHERE id = v_milestone_id AND completed = FALSE;

    -- Now check if all milestones in the phase are done
    SELECT phase_id INTO v_phase_id
    FROM milestones WHERE id = v_milestone_id;

    IF v_phase_id IS NOT NULL THEN
      SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE completed = TRUE)
      INTO v_total_ms, v_done_ms
      FROM milestones
      WHERE phase_id = v_phase_id;

      IF v_total_ms > 0 AND v_done_ms = v_total_ms THEN
        UPDATE goal_phases
        SET status = 'completed'
        WHERE id = v_phase_id AND status <> 'completed';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ── Trigger: fires after each task UPDATE ─────────────────────────────────

DROP TRIGGER IF EXISTS trg_task_completion ON tasks;

CREATE TRIGGER trg_task_completion
  AFTER UPDATE OF status ON tasks
  FOR EACH ROW
  EXECUTE FUNCTION check_milestone_completion();

-- ── RLS: function runs as SECURITY DEFINER so service_role can update ─────
-- (milestones and goal_phases already have service_role bypass policies)
