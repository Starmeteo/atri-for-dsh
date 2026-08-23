"""ATRI Edge-TTS 合成脚本（云端日语语音，开箱即用）。

用法: python tts_edge.py <text> <out.mp3> [voice] [rate] [pitch]
依赖: pip install edge-tts
"""
import asyncio
import sys

DEFAULT_VOICE = 'ja-JP-NanamiNeural'


async def main():
    if len(sys.argv) < 3:
        print('ERR: args', flush=True)
        return 1
    text = sys.argv[1]
    out = sys.argv[2]
    voice = sys.argv[3] if len(sys.argv) > 3 else DEFAULT_VOICE
    rate = sys.argv[4] if len(sys.argv) > 4 else '+0%'
    pitch = sys.argv[5] if len(sys.argv) > 5 else '+0Hz'
    try:
        import edge_tts
    except ImportError as e:
        print('ERR: edge-tts not installed: ' + str(e), flush=True)
        return 2
    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    await communicate.save(out)
    print('OK', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
