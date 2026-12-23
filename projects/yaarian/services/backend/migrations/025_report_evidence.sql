-- T-036: a report about a chat message keeps a copy of that message, so the evidence does not depend on the message row.
-- The copy lives and goes with its report. It is never sent to a client or logged.
ALTER TABLE reports ADD COLUMN evidence_text text;
ALTER TABLE reports ADD COLUMN evidence_sent_at timestamptz;

-- Existing reports, preserved ones included. Retention columns are not touched.
UPDATE reports SET evidence_text = messages.text, evidence_sent_at = messages.sent_at
  FROM messages WHERE messages.id = reports.message_id;

ALTER TABLE reports ADD CONSTRAINT reports_evidence_check CHECK (
  (evidence_text IS NULL) = (evidence_sent_at IS NULL) AND (evidence_text IS NULL OR message_id IS NOT NULL)
);
