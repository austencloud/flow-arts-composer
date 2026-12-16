"""Draws the Flowfest Sim Start menu icon: a tent under festival lights with a fire in front.
python make-icon.py <out.ico> [preview.png]"""
import math
import sys
from PIL import Image, ImageDraw, ImageFilter

S = 1024  # draw big, shrink for each icon size

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))

def draw():
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    # night sky square with soft corners, dusk at the bottom
    sky = Image.new('RGBA', (S, S))
    px = sky.load()
    top, mid, low = (14, 28, 48), (34, 52, 82), (196, 104, 58)
    for y in range(S):
        t = y / (S - 1)
        c = lerp(top, mid, t / .62) if t < .62 else lerp(mid, low, (t - .62) / .38)
        for x in range(S):
            px[x, y] = c + (255,)
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=210, fill=255)
    img.paste(sky, (0, 0), mask)
    d = ImageDraw.Draw(img)
    # dark ground and tree line
    d.polygon([(0, 760), (180, 700), (420, 730), (640, 690), (860, 720), (S, 700), (S, S), (0, S)], fill=(12, 20, 22, 255))
    img.putalpha(Image.composite(img.getchannel('A'), Image.new('L', (S, S), 0), mask))
    d = ImageDraw.Draw(img)
    # tent
    apex, left, right = (512, 300), (190, 760), (834, 760)
    d.polygon([apex, left, right], fill=(232, 222, 200, 255))
    d.polygon([apex, (512, 760), right], fill=(196, 184, 160, 255))
    d.polygon([(512, 470), (430, 760), (594, 760)], fill=(40, 30, 28, 255))
    # string of lights from the apex out to both sides, sagging
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    g = ImageDraw.Draw(glow)
    bulbs = []
    for side in (-1, 1):
        x0, y0, x1, y1 = 512, 300, 512 + side * 470, 430
        pts = []
        for i in range(41):
            t = i / 40
            x = x0 + (x1 - x0) * t
            y = y0 + (y1 - y0) * t + math.sin(t * math.pi) * 70
            pts.append((x, y))
        d.line(pts, fill=(20, 22, 26, 255), width=7)
        bulbs += [pts[i] for i in range(4, 41, 6)]
    for (x, y) in bulbs:
        g.ellipse((x - 34, y - 34, x + 34, y + 34), fill=(255, 196, 90, 120))
    # the fire in front of the tent
    fx, fy = 512, 860
    g.ellipse((fx - 190, fy - 150, fx + 190, fy + 110), fill=(255, 140, 40, 120))
    glow = glow.filter(ImageFilter.GaussianBlur(26))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)
    for (x, y) in bulbs:
        d.ellipse((x - 15, y - 15, x + 15, y + 15), fill=(255, 226, 150, 255))
    d.polygon([(fx, fy - 170), (fx + 70, fy - 30), (fx + 52, fy + 40), (fx - 52, fy + 40), (fx - 70, fy - 30)], fill=(255, 150, 40, 255))
    d.polygon([(fx, fy - 95), (fx + 38, fy - 5), (fx + 26, fy + 38), (fx - 26, fy + 38), (fx - 38, fy - 5)], fill=(255, 226, 120, 255))
    d.rounded_rectangle((fx - 110, fy + 36, fx + 110, fy + 62), radius=12, fill=(70, 42, 30, 255))
    img.putalpha(Image.composite(img.getchannel('A'), Image.new('L', (S, S), 0), mask))
    return img

if __name__ == '__main__':
    art = draw()
    sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
    art.resize((256, 256), Image.LANCZOS).save(sys.argv[1], sizes=sizes)
    if len(sys.argv) > 2:
        art.resize((256, 256), Image.LANCZOS).save(sys.argv[2])
