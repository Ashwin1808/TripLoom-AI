"""Fetch the two pinned artifacts needed by the local semantic index."""
import hashlib
from pathlib import Path
from urllib.request import urlopen

BASE = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/'
FILES = {
    'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
    'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
}


def prepare():
    folder = Path(__file__).resolve().parent / 'models/encoder'
    folder.mkdir(parents=True, exist_ok=True)
    folder.chmod(0o755)
    for name, digest in FILES.items():
        path = folder / Path(name).name
        if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            print('Downloading MiniLM', path.name, flush=True)
            with urlopen(BASE + name, timeout=120) as response:
                content = response.read(26_000_000)
            if hashlib.sha256(content).hexdigest() != digest:
                raise SystemExit('MiniLM checksum mismatch. Check connectivity and retry.')
            partial = path.with_suffix('.part')
            partial.write_bytes(content)
            partial.replace(path)
        path.chmod(0o644)
    print('Local semantic encoder verified.')


if __name__ == '__main__':
    prepare()
