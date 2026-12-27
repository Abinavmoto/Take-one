"""Fit the local voice detector. Usage and license in README.md. No downloads."""
import argparse
import json
from pathlib import Path
import wave

import numpy as np
from scipy.signal import lfilter
from sklearn.metrics import confusion_matrix, roc_auc_score
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

HERE = Path(__file__).resolve().parent
N = 256
LAGS = [1,2,3,4,5,6,7,8,10,12,14,16,20,24,28,32,40,48]


def audio(file):
    with wave.open(str(file)) as stream:
        assert (stream.getnchannels(), stream.getsampwidth(), stream.getframerate()) == (1, 2, 8000)
        data = np.frombuffer(stream.readframes(stream.getnframes()), dtype='<i2')
    return data.astype('f') / 32768


def features(x):
    # Same mean normalization, autocorrelations and envelope as voice/main.blood.
    x = x - x.mean(1, keepdims=True)
    power = x*x
    energy = power.sum(1)
    acf = np.fft.irfft(np.abs(np.fft.rfft(x, n=512)) ** 2)[:, :121] / energy[:, None]
    quarters = power.reshape(-1, 4, N//4).sum(2) / energy[:, None]
    return np.column_stack([acf[:,LAGS],
                            ((x[:,:-1] < 0) != (x[:,1:] < 0)).sum(1)/N,
                            power.max(1)*N/energy,
                            (power*power).sum(1)*N/energy**2,
                            acf[:,17:].max(1),
                            quarters.max(1),quarters.min(1)])


def noise(rng, count, soft=False):
    x = rng.normal(size=(count,N))
    time = np.arange(N) / 8000
    for i, row in enumerate(x):
        kind = rng.integers(0, 3 if soft else 7)
        if kind == 1:
            row[:] = lfilter([1], [1, -rng.uniform(.1,.995)], row)
        elif kind == 2:
            row[:] = np.diff(row, prepend=0)
        elif kind == 3:  # fan / mains hum
            f = rng.uniform(40,120)
            row[:] = .09*row+np.sin(2*np.pi*f*time)+rng.uniform(.1,.7)*np.sin(4*np.pi*f*time)
        elif kind == 4:  # electronic tone or audible machine whine
            row[:] = row * rng.uniform(.001,.15)+np.sin(2*np.pi*rng.uniform(60,3400)*time)
        elif kind == 5:  # mechanical tick
            row[rng.integers(0,N)] += rng.uniform(8, 80)
        elif kind == 6:  # band-limited stationary noise
            row[:] = np.convolve(row, np.ones(rng.integers(3, 18)), mode="same")
    return x / np.sqrt(np.mean(x*x,axis=1))[:,None]


def dataset(root, speakers, seed):
    rng = np.random.default_rng(seed)
    positives = []
    for file in sorted(root.glob("*.wav")):
        if file.stem.split('_')[1] not in speakers:
            continue
        windows = np.lib.stride_tricks.sliding_window_view(audio(file),N)[::64]
        energy = windows.std(1)
        active = windows[energy > energy.max() * .10]
        positives.extend(active[rng.integers(0,len(active),4)])
    x = np.stack(positives).astype(np.float64)
    x /= x.std(1)[:,None]
    x += noise(rng,len(x),soft=True) * (10 ** (-rng.uniform(12,48,size=(len(x),1))/20))
    negatives = noise(rng,len(x))
    frames = np.concatenate([x, negatives])
    labels = np.arange(len(frames)) < len(x)
    return features(frames), labels, frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('recordings', type=Path)
    parser.add_argument('--test-output', type=Path, help="Optional local-only parity fixtures. Never commit test audio.")
    args = parser.parse_args()
    X, y, _ = dataset(args.recordings, ['george','jackson','lucas','nicolas','yweweler'], 2601)
    V, test, frames = dataset(args.recordings, ['theo'], 910)
    scaler = StandardScaler()
    net = MLPClassifier(hidden_layer_sizes=(20,), random_state=42, activation='relu', max_iter=110,
                        batch_size=256, alpha=.06, learning_rate_init=.004, tol=1e-5)
    net.fit(scaler.fit_transform(X), y)
    predicted = net.predict_proba(scaler.transform(V))[:,1]
    tn, fp, fn, tp = confusion_matrix(test, predicted >= .5).ravel()
    print('train',len(X),'validation',len(V),'held-out speaker theo')
    print('tn fp fn tp',tn,fp,fn,tp,'precision',tp/(tp+fp),'recall',tp/(tp+fn),'auc',roc_auc_score(test,predicted))
    # Fold feature scaling into W1 and B1 to avoid a separate inference pass.
    W1 = net.coefs_[0] / scaler.scale_[:,None]
    B1 = net.intercepts_[0] - scaler.mean_ @ W1
    model = np.concatenate([W1.T.ravel(), B1, net.coefs_[1].ravel(), net.intercepts_[1]]).astype('f')
    assert model.size == 521
    document = {'version':1, 'name':'Take One speech detector',
        'license':'CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/',
        'attribution':'Trained on FSDD v1.0.10 by the Free Spoken Digit Dataset contributors, https://github.com/Jakobovski/free-spoken-digit-dataset/tree/v1.0.10 with generated noise. No recordings included.',
        'weights':[float('%.9g'%v) for v in model]}
    (HERE/'../../docs/studio/speech.json').write_text(json.dumps(document,separators=(',',':'))+'\n')
    if args.test_output:
        order = np.arange(len(frames))[::10]
        frames[order].astype('<f4').tofile(args.test_output/'input.f32')
        predicted[order].astype('<f4').tofile(args.test_output/'predicted.f32')


if __name__ == '__main__':
    main()
