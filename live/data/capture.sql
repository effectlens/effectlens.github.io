-- EffectLens change capture. Installed once in each base database; copied into every branch.
-- Every row-level change is logged with the agent step that caused it (session setting effectlens.step),
-- including rows changed indirectly by ON DELETE CASCADE and by user triggers.

CREATE TABLE IF NOT EXISTS el_changelog (
    id        bigserial PRIMARY KEY,
    ts        timestamptz NOT NULL DEFAULT clock_timestamp(),
    step      text,
    tbl       text NOT NULL,
    op        text NOT NULL,
    pk        jsonb,
    old_row   jsonb,
    new_row   jsonb
);

CREATE OR REPLACE FUNCTION el_capture() RETURNS trigger AS $$
DECLARE
    r   jsonb;
    pkv jsonb;
    tbl text := TG_TABLE_NAME;
BEGIN
    -- TG_ARGV[0] = '=' || table name, then the primary-key columns. A partition runs the trigger cloned from its
    -- partitioned parent, so it logs under the parent's name without a catalog lookup per row.
    IF TG_NARGS > 0 AND left(TG_ARGV[0], 1) = '=' THEN tbl := substr(TG_ARGV[0], 2); END IF;
    IF TG_OP = 'DELETE' THEN r := to_jsonb(OLD); ELSE r := to_jsonb(NEW); END IF;
    IF TG_NARGS <= 1 THEN
        pkv := r;                                  -- no primary key: the whole row is the key
    ELSE
        SELECT jsonb_object_agg(k, r -> k) INTO pkv FROM unnest(TG_ARGV[1:TG_NARGS - 1]) AS k;
    END IF;
    INSERT INTO el_changelog(step, tbl, op, pk, old_row, new_row)
    VALUES (current_setting('effectlens.step', true), tbl, TG_OP, pkv,
            CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
            CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
    RETURN NULL;
END
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION el_capture_truncate() RETURNS trigger AS $$
DECLARE n bigint;
BEGIN
    EXECUTE format('SELECT count(*) FROM %I', TG_TABLE_NAME) INTO n;
    INSERT INTO el_changelog(step, tbl, op, pk, old_row, new_row)
    VALUES (current_setting('effectlens.step', true), TG_TABLE_NAME, 'TRUNCATE', NULL,
            jsonb_build_object('rows', n), NULL);
    RETURN NULL;
END
$$ LANGUAGE plpgsql;

-- @gate: everything below is also run by capture.ensure_gate on databases installed before gating existed.
-- Gating (production only). With a row for the current database, row triggers carry a WHEN clause: they log a change
-- only if the session set effectlens.step (agent sessions and replays), or the writer logged in as the agent role, or
-- the database is not the one named in the row. A branch is a copy under another name, so on a branch every write is
-- logged whatever the step; the agent role is always logged on production too. Ordinary production clients pay the
-- trigger call and the WHEN test only. No row (the default of install_capture) = every client is logged.
CREATE TABLE IF NOT EXISTS el_capture_gate (
    dbname      text PRIMARY KEY,
    agent_role  text
);
REVOKE ALL ON el_capture_gate FROM PUBLIC;

-- Install capture triggers on every user table that does not have them yet (also tables the agent creates).
CREATE OR REPLACE FUNCTION el_install_triggers() RETURNS integer AS $$
DECLARE
    t     record;
    g     record;
    pk    text[];
    args  text;
    gw    text := '';
    n     integer := 0;
BEGIN
    SELECT * INTO g FROM el_capture_gate WHERE dbname = current_database();
    IF FOUND THEN
        gw := format('WHEN (coalesce(current_setting(%L, true), %L) <> %L OR current_database() <> %L',
                     'effectlens.step', '', '', g.dbname);
        IF coalesce(g.agent_role, '') <> '' THEN
            gw := gw || format(' OR session_user = %L', g.agent_role);
        END IF;
        gw := gw || ') ';
    END IF;
    FOR t IN
        SELECT c.oid, c.relname
        FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
        WHERE ns.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname NOT LIKE 'el\_%'
          AND NOT c.relispartition   -- partitions get the trigger cloned from their partitioned parent
    LOOP
        IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = t.oid AND tgname = 'el_capture_row') THEN
            CONTINUE;
        END IF;
        SELECT array_agg(a.attname::text ORDER BY array_position(i.indkey::int2[], a.attnum))
          INTO pk
          FROM pg_index i
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
         WHERE i.indrelid = t.oid AND i.indisprimary;
        args := quote_literal('=' || t.relname);
        IF pk IS NOT NULL THEN
            SELECT args || ', ' || string_agg(quote_literal(x), ', ') INTO args FROM unnest(pk) AS x;
        END IF;
        EXECUTE format('CREATE TRIGGER el_capture_row AFTER INSERT OR UPDATE OR DELETE ON %I '
                       'FOR EACH ROW %sEXECUTE FUNCTION el_capture(%s)', t.relname, gw, args);
        EXECUTE format('CREATE TRIGGER el_capture_trunc BEFORE TRUNCATE ON %I '
                       'FOR EACH STATEMENT EXECUTE FUNCTION el_capture_truncate()', t.relname);
        n := n + 1;
    END LOOP;
    RETURN n;
END
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public;

-- Turn gating on (p_on, for the current database and agent role p_role) or off, and reinstall the row triggers in one
-- transaction (writers wait on the table locks, so no write goes unlogged in between). Administrator only.
CREATE OR REPLACE FUNCTION el_set_gate(p_on boolean, p_role text) RETURNS integer AS $$
DECLARE t record;
BEGIN
    DELETE FROM el_capture_gate;
    IF p_on THEN
        INSERT INTO el_capture_gate(dbname, agent_role) VALUES (current_database(), nullif(p_role, ''));
    END IF;
    FOR t IN SELECT c.relname FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
               JOIN pg_namespace ns ON ns.oid = c.relnamespace
              WHERE tg.tgname = 'el_capture_row' AND tg.tgparentid = 0 AND ns.nspname = 'public'
    LOOP
        EXECUTE format('DROP TRIGGER el_capture_row ON %I', t.relname);
        EXECUTE format('DROP TRIGGER IF EXISTS el_capture_trunc ON %I', t.relname);
    END LOOP;
    RETURN el_install_triggers();
END
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION el_set_gate(boolean, text) FROM PUBLIC;
