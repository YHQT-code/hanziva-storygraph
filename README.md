# HANZIVA StoryGraph

Write a branching story in JSON, check that every scene is reachable and each reachable scene can get to an ending, then play it in a terminal. StoryGraph runs locally on Python 3.11 or later with no runtime dependencies.

## Install and try it

Install from a source checkout with `python -m pip install .`, or install a built wheel with `python -m pip install dist/hanziva_storygraph-0.1.0-py3-none-any.whl`. Use a virtual environment if you want to keep the install separate.

```sh
storygraph check
storygraph play
storygraph play --choices 1,2
storygraph play --choices 1,1,2
```

The bundled story, *One Light Before Dawn*, starts at a riverside ticket office. The first scripted route reaches the `broadcast` ending. The second doubles back through the ticket office and reaches the `lantern` ending.

Use `python -m storygraph` if the `storygraph` command is outside your executable search path.

## Write a story

Run `storygraph example` to print a complete example, or save the example to a file with `storygraph example > story.json` in a shell that writes UTF-8. Edit the file and use it in place of the bundled example.

```sh
storygraph check story.json
storygraph check story.json --json
storygraph play story.json
```

A story file has a version, title, start ID, and array of scene objects. Write the file as UTF-8.

```json
{
  "version": 1,
  "title": "The Archive",
  "start": "door",
  "scenes": [
    {
      "id": "door",
      "text": "The archivist left a key in the lock.",
      "choices": [
        {"text": "Turn the key.", "target": "catalog"}
      ]
    },
    {
      "id": "catalog",
      "text": "You find the catalog with your street marked in pencil.",
      "ending": true
    }
  ]
}
```

- Each scene has a unique `id` and nonempty `text`. IDs start with an ASCII letter or digit and can also contain dots, underscores, or hyphens. IDs are case sensitive.
- Each non-ending scene has at least one choice with nonempty `text` and a `target` scene ID. The array order determines the displayed choice numbers.
- Each ending has `"ending": true` and an omitted or empty `choices` array. Loops are allowed when their scenes have a route to an ending.
- The checker reports duplicate IDs, a missing start, broken targets, unreachable scenes, and reachable scenes with no route to any ending. It reports scene and choice identifiers where applicable. JSON field names are strict. Narrative values are plain text and support Unicode, tabs, and line breaks. Redirected output uses UTF-8.

`play` checks the whole story before showing the first scene. In interactive mode enter a displayed number or `q` to quit. In scripted mode supply exactly the sequence of one-based choices needed to reach an ending.

| Exit code | Meaning |
| --- | --- |
| `0` | Story passes the check, play reaches an ending, or the example is printed |
| `1` | Graph has problems, play is stopped, or the scripted choices fail to complete exactly |
| `2` | Invalid command usage, unreadable file, or malformed story format |
| `130` | Interactive play interrupted with Ctrl+C |

`check --json` writes a JSON object with a `valid` boolean and a `diagnostics` array. Each diagnostic has a `code`, `message`, and nullable `scene`, `choice`, and `target` fields. Read and format errors use the same output shape.

## Development

Run the focused CLI tests from the repository root.

```sh
PYTHONPATH=src python -m unittest discover -s tests -v
uv build
```

StoryGraph 0.1.0 supports static text and choices. Stories are finite scene graphs. Player inventory, conditional choices, and saved playthroughs are outside this format version.

Distributed under the MIT license. The bundled story is included under the same license.
