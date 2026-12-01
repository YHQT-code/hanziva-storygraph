import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


def story_cli(
    *args: str, input_text: str | None = None, io_encoding: str = "utf-8"
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "storygraph", *args],
        input=input_text,
        env={**os.environ, "PYTHONIOENCODING": io_encoding},
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=5,
        check=False,
    )


class StoryGraphTests(unittest.TestCase):
    def test_example_is_exportable_and_both_endings_are_playable(self):
        example = story_cli("example")
        self.assertEqual(example.returncode, 0, example.stderr)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "demo.json"
            path.write_text(example.stdout, encoding="utf-8")
            check = story_cli("check", str(path), "--json")
            self.assertEqual(check.returncode, 0, check.stderr)
            self.assertEqual(json.loads(check.stdout), {"valid": True, "diagnostics": []})

        loop = story_cli("play", "--choices", "1,1,2")
        self.assertEqual(loop.returncode, 0, loop.stderr)
        self.assertEqual(loop.stdout.count("The last ferry has stopped"), 2)
        self.assertIn("Ending: lantern", loop.stdout)

        interactive = story_cli("play", input_text="7\n1\n2\n")
        self.assertEqual(interactive.returncode, 0, interactive.stderr)
        self.assertIn("Choose a number from 1 to 2.", interactive.stderr)
        self.assertIn("Ending: broadcast", interactive.stdout)

    def test_reports_trap_even_when_start_has_another_route_to_an_ending(self):
        invalid = {
            "version": 1,
            "title": "Traps",
            "start": "start",
            "scenes": [
                {
                    "id": "start",
                    "text": "Pick a route.",
                    "choices": [
                        {"text": "Leave", "target": "end"},
                        {"text": "Look around", "target": "trap"},
                        {"text": "Missing", "target": "absent"},
                    ],
                },
                {
                    "id": "trap",
                    "text": "No way out.",
                    "choices": [{"text": "Continue", "target": "trap2"}],
                },
                {
                    "id": "trap2",
                    "text": "No way out.",
                    "choices": [{"text": "Go back", "target": "trap"}],
                },
                {"id": "end", "text": "Finished.", "ending": True},
                {"id": "orphan", "text": "Hidden.", "ending": True},
            ],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "traps.json"
            path.write_text(json.dumps(invalid), encoding="utf-8")
            check = story_cli("check", str(path), "--json")
            self.assertEqual(check.returncode, 1, check.stderr)
            report = json.loads(check.stdout)
            self.assertFalse(report["valid"])
            self.assertEqual(
                [(issue["code"], issue["scene"]) for issue in report["diagnostics"]],
                [
                    ("broken-target", "start"),
                    ("no-ending", "trap"),
                    ("no-ending", "trap2"),
                    ("unreachable", "orphan"),
                ],
            )
            broken_target = report["diagnostics"][0]
            self.assertEqual((broken_target["choice"], broken_target["target"]), (3, "absent"))

            play = story_cli("play", str(path), "--choices", "1")
            self.assertEqual(play.returncode, 1, play.stderr)
            self.assertEqual(play.stdout, "")
            self.assertIn("no-ending", play.stderr)

    def test_duplicate_scene_ids_differ_from_invalid_json_format(self):
        scene = {"id": "a", "text": "The end.", "ending": True}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bad.json"
            path.write_text(
                json.dumps({"version": 1, "title": "Duplicate", "start": "b", "scenes": [scene, scene]}),
                encoding="utf-8",
            )
            invalid_graph = story_cli("check", str(path))
            self.assertEqual(invalid_graph.returncode, 1)
            self.assertIn("duplicate-scene:", invalid_graph.stderr)
            self.assertIn("missing-start:", invalid_graph.stderr)

            path.write_text('{"version": 1, "version": 1}', encoding="utf-8")
            malformed = story_cli("check", str(path), "--json")
            self.assertEqual(malformed.returncode, 2, malformed.stderr)
            diagnostic = json.loads(malformed.stdout)["diagnostics"][0]
            self.assertEqual(diagnostic["code"], "format")
            self.assertIn("Duplicate JSON field", diagnostic["message"])

    def test_redirected_story_output_uses_utf8_with_a_legacy_locale(self):
        story = {
            "version": 1,
            "title": "夜航",
            "start": "arrival",
            "scenes": [{"id": "arrival", "text": "抵达。", "ending": True}],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "night.json"
            path.write_text(json.dumps(story, ensure_ascii=False), encoding="utf-8")
            play = story_cli("play", str(path), "--choices", "", io_encoding="cp1252")
            self.assertEqual(play.returncode, 0, play.stderr)
            self.assertIn("夜航", play.stdout)
            self.assertIn("抵达。", play.stdout)

    def test_scripted_play_requires_exact_choice_sequence(self):
        early_stop = story_cli("play", "--choices", "1")
        self.assertEqual(early_stop.returncode, 1)
        self.assertIn("Choices ran out", early_stop.stderr)

        extra_steps = story_cli("play", "--choices", "2,1")
        self.assertEqual(extra_steps.returncode, 1)
        self.assertIn("Unused choices", extra_steps.stderr)


if __name__ == "__main__":
    unittest.main()
