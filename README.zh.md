[English](README.md) · [日本語](README.ja.md) · [中文](README.zh.md)

# TC Translate

TC Translate 是一款使用兼容 OpenAI 的 Chat Completions API 的翻译应用。界面支持多种语言，可在顶部栏切换浅色和深色主题，所选主题会自动保存。

## Development

运行以下命令安装依赖并启动开发服务器。

```sh
npm install
npm run dev
```

AI 房间、MCP 房间和存储共用由 `@tik-choco/mistseed`（0.4.3）提供的同一个 P2P 节点。mistseed 以及配套的 mistai、mistlib、mistlib-web 和 mistlib-mcp 均固定为确切版本，发布的网站也是如此；升级时请一并更新。运行 `npm run check:mist` 可确认每个包都只安装了一份，且与固定版本一致。本地开发引擎的方法见 `.env.example`，使用真实浏览器的检查见 [interop/mistseed](interop/mistseed/README.md)。

## Usage

无需配置翻译引擎，即可[查看离线翻译示例](https://tik-choco.github.io/tc-translate/?sample=1)。

选择目标语言，粘贴文本，然后开始翻译。也可以按 Ctrl + Enter 开始翻译。点击图片按钮或直接将图片粘贴到输入框，即可使用视觉模型识别并翻译图片中的文字。应用会在一次请求中生成多种语气的译文。点击结果面板中的「回译」，可以将译文翻回源语言，检查原意是否发生变化。

- 在[回复](https://tik-choco.github.io/tc-translate/#reply)标签页中，可以翻译收到的消息，并用对方的语言撰写回复。
- 在[汉字](https://tik-choco.github.io/tc-translate/#kanji)标签页中，可以对照日语和中文的汉字并查看读音。
- 在[语音转写](https://tik-choco.github.io/tc-translate/#transcribe)标签页中，可以实时将麦克风采集的语音转成文字，也可以开启同步翻译。

## Settings

按照设置向导的提示，在设置中加入共享的 LLM Network 房间，无需自己的 API 密钥即可翻译。

尚未设置翻译引擎时，可以使用已保存聊天模型的连接，包括与其他 tc 应用共享的连接以及已保存的 AI Network 房间。首次加入房间或选择模型时，请打开设置。

如果直接连接 API，请在设置中填写以下项目。

- Base URL（例如 `https://api.openai.com/v1`）
- API 密钥（使用本地大语言模型时可留空）
- 模型
- 视觉模型（用于翻译图片中的文字）

应用会通过 `GET /models` 自动获取模型 ID。如果服务提供商不支持 `/models`，应用会显示备用模型选项。

设置保存在浏览器的本地存储中。

## 翻译请求的发送去向

直接连接 API 时，浏览器会把文字发送给你配置的 API 服务商。使用 LLM Network 房间时，请求会通过点对点连接发送给房间内提供模型的其他参与者。对方可能将请求转发给自己选择的 AI 服务商，该服务商可能位于境外。TikChoco 不运营翻译房间，不管理房间内的提供者，也不接收、转发或保存翻译输入。请避免发送机密信息或个人信息，或使用你信任的房间或自己的 API。通过房间发送请求时，点击停止只会让你的设备停止等待结果，提供者可能会继续处理请求。

连接房间时，应用会从 TikChoco 的固定地址获取公开 Nostr 中继列表。公开中继用于发现其他节点和交换连接信令，WebRTC 可以使用公开 STUN 服务器建立连接。翻译请求通过点对点连接发送给房间内的参与者。

## Interoperability with TC Storage

与 TC Storage 在同一来源下运行时，每次完成翻译后，译文都会以 Markdown 文件的形式显示在 TC Storage 的「TC Translate」文件夹中，无需手动导出。

## Third-party data

汉字标签页中的日语音读和训读数据源自 [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project)。数据的著作权归 Electronic Dictionary Research and Development Group 所有，依据 [EDRDG 许可协议](https://www.edrdg.org/edrdg/licence.html)（CC BY-SA 4.0）使用和再分发。
