-- Expiry scans only transient live replays, including after portable restore.
CREATE INDEX request_replays_transient_expiry ON request_replays(expires_at)
    WHERE deleted_at IS NULL AND actor_key <> 'managed-local'
      AND response->'retainForLocalDraft' IS DISTINCT FROM 'true'::jsonb;
