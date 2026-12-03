[English](README.md) · [日本語](README.ja.md) · [中文](README.zh.md)

# TC Translate

TC Translate 是一款使用兼容 OpenAI 的 Chat Completions API 的翻译应用。界面支持多种语言，可在顶部栏切换浅色和深色主题，所选主题会自动保存。

## Development

运行以下命令安装依赖并启动开发服务器。

```sh
npm install
npm run dev
```

## Usage

选择目标语言，粘贴文本，然后开始翻译。也可以按 Ctrl + Enter 开始翻译。点击图片按钮或直接将图片粘贴到输入框，即可使用视觉模型识别并翻译图片中的文字。应用会在一次请求中生成多种语气的译文。点击结果面板中的「回译」，可以将译文翻回源语言，检查原意是否发生变化。

## Settings

在设置中填写以下项目。

- Base URL（例如 `https://api.openai.com/v1`）
- API 密钥（使用本地大语言模型时可留空）
- 模型
- 视觉模型（用于翻译图片中的文字）

应用会通过 `GET /models` 自动获取模型 ID。如果服务提供商不支持 `/models`，应用会显示备用模型选项。

设置保存在浏览器的本地存储中。

## Interoperability with TC Storage

与 TC Storage 在同一来源下运行时，每次完成翻译后，译文都会以 Markdown 文件的形式显示在 TC Storage 的「TC Translate」文件夹中，无需手动导出。

## Third-party data

汉字标签页中的日语音读和训读数据源自 [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project)。数据的著作权归 Electronic Dictionary Research and Development Group 所有，依据 [EDRDG 许可协议](https://www.edrdg.org/edrdg/licence.html)（CC BY-SA 4.0）使用和再分发。
