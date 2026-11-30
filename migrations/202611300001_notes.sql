CREATE TABLE notes (
    id uuid PRIMARY KEY DEFAULT uuidv7() CHECK (uuid_extract_version(id) IS NOT DISTINCT FROM 7),
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz, deleted_at timestamptz,
    board_id uuid GENERATED ALWAYS AS ((data->>'boardId')::uuid) STORED NOT NULL REFERENCES boards(id),
    status_id uuid GENERATED ALWAYS AS ((data->>'statusId')::uuid) STORED NOT NULL,
    FOREIGN KEY (board_id, status_id) REFERENCES statuses(board_id, id)
);
CREATE INDEX notes_column_order ON notes(board_id, status_id, (archived_at IS NOT NULL), (data->>'position'), id)
    WHERE deleted_at IS NULL;
CREATE TRIGGER notes_no_delete BEFORE DELETE ON notes FOR EACH ROW EXECUTE FUNCTION beeteam_reject_delete();
