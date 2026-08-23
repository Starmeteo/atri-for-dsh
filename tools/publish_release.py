#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Publish ATRI-for-DSH v1.0.1 release: create GitHub Release + upload asset.
Token obtained via `git credential fill` (same flow as v1.0.0)."""
import json
import subprocess
import sys
import urllib.request
import urllib.error

OWNER = 'Starmeteo'
REPO = 'atri-for-dsh'
TAG = 'v1.0.1'
ZIP = r'D:\ATRI-for-dsh\atri-for-dsh\dist\ATRI-for-DSH.zip'


def get_token():
    # Ask git for the stored credential for the repo
    inp = ('protocol=https\nhost=github.com\n\n').encode('utf-8')
    proc = subprocess.run(['git', 'credential', 'fill'], input=inp,
                          capture_output=True, cwd=r'D:\ATRI-for-dsh\atri-for-dsh')
    out = proc.stdout.decode('utf-8', 'replace')
    for line in out.splitlines():
        if line.startswith('password='):
            tok = line[len('password='):].strip()
            if len(tok) >= 20:
                return tok
    print('FAIL: no password from git credential fill')
    sys.exit(1)


def api(method, url, token, body=None, headers=None):
    h = {'Authorization': 'token ' + token, 'User-Agent': 'atri-publish',
         'Accept': 'application/vnd.github+json'}
    if headers:
        h.update(headers)
    data = None
    if body is not None:
        if isinstance(body, (bytes, bytearray)):
            data = body
        else:
            data = json.dumps(body).encode('utf-8')
            h['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            raw = resp.read().decode('utf-8', 'replace')
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', 'replace')
        print('HTTP %s %s -> %s' % (method, url, e.code))
        print(raw[:800])
        sys.exit(1)


def main():
    token = get_token()
    base = 'https://api.github.com/repos/%s/%s' % (OWNER, REPO)
    # 1) create release (reuse existing one if the tag already has a release)
    try:
        status, rel = api('POST', base + '/releases', token, {
            'tag_name': TAG,
            'name': 'ATRI for DSH v1.0.1',
            'body': (
                '## v1.0.1\n\n'
                '- **GPT-SoVITS 部署目录可配置**：设置页「亚托莉原声」卡片可修改部署位置（默认 `%DSH_HOME%\\atri\\gptsovits`）\n'
                '- **部署后一键导入权重**：新增「导入权重」引导，填写模型文件夹路径即可复制权重与参考音频并自动重启 API\n'
                '- **状态提醒**：缺少权重（pth/ckpt）或缺参考音频（wav）时设置页红字提示\n'
                '- README 更新部署 → 导入 → 启用三步指引\n'
            ),
            'draft': False,
            'prerelease': False,
        })
    except SystemExit:
        # 422: release for this tag already exists -> fetch it
        status, rel = api('GET', base + '/releases/tags/' + TAG, token)
        print('reused existing release')
    rel_id = rel.get('id')
    print('release id:', rel_id)

    # 2) upload asset
    up = 'https://uploads.github.com/repos/%s/%s/releases/%s/assets?name=%s' % (
        OWNER, REPO, rel_id, urllib.parse.quote('ATRI-for-DSH.zip'))
    with open(ZIP, 'rb') as f:
        data = f.read()
    print('zip bytes:', len(data))
    status, asset = api('POST', up, token, data, {
        'Content-Type': 'application/zip',
    })
    print('asset:', asset.get('name'), asset.get('browser_download_url'))
    print('DONE')


if __name__ == '__main__':
    import urllib.parse
    main()
