import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { ILocationPing } from '../models/LocationPing';
import { anomalyService } from '../services/anomaly.service';
import { lstmService } from '../services/lstm.service';
import { ANOMALY_THRESHOLDS } from '../utils/constants';

/** Scores the saved test set with the same code the server runs: npm run evaluate */
export interface TestTrip { kind: string; error: number; pings: number[][] }

export const loadTestSet = (): TestTrip[] =>
  JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '../../ml/test-set.json.gz'))).toString());

export const toPings = (trip: TestTrip): ILocationPing[] =>
  trip.pings.map(([lat, lng, speed, seconds, accel]) => ({
    lat, lng, speed,
    timestamp: new Date(1700000000000 + seconds * 1000),
    accelerometer: accel > 0 ? { x: 0, y: 0, z: accel } : undefined,
  })) as unknown as ILocationPing[];

export function evaluate(trips: TestTrip[], isFlagged: (pings: ILocationPing[]) => boolean) {
  let hits = 0, falseAlarms = 0, missed = 0;
  const byKind: Record<string, { flagged: number; total: number }> = {};
  for (const trip of trips) {
    const flagged = isFlagged(toPings(trip));
    const kind = (byKind[trip.kind || 'normal'] ??= { flagged: 0, total: 0 });
    kind.total++;
    if (flagged) kind.flagged++;
    if (flagged && trip.kind) hits++;
    else if (flagged) falseAlarms++;
    else if (trip.kind) missed++;
  }
  const precision = hits / (hits + falseAlarms);
  const recall = hits / (hits + missed);
  return { precision, recall, f1: (2 * precision * recall) / (precision + recall), byKind };
}

export const lstmFlags = (pings: ILocationPing[]) =>
  (lstmService.predictSequence(anomalyService.buildSequence(pings))?.score ?? 0) >= ANOMALY_THRESHOLDS.SCORE_LOW;

export const ruleFlags = (pings: ILocationPing[]) =>
  anomalyService.runRuleBasedChecks(pings).score >= ANOMALY_THRESHOLDS.SCORE_LOW;

if (require.main === module) {
  const trips = loadTestSet();
  const percent = (x: number) => `${(x * 100).toFixed(1)}%`;
  for (const [name, flags] of [['LSTM', lstmFlags], ['Rules', ruleFlags]] as const) {
    const { precision, recall, f1, byKind } = evaluate(trips, flags);
    console.log(`${name}: precision ${percent(precision)}, recall ${percent(recall)}, F1 ${percent(f1)}`);
    for (const [kind, { flagged, total }] of Object.entries(byKind)) {
      console.log(`  ${kind.padEnd(18)} flagged ${percent(flagged / total)} of ${total}`);
    }
  }
  process.exit(0);
}
