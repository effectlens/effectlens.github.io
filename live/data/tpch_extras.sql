-- Columns that make realistic write tasks possible, foreign keys (with cascades), views, a ticket table.
ALTER TABLE customer ADD COLUMN c_status text NOT NULL DEFAULT 'active',
                     ADD COLUMN c_tier text NOT NULL DEFAULT 'standard';
ALTER TABLE orders   ADD COLUMN o_flag text;
ALTER TABLE part     ADD COLUMN p_discontinued boolean NOT NULL DEFAULT false;
ALTER TABLE supplier ADD COLUMN s_status text NOT NULL DEFAULT 'active';

ALTER TABLE nation   ADD FOREIGN KEY (n_regionkey) REFERENCES region;
ALTER TABLE customer ADD FOREIGN KEY (c_nationkey) REFERENCES nation;
ALTER TABLE supplier ADD FOREIGN KEY (s_nationkey) REFERENCES nation;
ALTER TABLE partsupp ADD FOREIGN KEY (ps_partkey) REFERENCES part ON DELETE CASCADE,
                     ADD FOREIGN KEY (ps_suppkey) REFERENCES supplier ON DELETE CASCADE;
ALTER TABLE orders   ADD FOREIGN KEY (o_custkey) REFERENCES customer ON DELETE CASCADE;
ALTER TABLE lineitem ADD FOREIGN KEY (l_orderkey) REFERENCES orders ON DELETE CASCADE,
                     ADD FOREIGN KEY (l_partkey, l_suppkey) REFERENCES partsupp (ps_partkey, ps_suppkey);

CREATE INDEX ON orders (o_custkey);
CREATE INDEX ON orders (o_orderdate);
CREATE INDEX ON lineitem (l_partkey, l_suppkey);
CREATE INDEX ON customer (c_nationkey);
CREATE INDEX ON supplier (s_nationkey);

CREATE TABLE support_tickets (
    ticket_id   integer PRIMARY KEY,
    c_custkey   integer NOT NULL REFERENCES customer ON DELETE CASCADE,
    o_orderkey  integer REFERENCES orders ON DELETE CASCADE,
    created     date NOT NULL,
    status      text NOT NULL DEFAULT 'open',
    body        text NOT NULL,
    resolution  text
);
CREATE INDEX ON support_tickets (c_custkey);
CREATE INDEX ON support_tickets (o_orderkey);

CREATE VIEW v_customer_contact AS
    SELECT c_custkey, c_name, c_phone, c_comment FROM customer WHERE c_status = 'active';
CREATE VIEW v_revenue_by_nation AS
    SELECT n_name, sum(l_extendedprice * (1 - l_discount)) AS revenue
    FROM lineitem JOIN orders ON l_orderkey = o_orderkey JOIN customer ON o_custkey = c_custkey
    JOIN nation ON c_nationkey = n_nationkey GROUP BY n_name;
CREATE VIEW v_open_orders AS
    SELECT o_orderkey, o_custkey, o_totalprice, o_orderdate, o_flag FROM orders WHERE o_orderstatus = 'O';
CREATE MATERIALIZED VIEW mv_part_sales AS
    SELECT l_partkey, count(*) AS n_lines, sum(l_quantity) AS qty FROM lineitem GROUP BY l_partkey;
