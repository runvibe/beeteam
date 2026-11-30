CREATE TABLE notes (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36 AND substr(id,15,1)='7' AND substr(id,20,1) IN ('8','9','a','b') AND substr(id,9,1)='-' AND substr(id,14,1)='-' AND substr(id,19,1)='-' AND substr(id,24,1)='-' AND length(replace(id,'-',''))=32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*'),
 data TEXT NOT NULL CHECK(json_valid(data) AND json_type(data)='object'),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT, deleted_at TEXT,
 board_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.boardId')) STORED NOT NULL REFERENCES boards(id) DEFERRABLE INITIALLY DEFERRED,
 status_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.statusId')) STORED NOT NULL,
 FOREIGN KEY(board_id,status_id) REFERENCES statuses(board_id,id) DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX notes_column_order ON notes(board_id, status_id, (archived_at IS NOT NULL), json_extract(data,'$.position'), id)
 WHERE deleted_at IS NULL;
CREATE TRIGGER notes_no_delete BEFORE DELETE ON notes BEGIN SELECT RAISE(ABORT,'Physical deletion is disabled'); END;
