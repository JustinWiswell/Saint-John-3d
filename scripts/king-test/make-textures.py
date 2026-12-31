"""Makes the tileable surfaces for the King Street dusk test (public/king/*.webp).
Everything is generated from noise here: no photos and no third-party textures.
  python3 scripts/king-test/make-textures.py
<name>.webp   colour
<name>_n.webp surface slope in R,G and height in B
"""
import os
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'king')
N = 1024
rng = np.random.default_rng(1785)


def noise(beta, n=N, sx=1.0, sy=1.0, lo=0.0):
    """Tileable noise, power spectrum 1/f^beta, roughly 0..1. sx, sy stretch it."""
    f = np.fft.fft2(rng.standard_normal((n, n)))
    ky, kx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing='ij')
    k = np.hypot(kx * sx, ky * sy)
    k[0, 0] = 1
    a = np.where(k < lo, 0, k ** (-beta / 2))
    a[0, 0] = 0
    r = np.real(np.fft.ifft2(f * a))
    r = (r - r.mean()) / r.std()
    return np.clip(0.5 + r * 0.2, 0, 1)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


V, U = np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N, indexing='ij')


def blocks(cols, rows, w, h, joint, shift=.5, wobble=.0):
    """Running bond. Returns the distance inside each block's edge (m), and per-block randoms."""
    wu = (noise(3) - .5) * wobble
    wv = (noise(3) - .5) * wobble
    y = ((V + wv) % 1) * rows
    row = np.floor(y).astype(int) % rows
    x = (((U + wu) % 1) * cols + (row % 2) * shift) % cols
    col = np.floor(x).astype(int) % cols
    fx, fy = x % 1, y % 1
    dx = np.minimum(fx, 1 - fx) * w
    dy = np.minimum(fy, 1 - fy) * h
    d = np.minimum(dx, dy) - joint / 2
    r = rng.random((rows, cols, 4))[row, col]
    return d, r


def save(name, rgb, height, size, strength=1.0):
    """size: metres across the tile; height in metres."""
    px = size / N
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * px) * strength
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * px) * strength
    h = (height - height.min()) / (np.ptp(height) + 1e-9)
    n = np.stack([.5 - gx * .5, .5 + gy * .5, h], -1)
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=82, method=6)
    Image.fromarray((np.clip(n, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{name}_n.webp', quality=86, method=6)


def tint(c):
    return np.array(c)[None, None, :]


fine = noise(.6)
grit = noise(1.4)
cloud = noise(3)
streak = noise(2.2, sx=5, sy=.6)

# Brick wall, 1.76 x 1.80 m: 8 bricks by 24 courses
d, r = blocks(8, 24, .22, .075, .011, wobble=.0035)
face = smooth(-.001, .005, d + (grit - .5) * .004)
base = tint([.50, .235, .165]) * (1 + (r[..., :1] - .5) * .55) + tint([.10, .05, .02]) * (r[..., 1:2] - .5)
base = np.where(r[..., 2:3] > .93, base * .55, base)
base *= (.78 + .44 * grit)[..., None] * (.85 + .3 * cloud)[..., None]
mortar = tint([.47, .42, .37]) * (.75 + .5 * fine)[..., None]
save('brick', mortar + (base - mortar) * face[..., None],
     face * .006 + (fine - .5) * .0016 + (grit - .5) * .003 + (r[..., 3] - .5) * .002 * face, 1.76, .8)

# Dressed sandstone, 2.4 x 2.4 m: 2 blocks by 5 courses
d, r = blocks(2, 5, 1.2, .48, .008)
face = smooth(-.001, .009, d)
base = tint([.70, .60, .47]) * (1 + (r[..., :1] - .5) * .22) + tint([.05, .01, -.03]) * (r[..., 1:2] - .5)
base = base * (.82 + .36 * noise(2.4, sx=.35, sy=2))[..., None] * (.86 + .28 * grit)[..., None]
base = base * (1 - .14 * smooth(.45, .9, streak))[..., None]
save('stone', base * (.45 + .55 * face)[..., None], face * .007 + (grit - .5) * .003 + (fine - .5) * .0012, 2.4, .9)


# Asphalt, 4 x 4 m: stones in tar, hairline cracks along the edges of warped cells
def cells(n, warp):
    p = rng.random((n, n, 2))
    wu, wv = (noise(2.4) - .5) * warp, (noise(2.4) - .5) * warp
    x, y = ((U + wu) % 1) * n, ((V + wv) % 1) * n
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    d1 = np.full((N, N), 9.); d2 = d1.copy()
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            q = p[(iy + j) % n, (ix + i) % n]
            e = np.hypot(ix + i + q[..., 0] - x, iy + j + q[..., 1] - y)
            d2 = np.where(e < d1, d1, np.minimum(d2, e))
            d1 = np.minimum(d1, e)
    return d1, d2 - d1


a, edge = cells(170, 0)
stones = smooth(.62, .2, a)
_, big = cells(3, .22)
_, small = cells(9, .12)
where = smooth(.52, .72, noise(3.2))
crack = np.maximum(smooth(.018, .004, big) * smooth(.35, .55, noise(2.6)), smooth(.045, .012, small) * where)
shade = .30 + .17 * stones * noise(.8) + .10 * (cloud - .5) + .09 * (grit - .5)
rgb = shade[..., None] * tint([1.0, .985, .96])
rgb = rgb * (1 - .72 * crack)[..., None]
save('asphalt', rgb, stones * .0022 * (1 - crack) - crack * .009 + (grit - .5) * .002, 4, .8)

# Concrete walk, 3 x 3 m: 1.5 m flags, broom finish
d, r = blocks(2, 2, 1.5, 1.5, .012, shift=0)
face = smooth(0, .012, d)
broom = noise(.5, sx=.15, sy=5)
stain = noise(3.4)
base = tint([.60, .575, .53]) * (1 + (r[..., :1] - .5) * .14)
base = base * (.86 + .28 * grit)[..., None] * (.93 + .14 * broom)[..., None] * (1 - .12 * smooth(.6, .9, stain))[..., None]
save('walk', base * (.42 + .58 * face)[..., None], face * .006 + (broom - .5) * .0012 + (fine - .5) * .001, 3, .8)

# Red clay pavers, 1.6 x 1.6 m: 200 x 100 mm, running bond
d, r = blocks(8, 16, .2, .1, .006, wobble=.003)
face = smooth(-.0005, .006, d + (grit - .5) * .002)
base = tint([.50, .27, .205]) * (1 + (r[..., :1] - .5) * .62) + tint([.07, .05, .05]) * (r[..., 1:2] - .5)
base = base * (.8 + .4 * grit)[..., None] * (.84 + .32 * cloud)[..., None]
sand = tint([.34, .30, .26]) * (.7 + .6 * fine)[..., None]
save('paver', sand + (base - sand) * face[..., None], face * .006 + (fine - .5) * .0012 + (r[..., 3] - .5) * .003 * face, 1.6, .8)

# Four independent noises for the sky, stains and leaves
n4 = np.stack([noise(b, 512) for b in (2.6, 3.2, 2.0, 1.2)], -1)
Image.fromarray((n4[..., :3] * 255).astype(np.uint8)).save(f'{OUT}/noise.webp', quality=92, method=6)
