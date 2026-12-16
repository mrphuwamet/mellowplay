-- Where a survey answer came from. NULL = answered online by the respondent
-- themselves (every row until now). 'paper' = collected on a paper form at
-- the venue and keyed in later by staff through the CRM's import, with
-- imported_by_crm_user_id recording who keyed it. Provenance stays on the
-- row for good: an imported answer must remain distinguishable from an
-- online one in exports and audits.
ALTER TABLE Survey_Submissions ADD COLUMN source TEXT;
ALTER TABLE Survey_Submissions ADD COLUMN imported_by_crm_user_id INTEGER;
