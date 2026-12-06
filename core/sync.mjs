const IMMUTABLE_FIELDS = new Set(['id', 'companyId', 'createdAt', 'createdBy', 'updatedAt',
  'deletedAt', 'version', 'deviceId', '__proto__', 'prototype', 'constructor']);

export function mergeFields(record, operation, allowedFields) {
  if (record.companyId !== operation.companyId || record.id !== operation.recordId) {
    throw new Error('Record scope mismatch');
  }
  if (record.deletedAt) throw new Error('Record was deleted');
  if (!Number.isSafeInteger(operation.baseVersion) || operation.baseVersion < 0 ||
      operation.baseVersion > record.version) throw new Error('Bad record version');
  if (!Number.isSafeInteger(operation.at) || operation.at < 0 ||
      typeof operation.deviceId !== 'string' || !operation.deviceId ||
      typeof operation.id !== 'string' || !operation.id) throw new Error('Bad operation metadata');

  const changes = Object.entries(operation.patch);
  for (const [key] of changes) {
    if (IMMUTABLE_FIELDS.has(key) || !allowedFields.has(key)) throw new Error('Field is read-only');
  }
  const values = {...record.values};
  const fieldClocks = {...record.fieldClocks};
  const clock = {at: operation.at, deviceId: operation.deviceId, id: operation.id};
  const applied = [];
  const skipped = [];
  for (const [key, value] of changes) {
    const previous = fieldClocks[key];
    const wins = !previous || clock.at > previous.at ||
      (clock.at === previous.at && (clock.deviceId > previous.deviceId ||
        (clock.deviceId === previous.deviceId && clock.id > previous.id)));
    if (wins) {
      values[key] = value;
      fieldClocks[key] = clock;
      applied.push(key);
    } else {
      skipped.push(key);
    }
  }

  return {
    record: applied.length ? {...record, values, fieldClocks,
      version: record.version + 1, updatedAt: Math.max(record.updatedAt, operation.at),
      deviceId: operation.deviceId} : record,
    conflict: operation.baseVersion < record.version ? {
      companyId: record.companyId, recordId: record.id, operationId: operation.id,
      baseVersion: operation.baseVersion, foundVersion: record.version, applied, skipped
    } : null
  };
}
