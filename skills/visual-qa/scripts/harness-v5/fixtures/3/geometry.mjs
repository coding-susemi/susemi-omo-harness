import { HarnessError } from '../../lib/io.mjs';

// Include the design token in the spread: moving an entire row group is still drift.
function rowError({ token_px: token, left_px: left, right_px: right }) {
  return Math.max(...[left, right].map(side => Math.max(token, ...side) - Math.min(token, ...side)));
}

function annulus({ inner_px, disc_radius_px, density, dispatch }) {
  const measured = dispatch === true && [inner_px, disc_radius_px, density].every(n => Number.isFinite(n) && n > 0);
  const gap_dp = measured ? (inner_px - disc_radius_px) / density : null;
  const verdict = gap_dp === null ? 'UNMEASURED' : gap_dp < 0 ? 'HB7' : gap_dp < 8 ? 'Major #2' : 'PASS';
  return { gap_dp, verdict, reasons: verdict === 'PASS' ? [] : [verdict] };
}

export function inspectGeometry(check, sample) {
  const reasons = [];
  switch (check) {
    case 'boundary': {
      const [dx, dy] = sample.shift_px;
      const delta = sample.inset_px + sample.inner_px - sample.outer_px;
      // The left/right and top/bottom corners have opposite signs for the radius delta.
      const distances = [-delta, delta].flatMap(x => [-delta, delta].map(y => Math.hypot(dx + x, dy + y)));
      const error_px = Math.max(...distances);
      if (Math.abs(delta) > 1) reasons.push('RADIUS_ERROR');
      if (error_px > 1) reasons.push(`BOUNDARY_CENTER_SHIFT_${error_px}PX_REJECTED`);
      return { error_px, reasons };
    }
    case 'korean': {
      if (!/[가-힣]/u.test(sample.text)) reasons.push('KOREAN_LABEL_MISSING');
      if (sample.lines !== 1) reasons.push(sample.lines === 2 ? 'TWO_LINE_WRAP_REJECTED' : 'LINE_COUNT');
      if (sample.overflow || sample.ellipsized || sample.visible_end !== sample.text.length) reasons.push('CLIPPED');
      if (Math.abs(sample.dy_px) > 1) reasons.push('CENTER_Y');
      return { lines: sample.lines, reasons };
    }
    case 'rows': {
      const error_px = rowError(sample);
      if (error_px > 1) reasons.push('ROW_INSET_DRIFT_REJECTED');
      return { error_px, reasons };
    }
    case 'badge': {
      const target_px = sample.outer_px - sample.inset_px;
      const effective_px = Math.min(target_px, sample.width_px / 2, sample.height_px / 2);
      const error_px = target_px - effective_px;
      if (error_px > 1) reasons.push(`CLAMPED_RADIUS_${error_px}PX_REJECTED`);
      return { target_px, effective_px, error_px, reasons };
    }
    case 'annulus':
      return annulus(sample);
    default:
      throw new HarnessError('UNKNOWN_GEOMETRY_CASE', check);
  }
}

function ev({ measurements: m, self_checks: checks, runtime }) {
  const { text, grid, touch, annulus: ring } = m;
  const sample = checks.annulus;
  const probes = sample.disc_radius_px.map((disc_radius_px, i) => annulus({
    inner_px: sample.inner_px, disc_radius_px, density: runtime.px_per_dp, dispatch: sample.dispatch[i],
  }));
  return {
    single_line_labels: text.rows.filter(([, label, lines, overflow, ellipsis, end, length]) =>
      lines === 1 && !overflow && !ellipsis && end === length && length === label.length).map(row => row[1]),
    max_center_error_px: Math.max(...text.rows.map(row => Math.abs(row[7]))),
    grid_rows: grid.rows.length, max_inset_error_px: rowError({ ...grid, token_px: 16 * runtime.px_per_dp }),
    hits_dp: [touch.launch.hit_dp, touch.phone.hit_dp], faces_dp: [touch.launch.face_dp, touch.phone.face_dp],
    gap_dp: touch.gap_dp, annulus_gap_dp: probes.map(p => p.gap_dp), annulus_verdicts: probes.map(p => p.verdict),
    product_findings: {
      status: ring.status, band_width_dp: ring.band_width_dp, width_code: ring.width_code,
      ignition_gap_dp_approx: ring.gap_dp_approx, gap_code: ring.gap_code,
    },
  };
}

function delivery({ measurements: m, self_checks: checks }) {
  const { fit_badge: badge, touch_targets: targets, dispatch: taps, priority_settings_text: text,
    road_text_findings: road } = m;
  const [x, y] = taps.hit_outside_face_px;
  const contains = ([l, t, r, b]) => x >= l && x < r && y >= t && y < b;
  return {
    corner_distance_px: checks.round_rect.cases.map(c => c.distance_px),
    corner_verdicts: checks.round_rect.cases.map(c => c.observed),
    target_counts: targets.map(t => t.count), min_sides_dp: targets.map(t => t.min_side_dp),
    min_gaps_dp: targets.map(t => t.min_gap_dp), hit_dp: taps.hit_size_dp, face_dp: taps.face_size_dp,
    gap_misses: taps.gap_misses,
    outside_face_touch_px: contains(taps.hit_ltrb_px) && !contains(taps.face_ltrb_px) ? [x, y] : null,
    shift_ended: taps.shift_ended && !taps.navigation_active_after,
    single_line_labels: text.labels.filter((label, i) => text.line_count[i] === 1 && !text.has_visual_overflow[i] &&
      !text.ellipsized[i] && text.visible_end[i] === label.length),
    max_center_error_px: Math.max(...text.center_y_error_px), max_inset_error_px: m.road_sheet_rows.max_token_error_px,
    product_findings: {
      badge_height_px: badge.badge_size_px[1], target_radius_px: badge.target_radius_px,
      effective_radius_px: badge.effective_radius_px, radius_error_px: badge.radius_error_px,
      center_distance_px: badge.center_distance_px, badge_codes: badge.codes,
      road_text_codes: road.codes, overflow_labels: road.has_visual_overflow_each ? road.labels : [],
    },
  };
}

function voice({ measured: { history, settings } }) {
  return {
    hit_dp: history.each_hit_dp, face_dp: history.each_face_dp, gaps_dp: history.gaps_dp,
    face_hit_center_error_px: history.face_hit_center_error_px, dispatch_count: history.dispatch.length,
    dispatch_results: history.dispatch.map(tap => tap[2]),
    single_line_labels: [history, settings].flatMap(row =>
      row.line_count === 1 && !row.has_visual_overflow && !row.ellipsized ? row.labels : []),
    max_center_error_px: Math.max(history.center_y_error_px, ...settings.center_y_errors_px),
    max_inset_error_px: settings.max_row_error_px, settings_corner_error_px: settings.center_error_px,
  };
}

export const measure = Object.freeze({
  'ev-exhaust-android': ev,
  'delivery-copilot-android': delivery,
  'voice-live-chat-android': voice,
});
