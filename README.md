# HANZIVA StoryGraph

**Lint and play branching stories from plain JSON.** Catch choices that point nowhere, scenes a reader can never find, and branches that lock the reader in a loop. Replay a known route in the terminal or run it in CI.

StoryGraph 用来检查和试玩分支故事。它能定位失效跳转、孤立场景和走不到结局的分支。按编号重放路线，可以把关键结局纳入自动检查。

[Play the ferry story](https://yhqt-code.github.io/hanziva-storygraph/demo/) · [Open the browser checker](https://yhqt-code.github.io/hanziva-storygraph/workbench/)

## Check an exported Twine story

In Twine, use **Build → Export as Twee**. Drop a `.twee` or `.tw` file in the browser checker, use its file picker, or paste the text and select **Twee 3**. You can inspect broken links, unreachable passages and branches without an ending, then export a passing story as a standalone player. [Try the built-in Twee example](https://yhqt-code.github.io/hanziva-storygraph/workbench/?example=twee)

This importer supports plain narrative text and static links between passages. It reports unsupported macros, conditions and runtime code so you can find them in the source. The browser processes the story locally. [Twine export guide](https://twinery.org/reference/en/story-library/exporting.html)

To reproduce and repair a path with no ending, try the short [waiting-room walkthrough](https://yhqt-code.github.io/hanziva-storygraph/guides/twee.html).

## Share a story review

Run a check on StoryGraph JSON or static Twee, then select **Download review HTML**. The standalone report opens offline and works for both passing checks and checks with issues. The default report shows the result and aggregate counts. [Open the browser checker](https://yhqt-code.github.io/hanziva-storygraph/workbench/) · [Download a sample review](https://github.com/YHQT-code/hanziva-storygraph/releases/download/web-v0.4.0/storygraph-review-sample.html)

Select **Include scene names and numbered choices** to help someone reproduce an issue. The report shows the shortest known route from the start to a reachable scene when the checker can determine one. Detailed reports show up to 60 issues and the first 24 route steps per issue. The export keeps the story title, passage prose and choice text private.

## Check a story from a Node terminal

With Node.js 24, use npm to run the validator from its GitHub release asset.

```sh
npm exec --yes --ignore-scripts --package=https://github.com/YHQT-code/hanziva-storygraph/releases/download/npm-v0.1.0/hanziva-storygraph-check-0.1.0.tgz -- storygraph-check story.twee
```

The checker reads one UTF-8 `.json`, `.twee` or `.tw` file up to 1 MiB. It writes JSON with `valid` and `diagnostics`. Exit status is `0` for a passing check, `1` for diagnostics and `2` for a usage or file-read error. Twee diagnostics use the original passage names.

## Check stories in GitHub Actions

Use these steps in a job that checks one `.json`, `.twee` or `.tw` file up to 1 MiB. Set `story` to a path relative to the checkout root.

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
  with:
    persist-credentials: false
- uses: YHQT-code/hanziva-storygraph@action-v0.1.0
  id: storygraph
  with:
    story: stories/arrival.twee
```

The action uses the same graph checker as the browser. Format errors, broken targets, unreachable passages and trapped branches fail the step and produce annotations. Completed checks expose `valid` and `diagnostics-count`. The action runs on the Node 24 Actions runtime and needs access only to the checked-out story.

## Check stories from an MCP client

Call `storygraph_check` with StoryGraph JSON or static Twee text up to 256 KiB. Twee diagnostics use the original passage names. [HANZIVA Checks MCP setup](https://github.com/YHQT-code/hanziva-checks-mcp)

## Try the ferry story

In *One Light Before Dawn*, a ferry stalls in fog. You can reach two endings from the riverside ticket office, and one route leads back through the first scene. From a source checkout, try a complete route with Python 3.11 or later.

```sh
cd src
python -m storygraph check
python -m storygraph play --choices 1,2
cd ..
```

The check prints `OK: One Light Before Dawn`. The route ends with `Ending: broadcast`. Try `1,1,2` to double back through the ticket office and reach `lantern`.

[Download the offline text edition](https://github.com/YHQT-code/hanziva-storygraph/releases/download/web-v0.3.0/one-light-before-dawn.html) to play both endings from one HTML file.

### Try it in a browser

From the checkout root, start the local server with `python -m http.server 8000 --bind 127.0.0.1`.

- [Ferry story](http://127.0.0.1:8000/demo/) lets you choose a route, see how it played out, and copy a replay link.
- [Story checker](http://127.0.0.1:8000/workbench/) shows where a sample story breaks and accepts a JSON file or pasted text for checking in your browser.

After a story passes the checker, select **Download playable HTML** to give readers one file they can open offline. The file contains the entire story, including every ending.

### Install the CLI

Run `python -m pip install .` from the checkout root. Once installed, run `storygraph play` to play interactively, or `python -m storygraph play` to use the same interpreter as your install. The CLI uses the Python standard library at runtime.

## Write a story

Run `storygraph example` to print a complete example, or save the example to a file with `storygraph example > story.json` in a shell that writes UTF-8. Edit the file and use it in place of the bundled example.

```sh
storygraph check story.json
storygraph check story.json --json
storygraph play story.json
```

A successful check means every scene can be reached from the start and every reachable scene has a path to at least one ending. If one choice reaches an ending and another enters a loop with no exit, StoryGraph still reports the scenes in the trap as `no-ending`. A loop with a way out is valid.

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
- Each ending has `"ending": true` and an omitted or empty `choices` array.
- The checker reports duplicate IDs, a missing start, broken targets, unreachable scenes, and reachable scenes with no route to any ending. It reports scene and choice identifiers where applicable. JSON field names are strict. Narrative values are plain text and support Unicode, tabs, and line breaks. Redirected output uses UTF-8.

`play` checks the whole story before showing the first scene. In interactive mode enter a displayed number or `q` to quit. In scripted mode supply exactly the sequence of one-based choices needed to reach an ending.

| Exit code | Meaning |
| --- | --- |
| `0` | Story passes the check, play reaches an ending, or the example is printed |
| `1` | Graph has problems, play is stopped, or the scripted choices fail to complete exactly |
| `2` | Invalid command usage, unreadable file, or malformed story format |
| `130` | Interactive play interrupted with Ctrl+C |

`check --json` writes a JSON object with a `valid` boolean and a `diagnostics` array. Each diagnostic has a `code`, `message`, and nullable `scene`, `choice`, and `target` fields. Read and format errors use the same output shape.

## Replay routes in CI

Use `check` for the whole story and `play --choices` for individual routes. These commands pass on an unedited copy of the bundled story.

```sh
storygraph example > ferry.json
storygraph check ferry.json --json
storygraph play ferry.json --choices 1,2
storygraph play ferry.json --choices 1,1,2
```

Keep the expected `Ending:` line alongside each route if a test needs to catch a change in which ending those choices reach.

## Contribute

Start with a small checker reproduction or an original static Twee fixture you can share publicly. [StoryGraph contribution tasks](https://yhqt-code.github.io/hanziva-labs/contribute/#storygraph) · [Report a reproducible problem](https://github.com/YHQT-code/hanziva-storygraph/issues/new?template=repro.yml)

To report an unexpected result, include the smallest story file that reproduces it, the command you ran, and the result you expected. When proposing a sample story, include a route to each ending and use original material you can share under this project's license.

Run the focused CLI tests from the repository root.

```sh
PYTHONPATH=src python -m unittest discover -s tests -v
uv build
```

StoryGraph 0.1.0 supports static text and choices. Stories are finite scene graphs. Player inventory, conditional choices, and saved playthroughs are outside this format version.

The code and bundled story are distributed under the [MIT license](LICENSE).
