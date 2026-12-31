-- Use a separate psql connection. Only session-local data is generated.
\set ON_ERROR_STOP on
\timing on
\if :{?events}
\else
\set events 1000000
\endif
CREATE TEMP TABLE journey_events AS
SELECT i AS event_id, (i*7919::bigint % 50000)::int AS shopper,
       (ARRAY['paris','kyoto','rome','london','tokyo','barcelona'])[1+i%6] AS city,
       CASE WHEN i%100<3 THEN 'paid' WHEN i%100<10 THEN 'checkout'
            WHEN i%100<40 THEN 'ask' ELSE 'view' END AS action,
       now()-i*interval '1 second' AS occurred
FROM generate_series(1, :events) i;
ANALYZE journey_events;
SELECT action,count(*) FROM journey_events GROUP BY action ORDER BY count(*) DESC;
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM journey_events WHERE shopper=42 ORDER BY occurred DESC LIMIT 10;
CREATE INDEX shopper_recent ON journey_events(shopper, occurred DESC);
ANALYZE journey_events;
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM journey_events WHERE shopper=42 ORDER BY occurred DESC LIMIT 10;
SELECT pg_size_pretty(pg_total_relation_size('journey_events')) AS total_with_index;
