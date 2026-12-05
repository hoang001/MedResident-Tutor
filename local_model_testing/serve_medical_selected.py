"""Local-only selection of the final Medical V2 and V3 checkpoints."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile

import uvicorn
from medical_service.app import create_app
from medical_service.config import Settings
from medical_service.runner import PilotRunner, sha256
from src.medical.inference import MODEL_ID, SYSTEM_PROMPT, MAX_NEW_TOKENS
from local_model_testing.common import ROOT


def profile(version):
    evaluation = ROOT / "data/evaluation"
    comparison = evaluation / "medical-adapter-v3/compare-v2-v3-20261126/run-manifest.json"
    lock = json.loads(comparison.read_text(encoding="utf8"))
    entry = lock["adapters"][version]
    base, adapter = ROOT / lock["base"], ROOT / entry["path"]
    for name in ("config.json", "tokenizer.json", "tokenizer_config.json", "generation_config.json"):
        if sha256(base / name) != lock["base_hashes"][name]:
            raise ValueError(f"Local base artifact changed: {name}")
    for name, key in (("adapter_config.json", "config_sha256"),
                      ("adapter_model.safetensors", "weights_sha256")):
        if sha256(adapter / name) != entry[key]:
            raise ValueError(f"Local adapter artifact changed: {name}")
    if hashlib.sha256(SYSTEM_PROMPT.encode()).hexdigest() != lock["system_sha256"]:
        raise ValueError("Medical system prompt changed")
    for filename in ("inference.py", "validation.py"):
        name = f"model-training/src/medical/{filename}"
        if sha256(ROOT / name) != lock["files"][name]:
            raise ValueError(f"Medical protocol changed: {name}")
    if MAX_NEW_TOKENS != lock["config"]["max_new_tokens"]:
        raise ValueError("Medical generation budget changed")
    return lock, entry, base, adapter


class VersionedRunner(PilotRunner):
    def __init__(self, settings, version, entry, lock):
        super().__init__(settings)
        self.version, self.entry, self.lock = version, entry, lock

    def load(self):
        super().load()
        if self.metadata["chat_template_sha256"] != self.lock["chat_template_sha256"]:
            raise ValueError("Loaded chat template differs from the benchmark")
        if self.metadata["packages"] != self.lock["runtime_expected"]:
            raise ValueError("Loaded runtime differs from the benchmark")
        self.metadata.update(adapter_id=f"medical-{self.version.lower()}",
                             checkpoint=f"checkpoint-{self.entry['step']}",
                             original_adapter_config_sha256=self.entry["config_sha256"],
                             base_revision=self.lock["base_revision"])
        print(json.dumps({"event": "MEDICAL_LOCAL_IDENTITY", **self.metadata}), flush=True)


def serve(runner_type=VersionedRunner):
    version = os.getenv("MEDICAL_LOCAL_VERSION", "V3").upper()
    if version not in {"V2", "V3"}:
        raise ValueError("MEDICAL_LOCAL_VERSION must be V2 or V3")
    lock, entry, base, original = profile(version)
    with tempfile.TemporaryDirectory(prefix="medical-local-") as tmp:
        adapter = Path(tmp)
        weights = adapter / "adapter_model.safetensors"
        shutil.copyfile(original / weights.name, weights)
        config_file = adapter / "adapter_config.json"
        config = json.loads((original / config_file.name).read_text(encoding="utf8"))
        if Path(config["base_model_name_or_path"]).name != MODEL_ID.split("/")[-1]:
            raise ValueError("Local adapter base identity mismatch")
        config["base_model_name_or_path"] = MODEL_ID
        config_file.write_text(json.dumps(config), encoding="utf8")
        settings = Settings(base, adapter, entry["weights_sha256"], lock["base_hashes"]["config.json"],
                            os.environ["MEDICAL_LOCAL_API_KEY"], sha256(config_file))
        uvicorn.run(create_app(settings, runner_type(settings, version, entry, lock)),
                    host="0.0.0.0", port=8101)


if __name__ == "__main__":
    serve()
