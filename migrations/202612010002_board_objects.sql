CREATE TABLE board_objects (
 id uuid PRIMARY KEY DEFAULT uuidv7() CHECK (uuid_extract_version(id) IS NOT DISTINCT FROM 7),
 data jsonb NOT NULL CHECK (jsonb_typeof(data)='object'),
 version bigint NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 archived_at timestamptz, deleted_at timestamptz,
 board_id uuid GENERATED ALWAYS AS ((data->>'boardId')::uuid) STORED NOT NULL REFERENCES boards(id)
);
CREATE INDEX board_objects_board_state ON board_objects(board_id,(deleted_at IS NOT NULL),id);
CREATE TRIGGER board_objects_no_delete BEFORE DELETE ON board_objects FOR EACH ROW EXECUTE FUNCTION beeteam_reject_delete();

CREATE TABLE board_assets (
 id uuid PRIMARY KEY DEFAULT uuidv7() CHECK (uuid_extract_version(id) IS NOT DISTINCT FROM 7),
 data jsonb NOT NULL CHECK (jsonb_typeof(data)='object'),
 version bigint NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 archived_at timestamptz, deleted_at timestamptz,
 board_id uuid GENERATED ALWAYS AS ((data->>'boardId')::uuid) STORED NOT NULL REFERENCES boards(id)
);
CREATE INDEX board_assets_board_state ON board_assets(board_id,(deleted_at IS NOT NULL),id);
CREATE TRIGGER board_assets_no_delete BEFORE DELETE ON board_assets FOR EACH ROW EXECUTE FUNCTION beeteam_reject_delete();
