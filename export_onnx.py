import torch, sys
from transformers import BertForSequenceClassification
from onnxruntime.quantization import quantize_dynamic, QuantType


class Wrap(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.m = BertForSequenceClassification.from_pretrained(
            sys.argv[1], attn_implementation="eager"
        )

    def forward(self, input_ids, attention_mask):
        return self.m(input_ids=input_ids, attention_mask=attention_mask).logits


if __name__ == "__main__":
    x = torch.ones((2, 12), dtype=torch.long)
    names = ["input_ids", "attention_mask"]
    torch.onnx.export(
        Wrap().eval(),
        (x, x),
        "base.onnx",
        opset_version=17,
        dynamo=False,
        input_names=names,
        output_names=["logits"],
        dynamic_axes={
            **{k: {0: "batch", 1: "length"} for k in names},
            "logits": {0: "batch"},
        },
    )
    quantize_dynamic(
        "base.onnx",
        sys.argv[2],
        weight_type=QuantType.QInt8,
        op_types_to_quantize=["MatMul", "Gather"],
    )
