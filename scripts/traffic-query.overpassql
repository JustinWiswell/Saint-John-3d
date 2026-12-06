[out:json][timeout:180];
(
  way["railway"="rail"]({{bbox}});
  way["route"="ferry"]({{bbox}});
);
out geom;
nwr["name"~"Rodney|Barrack Point|Long Wharf|Pugsley|Marco Polo|Navy Island|Irving Oil|Lower Cove|Atlantic Towing",i]({{bbox}});
out center tags;
