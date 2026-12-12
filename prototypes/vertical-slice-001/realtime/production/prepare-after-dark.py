"""Derive the AFTER DARK stills from checked-in character cards and runtime captures."""
import argparse
from pathlib import Path

from PIL import Image, ImageEnhance, ImageOps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("captures", type=Path, help="V0.4 runtime-evidence directory")
parser.add_argument("blackout", type=Path, help="BLACKØUT runtime evidence directory")
args = parser.parse_args()
root = Path(__file__).resolve().parents[4]
target = root / "prototypes/vertical-slice-001/public/assets/after-dark"


def read(path):
    with Image.open(path) as source:
        return source.convert("RGB")


def crop(image, bounds):
    return image.crop(tuple(round(v * size) for v, size in zip(bounds, image.size * 2)))


def save(image, name, quality=85):
    image.save(target / (name + ".webp"), "WEBP", quality=quality, method=6)


def grade(image, color, amount):
    tint = ImageOps.colorize(ImageOps.grayscale(image), "#090708", color)
    return Image.blend(image, tint, amount)


portrait_windows = {
    "3eys": (.173, .749), "andu": (.150, .701), "greatlegs": (.144, .718),
    "highsmokezz": (.156, .732), "john-wick": (.155, .733), "kass": (.160, .735),
    "leda": (.151, .723), "noah-buddy": (.165, .735), "sam": (.161, .706),
    "squeaky": (.157, .739), "taytrash": (.143, .708), "wescoastin": (.155, .740),
}
portraits = {}
for directory in sorted((root / "public/characters").iterdir()):
    card = directory / "suspect.webp"
    if card.is_file():
        top, bottom = portrait_windows.get(directory.name, (.155, .730))
        portrait = crop(read(card), (.103, top, .898, bottom))
        portraits[directory.name] = portrait
        save(ImageOps.fit(grade(portrait, "#f6d7af", .12), (730, 780), centering=(.5, 0)), "portrait-" + directory.name)

groups = [
    ("sam", "kass", "andu"),
    ("greatlegs", "leda", "squeaky"),
    ("john-wick", "highsmokezz", "wescoastin"),
    ("taytrash", "noah-buddy", "3eys"),
]
for index, group in enumerate(groups, 1):
    sheet = Image.new("RGB", (1190, 880), "#1a1111")
    for column, slug in enumerate(group):
        photo = ImageOps.fit(grade(portraits[slug], "#e5c9a8", .36), (350, 528), centering=(.5, .38))
        photo = ImageOps.expand(photo, border=(12, 12, 12, 36), fill="#a49378")
        photo = photo.rotate([10, -5, -10][column], resample=Image.Resampling.BICUBIC, expand=True, fillcolor="#1a1111")
        sheet.paste(photo, (column * 348 - 4, [138, 65, 157][column]))
    save(sheet, "cast-" + str(index))

details = {
    "sam": (.22, .01, .83, .60), "kass": (.23, .03, .84, .63),
    "greatlegs": (.20, .03, .80, .64), "leda": (.19, .10, .81, .72),
    "john-wick": (.17, .01, .79, .64), "andu": (.19, .05, .80, .67),
}
for slug, bounds in details.items():
    save(ImageOps.fit(grade(crop(portraits[slug], bounds), "#edab91", .23), (720, 740)), "detail-" + slug)

scenes = {
    "hq-vault": (args.captures, "tour-vault.jpg", "hq"),
    "hq-workshop": (args.captures, "04-workshop-ignition.jpg", "hq"),
    "hq-high-roller": (args.captures, "tour-high.jpg", "hq"),
    "hq-casino": (args.captures, "10-casino-crew.jpg", "hq"),
    "blackout-gate": (args.captures, "07-closed-gate.jpg", "blackout"),
    "blackout-tunnels": (args.captures, "06-underbelly.jpg", "blackout"),
    "blackout-flashlight": (args.blackout, "flashlight.jpg", "blackout"),
    "blackout-control": (args.captures, "tour-control.jpg", "blackout"),
}
for slug, (folder, file, mode) in scenes.items():
    frame = crop(read(folder / file), (.06, .18, .96, .81))
    frame = ImageEnhance.Brightness(frame).enhance(1.3 if mode == "hq" else 1.15)
    save(grade(frame, "#e3bd8f" if mode == "hq" else "#96ada9", .36), slug)
