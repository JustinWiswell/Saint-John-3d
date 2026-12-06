[out:json][timeout:300][maxsize:536870912];
(
  way["highway"]({{bbox}});
  way["building"]({{bbox}});
  relation["building"]["type"="multipolygon"]({{bbox}});
  way["natural"="water"]({{bbox}});
  relation["natural"="water"]({{bbox}});
  way["waterway"="riverbank"]({{bbox}});
  relation["waterway"="riverbank"]({{bbox}});
  way["natural"="coastline"]({{bbox}});
  way["leisure"~"^(park|pitch|golf_course|playground)$"]({{bbox}});
  way["landuse"~"^(grass|forest|meadow|recreation_ground|cemetery|village_green)$"]({{bbox}});
  way["natural"~"^(wood|scrub|grassland)$"]({{bbox}});
);
out geom;
