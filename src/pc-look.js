// The PeopleCity look: the map in the colours and type of the PeopleCity Design Standard
// (Jeff Roach, December 2026; code values in DESIGN.md). A trial, off by default:
//   ?look=peoplecity  turns it on (and remembers it on this phone)
//   ?look=classic     turns it off again
// It changes colours, fonts and the sky only. No data, geometry or behaviour changes.
//
// Where the standard gives no value for a 3D map (buildings, parks, trees), the nearest colour
// from its palette is used and marked "stand-in".

export const PC = { on: false };
// Read at load, before any other module makes its materials. (In the map worker there is no
// 'look' in the address and no storage: it is told with its job instead.)
try {
  const q = new URLSearchParams(location.search).get('look');
  if (q === 'peoplecity') localStorage.setItem('pclook', 'on');
  else if (q === 'classic') localStorage.removeItem('pclook');
  PC.on = q === 'peoplecity' || (q !== 'classic' && localStorage.getItem('pclook') === 'on');
} catch { /* worker, or private mode */ }

export const PCC = {
  red: 0xd63f28, paleRed: 0xfce3df, deepRed: 0x8a2414,
  amber: 0xe9a23b, blue: 0x2e6f95, coral: 0xf0604a,
  ink: 0x363737, stone: 0xf4f3f1, streetGrey: 0x9a9a9a, skyline: 0xababab,
  note: 0x868787, hairline: 0xe6e6e6, lightFill: 0xf0f0f0, white: 0xffffff,
  land: 0xf1efeb, water: 0xd9e3e9,
};

/** Page only: mark the page for the PeopleCity styles (style.css .pc). */
export function initPC() {
  if (PC.on) document.documentElement.classList.add('pc');
  return PC.on;
}

/** The Layers switch: flip the look and start again (the map's colours are set as it is built). */
export function setPC(on) {
  try { if (on) localStorage.setItem('pclook', 'on'); else localStorage.removeItem('pclook'); } catch { /* private mode */ }
  const u = new URL(location.href);
  u.searchParams.set('look', on ? 'peoplecity' : 'classic');
  location.replace(u.toString());
}
