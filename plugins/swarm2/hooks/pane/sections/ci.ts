// CI: the verifier pods and their jobs (foldable), the GitHub dispatches and the resources of the pods.
import type { CiGithubJob } from '../../ci-overview'
import { ciGithubJobText, ciGithubStagesText, ciGithubText, ciHeaderText, ciJobResourcesText, ciJobText, ciResourcesText, ciStatsText } from '../../ci-overview'
import { STATES } from '../legend'
import { rowsOf, span, within, type Entry, type Line } from '../line'
import type { PaneInput } from '../input'

/** The CI section from the control feed's ci_overview; folded, it is its two summary lines. Nothing without one. */
export function ci(d: PaneInput, rows = Infinity): Line[] {
  const ov = d.ciOv
  if (!ov) return []
  const head: Line = { spans: [span(` · ${ciHeaderText(ov)}`, { dim: true })],
    button: { toggle: { kind: 'ci' }, at: 0, label: [span(`${d.ciFolded ? '▸' : '▾'} CI`, { bold: true, color: 'cyan' })] } }
  const github: Line = { spans: [span(ciGithubText(ov, d.now), { color: ov.github.queued > 0 ? STATES.queued.tone : undefined, dim: ov.github.queued + ov.github.running === 0 })] }
  const resources = ciResourcesText(ov, d.ciPressure)
  const tail: Line[] = resources ? [{ spans: [span(resources, { dim: true })] }] : []
  if (d.ciFolded) return [head, github, ...tail]

  const entries: Entry[] = []
  for (const j of ov.verifier.jobs) {
    const res = ciJobResourcesText(j.resources)
    entries.push({ lines: [
      { spans: [span(`  ${j.state === 'running' ? d.spin : '▸'} ${ciJobText(j, ov, d.now)}`,
        { color: j.state === 'queued' ? STATES.queued.tone : (j.shards_failed ?? 0) > 0 ? STATES.failed.tone : STATES.working.tone })] },
      ...(res ? [{ spans: [span(`      ${res}`, { dim: true })] }] : []),
    ] })
  }
  const hidden = [ov.verifier.more ? `+${ov.verifier.more} more` : '', ov.verifier.hidden ? `${ov.verifier.hidden} in projects you cannot view` : ''].filter(Boolean).join(' · ')
  if (hidden) entries.push({ lines: [{ spans: [span(`  ${hidden}`, { dim: true })] }], rank: 1 })
  if (ov.verifier.jobs.length === 0 && ov.verifier.queued + ov.verifier.running === 0) {
    entries.push({ lines: [{ spans: [span('  no verifier CI jobs running or queued', { dim: true })] }], rank: 1 })
  }
  entries.push({ lines: [{ spans: [span(`  ${ciStatsText(ov.verifier.last_24h)}`, { dim: true })] }], rank: 1 })
  const rowOf = (j: CiGithubJob): Line => ({ spans: [span(`  ▸ ${ciGithubJobText(j, d.now)}${j.url ? ` ${j.url}` : ''}`, { dim: true })] })
  const githubJobs: Entry[] = ov.github.jobs.map(j => ({ lines: [rowOf(j)] }))
  // what is left after the heading, the GitHub summary and the resources: a third of it to the GitHub jobs, the rest to the verifier's
  const room = rows - 2 - tail.length
  const githubWanted = githubJobs.length + (ov.github.more > 0 ? 1 : 0)
  const githubRoom = githubWanted === 0 ? 0 : Number.isFinite(room) ? Math.min(githubJobs.length + 1, Math.max(1, Math.floor(room / 3))) : Infinity
  // The stages line of a run comes second, only where the GitHub rows' room has rows to spare after every run's own row (and the
  // "+N more" line): it is the first thing dropped, so the verifier's rows never lose room to it.
  let spare = githubRoom - githubJobs.reduce((n, e) => n + rowsOf(e.lines[0]!, d.cols), 0) - (ov.github.more > 0 ? 1 : 0)
  ov.github.jobs.forEach((j, i) => {
    const stages = ciGithubStagesText(j, d.now)
    const extra: Line = { spans: [span(`      ${stages}`, { dim: true, color: (j as CiGithubJob).stages?.some(s => s.state === 'failed') ? STATES.failed.tone : undefined })] }
    if (!stages || rowsOf(extra, d.cols) > spare) return
    spare -= rowsOf(extra, d.cols)
    githubJobs[i]!.lines.push(extra)
  })
  return [
    head,
    ...within(entries, Number.isFinite(room) ? Math.max(1, room - githubRoom) : Infinity, d.cols),
    github,
    ...(githubWanted === 0 ? [] : within(githubJobs, githubRoom, d.cols, ov.github.more, '  ')),
    ...tail,
  ]
}
