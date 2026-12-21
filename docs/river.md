# Surface flow near Reversing Falls

This visual estimate drives current direction and texture speed only. It does
not change navigation depths, upstream geometry, tide predictions or AIS.
The model does not compute water velocity in metres per second.

The existing live tide job runs the gauge update even when reusing a fresh
CHS tide file. It bundles hourly means from ECCC's provisional
[hydrometric CSV files](https://dd.weather.gc.ca/today/hydrometric/csv/NB/)
in the live tides.json. Daily files backfill roughly a month. Hourly files
update the tail. Each hour needs at least nine five-minute samples.
The app uses at least 22 of the previous 25 hours to reduce tidal oscillation.
After three hours without a new reading, observations fade out over three
hours. The simulation clock selects observations for replay.

## Calibration

Download the ECCC GeoMet daily means for
[Saint John](https://api.weather.gc.ca/collections/hydrometric-daily-mean/items?STATION_NUMBER=01AP005&datetime=2016-01-01/2025-12-31&limit=5000&f=json)
and [Grand Falls](https://api.weather.gc.ca/collections/hydrometric-daily-mean/items?STATION_NUMBER=01AF002&datetime=2016-01-01/2025-12-31&limit=5000&f=json).
Use non-null LEVEL for Saint John and DISCHARGE for Grand Falls.
The strongest correlation across lags of 0–9 days was at two days.
This statistical lag does not represent a fixed water travel time.

Excluding 2018, the Saint John median was 1.4345 m. Subtract this from
the smoothed local level and add the anomaly to the ordinary slack model
in tides.js. This avoids comparing absolute heights on different datums.
During local outages, use the least-squares fit across 2,999 paired days
(excluding 2018), with Q in m³/s measured two days earlier at Grand Falls.

    estimated Saint John level in metres = 1.19092 + 0.00103052 × Q

This proxy misses tributaries, reservoir operations and local backwater.
With no usable inputs the model returns to ordinary CHS slack timing.
The optional map configuration extraRiverHeadMetres is an additive scenario
offset. Keep it at zero for gauge-driven use.

The May 7, 2018 daily mean was 5.682 m. The May 5 discharge was 5,140 m³/s.
The regression overestimates that extreme by about 0.81 m. The regression
and observed level each suppress reversal in the synthetic cycle test.
This is a stress test, not a reconstruction of that day's tides.
