"""Test de fumée Timestral sur vps-ts : charge un modèle et prévoit une série synthétique."""
import sys, time
import torch
from timestral import TimestralForecaster

repo = sys.argv[1] if len(sys.argv) > 1 else "mistralai/Timestral-28M"
t0 = time.time()
f = TimestralForecaster.from_pretrained(repo)
t1 = time.time()
x = torch.sin(torch.arange(365, dtype=torch.float32) / 10.0).reshape(1, 1, 365) * 5 + 20
out = f.forecast(x, prediction_length=10)
t2 = time.time()
print(repo, "load_s=%.1f" % (t1 - t0), "forecast_s=%.2f" % (t2 - t1), "shape", tuple(out.quantiles.shape))
print("q50", [round(v, 2) for v in out.quantile(0.5).flatten().tolist()])
