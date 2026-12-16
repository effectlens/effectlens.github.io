CREATE TABLE region   (r_regionkey integer PRIMARY KEY, r_name text NOT NULL, r_comment text);
CREATE TABLE nation   (n_nationkey integer PRIMARY KEY, n_name text NOT NULL, n_regionkey integer NOT NULL, n_comment text);
CREATE TABLE part     (p_partkey integer PRIMARY KEY, p_name text, p_mfgr text, p_brand text, p_type text,
                       p_size integer, p_container text, p_retailprice numeric(15,2), p_comment text);
CREATE TABLE supplier (s_suppkey integer PRIMARY KEY, s_name text, s_address text, s_nationkey integer,
                       s_phone text, s_acctbal numeric(15,2), s_comment text);
CREATE TABLE partsupp (ps_partkey integer, ps_suppkey integer, ps_availqty integer, ps_supplycost numeric(15,2),
                       ps_comment text, PRIMARY KEY (ps_partkey, ps_suppkey));
CREATE TABLE customer (c_custkey integer PRIMARY KEY, c_name text, c_address text, c_nationkey integer,
                       c_phone text, c_acctbal numeric(15,2), c_mktsegment text, c_comment text);
CREATE TABLE orders   (o_orderkey integer PRIMARY KEY, o_custkey integer, o_orderstatus text,
                       o_totalprice numeric(15,2), o_orderdate date, o_orderpriority text, o_clerk text,
                       o_shippriority integer, o_comment text);
CREATE TABLE lineitem (l_orderkey integer, l_partkey integer, l_suppkey integer, l_linenumber integer,
                       l_quantity numeric(15,2), l_extendedprice numeric(15,2), l_discount numeric(15,2),
                       l_tax numeric(15,2), l_returnflag text, l_linestatus text, l_shipdate date,
                       l_commitdate date, l_receiptdate date, l_shipinstruct text, l_shipmode text,
                       l_comment text, PRIMARY KEY (l_orderkey, l_linenumber));
