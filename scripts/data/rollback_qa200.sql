\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(20261123200);

DO $$
BEGIN
    IF EXISTS (
        SELECT FROM questions q
        WHERE q.import_metadata->'self_study_draft'->>'delivery' = 'qa200-20261123'
          AND (
              q.is_available
              OR q.import_metadata->'self_study_release'->>'id' IS NOT NULL
              OR q.import_metadata->'self_study_draft'->>'imported_answer_revision' IS NOT NULL
              OR q.bank_version > CASE WHEN q.external_id = 'DRN_2b449ca775a4546b970502f187188fbb' THEN 2 ELSE 1 END
              OR EXISTS (SELECT FROM rubrics r WHERE r.question_id = q.id)
          )
    ) THEN
        RAISE EXCEPTION 'QA200 includes modified or published questions; reconcile them before rollback';
    END IF;
END;
$$;

DELETE FROM questions
WHERE import_metadata->'self_study_draft'->>'delivery' = 'qa200-20261123';

DELETE FROM source_units
WHERE import_metadata->>'delivery' = 'qa200-20261123';

COMMIT;
