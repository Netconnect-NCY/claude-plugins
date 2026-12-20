import { describe, expect, test } from 'claude-code/testing'

import type { Attention } from '../types'
import { attentionSeverity, attentionToastText } from '../hooks/toasts'
import { needsYou } from '../hooks/pane/sections/needs-you'
import { feedOf, inputOf } from './support/pane-fixtures'

const item = (level?: Attention['level'], kind = 'run_review'): Attention => ({ kind, text: 'acme/app: check it', url: null, ...(level ? { level } : {}) })
const pane = (attention: Attention[]) => needsYou(inputOf(feedOf({ attention })))

describe('attention level', () => {
  test('pane shows the level and colours by it', () => {
    const lines = pane([item('decide'), item('review'), item('ambient'), item()])
    const spans = lines.slice(1).map(l => l.spans[0]!)
    expect(spans.map(s => s.text)).toEqual(['! [decide] acme/app: check it', '! [review] acme/app: check it', '! [ambient] acme/app: check it', '! acme/app: check it'])
    expect(spans.map(s => s.color)).toEqual(['red', 'yellow', undefined, 'yellow'])
  })
  test('toast shows the level and its severity follows the level', () => {
    expect(attentionToastText(item('decide'))).toBe('Swarm2 needs you: [decide] acme/app: check it')
    expect(attentionToastText(item())).toBe('Swarm2 needs you: acme/app: check it')
    expect(attentionSeverity(item('decide'))).toBe('problem')
    expect(attentionSeverity(item('review'))).toBe('warn')
    expect(attentionSeverity(item('ambient'))).toBe('info')
    expect(attentionSeverity(item(undefined, 'account_invalid'))).toBe('problem')
    expect(attentionSeverity(item(undefined, 'notice'))).toBe('info')
  })
})
