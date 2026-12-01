"""Command-line interface for checking and playing stories."""

import argparse
import json
import sys
from collections.abc import Sequence
from dataclasses import asdict
from importlib.resources import files
from io import TextIOWrapper
from pathlib import Path

from .story import Diagnostic, Scene, Story, StoryFormatError, check_story, parse_story


def _example() -> str:
    return files("storygraph").joinpath("data", "example.json").read_text(encoding="utf-8")


def _story(path: Path | None) -> Story:
    try:
        source = _example() if path is None else path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError) as error:
        raise StoryFormatError(f"Could not read story: {error}") from error
    return parse_story(source)


def _report(
    diagnostics: list[Diagnostic], *, as_json: bool, status: int, title: str | None = None
) -> int:
    if as_json:
        report = {
            "valid": status == 0,
            "diagnostics": [asdict(issue) for issue in diagnostics],
        }
        print(json.dumps(report))
    elif status == 0:
        print(f"OK: {title}")
    else:
        for issue in diagnostics:
            print(f"{issue.code}: {issue.message}", file=sys.stderr)
    return status


def _choice_sequence(value: str) -> tuple[int, ...]:
    if not value:
        return ()
    choices: list[int] = []
    for item in value.split(","):
        try:
            number = int(item)
        except ValueError as error:
            raise argparse.ArgumentTypeError(
                "expected comma-separated positive integers"
            ) from error
        if number < 1:
            raise argparse.ArgumentTypeError("expected comma-separated positive integers")
        choices.append(number)
    return tuple(choices)


def _prompt_choice(scene: Scene) -> int | None:
    while True:
        try:
            answer = input("Choose a number or q to quit: ").strip()
        except EOFError:
            print()
            return None
        if answer.casefold() == "q":
            return None
        try:
            number = int(answer)
        except ValueError:
            number = 0
        if 1 <= number <= len(scene.choices):
            return number
        print(f"Choose a number from 1 to {len(scene.choices)}.", file=sys.stderr)


def _play(story: Story, sequence: tuple[int, ...] | None) -> int:
    scenes = {scene.id: scene for scene in story.scenes}
    scene = scenes[story.start]
    scripted = iter(sequence) if sequence is not None else None
    print(story.title)
    try:
        while True:
            print(f"\n{scene.text}")
            if scene.ending:
                if scripted is not None and next(scripted, None) is not None:
                    print(f"Unused choices after ending {scene.id!r}.", file=sys.stderr)
                    return 1
                print(f"\nEnding: {scene.id}")
                return 0

            for number, choice in enumerate(scene.choices, 1):
                print(f"  {number}. {choice.text}")

            if scripted is None:
                number = _prompt_choice(scene)
            else:
                number = next(scripted, None)
                if number is not None and not 1 <= number <= len(scene.choices):
                    print(f"Choice {number} is out of range at {scene.id!r}.", file=sys.stderr)
                    return 1
            if number is None:
                message = "Play stopped" if scripted is None else "Choices ran out"
                print(f"{message} at {scene.id!r}.", file=sys.stderr)
                return 1

            scene = scenes[scene.choices[number - 1].target]
    except KeyboardInterrupt:
        print("\nPlay interrupted.", file=sys.stderr)
        return 130


def main(argv: Sequence[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if isinstance(stream, TextIOWrapper):
            if stream.isatty():
                stream.reconfigure(errors="backslashreplace")
            else:
                stream.reconfigure(encoding="utf-8", errors="backslashreplace")

    parser = argparse.ArgumentParser(prog="storygraph", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    check = commands.add_parser("check", help="validate a story graph")
    check.add_argument(
        "story", nargs="?", type=Path, help="JSON file (defaults to the bundled story)"
    )
    check.add_argument("--json", action="store_true", help="output diagnostics as JSON")

    play = commands.add_parser("play", help="play a story in the terminal")
    play.add_argument(
        "story", nargs="?", type=Path, help="JSON file (defaults to the bundled story)"
    )
    play.add_argument(
        "--choices", type=_choice_sequence, help="play with a comma-separated list of choice numbers"
    )

    commands.add_parser("example", help="print the bundled story as JSON")

    args = parser.parse_args(argv)
    if args.command == "example":
        print(_example(), end="")
        return 0

    as_json = args.command == "check" and args.json
    try:
        story = _story(args.story)
    except StoryFormatError as error:
        return _report([Diagnostic("format", str(error))], as_json=as_json, status=2)

    diagnostics = check_story(story)
    if args.command == "check" or diagnostics:
        return _report(
            diagnostics, as_json=as_json, status=int(bool(diagnostics)), title=story.title
        )
    return _play(story, args.choices)
