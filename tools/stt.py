"""ATRI STT — 调用 Whisper 兼容 API 转写音频。

用法: python stt.py <b64_path> <out_path> <base_url> <api_key> <model> [lang]
"""
import base64
import json
import sys
import urllib.request


def main():
    if len(sys.argv) < 6:
        print(json.dumps({'ok': False, 'error': 'args'}), flush=True)
        return 1
    b64_path, out_path, base_url, api_key, model = sys.argv[1:6]
    lang = sys.argv[6] if len(sys.argv) > 6 else ''
    try:
        with open(b64_path, 'rb') as f:
            audio = base64.b64decode(f.read())
        url = base_url.rstrip('/') + '/audio/transcriptions'
        boundary = '----ATRIFormBoundary'
        body = b''
        body += ('--%s\r\n' % boundary).encode()
        body += b'Content-Disposition: form-data; name="file"; filename="audio.webm"\r\n'
        body += b'Content-Type: application/octet-stream\r\n\r\n'
        body += audio + b'\r\n'
        body += ('--%s\r\n' % boundary).encode()
        body += b'Content-Disposition: form-data; name="model"\r\n\r\n'
        body += (model + '\r\n').encode()
        if lang:
            body += ('--%s\r\n' % boundary).encode()
            body += b'Content-Disposition: form-data; name="language"\r\n\r\n'
            body += (lang + '\r\n').encode()
        body += ('--%s--\r\n' % boundary).encode()
        req = urllib.request.Request(url, data=body, method='POST')
        req.add_header('Content-Type', 'multipart/form-data; boundary=' + boundary)
        if api_key:
            req.add_header('Authorization', 'Bearer ' + api_key)
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        text = data.get('text', '')
        with open(out_path, 'w', encoding='utf-8') as f:
            json.dump({'ok': True, 'text': text}, f, ensure_ascii=False)
        return 0
    except Exception as e:  # noqa: BLE001
        try:
            with open(out_path, 'w', encoding='utf-8') as f:
                json.dump({'ok': False, 'error': str(e)}, f, ensure_ascii=False)
        except Exception:  # noqa: BLE001
            pass
        return 1


if __name__ == '__main__':
    sys.exit(main())
