#!/usr/bin/env node
// Preview the incremental label change and the next action after a successful design save.
import { readFileSync } from 'node:fs';

const { level, labels, blocked, map = {} } = JSON.parse(readFileSync(0, 'utf8'));
if (!['issue', 'epic'].includes(level) || !Array.isArray(labels) ||
    !labels.every(label => typeof label === 'string') || typeof blocked !== 'boolean') {
  throw new Error('Expected level (issue or epic), labels (strings) and blocked (boolean)');
}

const spelling = name => map[name] ?? name;
const states = ['needs-tech-design', 'needs-spec', 'needs-info', 'needs-ui-design', 'ready-for-agent', 'wontfix'];
if (!map || typeof map !== 'object' || Array.isArray(map) ||
    Object.values(map).some(value => typeof value !== 'string' || !value.trim()) ||
    new Set(states.map(name => spelling(name).toLowerCase())).size !== states.length) {
  throw new Error('Expected distinct, nonempty state labels in map');
}
const find = name => labels.find(label => label.toLowerCase() === spelling(name).toLowerCase());
if (find('wontfix')) throw new Error('Cannot publish design for a rejected item');
const deferred = find('needs-tech-design');
const remove = deferred ? [deferred] : [];
const waiting = blocked || find('needs-spec') || find('needs-info');
let next = 'wait';
if (!waiting) {
  if (level === 'epic') next = 'slice-spec';
  else if (!find('needs-ui-design')) next = 'implement-issue';
}

const ready = next === 'implement-issue';
const add = ready && !find('ready-for-agent') ? [spelling('ready-for-agent')] : [];
console.log(JSON.stringify({ remove, add, move: ready ? 'ready' : null, next }));
