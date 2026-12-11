#!/usr/bin/env python3
"""WCAG contrast ratio between two hex colors. Standard library only.

    contrast.py FOREGROUND BACKGROUND     exits 0 at 4.5:1 or more, else 1
    contrast.py --selftest

Colors are #rgb, #rgba, #rrggbb or #rrggbbaa. A translucent foreground is blended
over the background; a translucent background is blended over white.
"""

import re
import sys

HEX = re.compile(r"#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})", re.I)


def parse(text):
    match = HEX.fullmatch(text.strip())
    if not match:
        raise ValueError(f"not a hex color: {text!r}")
    digits = match.group(1)
    if len(digits) <= 4:
        digits = "".join(c * 2 for c in digits)
    r, g, b, a = bytes.fromhex(digits.ljust(8, "f"))
    return (r, g, b), a / 255


def blend(rgb, alpha, under):
    return tuple(c * alpha + u * (1 - alpha) for c, u in zip(rgb, under))


def luminance(rgb):
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
              for c in (v / 255 for v in rgb)]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def ratio(foreground, background):
    ground = blend(*parse(background), (255, 255, 255))
    ink = blend(*parse(foreground), ground)
    light, dark = sorted((luminance(ink), luminance(ground)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


def selftest():
    cases = [("#000", "#fff", 21.0), ("#fff", "#fff", 1.0), ("#767676", "#ffffff", 4.54),
             ("#777", "#fff", 4.48), ("#00000080", "#fff", 4.0), ("#000", "#fff0", 21.0)]
    for fg, bg, expected in cases:
        assert abs(ratio(fg, bg) - expected) < 0.01, (fg, bg, ratio(fg, bg))
    for bad in ("red", "#12345", ""):
        try:
            parse(bad)
        except ValueError:
            continue
        raise AssertionError(f"accepted {bad!r}")
    print(f"{len(cases) + 3} passed")


def main(args):
    if args == ["--selftest"]:
        selftest()
        return 0
    if len(args) != 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    try:
        value = ratio(*args)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    # Compare unrounded: 4.499 displays as 4.50 but still fails.
    print(f"{value:.2f}:1")
    for label, minimum in (("text", 4.5), ("large text, control edges", 3.0)):
        print(f"  {label} ({minimum}:1): {'pass' if value >= minimum else 'FAIL'}")
    return 0 if value >= 4.5 else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
