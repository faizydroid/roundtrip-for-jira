# Narration with Kokoro-82M, an open-weight voice model (Apache 2.0) that runs on this machine,
# with no account and nothing sent anywhere. voice.ts --kokoro runs this with the Python of a
# separate environment (see the README), and reads its output.
#
# Input, on stdin, as JSON: {"voice", "speed", "seed", "threads", "out", "scenes": [{"id", "text"}]}.
# The text may carry misaki's pronunciation links, such as [Kiro](/kˈiɹO/).
# Output: out/<id>.wav (24 kHz, mono, 16-bit) per scene, and one line per scene on stdout:
# "@@clip " and a JSON object with the file, its length, and each word's start and end in seconds.

import ctypes
import json
import os
import sys

RATE = 24000


def lower_priority() -> None:
    # The machine is shared with other work, so the voice model runs below normal priority.
    if os.name == 'nt':
        kernel32 = ctypes.windll.kernel32
        kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), 0x00004000)
    else:
        os.nice(10)


def main() -> int:
    job = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    lower_priority()

    import numpy as np
    import soundfile as sf
    import torch
    from kokoro import KPipeline

    torch.set_num_threads(int(job.get('threads') or max(1, (os.cpu_count() or 2) // 2)))
    pipeline = KPipeline(lang_code='a', repo_id='hexgrad/Kokoro-82M', device='cpu')
    for scene in job['scenes']:
        # The model adds a little noise to its voice, so a fixed seed makes each clip repeatable.
        torch.manual_seed(int(job.get('seed', 0)))
        pieces = []
        words = []
        phonemes = []
        offset = 0.0
        for result in pipeline(scene['text'], voice=job['voice'], speed=float(job['speed']), split_pattern=None):
            if result.audio is None:
                continue
            audio = result.audio.detach().cpu().numpy().astype(np.float32)
            for token in result.tokens or []:
                if token.start_ts is None or token.end_ts is None:
                    continue
                words.append({
                    'text': token.text,
                    'phonemes': token.phonemes or '',
                    'start': round(offset + float(token.start_ts), 4),
                    'end': round(offset + float(token.end_ts), 4),
                })
            phonemes.append(result.phonemes)
            pieces.append(audio)
            offset += len(audio) / RATE
        if not pieces:
            print(f'Kokoro made no audio for "{scene["id"]}".', file=sys.stderr)
            return 1
        samples = np.concatenate(pieces)
        file = f"{scene['id']}.wav"
        sf.write(os.path.join(job['out'], file), samples, RATE, subtype='PCM_16')
        line = {'id': scene['id'], 'file': file, 'seconds': len(samples) / RATE, 'phonemes': ' | '.join(phonemes), 'words': words}
        # ASCII-only JSON, so the line survives whatever encoding the console pipe uses.
        sys.stdout.write('@@clip ' + json.dumps(line, ensure_ascii=True) + '\n')
        sys.stdout.flush()
    return 0


if __name__ == '__main__':
    sys.exit(main())
