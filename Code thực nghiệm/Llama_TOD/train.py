
import os
import gc
import json
import torch
from datasets import load_dataset
from unsloth import FastLanguageModel
from unsloth.chat_templates import (
    get_chat_template,
    train_on_responses_only,
)
from trl import SFTTrainer, SFTConfig

# ==========================================
# 1. CẤU HÌNH
# ==========================================
MODEL_NAME = "unsloth/Llama-3.2-1B-Instruct-bnb-4bit"
DATA_FILE = "train_ood_chatml.jsonl"
OUTPUT_DIR = "./output_ood"
GGUF_DIR = "./model_gguf_ood"

MAX_SEQ_LENGTH = 1024
SEED = 3407

BATCH_SIZE = 1
GRAD_ACCUM = 8
EPOCHS = 3
LEARNING_RATE = 2e-4

torch.manual_seed(SEED)

if not torch.cuda.is_available():
    raise RuntimeError("Cần GPU CUDA để huấn luyện với cấu hình này.")

print("GPU:", torch.cuda.get_device_name(0))
print(
    "VRAM:",
    round(torch.cuda.get_device_properties(0).total_memory / 1024**3, 2),
    "GB"
)

# ==========================================
# 2. LOAD MODEL 4-BIT
# ==========================================
print("Đang tải Llama 3.2 1B...")

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=MODEL_NAME,
    max_seq_length=MAX_SEQ_LENGTH,
    dtype=None,
    load_in_4bit=True,
)

tokenizer = get_chat_template(
    tokenizer,
    chat_template="llama-3.1",
)

# ==========================================
# 3. LORA
# ==========================================
model = FastLanguageModel.get_peft_model(
    model,
    r=16,
    lora_alpha=16,
    lora_dropout=0,
    bias="none",
    target_modules=[
        "q_proj",
        "k_proj",
        "v_proj",
        "o_proj",
        "gate_proj",
        "up_proj",
        "down_proj",
    ],
    use_gradient_checkpointing="unsloth",
    random_state=SEED,
)

# ==========================================
# 4. LOAD VÀ KIỂM TRA DATA
# ==========================================
dataset = load_dataset(
    "json",
    data_files=DATA_FILE,
    split="train",
)

def validate_and_format(example):
    messages = example["messages"]

    if isinstance(messages, str):
        messages = json.loads(messages)

    if not isinstance(messages, list):
        return {"text": "", "valid": False}

    allowed = {"system", "user", "assistant"}
    clean_messages = []

    for message in messages:
        if not isinstance(message, dict):
            return {"text": "", "valid": False}

        role = message.get("role")
        content = message.get("content")

        if role not in allowed:
            return {"text": "", "valid": False}

        if not isinstance(content, str) or not content.strip():
            return {"text": "", "valid": False}

        clean_messages.append({
            "role": role,
            "content": content.strip(),
        })

    if not clean_messages:
        return {"text": "", "valid": False}

    if clean_messages[-1]["role"] != "assistant":
        return {"text": "", "valid": False}

    text = tokenizer.apply_chat_template(
        clean_messages,
        tokenize=False,
        add_generation_prompt=False,
    )

    return {"text": text, "valid": True}

dataset = dataset.map(
    validate_and_format,
    remove_columns=dataset.column_names,
    desc="Kiểm tra và format ChatML",
)

original_count = len(dataset)
dataset = dataset.filter(lambda x: x["valid"])
dataset = dataset.remove_columns(["valid"])

print("Tổng mẫu:", original_count)
print("Mẫu hợp lệ:", len(dataset))

if len(dataset) < 2:
    raise ValueError("Cần ít nhất 2 mẫu hợp lệ.")

# ==========================================
# 5. TRAIN / VALIDATION SPLIT
# ==========================================
splits = dataset.train_test_split(
    test_size=max(1, round(len(dataset) * 0.1)),
    seed=SEED,
    shuffle=True,
)

train_dataset = splits["train"]
eval_dataset = splits["test"]

print("Train:", len(train_dataset))
print("Validation:", len(eval_dataset))

# ==========================================
# 6. TRAINER
# ==========================================
config = SFTConfig(
    output_dir=OUTPUT_DIR,

    num_train_epochs=EPOCHS,
    per_device_train_batch_size=BATCH_SIZE,
    per_device_eval_batch_size=1,
    gradient_accumulation_steps=GRAD_ACCUM,

    learning_rate=LEARNING_RATE,
    lr_scheduler_type="cosine",
    warmup_ratio=0.03,

    optim="adamw_8bit",
    weight_decay=0.01,
    max_grad_norm=1.0,

    fp16=not torch.cuda.is_bf16_supported(),
    bf16=torch.cuda.is_bf16_supported(),

    logging_steps=10,
    eval_strategy="epoch",
    save_strategy="epoch",
    save_total_limit=2,

    dataset_text_field="text",
    max_length=MAX_SEQ_LENGTH,
    packing=False,

    gradient_checkpointing=True,
    gradient_checkpointing_kwargs={
        "use_reentrant": False
    },

    report_to="none",
    seed=SEED,
)

trainer = SFTTrainer(
    model=model,
    processing_class=tokenizer,
    train_dataset=train_dataset,
    eval_dataset=eval_dataset,
    args=config,
)

# ==========================================
# 7. CHỈ TRAIN ASSISTANT RESPONSE
# ==========================================
trainer = train_on_responses_only(
    trainer,
    instruction_part="<|start_header_id|>user<|end_header_id|>\n\n",
    response_part="<|start_header_id|>assistant<|end_header_id|>\n\n",
)

# Kiểm tra token thực sự tham gia loss
sample = trainer.train_dataset[0]
active_tokens = sum(x != -100 for x in sample["labels"])

print("Số token được train ở mẫu đầu:", active_tokens)

if active_tokens == 0:
    raise RuntimeError(
        "Không tìm thấy assistant tokens. "
        "Hãy kiểm tra chat template và response marker."
    )

# ==========================================
# 8. TRAIN
# ==========================================
print("Bắt đầu fine-tuning...")

trainer.train()

print("Huấn luyện hoàn tất!")

# ==========================================
# 9. LƯU ADAPTER
# ==========================================
adapter_dir = os.path.join(OUTPUT_DIR, "final_adapter")

model.save_pretrained(adapter_dir)
tokenizer.save_pretrained(adapter_dir)

print("Đã lưu LoRA adapter:", adapter_dir)

# ==========================================
# 10. EVALUATION
# ==========================================
metrics = trainer.evaluate()
print("Evaluation:", metrics)

# ==========================================
# 11. XUẤT GGUF
# ==========================================
print("Đang xuất GGUF Q4_K_M...")

gc.collect()
torch.cuda.empty_cache()

model.save_pretrained_gguf(
    GGUF_DIR,
    tokenizer,
    quantization_method="q4_k_m",
)

print("Hoàn tất:", GGUF_DIR)
