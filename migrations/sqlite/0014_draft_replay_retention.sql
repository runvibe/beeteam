-- Expiry scans only transient live replays, including after portable restore.
CREATE INDEX request_replays_transient_expiry ON request_replays(julianday(expires_at))
    WHERE deleted_at IS NULL AND actor_key <> 'managed-local'
      AND json_type(response,'$.retainForLocalDraft') IS NOT 'true';
