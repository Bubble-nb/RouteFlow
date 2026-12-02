"""Create or inspect one-use RouteFlow invite codes.

Usage (from D:\\RouteFlow\\backend):
  .venv\\Scripts\\python scripts\\create_invites.py --count 5
  .venv\\Scripts\\python scripts\\create_invites.py --list
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.api.trace import create_invite_codes, list_unused_invite_codes  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=0)
    parser.add_argument("--list", action="store_true")
    args = parser.parse_args()

    if args.count > 0:
        for code in create_invite_codes(args.count):
            print(code)
    if args.list:
        for code in list_unused_invite_codes():
            print(code)


if __name__ == "__main__":
    main()
