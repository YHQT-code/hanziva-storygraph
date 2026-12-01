const maxPreviewSteps = 24;
const noRoute = () => null;

export function createRouteLookup(story) {
  if (!Array.isArray(story?.scenes)) return noRoute;

  const scenes = new Map();
  for (const scene of story.scenes) {
    if (typeof scene?.id !== 'string' || !Array.isArray(scene.choices) || scenes.has(scene.id)) {
      return noRoute;
    }
    scenes.set(scene.id, scene);
  }

  const { start } = story;
  if (!scenes.has(start)) return noRoute;

  const routes = new Map([[start, { depth: 0, previewEnd: start }]]);
  const pending = [start];
  for (let index = 0; index < pending.length; index += 1) {
    const from = pending[index];
    const previous = routes.get(from);
    const depth = previous.depth + 1;
    for (const [choiceIndex, choice] of scenes.get(from).choices.entries()) {
      const to = choice?.target;
      if (!scenes.has(to) || routes.has(to)) continue;

      // Keep the preview endpoint so even a long route needs at most 24 steps to render.
      const previewEnd = depth <= maxPreviewSteps ? to : previous.previewEnd;
      routes.set(to, { from, choice: choiceIndex + 1, depth, previewEnd });
      pending.push(to);
    }
  }

  return (sceneId) => {
    const route = routes.get(sceneId);
    if (!route) return null;

    const steps = [];
    for (let to = route.previewEnd; to !== start;) {
      const { from, choice } = routes.get(to);
      steps.push({ from, choice, to });
      to = from;
    }
    steps.reverse();
    return { steps, totalSteps: route.depth, truncated: steps.length < route.depth };
  };
}
