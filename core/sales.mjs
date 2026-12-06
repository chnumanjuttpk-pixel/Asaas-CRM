import {addMinorUnits, requireMinorUnits} from './ledger.mjs';

export function createSchedule(total, count, firstDue, frequency) {
  requireMinorUnits(total, 'Plan balance');
  if (!Number.isSafeInteger(count) || count < 1 || count > 600 || count > total) {
    throw new Error('Invalid installment count');
  }
  if (!['weekly', 'monthly', 'quarterly'].includes(frequency)) throw new Error('Invalid frequency');
  if (typeof firstDue !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(firstDue)) {
    throw new Error('Invalid first due date');
  }
  const date = new Date(firstDue + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== firstDue) {
    throw new Error('Invalid first due date');
  }
  const base = Math.floor(total / count);
  const remainder = total % count;
  return Array.from({length: count}, (_, index) => {
    const due = new Date(date);
    if (frequency === 'weekly') {
      due.setUTCDate(date.getUTCDate() + index * 7);
    } else {
      const step = frequency === 'monthly' ? 1 : 3;
      due.setUTCMonth(date.getUTCMonth() + index * step, 1);
      const end = new Date(due);
      end.setUTCMonth(due.getUTCMonth() + 1, 0);
      due.setUTCDate(Math.min(date.getUTCDate(), end.getUTCDate()));
    }
    if (due.getUTCFullYear() > 9999) throw new Error('Installment date out of range');
    return {index: index + 1, due: due.toISOString().slice(0, 10),
      amount: base + Number(index < remainder)};
  });
}

export function scaledRate(amount, rate, adjustment = 5000) {
  if (!Number.isSafeInteger(rate) || rate < 0 || rate > 10000) {
    throw new Error('Rate must be between 0 and 10000 basis points');
  }
  const whole = Math.floor(amount / 10000);
  const remainder = amount - whole * 10000;
  return whole * rate + Math.floor((remainder * rate + adjustment) / 10000);
}

function calculateAmount(rule, net) {
  if (rule.type === 'fixed') return requireMinorUnits(rule.amount, 'Fixed commission');
  if (rule.type === 'percentage') return scaledRate(net, rule.rate);
  if (rule.type !== 'slab') throw new Error('Invalid commission type');
  let lower = 0;
  let total = 0;
  let covered = false;
  for (const [index, slab] of rule.slabs.entries()) {
    if (slab.upTo === null && index !== rule.slabs.length - 1) {
      throw new Error('Open slab must be last');
    }
    const upper = slab.upTo === null ? Infinity : requireMinorUnits(slab.upTo, 'Slab threshold');
    if (upper <= lower) throw new Error('Slab thresholds must increase');
    const width = Math.max(0, Math.min(net, upper) - lower);
    total = addMinorUnits(total, scaledRate(width, slab.rate));
    covered ||= net <= upper;
    lower = upper;
  }
  if (!covered) throw new Error('Commission slabs do not cover the sale amount');
  return total;
}

export function evaluateCommissions({net, paid, rule, overrides = {}}) {
  requireMinorUnits(net, 'Net sale');
  requireMinorUnits(paid, 'Received payment');
  if (!net || paid > net) throw new Error('Invalid sale or payment amount');

  const trigger = rule.trigger;
  let eligible;
  switch (trigger.type) {
    case 'booking': eligible = true; break;
    case 'full': eligible = paid === net; break;
    case 'threshold':
      eligible = paid >= scaledRate(net, trigger.rate, 9999);
      break;
    default: throw new Error('Invalid commission trigger');
  }

  const payees = new Set();
  let total = 0;
  return rule.levels.map(level => {
    if (!level.payeeId || payees.has(level.payeeId)) throw new Error('Duplicate or missing payee');
    payees.add(level.payeeId);
    const applicable = Object.hasOwn(overrides, level.payeeId) ? overrides[level.payeeId] : level;
    const amount = calculateAmount(applicable, net);
    total = addMinorUnits(total, amount);
    if (total > net) throw new Error('Commission exceeds sale value');
    return {payeeId: level.payeeId, amount, eligible};
  });
}
