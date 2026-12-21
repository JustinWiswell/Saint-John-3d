A rolling one-week log of the boats the "Uptown Saint John" AIS receiver heard in Saint John
harbour, one file per UTC day, rewritten every 15 minutes by .github/workflows/live-ships.yml
(scripts/ais-log.mjs) for the Saint John Digital Twin's time ribbon. Not for navigation.

Contains information from the Open Waters AIS volunteer database (https://openwaters.io/ais/), available under the Open Database License (ODbL) 1.0.
https://opendatacommons.org/licenses/odbl/1-0/

Changes from the source: only boats heard by volunteer receivers inside the harbour area
(45.15..45.32 N, 66.25..65.95 W); for ships that have sailed on, only their reports inside the
area the Uptown Saint John receiver covers; coordinates rounded to 5 decimals; at most one report every
10 s per moving boat and one a minute per boat lying still; days older than a week dropped.
This log is itself available under the ODbL 1.0.
