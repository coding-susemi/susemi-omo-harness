import { evaluateHb3Occupancy } from '../../compare.mjs';
import { CANDIDATES, partition } from '../../lib/budget-shards.mjs';

export function observePanel(panel) {
  const atoms = panel.samples.map(({ id }) => ({ id, case: 'cal-np', pass: 'A' }));
  const inputs = new Map(panel.samples.map(({ id, before, after, obstructed }) => [id, {
    before_visible_px: before, after_visible_px: after, canvas_total_px: panel.viewport, obstructed,
  }]));
  const observations = CANDIDATES.map(width => {
    const [batch] = partition(atoms, width).shards;
    const records = batch.atom_ids.map(id => ({ id, input: inputs.get(id) }));
    const wire = JSON.stringify(records);
    const answers = JSON.parse(wire).map(({ id, input }) => ({ id, answer: evaluateHb3Occupancy(input).status }));
    return { width, answers };
  });
  return { ...panel, observations };
}
