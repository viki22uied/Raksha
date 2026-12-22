import { anomalyService } from '../src/services/anomaly.service';
import { lstmService } from '../src/services/lstm.service';
import { evaluate, loadTestSet, lstmFlags, ruleFlags, toPings } from '../src/scripts/evaluate';

describe('LSTM Service', () => {
  const trips = loadTestSet();

  it('should load the trained model', () => {
    expect(lstmService.isModelReady()).toBe(true);
    expect(lstmService.version).toBe('lstm-autoencoder-v1');
  });

  it('should return null when there are too few points', () => {
    expect(lstmService.predictSequence([])).toBeNull();
    expect(lstmService.predictSequence(anomalyService.buildSequence(toPings(trips[0]).slice(0, 10)))).toBeNull();
  });

  it('should give the same errors as the Python model', () => {
    for (const trip of trips.slice(0, 300)) {
      const { error } = lstmService.predictSequence(anomalyService.buildSequence(toPings(trip)))!;
      // Test pings are rounded, so allow a small difference.
      expect(Math.abs(error - trip.error)).toBeLessThan(0.05 + trip.error * 0.05);
    }
  });

  it('should keep the results written in the README', () => {
    const lstm = evaluate(trips, lstmFlags);
    const rules = evaluate(trips, ruleFlags);
    expect(lstm.precision).toBeGreaterThan(0.93);
    expect(lstm.recall).toBeGreaterThan(0.89);
    expect(lstm.f1).toBeGreaterThan(rules.f1);
  });

  it('should explain a signal gap', () => {
    const trip = trips.find((t) => t.kind === 'signal_gap')!;
    const result = lstmService.predictSequence(anomalyService.buildSequence(toPings(trip)))!;
    expect(result.label).toBe('signal_loss');
    expect(result.score).toBeGreaterThan(0.3);
    expect(result.score).toBeLessThanOrEqual(1);
  });
});
