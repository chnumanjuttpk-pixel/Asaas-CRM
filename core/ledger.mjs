const ACCOUNT_TYPES = new Set(['Asset', 'Liability', 'Equity', 'Income', 'Expense']);
const VOUCHER_TYPES = new Set(['Receipt', 'Payment', 'Journal', 'Contra']);

export function requireMinorUnits(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(label + ' must be a nonnegative, safe integer in minor units');
  }
  return value;
}

export function addMinorUnits(left, right) {
  return requireMinorUnits(left + right, 'Total');
}

function requireDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Invalid posting date');
  }
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid posting date');
  }
}

function requireRole(role) {
  if (role !== 'Owner' && role !== 'Admin') throw new Error('Finance permission denied');
}

export function postVoucher(state, input, actor, now) {
  requireRole(actor.role);
  if (actor.companyId !== state.companyId) throw new Error('Company access denied');
  if (typeof input.id !== 'string' || !input.id || !VOUCHER_TYPES.has(input.type)) {
    throw new Error('Invalid voucher identity or type');
  }
  const existing = state.vouchers.find(voucher => voucher.id === input.id);
  const payload = {
    id: input.id, date: input.date, type: input.type, memo: input.memo ?? '',
    reversalOf: input.reversalOf ?? null,
    lines: Array.isArray(input.lines) ? input.lines.map(line => ({
      accountId: line.accountId, debit: line.debit, credit: line.credit
    })) : null
  };
  if (existing) {
    if (existing.createdBy !== actor.id || JSON.stringify(existing.payload) !== JSON.stringify(payload)) {
      throw new Error('Voucher ID already used');
    }
    return state;
  }

  requireDate(payload.date);
  if (state.closedYears.includes(payload.date.slice(0, 4)) ||
      state.closedMonths.includes(payload.date.slice(0, 7))) {
    throw new Error('Posting period is closed');
  }
  if (!payload.lines || payload.lines.length < 2) throw new Error('Two or more lines required');

  const accounts = new Map(state.accounts.map(account => [account.id, account]));
  let debitTotal = 0;
  let creditTotal = 0;
  for (const line of payload.lines) {
    const account = accounts.get(line.accountId);
    if (!account || !ACCOUNT_TYPES.has(account.type)) throw new Error('Invalid posting account');
    requireMinorUnits(line.debit, 'Debit');
    requireMinorUnits(line.credit, 'Credit');
    if ((line.debit === 0) === (line.credit === 0)) throw new Error('Each line needs one debit or credit');
    debitTotal = addMinorUnits(debitTotal, line.debit);
    creditTotal = addMinorUnits(creditTotal, line.credit);
  }
  if (debitTotal !== creditTotal) throw new Error('Voucher is unbalanced');

  if (payload.reversalOf) {
    const original = state.vouchers.find(voucher => voucher.id === payload.reversalOf);
    if (!original || original.payload.reversalOf || payload.type !== 'Journal' ||
        payload.date < original.payload.date) throw new Error('Invalid reversal');
    if (state.vouchers.some(voucher => voucher.payload.reversalOf === original.id)) {
      throw new Error('Voucher already reversed');
    }
    const lines = original.payload.lines.map(line => ({
      accountId: line.accountId, debit: line.credit, credit: line.debit
    }));
    if (JSON.stringify(payload.lines) !== JSON.stringify(lines)) throw new Error('Incorrect reversal lines');
  }

  const voucher = {id: payload.id, companyId: state.companyId, createdBy: actor.id,
    createdAt: now, payload};
  return {
    ...state,
    vouchers: [...state.vouchers, voucher],
    audit: [...state.audit, {companyId: state.companyId, actorId: actor.id, at: now,
      action: payload.reversalOf ? 'reverse' : 'post', before: null, after: voucher}]
  };
}

export function trialBalance(state, through) {
  if (through) requireDate(through);
  const rows = new Map(state.accounts.map(account => [account.id, {account, net: 0n}]));
  for (const {payload} of state.vouchers) {
    if (through && payload.date > through) continue;
    for (const line of payload.lines) {
      rows.get(line.accountId).net += BigInt(line.debit) - BigInt(line.credit);
    }
  }
  return Array.from(rows.values(), ({account, net}) => ({
    accountId: account.id, debit: net > 0n ? net : 0n, credit: net < 0n ? -net : 0n
  }));
}
