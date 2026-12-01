# GPT-SoVITS 部署指引（亚托莉音色）

本插件的 TTS 通道对接 **GPT-SoVITS** 的本地推理服务（`api_v2.py`，默认 `http://127.0.0.1:9880`）。
`ATRI_GPT-SoVITS/` 里的是**模型权重**（亚托莉的音色本体），需要一个推理程序来运行它们。下面两种方式任选。

## 方式一（推荐）：Windows 整合包

官方提供「GPT-SoVITS 整合包」（含 Python 与全部依赖，免手动配环境）：

1. 打开 [GPT-SoVITS 官方仓库](https://github.com/RVC-Boss/GPT-SoVITS) 的 README，找到 **整合包下载** 链接（百度网盘/夸克网盘，约 2~4 GB，v2/v4 均可）。
2. 解压后目录结构大致为：
   ```
   GPT-SoVITS整合包/
   ├─ go-webui.bat
   └─ GPT-SoVITS/
       ├─ api_v2.py
       ├─ GPT_weights/      ← 放 GPT 权重（.pth）
       └─ SoVITS_weights/   ← 放 SoVITS 权重（.ckpt）
   ```
3. 把模型放进去：
   - `ATRI_GPT-SoVITS/atri_e25_s5250.pth` → `GPT_weights/`
   - `ATRI_GPT-SoVITS/atri-e10.ckpt` → `SoVITS_weights/`
4. **启动 API 服务**：在整合包目录打开终端，运行：
   ```bash
   python api_v2.py -a 127.0.0.1 -p 9880
   ```
   > 若想指定权重，可加参数：`-gpt GPT_weights/atri_e25_s5250.pth -sovits SoVITS_weights/atri-e10.ckpt`（参数名以你下载的版本 README 为准）。
5. 看到 `Uvicorn running on http://127.0.0.1:9880` 即成功。首次启动会加载模型，等待片刻。
6. 到 DSH 设置页 → ATRI → 点「测试 GPT-SoVITS」。

## 方式二：源码部署（Python 环境）

```bash
git clone https://github.com/RVC-Boss/GPT-SoVITS.git
cd GPT-SoVITS
pip install -r requirements.txt          # PyTorch 等（约几个 GB）
# 放入权重（同上）
python api_v2.py -a 127.0.0.1 -p 9880
```

> 本机实测已有 Python 3.14 + torch 2.12.1（CPU）。CPU 推理速度较慢（一句约 10~60 秒），可接受但建议后续考虑 CUDA 环境；首次合成会慢，插件已有句级预热 + 缓存，连续对话会越来越快。

## 参考音频（重要）

`api_v2.py` 需要一段**参考音频 + 其文本**来锁定音色：

- 参考音频：`ATRI_GPT-SoVITS/` 里的任意 `.wav`（比如「わたしはやはりポンコツです。本来、それはわたしの役目なのに.wav」）。
- 参考文本：就是该 wav 的文件名（去掉 `.wav`）。
- 插件安装器会自动把 wav 复制到 `%DSH_HOME%\atri\refs\` 并写入配置；你也可以在设置页手动修改「参考音频路径 / 参考音频文本」。
- 参考音频路径是 **GPT-SoVITS 服务所在机器**的路径（本机部署即为本地路径，注意中文/空格文件名建议改用 `refs` 下的副本）。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 测试 GPT-SoVITS 失败，报 connection refused | 服务没启动，或端口不是 9880（检查设置页 API 地址） |
| 导入权重时提示 9880 端口被占用 | 插件会核对自己启动的 API 进程再重启。若仍在运行旧版或手动启动的服务，请在其原终端停止服务，再重试导入。 |
| 合成报 `ref_audio_path is required` | 设置页「参考音频路径」为空；填服务端可访问的 wav 绝对路径 |
| 报 `text_lang: ja is not supported` | 你的版本语言码不同（旧版用「日文」），把设置页「文本语言」改为对应值 |
| 合成很慢 | CPU 推理正常现象；缩短单句长度（插件已按句切分），连续对话有缓存 |
| 不想用 GPT-SoVITS | 设置页把 TTS 通道切到「浏览器日语语音」（Edge/Chrome 自带，无需部署） |

## 合规

模型使用须遵守其训练者声明（见 `ATRI_GPT-SoVITS/README.md`）：禁止商用、禁止政治/血腥/暴力/色情/反社会/宗教内容、禁止侮辱与 gore 创作。
