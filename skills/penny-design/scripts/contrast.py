#!/usr/bin/env python3
"""WCAG contrast ratio between two hex colors. Standard library only.

    contrast.py FOREGROUND BACKGROUND [UNDERLAYER]   exits 0 at 4.5:1, else 1
    contrast.py --selftest

Colors are #rgb, #rgba, #rrggbb or #rrggbbaa. A translucent foreground is blended
over the background; a translucent background is blended over UNDERLAYER, which
defaults to white.

Pass the real UNDERLAYER whenever the background is translucent. The default is
an assumption, not a measurement, and it is optimistic in exactly the case that
matters: #767676 on #ffffff80 reads 4.54:1 over white and 1.42:1 over #202020 —
a pass and an unreadable control from the same two colors. The script says so
on stderr rather than letting the number stand alone.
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


def ratio(foreground, background, underlayer="#ffffff"):
    under, under_alpha = parse(underlayer)
    # A translucent underlayer has nothing behind it to blend over, so its own
    # alpha would simply be discarded and the result would silently describe a
    # stack that does not exist. Refuse rather than answer the wrong question.
    if under_alpha < 1:
        raise ValueError(
            f"underlayer {underlayer!r} is translucent; give the opaque colour "
            "behind the whole stack"
        )
    ground = blend(*parse(background), under)
    ink = blend(*parse(foreground), ground)
    light, dark = sorted((luminance(ink), luminance(ground)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


def selftest():
    cases = [("#000", "#fff", 21.0), ("#fff", "#fff", 1.0), ("#767676", "#ffffff", 4.54),
             ("#777", "#fff", 4.48), ("#00000080", "#fff", 4.0), ("#000", "#fff0", 21.0)]
    for fg, bg, expected in cases:
        assert abs(ratio(fg, bg) - expected) < 0.01, (fg, bg, ratio(fg, bg))
    # The underlayer must actually change the answer for a translucent
    # background: same two colors, pass over white and fail over dark.
    over_white = ratio("#767676", "#ffffff80")
    over_dark = ratio("#767676", "#ffffff80", "#202020")
    assert abs(over_white - 4.54) < 0.01, over_white
    assert abs(over_dark - 1.42) < 0.02, over_dark
    assert ratio("#000", "#fff", "#000") == ratio("#000", "#fff"), "opaque bg ignores underlayer"
    try:
        ratio("#fff", "#0000", "#0000")
    except ValueError:
        pass
    else:
        raise AssertionError("accepted a translucent underlayer")
    for bad in ("red", "#12345", ""):
        try:
            parse(bad)
        except ValueError:
            continue
        raise AssertionError(f"accepted {bad!r}")
    print(f"{len(cases) + 7} passed")


def main(args):
    if args == ["--selftest"]:
        selftest()
        return 0
    if len(args) not in (2, 3):
        print(__doc__.strip(), file=sys.stderr)
        return 2
    try:
        value = ratio(*args)
        _, bg_alpha = parse(args[1])
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    # A translucent background makes the result depend on what is behind it, so
    # a bare pass here is not evidence. Warn unless the caller named it.
    if bg_alpha < 1 and len(args) == 2:
        print(f"warning: {args[1]} is translucent and was blended over white. "
              "Pass the real underlayer as a third argument; over a dark one "
              "this ratio can be several times lower.", file=sys.stderr)
    # Compare unrounded: 4.499 displays as 4.50 but still fails.
    print(f"{value:.2f}:1")
    for label, minimum in (("text", 4.5), ("large text, control edges", 3.0)):
        print(f"  {label} ({minimum}:1): {'pass' if value >= minimum else 'FAIL'}")
    return 0 if value >= 4.5 else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
