CREATE TABLE board_objects (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36 AND substr(id,15,1)='7' AND substr(id,20,1) IN ('8','9','a','b') AND substr(id,9,1)='-' AND substr(id,14,1)='-' AND substr(id,19,1)='-' AND substr(id,24,1)='-' AND length(replace(id,'-',''))=32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
 data TEXT NOT NULL CHECK(json_valid(data) AND json_type(data)='object'),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT, deleted_at TEXT,
 board_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.boardId')) STORED NOT NULL REFERENCES boards(id) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX board_objects_board_state ON board_objects(board_id,(deleted_at IS NOT NULL),id);
CREATE TRIGGER board_objects_no_delete BEFORE DELETE ON board_objects BEGIN SELECT RAISE(ABORT,'Physical deletion is disabled'); END;

CREATE TABLE board_assets (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36 AND substr(id,15,1)='7' AND substr(id,20,1) IN ('8','9','a','b') AND substr(id,9,1)='-' AND substr(id,14,1)='-' AND substr(id,19,1)='-' AND substr(id,24,1)='-' AND length(replace(id,'-',''))=32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
 data TEXT NOT NULL CHECK(json_valid(data) AND json_type(data)='object'),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT, deleted_at TEXT,
 board_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.boardId')) STORED NOT NULL REFERENCES boards(id) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX board_assets_board_state ON board_assets(board_id,(deleted_at IS NOT NULL),id);
CREATE TRIGGER board_assets_no_delete BEFORE DELETE ON board_assets BEGIN SELECT RAISE(ABORT,'Physical deletion is disabled'); END;
