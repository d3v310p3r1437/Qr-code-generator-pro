"""Builds the app icons from the Toono logo. Run: python3 scripts/make-icons.py (needs cairosvg)."""
import math, os, sys
import cairosvg

BG = '#1E2672'; GOLD = '#F6B53A'; WHITE = '#FFFFFF'

def motif(rays=True, bold=False, scale=1.0):
    fw, ring_r, ring_w, cross_w = (40, 60, 24, 16) if bold else (34, 50, 18, 12)
    b = f'<g transform="translate(256 256) scale({scale}) translate(-256 -256)">'
    if rays:
        b += '<defs><clipPath id="in"><rect x="138" y="138" width="236" height="236" rx="48"/></clipPath></defs><g clip-path="url(#in)">'
        for i in range(16):
            a = i * math.pi / 8
            b += (f'<line x1="{256+66*math.cos(a):.1f}" y1="{256+66*math.sin(a):.1f}" x2="{256+200*math.cos(a):.1f}" '
                  f'y2="{256+200*math.sin(a):.1f}" stroke="{GOLD}" stroke-opacity="0.55" stroke-width="7" stroke-linecap="round"/>')
        b += '</g>'
    b += f'<rect x="{104+fw/2}" y="{104+fw/2}" width="{304-fw}" height="{304-fw}" rx="64" fill="none" stroke="{WHITE}" stroke-width="{fw}"/>'
    arm = ring_r - 8
    b += f'<circle cx="256" cy="256" r="{ring_r}" fill="none" stroke="{GOLD}" stroke-width="{ring_w}"/>'
    b += f'<path d="M{256-arm} 256H{256+arm}M256 {256-arm}V{256+arm}" stroke="{GOLD}" stroke-width="{cross_w}"/>'
    return b + '</g>'

def svg(body, rounded=False):
    bg = f'<rect width="512" height="512" rx="{115 if rounded else 0}" fill="{BG}"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">{bg}{body}</svg>'

out = sys.argv[1] if len(sys.argv) > 1 else 'public/icons'
files = {
    'icon-512.png': (svg(motif(), True), 512),
    'icon-192.png': (svg(motif(), True), 192),
    'icon-maskable-512.png': (svg(motif(scale=0.92)), 512),
    'apple-touch-icon.png': (svg(motif(scale=1.12)), 180),
    'favicon-32.png': (svg(motif(rays=False, bold=True, scale=1.2), True), 32),
}
for name, (s, px) in files.items():
    cairosvg.svg2png(bytestring=s.encode(), write_to=os.path.join(out, name), output_width=px, output_height=px)
open(os.path.join(out, 'favicon.svg'), 'w').write(svg(motif(rays=False, bold=True, scale=1.2), True))
open(os.path.join(out, 'logo.svg'), 'w').write(svg(motif()))
print('ok')
