import fs from 'fs';
import path from 'path';
import { ISequencePoint } from '../models/Anomaly';
import { ANOMALY_THRESHOLDS, ANOMALY_TYPE } from '../utils/constants';
import { haversineDistance } from '../utils/geo';
import { logger } from '../utils/logger';

export interface LSTMPrediction {
  score: number;
  label: string;
  reason: string;
  error: number;
}

interface LstmWeights { kernel: number[][]; recurrent: number[][]; bias: number[] }
interface DenseWeights { kernel: number[][]; bias: number[] }

interface Model {
  version: string;
  steps: number;
  features: string[];
  mean: number[];
  std: number[];
  threshold: number;
  encoder: LstmWeights;
  bottleneck: DenseWeights;
  decoder: LstmWeights;
  output: DenseWeights;
}

const MODEL_PATH = path.join(__dirname, '../../models/anomaly-lstm.json');
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Run an LSTM layer and return its output at every step. */
function runLstm(inputs: number[][], { kernel, recurrent, bias }: LstmWeights): number[][] {
  const units = bias.length / 4;
  let h = new Array<number>(units).fill(0);
  let c = new Array<number>(units).fill(0);

  return inputs.map((x) => {
    const z = bias.slice();
    x.forEach((v, i) => { for (let j = 0; j < z.length; j++) z[j] += v * kernel[i][j]; });
    h.forEach((v, i) => { for (let j = 0; j < z.length; j++) z[j] += v * recurrent[i][j]; });

    // Keras keeps the gates in this order: input, forget, cell, output.
    c = c.map((v, j) => sigmoid(z[units + j]) * v + sigmoid(z[j]) * Math.tanh(z[2 * units + j]));
    h = c.map((v, j) => sigmoid(z[3 * units + j]) * Math.tanh(v));
    return h;
  });
}

function runDense(x: number[], { kernel, bias }: DenseWeights): number[] {
  return bias.map((b, j) => x.reduce((sum, v, i) => sum + v * kernel[i][j], b));
}

/** Turn a sequence into model inputs. Must match `features` in ml/train.py. */
export function buildFeatures(sequence: ISequencePoint[]): number[][] {
  let previousBearing = 0;
  let previousFar = false;

  return sequence.slice(1).map((point, i) => {
    const before = sequence[i];
    const metres = haversineDistance(before, point);
    const lat = (before.lat * Math.PI) / 180;
    const bearing = Math.atan2((point.lng - before.lng) * Math.cos(lat), point.lat - before.lat);
    const far = metres > 30; // below this, direction is mostly GPS error

    let turn = 0;
    if (i > 0 && far && previousFar) {
      const change = Math.abs(bearing - previousBearing);
      turn = Math.min(change, 2 * Math.PI - change) / Math.PI;
    }
    previousBearing = bearing;
    previousFar = far;

    const accel = point.accelerationMagnitude;
    return [
      Math.log1p((metres / Math.max(point.timeDelta, 1)) * 3.6),
      Math.log1p(point.speed),
      turn,
      Math.log1p(point.timeDelta / 60),
      accel > 0 ? Math.log1p(Math.abs(accel - 9.8)) : 0,
    ];
  });
}

/** What each input means when it is the one the model could not rebuild. */
const EXPLANATIONS: Record<string, { label: string; reason: string }> = {
  implied_speed: { label: ANOMALY_TYPE.ROUTE_DRIFT, reason: 'Position moved in an unusual way' },
  reported_speed: { label: ANOMALY_TYPE.ERRATIC_MOVEMENT, reason: 'Speed changed in an unusual way' },
  turn: { label: ANOMALY_TYPE.ERRATIC_MOVEMENT, reason: 'Direction changed in an unusual way' },
  time_gap: { label: ANOMALY_TYPE.SIGNAL_LOSS, reason: 'Long gap between location pings' },
  jolt: { label: ANOMALY_TYPE.SUDDEN_STOP, reason: 'Sudden jolt in the motion data' },
};

/**
 * LSTM autoencoder inference.
 *
 * The model was trained on normal trips only (see ml/). It tries to rebuild
 * the recent pings, and a large error means the movement is unusual.
 */
class LSTMService {
  private model: Model | null = null;

  constructor() {
    try {
      this.model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8')) as Model;
      logger.info(`LSTM model loaded: ${this.model.version}`);
    } catch (error) {
      logger.warn(error, 'LSTM model not loaded, using rules only');
    }
  }

  isModelReady(): boolean {
    return this.model !== null;
  }

  get version(): string {
    return this.model?.version ?? 'none';
  }

  /** Points needed for one prediction. */
  get sequenceLength(): number {
    return (this.model?.steps ?? 0) + 1;
  }

  /**
   * Score a sequence, oldest first. Returns null when there is no model or
   * not enough points.
   */
  predictSequence(sequence: ISequencePoint[]): LSTMPrediction | null {
    const model = this.model;
    if (!model || sequence.length < this.sequenceLength) return null;

    const input = buildFeatures(sequence.slice(-this.sequenceLength)).map((row) =>
      row.map((v, i) => (v - model.mean[i]) / model.std[i])
    );
    const encoded = runLstm(input, model.encoder)[input.length - 1];
    const code = runDense(encoded, model.bottleneck).map(Math.tanh);
    const rebuilt = runLstm(input.map(() => code), model.decoder).map((h) => runDense(h, model.output));

    let error = 0;
    let worst = 0;
    input.forEach((row, step) => {
      const squares = row.map((v, i) => (v - rebuilt[step][i]) ** 2);
      const mean = squares.reduce((a, b) => a + b, 0) / squares.length;
      if (mean > error) {
        error = mean;
        worst = squares.indexOf(Math.max(...squares));
      }
    });

    // At the limit the score is SCORE_LOW. It then grows as the error doubles.
    const ratio = error / model.threshold;
    const low = ANOMALY_THRESHOLDS.SCORE_LOW;
    const score = ratio <= 1 ? low * ratio * 0.99 : Math.min(1, low + 0.3 * Math.log2(ratio));

    if (ratio <= 1) return { score, label: 'normal', reason: 'Normal movement', error };
    return { score, ...EXPLANATIONS[model.features[worst]], error };
  }
}

export const lstmService = new LSTMService();
