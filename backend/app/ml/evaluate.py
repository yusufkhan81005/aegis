"""Print the stored held-out evaluation. Run: python -m app.ml.evaluate"""
import json

from .train import EVALUATION_PATH, train_and_save


def load_evaluation() -> dict:
    if not EVALUATION_PATH.exists():
        return train_and_save()
    return json.loads(EVALUATION_PATH.read_text(encoding="utf-8"))


def main() -> None:
    data = load_evaluation()
    model = data["model_metrics"]
    base = data["baseline"]["metrics"]
    print(f"Dataset: {data['dataset']['name']} ({data['dataset']['samples']} rows, seed {data['dataset']['seed']})")
    print(f"Split:   {data['dataset']['split']} -> test n={data['dataset']['test_size']}")
    print(f"Model:   {data['model']['name']} v{data['model']['version']}")
    header = f"{'metric':<18}{'model':>10}{'baseline':>10}"
    print(header)
    for key in ["precision", "recall", "f1", "roc_auc", "false_alarm_rate", "accuracy"]:
        mv = model.get(key)
        bv = base.get(key)
        print(f"{key:<18}{(f'{mv:.4f}' if mv is not None else 'n/a'):>10}{(f'{bv:.4f}' if bv is not None else 'n/a'):>10}")
    print("Confusion (model):", model["confusion_matrix"])
    print("Confusion (baseline):", base["confusion_matrix"])


if __name__ == "__main__":
    main()
