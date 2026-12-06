[out:json][timeout:180];
(
  way["railway"="rail"]({{bbox}});
  way["route"="ferry"]({{bbox}});
);
out geom;
