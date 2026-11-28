
import torch

print("=" * 45)
print("PYTORCH:", torch.__version__)
print("CUDA VERSION:", torch.version.cuda)
print("CUDA AVAILABLE:", torch.cuda.is_available())

if torch.cuda.is_available():
    print("GPU:", torch.cuda.get_device_name(0))
    print(
        "VRAM:",
        round(
            torch.cuda.get_device_properties(0).total_memory / 1024**3,
            2
        ),
        "GB"
    )

print("=" * 45)

from unsloth import FastLanguageModel
print("UNSLOTH IMPORT: OK")

from trl import SFTTrainer, SFTConfig
print("TRL IMPORT: OK")

print("KIỂM TRA HOÀN TẤT")
