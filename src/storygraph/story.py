"""Read the version 1 story format and check its scene graph."""

import json
import re
import unicodedata
from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass

SCENE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")


class StoryFormatError(ValueError):
    """The input is not a version 1 story."""


@dataclass(frozen=True)
class Choice:
    text: str
    target: str


@dataclass(frozen=True)
class Scene:
    id: str
    text: str
    ending: bool
    choices: tuple[Choice, ...]


@dataclass(frozen=True)
class Story:
    title: str
    start: str
    scenes: tuple[Scene, ...]


@dataclass(frozen=True)
class Diagnostic:
    code: str
    message: str
    scene: str | None = None
    choice: int | None = None
    target: str | None = None


def _json_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise StoryFormatError(f"Duplicate JSON field {key!r}.")
        result[key] = value
    return result


def _reject_constant(token: str) -> None:
    raise StoryFormatError(f"{token} is not a valid JSON value.")


def _object(value: object, where: str, fields: set[str]) -> dict[str, object]:
    if not isinstance(value, dict):
        raise StoryFormatError(f"{where} must be an object.")
    unknown = value.keys() - fields
    if unknown:
        names = ", ".join(repr(name) for name in sorted(unknown))
        raise StoryFormatError(f"{where} has unknown fields: {names}.")
    return value


def _text(value: object, where: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise StoryFormatError(f"{where} must be nonempty text.")
    if any(
        char not in "\n\t" and unicodedata.category(char) in {"Cc", "Cs"}
        for char in value
    ):
        raise StoryFormatError(f"{where} contains an unsupported control character.")
    return value


def _id(value: object, where: str) -> str:
    if not isinstance(value, str) or SCENE_ID.fullmatch(value) is None:
        raise StoryFormatError(
            f"{where} must begin with an ASCII letter or digit and contain only "
            "ASCII letters, digits, dots, underscores, or hyphens."
        )
    return value


def _parse_scene(value: object, where: str) -> Scene:
    data = _object(value, where, {"id", "text", "ending", "choices"})
    scene_id = _id(data.get("id"), f"{where}.id")
    text = _text(data.get("text"), f"{where}.text")
    ending = data.get("ending", False)
    choices = data.get("choices", [])
    if not isinstance(ending, bool):
        raise StoryFormatError(f"{where}.ending must be true or false.")
    if not isinstance(choices, list):
        raise StoryFormatError(f"{where}.choices must be an array.")
    if ending and choices:
        raise StoryFormatError(f"{where} is an ending and must have no choices.")
    if not ending and not choices:
        raise StoryFormatError(f"{where} needs a choice or ending: true.")
    return Scene(
        id=scene_id,
        text=text,
        ending=ending,
        choices=tuple(
            _parse_choice(choice, f"{where}.choices[{index}]")
            for index, choice in enumerate(choices)
        ),
    )


def _parse_choice(value: object, where: str) -> Choice:
    data = _object(value, where, {"text", "target"})
    return Choice(
        text=_text(data.get("text"), f"{where}.text"),
        target=_id(data.get("target"), f"{where}.target"),
    )


def parse_story(source: str) -> Story:
    try:
        raw = json.loads(
            source, object_pairs_hook=_json_object, parse_constant=_reject_constant
        )
    except json.JSONDecodeError as error:
        raise StoryFormatError(
            f"Invalid JSON at line {error.lineno}, column {error.colno}: {error.msg}."
        ) from error
    except StoryFormatError:
        raise
    except (RecursionError, ValueError) as error:
        raise StoryFormatError(f"Could not decode JSON: {error}.") from error

    data = _object(raw, "Story", {"version", "title", "start", "scenes"})
    version = data.get("version")
    if type(version) is not int or version != 1:
        raise StoryFormatError("Story.version must be the integer 1.")
    title = _text(data.get("title"), "Story.title")
    start = _id(data.get("start"), "Story.start")
    scenes = data.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        raise StoryFormatError("Story.scenes must be a nonempty array.")
    return Story(
        title=title,
        start=start,
        scenes=tuple(
            _parse_scene(scene, f"Story.scenes[{index}]")
            for index, scene in enumerate(scenes)
        ),
    )


def _reachable(starts: Iterable[str], edges: dict[str, list[str]]) -> set[str]:
    seen = set(starts)
    pending = deque(seen)
    while pending:
        for neighbor in edges[pending.popleft()]:
            if neighbor not in seen:
                seen.add(neighbor)
                pending.append(neighbor)
    return seen


def check_story(story: Story) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    scene_ids: set[str] = set()
    for scene in story.scenes:
        if scene.id in scene_ids:
            diagnostics.append(
                Diagnostic("duplicate-scene", f"Scene {scene.id!r} is repeated.", scene.id)
            )
        scene_ids.add(scene.id)

    if story.start not in scene_ids:
        diagnostics.append(
            Diagnostic("missing-start", f"Start scene {story.start!r} is missing.", target=story.start)
        )

    outgoing: dict[str, list[str]] = {scene.id: [] for scene in story.scenes}
    incoming: dict[str, list[str]] = {scene.id: [] for scene in story.scenes}
    for scene in story.scenes:
        for number, choice in enumerate(scene.choices, 1):
            if choice.target not in scene_ids:
                diagnostics.append(
                    Diagnostic(
                        "broken-target",
                        f"Scene {scene.id!r} choice {number} points to missing scene {choice.target!r}.",
                        scene.id,
                        number,
                        choice.target,
                    )
                )
                continue
            outgoing[scene.id].append(choice.target)
            incoming[choice.target].append(scene.id)

    if len(scene_ids) != len(story.scenes) or story.start not in scene_ids:
        return diagnostics

    reached = _reachable([story.start], outgoing)
    with_ending = _reachable(
        (scene.id for scene in story.scenes if scene.ending), incoming
    )
    for scene in story.scenes:
        if scene.id not in reached:
            diagnostics.append(
                Diagnostic("unreachable", f"Scene {scene.id!r} is unreachable from start.", scene.id)
            )
        elif scene.id not in with_ending:
            diagnostics.append(
                Diagnostic("no-ending", f"Scene {scene.id!r} has no route to an ending.", scene.id)
            )
    return diagnostics
